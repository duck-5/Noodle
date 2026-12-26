import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  canAttemptAutoReauth,
  classifyAuthTarget,
  isSessionRecentlyVerified,
} from '@tautracker/moodle-client';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  ExternalLinkIcon,
  InfoIcon,
  RefreshIcon,
  ShieldIcon,
} from '@/components/icons/NoodleIcons';
import { usePreferences } from '@/hooks/use-preferences';
import { useAppState } from '@/hooks/use-app-state';
import {
  clearCredentials,
  getStoredCredentials,
  type MoodleCredentials,
} from '@/services/auth';
import {
  openUrlExternallyWithAuth,
  registerInAppBrowserHandler,
  unregisterInAppBrowserHandler,
  type InAppBrowserRequest,
} from '@/services/moodleLink';
import { flushCookiesNative } from '@/services/nativeBridge';
import {
  SESSION_RECENT_TTL_MS,
  getMobileSessionKeepAliveState,
  keepMobileSessionsAlive,
  tripMobileInvalidCredentialsBreaker,
} from '@/services/sessionKeepAlive';

const SESSION_PREFLIGHT_TIMEOUT_MS = 6000;

function getNativeWebViewComponent(): React.ComponentType<any> | null {
  if (Platform.OS === 'web') {
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-webview');
    return mod?.WebView || mod?.default || null;
  } catch {
    return null;
  }
}

const NativeWebView = getNativeWebViewComponent();

function extractDomainLabel(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname || rawUrl;
  } catch {
    return rawUrl;
  }
}

function isExpectedAuthHelperHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (!host) return false;
  if (host === 'nidp.tau.ac.il' || host === 'panopto.eu' || host === 'panopto.tau.ac.il') {
    return true;
  }
  if (host.endsWith('.panopto.eu') || host.endsWith('.panopto.tau.ac.il')) {
    return true;
  }
  return host === 'moodle.tau.ac.il' || host.endsWith('.moodle.tau.ac.il');
}

function isLoginOrIdpUrl(rawUrl: string): boolean {
  const lower = (rawUrl || '').toLowerCase();
  return (
    lower.includes('/panopto/pages/auth/login.aspx') ||
    lower.includes('/login/index.php') ||
    lower.includes('/auth/saml2/') ||
    lower.includes('nidp.tau.ac.il')
  );
}

export function buildInAppAuthHelperJs(
  creds: MoodleCredentials | null,
  options: {
    allowNidpSubmit: boolean;
    allowExtLoginClick: boolean;
    allowMoodleSamlClick: boolean;
  }
): string {
  const safeCredsJson = JSON.stringify({
    username: creds?.username || '',
    idNumber: creds?.idNumber || '',
    password: creds?.password || '',
  }).replace(/</g, '\\u003c');
  const allowNidpSubmit = options.allowNidpSubmit ? 'true' : 'false';
  const allowExtLoginClick = options.allowExtLoginClick ? 'true' : 'false';
  const allowMoodleSamlClick = options.allowMoodleSamlClick ? 'true' : 'false';

  return `(function() {
  try {
    var creds = ${safeCredsJson};
    var allowNidpSubmit = ${allowNidpSubmit};
    var allowExtLoginClick = ${allowExtLoginClick};
    var allowMoodleSamlClick = ${allowMoodleSamlClick};
    var now = Date.now();
    var host = (window.location.hostname || '').toLowerCase();
    var href = window.location.href || '';
    var lowerHref = href.toLowerCase();

    function postMsg(payload) {
      if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === 'function') {
        window.ReactNativeWebView.postMessage(JSON.stringify(payload));
      }
    }

    // 1. Panopto Login.aspx: select Moodle<year> provider and click external login once
    if ((host.indexOf('panopto.eu') !== -1 || host.indexOf('panopto.tau.ac.il') !== -1) && lowerHref.indexOf('/auth/login.aspx') !== -1) {
      var pUser = window.Panopto && window.Panopto.user;
      var isAuth = Boolean(
        pUser &&
        pUser.isAuthenticated &&
        pUser.userId &&
        String(pUser.userId) !== '00000000-0000-0000-0000-000000000000'
      );
      if (isAuth) return true;

      var providerSelect = document.querySelector('#PageContentPlaceholder_loginControl_providerDropdown, select[id*="providerDropdown"]');
      if (providerSelect && (!providerSelect.value || providerSelect.value === 'panoptointernal')) {
        var options = Array.prototype.slice.call(providerSelect.options || []);
        var currentYear = String(new Date().getFullYear());
        var moodleOpt = null;
        for (var i = 0; i < options.length; i++) {
          if (options[i].value === 'Moodle' + currentYear) {
            moodleOpt = options[i];
            break;
          }
        }
        if (!moodleOpt) {
          for (var j = 0; j < options.length; j++) {
            if ((options[j].value || '').toLowerCase().indexOf('moodle') === 0) {
              moodleOpt = options[j];
              break;
            }
          }
        }
        if (moodleOpt) {
          providerSelect.value = moodleOpt.value;
          providerSelect.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }

      var extBtn = document.querySelector('#PageContentPlaceholder_loginControl_externalLoginButton, [id*="externalLoginButton"]');
      if (extBtn && allowExtLoginClick && !window.__noodleInAppExtClicked) {
        window.__noodleInAppExtClicked = true;
        postMsg({ type: 'PANOPTO_EXT_LOGIN_CLICKED' });
        extBtn.click();
      }
      return true;
    }

    // 2. Moodle /login/index.php: click SAML login button once
    if ((host === 'moodle.tau.ac.il' || host.endsWith('.moodle.tau.ac.il')) && lowerHref.indexOf('/login/') !== -1) {
      var samlBtn = document.querySelector('a[href*="/auth/saml2/login.php"], .login-btn, a.btn-primary');
      if (samlBtn && allowMoodleSamlClick && !window.__noodleInAppSamlClicked) {
        window.__noodleInAppSamlClicked = true;
        postMsg({ type: 'MOODLE_SAML_CLICKED' });
        samlBtn.click();
      }
      return true;
    }

    // 3. TAU NIDP portal (strict HTTPS + exact host guard)
    if (host === 'nidp.tau.ac.il' && (window.location.protocol || '').toLowerCase() === 'https:') {
      var errSelectors = [
        '#errormsg',
        '#error',
        '.errormsg',
        '.error-message',
        '.alert-danger',
        '[role="alert"]',
        '#credentialsError'
      ];
      var detectedErr = '';
      for (var k = 0; k < errSelectors.length; k++) {
        var errNode = document.querySelector(errSelectors[k]);
        if (errNode) {
          var txt = (errNode.textContent || '').trim();
          if (txt && /invalid|incorrect|wrong|error|failed|שגוי|לא תקינ|נכשל|סיסמ|משתמש/i.test(txt)) {
            detectedErr = txt;
            break;
          }
        }
      }
      if (!detectedErr && document.body) {
        var bodyTxt = (document.body.innerText || document.body.textContent || '');
        if (/wrong username|invalid credentials|שם משתמש או סיסמה שגויים|פרטי ההזדהות שגויים/i.test(bodyTxt)) {
          detectedErr = 'NIDP credential error';
        }
      }
      if (detectedErr) {
        postMsg({ type: 'NIDP_INVALID_CREDENTIALS', message: detectedErr });
        return true;
      }

      var userEl = document.querySelector('#Ecom_User_ID, input[name="Ecom_User_ID"]');
      var pidEl = document.querySelector('#Ecom_User_Pid, input[name="Ecom_User_Pid"]');
      var passEl = document.querySelector('#Ecom_Password, input[name="Ecom_Password"]');
      if (userEl && pidEl && passEl && allowNidpSubmit && creds && creds.username && creds.idNumber && creds.password) {
        if (!window.__noodleInAppNidpSubmittedAt || now - window.__noodleInAppNidpSubmittedAt > 10000) {
          window.__noodleInAppNidpSubmittedAt = now;
          var setField = function(el, val) {
            el.focus();
            var descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
            if (descriptor && descriptor.set) {
              descriptor.set.call(el, val);
            } else {
              el.value = val;
            }
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
          };
          setField(userEl, creds.username);
          setField(pidEl, creds.idNumber);
          setField(passEl, creds.password);

          postMsg({ type: 'NIDP_SUBMITTED' });

          var form = (passEl.closest && passEl.closest('form')) || document.querySelector('form');
          var submitBtn = document.querySelector(
            '#loginButton2, button[type="submit"], input[type="submit"], input[type="image"], [onclick*="submit" i], [onclick*="login" i]'
          ) || (form ? form.querySelector('button, input[type="button"]') : null);

          if (submitBtn) {
            submitBtn.click();
          } else if (form) {
            if (typeof form.requestSubmit === 'function') {
              form.requestSubmit();
            } else {
              form.submit();
            }
          }
        }
      }
      return true;
    }

    // 4. SAML auto-post relay form fallback
    var samlInput = document.querySelector('input[name="SAMLResponse"], input[name="SAMLRequest"], input[name="wresult"]');
    if (samlInput) {
      var relayForm = samlInput.closest ? samlInput.closest('form') : document.querySelector('form');
      if (relayForm && (!window.__noodleInAppSamlRelayAt || now - window.__noodleInAppSamlRelayAt > 3000)) {
        window.__noodleInAppSamlRelayAt = now;
        relayForm.submit();
      }
    }
  } catch (e) {}
  return true;
})();`;
}

export function AuthenticatedWebViewModal() {
  const { theme, isRtl, t } = usePreferences();
  const { settings } = useAppState();

  const [activeRequest, setActiveRequest] = useState<InAppBrowserRequest | null>(null);
  const [preparingSession, setPreparingSession] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentUrl, setCurrentUrl] = useState('');
  const [pageTitle, setPageTitle] = useState('');
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);

  const webViewRef = useRef<any>(null);
  const isMountedRef = useRef(true);
  const activeRequestIdRef = useRef(0);
  const currentUrlRef = useRef('');
  const keepAliveEnabledRef = useRef(settings.keepSessionsAlive);
  const nidpAttemptedRef = useRef(false);
  const extLoginClickCountRef = useRef(0);
  const moodleSamlClickedRef = useRef(false);

  useEffect(() => {
    keepAliveEnabledRef.current = settings.keepSessionsAlive;
  }, [settings.keepSessionsAlive]);

  const handleOpenRequest = useCallback(async (request: InAppBrowserRequest) => {
    if (!NativeWebView || Platform.OS === 'web') {
      await openUrlExternallyWithAuth(request.url);
      return;
    }

    const requestId = ++activeRequestIdRef.current;
    nidpAttemptedRef.current = false;
    extLoginClickCountRef.current = 0;
    moodleSamlClickedRef.current = false;

    setLoadError(null);
    setCanGoBack(false);
    setCanGoForward(false);
    currentUrlRef.current = request.url;
    setCurrentUrl(request.url);
    setPageTitle(request.title || extractDomainLabel(request.url));
    setActiveRequest(request);

    if (keepAliveEnabledRef.current) {
      const state = getMobileSessionKeepAliveState();
      const lastVerified =
        request.targetKind === 'panopto'
          ? state.panoptoLastVerifiedAt
          : state.moodleLastVerifiedAt;
      const recentlyVerified = isSessionRecentlyVerified(
        lastVerified,
        SESSION_RECENT_TTL_MS
      );

      if (!recentlyVerified) {
        setPreparingSession(true);
        let timeoutId: ReturnType<typeof setTimeout> | null = null;
        try {
          await Promise.race([
            keepMobileSessionsAlive({
              target: request.targetKind === 'panopto' ? 'panopto' : 'moodle',
              sampleCourseId: request.courseId,
            }),
            new Promise<void>((resolve) => {
              timeoutId = setTimeout(resolve, SESSION_PREFLIGHT_TIMEOUT_MS);
            }),
          ]);
        } catch {
          // Continue loading WebView even if preflight throws
        } finally {
          if (timeoutId !== null) {
            clearTimeout(timeoutId);
          }
          if (isMountedRef.current && activeRequestIdRef.current === requestId) {
            setPreparingSession(false);
          }
        }
        return;
      }
    }

    setPreparingSession(false);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const enabledCheck = () => keepAliveEnabledRef.current;
    registerInAppBrowserHandler(handleOpenRequest, enabledCheck);
    return () => {
      isMountedRef.current = false;
      unregisterInAppBrowserHandler(handleOpenRequest);
    };
  }, [handleOpenRequest]);

  const handleClose = useCallback(() => {
    activeRequestIdRef.current += 1;
    currentUrlRef.current = '';
    setActiveRequest(null);
    setPreparingSession(false);
    setLoading(false);
    setLoadError(null);
  }, []);

  const handleOpenExternal = useCallback(() => {
    const target = currentUrl || activeRequest?.url;
    if (!target) return;
    void openUrlExternallyWithAuth(target);
  }, [activeRequest?.url, currentUrl]);

  const handleLoadEnd = useCallback(
    async (event?: { nativeEvent?: { url?: string } }) => {
      setLoading(false);
      if (!activeRequest) return;
      const rawUrl =
        event?.nativeEvent?.url ||
        currentUrlRef.current ||
        currentUrl ||
        activeRequest.url;
      if (!rawUrl) return;
      if (event?.nativeEvent?.url) {
        currentUrlRef.current = event.nativeEvent.url;
      }

      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        return;
      }

      if (parsed.protocol !== 'https:') return;
      const host = parsed.hostname.toLowerCase();
      if (!isExpectedAuthHelperHost(host)) return;

      const isLoginPage = isLoginOrIdpUrl(rawUrl);
      if (!isLoginPage) {
        const targetKind = classifyAuthTarget(rawUrl);
        if (targetKind === 'moodle' || targetKind === 'panopto') {
          void flushCookiesNative().catch(() => false);
        }
        return;
      }

      if (!keepAliveEnabledRef.current) return;

      const state = getMobileSessionKeepAliveState();
      const reauthAllowed =
        canAttemptAutoReauth(state).reason !== 'credentials_invalidated';
      const isNidpHost = host === 'nidp.tau.ac.il';
      const requestId = activeRequestIdRef.current;
      let creds: MoodleCredentials | null = null;
      if (isNidpHost && reauthAllowed && !nidpAttemptedRef.current) {
        creds = await getStoredCredentials().catch(() => null);
        if (!isMountedRef.current || activeRequestIdRef.current !== requestId) return;
        let liveParsed: URL;
        try {
          liveParsed = new URL(currentUrlRef.current);
        } catch {
          return;
        }
        if (
          liveParsed.protocol !== 'https:' ||
          liveParsed.hostname.toLowerCase() !== 'nidp.tau.ac.il'
        ) {
          return;
        }
      }

      const js = buildInAppAuthHelperJs(isNidpHost ? creds : null, {
        allowNidpSubmit:
          isNidpHost && reauthAllowed && !nidpAttemptedRef.current && Boolean(creds),
        allowExtLoginClick: extLoginClickCountRef.current < 2,
        allowMoodleSamlClick: !moodleSamlClickedRef.current,
      });
      webViewRef.current?.injectJavaScript?.(js);
    },
    [activeRequest, currentUrl]
  );

  const handleNavigationStateChange = useCallback(
    (navState: {
      url?: string;
      title?: string;
      loading?: boolean;
      canGoBack?: boolean;
      canGoForward?: boolean;
    }) => {
      const nextUrl = navState?.url || '';
      if (nextUrl) {
        currentUrlRef.current = nextUrl;
        setCurrentUrl(nextUrl);
      }
      if (typeof navState?.loading === 'boolean') {
        setLoading(navState.loading);
      }
      if (typeof navState?.canGoBack === 'boolean') {
        setCanGoBack(navState.canGoBack);
      }
      if (typeof navState?.canGoForward === 'boolean') {
        setCanGoForward(navState.canGoForward);
      }
      if (navState?.title && !isLoginOrIdpUrl(nextUrl)) {
        const trimmedTitle = navState.title.trim();
        if (trimmedTitle && !/^https?:\/\//i.test(trimmedTitle)) {
          setPageTitle(trimmedTitle);
        }
      }

      if (nextUrl && navState?.loading === false && !isLoginOrIdpUrl(nextUrl)) {
        const targetKind = classifyAuthTarget(nextUrl);
        if (targetKind === 'moodle' || targetKind === 'panopto') {
          void flushCookiesNative().catch(() => false);
        }
      }
    },
    []
  );

  const handleShouldStartLoad = useCallback(
    (req: { url?: string }): boolean => {
      const url = (req?.url || '').trim();
      if (!url) return true;
      const lower = url.toLowerCase();

      if (
        lower.startsWith('moodlemobile://') ||
        lower.startsWith('moodleapp://') ||
        lower.startsWith('javascript:')
      ) {
        return false;
      }
      if (
        lower.startsWith('http://') ||
        lower.startsWith('https://') ||
        lower.startsWith('about:') ||
        lower.startsWith('blob:') ||
        lower.startsWith('data:')
      ) {
        return true;
      }

      if (
        lower.startsWith('mailto:') ||
        lower.startsWith('zoomus:') ||
        lower.startsWith('zoommtg:') ||
        lower.startsWith('panopto:')
      ) {
        void Linking.openURL(url).catch(() => {});
      }
      return false;
    },
    []
  );

  const handleMessage = useCallback((event: { nativeEvent?: { data?: string } }) => {
    const raw = event?.nativeEvent?.data;
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.type === 'NIDP_SUBMITTED') {
        nidpAttemptedRef.current = true;
      } else if (parsed?.type === 'NIDP_INVALID_CREDENTIALS') {
        nidpAttemptedRef.current = true;
        tripMobileInvalidCredentialsBreaker();
        void clearCredentials().catch(() => {});
      } else if (parsed?.type === 'PANOPTO_EXT_LOGIN_CLICKED') {
        extLoginClickCountRef.current += 1;
      } else if (parsed?.type === 'MOODLE_SAML_CLICKED') {
        moodleSamlClickedRef.current = true;
      }
    } catch {
      // Ignore non-JSON messages from page scripts
    }
  }, []);

  if (!activeRequest) {
    return null;
  }

  const rowDir = isRtl ? 'row-reverse' : 'row';
  const textAlign = isRtl ? 'right' : 'left';
  const displayDomain = extractDomainLabel(currentUrl || activeRequest.url);
  const headerTitle = pageTitle || activeRequest.title || displayDomain;

  return (
    <Modal
      visible={Boolean(activeRequest)}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={() => {
        if (canGoBack && !preparingSession) {
          webViewRef.current?.goBack?.();
        } else {
          handleClose();
        }
      }}
    >
      <SafeAreaView
        testID="inapp-webview-modal"
        style={[styles.safeArea, { backgroundColor: theme.background }]}
      >
        {/* Top Toolbar */}
        <View
          style={[
            styles.toolbar,
            {
              backgroundColor: theme.backgroundElement,
              borderBottomColor: theme.border,
              flexDirection: rowDir,
            },
          ]}
        >
          <TouchableOpacity
            testID="inapp-webview-close-btn"
            onPress={handleClose}
            style={[styles.iconBtn, { backgroundColor: theme.backgroundSelected }]}
            accessibilityLabel={t('close')}
          >
            <CloseIcon size={17} color={theme.text} />
          </TouchableOpacity>

          <View style={[styles.navGroup, { flexDirection: rowDir }]}>
            <TouchableOpacity
              testID="inapp-webview-back-btn"
              disabled={!canGoBack || preparingSession}
              onPress={() => webViewRef.current?.goBack?.()}
              style={[
                styles.iconBtn,
                {
                  backgroundColor: theme.background,
                  borderColor: theme.border,
                  borderWidth: 1,
                  opacity: canGoBack && !preparingSession ? 1 : 0.4,
                },
              ]}
              accessibilityLabel={t('webview_back')}
            >
              {isRtl ? (
                <ChevronRightIcon size={16} color={theme.text} />
              ) : (
                <ChevronLeftIcon size={16} color={theme.text} />
              )}
            </TouchableOpacity>

            <TouchableOpacity
              testID="inapp-webview-forward-btn"
              disabled={!canGoForward || preparingSession}
              onPress={() => webViewRef.current?.goForward?.()}
              style={[
                styles.iconBtn,
                {
                  backgroundColor: theme.background,
                  borderColor: theme.border,
                  borderWidth: 1,
                  opacity: canGoForward && !preparingSession ? 1 : 0.4,
                },
              ]}
              accessibilityLabel={t('webview_forward')}
            >
              {isRtl ? (
                <ChevronLeftIcon size={16} color={theme.text} />
              ) : (
                <ChevronRightIcon size={16} color={theme.text} />
              )}
            </TouchableOpacity>

            <TouchableOpacity
              testID="inapp-webview-reload-btn"
              disabled={preparingSession}
              onPress={() => {
                setLoadError(null);
                webViewRef.current?.reload?.();
              }}
              style={[
                styles.iconBtn,
                {
                  backgroundColor: theme.background,
                  borderColor: theme.border,
                  borderWidth: 1,
                  opacity: preparingSession ? 0.4 : 1,
                },
              ]}
              accessibilityLabel={t('webview_reload')}
            >
              <RefreshIcon size={15} color={theme.text} />
            </TouchableOpacity>
          </View>

          <View style={styles.titleCol}>
            <View style={[styles.titleRow, { flexDirection: rowDir }]}>
              <ShieldIcon size={13} color={theme.secondary} />
              <Text
                style={[styles.headerTitle, { color: theme.text, textAlign }]}
                numberOfLines={1}
              >
                {headerTitle}
              </Text>
            </View>
            <Text
              style={[styles.domainText, { color: theme.textSecondary, textAlign }]}
              numberOfLines={1}
            >
              {displayDomain}
            </Text>
          </View>

          <Pressable
            testID="inapp-webview-open-external-btn"
            onPress={handleOpenExternal}
            style={({ pressed }) => [
              styles.externalBtn,
              {
                backgroundColor: `${theme.primary}18`,
                borderColor: `${theme.primary}44`,
                flexDirection: rowDir,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
            accessibilityLabel={t('webview_open_external')}
          >
            <ExternalLinkIcon size={14} color={theme.primary} />
            <Text style={[styles.externalBtnText, { color: theme.primary }]} numberOfLines={1}>
              {t('webview_open_external')}
            </Text>
          </Pressable>
        </View>

        {/* Loading indicator bar */}
        {loading && !preparingSession ? (
          <View style={[styles.loadingBar, { backgroundColor: theme.backgroundElement, flexDirection: rowDir }]}>
            <ActivityIndicator size="small" color={theme.primary} />
            <Text style={[styles.loadingBarText, { color: theme.textSecondary }]} numberOfLines={1}>
              {currentUrl || activeRequest.url}
            </Text>
          </View>
        ) : null}

        {loadError ? (
          <View
            style={[
              styles.errorBanner,
              {
                backgroundColor: `${theme.danger}18`,
                borderBottomColor: theme.danger,
                flexDirection: rowDir,
              },
            ]}
          >
            <InfoIcon size={16} color={theme.danger} />
            <Text style={[styles.errorBannerText, { color: theme.danger, textAlign }]} numberOfLines={2}>
              {loadError}
            </Text>
            <TouchableOpacity
              onPress={() => {
                setLoadError(null);
                webViewRef.current?.reload?.();
              }}
              style={[styles.retryBtn, { backgroundColor: theme.danger, flexDirection: rowDir }]}
            >
              <RefreshIcon size={13} color={theme.onDanger} />
              <Text style={[styles.retryBtnText, { color: theme.onDanger }]}>
                {t('webview_reload')}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {preparingSession ? (
          <View testID="inapp-webview-preparing" style={styles.preparingWrap}>
            <ActivityIndicator size="large" color={theme.primary} />
            <Text style={[styles.preparingText, { color: theme.textSecondary }]}>
              {t('webview_preparing_session')}
            </Text>
          </View>
        ) : NativeWebView ? (
          <View style={styles.webviewWrap}>
            <NativeWebView
              ref={webViewRef}
              source={{ uri: activeRequest.url }}
              style={styles.webview}
              allowsFullscreenVideo={true}
              allowsInlineMediaPlayback={true}
              mediaPlaybackRequiresUserAction={false}
              allowsPictureInPictureMediaPlayback={true}
              thirdPartyCookiesEnabled={true}
              sharedCookiesEnabled={true}
              javaScriptEnabled={true}
              domStorageEnabled={true}
              setSupportMultipleWindows={false}
              originWhitelist={['https://*', 'http://*', 'moodlemobile://*', 'moodleapp://*']}
              onLoadStart={(e: { nativeEvent?: { url?: string } }) => {
                const nextUrl = e?.nativeEvent?.url;
                if (nextUrl) {
                  currentUrlRef.current = nextUrl;
                  setCurrentUrl(nextUrl);
                }
                setLoading(true);
                setLoadError(null);
              }}
              onLoadEnd={handleLoadEnd}
              onNavigationStateChange={handleNavigationStateChange}
              onShouldStartLoadWithRequest={handleShouldStartLoad}
              onFileDownload={(e: { nativeEvent?: { downloadUrl?: string } }) => {
                const dlUrl = e?.nativeEvent?.downloadUrl;
                if (dlUrl) {
                  void openUrlExternallyWithAuth(dlUrl);
                }
              }}
              onMessage={handleMessage}
              onError={(e: { nativeEvent?: { description?: string } }) => {
                setLoading(false);
                setLoadError(e?.nativeEvent?.description || t('webview_load_failed'));
              }}
              onHttpError={(e: { nativeEvent?: { statusCode?: number; description?: string } }) => {
                const code = e?.nativeEvent?.statusCode;
                if (code && code >= 400) {
                  setLoadError(
                    e?.nativeEvent?.description || `${t('webview_load_failed')} (${code})`
                  );
                }
              }}
            />
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  toolbar: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    alignItems: 'center',
    gap: 6,
  },
  navGroup: {
    alignItems: 'center',
    gap: 4,
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleCol: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 4,
  },
  titleRow: {
    alignItems: 'center',
    gap: 4,
  },
  headerTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    flex: 1,
  },
  domainText: {
    fontSize: 11,
  },
  externalBtn: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    gap: 4,
    maxWidth: 132,
  },
  externalBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  loadingBar: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    alignItems: 'center',
    gap: 8,
  },
  loadingBarText: {
    fontSize: 11,
    flex: 1,
  },
  errorBanner: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    alignItems: 'center',
    gap: 8,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  retryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 7,
    alignItems: 'center',
    gap: 4,
  },
  retryBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  preparingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
  },
  preparingText: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  webviewWrap: {
    flex: 1,
  },
  webview: {
    flex: 1,
  },
});
