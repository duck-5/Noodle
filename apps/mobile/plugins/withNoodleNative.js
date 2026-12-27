const fs = require('fs');
const path = require('path');

/**
 * Computes a monotonically increasing Android integer versionCode from a semver / dotted version string,
 * encoding an optional 4th numeric segment and prerelease channels (`alpha`, `beta`, `rc`) without collisions.
 * Formula: base = (major * 100000 + minor * 1000 + patch * 10 + fourth) * 100, plus channelOffset:
 * - alpha -> 1, alpha.0 -> 2, alpha.N -> 2 + clamp(N, 1, 27) (3..29)
 * - beta  -> 30, beta.0 -> 31, beta.N -> 31 + clamp(N, 1, 38) (32..69)
 * - rc    -> 70, rc.0   -> 71, rc.N   -> 71 + clamp(N, 1, 18) (72..89)
 * - final -> 90 (e.g., "4.3.1" -> 40301090, "4.3.1.1" -> 40301190)
 */
function computeAndroidVersionCode(rawVersion) {
  const clamp = (val, min, max) => Math.min(max, Math.max(min, val));
  const parsePart = (part) => {
    const parsed = parseInt(part, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  };
  const resolveChannelOffset = (match, unnumberedOffset, zeroOffset, maxN) => {
    if (!match || !match[1]) {
      return unnumberedOffset;
    }
    const n = parsePart(match[1]);
    return n === 0 ? zeroOffset : zeroOffset + clamp(n, 1, maxN);
  };

  const cleaned = String(rawVersion || '1.0.0')
    .trim()
    .replace(/^v/i, '')
    .split('+')[0];

  const dashIdx = cleaned.indexOf('-');
  const corePart = dashIdx >= 0 ? cleaned.slice(0, dashIdx) : cleaned;
  const prePart = dashIdx >= 0 ? cleaned.slice(dashIdx + 1).trim().toLowerCase() : '';

  const segments = corePart.split('.').map(parsePart);
  const major = segments[0] || 0;
  const minor = clamp(segments[1] || 0, 0, 99);
  const patch = clamp(segments[2] || 0, 0, 99);
  const fourth = clamp(segments[3] || 0, 0, 9);

  let channelOffset;
  if (prePart) {
    const alphaMatch = prePart.match(/^alpha(?:[.-]?(\d+))?/);
    const betaMatch = prePart.match(/^beta(?:[.-]?(\d+))?/);
    const rcMatch = prePart.match(/^rc(?:[.-]?(\d+))?/);
    if (alphaMatch) {
      channelOffset = resolveChannelOffset(alphaMatch, 1, 2, 27);
    } else if (betaMatch) {
      channelOffset = resolveChannelOffset(betaMatch, 30, 31, 38);
    } else if (rcMatch) {
      channelOffset = resolveChannelOffset(rcMatch, 70, 71, 18);
    } else {
      const numMatch = prePart.match(/(\d+)/);
      channelOffset = resolveChannelOffset(numMatch, 1, 2, 27);
    }
  } else {
    channelOffset = 90;
  }

  const base = (major * 100000 + minor * 1000 + patch * 10 + fourth) * 100;
  return Math.max(1, base + channelOffset);
}

function ensureUsesPermission(manifest, permissionName) {
  if (!Array.isArray(manifest['uses-permission'])) {
    manifest['uses-permission'] = [];
  }
  const exists = manifest['uses-permission'].some(
    (entry) => entry?.$?.['android:name'] === permissionName
  );
  if (!exists) {
    manifest['uses-permission'].push({
      $: { 'android:name': permissionName },
    });
  }
}

function intentSignature(intentObj) {
  const action = intentObj?.action?.[0]?.$?.['android:name'] || '';
  const categories = (intentObj?.category || [])
    .map((c) => c?.$?.['android:name'] || '')
    .sort()
    .join(',');
  const dataList = (intentObj?.data || [])
    .map((d) => {
      const scheme = d?.$?.['android:scheme'] || '';
      const mime = d?.$?.['android:mimeType'] || '';
      return `${scheme}:${mime}`;
    })
    .sort()
    .join(',');
  return `${action}|${categories}|${dataList}`;
}

function ensureQueriesIntents(manifest) {
  if (!Array.isArray(manifest.queries) || manifest.queries.length === 0) {
    manifest.queries = [{ intent: [] }];
  }
  const queriesRoot = manifest.queries[0];
  if (!Array.isArray(queriesRoot.intent)) {
    queriesRoot.intent = [];
  }

  const existingSignatures = new Set(queriesRoot.intent.map(intentSignature));
  const requiredIntents = [
    // Web & deep-link browsers (HTTPS / HTTP)
    {
      action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
      category: [{ $: { 'android:name': 'android.intent.category.BROWSABLE' } }],
      data: [{ $: { 'android:scheme': 'https' } }],
    },
    {
      action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
      category: [{ $: { 'android:name': 'android.intent.category.BROWSABLE' } }],
      data: [{ $: { 'android:scheme': 'http' } }],
    },
    // Chrome Custom Tabs for expo-web-browser Google OAuth
    {
      action: [{ $: { 'android:name': 'android.support.customtabs.action.CustomTabsService' } }],
    },
    // Native OS file viewers for NoodleNativeModule.openContentUri (Android 11+ package visibility)
    {
      action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
      data: [{ $: { 'android:mimeType': '*/*' } }],
    },
    // Native Android System File Explorer (ACTION_CREATE_DOCUMENT)
    {
      action: [{ $: { 'android:name': 'android.intent.action.CREATE_DOCUMENT' } }],
      category: [{ $: { 'android:name': 'android.intent.category.OPENABLE' } }],
      data: [{ $: { 'android:mimeType': '*/*' } }],
    },
    // Direct Zoom app & mailto handlers used by moodleLink.ts & Settings
    {
      action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
      data: [{ $: { 'android:scheme': 'zoomus' } }],
    },
    {
      action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
      data: [{ $: { 'android:scheme': 'mailto' } }],
    },
    {
      action: [{ $: { 'android:name': 'android.intent.action.SENDTO' } }],
      data: [{ $: { 'android:scheme': 'mailto' } }],
    },
  ];

  for (const intent of requiredIntents) {
    const sig = intentSignature(intent);
    if (!existingSignatures.has(sig)) {
      queriesRoot.intent.push(intent);
      existingSignatures.add(sig);
    }
  }
}

function patchMainApplicationSource(contents) {
  if (contents.includes('NoodleNativePackage()')) {
    return contents;
  }

  const applyAnchor = /PackageList\(this\)\.packages\.apply\s*\{/;
  if (!applyAnchor.test(contents)) {
    throw new Error(
      '[withNoodleNative] Failed to locate PackageList(this).packages.apply { ... } in MainApplication.kt'
    );
  }

  return contents.replace(
    applyAnchor,
    (match) => `${match}\n          add(NoodleNativePackage())`
  );
}

function patchAppBuildGradleSource(contents, versionName, versionCode) {
  let updated = contents;

  // 1. Synchronize versionCode and versionName in defaultConfig
  updated = updated.replace(
    /(\bversionCode\s+)\d+/,
    `$1${versionCode}`
  );
  updated = updated.replace(
    /(\bversionName\s+)"[^"]*"/,
    `$1"${versionName}"`
  );

  // 2. Inject release signingConfigs block reading environment variables / Gradle properties
  if (!updated.includes('NOODLE_UPLOAD_STORE_FILE')) {
    const debugSigningBlock = /(signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\n\s*\})/;
    if (!debugSigningBlock.test(updated)) {
      throw new Error(
        '[withNoodleNative] Failed to locate signingConfigs.debug block in android/app/build.gradle'
      );
    }

    const releaseSigningBlock = `
        release {
            def releaseStoreFile = System.getenv('NOODLE_UPLOAD_STORE_FILE') ?: findProperty('NOODLE_UPLOAD_STORE_FILE')
            def releaseStorePassword = System.getenv('ANDROID_KEYSTORE_PASSWORD') ?: findProperty('ANDROID_KEYSTORE_PASSWORD')
            def releaseKeyAlias = System.getenv('ANDROID_KEY_ALIAS') ?: findProperty('ANDROID_KEY_ALIAS')
            def releaseKeyPassword = System.getenv('ANDROID_KEY_PASSWORD') ?: findProperty('ANDROID_KEY_PASSWORD')
            if (releaseStoreFile && releaseStorePassword && releaseKeyAlias && releaseKeyPassword) {
                storeFile file(releaseStoreFile)
                storePassword releaseStorePassword.toString()
                keyAlias releaseKeyAlias.toString()
                keyPassword releaseKeyPassword.toString()
                enableV1Signing true
                enableV2Signing true
                enableV3Signing true
            }
        }`;

    updated = updated.replace(debugSigningBlock, `$1${releaseSigningBlock}`);

    // Replace `signingConfig signingConfigs.debug` inside `release { ... }`
    const releaseBuildTypeRegex = /(buildTypes\s*\{[\s\S]*?\brelease\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/;
    if (!releaseBuildTypeRegex.test(updated)) {
      throw new Error(
        '[withNoodleNative] Failed to locate release signingConfig in android/app/build.gradle'
      );
    }

    const releaseSigningSelection = [
      "def nonBlank = { val -> val != null && val.toString().trim().length() > 0 }",
      "            def hasReleaseKeystore = Boolean.valueOf(",
      "                nonBlank(System.getenv('NOODLE_UPLOAD_STORE_FILE') ?: findProperty('NOODLE_UPLOAD_STORE_FILE')) &&",
      "                nonBlank(System.getenv('ANDROID_KEYSTORE_PASSWORD') ?: findProperty('ANDROID_KEYSTORE_PASSWORD')) &&",
      "                nonBlank(System.getenv('ANDROID_KEY_ALIAS') ?: findProperty('ANDROID_KEY_ALIAS')) &&",
      "                nonBlank(System.getenv('ANDROID_KEY_PASSWORD') ?: findProperty('ANDROID_KEY_PASSWORD'))",
      "            )",
      "            def requireReleaseSigning = (System.getenv('NOODLE_REQUIRE_RELEASE_SIGNING') ?: findProperty('NOODLE_REQUIRE_RELEASE_SIGNING') ?: 'false').toString().toBoolean()",
      "            if (requireReleaseSigning && !hasReleaseKeystore) {",
      '                throw new GradleException("Release signing is required (NOODLE_REQUIRE_RELEASE_SIGNING=true), but keystore credentials are missing.")',
      "            }",
      "            signingConfig hasReleaseKeystore ? signingConfigs.release : signingConfigs.debug",
    ].join('\n            ');

    updated = updated.replace(releaseBuildTypeRegex, `$1${releaseSigningSelection}`);
  }

  // 3. Ensure explicit OkHttp compile/runtime dependency for NoodleNativeModule.kt
  if (!updated.includes('com.squareup.okhttp3:okhttp')) {
    const reactAndroidDep = /implementation\("com\.facebook\.react:react-android"\)/;
    if (!reactAndroidDep.test(updated)) {
      throw new Error(
        '[withNoodleNative] Failed to locate react-android dependency in android/app/build.gradle'
      );
    }
    updated = updated.replace(
      reactAndroidDep,
      'implementation("com.facebook.react:react-android")\n    implementation("com.squareup.okhttp3:okhttp:${expoLibs.versions.okhttp.get()}")'
    );
  }

  return updated;
}

const withNoodleNative = (initialConfig) => {
  const {
    withAndroidManifest,
    withAppBuildGradle,
    withDangerousMod,
    withGradleProperties,
    withMainApplication,
  } = require('expo/config-plugins');

  const config = { ...initialConfig };

  const resolvedVersion = String(
    process.env.NOODLE_RELEASE_VERSION || config.version || '4.1.0'
  )
    .trim()
    .replace(/^v/i, '');

  const envVersionCode = process.env.ANDROID_VERSION_CODE
    ? parseInt(process.env.ANDROID_VERSION_CODE, 10)
    : NaN;
  const resolvedVersionCode =
    Number.isFinite(envVersionCode) && envVersionCode > 0
      ? envVersionCode
      : computeAndroidVersionCode(resolvedVersion);

  config.version = resolvedVersion;
  config.android = {
    ...(config.android || {}),
    versionCode: resolvedVersionCode,
  };

  // 1. Copy tracked Kotlin native bridge files & ProGuard keep rules
  let nextConfig = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot;
      const platformRoot = modConfig.modRequest.platformProjectRoot;

      const srcDir = path.join(projectRoot, 'native', 'android', 'com', 'noodle', 'tau');
      const destDir = path.join(
        platformRoot,
        'app',
        'src',
        'main',
        'java',
        'com',
        'noodle',
        'tau'
      );
      fs.mkdirSync(destDir, { recursive: true });

      const requiredFiles = ['NoodleNativeModule.kt', 'NoodleNativePackage.kt'];
      for (const fileName of requiredFiles) {
        const srcFile = path.join(srcDir, fileName);
        if (!fs.existsSync(srcFile)) {
          throw new Error(`[withNoodleNative] Missing native source file: ${srcFile}`);
        }
        fs.copyFileSync(srcFile, path.join(destDir, fileName));
      }

      const proguardPath = path.join(platformRoot, 'app', 'proguard-rules.pro');
      if (fs.existsSync(proguardPath)) {
        const existingRules = fs.readFileSync(proguardPath, 'utf8');
        if (!existingRules.includes('com.noodle.tau.**')) {
          const extraRules = [
            '',
            '# Noodle custom native bridge & OkHttp',
            '-keep class com.noodle.tau.** { *; }',
            '-dontwarn okhttp3.**',
            '-dontwarn okio.**',
            '',
          ].join('\n');
          fs.writeFileSync(proguardPath, `${existingRules.trimEnd()}\n${extraRules}`, 'utf8');
        }
      }

      return modConfig;
    },
  ]);

  // 2. Register NoodleNativePackage in MainApplication.kt
  nextConfig = withMainApplication(nextConfig, (modConfig) => {
    modConfig.modResults.contents = patchMainApplicationSource(modConfig.modResults.contents);
    return modConfig;
  });

  // 3. Configure AndroidManifest.xml permissions, package visibility <queries>, and resizeableActivity
  nextConfig = withAndroidManifest(nextConfig, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    ensureUsesPermission(manifest, 'android.permission.INTERNET');
    ensureUsesPermission(manifest, 'android.permission.ACCESS_NETWORK_STATE');
    ensureUsesPermission(manifest, 'android.permission.POST_NOTIFICATIONS');
    ensureQueriesIntents(manifest);

    if (Array.isArray(manifest.application) && manifest.application[0]) {
      const app = manifest.application[0];
      app.$ = app.$ || {};
      app.$['android:resizeableActivity'] = 'true';
      app.$['android:supportsRtl'] = 'true';

      if (Array.isArray(app.activity)) {
        for (const activity of app.activity) {
          if (activity?.$?.['android:name'] === '.MainActivity') {
            activity.$['android:resizeableActivity'] = 'true';
          }
        }
      }
    }

    return modConfig;
  });

  // 4. Configure release keystore signing, OkHttp dependency, and versionCode/versionName in app/build.gradle
  nextConfig = withAppBuildGradle(nextConfig, (modConfig) => {
    modConfig.modResults.contents = patchAppBuildGradleSource(
      modConfig.modResults.contents,
      resolvedVersion,
      resolvedVersionCode
    );
    return modConfig;
  });

  // 5. Trim default release ABIs to physical ARM 32/64-bit phones & tablets and raise Gradle JVM heap/metaspace for Compose + RN 0.85
  nextConfig = withGradleProperties(nextConfig, (modConfig) => {
    const targetAbis = (process.env.NOODLE_ANDROID_ABIS || 'armeabi-v7a,arm64-v8a').trim();
    const jvmArgs = (
      process.env.NOODLE_GRADLE_JVMARGS || '-Xmx4096m -XX:MaxMetaspaceSize=1024m'
    ).trim();
    const props = modConfig.modResults;

    const upsertProp = (key, value) => {
      const idx = props.findIndex((item) => item.type === 'property' && item.key === key);
      const entry = { type: 'property', key, value };
      if (idx >= 0) {
        props[idx] = entry;
      } else {
        props.push(entry);
      }
    };

    upsertProp('reactNativeArchitectures', targetAbis);
    upsertProp('org.gradle.jvmargs', jvmArgs);
    return modConfig;
  });

  return nextConfig;
};

withNoodleNative.computeAndroidVersionCode = computeAndroidVersionCode;
withNoodleNative.patchMainApplicationSource = patchMainApplicationSource;
withNoodleNative.patchAppBuildGradleSource = patchAppBuildGradleSource;

module.exports = withNoodleNative;
