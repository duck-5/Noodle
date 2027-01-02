# Developer Guide: Testing & Inspecting the Extension

This guide covers how to spin up a local development server for the extension, how to access its background service worker logs, and how autonomous agents can run E2E browser tests and capture screenshots.

## 1. Local Development Server (Hot-Reloading)

The project uses `vite-plugin-web-extension` to provide a seamless, hot-reloading development experience. You do **not** need to manually build and load the extension into your browser for every change.

### Running the Dev Server

To launch an isolated browser instance with the extension pre-loaded:

**For Chrome:**
```bash
pnpm --filter extension run dev
```

**For Firefox:**
```bash
pnpm --filter extension run dev:firefox
```

### Profile Persistence
By default, Vite will save your browser profile (including logins, cookies, and local storage) in `apps/extension/.dev-profile/`. This means you only have to log in to Moodle once, and your session will persist across server restarts.

## 2. Inspecting Logs & Background Services

Web Extensions have two distinct execution environments:
1. **The UI Context**: The popup and options page. Logs here appear in the standard browser developer tools when you right-click the popup and select "Inspect".
2. **The Background Context (Service Worker)**: This runs invisibly in the background to handle periodic alarms, network requests, and syncing. 

### Viewing Background Logs in Firefox (dev:firefox)
1. Open a new tab and navigate to `about:debugging#/runtime/this-firefox`.
2. Locate the **Noodle** extension in the list.
3. Click the **Inspect** button next to it. 
4. A new Developer Tools window will open specifically for the background script. Switch to the **Console** tab to view background sync logs.

### Viewing Background Logs in Chrome (dev)
1. Open a new tab and navigate to `chrome://extensions`.
2. Find the **Noodle** extension card.
3. Click on the blue **service worker** link.
4. A dedicated Developer Tools window will open for the service worker where you can monitor the console.

## 3. Simulating Alarms

To test periodic sync without waiting 5 minutes:
- You can manually reduce the `SYNC_INTERVAL_MINUTES` constant in `serviceWorker.ts` (e.g., to `0.1` for 6 seconds) during development.
- *Note: Chrome strictly enforces a minimum 1-minute interval for production builds installed from the Web Store.*

## 4. API Sandbox Testing

For low-level testing of the Moodle API endpoints (like fetching courses, assignments, Zoom links, or manipulating the calendar storage) without involving the UI or the background service worker, a sandbox script is provided.

1. Ensure your real testing credentials are populated in the root `moodle_test_credentials.env` file. Do not commit this file.
2. Run the sandbox script using the native Node.js `--env-file` flag:

```bash
node --env-file=moodle_test_credentials.env scripts/test-moodle-live.mjs
```

This will authenticate directly using the credentials and output the API responses to the console.

Alternatively, you can run the live tests alongside the standard test suite by running:

```bash
pnpm test -- --live
```

---

## 5. Autonomous Agent Browser Execution, DevTools Logs & Screenshots

For automated testing by AI coding agents or CI workflows without requiring manual human browser interaction:

```bash
# Run headless Chrome with extension loaded, DevTools log interception, and screenshot capture
pnpm test:devtools

# Run with visible browser window for manual/live inspection
pnpm test:e2e:headed
```

- **Logs Captured**: Intercepts UI console logs, unhandled page errors, Service Worker lifecycle events, and Moodle network fetch traffic.
- **Screenshots Saved**: Visual captures of the Options Dashboard (`options-dashboard.png`) and Toolbar Popup (`toolbar-popup.png`) are saved directly to `apps/extension/screenshots/`.
- For comprehensive agent implementation patterns, see [`docs/AGENT_BROWSER_EXECUTION.md`](file:///d:/ProgramFiles/Projects/Noodle/docs/AGENT_BROWSER_EXECUTION.md).

---

## 6. Automated GitHub Releases (Browser Extensions & Signed Android APK/AAB)

Tag pushes matching `v*` (e.g., `git tag v4.3.0 && git push origin v4.3.0`) trigger [`.github/workflows/release-extension.yml`](file:///home/excustic/Code/Noodle/.github/workflows/release-extension.yml) (running `build-extension` and `build-android` in parallel before publishing a single atomic GitHub Release), while regular branch pushes and PRs run [`.github/workflows/build-extension.yml`](file:///home/excustic/Code/Noodle/.github/workflows/build-extension.yml) (with `tags-ignore: ['v*']` to avoid duplicate runs). Prerelease tags such as `v4.3.1-beta.1` (`-alpha[.N]`, `-beta[.N]`, `-rc[.N]`) also trigger `.github/workflows/release-extension.yml` to verify against base numeric `4.3.1` manifests, build & sign `noodle-v4.3.1-beta.1-android.apk` and `noodle-v4.3.1-beta.1-android.aab`, skip extension store packaging/publishing (`build-extension` and `publish-chrome-web-store`), and publish a GitHub **Pre-release** (`--prerelease`) so stable GitHub Releases checks (`releases/latest`) remain unaffected (note: automatic startup APK update checks are currently disabled in `updateChecker.ts` while Google Play is primary; only the manual check in Settings remains active). You can also trigger **`Release Extension & Android APK/AAB`** manually via **Actions -> Run workflow** (`workflow_dispatch`) to build, sign, verify, and download phone-installable `.apk` / Play-ready `.aab` artifacts without publishing a live tag release.

### Generating the Android Release Keystore (One-Time Setup)
Generate a dedicated production PKCS12 signing keystore (keep a secure offline backup — Android requires the **same signing certificate** across all future APK upgrades on users' phones!):

```bash
keytool -genkeypair -v \
  -storetype PKCS12 \
  -keystore noodle-release.keystore \
  -alias noodle \
  -keyalg RSA \
  -keysize 4096 \
  -validity 10000 \
  -dname "CN=Noodle TAU, OU=Mobile, O=Noodle, L=Tel Aviv, C=IL"

# Encode as a single-line Base64 string for GitHub Actions secret ANDROID_KEYSTORE_BASE64:
base64 -w 0 noodle-release.keystore
```
*(Never commit `noodle-release.keystore` to git; `*.keystore` / `*.jks` are gitignored.)*

### Pre-Release Checklist
1. Bump `version` to `<version>` (`X.Y.Z`) across:
   - `apps/extension/src/manifest.json` and `apps/extension/package.json`
   - `apps/mobile/app.json` (`expo.version`) and `apps/mobile/package.json` *(Note: `apps/mobile/plugins/withNoodleNative.js` automatically derives monotonic Android `versionCode = major * 10000 + minor * 100 + patch` and CI stamps `NOODLE_RELEASE_VERSION=<version>` during `expo prebuild`.)*
2. Move release notes in `CHANGELOG.md` under `## [<version>] - YYYY-MM-DD` (if omitted, `scripts/verify-release.mjs` falls back to `## [Unreleased]` with a warning).
3. Ensure repository Actions secrets are configured for **Android Release APK Signing** (`build-android` job):
   - `ANDROID_KEYSTORE_BASE64`: Base64-encoded release keystore file
   - `ANDROID_KEYSTORE_PASSWORD`: Keystore password
   - `ANDROID_KEY_ALIAS`: Key alias inside the keystore (e.g., `noodle`)
   - `ANDROID_KEY_PASSWORD`: Private key password (same as `ANDROID_KEYSTORE_PASSWORD` for PKCS12 keystores)
4. Ensure repository Actions secrets are configured for **Mozilla AMO Signing** (`build-extension` job):
   - `WEB_EXT_API_KEY`: AMO JWT issuer (`user:...`)
   - `WEB_EXT_API_SECRET`: AMO JWT secret
   - Optional repository variable `AMO_CHANNEL`: defaults to `listed` (submits `releases/noodle-v<version>-source-code.zip` via `--upload-source-code`); set to `unlisted` for self-distributed `.xpi` releases.
5. Optional **Chrome Web Store** automated upload & publish (`publish-chrome-web-store` job, non-blocking — skipped gracefully if any secret is unset):
   - `CWS_EXTENSION_ID`: 32-character extension ID from Chrome Web Store Developer Dashboard
   - `CWS_CLIENT_ID`: Google Cloud OAuth 2.0 Client ID (with Chrome Web Store API enabled)
   - `CWS_CLIENT_SECRET`: Google Cloud OAuth 2.0 Client Secret
   - `CWS_REFRESH_TOKEN`: OAuth 2.0 Refresh Token (publish the GCP OAuth consent screen to **Production** so refresh tokens do not expire after 7 days)

### Generated Release Assets
- `noodle-v<version>-android.apk` — Production-signed universal ARM (`armeabi-v7a` + `arm64-v8a`) Android APK verified with APK Signature Scheme v1/v2/v3, embedded Hermes bytecode bundle (`assets/index.android.bundle`), and monotonic `versionCode`
- `noodle-v<version>-android.aab` — Production-signed Android App Bundle verified with `jarsigner`, embedded Hermes bytecode bundle (`base/assets/index.android.bundle`), and monotonic `versionCode` for Google Play upload
- `noodle-v<version>-chrome.zip` — Chrome MV3 package (`manifest.json` `"key"` stripped for Chrome Web Store compliance)
- `noodle-v<version>-firefox.zip` — Firefox MV3 package (`dist-firefox/`)
- `noodle-v<version>-firefox.xpi` — AMO-signed Firefox package (`web-ext sign`)
- `noodle-v<version>-source-code.zip` — AMO reviewer source archive (`scripts/package-source.py`)
- `SHA256SUMS.txt` — Unified SHA-256 checksums for all release archives and the signed Android APK/AAB
