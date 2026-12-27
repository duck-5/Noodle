package com.noodle.tau

import android.annotation.TargetApi
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.webkit.CookieManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.module.annotations.ReactModule
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.FormBody
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.io.InputStream
import java.net.URLEncoder
import java.util.Calendar
import java.util.UUID
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@ReactModule(name = NoodleNativeModule.NAME)
class NoodleNativeModule(
  reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val NAME = "NoodleNative"
    private const val CREATE_DOCUMENT_REQUEST_CODE = 49201
    private const val IO_BUFFER_SIZE = 64 * 1024
    private const val MAX_REDIRECT_HOPS = 25
    private const val NIDP_HOST = "nidp.tau.ac.il"
    private const val MOODLE_BASE_URL = "https://moodle.tau.ac.il"
    private const val BROWSER_USER_AGENT =
      "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36"

    private val PANOPTO_COOKIE_URLS = listOf(
      "https://tau.cloud.panopto.eu",
      "https://tau.cloud.panopto.eu/Panopto/",
      "https://tau.cloud.panopto.eu/Panopto/Pages/Home.aspx",
      "https://panopto.tau.ac.il",
    )

    private val MOBILE_TOKEN_SCHEME_REGEX =
      Regex("""(?:moodlemobile|moodleapp)://token=([^&\s"'<>#]+)""", RegexOption.IGNORE_CASE)
    private val FORM_BLOCK_REGEX =
      Regex("""<form\b([^>]*)>([\s\S]*?)</form>""", RegexOption.IGNORE_CASE)
    private val FORM_ACTION_REGEX =
      Regex("""\baction\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""", RegexOption.IGNORE_CASE)
    private val INPUT_TAG_REGEX =
      Regex("""<input\b([^>]*)/?>""", RegexOption.IGNORE_CASE)
    private val ATTR_NAME_REGEX =
      Regex("""\bname\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))""", RegexOption.IGNORE_CASE)
    private val ATTR_VALUE_REGEX =
      Regex("""\bvalue\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))""", RegexOption.IGNORE_CASE)
    private val ATTR_TYPE_REGEX =
      Regex("""\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))""", RegexOption.IGNORE_CASE)
    private val SAML_LOGIN_LINK_REGEX =
      Regex("""href\s*=\s*["'](https?://[^"']*/auth/saml2/login\.php[^"']*|/auth/saml2/login\.php[^"']*)["']""", RegexOption.IGNORE_CASE)
    private val PANOPTO_LOGIN_OPTION_REGEX =
      Regex("""<option[^>]+value\s*=\s*["'](Moodle[^"']*)["']""", RegexOption.IGNORE_CASE)
    private val PANOPTO_AUTH_TRUE_REGEX =
      Regex("""["']?isAuthenticated["']?\s*:\s*true""", RegexOption.IGNORE_CASE)
    private val PANOPTO_AUTH_FALSE_REGEX =
      Regex("""["']?isAuthenticated["']?\s*:\s*false""", RegexOption.IGNORE_CASE)
    private val PANOPTO_USER_ID_REGEX =
      Regex("""userId["']?\s*[:=]\s*["'](?!00000000-0000-0000-0000-000000000000)[0-9a-f-]{36}["']""", RegexOption.IGNORE_CASE)
    private val PANOPTO_URL_REGEX =
      Regex("""^https://[^/]*\.panopto\.(?:eu|tau\.ac\.il)/""", RegexOption.IGNORE_CASE)
    private val HEX_PERCENT_REGEX =
      Regex("""%(?:[0-9a-fA-F]{2})+""")
  }

  private val ioExecutor = Executors.newCachedThreadPool()
  private val saveLock = Any()
  private val ssoAuthLock = Any()
  private val cookieClearEpoch = java.util.concurrent.atomic.AtomicLong(0L)
  private var pendingSavePromise: Promise? = null
  private var pendingSaveSourcePath: String? = null

  private data class ParsedHtmlForm(
    val action: String,
    val fields: List<Pair<String, String>>,
    val rawHtml: String,
  ) {
    fun hasField(fieldName: String): Boolean =
      fields.any { it.first.equals(fieldName, ignoreCase = true) }
  }

  private data class ExtractedMoodleToken(
    val token: String,
    val privateToken: String?,
  )

  private sealed class HttpFollowOutcome {
    data class TokenCaptured(
      val token: String,
      val privateToken: String?,
      val redirectUrl: String,
    ) : HttpFollowOutcome()
    data class LandingPage(val url: HttpUrl, val statusCode: Int, val html: String) : HttpFollowOutcome()
  }

  private val activityEventListener = object : BaseActivityEventListener() {
    override fun onActivityResult(
      activity: Activity,
      requestCode: Int,
      resultCode: Int,
      data: Intent?,
    ) {
      if (requestCode != CREATE_DOCUMENT_REQUEST_CODE) {
        return
      }

      val promise: Promise?
      val sourcePath: String?
      synchronized(saveLock) {
        promise = pendingSavePromise
        sourcePath = pendingSaveSourcePath
        pendingSavePromise = null
        pendingSaveSourcePath = null
      }

      if (promise == null) {
        return
      }

      val targetUri = data?.data
      if (resultCode != Activity.RESULT_OK || targetUri == null) {
        val cancelledResult = Arguments.createMap().apply {
          putBoolean("saved", false)
          putBoolean("cancelled", true)
        }
        promise.resolve(cancelledResult)
        return
      }

      if (sourcePath.isNullOrBlank()) {
        promise.reject("INVALID_SOURCE", "Source file path was missing for document export.")
        return
      }

      ioExecutor.execute {
        try {
          openSourceInputStream(sourcePath).use { input ->
            val resolver = reactApplicationContext.contentResolver
            val output = resolver.openOutputStream(targetUri, "wt")
              ?: resolver.openOutputStream(targetUri)
              ?: throw IOException("ContentResolver returned null OutputStream for $targetUri")
            output.use { out ->
              copyStream64K(input, out)
              out.flush()
            }
          }
          val savedResult = Arguments.createMap().apply {
            putBoolean("saved", true)
            putString("uri", targetUri.toString())
            putBoolean("cancelled", false)
          }
          promise.resolve(savedResult)
        } catch (err: Throwable) {
          promise.reject(
            "SAVE_WRITE_FAILED",
            err.message ?: "Failed to write file to selected destination.",
            err,
          )
        }
      }
    }
  }

  init {
    reactContext.addActivityEventListener(activityEventListener)
  }

  override fun getName(): String = NAME

  override fun invalidate() {
    reactApplicationContext.removeActivityEventListener(activityEventListener)
    val orphanedPromise: Promise?
    synchronized(saveLock) {
      orphanedPromise = pendingSavePromise
      pendingSavePromise = null
      pendingSaveSourcePath = null
    }
    orphanedPromise?.reject("MODULE_INVALIDATED", "Native module was invalidated before file save completed.")
    ioExecutor.shutdown()
    super.invalidate()
  }

  // ── 1. Open File Content URI in External OS Viewer ─────────────────────────

  @ReactMethod
  fun openContentUri(contentUri: String, mimeType: String, promise: Promise) {
    if (contentUri.isBlank()) {
      promise.reject("INVALID_URI", "Content URI must not be empty.")
      return
    }

    UiThreadUtil.runOnUiThread {
      try {
        val uri = Uri.parse(contentUri.trim())
        val resolvedMime = mimeType.trim().ifEmpty { "*/*" }
        val activity = reactApplicationContext.currentActivity
        val intent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(uri, resolvedMime)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          if (activity == null) {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
        }

        if (activity != null) {
          activity.startActivity(intent)
        } else {
          reactApplicationContext.startActivity(intent)
        }
        promise.resolve(true)
      } catch (notFound: ActivityNotFoundException) {
        promise.reject("NO_ACTIVITY", "No installed application can open this file type.", notFound)
      } catch (err: Throwable) {
        promise.reject("OPEN_URI_FAILED", err.message ?: "Failed to open content URI.", err)
      }
    }
  }

  // ── 2. Save File to MediaStore Downloads/Noodle (Android 10+ Fallback) ─────

  @ReactMethod
  fun saveToMediaStoreDownloads(
    sourcePath: String,
    fileName: String,
    mimeType: String,
    promise: Promise,
  ) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      promise.reject("API_BELOW_Q", "MediaStore.Downloads requires Android 10 (API 29) or higher.")
      return
    }
    if (sourcePath.isBlank()) {
      promise.reject("INVALID_SOURCE", "Source path must not be empty.")
      return
    }

    ioExecutor.execute {
      writeToMediaStoreDownloadsApi29(sourcePath, fileName, mimeType, promise)
    }
  }

  @TargetApi(Build.VERSION_CODES.Q)
  private fun writeToMediaStoreDownloadsApi29(
    sourcePath: String,
    fileName: String,
    mimeType: String,
    promise: Promise,
  ) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      promise.reject("API_BELOW_Q", "MediaStore.Downloads requires Android 10 (API 29) or higher.")
      return
    }
    val resolver = reactApplicationContext.contentResolver
    var insertedUri: Uri? = null
    try {
      val cleanName = fileName.trim().ifEmpty { "download_${System.currentTimeMillis()}" }
      val resolvedMime = mimeType.trim().ifEmpty { "application/octet-stream" }
      val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, cleanName)
        put(MediaStore.MediaColumns.MIME_TYPE, resolvedMime)
        put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/Noodle")
        put(MediaStore.MediaColumns.IS_PENDING, 1)
      }

      val itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
        ?: throw IOException("MediaStore.Downloads returned null URI")
      insertedUri = itemUri

      openSourceInputStream(sourcePath).use { input ->
        val output = resolver.openOutputStream(itemUri)
          ?: throw IOException("Unable to open MediaStore OutputStream for $itemUri")
        output.use { out ->
          copyStream64K(input, out)
          out.flush()
        }
      }

      val publishValues = ContentValues().apply {
        put(MediaStore.MediaColumns.IS_PENDING, 0)
      }
      resolver.update(itemUri, publishValues, null, null)
      promise.resolve(itemUri.toString())
    } catch (err: Throwable) {
      if (insertedUri != null) {
        try {
          resolver.delete(insertedUri, null, null)
        } catch (_: Throwable) {
        }
      }
      promise.reject("MEDIASTORE_SAVE_FAILED", err.message ?: "Failed to save to MediaStore Downloads.", err)
    }
  }

  // ── 3. Save File via Native Android System File Explorer (ACTION_CREATE_DOCUMENT) ──

  @ReactMethod
  fun saveFileWithSystemExplorer(
    sourcePath: String,
    fileName: String,
    mimeType: String,
    promise: Promise,
  ) {
    if (sourcePath.isBlank()) {
      promise.reject("INVALID_SOURCE", "Source file path must not be empty.")
      return
    }

    if (!canReadSourcePath(sourcePath)) {
      promise.reject("SOURCE_NOT_FOUND", "Cached source file does not exist: $sourcePath")
      return
    }

    val activity = reactApplicationContext.currentActivity
    if (activity == null) {
      promise.reject("ACTIVITY_NOT_FOUND", "No foreground Activity available to launch system file explorer.")
      return
    }

    synchronized(saveLock) {
      if (pendingSavePromise != null) {
        promise.reject("SAVE_IN_PROGRESS", "Another system file save dialog is already active.")
        return
      }
      pendingSavePromise = promise
      pendingSaveSourcePath = sourcePath
    }

    val cleanName = fileName.trim().ifEmpty { "download_${System.currentTimeMillis()}" }
    val resolvedMime = mimeType.trim().ifEmpty { "application/octet-stream" }

    UiThreadUtil.runOnUiThread {
      try {
        val currentActivity = reactApplicationContext.currentActivity
          ?: throw ActivityNotFoundException("Foreground Activity detached before launching explorer.")
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
          addCategory(Intent.CATEGORY_OPENABLE)
          type = resolvedMime
          putExtra(Intent.EXTRA_TITLE, cleanName)
        }
        currentActivity.startActivityForResult(intent, CREATE_DOCUMENT_REQUEST_CODE)
      } catch (notFound: ActivityNotFoundException) {
        val claimed: Promise?
        synchronized(saveLock) {
          claimed = pendingSavePromise
          pendingSavePromise = null
          pendingSaveSourcePath = null
        }
        claimed?.reject("ACTIVITY_NOT_FOUND", "System document picker is not supported on this device.", notFound)
      } catch (err: Throwable) {
        val claimed: Promise?
        synchronized(saveLock) {
          claimed = pendingSavePromise
          pendingSavePromise = null
          pendingSaveSourcePath = null
        }
        claimed?.reject("EXPLORER_LAUNCH_FAILED", err.message ?: "Failed to launch system file explorer.", err)
      }
    }
  }

  // ── 4. WebView CookieManager Utilities ─────────────────────────────────────

  @ReactMethod
  fun flushCookies(promise: Promise) {
    ioExecutor.execute {
      try {
        val cm = getSafeCookieManager()
        if (cm == null) {
          promise.resolve(false)
          return@execute
        }
        cm.flush()
        promise.resolve(true)
      } catch (_: Throwable) {
        promise.resolve(false)
      }
    }
  }

  @ReactMethod
  fun clearAllCookies(promise: Promise) {
    cookieClearEpoch.incrementAndGet()
    UiThreadUtil.runOnUiThread {
      try {
        val cm = getSafeCookieManager()
        if (cm == null) {
          promise.resolve(false)
          return@runOnUiThread
        }
        cm.removeAllCookies { _ ->
          ioExecutor.execute {
            try {
              cm.flush()
            } catch (_: Throwable) {
            }
            promise.resolve(true)
          }
        }
      } catch (_: Throwable) {
        promise.resolve(false)
      }
    }
  }

  @ReactMethod
  fun hasPanoptoAuthCookie(promise: Promise) {
    ioExecutor.execute {
      try {
        val cm = getSafeCookieManager()
        if (cm == null) {
          promise.resolve(false)
          return@execute
        }
        val found = PANOPTO_COOKIE_URLS.any { targetUrl ->
          val rawCookie = try {
            cm.getCookie(targetUrl)
          } catch (_: Throwable) {
            null
          }
          containsNonEmptyCookie(rawCookie, ".ASPXAUTH")
        }
        promise.resolve(found)
      } catch (_: Throwable) {
        promise.resolve(false)
      }
    }
  }

  private class NidpAuthError(val code: String, override val message: String) : Exception(message)

  private fun buildHybridOkHttpClient(cookieManager: CookieManager?, startEpoch: Long): OkHttpClient {
    val sessionCookies = CopyOnWriteArrayList<Cookie>()
    val deletedCookieNames = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    val hybridJar = object : CookieJar {
      override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        if (cookieClearEpoch.get() != startEpoch) {
          return
        }
        val now = System.currentTimeMillis()
        for (cookie in cookies) {
          sessionCookies.removeAll { existing ->
            existing.name.equals(cookie.name, ignoreCase = false) &&
              existing.domain.equals(cookie.domain, ignoreCase = true) &&
              existing.path == cookie.path
          }
          val normalizedDomain = cookie.domain.lowercase().trimStart('.')
          val key = "$normalizedDomain|${cookie.name}"
          if (cookie.expiresAt >= now && cookie.value.isNotEmpty()) {
            deletedCookieNames.remove(key)
            sessionCookies.add(cookie)
          } else {
            deletedCookieNames.add(key)
          }
        }
      }

      private fun isCookieDeletedForHost(host: String, cookieName: String): Boolean {
        val hostLower = host.lowercase()
        return deletedCookieNames.any { delEntry ->
          val sep = delEntry.indexOf('|')
          if (sep <= 0) return@any false
          val delDomain = delEntry.substring(0, sep).trimStart('.')
          val delName = delEntry.substring(sep + 1)
          delName == cookieName &&
            (hostLower == delDomain || hostLower.endsWith(".$delDomain"))
        }
      }

      override fun loadForRequest(url: HttpUrl): List<Cookie> {
        if (cookieClearEpoch.get() != startEpoch) {
          return emptyList()
        }
        val now = System.currentTimeMillis()
        val mergedByName = LinkedHashMap<String, Cookie>()

        // Seed from Android WebView CookieManager first so WebView SSO sessions work seamlessly.
        // CookieManager orders cookies from most-specific path to least-specific, so preserve first-seen.
        val webViewCookieHeader = try {
          cookieManager?.getCookie(url.toString())
        } catch (_: Throwable) {
          null
        }
        if (!webViewCookieHeader.isNullOrBlank()) {
          for (segment in webViewCookieHeader.split(';')) {
            val trimmed = segment.trim()
            val eqIdx = trimmed.indexOf('=')
            if (eqIdx > 0) {
              val cName = trimmed.substring(0, eqIdx).trim()
              val cVal = trimmed.substring(eqIdx + 1).trim()
              if (cName.isNotEmpty() && !isCookieDeletedForHost(url.host, cName)) {
                try {
                  val built = Cookie.Builder()
                    .name(cName)
                    .value(cVal)
                    .domain(url.host)
                    .path("/")
                    .build()
                  mergedByName.putIfAbsent(cName, built)
                } catch (_: Throwable) {
                }
              }
            }
          }
        }

        // Overlay fresher cookies captured during the current OkHttp handshake
        for (cookie in sessionCookies) {
          if (cookie.expiresAt >= now && cookie.matches(url)) {
            mergedByName[cookie.name] = cookie
          }
        }

        return mergedByName.values.toList()
      }
    }

    return OkHttpClient.Builder()
      .followRedirects(false)
      .followSslRedirects(false)
      .cookieJar(hybridJar)
      .addNetworkInterceptor { chain ->
        val response = chain.proceed(chain.request())
        val setCookies = response.headers("Set-Cookie")
        if (cookieManager != null && setCookies.isNotEmpty() && cookieClearEpoch.get() == startEpoch) {
          val urlStr = response.request.url.toString()
          for (rawHeader in setCookies) {
            if (cookieClearEpoch.get() != startEpoch) {
              break
            }
            try {
              cookieManager.setCookie(urlStr, rawHeader)
            } catch (_: Throwable) {
            }
          }
        }
        response
      }
      .connectTimeout(20, TimeUnit.SECONDS)
      .readTimeout(25, TimeUnit.SECONDS)
      .writeTimeout(20, TimeUnit.SECONDS)
      .build()
  }

  private fun hasAnyPanoptoAspxAuthCookie(cookieManager: CookieManager?): Boolean {
    if (cookieManager == null) return false
    return PANOPTO_COOKIE_URLS.any { targetUrl ->
      val rawCookie = try {
        cookieManager.getCookie(targetUrl)
      } catch (_: Throwable) {
        null
      }
      containsNonEmptyCookie(rawCookie, ".ASPXAUTH")
    }
  }

  private fun advanceMoodleAndSamlForms(
    client: OkHttpClient,
    initialLanding: HttpFollowOutcome.LandingPage,
  ): HttpFollowOutcome {
    var landing = initialLanding

    // If Moodle landed on /login/index.php without auto-redirecting to /auth/saml2/login.php, follow the SAML link
    if (landing.url.host.endsWith("tau.ac.il", ignoreCase = true) &&
      !landing.url.host.equals(NIDP_HOST, ignoreCase = true)
    ) {
      val samlLinkMatch = SAML_LOGIN_LINK_REGEX.find(landing.html)
      if (samlLinkMatch != null) {
        val rawHref = decodeHtmlEntities(samlLinkMatch.groupValues[1])
        val samlTarget = landing.url.resolve(rawHref)
        if (samlTarget != null) {
          val nextStep = executeAndFollowForToken(
            client,
            Request.Builder()
              .url(samlTarget)
              .get()
              .header("User-Agent", BROWSER_USER_AGENT)
              .build(),
          )
          if (nextStep is HttpFollowOutcome.TokenCaptured) {
            return nextStep
          }
          landing = nextStep as HttpFollowOutcome.LandingPage
        }
      }
    }

    // Advance through intermediate SAMLRequest / SAMLResponse / session-init relay forms
    var relayGuard = 0
    while (relayGuard < 6) {
      relayGuard += 1
      val forms = parseHtmlForms(landing.html)
      val samlResponseForm = forms.firstOrNull { it.hasField("SAMLResponse") }
      if (samlResponseForm != null) {
        val posted = submitParsedForm(client, landing.url, samlResponseForm)
        if (posted is HttpFollowOutcome.TokenCaptured) {
          return posted
        }
        landing = posted as HttpFollowOutcome.LandingPage
        continue
      }

      // Do not auto-submit the credential login form as a generic relay
      val isCredentialForm = forms.any {
        it.hasField("Ecom_User_ID") || it.hasField("Ecom_Password")
      }
      if (isCredentialForm) {
        break
      }

      val relayForm = forms.firstOrNull { form ->
        form.hasField("SAMLRequest") ||
          form.hasField("option") ||
          form.action.contains("nidp", ignoreCase = true) ||
          form.action.contains("saml", ignoreCase = true) ||
          form.action.contains("panopto", ignoreCase = true)
      } ?: forms.firstOrNull { it.action.isNotBlank() && landing.url.host.equals(NIDP_HOST, ignoreCase = true) }

      if (relayForm == null) {
        break
      }

      val nextUrl = resolveFormActionUrl(landing.url, relayForm.action) ?: break
      if (nextUrl == landing.url && relayForm.fields.isEmpty()) {
        break
      }
      val posted = submitParsedForm(client, landing.url, relayForm)
      if (posted is HttpFollowOutcome.TokenCaptured) {
        return posted
      }
      landing = posted as HttpFollowOutcome.LandingPage
    }

    return landing
  }

  private fun authenticateOnNidpForm(
    client: OkHttpClient,
    ssoUrl: HttpUrl,
    username: String,
    idNumber: String,
    password: String,
  ): HttpFollowOutcome {
    if (!ssoUrl.isHttps || !ssoUrl.host.equals(NIDP_HOST, ignoreCase = true)) {
      throw NidpAuthError(
        "UNTRUSTED_SSO_HOST",
        "Refusing to submit TAU credentials to non-NIDP host: ${ssoUrl.scheme}://${ssoUrl.host}",
      )
    }

    val initBody = FormBody.Builder()
      .add("option", "credential")
      .add("initiateLoginSequence", "true")
      .add("isAjax", "true")
      .build()
    client.newCall(
      Request.Builder()
        .url(ssoUrl)
        .post(initBody)
        .header("User-Agent", BROWSER_USER_AGENT)
        .build(),
    ).execute().use { _ -> }

    val credBody = FormBody.Builder()
      .add("option", "credential")
      .add("isAjax", "true")
      .add("Ecom_User_ID", username)
      .add("Ecom_User_Pid", idNumber)
      .add("Ecom_Password", password)
      .build()

    val credText = client.newCall(
      Request.Builder()
        .url(ssoUrl)
        .post(credBody)
        .header("User-Agent", BROWSER_USER_AGENT)
        .build(),
    ).execute().use { res ->
      res.body?.string().orEmpty()
    }

    val compactCredText = credText.replace(Regex("\\s+"), "")
    if (compactCredText.contains("\"isError\":true", ignoreCase = true) ||
      compactCredText.contains("WRONG_USERNAME_OR_PASSWORD", ignoreCase = true)
    ) {
      throw NidpAuthError("INVALID_CREDENTIALS", "Wrong username, ID number, or password.")
    }

    val postAuthStep = executeAndFollowForToken(
      client,
      Request.Builder()
        .url(ssoUrl)
        .get()
        .header("User-Agent", BROWSER_USER_AGENT)
        .build(),
    )
    if (postAuthStep is HttpFollowOutcome.TokenCaptured) {
      return postAuthStep
    }

    val assertionPage = postAuthStep as HttpFollowOutcome.LandingPage
    val assertionForms = parseHtmlForms(assertionPage.html)
    val samlForm = assertionForms.firstOrNull { it.hasField("SAMLResponse") }
      ?: throw NidpAuthError("SAML_ASSERTION_MISSING", "Failed to locate SAMLResponse form after NIDP login.")

    return submitParsedForm(client, assertionPage.url, samlForm)
  }

  private fun verifyPanoptoSessionServerSide(client: OkHttpClient): Boolean {
    try {
      val homeReq = Request.Builder()
        .url("https://tau.cloud.panopto.eu/Panopto/Pages/Home.aspx")
        .get()
        .header("User-Agent", BROWSER_USER_AGENT)
        .build()
      val homeStep = executeAndFollowForToken(client, homeReq)
      if (homeStep is HttpFollowOutcome.LandingPage) {
        val redirectedToLogin = homeStep.url.encodedPath.contains("/Auth/Login.aspx", ignoreCase = true)
        if (!redirectedToLogin &&
          homeStep.statusCode in 200..299 &&
          (PANOPTO_AUTH_TRUE_REGEX.containsMatchIn(homeStep.html) || PANOPTO_USER_ID_REGEX.containsMatchIn(homeStep.html))
        ) {
          return true
        }
        if (redirectedToLogin || PANOPTO_AUTH_FALSE_REGEX.containsMatchIn(homeStep.html)) {
          return false
        }
      }
    } catch (_: Throwable) {
    }

    try {
      val probeBody = """{"queryParameters":{"maxResults":5,"page":0}}"""
        .toRequestBody("application/json; charset=utf-8".toMediaType())
      val probeReq = Request.Builder()
        .url("https://tau.cloud.panopto.eu/Panopto/Services/Data.svc/GetSessions")
        .post(probeBody)
        .header("User-Agent", BROWSER_USER_AGENT)
        .header("Accept", "application/json")
        .build()
      client.newCall(probeReq).execute().use { res ->
        if (!res.isSuccessful) return false
        val body = res.body?.string().orEmpty()
        if (!body.contains("\"Results\"", ignoreCase = true)) return false
        val hasEmptyResultsOnly = Regex("\"Results\"\\s*:\\s*\\[\\s*\\]").containsMatchIn(body)
        if (hasEmptyResultsOnly) return false
        val onlyDemo = body.contains("open2019", ignoreCase = true) ||
          body.contains("Get Started with Panopto", ignoreCase = true)
        return !onlyDemo
      }
    } catch (_: Throwable) {
      return false
    }
  }

  @ReactMethod
  fun ensurePanoptoSso(
    username: String?,
    idNumber: String?,
    password: String?,
    forceRefresh: Boolean,
    sampleCourseId: Double,
    promise: Promise,
  ) {
    val startEpoch = cookieClearEpoch.get()
    ioExecutor.execute {
      synchronized(ssoAuthLock) {
      try {
        if (cookieClearEpoch.get() != startEpoch) {
          promise.reject("SESSION_CLEARED", "Cookies were cleared during Panopto SSO handshake.")
          return@execute
        }
        val cookieManager = getSafeCookieManager()
        val client = buildHybridOkHttpClient(cookieManager, startEpoch)
        val hasCreds =
          !username.isNullOrBlank() && !idNumber.isNullOrBlank() && !password.isNullOrBlank()

        if (!forceRefresh && hasAnyPanoptoAspxAuthCookie(cookieManager) && verifyPanoptoSessionServerSide(client)) {
          if (cookieClearEpoch.get() != startEpoch) {
            promise.reject("SESSION_CLEARED", "Cookies were cleared during Panopto SSO handshake.")
            return@execute
          }
          flushCookieManagerQuietly(cookieManager, startEpoch)
          val result = Arguments.createMap().apply {
            putBoolean("authenticated", true)
            putBoolean("needsInteractiveSso", false)
          }
          promise.resolve(result)
          return@execute
        }

        var needsInteractive = false

        fun runPanoptoBounceChain(startUrl: String): Boolean {
          if (cookieClearEpoch.get() != startEpoch) return false
          val initialHttpUrl = startUrl.toHttpUrlOrNull() ?: return false
          val step = executeAndFollowForToken(
            client,
            Request.Builder()
              .url(initialHttpUrl)
              .get()
              .header("User-Agent", BROWSER_USER_AGENT)
              .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
              .build(),
          )
          if (step !is HttpFollowOutcome.LandingPage) return false

          var landing: HttpFollowOutcome.LandingPage = step
          var guard = 0
          while (guard < 5) {
            if (cookieClearEpoch.get() != startEpoch) return false
            guard += 1
            val advanced = advanceMoodleAndSamlForms(client, landing)
            if (advanced !is HttpFollowOutcome.LandingPage) break
            landing = advanced

            val forms = parseHtmlForms(landing.html)
            val isCredPrompt = forms.any { it.hasField("Ecom_User_ID") || it.hasField("Ecom_Password") }
            if (isCredPrompt) {
              if (!hasCreds) {
                needsInteractive = true
                return false
              }
              if (cookieClearEpoch.get() != startEpoch) return false
              val authRes = authenticateOnNidpForm(client, landing.url, username!!, idNumber!!, password!!)
              if (authRes !is HttpFollowOutcome.LandingPage) break
              landing = authRes
              continue
            }

            if (PANOPTO_URL_REGEX.containsMatchIn(landing.url.toString()) &&
              !landing.url.encodedPath.contains("/Auth/Login.aspx", ignoreCase = true)
            ) {
              break
            }
          }

          if (cookieClearEpoch.get() != startEpoch) return false
          flushCookieManagerQuietly(cookieManager, startEpoch)
          return verifyPanoptoSessionServerSide(client)
        }

        // Strategy 1: Panopto Auth/Login.aspx Moodle external provider bounce (?instance=Moodle<year>&AllowBounce=true)
        var authed = false
        try {
          val loginStep = executeAndFollowForToken(
            client,
            Request.Builder()
              .url("https://tau.cloud.panopto.eu/Panopto/Pages/Auth/Login.aspx")
              .get()
              .header("User-Agent", BROWSER_USER_AGENT)
              .build(),
          )
          if (loginStep is HttpFollowOutcome.LandingPage) {
            val currentYear = Calendar.getInstance().get(Calendar.YEAR).toString()
            val providerCandidates = PANOPTO_LOGIN_OPTION_REGEX.findAll(loginStep.html)
              .map { it.groupValues[1].trim() }
              .toList()
            val selectedProvider = providerCandidates.firstOrNull { it.equals("Moodle$currentYear", ignoreCase = true) }
              ?: providerCandidates.firstOrNull()
              ?: "Moodle$currentYear"
            val bounceUrl =
              "https://tau.cloud.panopto.eu/Panopto/Pages/Auth/Login.aspx?instance=${URLEncoder.encode(selectedProvider, "UTF-8")}&AllowBounce=true"
            authed = runPanoptoBounceChain(bounceUrl)
          }
        } catch (err: NidpAuthError) {
          if (err.code == "INVALID_CREDENTIALS") {
            promise.reject(err.code, err.message)
            return@execute
          }
        } catch (_: Throwable) {
        }

        // Strategy 2: Moodle block_panopto SSO.php endpoint fallback
        if (!authed && !needsInteractive && cookieClearEpoch.get() == startEpoch) {
          try {
            val cid = if (sampleCourseId > 0) sampleCourseId.toLong() else 0L
            val ssoUrl = if (cid > 0L) {
              "$MOODLE_BASE_URL/blocks/panopto/SSO.php?course_id=$cid"
            } else {
              "$MOODLE_BASE_URL/blocks/panopto/SSO.php"
            }
            authed = runPanoptoBounceChain(ssoUrl)
          } catch (err: NidpAuthError) {
            promise.reject(err.code, err.message)
            return@execute
          } catch (_: Throwable) {
          }
        }

        if (cookieClearEpoch.get() != startEpoch) {
          promise.reject("SESSION_CLEARED", "Cookies were cleared during Panopto SSO handshake.")
          return@execute
        }
        if (authed) {
          flushCookieManagerQuietly(cookieManager, startEpoch)
        }
        val result = Arguments.createMap().apply {
          putBoolean("authenticated", authed)
          putBoolean("needsInteractiveSso", !authed && (needsInteractive || !hasCreds))
        }
        promise.resolve(result)
      } catch (err: Throwable) {
        promise.reject(
          "PANOPTO_SSO_FAILED",
          err.message ?: "Native Panopto SSO handshake failed.",
          err,
        )
      }
      }
    }
  }

  // ── 5. Non-Redirecting OkHttp + CookieManager Hybrid Moodle Mobile Token Launch ──

  @ReactMethod
  fun fetchMoodleMobileTokenViaLaunch(
    username: String?,
    idNumber: String?,
    password: String?,
    promise: Promise,
  ) {
    val startEpoch = cookieClearEpoch.get()
    ioExecutor.execute {
      synchronized(ssoAuthLock) {
      try {
        if (cookieClearEpoch.get() != startEpoch) {
          promise.reject("SESSION_CLEARED", "Cookies were cleared during Moodle token launch.")
          return@execute
        }
        val cookieManager = getSafeCookieManager()
        val client = buildHybridOkHttpClient(cookieManager, startEpoch)

        val passport = UUID.randomUUID().toString().replace("-", "")
        val launchUrl = "$MOODLE_BASE_URL/admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=$passport"
        val initialHttpUrl = launchUrl.toHttpUrlOrNull()
          ?: throw IOException("Invalid Moodle launch URL")

        val initialReq = Request.Builder()
          .url(initialHttpUrl)
          .get()
          .header("User-Agent", BROWSER_USER_AGENT)
          .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
          .build()

        var step = executeAndFollowForToken(client, initialReq)
        if (cookieClearEpoch.get() != startEpoch) {
          promise.reject("SESSION_CLEARED", "Cookies were cleared during Moodle token launch.")
          return@execute
        }
        if (step is HttpFollowOutcome.TokenCaptured) {
          flushCookieManagerQuietly(cookieManager, startEpoch)
          resolveTokenOutcome(promise, step)
          return@execute
        }

        step = advanceMoodleAndSamlForms(client, step as HttpFollowOutcome.LandingPage)
        if (cookieClearEpoch.get() != startEpoch) {
          promise.reject("SESSION_CLEARED", "Cookies were cleared during Moodle token launch.")
          return@execute
        }
        if (step is HttpFollowOutcome.TokenCaptured) {
          flushCookieManagerQuietly(cookieManager, startEpoch)
          resolveTokenOutcome(promise, step)
          return@execute
        }

        val landing = step as HttpFollowOutcome.LandingPage

        // Check if credentials are available for NIDP authentication
        val hasCreds =
          !username.isNullOrBlank() && !idNumber.isNullOrBlank() && !password.isNullOrBlank()
        if (!hasCreds) {
          promise.reject("NO_ACTIVE_SESSION", "No active Moodle/SSO session and no stored credentials provided.")
          return@execute
        }

        // Strict HTTPS + exact nidp.tau.ac.il host guard before ever transmitting credentials
        var finalStep = try {
          authenticateOnNidpForm(client, landing.url, username!!, idNumber!!, password!!)
        } catch (authErr: NidpAuthError) {
          promise.reject(authErr.code, authErr.message)
          return@execute
        }
        if (cookieClearEpoch.get() != startEpoch) {
          promise.reject("SESSION_CLEARED", "Cookies were cleared during Moodle token launch.")
          return@execute
        }
        if (finalStep is HttpFollowOutcome.LandingPage) {
          finalStep = advanceMoodleAndSamlForms(client, finalStep)
        }
        if (cookieClearEpoch.get() != startEpoch) {
          promise.reject("SESSION_CLEARED", "Cookies were cleared during Moodle token launch.")
          return@execute
        }
        if (finalStep is HttpFollowOutcome.TokenCaptured) {
          flushCookieManagerQuietly(cookieManager, startEpoch)
          resolveTokenOutcome(promise, finalStep)
          return@execute
        }

        promise.reject(
          "TOKEN_LAUNCH_FAILED",
          "Completed SAML flow without receiving a moodlemobile:// token redirect.",
        )
      } catch (err: Throwable) {
        promise.reject(
          "TOKEN_LAUNCH_FAILED",
          err.message ?: "Native Moodle token launch flow failed.",
          err,
        )
      }
      }
    }
  }

  // ── Internal Helpers ───────────────────────────────────────────────────────

  private fun executeAndFollowForToken(
    client: OkHttpClient,
    initialRequest: Request,
  ): HttpFollowOutcome {
    var currentReq = initialRequest
    for (hop in 0 until MAX_REDIRECT_HOPS) {
      val nextReq: Request = client.newCall(currentReq).execute().use { response ->
        val code = response.code
        if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
          val location = response.header("Location")?.trim()
          if (location.isNullOrEmpty()) {
            return HttpFollowOutcome.LandingPage(
              url = currentReq.url,
              statusCode = code,
              html = response.body?.string().orEmpty(),
            )
          }

          val directToken = extractMoodleTokenFromUrl(location)
          if (directToken != null) {
            return HttpFollowOutcome.TokenCaptured(
              token = directToken.token,
              privateToken = directToken.privateToken,
              redirectUrl = location,
            )
          }
          if (location.startsWith("moodlemobile://", ignoreCase = true) ||
            location.startsWith("moodleapp://", ignoreCase = true)
          ) {
            throw IOException("Captured custom scheme redirect without decodable token.")
          }

          val nextUrl = currentReq.url.resolve(location)
            ?: throw IOException("Unable to resolve redirect Location: $location")

          val nextBuilder = Request.Builder()
            .url(nextUrl)
            .header("User-Agent", BROWSER_USER_AGENT)
            .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")

          if ((code == 307 || code == 308) && currentReq.method.equals("POST", ignoreCase = true)) {
            val prevBody = currentReq.body ?: "".toRequestBody("application/x-www-form-urlencoded".toMediaType())
            nextBuilder.post(prevBody)
          } else {
            nextBuilder.get()
          }
          nextBuilder.build()
        } else {
          val bodyHtml = response.body?.string().orEmpty()
          val inlineMatch = MOBILE_TOKEN_SCHEME_REGEX.find(bodyHtml)
          if (inlineMatch != null) {
            val matchedUrl = decodeHtmlEntities(inlineMatch.value)
            val inlineToken = extractMoodleTokenFromUrl(matchedUrl)
            if (inlineToken != null) {
              return HttpFollowOutcome.TokenCaptured(
                token = inlineToken.token,
                privateToken = inlineToken.privateToken,
                redirectUrl = matchedUrl,
              )
            }
          }

          return HttpFollowOutcome.LandingPage(
            url = currentReq.url,
            statusCode = code,
            html = bodyHtml,
          )
        }
      }
      currentReq = nextReq
    }
    throw IOException("Exceeded maximum redirect hops ($MAX_REDIRECT_HOPS)")
  }

  private fun submitParsedForm(
    client: OkHttpClient,
    baseUrl: HttpUrl,
    form: ParsedHtmlForm,
  ): HttpFollowOutcome {
    val actionUrl = resolveFormActionUrl(baseUrl, form.action)
      ?: throw IOException("Unable to resolve form action URL: ${form.action}")
    val formBodyBuilder = FormBody.Builder()
    for ((name, value) in form.fields) {
      formBodyBuilder.add(name, value)
    }
    val req = Request.Builder()
      .url(actionUrl)
      .post(formBodyBuilder.build())
      .header("User-Agent", BROWSER_USER_AGENT)
      .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
      .build()
    return executeAndFollowForToken(client, req)
  }

  private fun resolveFormActionUrl(baseUrl: HttpUrl, rawAction: String): HttpUrl? {
    val decoded = decodeHtmlEntities(rawAction).trim()
    if (decoded.isEmpty()) {
      return baseUrl
    }
    return baseUrl.resolve(decoded)
  }

  /**
   * Parses all `<form>...</form>` blocks independently so pages containing multiple forms
   * (e.g. navigation/search forms alongside SAML hidden forms) never mix unrelated inputs.
   */
  private fun parseHtmlForms(html: String): List<ParsedHtmlForm> {
    if (html.isBlank()) return emptyList()
    val forms = ArrayList<ParsedHtmlForm>()
    for (formMatch in FORM_BLOCK_REGEX.findAll(html)) {
      val openAttrs = formMatch.groupValues[1]
      val innerHtml = formMatch.groupValues[2]
      val actionMatch = FORM_ACTION_REGEX.find(openAttrs)
      val rawAction = if (actionMatch != null) {
        firstNonEmptyGroup(actionMatch)
      } else {
        ""
      }

      val fields = ArrayList<Pair<String, String>>()
      for (inputMatch in INPUT_TAG_REGEX.findAll(innerHtml)) {
        val attrs = inputMatch.groupValues[1]
        val typeVal = ATTR_TYPE_REGEX.find(attrs)?.let { firstNonEmptyGroup(it) }?.lowercase() ?: ""
        if (typeVal == "submit" || typeVal == "button" || typeVal == "image" || typeVal == "reset") {
          continue
        }
        val nameMatch = ATTR_NAME_REGEX.find(attrs) ?: continue
        val rawName = firstNonEmptyGroup(nameMatch)
        if (rawName.isEmpty()) continue
        val valMatch = ATTR_VALUE_REGEX.find(attrs)
        val rawValue = if (valMatch != null) firstNonEmptyGroup(valMatch) else ""
        fields.add(decodeHtmlEntities(rawName) to decodeHtmlEntities(rawValue))
      }

      forms.add(
        ParsedHtmlForm(
          action = decodeHtmlEntities(rawAction),
          fields = fields,
          rawHtml = innerHtml,
        ),
      )
    }
    return forms
  }

  private fun firstNonEmptyGroup(match: MatchResult): String {
    for (idx in 1 until match.groupValues.size) {
      if (match.groups[idx] != null) {
        return match.groupValues[idx]
      }
    }
    return ""
  }

  /**
   * Extracts and Base64-decodes the Moodle `wstoken` and optional `privatetoken`
   * from `moodlemobile://token=<payload>` while strictly preserving `+` characters
   * (unlike `URLDecoder.decode`, which turns `+` into space).
   */
  private fun extractMoodleTokenFromUrl(url: String): ExtractedMoodleToken? {
    val match = MOBILE_TOKEN_SCHEME_REGEX.find(url) ?: return null
    var rawPayload = match.groupValues[1].trim()
    if (rawPayload.isEmpty()) return null

    if (rawPayload.contains('%')) {
      rawPayload = percentDecodePreservingPlus(rawPayload)
    }

    val normalizedB64 = rawPayload
      .replace('-', '+')
      .replace('_', '/')
      .trim()

    val decodedBytes = try {
      Base64.decode(normalizedB64, Base64.DEFAULT)
    } catch (_: Throwable) {
      return null
    }
    val decoded = String(decodedBytes, Charsets.UTF_8)
    val parts = decoded.split(":::")
    val candidate = (if (parts.size > 1) parts[1] else parts[0]).trim()
    if (candidate.length < 32 || candidate.startsWith("web_session_")) {
      return null
    }
    val privateToken = if (parts.size > 2) parts[2].trim().ifEmpty { null } else null
    return ExtractedMoodleToken(token = candidate, privateToken = privateToken)
  }

  private fun percentDecodePreservingPlus(input: String): String {
    return HEX_PERCENT_REGEX.replace(input) { matchResult ->
      val hexSeq = matchResult.value
      val byteCount = hexSeq.length / 3
      val bytes = ByteArray(byteCount)
      for (i in 0 until byteCount) {
        val hexPair = hexSeq.substring(i * 3 + 1, i * 3 + 3)
        bytes[i] = hexPair.toInt(16).toByte()
      }
      String(bytes, Charsets.UTF_8)
    }
  }

  private fun decodeHtmlEntities(input: String): String {
    if (!input.contains('&')) return input
    var out = input
      .replace("&amp;", "&")
      .replace("&quot;", "\"")
      .replace("&#039;", "'")
      .replace("&#39;", "'")
      .replace("&apos;", "'")
      .replace("&lt;", "<")
      .replace("&gt;", ">")

    out = Regex("&#x([0-9a-fA-F]+);").replace(out) { m ->
      val codePoint = m.groupValues[1].toIntOrNull(16)
      if (codePoint != null) String(Character.toChars(codePoint)) else m.value
    }
    out = Regex("&#(\\d+);").replace(out) { m ->
      val codePoint = m.groupValues[1].toIntOrNull(10)
      if (codePoint != null) String(Character.toChars(codePoint)) else m.value
    }
    return out
  }

  private fun resolveTokenOutcome(promise: Promise, outcome: HttpFollowOutcome.TokenCaptured) {
    val map = Arguments.createMap().apply {
      putString("token", outcome.token)
      putString("redirectUrl", outcome.redirectUrl)
      if (!outcome.privateToken.isNullOrBlank()) {
        putString("privateToken", outcome.privateToken)
      }
    }
    promise.resolve(map)
  }

  private fun getSafeCookieManager(): CookieManager? {
    return try {
      CookieManager.getInstance()
    } catch (_: Throwable) {
      null
    }
  }

  private fun flushCookieManagerQuietly(cookieManager: CookieManager?, startEpoch: Long? = null) {
    if (startEpoch != null && cookieClearEpoch.get() != startEpoch) {
      return
    }
    try {
      cookieManager?.flush()
    } catch (_: Throwable) {
    }
  }

  private fun containsNonEmptyCookie(cookieHeader: String?, targetName: String): Boolean {
    if (cookieHeader.isNullOrBlank()) return false
    for (part in cookieHeader.split(';')) {
      val trimmed = part.trim()
      val eq = trimmed.indexOf('=')
      if (eq > 0) {
        val name = trimmed.substring(0, eq).trim()
        val value = trimmed.substring(eq + 1).trim()
        if (name.equals(targetName, ignoreCase = true) &&
          value.isNotEmpty() &&
          !value.equals("deleted", ignoreCase = true)
        ) {
          return true
        }
      }
    }
    return false
  }

  private fun resolveLocalFile(sourcePath: String): File? {
    val trimmed = sourcePath.trim()
    if (trimmed.startsWith("content://", ignoreCase = true)) {
      return null
    }
    if (trimmed.startsWith("file://", ignoreCase = true)) {
      val parsedPath = Uri.parse(trimmed).path
      if (!parsedPath.isNullOrEmpty()) {
        return File(parsedPath)
      }
      return File(Uri.decode(trimmed.removePrefix("file://")))
    }
    return File(trimmed)
  }

  private fun canReadSourcePath(sourcePath: String): Boolean {
    val trimmed = sourcePath.trim()
    if (trimmed.startsWith("content://", ignoreCase = true)) {
      return try {
        reactApplicationContext.contentResolver.openInputStream(Uri.parse(trimmed))?.use { true } ?: false
      } catch (_: Throwable) {
        false
      }
    }
    val file = resolveLocalFile(trimmed) ?: return false
    return file.exists() && file.isFile && file.canRead()
  }

  private fun openSourceInputStream(sourcePath: String): InputStream {
    val trimmed = sourcePath.trim()
    if (trimmed.startsWith("content://", ignoreCase = true)) {
      return reactApplicationContext.contentResolver.openInputStream(Uri.parse(trimmed))
        ?: throw IOException("Unable to open content URI input stream: $trimmed")
    }
    val file = resolveLocalFile(trimmed)
      ?: throw IOException("Invalid source path: $trimmed")
    if (!file.exists()) {
      throw IOException("Source file does not exist: ${file.absolutePath}")
    }
    return FileInputStream(file)
  }

  private fun copyStream64K(input: InputStream, output: java.io.OutputStream) {
    val buffer = ByteArray(IO_BUFFER_SIZE)
    while (true) {
      val read = input.read(buffer)
      if (read < 0) break
      if (read > 0) {
        output.write(buffer, 0, read)
      }
    }
  }
}
