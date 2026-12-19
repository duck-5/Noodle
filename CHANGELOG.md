# Changelog

All notable changes to the Noodle project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Added
- **Mobile WorkManager Background Sync & Configurable Threshold-Based Notifications (`apps/mobile`, `#72`, `TC-MOB-029`)**:
  - Replaced `expo-background-fetch` (`AlarmManager` + 15-second `TaskJobService` timeout) with `expo-background-task` (`~56.0.27`), running `NOODLE_BACKGROUND_SYNC` via Android Jetpack `WorkManager` (`NetworkType.CONNECTED`, persistent across reboot/termination, minutes-based `minimumInterval >= 15`) and iOS `BGTaskScheduler`, with automatic migration from legacy registered fetch tasks (`bg_sync_engine_v2`).
  - Hardened headless background sync execution (`apps/mobile/src/services/backgroundSync.ts`, `app/_layout.tsx`) to import task definitions at bundle root, attempt `renewTokenSilently()` when `wstoken` is absent, snapshot pre-sync assignments before partial writes, `await` notification delivery/scheduling and Google Tasks sync before returning `BackgroundTaskResult.Success`, and record `last_background_sync_at` / `last_background_sync_status` diagnostics.
  - Focused `apps/mobile/src/services/notifications.ts` strictly on **new assignments** and **upcoming deadlines** (`sync-updates` + `deadline-reminders` Android channels, custom monochrome `notification-icon.png` in `app.json`) and added per-category Settings configuration (`settingsSyncService.ts`, `settings.tsx`, `use-app-state.tsx`, `i18n.ts`): independent `New assignments` toggle (`notifyNewAssignments`), `Deadline reminders` selector (`deadlineNotificationMode`: `Warning + Urgent` / `Urgent only` / `Off`) tied directly to **Due Date Color Thresholds** (`dueDateGreenDays` Yellow & `dueDateYellowDays` Red + `24h`/`1h` reminders) with automatic rescheduling on threshold changes, OS permission shortcut, and `"Send Test Notification"`.
- **Always Stay Logged In (Moodle & Panopto) & Mobile In-App Authenticated Viewer (`packages/moodle-client`, `apps/extension`, `apps/mobile`, `TC-AUTH-KEEP-01`, `TC-MOB-028`)**:
  - **Shared Session Keep-Alive & Circuit Breaker (`packages/moodle-client/src/sessionKeepAlive.ts`, `moodleApi.ts`, `panoptoScraper.ts`)**: Added pure-TS `classifyAuthTarget`, `extractMoodleInstanceBaseUrl`, `parseMoodleMobileTokenUrl` (`wstoken` + `privatetoken` extraction), `touchMoodleWebSession` (`POST /lib/ajax/service.php?info=core_session_touch` + `/my/` fallback without resetting `wstoken`), and serializable `SessionKeepAliveState` with immediate `invalid_credentials` circuit breaker + bounded exponential backoff; forwarded `privatetoken` in `getAutoLoginKey(privateToken?)` and added `onInvalidCredentials` / `onSesskeyExtracted` callbacks to `ensureMoodleWebSessionWithCreds`.
  - **Browser Extension Persistent Sessions (`apps/extension`)**: Added 15-minute `sessionKeepAlive` alarm + startup check (`serviceWorker.ts`), CHIPS-partitioned `.ASPXAUTH` cookie promotion into the unpartitioned jar, non-destructive `ensureMoodleWebSessionAlive` / `ensurePanoptoWebSessionAlive` (pure-`fetch` first with optional on-demand hidden tab fallback), centralized `ENSURE_AUTH_AND_OPEN_URL` handling across Options click/middle-click listeners + Toolbar Popup (`App.tsx`, `Popup.tsx`), non-destructive `reauthenticateForLocalFs`, and machine-local `keepSessionsAlive` toggle + status/credential management controls in **Settings** (`storage.ts`, `messaging.ts`, `i18n.ts`).
  - **Mobile Persistent Sessions & `AuthenticatedWebViewModal` (`apps/mobile`)**: Preserved `privatetoken` across `NoodleNativeModule.kt` (`extractMoodleTokenFromUrl`), `nativeBridge.ts`, `auth.ts`, and `SsoWebViewModal.tsx`; removed the broken 5-minute single-use `tool_mobile_get_autologin_key` cache in `moodleLink.ts`; added `sessionKeepAliveStore.ts` / `sessionKeepAlive.ts`, `AppState` resume keep-alive (`>= 15m` throttle), Settings toggle & `"Refresh Sessions Now"` controls (`settings.tsx`, `settingsSyncService.ts`), and root-mounted `AuthenticatedWebViewModal` (fullscreen/PiP Panopto video support, shared `CookieManager`/`NSHTTPCookieStorage`, single-attempt NIDP helper, and external browser handoff) so all Moodle & Panopto links open authenticated in-app.

### Fixed
- **Comprehensive Sync, Assignments & Recordings Hardening (`packages/moodle-client`, `apps/mobile`, `apps/extension`, `TC-SYNC-HARDEN-01`)**:
  - **Core Engine & Scrapers (`packages/moodle-client`)**:
    - Serialized `fallbackRunner.ts` `tokenRefreshPromise` cleanup inside the creator `finally` block to stop duplicate `getMobileToken()` resets under concurrent `invalidtoken` failures; trimmed trailing slashes in `RestMoodleStrategy.apiCall`, fell back cleanly to `fullname` year extraction when `idnumber` lacks TAU format, and scoped global REST cooldown to core WebService functions.
    - Hardened `syncEngine.ts`: skipped empty `onPartialSync` emissions when Stage 1 or Stage 2 fails with errors, returned full default fields on empty `trackedCourseIds`, preserved completion/lock metadata from `options.cachedAssignments` during `scope: 'assignments'`, excluded `gradeishidden` items from `gradeSummaries`, moved `LATE_BOX_REGEX` suppression and `rawOrderMap` sorting before Level 2 `onPartialSync`, scoped Stage 1/2 lookup keys by `courseId` to avoid cross-instance collisions, serialized concurrent `ensurePanoptoSession(..., true)` forced re-auths, stopped browser `resolvePanoptoViaLti` (`credentials: 'omit'`) from marking Panopto session verified, and preserved Moodle delivery `sectionName`.
    - Hardened `panoptoScraper.ts`, `zoomScraper.ts`, and `googleTasksSync.ts`: prioritized explicit course codes before Moodle `courseId` and removed arbitrary free-text digit concatenation in `normalizeTauCourseIdentifiers`, required `matchesCourseFolder` (and academic year match) on numeric Tier 3 `discoverCourseFolderFromBrowse` queries, replaced whole-HTML `decodeURIComponent` with safe percent-sequence decoding (preventing CSS `100%` crashes), added multi-page loop (`maxResults: 250` up to 4 pages) & expanded subfolder slice (`16`) in `fetchPanoptoFolderSessions`, fixed `followSsoChain` rejecting `/Auth/Login.aspx` landings unless `.ASPXAUTH` changed, added `{ exception }` / `errorcode` checking and `mfetchFollow` redirects to `zoomScraper.ts`, aligned `normalizeZoomStartTime` to the 3-hour cutoff window with Dec/Jan year rollover in `parseZoomHumanDateTime`, and encoded `pageToken` + separated `tautracker:assignId:` from quizzes in `googleTasksSync.ts`.
  - **Mobile App (`apps/mobile`, `NoodleNativeModule.kt`)**:
    - Serialized `triggerForegroundSync`, `scheduleDeadlineNotifications`, `performGoogleTasksSync`, and `NoodleNativeModule.ensurePanoptoSso` so concurrent WorkManager/UI triggers never overlap; added `invalidateActiveSyncSession()` epoch cancellation on `disconnectAccount` so logged-out syncs cannot repopulate SQLite tables; passed `sampleCourseId` on bootstrap keep-alive and re-serialized broader/forced `keepMobileSessionsAlive` calls without breaking identical in-flight reference returns.
    - Fixed `database.ts` duplicating Zoom `meetings` rows across courses when `hasMeetingError` was set, scoped `last_sync_errors` persistence so `'assignments'`/`'recordings'` syncs preserve warnings from other scopes, and tracked per-course Panopto errors instead of skipping pruning for all courses; added cookie deletion tombstones (`deletedCookieNames`) and post-NIDP `advanceMoodleAndSamlForms` handling to `NoodleNativeModule.kt`.
    - Fixed Mobile assignments/recordings UI parity: showed deadline/overdue badges instead of `"Submitted"` on manually unmarked tasks (`index.tsx`, `TrackedCoursesSection.tsx`), gated `ClosestTaskGlowWrap` strictly on `isNearestFuture`, honored `cutoffDate` grace periods in `getDeadlineSortBucket`, applied `filterPanoptoRecordingsByStartDate` in `course/[id].tsx` & `TrackedCoursesSection.tsx`, reconciled open `AssignmentDetailSheet` snapshots with latest sync results, fixed `recordings.tsx` `hiddenByHostSet` (`sourceCourseId`) & stale `selectedCourseId` reset, included sibling-only multi-portal groups in `assignments.tsx`, aligned `course/[id].tsx` hidden drawer toggle to RTL, and fixed `SyncProgressBanner.tsx` scoped checklists & error-state backdrop tap blocking.
  - **Browser Extension (`apps/extension`)**:
    - Serialized `setSettings` (`storage.ts`) and `performSettingsSync` (`serviceWorker.ts`) with timestamp conflict guards, added `sessionEpoch` & `activeBackgroundSyncScope` guards + refreshed `moodleCookiesHeader` after re-login in `performBackgroundSync`, wiped Google Tasks OAuth local keys in `clearUserSession`, fixed `fetchCourseStaffHandler` stale `cachedSyncResult` overwrites, serialized `ensurePanoptoAuthViaHiddenTab` lock assignment before `await` (returning `true` when `Data.svc` is already live), filtered expired cookies in `syncPanoptoCookieToDnr`, refreshed `wstoken` in `reauthenticateForLocalFs`, and stopped `recoverStaleLocalFsStateOnBoot` from auto-retrying `needs_auth`/`needs_permission` queues.
    - Fixed Extension UI & parity (`App.tsx`, `Popup.tsx`, `PanoptoStaffEditor.tsx`, `dateUtils.ts`): respected `isCompleted` before `status === 'Submitted'` on unmarked `"Mark as To Do"` assignments, guarded invalid dates (`NaN`) in `getDueTextAndClass`, applied `aggregateUnifiedCourseItems` + tracked-course filtering in `Popup.tsx` and background badge/Google Tasks helpers, applied `panoptoSyncFromDate` across single-portal `mergedSyncView` & `AssignmentsTab` calendar overlays, fell back to `'all'` sync when cached `discoveredPanoptoFolders` is empty, preserved `role` matching in `PanoptoStaffEditor.tsx`, fixed `restoreMoodleSettingsForOnboarding` closure & `setSettingsTimestamps`, keyed UI items by composite `uid`, and stopped `SYNC_COMPLETE` from flashing green completion when a background sync threw an error.
- **TAU Account-Lockout Circuit Breaker (`apps/extension/src/background/serviceWorker.ts`, `apps/mobile/src/services/backgroundSync.ts`, `auth.ts`)**: Stopped repeated automated NIDP credential submissions on wrong/changed passwords—fixed `injectedPanoptoLoginStep` in Extension (single-submit per hidden tab + immediate NIDP error banner detection) and fixed Mobile `backgroundSync.ts` falling through from native `INVALID_CREDENTIALS` to JS SSO; trips a persistent circuit breaker and clears invalidated credentials until the user signs in again.

---

## [4.3.1-beta.1] - 2026-12-15

### Added
- **Signed Android App Bundle (`.aab`) Release CI Generation (`.github/workflows/release-extension.yml`, `TC-CICD-02`)**:
  - Updated `build-android` and `release` in `.github/workflows/release-extension.yml` to run `./gradlew app:assembleRelease app:bundleRelease`, verify `noodle-v<tag_version>-android.aab` (`>= 5 MiB`, embedded `base/assets/index.android.bundle`, release keystore signature via `jarsigner -verify` rejecting `CN=Android Debug`), include it in `SHA256SUMS.txt`, and attach both `.apk` and `.aab` to tag-triggered GitHub Releases & pre-releases.

### Fixed
- **Mobile Panopto Auto-SSO, Empty-Sync "All recordings watched" False State & Friendly Warning Copy (`#70`, `TC-PAN-11`, `TC-MOB-027`)**:
  - **Core Panopto SSO Hardening (`packages/moodle-client/src/panoptoScraper.ts`, `syncEngine.ts`)**: Prevented `ensurePanoptoAuthenticated` from false-positiving on guest/login redirects (`Home.aspx` → `/Auth/Login.aspx`) or public demo folders (`Open2019` / `Get Started with Panopto`) in `Data.svc/GetSessions`, fixed order-independent `<input>` extraction in `ensureMoodleWebSessionWithCreds`, added `Auth/Login.aspx?instance=Moodle<year>&AllowBounce=true` external-provider fallback, and replaced the intimidating `"No recordings returned for folder ... Ensure you are signed into tau.cloud.panopto.eu in your browser..."` error with calm auth/empty status messages.
  - **Native Android Panopto SSO (`apps/mobile/native/android/com/noodle/tau/NoodleNativeModule.kt`, `src/services/nativeBridge.ts`, `backgroundSync.ts`)**: Added `ensurePanoptoSso` using `OkHttpClient().followRedirects(false)` + Android `WebView CookieManager` `hybridJar` (matching `fetchMoodleMobileTokenViaLaunch`), wired `onEnsurePanoptoAuth` in `backgroundSync.ts` so first-install sync and re-syncs authenticate `.ASPXAUTH` automatically whenever WebView/NIDP cookies or saved credentials are available, and hydrated cached `syncWarnings` on startup in `use-app-state.tsx`.
  - **Accurate Home & Recordings Empty/Warning UX (`apps/mobile/src/app/(tabs)/index.tsx`, `recordings.tsx`, `src/services/i18n.ts`)**: Stopped displaying `"All recordings watched."` (`"כל ההקלטות נצפו."`) when zero recordings have been synced; surfaced clear `"Sign in to Panopto"` (with in-place `SsoWebViewModal` button) or date-range guidance (`"Load earlier recordings"`) and mapped technical Panopto warnings cleanly in Hebrew & English.

---

## [4.3.0] - 2026-12-15

### Added
- **Stable Cross-Platform Release (`Extension + Android APK`)**: Promotes all features and parity improvements from `v4.3.0-beta.1` (Light & System theme modes, enhanced `GradesTab` with Moodle Gradebook totals & feedback cleanup, cross-device `semesterProgressMode` sync, shared `@tautracker/moodle-client` search/UI helpers, localized notifications, hardened Panopto/SSO teardown, and Mobile parity upgrades) to stable `v4.3.0` across Chrome Web Store, Firefox AMO, and signed Android APK.

### Fixed
- **"What's New Since Your Last Visit" Lag & False-Positive Alerts (`apps/extension/src/shared/whatsNew.ts`, `apps/extension/src/shared/storage.ts`, `apps/extension/src/options/App.tsx`, `apps/extension/__tests__/whatsNew.test.ts`)**:
  - Eliminated delayed layout pop-in and mid-sync flicker by preloading `last_seen_snapshot_local` in `loadData()`, computing `whatsNewDiff` synchronously via `useMemo` from settled (non-partial) sync results instead of an async `useEffect` that re-ran on every `SYNC_PARTIAL` stage, and never initializing the baseline snapshot while a sync is in progress.
  - Eliminated false-positive "new" items by adding canonical file URL normalization (`/webservice/pluginfile.php/` → `/pluginfile.php/`, `/content/<rev>/` revision normalization, URI decoding), numeric/string grade normalization (ignoring empty/`-` placeholders), case-insensitive recording ID normalization, and `courseIds` scoping so newly tracked courses do not report months-old content as new.
  - Added monotonic snapshot merging (`mergeSyncSnapshots`) so transient sync drops (e.g. temporary Panopto auth or course timeout) never wipe previously seen items and cause false alerts upon recovery, and wired per-category acknowledgement when clicking individual What's New chips.
- **CI Mobile Jest `--runInBand` Invocation & Extension Playwright E2E Spec Alignment (`.github/workflows/release-extension.yml`, `.github/workflows/build-extension.yml`, `apps/extension/e2e/`, `TC-EXT-03`, `TC-DASH-PROG-01`, `TC-EXT-015`, `TC-REC-TAB-01`, `TC-UI-01`, `TC-UI-02`)**:
  - Removed the extra `--` forwarder from `pnpm --filter mobile test --runInBand` in both CI workflows (which caused pnpm 11 to pass `--runInBand` to Jest as a test filename pattern and exit with code `1`).
  - Re-aligned stale Playwright E2E specs (`dashboard.spec.ts`, `theming.spec.ts`, `moodle-structures.spec.ts`, `auth.spec.ts`, `fixtures.ts`, `sync-devtools.spec.ts`) with the current 7-step Spotlight Tour, merged `Assignments / Recordings / Total / All` Semester Progress bar, `#e09f5a` Coffee accent color, pill/card Language & Theme pickers, emoji-free Course Detail badges, and concurrent `options.html` navigation handling.

---

## [4.3.0-beta.1] - 2026-12-15

### Added
- **Prerelease Beta APK CI Pipeline (`scripts/verify-release.mjs`, `.github/workflows/release-extension.yml`, `TC-CICD-02`)**:
  - Extended `parseReleaseTag` and `.github/workflows/release-extension.yml` to support prerelease tags (`vX.Y.Z-alpha[.N]`, `vX.Y.Z-beta[.N]`, `vX.Y.Z-rc[.N]`): prerelease tag pushes (`v4.3.0-beta.1`) verify against the base numeric `4.3.0` version across Extension & Mobile manifests (`versionCode 40300`), build and sign `noodle-v4.3.0-beta.1-android.apk`, skip `build-extension`/AMO/`publish-chrome-web-store`, and publish a GitHub Pre-release (`--prerelease`) so stable APK auto-update checks (`releases/latest`) are unaffected.
- **Google Play Store Promotional Assets for Phone & Tablet (`apps/mobile/promo/google-play/`, `apps/mobile/scripts/capture-promo-screenshots.mjs`, `apps/mobile/scripts/generate-play-promos.mjs`, `apps/mobile/assets/images/google-play-feature-graphic.png`)**:
  - Added automated Playwright capture & promo composition scripts generating 21 opaque 24-bit RGB PNG assets tailored to Google Play Store specifications:
    - **Feature Graphic** (`1024x500` px): Dual Phone + Tablet hero showcase with warm pastel branding.
    - **Phone Screenshots** (`1080x1920` px, 9:16 portrait, 8 slides): Cockpit, Color-Coded Courses, Assignments Hub, Month/Week Calendar, Panopto Recordings Hub, Course Workspace & Folder ZIPs, Official GPA & Grades, and Noodle Warm vs. Coffee Dark themes.
    - **7-inch Tablet Screenshots** (`1920x1080` px, 16:9 landscape, 6 slides) & **10-inch Tablet Screenshots** (`2560x1440` px, 16:9 landscape, 6 slides): Adaptive landscape tablet workspace with collapsible sidebar, split calendar/task feed, Recordings Hub, 2-column Course Hub, Grades & GPA, and Coffee Dark theme.

### Added
- **Extension ↔ Mobile Feature Parity Merge (`packages/moodle-client`, `apps/mobile`, `apps/extension`, `scripts/verify-release.mjs`, `TC-MOB-026`, `TC-EXT-PAR-01`)**:
  - **Shared Pure-TS Helpers (`@tautracker/moodle-client`)**: Moved `globalSearch.ts` into `packages/moodle-client/src/globalSearch.ts` (re-exported by Extension) and extracted `formatRecordingDuration`, `classifySsoLoginErrorCategory`/`classifySsoLoginError`, `getMultiHostCoursePrompts`, `normalizeVersion`, and `compareVersions` into `packages/moodle-client/src/uiHelpers.ts`, plus `'light'`/`'system'` theme resolution in `getEffectiveTheme` (`settingsSync.ts`).
  - **Mobile Parity Upgrades (`apps/mobile`)**: Overhauled `Colors.coffee` in `constants/theme.ts` to match Extension's espresso/caramel palette (`#64`), wired `SyncScope` (`'assignments'` / `'recordings'`) non-destructive merge across `database.ts`, `backgroundSync.ts`, `use-app-state.tsx`, and scoped header refresh buttons + narrowing/widening `panoptoSyncFromDate` logic in `settings.tsx` (`Today` & `30d` presets), added `GlobalSearchModal` (Home header + tablet sidebar), `MultiHostPickerStrip` inline Lecturer/TA picker, unfollowed-only host pills & `formatRecordingDuration` across Home/Recordings/Course Detail, centered First-Sync Splash on Home, 7-step personalized auto-starting `TourOverlay`, Onboarding Step 2 auto-preselect + inline lab-hide pill + Panopto start-date strip + `classifySsoLoginError`, live threshold preview badges, subtle category card accents, `"Send Feedback"` modal with diagnostics share/copy, `excludedCourseIds` in Grades GPA calculation, and i18n cleanup.
  - **Extension Parity Upgrades (`apps/extension`)**: Added `Light` & `System` theme modes (`body.theme-light` + `prefers-color-scheme` live listener across Options & Popup), enhanced `GradesTab` with graded-item/course pills, Moodle Gradebook Total badges, percentage sub-labels for non-100 scales, HTML-stripped grader feedback, and click-through course navigation, synced `semesterProgressMode` cross-device via `NOODLE_SYNC_DATA`, added `sesskey` + Panopto `Logout.aspx` teardown and localized (`he`/`en`) deadline/assignment notifications in `serviceWorker.ts`, and reused shared `@tautracker/moodle-client` helpers.

### Changed
- **Inline Expand/Collapse for Mobile Home Queue Tiles (`apps/mobile`, `TC-MOB-016`)**: Updated `"View all (N)"` (`home-view-all-assignments-btn`, `home-view-all-recordings-btn`) in `apps/mobile/src/app/(tabs)/index.tsx` to expand and collapse each Home queue tile inline via `<ReanimatedLayoutBox>` (`t('show_less')` + `ChevronUpIcon`/`ChevronDownIcon`) with `alignItems: 'flex-start'` on the wide 2-column row instead of navigating away to another tab.
- **Google Tasks Default List Name Alignment (`apps/mobile`)**: Aligned Mobile's default `googleTasksListName` from `'University'` to `'Noodle'` across `settingsSyncService.ts`, `googleTasks.ts`, and `settings.tsx`.
- **Strict Release Version Verification (`scripts/verify-release.mjs`, `scripts/verify-release.test.mjs`)**: Upgraded `checkMobileVersionAlignment` to verify `FALLBACK_APP_VERSION` in `apps/mobile/src/services/updateChecker.ts` alongside `app.json` and `package.json`, failing tag verification on mismatches.

### Fixed
- **CHANGELOG Formatting Cleanup (`CHANGELOG.md`)**: Removed an accidentally spliced duplicate `[4.2.3]` changelog block inside `## [4.1.0]` and deleted merged local `subagent-*` branches.
- **Post-Parity Review Hardening (`packages/moodle-client`, `apps/mobile`, `apps/extension`, `scripts/verify-release.mjs`)**:
  - **Mobile Sync & SQLite Integrity**: Fixed inverted `cachedAssignments` scope check in `backgroundSync.ts` (`scope === 'assignments'`), isolated auto-discovered Panopto folders into local `discovered_panopto_folders_cache` with a one-time `migrateLegacyDiscoveredPanoptoFolders()` migration from untimestamped `courses_panopto_map` entries so Tier 1B fallback remains active without polluting cross-device overrides, added foreground/background sync locking, persisted `gradeSummaries` on `'assignments'` scope, guarded per-course `course_staff`/`grade_summaries` deletions with `hasOwnProperty(cid)`, added Zoom/announcement error guards while limiting `scopedEmptyPruneCourseIds` strictly to `assignments`/`recordings`, unified queued follow-up sync sharing via `pendingFollowUpPromiseRef` without duplicate syncs when Panopto is disabled, pruned cached recordings immediately via `pruneRecordingsByStartDate` on cutoff narrowing, and gated auto-start tour on an explicit `tour_pending_auto_start` flag + post-navigation yield after onboarding lab-hiding so existing users are never ambushed.
  - **Mobile UI, Search, Contrast & Migration**: Eliminated nested RN `<Modal>` in `GlobalSearchModal` (rendering `AssignmentDetailSheet` as a sibling, searching `enrolledCourses`, respecting Panopto settings/cutoff, and clearing stale queries), passed pre-host-filtered unwatched/non-hidden recordings + synced dismissal state + memoized staff map to `MultiHostPickerStrip`, aligned `TourOverlay` counts with unified courses and `panoptoEnabled`, preserved imported `panoptoSyncFromDate` with accurate `'custom'` preset display and guarded unmounted navigation in `onboarding.tsx`, added `onSecondary`/`onDanger` WCAG contrast tokens across Coffee/Light/Dark/Noodle themes, fixed native Feedback diagnostics share modal collision on iOS, preserved legacy `'University'` Google Tasks list name for previously enabled mobile users, excluded cold-boot admin courses and `"-"` totals in `grades.tsx`, and added missing `close` / `first_sync_failed_title` / localized i18n keys.
  - **Extension & Cross-Browser Hardening**: Guarded `GradesTab`/`SettingsTab`/`AboutTab` with `selectedCourseId === null` so `CourseDetailView` never stacks above another tab, added comprehensive `body.theme-light` overrides across `App.css`/`index.css`/`Popup.css` (fixing `.global-search-input` specificity and every uncovered dark-surface component) plus a 3×2 `.settings-theme-grid`, fixed legacy `semesterProgressMode` migration by omitting it from `DEFAULT_SETTINGS`, delegated `getEffectiveTheme` to `@tautracker/moodle-client`, fixed `GradesTab` HTML-entity/math feedback stripping and `"-"` Moodle total suppression, and hardened `invalidateSsoSession` (checking Panopto optional permission before `Logout.aspx`, calling `syncPanoptoCookieToDnr` + `clearPanoptoAuthCookies`, and passing `storeId`/`partitionKey`) plus `checkAndNotify` singularization/entity decoding (removing the duplicate local `decodeHTMLEntities` declaration).

---

## [4.2.4] - 2026-12-09

### Fixed
- **Kotlin 2.1 Compilation & API-29 Lint Guard in `NoodleNativeModule.kt` (`#62`, `apps/mobile/native/android/com/noodle/tau/NoodleNativeModule.kt`, `TC-MOB-025`)**: Replaced a Kotlin 2.2-only non-local `continue` inside an inline `response.use { ... }` lambda in `executeAndFollowForToken` so `:app:compileReleaseKotlin` succeeds cleanly under React Native 0.85's Kotlin `2.1.20` compiler (`-Werror`), and extracted `@TargetApi(Build.VERSION_CODES.Q)` `writeToMediaStoreDownloadsApi29` with an inline `SDK_INT` check for Android Lint `NewApi` (`minSdkVersion 24`).
- **GitHub Release CI `SIGPIPE` & Checkout-Less `gh release create --repo` Hardening (`#62`, `.github/workflows/release-extension.yml`, `TC-CICD-02`)**: Redirected `unzip -l`, `apksigner verify`, and `aapt2 dump badging` outputs to temporary files instead of piping into `grep -q` under `set -o pipefail` (preventing exit code `141` `SIGPIPE` false negatives on large APKs), and added explicit `--repo "$GH_REPO"`, pre-flight non-empty asset checks, and idempotent `gh release upload --clobber` retry handling to the checkout-less `release` job.

---

## [4.2.3] - 2026-12-09

### Added
- **Signed Android APK GitHub Release CI, `withNoodleNative` Expo Config Plugin & In-App APK Update Checker (`#62`, `D6`, `.github/workflows/`, `apps/mobile/`, `scripts/verify-release.mjs`, `TC-MOB-025`, `TC-CICD-02`)**:
  - Tracked `NoodleNativeModule.kt` (`@ReactModule("NoodleNative")`) and `NoodleNativePackage.kt` (`BaseReactPackage` New Architecture interop) under `apps/mobile/native/android/com/noodle/tau/` and wired them via `apps/mobile/plugins/withNoodleNative.js` (`app.json` `"plugins"`) so `expo prebuild --platform android` deterministically injects `NoodleNativePackage()` into `MainApplication.kt`, configures Android 11+ `<queries>` (`VIEW */*`, `CREATE_DOCUMENT */*`, `https`/`http`, `CustomTabsService`, `zoomus`, `mailto`), `POST_NOTIFICATIONS`, `ACCESS_NETWORK_STATE`, `android:resizeableActivity="true"`, monochrome adaptive icon, ProGuard keep rules, explicit `okhttp3:okhttp` dependency, trimmed physical ARM ABIs (`armeabi-v7a,arm64-v8a`), `-Xmx4096m` Gradle heap, monotonic `versionCode` (`major * 10000 + minor * 100 + patch`), and `signingConfigs.release` (v1/v2/v3 signing).
  - Upgraded `.github/workflows/release-extension.yml` to build, sign, and verify `noodle-v<version>-android.apk` in parallel on `v*` tag pushes (and standalone via `workflow_dispatch`), validating keystore secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) upfront with `keytool`, enforcing non-debug v2+ APK signatures via `apksigner verify`, asserting embedded `assets/index.android.bundle`, package ID, `versionCode`, `versionName`, and `armeabi-v7a`/`arm64-v8a` native ABIs via `aapt2 dump badging`, making Mozilla AMO `.xpi` signing non-blocking so store review queues never block GitHub Release creation, excluding `*.keystore`/`*.jks`/`*.p12`/`*.pfx`/`*.key` in `.gitignore` and `scripts/package-source.py`, and publishing `noodle-v<version>-android.apk` + unified `SHA256SUMS.txt` atomically to GitHub Releases; added mobile `typecheck`, `test`, and `expo prebuild` verification to `.github/workflows/build-extension.yml`.
  - Added `apps/mobile/src/services/updateChecker.ts` (`api.github.com/repos/duck-5/Noodle/releases/latest` with 6-hour SQLite cache, APK asset verification, and per-version dismissal) surfaced via a non-intrusive dismissible banner in `apps/mobile/src/app/_layout.tsx` and a manual `"Check for Updates"` action + synced `v4.2.0` badge in `apps/mobile/src/app/(tabs)/settings.tsx`.

### Fixed
- **Misnamed JPEG Header in `logo-glow.png` Breaking Android `AAPT2` Resource Crunch (`apps/mobile/assets/images/logo-glow.png`, `apps/mobile/__tests__/unit/releaseAndUpdate.test.ts`)**: Re-encoded `logo-glow.png` from JFIF/JPEG bytes into a genuine 8-bit PNG so `:app:mergeReleaseResources` (`Aapt2CompileRunnable`) compiles all drawable assets cleanly, and added an automated PNG magic-header regression test across `apps/mobile/assets/`.
- **Panopto Merge Conflict Duplication in `@tautracker/moodle-client` (`packages/moodle-client/src/panoptoScraper.ts`)**: Resolved duplicated variable declarations and misaligned `try/catch` braces introduced during the `panopto` branch merge (`ef564f6`) that broke `pnpm run build:moodle-client` (`postinstall`).
- **Missed Recurring Zoom Panopto Recitations (`packages/moodle-client/src/panoptoScraper.ts`, `packages/moodle-client/__tests__/panopto.test.ts`, `TC-PAN-03`)**:
  - Removed title-based cross-date recitation grouping in `filterAndDeduplicateRecordings` that collapsed all recitations sharing the same normalized title into only the single newest `publishedDate` (which silently dropped recurring weekly Zoom recitations such as `"תרגול שלישי רביעי 17:00-18:00"` in Waves, recurring TA-hosted sessions in Software 1 and Methods of Theoretical Physics 1, and multi-TA numbered recitations uploaded on different days).
  - Deduplicated recordings strictly by Panopto session/delivery ID (`DeliveryID` / `ViewerUrl` ID) while merging missing metadata (`publishedDate`, `host`, `folderId`, `durationSeconds`) across sources and hardening `fetchPanoptoFolderSessions` ID fallback extraction.

### Added
- **Scoped Partial Sync (`#63`, `C1`) & Website Fact-Checking / Self-Hosted Feedback Survey (`packages/moodle-client`, `apps/extension`, `website/`)**:
  - **Scoped Partial Sync (`#63`, `C1`, `TC-SYNC-SCOPE-01`)**: Added `SyncScope = 'all' | 'assignments' | 'recordings'` and `cachedAssignments` support in `packages/moodle-client` (`syncProgress.ts`, `syncEngine.ts`), merged scoped results non-destructively into `cachedSyncResult` in `apps/extension/src/background/serviceWorker.ts` (scoping Local FS sync to `'all'` and Google Tasks/deadline alerts to `'all' | 'assignments'`), added contextual `.scoped-refresh-btn` icons inside Assignments & Recordings filter bars, switched Panopto enable/date-widening actions to run `'recordings'`-only sync, and added stage filtering to `SyncProgressWindow` (`__tests__/scopedSync.test.ts`).
  - **Self-Hosted Website Feedback Survey & Hardened Docker Server (`website/`, `TC-WEB-002`)**: Added a concise bilingual (`עברית / EN`) `#feedback` survey (1–5 SVG star rating, multi-select topic chips, browser pill, optional comment, honeypot, inline HTTP `429` cooldown feedback, and pre-filled `mailto:` fallback) backed by a zero-dependency Node.js microservice (`website/feedback-server/server.mjs`, `Dockerfile`, `README.md`, `server.test.mjs`) persisting validated responses to `/data/feedback.jsonl` with global 1-per-second submission cooldown (`FEEDBACK_GLOBAL_COOLDOWN_MS`), per-IP cooldown & sliding-window rate limits, global burst protection, duplicate comment suppression, `Origin` allowlist enforcement, control-character sanitization, Slowloris timeouts, pending-write cap, and 20 MiB storage quota.
- **Mobile Distributable v1 Polish (`#57`–`#61`, `D1`–`D5`, `apps/mobile`, `docs/`)**:
  - **Capped Home Queues & "View all (N)" (`#57`, `D1`, `TC-MOB-016`)**: Capped Home Upcoming Tasks and Catch-Up Recordings queues in `apps/mobile/src/app/(tabs)/index.tsx` to `HOME_QUEUE_LIMIT = 5` while keeping full totals in header count pills and adding `"View all (N)"` / `"הצג הכל (N)"` footer links to `/assignments` and `/recordings`.
  - **Recording Card Flex & Layout Width Fixes (`#58`, `D2`, `TC-MOB-016`, `TC-MOB-018`)**: Added `minWidth: 0` on `heroColumnHalf`, `queueRowLeft`, `queueTextCol`, `flexShrink: 0` on `queueRowRight`, and `width: '100%'` + `overflow: 'hidden'` on `queueRow` (`index.tsx`); added `width: '100%'`, `overflow: 'hidden'`, `minWidth: 0` + `flexShrink: 1` on `courseChip`/`metaChip`, `flexShrink: 0` on `iconActionBtn`, and aligned portrait tablet `maxWidth` to `860` (`recordings.tsx`).
  - **First-Run Trust Card, Loading Skeletons, Silent 14-Day Recordings Default & Beta Cleanup (`#59`, `D3`, `TC-MOB-016`, `TC-MOB-018`)**: Added a client-only Trust Card (`onboarding-trust-card`) and `"Sign in via TAU Web Page"` hint on `onboarding.tsx` Step 1, added first-sync pulsing loading skeletons (`home-first-sync-skeleton`) on Home while `!lastSyncedAt && isSyncing`, added `applyDefaultPanoptoStartDateForNewUser()` in `settingsSyncService.ts` / `use-app-state.tsx` to silently default `panoptoSyncFromDate` to 14 days for brand-new users (preserving `null` for existing users), exposed a `1 week / 2 weeks / All past` start-date picker with the *"All past recordings will show as unwatched"* warning in `settings.tsx` (including an enable-time prompt + sync trigger), applied `filterPanoptoRecordingsByStartDate` immediately in `index.tsx` and `recordings.tsx`, and removed leftover Panopto Beta wording/styles.
  - **1:1 UI-Thread Horizontal Tab Swipe with Anchored Bottom Bar (`#60`, `D4`, `TC-MOB-016`)**: Wrapped `RootLayout` (`app/_layout.tsx`) in `GestureHandlerRootView`, upgraded `RtlHorizontalScrollView` to `react-native-gesture-handler`'s `ScrollView` to preserve horizontal filter strip priority, and replaced the outer `PanResponder` + `<Tabs>` wrapper in `(tabs)/_layout.tsx` with a custom `withLayoutContext` + `TabRouter` navigator driven by `Gesture.Pan()` + `react-native-reanimated` (`scheduleOnRN`) so adjacent tabs track 1:1 with velocity inheritance while keeping the bottom tab bar anchored outside the translating viewport across LTR/RTL and landscape tablet layouts.
  - **UI-Thread Rotating `ClosestTaskGlowWrap` (`#61`, `D5`, `TC-MOB-016`)**: Rebuilt `ClosestTaskGlowWrap` in `NoodleAnimations.tsx` using a UI-thread `react-native-reanimated` 0→360° rotating `#5b48b6 -> #a04977 -> #d46337 -> transparent` comet-tail SVG wedge behind a `1.5px` inset opaque inner card over an immediate `rgba(160, 73, 119, 0.16)` base hairline, eliminating corner fading, JS-thread stutter, and 1-frame borderless flash (`index.tsx`).
- **Extension Post-v1 Polish, Colorful Settings, Coffee Overhaul & CWS CI (`#64`, `#65`, `#66`, `apps/extension`, `.github/workflows`, `docs/`)**:
  - **Chrome Web Store Automated Release CI (`#66`)**: Exported `outputs.version` from the `release` job in `.github/workflows/release-extension.yml` and added a non-blocking `publish-chrome-web-store` job (`continue-on-error: true`) on `v*` tag pushes that gracefully skips when `CWS_EXTENSION_ID`, `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, or `CWS_REFRESH_TOKEN` are unset and uploads `noodle-v<version>-chrome.zip` via `chrome-webstore-upload-cli --auto-publish`; documented the 4 secrets and GCP Production OAuth note in `docs/developer-guide.md` (`TC-CICD-01`).
  - **Recording Duration Metadata Across Views (`apps/extension`)**: Added `formatRecordingDuration(seconds)` (`M:SS` / `H:MM:SS`) in `apps/extension/src/options/App.tsx` rendering `.recording-duration-badge` (`<ClockIcon />`, `dir="ltr"`) on every Panopto recording in Dashboard Catch-Up, Recordings feed cards, and Course Detail rows (`TC-EXT-PAN-DUR-01`).
- **Extension Distributable v1 Milestone (`#44`–`#56`, `website/`, `packages/moodle-client`, `apps/extension`, `apps/mobile`)**:
  - **Website WhatsApp & Mobile Launch Polish (`#44`)**: Added Open Graph & Twitter Card preview meta tags (`website/assets/promo-1-hero-overview.png`), Hebrew/English (`עברית / EN`) toggle with RTL support, 3-bullet Trust Bar, accurate local-storage privacy wording, mobile-aware *"Copy link for laptop"* & *"Send to myself on WhatsApp"* CTA, Firefox AMO links, and tightened above-the-fold hero spacing (`12d6708`).
  - **First-Run Onboarding & Zero-Decision Setup (`#45`–`#48`)**: Auto-opened onboarding on fresh install (`serviceWorker.ts`), updated unauthenticated popup copy (`Popup.tsx`), added Onboarding Step 1 Trust Card & categorized SSO error messages, unified & auto-preselected current semester courses via `groupEnrolledCourses` with inline non-blocking `"מעבדה"` lab pills, defaulted Panopto recordings silently to 14 days with an on-demand preset picker + *"All past recordings will appear as unwatched"* warning, rendered first-sync loading skeletons instead of premature empty states, passed `cachedDiscoveredPanoptoFolders` into `runSync()` (`TC-PAN-10`), and requested Firefox Panopto host permissions inline on the Step 2 submit gesture (`b58b6ff`, `4de9dc3`, `8ddd66b`).
  - **Personalized Non-Blocking Spotlight Tour (`#49`)**: Replaced the blurred full-screen modal with a non-blocking 7-step corner spotlight tour triggered automatically once real synced data loads, grounded in the student's own next deadline, unwatched recordings count, global search, calendar, grades, popup/What's New, and sync settings (`78ce6a0`).
  - **Inline 1-Click Lecturer Picker & Panopto Session-ID Deduplication (`#50`)**: Ported session-ID deduplication (`TC-PAN-02`) into `panoptoScraper.ts` so recurring recitations are never dropped, and added inline dismissible *"Multiple lecturers — pick yours"* host chips in Dashboard Catch-Up and Recordings tabs (`b58b6ff`, `997ef19`).
  - **Compact Dashboard Layout & Simplified Semester Progress (`#51`, `#54`)**: Tightened header spacing, collapsed stacked warning banners into a single slim alert strip, placed Semester Progress & live Zoom side-by-side (leaving Upcoming Tasks & Catch-Up queues untouched), simplified Semester Progress to `Assignments / Recordings / Total / All` across Extension and Mobile (mapping legacy `lectures`/`recitations` to `recordings`), and added a hover-only (Extension) / tap-to-open (Mobile) scope info tooltip (`997ef19`, `a652ab5`).
  - **Global Instant Search (`#52`)**: Added `apps/extension/src/shared/globalSearch.ts` (Hebrew niqqud/punctuation normalization, out-of-order token matching, ranking) and a header search trigger + `Ctrl+K` / `⌘K` modal showing type SVG icon, title, colored course chip, section/week, due date or recording date/host, and keyboard navigation (`4de9dc3`, `78ce6a0`).
  - **"What's New Since Your Last Visit" Diff Strip (`#53`)**: Added `apps/extension/src/shared/whatsNew.ts` & `last_seen_snapshot_local` storage tracking to diff new grades, files, recordings, and deadline changes against the last Dashboard visit (skipping first sync) with a dismissible 1-line summary strip (`4de9dc3`, `78ce6a0`).
  - **100%-Safe Automatic Course Name Cleanup (`#55`)**: Added `formatSafeCourseDisplayName` & `buildSafeCourseDisplayNameMap` in `packages/moodle-client/src/courseParser.ts` (strict TAU pattern matching, sanity guards, case-insensitive collision fallback, custom nickname precedence, full title on hover) wired across Extension and Mobile (`b58b6ff`, `997ef19`, `a652ab5`).
  - **Student Feedback Modal & Copy Diagnostics (`#56`)**: Added a sidebar *"Send Feedback"* button opening a compact feedback modal with 1-click non-PII *"Copy Diagnostics"* (`997ef19`).
  - **Post-Testing Polish (`apps/extension`)**: Aligned Tour unwatched recordings count with `partitionPanoptoRecordingsByTrackedHosts` (respecting tracked lecturers/TAs), upgraded the inline Catch-Up/Recordings host picker to multi-select (supporting multiple lecturers & TAs/מתרגלים with role tags and a Done button), switched Global Search shortcut to `/` and `Alt+K` (plus capture-phase `Ctrl+K` with `e.code === 'KeyK'` for Hebrew layouts) so Brave's omnibox never hijacks search, added a calm centered **First-Sync Splash** screen (logo + live stage progress) so new users never see a half-empty dashboard before data arrives, guarded Tour auto-start until synced items exist, and added a dynamic real-item search hint to Tour Step 3.
- **Product Roadmap (`docs/ROADMAP.md`)**: Documented prioritized milestones for Extension Distributable v1, Mobile Distributable v1, and Next Great Version with Value/Difficulty scoring focused on zero-friction student adoption.

### Added
- **Full Mobile App (`apps/mobile`) v4.1 Rebuild, Extension Parity & Deep Audit Hardening (`apps/mobile`, `packages/moodle-client`, `TC-MOB-015`–`TC-MOB-020`)**:
  - Replaced legacy monolithic screens with a responsive phone & tablet Expo Router Cockpit (6-tab portrait / 5-tab landscape tablet across `onboarding.tsx`, `(tabs)/index`, `(tabs)/courses`, `(tabs)/assignments`, `(tabs)/recordings`, `(tabs)/grades`, `(tabs)/settings`, `course/[id].tsx`), `SyncProgressBanner` (floating bottom-corner 7-step window opened on demand when tapping Sync during an active sync, with tab-bar clearance, outside-tap collapse, and immediate dismissal on completion), `AssignmentDetailSheet`, `ManageCoursesModal`, `ScheduleCalendarView`, `SsoWebViewModal`, `TourOverlay` (accessible from Settings & tablet sidebar footer), `NoodleAnimations` (`NoodleGradientButton`, traveling perimeter `ClosestTaskGlowWrap`, `SpinningIcon`, `AnimatedProgressBar`, `ReanimatedLayoutBox`), `MoodleFileRow`, and `RtlHorizontalScrollView`.
  - Added Android `NoodleNativeModule` (`openContentUri` with `ACTION_VIEW` + `FLAG_GRANT_READ_URI_PERMISSION` + MIME type, `saveFileWithSystemExplorer` `ACTION_CREATE_DOCUMENT` primary picker + `saveToMediaStoreDownloads` 64KB MediaStore helper, and `CookieManager` `flushCookies`/`clearAllCookies`), URL-hashed `Paths.cache` storage with HTTP 200 HTML/JSON cache-poisoning validation, `tool_mobile_get_autologin_key` link opening, Android 8+ notification channels + Android 13+ permission requests, `sw600dp` shortest-edge tablet detection (`useResponsiveLayout`), aligned Coffee theme + `onPrimary`/`onWarning`/`getReadableTextColor` WCAG contrast tokens, and zero-emoji 43-icon SVG library.
  - Hardened `@tautracker/moodle-client` for React Native & performance: `useNativeCookies` mode, `/Panopto/Api/v1/users/me` auth verification, `mfetchFollow` `res.url` & `performLogin` hidden params, Zoom LTI `instanceId`-first launch, Stage 1/2/3 parallelization + `AbortController` timeouts + `courseids` filtering, SQLite WAL + safe partial-sync preservation, fail-safe create-before-delete `SettingsSyncManager`, and `zipBuilder` `/webservice/pluginfile.php/` + HTML rejection.
- **Mobile 6-Tab Cockpit with Dedicated Courses Tab, Swipe Navigation & Native Android Enhancements (`apps/mobile`, `TC-MOB-016`, `TC-MOB-018`, `TC-MOB-022`–`TC-MOB-024`)**:
  - Split `TrackedCoursesSection.tsx` out of Home into a dedicated `(tabs)/courses.tsx` tab (`Home -> Courses -> Assignments -> Recordings -> Grades -> Settings`) on phones and portrait tablets while keeping Tracked Courses inline on Home and omitting the standalone `Courses` tab (`href: null`, `/courses` -> `/` redirect) in landscape tablet mode (`C2`).
  - Added RTL-aware horizontal swipe navigation (`PanResponder` on `tabs-swipe-container` in `(tabs)/_layout.tsx`) across top-level tabs while preserving gesture priority for child `RtlHorizontalScrollView` strips in `assignments.tsx` and `recordings.tsx` (`C2`).
  - Added `saveFileWithSystemExplorer` (`Intent.ACTION_CREATE_DOCUMENT`, `BaseActivityEventListener`, 64 KB background streaming) in `NoodleNativeModule.kt` and `saveFileWithSystemExplorerNative()` in `nativeBridge.ts`, wired as the primary Android download path in `fileDownloadService.ts` (`downloadMoodleFile`, `downloadMoodleFolderZip`) with cancellation fidelity (no fallback on user cancel) and guaranteed temp ZIP cleanup (`C3`, `TC-MOB-022`).
  - Added `ColorPalettePickerModal.tsx` (2D HSV Saturation/Brightness SVG gradient canvas + 360-degree Hue slider via `PanResponder`, 36-tile spectrum grid, live course card preview, `#RRGGBB` input, and `getReadableTextColor` contrast checks) wired into `ManageCoursesModal.tsx` and `onboarding.tsx` (`C4`, `TC-MOB-023`).
  - Added `fetchMoodleMobileTokenViaLaunch` (non-redirecting OkHttp + WebView `CookieManager` hybrid `CookieJar` intercepting `Location: moodlemobile://token=...`, HTTPS `nidp.tau.ac.il` guard, and multi-form SAML parsing) in `NoodleNativeModule.kt` / `nativeBridge.ts`, wired into `loginTauSso()` and `renewTokenSilently()` (`auth.ts`), plus `isTokenAuthError`, `sessionExpired`, `reconnectWithToken`, and a top `"Session Expired — Reconnect"` banner in `app/_layout.tsx` launching `SsoWebViewModal` (`mode="moodle"`) when credentials are not saved (`C5`, `TC-MOB-024`).
  - Added `hasPanoptoAuthCookie` in `NoodleNativeModule.kt` / `nativeBridge.ts`, automated Panopto SSO & NIDP credential auto-fill (`https://nidp.tau.ac.il` guard, `AllowBounce` loop protection) in `SsoWebViewModal.tsx`, and `persistDiscoveredPanoptoFolders()` in `backgroundSync.ts` / `use-app-state.tsx` to persist discovered `courseId -> folderId` mappings in SQLite without overwriting manual overrides (`C1`, `TC-MOB-018`).
- **v4.1.0 Showcase Media, High-Res Store Promo Assets & Website Integration (`website/`, `apps/extension/promo/`, `apps/extension/screenshots/`, `TC-EXT-01`)**:
  - Re-captured high-resolution, pixel-perfect 1280x800 screenshots reflecting v4.1.0 UI features: Course cards grid mode (`noodle_courses_view_mode: 'cards'`), Panopto Catch-Up Queue, master-detail task split pane, dedicated Recordings tab with host tracking and duration filters, and dual monthly/weekly calendar switcher.
  - Re-generated Chrome Web Store promo slides (1-8), Marquee banner (1400x560), and Small Promo tile (440x280) featuring warm pastel palette (`#e07a5f` coral orange, `#a0613e` mocha brown, amber/cream) with clean non-industrial layout and zero institutional affiliation mentions.
  - Updated website (`website/index.html`) interactive demo with dedicated `Recordings` and `Week Calendar` tabs, and synchronized all new image assets to `website/assets/`.

### Changed
- **Website Accuracy, Feature Parity & Complete Hebrew Translations (`website/`, `TC-WEB-002`)**: Replaced inaccurate MIT license, weighted/credit-point/letter-grade GPA, `"University"` Google Tasks list / 2-way sync, and local-only preference sync statements with accurate descriptions across English and Hebrew, documented all shipped v4.1+ features (Global Instant Search `/` / `Alt+K`, What's New strip, Semester Progress, Scoped Sync, Lecturer/TA host filtering + durations, 4 Theme modes & card-based Settings, Local Folder Sync), and added full `data-i18n` Hebrew coverage across every Feature card and Comparison row.
- **Extension Record Feed Unfollowed Pill, Card-Based Settings & Coffee Overhaul (`#64`, `#65`, `apps/extension`)**:
  - **Unfollowed-Only Host Pill (`apps/extension`)**: Removed the repetitive *"Tracking host"* pill from already-followed recordings in `RecordingsTab` and `CourseDetailView`; only unfollowed recordings (`rec.host && !isHostTracked`) show the clickable `.recording-unfollowed-btn` pill (`"Unfollowed"` / `"לא במעקב"` with `"Track this host"` tooltip) while preserving `.recording-track-host-btn` (`TC-EXT-PAN-DUR-01`).
  - **Colorful Card-Based Settings UI (`#65`, `apps/extension`)**: Rebuilt `SettingsTab` (`App.tsx`, `App.css`, `i18n.ts`) into 4 category-accented glass cards (`Appearance & Display`, `Sync & Integrations`, `Courses & Config Backup`, `Account, Community & Testing`) with inline SVG icon headers, visual Theme preview swatch cards, segmented pill selectors for Language & Sync Interval, deduplicated toggle labels, and live Green/Yellow/Red urgency badge previews (`TC-EXT-SET-01`).
  - **Extension Coffee Theme Overhaul (`#64`, `apps/extension`)**: Declared `--primary-rgb` cleanly in `index.css`, upgraded `body.theme-coffee` to stepped espresso surfaces (`#15100c` / `rgba(34, 25, 20, 0.94)`), warm caramel crema accent (`#e09f5a`, `--primary-rgb: 224, 159, 90`), emerald secondary (`#22c55e`), top-edge card highlights, high-contrast espresso ink (`#1a120c`) on all active pills/buttons (fixing white-on-tan ~2.2:1 contrast), warm roasted CTA gradients replacing leaked purple/magenta buttons, and warm caramel/green semantic styling across recording tags, local FS tags, and progress bars (`TC-EXT-COF-01`).
- **Panopto Graduation from Beta (Default ON) & Fixed Start-Date History Cutoff (`packages/moodle-client`, `apps/extension`, `apps/mobile`, `TC-PAN-09`)**:
  - Graduated Panopto recordings tracking out of Beta and enabled it by default (`panoptoEnabled: true`) across extension (`storage.ts`, `serviceWorker.ts`, `App.tsx`, `Popup.tsx`, `i18n.ts`) and mobile (`settingsSyncService.ts`, `settings.tsx`, `recordings.tsx`), removing remaining Panopto Beta badges and copy.
  - Added a fixed start-date cutoff setting `panoptoSyncFromDate` (`YYYY-MM-DD | null`, synced across devices via `NOODLE_SYNC_DATA`) backed by pure-TS helpers (`normalizePanoptoSyncFromDate`, `computePanoptoDateDaysAgo`, `isPanoptoRecordingOnOrAfterDate`, `filterPanoptoRecordingsByStartDate`) in `@tautracker/moodle-client` and applied in `runSync` Stage 3 after session verification.
  - Added a compact **Panopto Recordings Start Date** selector in Onboarding Step 2 defaulting new users to **Last week** (`today - 7 days`, anchored to a fixed calendar date so new users avoid month-long backlogs while ensuring newly tracked recordings never expire after 7 days), plus presets (`Today`, `Last week`, `Last 2 weeks`, `Last month`, `All semester`) and custom date picker (`#panopto-sync-from-date`) in Settings. Existing users with `panoptoSyncFromDate: null` keep all semester recordings intact.
- **Website v4.1.0 Feature & Version Sync (`website/index.html`, `website/styles.css`, `CHANGELOG.md`, `TC-WEB-001`)**:
  - Updated the landing website badge and asset cache-busters to `v4.1.0`.
  - Updated Feature Explorer descriptions (`#features`) to reflect v4.1.0 capabilities: Master–Detail split-pane task inspection & 1-click dismiss, Monthly & Weekly calendar modes, Published-Grades GPA engine, dedicated Recordings tab & lecturer/TA host tracking, folder ZIP downloads, and Local Folder Sync.
  - Added single-line horizontal scroll handling on desktop `.mockup-tab-pills` to cleanly accommodate all 8 hero mockup tabs (`Dashboard`, `Recordings`, `Month Calendar`, `Week Calendar`, `Grades & GPA`, `Course Hub`, `Coffee Theme`, `Settings`).
- **Semester Cumulative Progress Multiswitch & All-Categories View (`apps/extension`, `TC-DASH-PROG-01`)**:
  - Upgraded the Dashboard's **Semester Progress** card (`.semester-progress-card`) with a `.view-mode-toggle-group` segmented multiswitch (`.semester-progress-switch`, matching the Courses card switcher and persisted in `localStorage` `noodle_semester_progress_mode`) allowing one-click switching between **Lectures**, **Recitations**, **Assignments**, **Total** (single bar view), and **All** (4-bar grid view `.semester-progress-grid`), with inline SVG vector icons, theme-matched styling across Default Indigo, Coffee, and Noodle themes, and exact `done/total (pct%)` counts respecting `panoptoEnabled`, `watchedRecordings`, `hiddenRecordings`, `coursesPanoptoStaff`, and `hiddenAssignments`.
- **Mobile Cockpit Streamlining, Pastel Palette, On-Demand Sync Banner & Official Brand Assets (`apps/mobile`, `TC-MOB-016`, `TC-MOB-019`, `TC-MOB-023`)**:
  - Focused `Home` (`(tabs)/index.tsx`) on the greeting header, Live Zoom Strip, Upcoming To-Do Queue, Catch-Up Recordings Queue, and Semester Cumulative Progress on phone/portrait layouts (`C2`), and added the official Noodle logo mark (`dashboard-header-logo`) to the Dashboard greeting header (`E9`).
  - Moved the tablet sidebar collapse button (`sidebar-toggle-btn`) from `sidebarHeader` to `sidebarFooter` with localized collapse labeling (`_layout.tsx`, `E3`), moved `"Manage Courses"` (`dashboard-manage-courses-btn`) into `TrackedCoursesSection` (`coursesHeader`) alongside the `"Cards / List"` switcher (`E5`), and converted the Semester Cumulative Progress category bar into a compact press-to-open dropdown menu (`semester-progress-mode-btn`, `E6`).
  - Updated `triggerSync` (`use-app-state.tsx`) and `SyncProgressBanner.tsx` so starting a sync keeps `syncWindowVisible` hidden until the user taps Sync during an active sync (`openSyncWindow`), and dismisses the banner immediately upon completion without a 2.5-second `showPostComplete` linger (`E7`).
  - Replaced `COURSE_COLOR_PALETTE` in `apps/mobile/src/constants/theme.ts` with 14 curated pastel academic tones (`#E58C7A`–`#A69382`) and updated swatch/checkbox checkmarks in `ManageCoursesModal.tsx` and `onboarding.tsx` to use `getReadableTextColor()` (`C4`, `TC-MOB-023`).
  - Regenerated all mobile & Android adaptive/launcher/splash icon assets (`apps/mobile/assets/images/*`, `apps/mobile/android/app/src/main/res/{mipmap-*,drawable-*}/*`) from `apps/mobile/assets/logo.png` on `#FAF5EB` background (`E9`, `TC-MOB-019`).

### Fixed
- **Settings Advanced Google Border Token (`apps/extension`)**: Replaced undefined CSS custom property `var(--border-color)` with `var(--border)` in Google Tasks advanced OAuth settings (`apps/extension/src/options/App.tsx`).
- **Assignment Visibility Safety, Partial-Hiding Isolation & Sync Race Hardening (`packages/moodle-client`, `apps/extension`, `apps/mobile`, `TC-SYNC-014`)**:
  - Fixed same-name activity collision in `syncEngine.ts` Stage 1 (`core_course_get_contents`) where a locked sibling module (or second same-named module) with a distinct `cmid`/`instance` could match an unlocked assignment/quiz by name and flip `uservisible = false` (`isHidden: true`) or drop the duplicate activity.
  - Guarded `availabilityinfo` and `courseFormatState.ts` `accessvisible === false` locking checks in `isCourseModuleLocked`, `processAssignment`, and `processQuiz` so modules explicitly marked `uservisible: true` by Moodle (even with informational `availabilityinfo` or omitted `url`) are never auto-hidden.
  - Tightened the Late-Submission Box auto-suppression heuristic in `syncEngine.ts` with numeric-token equality (`extractNumericTokens`) and same-`activityType` matching so generic/differently numbered assignments (e.g., submitted `"תרגיל"` vs `"תרגיל 2 - הגשה באיחור"`, or `"מטלה 1"` vs `"מטלה 1 חלק 2 - מועד מיוחד"`) never falsely hide unrelated late boxes, and ensured `aggregateUnifiedCourseItems` (`courseGrouping.ts`) and `syncAssignmentsToGoogleTasks` (`googleTasksSync.ts`) never drop distinct `uid`s within the same course or collide numeric `hiddenAssignmentIds` with `quiz:ID` items.
  - Hardened Extension visibility & settings persistence (`apps/extension`): replaced bare numeric IDs in lab course auto-hide with canonical `getActivityUid()` (`computeLabHiddenAssignments`), prevented stale `settings` React closures from clobbering `hiddenAssignments` (`storage.onChanged` listener, fresh `getSettings()` reads, partial `setSettings()` patches, `parseActivityUidFallback`, Popup post-sync refresh, and `storage.sync` quota-safe `settings_timestamps_local`), rendered the lab detection modal during onboarding step 2, processed `pendingLabHideCourseIds` on save, cleared per-user settings/timestamps on logout, updated `updateActionBadge` to watch `settings_local`, and kept assignments within an active `cutoffDate` grace period visible in Pending (`isAssignmentPastDeadline`).
  - Hardened Mobile visibility & sync (`apps/mobile`): preserved cached SQLite assignments when `result.errors` reports an assignment/quiz fetch failure (`database.ts`), prevented in-flight `performSettingsSync` from overwriting newer local `hiddenAssignments` edits and added follow-up push (`settingsSyncService.ts`), scoped lab course bulk-hiding to `{ exactCourseOnly: true }` after sync (`ManageCoursesModal.tsx`, `use-app-state.tsx`), prevented `assign`/`quiz` ID collision in `toggleAssignmentHidden`, kept `cutoffDate` grace-period assignments in To Do (`assignments.tsx`), and preserved all sub-courses in `buildTrackedUnifiedCourses` when the parent course ID is tracked (`TrackedCoursesSection.tsx`).
- **Panopto Recordings Discovery, Session Verification & Concurrency (`packages/moodle-client`, `TC-MOB-018`, `TC-PAN-08`, `TC-PAN-C1`)**:
  - Added `/blocks/panopto/panopto_content.php` AJAX block discovery (`panoptoScraper.ts`), updated session detection for Panopto 17.18 (`isAuthenticated: true` unquoted JS / `Data.svc` check), fixed swapped `fetchSesskeyFromJar(initialJar, ...)` arguments and isolated archive-year `sesskey` caches, un-gated Tier 3 `discoverCourseFolderFromBrowse` fallback, and deduplicated concurrent Tier 3 forced re-auth with accurate `'Panopto Authentication'` error accounting (`syncEngine.ts`, `C1`).
- **Nested SQLite Transaction Crash, Notification Sound, Require Cycles & Mobile UI Glitches (`apps/mobile`, `packages/moodle-client`, `TC-MOB-015`, `TC-MOB-016`, `TC-MOB-019`, `TC-MOB-020`, `TC-MOB-021`, `TC-FALLBACK-19`)**:
  - Replaced remaining nested `db.withTransactionSync` calls in `database.ts` (`saveTrackedCourses`, `saveSyncResultToDatabase`, `clearUserTablesOnLogout`) and `settingsSyncService.ts` (`writeSettingsToLocalStorage`) with re-entrant `runInTransaction()` to eliminate `ERR_INTERNAL_SQLITE_ERROR: cannot start a transaction within a transaction` (`E10`, `TC-MOB-021`).
  - Removed invalid `sound: 'default'` from `scheduleNotificationAsync` `content` in `apps/mobile/src/services/notifications.ts` while retaining `shouldPlaySound: true` and the high-importance `deadline-reminders` Android notification channel so Android uses the channel's default sound without failing on a missing `res/raw/default.wav` (`E11`, `TC-MOB-021`).
  - Extracted `MoodleApiError` into `packages/moodle-client/src/errors.ts` (with `import type` in `strategies/*.ts` and re-export in `moodleApi.ts`) to eliminate Metro/Hermes `Require cycle` warnings while preserving `instanceof MoodleApiError` (`E11`, `TC-FALLBACK-19`).
  - Replaced `NoodleGradientButton` and `AnimatedProgressBar` `<Svg>` `absoluteFill` gradient overlays with React Native native `experimental_backgroundImage` / Web `backgroundImage` linear gradients (backed by solid fallback `backgroundColor`) directly on the container in `NoodleAnimations.tsx`, eliminating Android Fabric colored background offset glitches (`E1`), and toned down `ClosestTaskGlowWrap` (`strokeWidth={1.25}`, `0.15`–`0.55` stop opacities, `18%` beam arc, `4500ms` duration, faint `rgba(160, 73, 119, 0.14)` base border, `E2`).
  - Added smooth directional slide + opacity tab transitions (`animation: 'shift'`, `lazy: false`, `detachInactiveScreens: false`, `260ms` cubic `transitionSpec`, measured viewport-width RTL-aware `sceneStyleInterpolator`, and matched swipe release handoff) in `apps/mobile/src/app/(tabs)/_layout.tsx` so switching or swiping tabs animates continuously instead of instantaneously replacing content (`TC-MOB-016`).

### Removed
- **Duplicate Dashboard Tour Button & File Row Share Action (`apps/mobile`, `TC-MOB-016`, `TC-MOB-017`, `TC-MOB-022`)**:
  - Removed the top-right Tour button from the Dashboard greeting `headerActions` in `(tabs)/index.tsx` (`E4`; Tour remains accessible from Settings and the tablet sidebar footer).
  - Removed the `"Share"` button (`<ShareIcon />`) from `MoodleFileRow.tsx` (making `onShare` optional/deprecated), keeping a single clean Download action and tap-to-open file behavior (`E8`).

## [4.1.0] - 2026-11-14

### Added
- **Dedicated Recordings Tab (`הקלטות`) & Weekly/Monthly Calendar Modes (`apps/extension`, `TC-REC-TAB-01`)**:
  - Added a dedicated **Recordings** (`הקלטות`) sidebar tab (`RecordingsTab`) using inline SVG vector icons (zero unicode emojis), featuring search by title/host/course, course filter `<select>`, status/type filter checkboxes (`Unwatched`, `Watched`, `Lectures`, `Recitations`, `Hidden`), inline `Track host` toggling via `partitionPanoptoRecordingsByTrackedHosts` / `doesRecordingMatchStaffEntries`, watched toggles, dismiss/restore via `ExtensionSettings.hiddenRecordings` and collapsible `.panopto-hidden-recordings-drawer`, plus disabled/permission CTA banners.
  - Extracted a shared `ScheduleCalendarPane` component used by both `AssignmentsTab` and `RecordingsTab` supporting segmented **Monthly** and **Weekly** (`.calendar-week-grid` with 7 non-truncated `.calendar-week-day-card` day columns) view modes persisted in `localStorage` (`noodle_calendar_view_mode`), week navigation, and optional cross-overlay toggles (`Also show recordings` / `Also show assignments`) with cross-tab focus navigation.
  - Styled filter checkboxes across `AssignmentsTab` and `RecordingsTab` as well as the Dashboard Width slider in `SettingsTab` (`.settings-range-slider`) to match the active theme palette (`--primary`, `color-scheme`, track fill, and thumb styling across Default Indigo, Coffee, and Noodle themes).
- **Universal Delete/Dismiss Buttons for Assignments & Panopto Recordings and Automatic Locked Assignment Dismissal (`packages/moodle-client`, `apps/extension`, `apps/mobile/src/app/courses.tsx`, `TC-ASN-05`, `TC-DET-05`, `TC-PAN-09`, `TC-SYNC-010`)**:
  - Wired up the `.queue-delete-btn` (`<TrashIcon />` / `<EyeIcon />`) on Dashboard Upcoming To-Do Queue items and added matching dismiss/restore buttons across all assignment cards in the **Assignments Tab** (`.assignment-card-compact-row`), **Course Page Section Tree** (`.section-assignment-item`), and **Course Page Sidebar** (`.sidebar-assign-card`).
  - Added collapsible **Hidden Assignments List** drawers (`show_hidden_assignments` / `hide_hidden_assignments`) at the bottom of each **Course Page section (week) card** (`.section-hidden-assignments-wrapper` / `.section-hidden-assignments-drawer`), at the bottom of the **Assignments Tab** feed (`.hidden-assignments-drawer`), and in the **Course Page** right-hand sidebar so dismissed and auto-hidden assignments appear under the exact section (week) they belong to while remaining accessible in storage and excluded from grades (`calculateGradesSummary`), Google Tasks sync (`syncToGoogleTasks`), and progress/gaps counts.
  - Added `@deprecated` JSDoc comments to `apps/mobile/src/app/courses.tsx` (`CoursesScreen`) documenting its legacy v3 standalone Courses tab status.
  - Added automatic detection and dismissal (`isHidden: true`) of locked/restricted Moodle assignments and quizzes (`isCourseModuleLocked`, checking `uservisible === false`, `visible === 0`, non-empty `availabilityinfo` without unlocked `url` access such as group restrictions `"זמין רק למי ש: שייך ל קבוצה 4"`, `core_courseformat_get_state` locked `cm` entries, and restricted HTML modules) while preserving `module.dates` deadlines unless already submitted or graded by the student, with full support for manual unhiding (`unhidden:<uid>`) across the UI, `calculateGradesSummary`, and `syncToGoogleTasks`.
  - Added `.queue-delete-btn` (`<TrashIcon />` to dismiss, `<EyeIcon />` to unhide) to Panopto recording cards in the **Dashboard Catch-Up Queue** (`.catchup-item`) and **Course Page** (`renderRecordingRow`), persisting dismissed recording IDs in `ExtensionSettings.hiddenRecordings` and routing them via `partitionPanoptoRecordingsByTrackedHosts` into the existing collapsible **Hidden Recordings List** (`.panopto-hidden-recordings-drawer`) while excluding them from Catch-Up queues, Toolbar Popup counts, and course progress/gaps.
- **Automated Tag-Triggered GitHub Release Workflow (`.github/workflows/release-extension.yml`, `scripts/verify-release.mjs`, `scripts/build-releases.py`, `scripts/package-source.py`, `TC-EXT-BRW-01`)**:
  - Added `.github/workflows/release-extension.yml` triggered on `v*` tag pushes (excluded via `tags-ignore: ['v*']` in `build-extension.yml` to prevent duplicate workflow runs).
  - Added `scripts/verify-release.mjs` (backed by unit tests in `scripts/verify-release.test.mjs`) to verify the pushed git tag matches `apps/extension/src/manifest.json` and `apps/extension/package.json` versions and extract release notes from `CHANGELOG.md` (`## [<version>]` with `## [Unreleased]` fallback).
  - Packaged Chrome (`noodle-v<version>-chrome.zip` with `manifest.json` `key` stripped), Firefox (`noodle-v<version>-firefox.zip`), AMO reviewer source archive (`noodle-v<version>-source-code.zip`), signed Firefox `.xpi` (`noodle-v<version>-firefox.xpi` via `web-ext sign` using `WEB_EXT_API_KEY` / `WEB_EXT_API_SECRET` secrets and configurable `AMO_CHANNEL` defaulting to `listed`), and `SHA256SUMS.txt` into the published GitHub Release.
  - Updated `docs/developer-guide.md` and `docs/TEST_CASES.md` with release workflow setup, required AMO secrets, and test case traceability.
- **Sidebar "Take Tour" Button & Store Version Update Checker Banner (`apps/extension`, `TC-EXT-03`, `TC-EXT-05`)**:
  - Added a persistent **Take Tour** button (`.sidebar-tour-btn`, `<TourCompassIcon />`, `take_tour_btn`) in the sidebar navigation directly below the Collapse Sidebar button so users can launch the 10-step onboarding tour anytime without logging out.
  - Added `apps/extension/src/shared/versionChecker.ts` (`compareVersions`, `parseChromeCrxUpdateXmlVersion`, `parseChromeWebStoreHtmlVersion`, `parseAmoApiVersion`, `parseAmoHtmlVersion`, `checkExtensionUpdate`) and background `CHECK_STORE_UPDATE` / 6-hour `storeUpdateCheck` alarm (`serviceWorker.ts`) checking Google's Omaha CRX endpoint (`clients2.google.com/service/update2/crx`, with Chrome Web Store HTML fallback) on Chromium and Firefox AMO v5 API (`addons.mozilla.org/api/v5/addons/addon/noodle/` + AMO listing fallback) on Firefox.
  - Scoped browser-specific store `host_permissions` per target build in `apps/extension/vite.config.ts` (`chromewebstore.google.com`/`clients2.google.com` on Chrome; `addons.mozilla.org` on Firefox).
  - Rendered a theme-aware `.sidebar-update-banner` above the sidebar footer whenever the published store version exceeds the installed manifest version (with a compact circular `.sidebar-update-compact` link when collapsed and persistent per-version dismiss via `dismissedUpdateVersion`), backed by new Jest unit tests (`__tests__/versionChecker.test.ts`) and E2E coverage (`TC-EXT-05`).

### Changed
- **Eliminated All Remaining Pictographic Emojis in Favor of Professional Vector SVG Icons (`apps/extension/src/options/App.tsx`, `apps/extension/src/options/LocalFsSettingsSection.tsx`, `apps/extension/src/shared/i18n.ts`, `docs/UI_SPECIFICATION.md`)**:
  - Replaced all remaining unicode emojis (`📹`, `🔗`, `🌐`, `🎥`, `📝`, `❓`, `🎬`, `📐`, `📁`, `📂`, `💻`, `⚠️`, `🛡️`, `🧪`, `📢`, `⏱️`, `✨`, `⏳`, `💬`, `🎓`, `🐙`, `🐛`, `✉️`, `⭐`, `➕`, `🎉`, `🛠️`, `📚`) across Course Detail links/assignments/sections/navigation, Panopto recording badges and headers, Settings account/support links, warning banners, Local Filesystem Sync controls, modals, and translation strings with clean inline vector SVG components (`LinkIcon`, `WarningTriangleIcon`, `ShieldIcon`, `FlaskIcon`, `MegaphoneIcon`, `QuestionCircleIcon`, `StarIcon`, `MessageSquareIcon`, `GitHubIcon`, `BugIcon`, `MailIcon`, `PlusIcon`, `VideoIcon`, `BookOpenIcon`, `GlobeIcon`, `AssignmentsIcon`, `ClockIcon`, `FolderIcon`, `CheckIcon`, `GradesIcon`).
- **Overhauled 10-Step Interactive Onboarding Tour (Zero Emojis, SVG Badges & Updated Feature Coverage) (`apps/extension/src/options/App.tsx`, `apps/extension/src/options/App.css`, `apps/extension/src/options/LocalFsSettingsSection.tsx`, `apps/extension/src/shared/i18n.ts`, `apps/extension/e2e/dashboard.spec.ts`, `TC-EXT-03`)**:
  - Replaced all unicode emoji icons/chips across the 10-slide `TourOverlay` with inline SVG vector badges (`DashboardIcon`, `SyncIcon`, `AssignmentsIcon`, `VideoIcon`, `BookOpenIcon`, `FolderIcon`, `CheckIcon`, `GradesIcon`, `SettingsIcon`, `AboutIcon`) and concise ASCII/plain-text chips.
  - Updated all 10 tour slides to reflect current capabilities across Hebrew and English: Overview (Step 0), Header Sync & Collapsible Progress Dock (Step 1), Action Strip — To-Do Queue Split Pane, Panopto Catch-Up & Trash Dismiss placeholder (Step 2), Active Zoom Sessions, Cards/List View & Filtered Gaps (Step 3), Manage Courses button highlight without auto-opening `.manage-courses-modal` + Lecturer/TA Staff Mapping (Step 4), Course Hub with Folder ZIP Download, Local PC file open & Panopto "Track this host" (Step 5, opening the first tracked course or falling back to `.courses-rows-container`), Assignments Hub with Grace Period Clocks (Step 6), Grades & GPA Tracker (Step 7), Local Folder Sync + 2-Way Google Tasks + Settings (Step 8), and Finish on About tab (Step 9).
- **Upcoming To-Do Queue Trash/Dismiss Button UI Placeholder (`apps/extension/src/options/App.tsx`, `apps/extension/src/options/App.css`, `apps/extension/src/shared/i18n.ts`, `apps/extension/e2e/dashboard.spec.ts`, `TC-DASH-REHAUL-02`)**:
  - Added `.queue-delete-btn` (`<TrashIcon size={13} />`, `ev.stopPropagation()` no-op placeholder with `TODO(hide-task-button)` comments for future irrelevant/bonus-task dismissal) to collapsed `.queue-item-meta` rows.
- **Exclude Hidden Panopto Recordings from Dashboard Gaps, Course Progress Bar & Popup Counts (`apps/extension/src/options/App.tsx`, `apps/extension/src/popup/Popup.tsx`, `apps/extension/e2e/panopto-staff.spec.ts`, `TC-PAN-09`)**:
  - Updated Dashboard `My Tracked Courses` breakdown (`gapLectures`, `gapRecitations`, `totalItems`, `doneItems`, `overallPercent`) and Toolbar Popup `unwatchedRecordings` to exclude recordings filtered into the hidden list via `partitionPanoptoRecordingsByTrackedHosts` / `doesRecordingMatchStaffEntries` when tracked lecturers/TAs are selected (preserving all recordings when zero hosts are selected).
- **Removed Quick `✓` Checkboxes from Assignment Rows (`apps/extension/src/options/App.tsx`, `apps/extension/src/popup/Popup.tsx`, `docs/UI_SPECIFICATION.md`)**:
  - Removed the circular `.quick-check-btn` (`✓`) from collapsed assignment rows in the Dashboard Upcoming Tasks Queue and `.popup-done-btn` (`✓`) from assignment cards in the Toolbar Popup so new users rely on submitting in Moodle and syncing rather than treating the queue as a manual checklist.
  - Updated the `"סמן כבוצע" / "Mark as Done"` button inside the Dashboard detail pane footer to be text-only (removing `<CheckIcon />`) with an explanatory hover tooltip noting that Moodle submissions update automatically on sync.
  - Preserved the quick `✓` watched button on Panopto Catch-Up Recordings in both the Dashboard and Toolbar Popup.

### Removed
- **Legacy Moodle Web Scraping Fallback Option Removed from Settings UI (`apps/extension/src/options/App.tsx`, `apps/extension/src/background/serviceWorker.ts`, `apps/extension/src/shared/storage.ts`, `apps/extension/src/shared/i18n.ts`, `packages/moodle-client/src/`, `apps/extension/e2e/live-extension.spec.ts`, `docs/`)**:
  - Removed the `#scraping-enabled-toggle` switch and `onToggleScraping` handler from the Settings page (`SettingsTab`), forcing `enableScraping: false` across extension sync and background workers.
  - Marked `ScraperMoodleStrategy`, `MoodleClientOptions.enableScraping`, `RunSyncOptions.enableScraping`, `StrategyContext.enableScraping`, and `ExtensionSettings.scrapingEnabled` as `@deprecated` legacy code (kept internal client implementation for backwards storage compatibility and existing `@tautracker/moodle-client` unit tests).
- **Unified Master–Detail Split Pane for Upcoming Tasks Queue (`apps/extension/src/options/App.tsx`, `apps/extension/src/options/App.css`, `apps/extension/e2e/dashboard.spec.ts`, `TC-DASH-REHAUL-02`)**:
  - Replaced the cramped inline vertical accordion inside `.queue-item` with a side-by-side split view (`.queue-card.is-split` / `.queue-split-layout`) inside the Upcoming Tasks Queue card.
  - Clicking an assignment in the queue opens a dedicated detail pane (`.queue-detail-pane`) between the task list and the Panopto Catch-Up Queue without altering the `310px` vertical card height or causing page layout shifts.
  - Framed the opened assignment detail pane with a border in the course's color (`border: 1.5px solid <courseColor>; border-inline-start-width: 4px`), featuring a pinned header (course name, topic pill, due badge, grace period clock, close `✕` button, and 2-line title), an independently scrollable vertical file column body, and a pinned bottom action toolbar.
  - Preserved full independent scrolling on the Upcoming Tasks Queue so users can inspect other tasks and switch the active assignment in one click.

### Added
- **Panopto Host-Based Lecture/Recitation Classification, Per-Course Host Columns, Exclusive Recording Filtering & Quick-Track Controls (`packages/moodle-client`, `apps/extension`, `#40`, `TC-PAN-09`)**:
  - Added `extractPanoptoHostFromAbstract()` in `panoptoScraper.ts` to extract the Zoom/session `Host` from Panopto `Data.svc/GetSessions` (`SessionRow.Abstract`, e.g. `• Host: Yoav Lahini`) and optional fallback fields.
  - Added `classifyRecordingWithSource()`, `reclassifyPanoptoRecordings()`, `doesRecordingMatchStaffEntries()`, `partitionPanoptoRecordingsByTrackedHosts()`, and `toggleTrackedHostEntry()` prioritizing per-course user-configured staff entries (`coursesPanoptoStaff`), falling back to Moodle course staff (`Teacher` / `Teaching Assistant`) with Hebrew-to-English phonetic/transliteration matching (`transliterateHebrewNameToEnglish`, `doesHostMatchPersonName`), and falling back to title keyword heuristics.
  - Added `MoodleClient.getCourseStaff(courseId)` (`RestMoodleStrategy` using `core_enrol_get_enrolled_users` with `moodlewssettingfilter: 'false'` so Hebrew names remain accessible even when Moodle language is set to English) plus `fetchCourseStaffFromParticipantsPage()` (`/user/index.php` HTML + dynamic table AJAX fallback with Roles-column-scoped parsing so Students in groups such as `"Recitation 01"` or `"Tutorial Group A"` are never misclassified as staff) populating `SyncResult.courseStaff` even when zero Panopto recordings exist at the start of the semester.
  - Cached discovered Moodle staff in `browser.storage.local` (`cachedCourseStaff`, cleared on logout via `clearUserSession`) and passed `cachedCourseStaff` into `runSync()` / `FETCH_COURSE_STAFF` (`forceRefresh?: boolean`) so Moodle staff is fetched once on first sync or modal open rather than on every sync cycle.
  - Widened the **Manage Courses** modal (`.manage-courses-modal`, `min(1280px, 95vw)`) and added dedicated **Lecturer (Lecture Host)** and **TA (Recitation Host)** columns (`CourseStaffHostColumnCell` in `PanoptoStaffEditor.tsx`) with a role label, auto-populated Moodle `<select>` combobox, manual Host addition input, and on-demand refresh alongside the `PanoptoStaffEditor` drawer.
  - Added a **Track this host** / **Tracking host** button (`.recording-track-host-btn`) on every Panopto recording row and filtered course recording lists (both `.panopto-section-card` and Panopto course section tabs) plus the Dashboard Catch-Up queue to show picked hosts exclusively once at least one lecturer/TA is chosen, moving all other recordings into a collapsible hidden recordings drawer (`.panopto-hidden-recordings-drawer`) while hiding nothing when no hosts are selected.
- **Collapsible Sync Progress Window & Floating Mini Dock (`apps/extension/src/options/App.tsx`, `apps/extension/src/options/App.css`, `apps/extension/src/shared/i18n.ts`, `TC-SYNC-013`)**:
  - Replaced the previous `✕` close button with an exclusive collapse arrow button (`.sync-window-collapse-btn`) in the sync progress window header to minimize it smoothly to the bottom viewport corner.
  - Implemented automatic collapse on outside clicks: clicking anywhere else during sync automatically collapses the window into a sleek, minimal floating pill (`.sync-progress-collapsed`) displaying live progress percent and an expand arrow.
  - Seamless re-expansion: clicking the collapsed pill or clicking the header "Sync" button while sync is running immediately restores the full progress window.
  - Automatic dismissal: once synchronization completes, the entire progress UI (both expanded and collapsed states) closes automatically.
  - Styled with full theme integration across Default Dark, Noodle (warm cream/terracotta), and Coffee (espresso/amber) themes with zero unicode emojis.

### Fixed
- **Release Packaging Script Portability & CI Artifact Paths (`scripts/build-releases.py`, `scripts/package-source.py`, `.github/workflows/build-extension.yml`)**:
  - Fixed `scripts/build-releases.py` passing argument lists with `shell=True` (which dropped CLI arguments on Linux runners) and added `--version` output naming plus manifest verification inside generated `.zip` archives.
  - Excluded `dist-firefox`, `.dev-profile`, `playwright-report`, `test-results`, `screenshots`, `releases`, and binary extension files from `scripts/package-source.py`.
  - Fixed `.github/workflows/build-extension.yml` Firefox artifact upload path (`apps/extension/dist-firefox` instead of `apps/extension/dist`).
- **Store Version Update Check Race Condition in Online CI (`apps/extension/src/background/serviceWorker.ts`, `apps/extension/src/options/App.tsx`, `apps/extension/e2e/dashboard.spec.ts`, `TC-EXT-05`)**:
  - Guarded `checkForStoreUpdate` and `App.tsx` `checkStoreUpdateOnBackground(false)` completion using `startedAt` / `checkedAt` timestamps so an in-flight live store fetch cannot overwrite newer `storeUpdateStatus` entries, and drained any startup check before seeding state in Playwright `TC-EXT-05`.
- **Panopto SSO Hidden-Tab Authentication, DeclarativeNetRequest Cookie Injection & Block Cleanup (`apps/extension/src/background/serviceWorker.ts`, `packages/moodle-client/src/syncEngine.ts`, `TC-PAN-08`)**:
  - Fixed cross-site cookie stripping in Brave browser by dynamically attaching the user's active Panopto `.ASPXAUTH` cookie via `chrome.declarativeNetRequest.updateDynamicRules` on outgoing API requests to `tau.cloud.panopto.eu`, bypassing Brave's background service worker third-party cookie restrictions at the network layer.
  - Stopped premature cookie teardown in `ensurePanoptoAuthViaHiddenTab` when already authenticated, preventing the extension from invalidating the active session before opening the hidden tab.
  - Removed unsupported `/blocks/panopto/ajax/load_panopto_block.php` call that returned HTTP 404 on TAU Moodle.
  - Documented the Brave cookie-stripping root cause, the `declarativeNetRequest` fix, and debugging signals in `docs/AI_KNOWLEDGE.md` (Section 3.M).
- **Dynamic Due Date Threshold Coloring Parity (`apps/extension/src/shared/dateUtils.ts`, `apps/mobile/src/services/dateUtils.ts`, `TC-ASN-02`, `TC-UI-04`)**:
  - Fixed a legacy bug in `getDueTextAndClass` where countdown badges (`badgeClass`) hardcoded a 72-hour threshold instead of respecting user-configured urgency thresholds (`assignmentGreenDaysThreshold: 7`, `assignmentYellowDaysThreshold: 3`).
  - Resolved issue where 3-day and 6-day assignment deadlines (e.g. "Lecture 3 Quiz", "Assignment 1 - Submission") were erroneously rendered with green `badge-success` pills instead of amber/yellow `badge-warning` pills.
  - Aligned badge background and text colors to strictly evaluate: `daysLeft > greenThreshold` -> Green (`badge-success`), `daysLeft > yellowThreshold` -> Amber/Yellow (`badge-warning`), and <= `yellowThreshold` or overdue -> Red (`badge-danger`), maintaining full parity across Chromium, Firefox, and Expo React Native mobile apps.
  - **Settings Toggle Switch Flex Squishing (`apps/extension/src/options/App.css`)**:
  - Added `flex-shrink: 0` to `.switch` and `gap: 1rem` to `.toggle-row` so long setting descriptions (such as the Panopto toggle) no longer compress the `50px` switch track and cause the checked `.slider:before` knob to overflow past the right edge.
- **Local Filesystem Sync Hardening, Serialization, Firefox Scan/`rclone` Compatibility & Chromium Streaming (`apps/extension/src/background/localFsSync.ts`, `apps/extension/src/services/fs/`, `packages/moodle-client/src/localFsPlanner.ts`, `apps/extension/src/options/App.tsx`, `LocalFsSettingsSection.tsx`)**:
  - **Tri-State File Verification for Firefox Scan / `rclone` Entries**: Introduced `checkFilePresence()` (`'present' | 'missing' | 'unverifiable'`) and `batchCheckFilePresence()` in `FileSystemProvider` / `FirefoxDownloadsProvider`. Manifest entries adopted via **Scan existing folder** (`origin: 'scan'`) or lacking a `downloadId` (including purged Firefox history) return `'unverifiable'` instead of `'missing'`, preventing `autoResyncMissingFiles` from re-downloading all scanned/`rclone` files. `adoptScannedDiskFiles()` also strips stale dead (`exists === false`) or purged Firefox `downloadId`s when a restored file is scanned on disk, normalizes Unicode NFC paths, and strips nested `rootLabel` prefixes.
  - **Async Serialization & Queue/Manifest Pruning**: Serialized `enqueueLocalFsSync`, `processLocalFsQueue`, `pauseLocalFsSync`, `resumeLocalFsSync`, `adoptScannedDiskFiles`, `reconcileLocalFsManifest`, and `resetLocalFsState` behind an in-worker `withStateLock` mutex + `mutationEpoch`/`controlEpoch` guards, prevented mid-flight eviction races from committing removed/excluded queue items back into `manifest.files`, routed UI manifest reconciliation through a new `LOCAL_FS_RECONCILE` background message instead of concurrent UI storage writes, pruned orphan manifest/course-folder entries against current planned items (fixing assignment attachment/submission key prefixes), evicted obsolete/already-synced `existingQueue` entries, and cleared resolved `'failed'` / obsolete `'skipped_too_large'` status logs automatically.
  - **Pause -> Resume Race & MV3 Worker Sleep Safety**: Replaced blocking `sleep()` waits with abortable sliced `abortableSleep()` (capping batch breathers at MV3-safe 7.5s across <=2.5s slices), made `resumeLocalFsSync()` drain an aborting `activeQueuePromise` safely with `controlEpoch` yielding to later pauses, preserved `completedInCycle`/`totalQueued`/`isInitialBulkMode` across Pause -> Resume, settled paused last-item completions cleanly to `'idle'`, prevented in-flight `RateLimitError`s from flipping `'paused'` into `'cooldown'`, and transitioned `'paused'`/`'cooldown'` queues cleanly to `'idle'` when folder scanning or eviction drains the queue.
  - **Counter Reconciliation & Observability**: Kept `totalQueued === completedInCycle + pendingCount`, added `plannedTotal` and `pendingCount` to `LocalFsStatus`, displayed live `syncedCountTotal / plannedTotal`, pending remaining counts, formatted `lastSyncAt`, and progress telemetry even outside the `'syncing'` state, and reset disabled cycle status cleanly to `'idle'` when toggling Local FS OFF.
  - **Single-Pass Firefox Downloads & Strict Matching**: Removed the redundant aborted GET `preflightMoodleDownloadUrl` preflight; Firefox now downloads each file in a single `browser.downloads.download()` request with byte-limit (`maxBytes`), `text/html`/small non-`.json` `application/json`/`finalUrl`+`url` SAML redirect, and `SERVER_UNAUTHORIZED`/`SERVER_FORBIDDEN` interception + awaited temporary download cleanup + one-shot `reauthenticate()` recovery. Removed loose `relSuffix`-only matching from `findBestMatchingDownload()`.
  - **Non-Downloadable Scan/`rclone` File Badges & Firefox UI Safeguards**: Rendered Firefox manifest entries lacking a numeric `downloadId` (adopted via Scan/`rclone`) with the blue Web action + an explanatory tooltip (`FileOpenAction`, `handleOpenFileInNewTab`) instead of a misleading emerald PC button that fails `downloads.open()`. Suppressed immediate auto-download upon enabling Local FS on Firefox (`handleToggleEnabled`), normalized subfolder paths (`sanitizeRelativePath`) before comparing against `config.rootLabel`, and guarded the Escape-dismissible confirmation dialog while busy before `resetLocalFsFolderOnBackground()` runs (`handleSaveFirefoxSubfolder`).
  - **Chromium FSA Permission Mapping, Streaming Writes & Planner Hardening**: Mapped `NotAllowedError`/`SecurityError` across `ChromiumFsaProvider` operations (`queryHandlePermission`, `getDirectoryHandle`, `getFileHandle`, `createWritable`, `pipeTo`) into `LocalFsPermissionError`; streamed Chromium `ReadableStream` bodies through a byte-counting/aborting `TransformStream` into `FileSystemWritableFileStream` instead of buffering entire files into RAM, checked `Content-Length > maxBytes` prior to bounded `checkIsJsonApiError()` body reads (capped at 16 KB for un-lengthed streams); pre-seeded `usedCourseFoldersLower` from `existingCourseFolderNames` before assigning new course folders and filtered courses/materials by `trackedCourseIds` in `buildLocalFsTreePlan`.

### Removed
- **Archive Course Sync Setting & Dead REST Calls (`apps/extension/src/options/App.tsx`, `apps/extension/src/shared/storage.ts`, `apps/extension/src/shared/i18n.ts`, `packages/moodle-client/src/strategies/restStrategy.ts`, `packages/moodle-client/src/moodleApi.ts`, `packages/moodle-client/src/syncEngine.ts`)**:
  - Removed the non-functional `syncArchive` setting and `#sync-archive-toggle` UI from extension options.
  - Removed dead REST API calls to past-year archive endpoints (`${urlHost}/${year}/webservice/rest/server.php`). Since past academic year archive instances on TAU Moodle are separate databases that do not recognize active session REST tokens (`invalidtoken`) and do not enable mobile web services, archive courses were only ever retrievable through web scraping + SAML session initialization (`ScraperMoodleStrategy`). Because Noodle strictly operates in pure client API mode without scraping (`enableScraping: false`), archive courses cannot be retrieved via REST, making the toggle ineffective.


## [4.0.3] - 2026-11-11
### Added
- **Sync Archive Courses Setting & Endpoint Suppression (`packages/moodle-client/src/strategies/restStrategy.ts`, `packages/moodle-client/src/strategies/scraperStrategy.ts`, `packages/moodle-client/src/syncEngine.ts`, `apps/extension/src/shared/storage.ts`, `apps/extension/src/shared/i18n.ts`, `apps/extension/src/options/App.tsx`, `TC-CRS-09`, `TC-CRS-10`)**:
  - Added configurable opt-in toggle `syncArchive` (default: `false` / Off) allowing students to choose whether to scan past academic year archive portals (`moodle.tau.ac.il/${currentYear - 1}/`).
  - When disabled (default), Moodle course enrollment and assignment queries bypass archive year domains entirely, eliminating redundant 401/404 archive errors and saving extensive network roundtrips.
  - When enabled, students taking deferred exams (מועדי ב'/ג') or completing prior year courses can discover and track past-year course items seamlessly.
- **Pedagogical Grades Calculation Engine & Concise Policy Notice Banner (`packages/moodle-client/src/gradesCalculation.ts`, `apps/extension/src/options/App.tsx`, `apps/extension/src/options/App.css`, `apps/extension/src/shared/i18n.ts`, `apps/mobile/src/app/grades.tsx`, `apps/mobile/src/services/i18n.ts`, `packages/moodle-client/__tests__/grades.test.ts`, `TC-GRD-04`, `TC-GRD-05`, `TC-GRD-06`, `TC-GRD-07`)**:
  - Implemented pure TypeScript calculation engine `calculateGradesSummary` in `@tautracker/moodle-client` with strict academic policies:
    * **Published Grades Only**: Only activities with an official published grade (`grade !== null && grade !== undefined`) are displayed and calculated in GPA.
    * **No Synthetic Zeros**: Overdue and unsubmitted assignments are never defaulted to 0 (if a score is 0, it must be the official grade assigned in Moodle).
    * **Pending Submissions**: Submitted tasks awaiting grading are excluded until an instructor posts a score.
    * **Exclusions**: Excludes hidden assignments (`isHidden` or present in `settings.hiddenAssignments`) and unsubmitted tasks locally marked as done (`isCompleted && !isMoodleSubmitted`).
    * **Administrative Course Filtering**: Automatically excludes safety tutorial and administrative courses (e.g., prefix `5800...`, `5900...` via `isAdministrativeCourse`).
    * **Consistent Course Average Display**: Eliminated raw Moodle `Course Total` (which displayed confusing partial semester point sums like 16.67 and 33.33) in favor of the actual calculated course average (`Avg: 50.00` and `Avg: 100.00`), perfectly matching the Estimated GPA formula (`75.00`).
    * **Bonus Items**: Bonus items (`isBonus: true`) are displayed with a minimalist badge without skewing the unweighted average ratio denominator.
  - Added a concise, subtle policy notice banner (`.grades-calc-notice`) at the top of the Grades tab informing students that only published grades in Moodle are factored into GPA.
  - Full cross-platform parity between Chrome/Firefox extension and Expo React Native mobile app.
  - Removed remaining unicode emojis (`✨`, `💬`) from grade tables and instructor feedback callouts in strict compliance with Rule 10 (Zero Emojis in UI / Minimalist Design).
- **Default Visible Zoom Links, Denylist Persistence & Popup Filter Synchronization (`packages/moodle-client/src/activityState.ts`, `apps/extension/src/shared/storage.ts`, `apps/extension/src/options/App.tsx`, `apps/extension/src/popup/Popup.tsx`, `apps/mobile/src/app/courses.tsx`, `apps/mobile/src/app/index.tsx`, `TC-ZM-08`)**:
  - Transitioned Zoom visibility to a clean denylist architecture (`hiddenZoomMeetings`, default: `[]`) with pure TypeScript helper functions `getZoomMeetingKey()` and `isZoomMeetingHidden()`.
  - Guaranteed that all detected and future course Zoom meetings default to **visible** (`isZoomMeetingHidden` returns `false` when no meeting is explicitly hidden).
  - Synchronized live Zoom meeting detection across dashboard, extension popup, and mobile views to include a 15-minute early window (`-15m` to `+120m` from scheduled start time) so active lecture sessions appear promptly when students join early.
  - Fixed extension popup live meeting filtering to strictly exclude hidden Zoom meetings, ensuring parity with the dashboard visibility state.
  - Eliminated all remaining unicode emojis (`📹`, `🎉`, `📁`, `📐`, `🎬`, `⏳`, `🔄`) from `Popup.tsx` and mobile views in strict compliance with Rule 10 (Zero Emojis in UI / Minimalist Design), replacing them with accessible vector SVG icons.
- **Comprehensive Multi-modal Zoom Meeting Detection for `mod_zoom` and LTI Pro (`packages/moodle-client/src/zoomScraper.ts`, `packages/moodle-client/src/syncEngine.ts`, `apps/extension/src/background/serviceWorker.ts`, `TC-ZM-07`)**:
  - Resolved critical issue where courses utilizing official Moodle Zoom activities (`mod_zoom`) or embedded LTI iframes yielded zero detected meetings during sync.
  - Implemented resilient server-rendered HTML table parsing in `extractZoomMeetingsFromHtml` to capture spaced meeting IDs (e.g., `840 9026 3132` $\rightarrow$ `84090263132`), Hebrew class topics, start times, and direct join links directly from Moodle activity view pages (`/mod/zoom/view.php?id=...`).
  - Added robust human-readable Zoom date-time parsing in `parseZoomHumanDateTime` supporting recurring and relative strings (`Tomorrow (Recurring) 7:05 AM`, `Today 8:05 AM`, `Thu, Nov 12 (Recurring) 4:00 AM`, etc.).
  - Updated `getScrapeJar` so browser extension environments always initialize a valid `CookieJar` and ingest active session cookies (`moodleCookies`), ensuring meeting scraping operates reliably even when HTML fallback scraping is disabled.
  - Updated background service worker `performBackgroundSync` to query `browser.cookies.getAll({ domain: 'moodle.tau.ac.il' })` and deliver active Moodle cookies into `runSync`.
- **Subtle Non-Overlapping Sync Progress Window & Theme Design Language (`apps/extension/src/options/App.tsx`, `apps/extension/src/options/App.css`, `apps/extension/src/shared/i18n.ts`, `TC-SYNC-013`):**
  - Replaced bulky anchored popover with a subtle, non-overlapping floating tray window (`.sync-progress-window`) docked in the bottom corner of the viewport (`bottom: 1.5rem; inset-inline-end: 1.5rem; width: 248px;`), preventing overlap with headers, search inputs, filter pills, and upcoming tasks.
  - Complete theme design language integration:
    * *Noodle Theme*: Warm cream glass (`rgba(253, 246, 240, 0.96)`), terracotta borders (`rgba(194, 112, 68, 0.22)`), and warm text.
    * *Coffee Theme*: Rich espresso glass (`rgba(29, 23, 19, 0.96)`), amber caramel borders (`rgba(217, 160, 102, 0.24)`), and caramel accents.
    * *Dark Theme*: Dark slate glass (`rgba(24, 25, 36, 0.95)`), subtle white borders (`rgba(255, 255, 255, 0.1)`), and indigo accents.
  - Lists discrete, sequential sync task items with live status badges:
    * *User Information & Authentication* (`sync_task_init`)
    * *Enrolled Courses & Academic Routing* (`sync_task_mapping`)
    * *Assignments & Quizzes Global Manifest* (`sync_task_global_fetch`)
    * *Course Contents, Files & Media* (`sync_task_courses`) with live scanned counter (`X / Y courses scanned`)
    * *Activity Submissions & Attempt Statuses* (`sync_task_activities`) with live verified counter (`X / Y activities checked`)
    * *Panopto Recordings* (`sync_task_panopto`, conditionally rendered when Panopto is enabled)
    * *Finalizing, Late-Box Heuristics & Cache* (`sync_task_finalizing`)
  - Dynamic visual indicators transition cleanly from pending (neutral dot) $\rightarrow$ active (monochrome spinning glyph + item counter) $\rightarrow$ done (green checkmark badge) $\rightarrow$ error (red alert badge if failed).
  - Features a clean footer with live stage description, overall completion percentage, and 2.5-second auto-close on successful completion.
- **Decoupled Panopto Sync Pipeline (`packages/moodle-client/src/syncEngine.ts`, `packages/moodle-client/src/syncProgress.ts`, `TC-SYNC-013`):**
  - Fully decoupled slow Panopto LTI resolution and folder session scraping from Stage 1 course contents fetching into a dedicated Stage 3 (`panopto`).
  - Core Moodle course contents, sections, files, Zoom links, assignments, quizzes, and submissions finish in ~2-3 seconds without waiting on Panopto.
  - When Panopto integration is enabled, recordings are discovered and scraped in their own dedicated stage with dynamic stage progress calculation (`panoptoTarget`). When disabled, the stage is skipped entirely.
- **Theme-by-Time Automatic Switching (`apps/extension/src/shared/storage.ts`, `apps/extension/src/shared/i18n.ts`, `apps/extension/src/options/App.tsx`, `apps/extension/src/popup/Popup.tsx`)**:
  - Added opt-in automatic theme switching (`theme: 'time'`) that uses Noodle theme during daytime hours and transitions to Coffee theme in the evening/night.
  - Added configurable daytime start (`themeTimeDayStart`, default 7:00) and evening start (`themeTimeDayEnd`, default 17:00) with localized settings controls.
  - Added active interval watching (every 30 seconds) in both full options dashboard and popup to dynamically update body theme classes without manual refresh.
- **Dedicated Manage Courses Action in Settings (`apps/extension/src/options/App.tsx`)**:
  - Lifted course management modal state to top-level `App` view, enabling course configuration to be opened directly from either the Dashboard or the newly added Settings section.

### Changed
- **Refined Signature Purple-Orange Accents for Key Action Buttons (`apps/extension/src/options/App.tsx`, `App.css`, `index.css`)**:
  - Re-styled the "Manage Courses" button (`.manage-courses-trigger-btn`) and assignment "Go to Course" CTA buttons with Noodle's signature warm purple-orange gradient (`linear-gradient(135deg, rgba(124, 58, 237, 0.88), rgba(234, 88, 12, 0.88))`) with soft hover elevations, calibrated opacity, and full Coffee theme compatibility.
- **Course Card Layout Streamlining & Clean Status Badging (`apps/extension/src/options/App.tsx`, `App.css`)**:
  - Removed redundant "Go to Course" buttons from course cards to reduce visual clutter, as clicking anywhere on the card or title navigates directly to the course detail view.
  - Removed the literal word "gaps" / "פערים" from course card gap counters, displaying clean, minimal ratio pills `(X/Y)` instead.
- **Continuous Flowing Border Beam for Imminent Task (`apps/extension/src/options/App.tsx`, `App.css`)**:
  - Replaced the horizontal metallic sweep animation with a sleek, subtle flowing edge beam (`.closest-task-glowing-border`) using an animated conic gradient with a permanent subtle perimeter outline (`border: 1px solid var(--border)`), smoothly guiding attention to the student's next imminent deadline.
- **Due Date Urgency Color Dynamic Mapping on Course Pages (`apps/extension/src/options/App.tsx`)**:
  - Fixed unsubmitted assignment due dates on course detail pages that were previously hardcoded to red regardless of due date; now dynamically evaluated through `getDueDateColorClass` adhering to user-configured due date color thresholds.
- **Suppression of Zoom Hub Fallbacks as Fake Meeting Join Links (`packages/moodle-client/src/zoomScraper.ts`, `apps/extension/src/options/App.tsx`, `TC-ZM-07`)**:
  - Prevented generic Moodle Zoom activity portal URLs (`/mod/zoom/view.php`) from being displayed as actual joinable Zoom meetings when no specific meeting links or scheduled sessions exist.
- **Anti-Jitter Level-Based Atomic UI Updates & Silent Background Sync (`packages/moodle-client/src/syncEngine.ts`, `apps/extension/src/options/App.tsx`, `apps/extension/src/background/serviceWorker.ts`, `TC-SYNC-013`)**:
  - Eliminated high-frequency per-item `onPartialSync` emissions in inner loops (which previously fired up to 50–100 times in 2 seconds, causing layout shifts, jumping cards, and jittering progress bars).
  - Transitioned to clean, atomic level-based updates: Level 1 (Course Contents, Files, Folders, Links, Sections, Zoom meetings), Level 2 (Assignments, Quizzes, and Grade Summaries), and Level 3 (Panopto recordings).
  - Background periodic syncs triggered by alarms now run silently without popping open the `.sync-progress-window` unprompted, showing only the rotating sync glyph on the header button; manual sync explicitly displays the progress window.
- **Popup Sync Icon Upgrade to Vector SVG & Zero-Emoji Conformance (`apps/extension/src/popup/Popup.tsx`, `apps/extension/src/popup/Popup.css`, Rule 10)**:
  - Replaced legacy unicode `{loading ? '⏳' : '🔄'}` emoji toggle in `.sync-icon-btn` with the modern vector SVG sync icon and `.spinning-sync-icon` continuous rotation animation matching the dashboard header design language.
- **Default Automatic Sync Interval Updated to 1 Hour (`apps/extension/src/shared/storage.ts`, `apps/extension/src/background/serviceWorker.ts`, `apps/extension/src/options/App.tsx`, `apps/extension/src/shared/i18n.ts`, `TC-SYNC-05`)**:
  - Updated `syncIntervalMinutes` default setting and service worker fallback from 5 minutes to 60 minutes (1 hour) to reduce background network load while maintaining dependable periodic updates.
  - Updated settings dropdown default selection and localized option strings in both Hebrew and English.
- **Zero-Emoji Calendar Cleanup Across Dates & Badges (`apps/extension/src/options/App.tsx`, `apps/mobile/src/app/courses.tsx`, `apps/mobile/src/app/index.tsx`, `apps/mobile/src/services/notifications.ts`, Rule 10)**:
  - Removed unicode `📅` calendar emojis from meeting datetime displays (`📅 {new Date(m.startTime).toLocaleString()}` $\rightarrow$ `{new Date(m.startTime).toLocaleString()}`), lecture recording badges, and mobile assignment due dates, adhering strictly to the zero-emoji minimalist aesthetic.
- **Visual Reformatting & Colorful Readability Overhaul for About Page (`apps/extension/src/options/App.tsx`, `apps/extension/src/options/App.css`, `TC-UI-05`)**:
  - Replaced the plain, monochromatic bullet lists in Features, Pro Tips, and Privacy accordions with structured item cards (`.about-item-card`) featuring theme-aware pastel color accents and minimalist SVG vector icons to eliminate dense walls of plain text.
  - Features section now highlights each capability with distinct pastel badge containers: Google Tasks/Calendar Sync (Sky Blue), Lab Course Experiment Detection (Purple), Spotlight & Countdown (Amber), Zoom Hub (Emerald), Panopto Tracking (Rose), Fast File Browser (Sky Blue), and Custom Themes (Orange).
  - Pro Tips and Privacy accordions now feature category-specific SVG icon headers, numeric count badges (`7`, `5`, `4`), and animated vector chevrons replacing raw bullet markers.
  - Action link cards in the top hero description now have dedicated color accents and styled icon boxes for Website (Sky), Chrome Web Store (Amber), GitHub Repository (Purple), Issue Tracker (Rose), Support Email (Emerald), and Interactive Tour (Indigo).
  - Preserved 100% of the exact Hebrew and English content, strings, and translation keys with zero emojis added.
- **Settings Page Hierarchy Reorganization (`apps/extension/src/options/App.tsx`)**:
  - Prioritized user-critical controls at the top of the Settings tab: Appearance & Theme (including Theme-by-Time), Due Date Colors (urgency thresholds), Manage Tracked Courses, and Configuration Backup (Export/Import).
  - Modernized configuration import with clean SVG vector `<UploadIcon />` and removed extraneous emojis across settings headers and buttons.
- **Default View Mode & Calendar View Persistence (`apps/extension/src/options/App.tsx`)**:
  - Set default courses view mode on initial load to `cards` instead of `list`.
  - Set default calendar view state to `true` (open by default) and persisted user toggle choices in `localStorage` (`noodle_show_calendar_view`).
- **Button Styling & Action Hierarchy Consistency (`apps/extension/src/options/App.tsx`, `apps/extension/src/index.css`)**:
  - Standardized "Go to Course" across all views (Course Cards, Course Rows, Queue, Assignments Table) as secondary action buttons (`secondary-btn btn-sm`/`btn-xs`) with `<BookOpenIcon />`.
  - Standardized "Submit" / "Submit in Moodle" across all views (Upcoming Queue, Assignments Table, Course Detail View) as primary submission CTAs (`primary-btn btn-xs action-submit-btn`).
  - Removed unicode `⚙️` icon from "Manage Courses" button and modal header in compliance with Zero-Emoji minimal design rules.
- **Coffee Theme Color Vibrancy & Custom Color Restoration (`apps/extension/src/index.css`)**:
  - Restored student custom course colors across course cards, rows, and upcoming queue in Coffee theme by removing blanket `!important` color overrides on `h4` and `.stat-val`.
  - Enhanced contrast and color vibrancy for urgency badges (`.badge-success`, `.badge-warning`, `.badge-danger`, `.badge-muted`) and primary action buttons.
### Changed
- **Zero-Emoji Design Standard & Minimalist Vector Iconography (.agents/rules/03-coding-constraints.md, docs/UI_SPECIFICATION.md, AGENTS.md, pps/extension, pps/mobile)**:
  - Established a strict project-wide prohibition of colorful unicode emojis in user-facing components, lists, cards, badges, and file trees (e.g. 📕, 📦, 💻, 🖼️, 📄, 📁) to eliminate amateurish, 'AI-generated' visual aesthetics.
  - Replaced file-type emojis with clean, subtle, monochrome SVG vector icons (<FileIcon />, <FolderIcon />) and clean typography across both Chrome/Firefox extension options pages and the Expo React Native mobile course browser.
  - Removed getFileEmoji utility from pps/extension/src/shared/mimeUtils.ts.

### Fixed
- **Eliminated Duplicate "Marked as done" Badge in Assignment Cards (`apps/extension/src/options/App.tsx`, `TC-ASN-15`)**:
  - Resolved UI redundancy where assignment cards in the Assignments Hub and Course Detail sidebar displayed duplicate "Marked as done" labels side-by-side (once as an auxiliary inline tag in the title metadata row and again as the status badge on the right).
  - Streamlined the card header layout to display a single authoritative "Marked as done" badge on the right alongside the "Submit in Moodle" CTA and completion checkmark.
- **Decoupled Local "Mark Done" State from Moodle Submission Status (`apps/extension/src/options/App.tsx`, `apps/mobile/src/app/index.tsx`, `apps/mobile/src/app/courses.tsx`, `TC-ASN-15`)**:
  - Fixed a critical misbehavior where marking an assignment or quiz as "Done" on the user's personal checklist forcefully modified the assignment's official `status` property to `'Submitted'`, misleadingly rendering the green `הוגש! / Submitted!` badge on assignments that were never submitted to Moodle.
  - Preserved authentic Moodle submission status (`a.status`: `'Assigned' | 'Submitted' | 'Not submitted'`) while tracking personal completion independently via `isCompleted`.
  - Updated the assignments table, course detail view, and mobile app to display a distinct `סומן כהושלם / Marked as done` badge when completed locally, while keeping the "Submit in Moodle" CTA accessible whenever unsubmitted in Moodle (`!a.isMoodleSubmitted`).
- **Two-Way "Mark Done" / "Mark as To Do" State Synchronization (`packages/moodle-client/src/activityState.ts`, `apps/extension/src/options/App.tsx`, `apps/extension/src/background/serviceWorker.ts`, `apps/mobile/src/app/index.tsx`, `apps/mobile/src/app/courses.tsx`, `TC-ACT-02`, `TC-ASN-14`)**:
  - Fixed an issue where the "Mark Done" and "Mark as To Do" buttons had stopped working (doing nothing when clicked) due to strict numeric-vs-string identifier comparison (`Set.has(a.id)` where `a.id` was a number while `completedAssignments` stored canonical strings like `"assign:123"`).
  - Exported `isMoodleActivitySubmitted` from `@tautracker/moodle-client` to evaluate actual completion across grades, manual completion, finished attempts, and submission flags.
  - Rewrote assignment list mapping and toggle handlers across the extension dashboard, course detail view, toolbar badge updater, and mobile app to use canonical `isActivityCompleted` and `matchesActivityIdentifier`, ensuring instant UI state updates and two-way toggle behavior across both Chrome/Firefox and mobile.
- **Submitted & Graded Quiz Recognition and Google Tasks Re-Addition Fix (`packages/moodle-client/src/syncEngine.ts`, `activityState.ts`, `googleTasksSync.ts`, `TC-GT-10`)**:
  - Fixed an issue where submitted and graded quizzes (such as Software 1 "Lecture 2 Quiz") were not removed from Google Tasks and were continuously re-added when deleted because past deadlines flipped nominally unsubmitted items to `'Not submitted'`.
  - Added automatic activity completion detection (`completion === 2` with `completiondata.state === 1 || 2`) and gradebook score detection (`grade !== null`) in `processQuiz` and `processAssignment`, ensuring quizzes and assignments completed through automatic criteria or graded in Moodle are marked `status: 'Submitted'` and `isCompleted: true`.
  - Updated `isActivityCompleted` in `activityState.ts` and `isAssignmentDone` in `googleTasksSync.ts` to recognize graded activities and completion flags as completed tasks.
  - Implemented cross-portal activity deduplication in `syncAssignmentsToGoogleTasks` prioritizing completed and graded entries across sub-courses in unified multi-portal courses.
  - Added unit and integration test suites in `quizSync.test.ts`, `activityState.test.ts`, and `googleTasks.test.ts` (`TC-GT-10`).
- **True Deadline Calculation & Late Submission Cutoff Separation (`packages/moodle-client/src/syncEngine.ts`, `types.ts`, `apps/mobile/src/services/database.ts`)**:
  - Fixed an issue where assignments with a late submission grace period (`cutoffdate > duedate`) had their deadline erroneously pushed to the cut-off date (e.g. November 12 instead of November 9 in "תרגיל בית 1").
  - Corrected the True Deadline computation formula: individual student extensions (`extensionduedate`) take top priority, followed by nominal deadlines (`duedate`), only falling back to `cutoffdate` when no nominal deadline is configured (`duedate === 0`).
  - Added optional `cutoffDate` (ISO 8601 string) to the shared `Assignment` interface and persisted it in SQLite database tables (`assignments`, `assignments_v2`) with self-healing migration.

### Added
- **Interactive Course Folder (`mod_folder`) Directory Browser & Single-File Access (`apps/extension`, `apps/mobile`, `packages/moodle-client`)**:
  - Transformed Moodle folder (`mod_folder`) cards from opaque summary containers into fully interactive directory browsers with smooth expand/collapse toggles (defaulting to expanded).
  - Exposed individual files inside course folders with extension-specific emoji icons (`getFileEmoji`), file sizes, direct single-file download buttons, and 1-click in-browser/local PC opening via `FileOpenAction`.
  - Preserved internal nested subfolder directory hierarchies (`relativePath`) with styled subfolder container headers (`📁 <subfolder>/`).
  - Added resilient empty folder handling in `syncEngine.ts`: folders without files (`files: []`) render an empty state notice and gracefully disable ZIP generation instead of throwing errors or dropping the folder module.
  - Added automated Playwright E2E verification in `moodle-structures.spec.ts` (`TC-EXT-015`) validating folder file rendering, subfolder paths, and header collapse/expand toggles.
- **Local Filesystem Sync Engine & Mirroring Architecture (`Issue #18`, `packages/moodle-client/src/localFsPlanner.ts`, `apps/extension/src/services/fs/`, `apps/extension/src/background/localFsSync.ts`, `apps/extension/src/options/LocalFsSettingsSection.tsx`)**:
  - Added opt-in Local Filesystem Sync (`enabled: false` by default) to mirror course modules (`mod_resource`, `mod_folder` preserving internal subfolders, and optional `mod_assign` attachments/submissions) to a local folder on disk with cross-platform filename/path sanitization (`sanitizePathSegment`, `sanitizeRelativePath`, Windows reserved name guarding, and path-length compaction).
  - Implemented a browser-agnostic `FileSystemProvider` strategy pattern: `ChromiumFsaProvider` (native File System Access API with `FileSystemDirectoryHandle` persisted in IndexedDB `NoodleLocalFsDB` and zero extra Chrome permissions) and `FirefoxDownloadsProvider` (`browser.downloads` using preflighted persistent HTTPS URLs rather than transient `blob:` URLs, `reconcileManifest()` / filename-based stale `downloadId` healing across restarts, `browser.downloads.open`, and `browser.downloads.search` without duplicating files in OPFS, scoping `downloads`/`downloads.open` strictly to the Firefox manifest build in `vite.config.ts`).
  - Added collapsible OS symlink/junction copy-paste helpers (`ln -s`, `mklink /J`) in Firefox Settings for syncing outside `Downloads/`.
  - Implemented adaptive sequential bulk throttling (`safe` and `moderate` profiles, randomized jitter, payload cooldowns, periodic batch breathers, exponential backoff, 15-minute WAF/rate-limit circuit breaker, HTML SSO & Moodle JSON exception interception guards, and `localFsResume` MV3 watchdog recovery).
  - Added fast incremental diffing (`planLocalFsDiff`) and an opt-in `autoResyncMissingFiles` Settings toggle (default OFF so intentional local deletions stay deleted unless enabled).
  - Enabled instant local-first file opening (`FileOpenAction`, `handleOpenFileInNewTab`) with clear visual differentiation: synced files show an emerald PC/Monitor icon button (`.file-action-local`) without a Moodle URL hover preview and open locally synchronously (`downloads.open` on Firefox before any awaits; `blob:` tab on Chromium), while unsynced files show a blue Web/Globe icon link (`.file-action-web`). Falls back seamlessly to Moodle HTTPS and switches back to the Web icon if a local file is missing.
  - Enforced strict machine-local isolation (all `localFs*` settings/manifests are stored exclusively in `browser.storage.local` + IndexedDB and excluded from `NOODLE_SYNC_DATA` / `browser.storage.sync`) and clean `LOGOUT` metadata/handle teardown that preserves user files already mirrored on disk.
  - Added pre-download existing-file adoption (`adoptExistingFiles()` in both providers + Firefox `<input webkitdirectory>` scanner `LOCAL_FS_ADOPT_SCANNED` / `adoptScannedDiskFiles()`) so reinstalling the extension or pointing at an existing local folder adopts files already on disk instead of re-downloading everything.
  - Added unit tests (`packages/moodle-client/__tests__/localFsPlanner.test.ts`), Chrome/Firefox manifest permission assertions (`scripts/test-build-parity.mjs`), Playwright end-to-end tests (`apps/extension/e2e/local-fs-sync.spec.ts`), and cataloged `TC-LFS-01` through `TC-LFS-07` in `docs/TEST_CASES.md`.
- **Late Submission Grace Period Vector Clock Indicator (`apps/extension/src/options/App.tsx`, `App.css`, `apps/extension/src/popup/Popup.tsx`, `apps/extension/src/shared/i18n.ts`, `dateUtils.ts`)**:
  - Added a sleek vector SVG clock icon (`ClockIcon`, strictly avoiding emojis) rendered alongside assignment due dates whenever a late submission grace period is active (`hasGracePeriod(assignment) === true`).
  - Hovering over the clock icon displays an informative, localized tooltip: `"Late assignment accepted til {date}"` / `"מטלות באיחור יתקבלו עד {date}"`.
  - Rendered across the Dashboard Upcoming To-Do Queue, Assignments Feed compact cards, Split-Pane Monthly Calendar pills, Course Detail View assignment sections, and the Extension Popup.
  - Added automated test suite `TC-DEADLINE-01` in `packages/moodle-client/__tests__/assignments.test.ts` and cataloged test case `TC-ASN-13` in `docs/TEST_CASES.md`.

### Changed
- **Unified Feature Explorer & High-Resolution Real App Mockup Showcase (`website/index.html`, `website/app.js`, `website/styles.css`, `CHANGELOG.md`)**:
  - Replaced promotional marketing slides inside the desktop window mockup frame (`.mockup-frame`) with real 2880×1900 high-resolution application screenshots (`main-dashboard.png`, `calendar-view.png`, `grades-page.png`, `course-9999-detail.png`, `dashboard-coffee-theme.png`, `settings-page.png`), giving visitors an authentic, interactive preview of the running extension.
  - Unified the static showcase gallery cards and feature tabs into a single responsive, interactive 6-tab Feature Explorer (`#features`): Deadlines & Spotlight, Google Tasks Sync, Calendar View, Grades & GPA, Zoom & Panopto, and Themes & Personalization.
  - Eliminated repeating content and redundant card grids to create a concise, focused narrative flow without repeating assets or copy.
  - Added hash deep-linking (`#sync`, `#calendar`, `#grades`, `#zoom`, etc.) in `app.js` to automatically activate corresponding feature tabs and smooth-scroll to `#features`.
  - Fixed duplicate HTML ID by mapping "Why We Built Noodle" to `id="why"` and "Default Moodle vs Noodle" to `id="comparison"`.
  - Streamlined desktop and mobile navbar links to eliminate top bar clutter and text meshing.
  - Synced Google verification token (`googlecf7315beb0f24cc0.html`) into `Noodle/website` and updated live deployment at `noodle.mantin.dev`.
- **Extended Website Showcase Gallery & High-Res App Mockups (`website/index.html`, `website/styles.css`, `website/assets/`, `scripts/generate-promo-assets.mjs`)**:
  - Added 3 new high-resolution promotional slides to the generation suite: Slide 6 (Visual Monthly Calendar Hub), Slide 7 (Academic Grades & GPA Tracker), and Slide 8 (Two-Way Google Tasks & Calendar Sync).
  - Expanded the Hero Mockup switcher on `noodle.mantin.dev` to 6 live interactive tabs (`Dashboard`, `Calendar`, `Grades & GPA`, `Course Hub`, `Coffee Theme`, and `Settings`).

### Added
- **Redesigned Clean Small Promo Tile (`apps/extension/scripts/generate-promo-assets.mjs`, `promo/promo-small-tile.png`, `website/assets/promo-small-tile.png`)**:
  - Redesigned the Chrome Web Store small promo tile (440×280) to eliminate industrial dividers and checklist bullet points.
  - Features clean, bold typography (`Noodle`, `Free Modern Moodle Client.`) on the left and the full, smiling mascot noodle bowl with a warm ambient aura and soft drop-shadow on the right over a warm cream pastel canvas.
### Added
- **Subtle Metallic Horizontal Glow Wave for Nearest Task (`apps/extension/src/options/App.tsx`, `App.css`)**:
  - Added an elegant, non-intrusive metallic horizontal glow wave animation (`.closest-metallic-wave`) across the single nearest pending deadline in the Upcoming To-Do queue.
  - Implemented as a continuous, smooth 5-second linear loop that steadily traverses the card without cooldown pauses, using semi-transparent platinum/silver shimmer in Dark theme, warm bronze in Noodle theme, and champagne/crema in Coffee theme.
- **Theme-Adaptive Vector SVG Sidebar Navigation Icons (`apps/extension/src/options/App.tsx`, `App.css`)**:
  - Replaced hardcoded colored bitmap SVG assets (`dashboard.svg`, `settings.svg`, `about.svg`) and unicode emojis (🎓 for Grades, ▶ / ◀ for Collapse) with modern, scalable inline SVG vector components (`DashboardIcon`, `AssignmentsIcon`, `GradesIcon`, `SettingsIcon`, `AboutIcon`, `CollapseSidebarIcon`, `ExitIcon`).
  - Implemented dynamic `currentColor` inheritance that adapts seamlessly across all themes: default Dark mode (silver/indigo), Coffee mode (warm oat milk/crema), and Noodle Light mode (deep mocha/terracotta).
  - Added dedicated theme overrides for hover, active tabs, and focus borders across light, dark, and coffee themes.
- **Automated Shared Client Build on Install & Dev (`package.json`, `apps/extension/package.json`)**:
  - Added root `postinstall` script (`pnpm run build:moodle-client`) and prepended shared client compilation to extension `dev` and `dev:firefox` scripts so TypeScript declarations in `packages/moodle-client/dist` are always up to date after `git pull` or `pnpm install`.
- **Hidden Tasks Excluded from Gaps Count & Course Statistics (`apps/extension/src/options/App.tsx`, `apps/mobile/src/app/courses.tsx`, `e2e/dashboard.spec.ts`)**:
  - Filtered `courseAssigns` by `!isActivityHidden(a, settings?.hiddenAssignments)` when computing course breakdown stats, active task totals (`totalAssigns`), and gaps count (`gapAssigns`).
  - Guaranteed that hidden assignments (e.g. companion late boxes, optional exercises, or exercises for other groups) no longer artificially penalize the student with "gaps" / פערים or degrade the course completion progress bar.
  - Added automated test in Playwright (`TC-DASH-REHAUL-09`) in `e2e/dashboard.spec.ts` validating that hiding an unsubmitted task dynamically removes it from the course card gaps count.
- **Empty Sections Suppression by Default & Visibility Toggle (`apps/extension/src/options/App.tsx`, `i18n.ts`, `e2e/moodle-structures.spec.ts`)**:
  - Implemented automatic suppression of empty course sections by default on Course Detail pages across both "Navigate subjects" (top topic tabs & subtopics) and Course Section cards.
  - Defined strict section emptiness criteria: sections containing 0 files, 0 assignments/quizzes, 0 Panopto recordings, 0 folders, 0 external links, and no meaningful summary text are classified as empty. For hierarchical parent sections, content presence is recursively evaluated based on child sub-sections.
  - Added interactive visibility toggle controls (`.toggle-empty-sections-btn` in the Course Sections header and `.toggle-empty-sections-nav-btn` in the Navigate Subjects bar) with eye icon indicators and bilingual labels ("הצג נושאים ריקים" / "הסתר נושאים ריקים").
  - Persisted user toggle preference across sessions in `localStorage` under `noodle_show_empty_sections`.
  - Added empty section notice (`.empty-section-placeholder`) when expanding an empty section in revealed mode.
  - Added automated browser E2E test coverage in `e2e/moodle-structures.spec.ts` (`TC-EXT-018`) verifying default suppression and toggle behavior.
- **Hierarchical Manage Courses Configuration Tree (`apps/extension/src/options/App.tsx`, `App.css`)**:
  - Replaced the flat list in `CoursesConfigTable` with a structured hierarchical tree view displaying unified parent course portals with "פורטל ראשי" badges alongside independently selectable, indented child sub-courses (`↳`, `קבוצה 01`, `מעבדה`) and administrative umbrella safety tutorials.
- **Browser E2E Automated Verification Suite (`apps/extension/e2e/moodle-structures.spec.ts`)**:
  - Implemented end-to-end browser test in headless Chromium with real extension loading verifying 2-level topic navigation chips, subsection expansion, quizzes and בחנים badging, interactive manual completion, folder ZIP downloads, external links, course announcements, authoritative gradebook totals, and full visual screenshot capture (`TC-EXT-015`, `TC-EXT-016`).
- **Comprehensive Test Suite & Documentation Synchronization (`docs/TEST_CASES.md`, `API_DESCRIPTION.md`, `ARCHITECTURE.md`, `UI_SPECIFICATION.md`, `AI_KNOWLEDGE.md`)**:
  - Registered test cases `TC-API-009`, `TC-API-010`, `TC-API-011`, `TC-SYNC-008`, `TC-SYNC-009`, `TC-SYNC-010`, `TC-EXT-015`, and `TC-MOB-015`.
  - Documented Moodle REST and AJAX endpoints, multilang header injection, pure-TS PKZIP specification, and HTML scraping deprecation policy across all authoritative architecture and design docs.
  - Documented 2-level section navigation chip bar, quiz activity badges, two-way manual completion sync, and authoritative gradebook total displays.
- **Gradebook Fidelity, Late-Submission Box Auto-Suppression & Course Announcements (`packages/moodle-client`, `apps/extension`, `apps/mobile`)**:
  - Implemented late-submission box auto-suppression heuristic (`isLateSubmissionBox`): automatically hides duplicate late submission boxes when the regular assignment has already been submitted or completed.
  - Implemented bonus heuristic (`isBonus`): flags assignment and grade items with `grademax <= 5` or bonus keywords (`"בונוס"` / `"bonus"`).
  - Added full gradebook fidelity extraction in sync engine (`CourseGradeSummary`, `CourseGradeItem`): extracts authoritative course totals (`itemtype === 'course'`) from `gradereport_user_get_grade_items` and prioritizes them in Course Detail and Grades Tab.
  - Added feedback extraction (`feedback` on `Assignment` and `CourseGradeItem`) and rendered feedback chips across assignment cards and gradebook tables.
  - Added course announcements extraction (`mod_forum` matching course noticeboard keywords) into `CourseAnnouncement`, rendering noticeboard cards in Course Detail view.
  - Rendered section summary HTML banners (`summaryHtml`) at the top of expanded course sections.
  - Added mobile SQLite support for announcements (`course_announcements`) and assignment metadata (`feedback`, `is_bonus`, `is_late_submission_box`).
  - Added comprehensive test suite `packages/moodle-client/__tests__/gradebookAndHeuristics.test.ts`.
- **Academic Parent/Sub-Course Merging & Administrative Umbrella UX (`packages/moodle-client/src/courseGrouping.ts`, `courseParser.ts`)**:
  - Implemented Mode A academic course grouping merging common lecture portals (e.g. 8-digit `01022312` or `-99-`) and group recitations/labs (e.g. 10-digit `0102231201`) into unified course cards while aggregating all course modules, assignments, and files.
  - Implemented Mode B administrative umbrella grouping safety and compliance tutorials (`5900*`, `5800*`, and category `"בטיחות"` / `"Safety"`) into a dedicated `"הדרכות בטיחות והדרכות חובה"` container excluded from GPA calculation.
  - Added multi-format TAU course code parser supporting Summer semester (`-3`), standalone 8-digit and 10-digit codes, and reversed year-first syntax.
  - Added item aggregator and deduplicator (`aggregateUnifiedCourseItems`) across merged parent and sub-courses with `sourceCourseId` preservation.
  - Added unit test suite `packages/moodle-client/__tests__/courseGrouping.test.ts`.
- **Quizzes & בחנים (`mod_quiz`) End-to-End Tracking (`packages/moodle-client`, `apps/extension`, `apps/mobile`)**:
  - Integrated `mod_quiz` activities seamlessly alongside traditional assignments with unified types (`Assignment.activityType = 'quiz'`).
- **Localized Heuristic, Path Sanitization & Rendering Refinements (`CR-05`, `CR-06`, `CR-08`, `CR-09`, `CR-12`)**:
  - **Section Summary Plain-Text Rendering (`CR-05`)**: Replaced `dangerouslySetInnerHTML` with plain text `{content.summaryHtml}` and `whiteSpace: 'pre-line'` in `App.tsx`, preserving line breaks safely and eliminating raw HTML injection risk from decoded Moodle text.
  - **Late-Submission Box Substring & Word-Boundary Guards (`CR-06`)**: Added title length guards and alphanumeric/Hebrew word boundary regex matching in `syncEngine.ts`, ensuring generic `"תיבת הגשה באיחור"` boxes do not match arbitrary assignments and `"תרגיל 1"` does not match `"תרגיל 10"`.
  - **ZIP Path Traversal Sanitization & Mobile Native Byte Writing (`CR-08`)**: Stripped `..` sequences, guaranteed `/` path separator between relative path and file name, isolated directory prefixes during duplicate filename suffix insertion in `zipBuilder.ts`, and replaced `uint8ArrayToBase64` + `writeAsStringAsync` with direct `FileMode.WriteOnly` and `handle.writeBytes(zipBytes)` in mobile `fileDownloadService.ts`.
  - **Deduplication of Folder Files from Standalone Section Lists (`CR-09`)**: Filtered out files with `folderId` (`f.folderId` / `f.folder_id`) from standalone section file listings in both Extension `App.tsx` and Mobile `courses.tsx`, preventing duplication with the Folder ZIP card.
  - **Bonus Grade Keyword Refinement & GPA Protection (`CR-12`)**: Replaced the overly broad `grademax <= 5` bonus rule with explicit `/בונוס|bonus/i` keyword detection across `syncEngine.ts` and `GradeSummaries`, extracted feedback and bonus tags on `mod_quiz` activities, and excluded `isBonus` items from baseline `courseAverage` and unweighted `overallGpa` calculation in `GradesTab`.
- **Post-Review Multi-File Architectural & Sync Pipeline Fixes (`CR-01`, `CR-02`, `CR-03`, `CR-04`, `CR-07`, `CR-10`, `CR-11`)**:
  - **Deterministic Two-Stage Sync Pipeline (`CR-03`)**: Refactored `runSync` in `syncEngine.ts` so `core_course_get_contents` and `core_courseformat_get_state` complete before `processAssignment` and `processQuiz` execute. Fixed the `Promise.all` race condition where `moduleCompletionMap` was empty during quiz processing, processed fallback-discovered `mod_quiz` modules when `mod_quiz_get_quizzes_by_courses` returns empty, and attached `sectionId` (`cmidToSectionIdMap`) and Moodle 4.5+ `mod_subsection` parent linkage.
  - **Unified Academic Course Merging & Administrative Umbrella Integration (`CR-02`)**: Fixed `groupEnrolledCourses` to merge standalone 8/10-digit sub-courses (`semester: 'Other'`) with concrete-semester parent portals; added `expandTrackedCourseIds` to expand unified parent IDs and `-5900` administrative umbrella IDs; wired `groupEnrolledCourses` and `aggregateUnifiedCourseItems` (`sections`, `announcements`, `recordings`, `gradeSummary`) into `App.tsx`, and excluded safety/administrative courses (`5900*`, `5800*`) from GPA calculations.
  - **Composite `uid` Collision Prevention (`CR-04`)**: Keyed `rawOrderMap` and late-submission self-comparison by composite `uid` (`assign:X` vs `quiz:X`), updated `googleTasksSync.ts` orphan cleanup to compare composite `uid`s so same-ID assignments and quizzes do not delete each other's Google Tasks, and fixed redundant `PATCH` updates on active quizzes.
  - **Mobile SQLite Migration, Persistence & 2-Level Section UI (`CR-01`, `CR-07`)**: Fixed fresh-install `assignments_v2` SQLite migration failure, persisted all new assignment/file metadata columns (`feedback`, `is_bonus`, `is_late_submission_box`, `section_id`, `section_name`, `folder_id`, `folder_name`, `relative_path`), pruned stale rows per synced course, and wired the 2-level section and subsection pill bars in `apps/mobile/src/app/courses.tsx`.
  - **Section ID Keying & Multi-Instance Archive Routing (`CR-10`, `CR-11`)**: Keyed Course Detail section maps by `sectionId` (`sec_${id}`) so identically named sub-tabs across different parent tabs do not collide, expanded child subsections when clicking a Level-0 parent tab, filtered `visible === false` sections, fixed `willBeCompleted` state toggle in `App.tsx`, wired `updateActivityCompletionManually` in `Popup.tsx`, partitioned `getQuizzes`/`getQuizAttempts`/`updateActivityCompletionManually` across archive Moodle year instances in `RestMoodleStrategy`, and forwarded UI `lang` into `runSync`.
- **Course Detail Section Filter on Suppressed / Hidden Assignments (`apps/extension/src/options/App.tsx`)**:
  - Filtered out auto-suppressed late submission boxes and user-hidden assignments from active section item trees while preserving them in the sidebar overview.

### Changed
- **Equal-Width Hero Action Strip Layout (`apps/extension/src/options/App.css`)**:
  - Adjusted `.hero-action-strip.with-catchup` to `repeat(2, minmax(0, 1fr))` so the Upcoming Tasks Queue and Catch-Up Recordings Queue share balanced, equal 50/50 weights.
- **Course Cards Redesign & 3-Column Maximum Grid (`apps/extension/src/options/App.tsx`, `App.css`, `docs/UI_SPECIFICATION.md`, `docs/TEST_CASES.md`)**:
  - Capped maximum cards per row to 3 (`.courses-cards-grid`, `repeat(3, minmax(0, 1fr))`), responsively adjusting to 2 columns on tablets and 1 on mobile screens.
  - Redesigned card interiors into a clean, intuitive 3-row layout:
    - **1st Row**: Course display title + real title/code with color dot on the start side, and primary "Go to Course" button (`.course-card-goto-btn`) on the end side.
    - **2nd Row**: Next upcoming task preview with due badge (`.course-card-next-task`) and secondary "Assignments" button (`.course-card-assignments-btn`).
    - **3rd Row**: Gaps summary with "פערים:" label (`.course-gaps-label`), gap pills for assignments, lectures, and recitations (`.course-card-gaps`), and an integrated overall course progress bar with percentage (`.course-card-progress-box`).
- **Direct Navigation for Dashboard Tracked Course Cards (`apps/extension/src/options/App.tsx`, `docs/UI_SPECIFICATION.md`, `docs/TEST_CASES.md`)**:
  - Clicking anywhere on a course card or list item smoothly navigates directly to that course's comprehensive detail page (`CourseDetailView`).

### Removed
- **Auto-Expansion & Urgent Badge on Closest Task (`apps/extension/src/options/App.tsx`, `App.css`)**:
  - Removed auto-expanding drawer behavior on mount for the nearest assignment so the queue remains compact and non-intrusive.
  - Removed the urgent task badge tag (`⚡ דחוף · המטלה הקרובה` / `⚡ Urgent · Closest Task`) and rapid pulsing badge animation.
- **Redundant Hero Spotlight Card & Course Accordion Drawers (`apps/extension/src/options/App.tsx`, `App.css`)**:
  - Removed the standalone leftmost hero card (`.hero-spotlight-card`) from the hero action strip, simplifying the layout into a balanced single- or two-column queue grid (Upcoming To-Do + Catch-Up Recordings).
  - Removed the inline expandable drawers (`.course-expanded-panel`) and chevron dropdown toggles (`▼`) from tracked course cards and list items on the dashboard, eliminating redundant secondary UI and reducing the extension bundle size by ~19.6 kB.

### Fixed
- **Zoom Meeting Start Time Normalization & Premature Live Indicator Fix (`packages/moodle-client/src/zoomScraper.ts`, `apps/extension/src/options/App.tsx`, `apps/mobile/src/app/courses.tsx`, `apps/mobile/src/app/index.tsx`, #35)**:
  - Resolved GitHub Issue #35 ("Zoom times displayed incorrectly") where scheduled Zoom meetings were marked active 2 hours prematurely (e.g. at 10:00 AM instead of 12:00 PM).
  - Identified that Zoom's LTI Pro API (`applications.zoom.us/api/v1/lti/rich/meeting/upComing/...`) serializes `startTime` in UTC as a SQL datetime string (e.g. `"2026-11-17 10:00:00"` for a 12:00 PM Israel meeting) accompanied by host display metadata `"timezone": "Asia/Jerusalem"`.
  - Added `parseDateTimeInZone` in `packages/moodle-client/src/zoomScraper.ts` to append `'Z'` and ensure `startTime` is parsed purely as UTC without double-offset subtraction, allowing the browser's native `toLocaleString()` to accurately render the class time in the student's local timezone.
  - Completely removed redundant `/meeting/previous/COURSE/all` endpoint requests which are restricted to instructors in Zoom LTI Pro and caused 403 Forbidden errors and Cloudflare cookie warnings for student sessions.
  - Updated `getMeetingStatus` in both the extension and mobile app to introduce an `'upcoming'` status for scheduled future sessions (`now < startTime`), displaying `קרוב` / `Upcoming` instead of misleadingly labeling future meetings as `הסתיים / לא פעיל` (`Finished / Inactive`).
- **Firefox/Zen MV3 Host Permissions & CORS Rejection for Panopto (`apps/extension/src/options/App.tsx`, `background/serviceWorker.ts`, `shared/i18n.ts`)**:
  - Resolved CORS rejection (`Reason: CORS header 'Access-Control-Allow-Origin' does not match`) and 25-second hidden-tab timeout on release builds installed from AMO/Firefox. In Firefox Manifest V3, newly introduced host permissions (e.g. `*.panopto.eu`) are treated as user-controllable and left disabled by default on extension updates.
  - Added proactive runtime permission checks via `browser.permissions.contains` and prompt triggers via `browser.permissions.request` when enabling Panopto in Settings.
  - Added warning alert banners in the Dashboard, Settings, and Course Details Panopto section with a 1-click "Grant Permission" button whenever `panoptoEnabled` is active but browser host permissions have not yet been approved.
  - Enhanced error diagnostics in `ensurePanoptoAuthViaHiddenTab` and `executeStepInTab` to log permission failures explicitly instead of silently timing out.

### Changed
- **Documentation — Deprecated HTML Scraper as Feature Target (`docs/ARCHITECTURE.md`, `docs/AI_KNOWLEDGE.md`)**:
  - Documented architectural policy that `ScraperMoodleStrategy` (HTML DOM regex scraping) is unstable across TAU Moodle course formats and themes, and is no longer a target handler for new Moodle structures or features (which must rely exclusively on structured REST Web Services and JSON AJAX endpoints).

## [4.0.2] - 2026-10-29
### Added
- **Official Website Links & Minimalist About Page Overhaul (`apps/extension/src/options/App.tsx`, `App.css`, `manifest.json`, `shared/i18n.ts`)**:
  - Replaced cluttering emoji icons across the About tab and link cards with sleek, monochromatic inline SVG outline icons.
  - Added a featured card linking directly to the official landing site (`https://noodle.mantin.dev/`) in both the About tab and the collapsible sidebar footer.
  - Registered `"homepage_url": "https://noodle.mantin.dev/"` in `manifest.json`.
  - Cleaned up accordion list items with clean typography and bold headings instead of emoji bullets.
- **Panopto Tracking Beta Feature Designation (`apps/extension/src/options/App.tsx`, `App.css`, `shared/i18n.ts`, `shared/storage.ts`)**:
  - Marked Panopto integration prominently as a **Beta** feature across the extension:
    - Added dedicated `.badge-beta` pills (`בטא` / `BETA`) to the Panopto toggle in Settings, Course Details Panopto header card, and the Manage Courses configuration table.
    - Updated settings descriptions and i18n strings to clarify that Panopto tracking is an experimental beta feature.
    - Re-confirmed that Panopto tracking defaults strictly to **OFF** (`panoptoEnabled: false` in `DEFAULT_SETTINGS`).
- **Official Noodle Showcase & Companion Landing Website (`website/`)**:
  - Created a modern, student-centered landing page for Noodle built with the signature warm terracotta and coffee design language.
  - Features an interactive mockup switcher, 5-tab deep-dive feature explorer, real-time simulated deadline urgency countdown, side-by-side Before/After comparison with default TAU Moodle, zero-backend privacy architecture diagram, theme picker (Warm Light, Coffee Amber, Dark Espresso), student FAQ, and direct install links.
  - Upgraded all visual indicators, theme selectors, navigation tabs, architecture nodes, platform cards, and comparison items from emojis to sleek, minimalistic SVG icons.
- **Cloudflare Tunnel & Mantin Server Gateway Support for `noodle.mantin.dev` (`ServerPages/`)**:
  - Configured virtual host routing in `ServerPages/nginx.conf` to serve the Noodle website on `noodle.mantin.dev`.
  - Added bind mount `/home/mantin-server/Noodle/website:/usr/share/nginx/html/noodle:ro` to `ServerPages/docker-compose.yml` for real-time zero-copy site updates.
  - Created DNS CNAME record for `noodle.mantin.dev` routed via Cloudflare Tunnel gateway `ea794643-cdf3-4780-91be-a93ca5756d44.cfargotunnel.com`.
- **Configurable Automatic Sync Interval with Moodle Storage API Sync (`apps/extension/src/background/serviceWorker.ts`, `options/App.tsx`, `shared/storage.ts`, `i18n.ts`, `TC-SYNC-05`)**:
  - Added a configurable **Automatic Sync Interval** setting (`syncIntervalMinutes`, presets: 1m, 5m default, 10m, 15m, 30m, 60m, 120m) in Extension Settings.
  - Connected the sync interval with the Moodle Storage API (`NOODLE_SYNC_DATA` calendar event) via `SettingsSyncManager`, automatically round-tripping across devices.
  - Dynamically reschedules the background `periodicSync` alarm on change and updates the live countdown timer (`SyncCountdown`) in the dashboard header.
- **Hero Action Strip Balanced Proportions & Flex Centering Fix (`apps/extension/src/options/App.css`, `App.tsx`)**:
  - Rebalanced the 3-panel Hero Action Strip (`minmax(0, 1.05fr) minmax(0, 1.35fr) minmax(0, 0.72fr)`) so that the Upcoming Assignments Queue receives generous priority space (~43%) while the Catch-Up Recordings pane is kept lean and compact (~23%).
  - Added `min-width: 0`, truncation with ellipsis, and compact padding on `.catchup-item` so long titles or dates never blow up the column width.
  - Fixed flexbox centering on `.main-viewport` that previously clipped the left edge of the Hero Spotlight card into negative coordinates on narrow or default 1200px widths.
- **Interactive Drag-to-Resize Dashboard Width with Edge Dividers & Persistence (`apps/extension/src/options/App.tsx`, `App.css`, `i18n.ts`)**:
  - Restored the default dashboard maximum width to its original `1200px` for comfortable readability.
  - Added subtle, symmetrical vertical drag handles (`.content-resize-handle`) along the outer left and right edges of the centered container:
    - Faint / invisible during normal reading; smoothly reveals a highlighted accent divider line and a floating pill showing live width (`⋮ 1200px`) on hover or while dragging.
    - Symmetrical, direction-agnostic resizing based on viewport center distance (`distFromCenter * 2`), working seamlessly across both LTR and RTL layouts.
    - Double-clicking either handle resets the container width back to `1200px` instantly.
    - Automatically persists user-chosen width in `localStorage` (`noodle_dashboard_max_width`) across sessions.
  - Added a companion **Dashboard Width** slider and reset button in **Settings** (`SettingsTab`) under the Appearance section for direct numerical adjustments.
- **Tracked Courses Breakdown Stats, Gaps & Catch-Up Queue (#13, `apps/extension/src/options/App.tsx`, `App.css`, `i18n.ts`, `TC-PAN-05`)**:
  - Added breakdown completion and gap badges for tracked courses in both Cards and List view modes:
    - **Assignments**: `(done/total) [gap gaps]` with `.gap-pending` / `.gap-clear` badges.
    - **Lectures** (when Panopto is enabled): `(done/total) [gap gaps]`.
    - **Recitations** (when Panopto is enabled): `(done/total) [gap gaps]`.
    - **Overall Progress**: Combined progress bar tracking total semester tasks (`doneItems/totalItems (overallPercent%)`).
  - Added a **Lectures & Recitations to Catch Up** panel (`.catchup-queue-card`) inside `.hero-action-strip` (revealed when Panopto is enabled), presenting unwatched recordings for tracked courses ordered chronologically from oldest to newest (up to 5 items) with lecture/recitation badges, direct watch links (`Watch ↗` / `צפה בהקלטה ↗`), and 1-click mark-as-watched (`✓`).
  - Compacted the **Next Task** hero spotlight card padding and typography so that it balances cleanly alongside the Upcoming To-Do and Catch-Up queues.
  - Enabled full ultrawide screen responsiveness by removing the fixed `max-width: 1200px` limit on `.main-content`, allowing the container and courses grid to stretch naturally with comfortable side padding on wide and ultrawide displays.
- **Panopto Lecture & Recitation Tracking (#13, `packages/moodle-client/src/panoptoScraper.ts`, `syncEngine.ts`, `apps/extension`, `TC-PAN-01`–`TC-PAN-05`)**:
  - Added optional Panopto Lecture & Recitation Tracking feature toggle (`#panopto-enabled-toggle`, `panoptoEnabled`, default `false`) in Extension Settings.
  - Implemented 3-tier Panopto folder discovery in `@tautracker/moodle-client`:
    1. **Manual Override (`coursesPanoptoMap`)**: Per-course Panopto Folder URL or Folder UUID configuration field in the Manage Courses modal (`CoursesConfigTable` when Panopto is enabled) and inline in `CourseDetailView`.
    2. **Moodle Course, LTI, Course Blocks WS, AJAX & HTML Auto-Discovery**: Scans Moodle course modules, Panopto LTI launch tools (`mod_lti_get_tool_launch_data` via `resolvePanoptoViaLti`), Moodle course blocks (`core_block_get_course_blocks` via `discoverPanoptoFromMoodleBlocks`), `/blocks/panopto/ajax/load_panopto_block.php` (`discoverPanoptoFromMoodleAjaxBlock`), section summaries, and `/course/view.php?id={courseId}` for `Sessions/List.aspx#folderID=...` or `Viewer.aspx?id=...` links, automatically resolving delivery IDs to folder UUIDs via `DeliveryInfo.aspx` (`Delivery.SessionGroupPublicID` / `Delivery.FolderId`).
    3. **Panopto `Data.svc/GetSessions` Course Search (`discoverCourseFolderFromBrowse`)**: Queries `POST /Panopto/Services/Data.svc/GetSessions` (`getFolderData: true`) with normalized course code variants (`03212105`, `0321-2105`, etc.) after Panopto SSO authentication completes, without calling restricted `/Api/v1/` endpoints.
  - Added automated **Hidden-Tab Panopto SSO Login (`ensurePanoptoAuthViaHiddenTab`)** in `apps/extension/src/background/serviceWorker.ts`: verifies server-side session liveness upfront via `isPanoptoServerSessionAuthenticated()` (`Data.svc/GetSessions`) before parallel course processing starts, clears stale `.ASPXAUTH` cookies when expired, opens a hidden background tab (`active: false`), injects `injectedPanoptoLoginStep` via `scripting.executeScript` to click `#PageContentPlaceholder_loginControl_externalLoginButton` and submit TAU SSO credentials (`#Ecom_User_ID`, `#Ecom_User_Pid`, `#Ecom_Password`), waits until the new `.ASPXAUTH` session is verified on `Data.svc`, and closes the hidden tab.
  - Ported and enhanced garbage-title filtering (`len >= 5`, alphabetical/Hebrew character check, and `< 60s` accidental clip filtering), lecture/recitation/general classification (`classifyRecordingType`), and recitation series deduplication (`filterAndDeduplicateRecordings`, grouping multi-part recitations by stripping part suffixes like `חלק 1` / `part 2` / `a-c` and keeping all parts from the latest `publishedDate`).
  - Grouped course recordings in `CourseDetailView` under dedicated, localized **Lectures (`הרצאות`)** and **Recitations (`תרגולים`)** sections whose header links (`Panopto ↗` / `פנופטו ↗`) open the course's exact Panopto folder page (`folderUrl`) directly instead of Moodle.
  - Added an always-visible collapsible **Panopto Lectures & Recitations card (`.panopto-section-card`)** at the top of `CourseDetailView` when `panoptoEnabled` is true (with watched counter, inline Folder URL/UUID override + `"Save & Sync"`, direct `"Open Panopto ↗"` link to the course's Panopto folder, and diagnostic banners), with type badges (`הרצאה` / `תרגול`), date badges, 1-click **Watched / Unwatched** manual tracking toggle (`watchedRecordings`), and direct `צפה בהקלטה ↗` / `Watch ↗` launch links.
  - Added a **Lectures & Recitations (`הרצאות ותרגולים`)** section below **To-Do Assignments** in the Extension Toolbar Popup (`apps/extension/src/popup/Popup.tsx`) when `panoptoEnabled` is enabled, displaying unwatched recordings with course color tags, 1-click Panopto video launch, and 1-click mark-as-watched (`✓`) buttons.
  - Added `"https://*.panopto.eu/*"` and `"*://*.panopto.tau.ac.il/*"` to extension `host_permissions` and included `'panopto.eu'` in SSO logout cookie cleanup (`invalidateSsoSession`).
  - Added unit test suite (`packages/moodle-client/__tests__/panopto.test.ts`) covering `TC-PAN-01` through `TC-PAN-04`.
- **Cards View Mode Option for "My Tracked Courses" (`apps/extension/src/options/App.tsx`, `App.css`, `i18n.ts`)**:
  - Added a segmented view mode switcher ("רשימה" / "List" vs "כרטיסים" / "Cards") in the "My Tracked Courses" section header on the Dashboard.
  - Implemented a responsive card grid layout (`.courses-cards-grid`) where each course card is partitioned into two horizontal sections:
    - Left section: Course title and code, per-course assignments progress bar, and next upcoming assignment details.
    - Right section: Action buttons ("Assignments" / "Go to Course") and centered expansion chevron.
  - Retained full drawer expansion (`.course-expanded-panel`) in cards mode, smoothly revealing course Zoom sessions and up to 5 upcoming assignments.
- **Advanced Google OAuth Settings in Extension Options (`apps/extension/src/options/App.tsx`, `i18n.ts`)**:
  - Added a collapsible "⚙️ הגדרות מתקדמות ל-Google Tasks" / "⚙️ Advanced Google OAuth Settings" panel within the Google Tasks section.
  - Displays the active runtime authorized redirect URI with a 1-click "📋 העתק" / "Copy" button and troubleshooting instructions for Google Cloud Console.
  - Added support for configuring a custom Google OAuth 2.0 Client ID (`googleClientId`).
  - Added a manual access token input field with a 1-click "שמור וסנכרן" / "Save & Sync" button as an alternative direct fallback.
### Fixed
- **Landing Website Privacy Icon Sizing & CSS Cache Invalidation (`website/index.html`, `website/styles.css`, `ServerPages/nginx.conf`)**:
  - Added hardcoded inline dimensions (`width="24" height="24"`) to SVGs in the Privacy & Security section, strict dimensions on `.privacy-card-icon`, and a global `max-width: 100%` SVG reset.
  - Fixed an issue where edge caching by Cloudflare served stale CSS without `.privacy-card-icon` rules, causing SVGs to expand to full container width.
  - Added asset version query strings (`styles.css?v=4.0.2`, `app.js?v=4.0.2`) and configured `Cache-Control: no-cache, must-revalidate` in Nginx for real-time asset freshness.
- **Google Tasks Developer ID Preservation & OAuth Redirect Parity (`apps/extension/vite.config.ts`, `scripts/build-releases.py`, `scripts/test-build-parity.mjs`, `TC-EXT-BRW-01`, `TC-EXT-BRW-02`)**:
  - Retained `manifest.key` in `apps/extension/dist/manifest.json` for local unpacked development, guaranteeing the extension keeps the static developer extension ID (`gaiognmkgghdihdeokgmpcdndmencdbj`) and preventing `Error 400: redirect_uri_mismatch`.
  - Automated stripping of `key` specifically in `scripts/build-releases.py` when packaging `releases/noodle-chrome.zip` for Chrome Web Store uploads, where Google signs packages with the permanent production store ID (`nelflkccefbdpnaphjabcgkpakhdoope`).
- **Google Tasks Background Re-Authentication & Notification Flood Mitigation (`apps/extension/src/background/serviceWorker.ts`, `apps/extension/src/manifest.json`, `TC-GT-09`)**:
  - Added `"email"` OAuth scope in `manifest.json` and `serviceWorker.ts` so `tokeninfo` reliably extracts account email, enabling silent non-interactive token renewal (`login_hint` + `prompt=none`) across browser sessions without user popups.
  - Added a 24-hour notification rate-limiter for `google_tasks_auth_alert`, preventing background periodic sync from bombarding the user with repeated notifications every few minutes if an authentication issue occurs.
  - Improved 401 recovery in `triggerGoogleTasksSync`: background sync attempts silent token refresh before removing tokens from local storage, avoiding accidental auth state eviction.
- **Dashboard Width Slider Jumping on Drag (`apps/extension/src/options/App.tsx`)**:
  - Fixed an issue where dragging the range slider in Settings caused the centered container to resize continuously via `onChange`, shifting the container's center and sliding the input thumb away from the cursor mid-drag.
  - Decoupled slider interaction using local component state (`localWidth`), allowing smooth live preview of the target pixel value while committing the change to `dashboardMaxWidth` and storage only upon pointer release (`onPointerUp`, `onMouseUp`, `onTouchEnd`) or keyboard navigation (`onKeyUp`).
- **Hero Action Strip Next Task Panel Crushed / Clipped (`apps/extension/src/options/App.css`)**:
  - Fixed an inverted grid column proportion in `.hero-action-strip.with-catchup` where the Next Task hero spotlight card was constrained to `0.72fr` instead of the recordings queue.
  - Adjusted proportions to `minmax(320px, 1.15fr) minmax(0, 1.25fr) minmax(0, 0.8fr)`, ensuring the Next Task card has ample breathing room (~36%) while the Catch-Up Recordings queue is kept compact (~25%).
- **Dashboard stuck on "Syncing..." after opening (`apps/extension/src/background/serviceWorker.ts`, `options/App.tsx`, `TC-SYNC-04`)**:
  - The persisted `isSyncing` flag stayed `true` when the extension was reloaded or the worker was terminated mid-sync, leaving the header on "Syncing..." with a disabled Sync button.
  - The worker now resets `isSyncing: false` on load, exposes a `GET_SYNC_STATUS` message backed by the in-memory sync promise, and the dashboard uses it on mount and follows `isSyncing` storage changes.
- **Panopto tracking cross-device sync (`serviceWorker.ts`, `shared/storage.ts`, `popup/Popup.tsx`, `TC-PAN-06`)**:
  - `coursesPanoptoMap` now uses per-key last-write-wins like every other synced key (it previously merged local over remote, so edits/removals made on another device never applied). `watchedRecordings` and `panoptoEnabled` sync through the Moodle `NOODLE_SYNC_DATA` store.
  - Popup "mark watched" / "mark done" push settings to Moodle right away (`SYNC_SETTINGS`) instead of relying on a debounce that is lost when the popup closes.
  - `setSettings` tolerates `storage.sync` quota errors (growing `watchedRecordings`) by removing the stale sync copy so it cannot shadow the fresh local settings.
- **Firefox Google Tasks OAuth Error 400 `redirect_uri_mismatch` (`apps/extension/src/shared/storage.ts`, `apps/extension/src/background/serviceWorker.ts`, `TC-GT-01`)**:
  - Resolved `redirect_uri_mismatch` in Firefox caused by Google rejecting Mozilla's un-verifiable `*.extensions.allizom.org` domain.
  - Implemented RFC 8252 Section 7.3 loopback address resolution in `getGoogleOAuthRedirectUrl()`, converting Firefox extension redirect URLs to `http://127.0.0.1/mozoauth2/<subdomain>` natively intercepted by Firefox 86+.
  - Updated background service worker auth flow to dispatch the loopback redirect URI to Google OAuth endpoints.
### Changed
- **Landing Website De-AI Copy Polish & Firefox Distribution Links (`website/index.html`, `website/styles.css`)**:
  - Rewrote landing page headings, hero text, feature highlights, and comparisons to use authentic, straightforward student language with zero generative-AI buzzwords or corporate hyperbole.
  - Added primary download/install links for Mozilla Firefox (`https://github.com/duck-5/Noodle/releases`) alongside Google Chrome across the navbar, hero CTA group, download cards, and footer.
  - Replaced the network traffic flow diagram in the Privacy section with a clean 3-card security breakdown (Direct TAU SSO, Local Storage Only, 100% Open Source).
  - Adjusted `.install-grid` to a clean 2-column layout (Chrome and Firefox) with responsive mobile stacking.
- **Replaced Ghost Button with Rotating Chevron Span in Tracked Course Cards (`apps/extension/src/options/App.tsx`)**:
  - Replaced the `.btn-ghost` button at the end of each course item under "My Tracked Courses" with a sleek inline-block rotating chevron `<span>▼</span>` matching the styling and transition behavior of the Upcoming To-Do queue.
### Removed
- **Emoji Visual Noise Removal (`apps/extension/src/options/App.tsx`, `App.css`)**:
  - Removed `🏆` emoji from total course grade badges across all views.
  - Replaced watch/timer emoji (`⏱️`) on the live sync countdown with `<SyncClockIcon />` (SVG glyph with `.sync-icon-spin` animation).
- **Mobile App References on Landing Page (`website/index.html`)**:
  - Removed all references to a mobile app from the install section, navigation, FAQ, and footer, reflecting that Noodle is currently focused exclusively as a desktop browser extension for Chromium and Firefox.

## [4.0.0] - 2026-10-28
### Fixed
- **Chrome Web Store Production Manifest Key Stripping (`apps/extension/vite.config.ts`)**:
  - Automatically omitted the developer `key` property during production builds (`vite build`), preventing Chrome Web Store upload errors (*"key field value in the manifest doesn't match the current item"*) while retaining the locked extension ID in development mode (`pnpm dev`).
- **Warm Pastel Course Color Palette & Fallback (`apps/extension/src/options/App.tsx`, `Popup.tsx`, `e2e/sync-devtools.spec.ts`, `generate-promo-assets.mjs`)**:
  - Replaced harsh green (`#10b981`) and indigo purple (`#6366f1`) course color presets with attractive, happier pastels: warm coral/terracotta pastel orange (`#e07a5f`) for Course 9999 (CS101) and warm caramel/mocha pastel brown (`#a0613e`) for Course 9998 (DS201).
  - Updated the default course color fallback in `App.tsx` and `Popup.tsx` from `#6366f1` to `#e07a5f`.
  - Harmonized ambient background radial gradients in promotional slide graphics from indigo to soft pastel terracotta (`rgba(224, 122, 95, 0.12)`).
- **Expanded Realistic Mock Assignments for Demos & Screenshots (`apps/extension/e2e/sync-devtools.spec.ts`)**:
  - Expanded mock assignments data from 4 to 8 realistic, multi-state assignments across both courses with varied due dates (24h urgent spotlight, 3-day, 4-day, 6-day, 8-day, 12-day upcoming deadlines, and completed/graded items).
  - Linked corresponding modules and resources in `core_course_get_contents` for all new assignments, enriching the Upcoming Tasks Queue, dedicated Assignments Feed, Course Detail Views, and Toolbar Popup.
- **Refreshed 2× Retina Promotional Store Graphics (`apps/extension/promo/`, `scripts/generate-promo-assets.mjs`)**:
  - Re-rendered all 7 promotional assets at 2× Retina resolution reflecting recent UI updates, expandable hero card, inline file previews, "Open in Moodle" navigation button, warm pastel course tags, and rich upcoming tasks queue.
- **Direct "Open in Moodle ↗" Course Button in Course Detail View (`apps/extension/src/options/App.tsx`)**:
  - Added a direct `"פתח במודל ↗"` / `"Open in Moodle ↗"` button (`data-moodle-link="true"`) in the header of `CourseDetailView` to open the course's Moodle page directly from the course screen.
- **"Signing in to Moodle..." Status Indicator on Moodle Links (`apps/extension/src/options/App.tsx`, `Popup.tsx`, `i18n.ts`)**:
  - Added an immediate `"מתחבר למודל..."` / `"Signing in to Moodle..."` status toast/banner with a spinning indicator whenever any Moodle link is clicked, keeping the user informed while SSO session verification (`loginTauSsoOnBackground`) completes before opening the new tab.
- **Interactive Split-Pane Calendar View in Assignments Tab (`apps/extension/src/options/App.tsx`, `App.css`, `i18n.ts`, `TC-ASN-12`)**:
  - Added a "📅 תצוגת לוח שנה" / "📅 Calendar View" toggle button in the Assignments tab filter bar.
  - Opening the calendar shrinks the assignments feed column into a responsive split-pane workspace (`grid-template-columns: minmax(340px, 1.05fr) minmax(420px, 0.95fr)`) and displays a sticky monthly calendar grid alongside the assignments list.
  - Displays color-coded assignment pills on their due dates with month navigation (`◀`, `היום` / `Today`, `▶`) and completion status styling.
  - Clicking any assignment pill in the calendar automatically ensures its status filter (To Do / Past / Completed / Hidden) is enabled, expands the assignment card in the feed, and smoothly scrolls it into view.
- **Extension Toolbar Action Badge (`apps/extension/src/background/serviceWorker.ts`, `TC-BG-05`)**:
  - Implemented `updateActionBadge()` to display the live count of active, uncompleted, non-hidden assignments directly on the browser extension toolbar icon.
  - Dynamically colors the badge background based on the most urgent upcoming deadline: red (`#ef4444`) when $\le 24$ hours remain, amber (`#f59e0b`) when $\le 72$ hours remain, and indigo (`#6366f1`) otherwise.
  - Automatically updates on background sync, storage changes, startup, and clears upon logout.
- **Actionable Toolbar Popup with Live Zoom Banner & Quick Actions (`apps/extension/src/popup/Popup.tsx`, `Popup.css`, `TC-EXT-01`)**:
  - Added a pulsing "פעיל כעת" / "Live Now" Zoom banner at the top of the popup when a visible course Zoom session is currently active, with a 1-click "הצטרף" / "Join" button.
  - Added a 1-click Mark Done (`✓`) button on each assignment card in the popup, immediately updating local storage, refreshing the toolbar badge, and triggering a silent Google Tasks sync if enabled.
  - Made popup assignment cards clickable to open the assignment directly in Moodle.
- **Laboratory Course Bulk Assignment Hiding Suggestion (`apps/extension/src/options/App.tsx`, `apps/mobile/src/app/courses.tsx`)**:

  - Added automatic detection for courses containing the Hebrew keyword `"מעבדה"` (laboratory) when adding them to tracking (in both the onboarding course selection and the "Manage Courses" configuration modal).
  - Prompts the user with a confirmation dialog offering to automatically hide all assignments for the lab course, preventing dashboard clutter from extensive catalogs of optional/unassigned lab experiments while allowing manual unhiding when needed.
- **Google Tasks Sync for Assignments Without Deadline Option (`packages/moodle-client/src/googleTasksSync.ts`, `apps/extension`, `apps/mobile`)**:
  - Added `syncWithoutDeadline` configuration setting across the shared sync engine (`GoogleTasksSyncOptions`), extension settings (`DEFAULT_SETTINGS`, `ExtensionSettings`), and mobile settings (`performGoogleTasksSync`).
  - Default is **OFF** (`false`), preventing assignments lacking explicit due dates from cluttering Google Tasks.
  - When disabled, existing tasks in Google Tasks that lack deadlines are automatically cleaned up / deleted on synchronization.
  - Added setting switch and localized explanatory description ("סנכרון מטלות ללא תאריך יעד ל-Google Tasks") in Settings tab and mobile settings.
  - Added unit tests in `packages/moodle-client/__tests__/googleTasks.test.ts` covering both `syncWithoutDeadline: false` and `true`.
- **Elaborated About Tab & Account Section Credits (`apps/extension/src/options/App.tsx`, `apps/extension/src/options/App.css`, `apps/mobile/src/app/settings.tsx`, `i18n.ts`)**:
  - Added official GitHub repository (`https://github.com/duck-5/Noodle`) and GitHub Issues (`https://github.com/duck-5/Noodle/issues`) links in the Account card and About tab.
  - Added developer credits for **Yuval Mantin** and **Michael Kushnir**.
  - Added direct support and suggestions contact email: `noodle.d3v@gmail.com`.
  - Added Chrome Web Store review link (`https://chromewebstore.google.com/detail/noodle/nelflkccefbdpnaphjabcgkpakhdoope`).
  - Elaborated the About page with an interactive brand hero, quick action cards, and 3 collapsible accordion sections (`<details className="about-accordion">`) detailing Core Features, Pro Tips & Tricks, and Privacy & Security architecture.
- **Comprehensive 10-Step Interactive Landing & Onboarding Tour (v4 Redesign)**:
  - Completely redesigned and expanded the extension onboarding tour into an immersive, 10-step guided cockpit walkthrough:
    1. **Step 0 (Cockpit Overview)**: Centered glassmorphic welcome card detailing Noodle's local-first architecture and zero-backend privacy.
    2. **Step 1 (Real-Time Sync Button)**: Highlights `.header-sync-btn` in the header, demonstrating direct Moodle sync and automated Google Tasks updates.
    3. **Step 2 (Next Task Spotlight)**: Docks to bottom viewport; highlights `.hero-spotlight-card` with live countdown, 1-click submission, assignment attachments, and topic section files.
    4. **Step 3 (Task Controls: Done & Hidden)**: Highlights `.hero-actions-row` & `.queue-card`, demonstrating 1-click completion (`✓`) and task hiding (`👁`) with dynamic removal from the active To-Do queue.
    5. **Step 4 (Manage Courses Modal)**: Automatically opens the "Manage Courses" modal (`isManageModalOpen: true`), highlights `.modal-content` aligned to the top viewport, and guides the user through setting custom nicknames, assigning colors, tracking checkboxes, and semester grouping.
    6. **Step 5 (Live Zoom & Link Filtering)**: Automatically closes the modal and expands the first course row (`expandedCourseId`), highlighting `.course-row-card`. Guides the user on using the eye icon (`👁`) to filter out recitations they don't attend, joining live sessions via the "Active Now" banner, and accessing hidden sessions.
    7. **Step 6 (Assignments Hub & Feed)**: Automatically switches to the `assignments` tab, highlighting `.filter-bar`. Explains fast global search, 4 status filters (To Do, Past, Completed, Hidden), and expandable materials drawers.
    8. **Step 7 (Grades & GPA Tracker)**: Automatically switches to the `grades` tab, highlighting `.stat-card`. Explains cumulative GPA estimation, grade distributions per course, and auto-calculated averages.
    9. **Step 8 (Settings & Google Tasks Sync)**: Automatically switches to the `settings` tab, highlighting `.google-tasks-section`. Covers two-way sync with Google Tasks and Calendar, theme options, and custom urgency alerts.
    10. **Step 9 (Ready to Roll & About)**: Automatically switches to the `about` tab, highlighting `.tab-about`. Explains tour relaunching anytime, keyboard shortcuts (`[←] [→] [Esc]`), developer credits, and version details. Exiting cleanly returns user to the Dashboard (`setActiveTab('dashboard')`).
  - Added 10-segment segmented progress stepper with direct click-to-step navigation.
  - Added desktop keyboard navigation (`ArrowRight` / `ArrowLeft` adapted to RTL/LTR directionality, `Escape` to exit).
  - Added bottom viewport docking for interactive steps (`1–8`) so target UI elements remain visible with glowing outline pulses (`.tour-highlight`).
  - Added comprehensive multi-theme support across Slate Dark, Warm Noodle, and Dark Espresso Coffee themes.
  - Fully bilingual in Hebrew and English with dedicated translation keys in `i18n.ts`.
- **Direct Zoom LTI REST Discovery & Session Extraction (`packages/moodle-client/src/syncEngine.ts`, `zoomScraper.ts`)**:
  - Un-gated Zoom LTI session retrieval from the optional web scraping flag. Zoom sessions with direct join URLs, passcodes, and ISO timestamps are now retrieved directly via Moodle's REST endpoint `mod_lti_get_tool_launch_data` and Zoom LTI Pro JSON API without requiring HTML scraping or user credentials.
  - Made Zoom LTI configuration parsing (`parseAppConf`) resilient to strict JSON blocks and flexible key/value parameter orderings.
  - Automatically stripped forbidden browser headers (such as `User-Agent`) in `mfetch` during extension runtime to avoid browser console warnings.
- **Recurring Zoom Session Collapsing (`@tautracker/moodle-client`, `TC-ZM-06`)**:
  - Exported `collapseRecurringMeetings(meetings, referenceDate)` from `@tautracker/moodle-client`. Automatically condenses recurring weekly sessions of the same room/meetingNumber into a single entry representing the nearest upcoming meeting (or latest past meeting if all sessions concluded).
  - Added unit test suite `TC-ZM-06` covering recurring meeting collapsing, past-only session fallback, undated link preservation, and appConf parsing.
- **Uncluttered Zoom Panels, "Show Hidden" Toggle & Bulk Actions (`apps/extension/src/options/App.tsx`, `i18n.ts`)**:
  - Redesigned the Zoom links section in Dashboard course cards and `CourseDetailView` to render only user-selected (visible) meetings by default, eliminating visual clutter in courses with 10+ recitation/lecture groups.
  - Added a collapsible "הצג פגישות מוסתרות" / "Show hidden meetings" toggle button displaying hidden meetings in a distinct muted container with single-click unhide actions.
  - Added single-click "הצג הכל" (Show all) and "הסתר הכל" (Hide all) bulk action buttons per course, allowing students to configure 10+ group instances in two clicks.
  - Fixed a critical scoping bug in `handleToggleMeetingInterest` where toggling a meeting in one course wiped visibility across all other courses when `interestedMeetings` was uninitialized.
- **Comprehensive Multi-Modal Zoom Detection (`packages/moodle-client/src/syncEngine.ts`, `zoomScraper.ts`)**:
  - Added automatic Zoom meeting extraction for standard Moodle URL modules (`modname === 'url'`), direct Zoom plugins (`modname === 'zoom'`), Hebrew Zoom titles ("קישור לזום", "מפגש מקוון", "שיעור זום", "הרצאה מקוונת"), embedded HTML links in label modules (`modname === 'label'`), page modules, and section summaries.
  - Added automatic URL normalization to the TAU tenant (`https://tau-ac-il.zoom.us/j/...`) and automatic extraction of `meetingNumber` and passcode parameters (`pwd`).
  - Added automated unit and integration tests (`TC-ZM-05`) verifying extraction across all modalities and course-level deduplication.
- **Mock Course Sandbox Generator (`apps/extension/src/options/App.tsx`, `i18n.ts`)**:
  - Added "➕ הוסף קורס לדוגמה" (Add Mock Course) button under Settings to inject Course 9999 into local storage with active live Zoom, upcoming meetings, files, and multi-state assignments (with attachments, submissions, and no-deadline tasks) for instantaneous UI and feature testing.
- **Subject Files Integration in Assignments Drawer (`apps/extension/src/options/App.tsx`, `i18n.ts`)**:
  - Expanding an assignment card (in Assignments Feed, Course Detail View, or Course row) resolves and displays subject files (`קבצי הנושא`) matching the assignment's course ID and section topic alongside assignment attachments and submitted files.
- **Course-Level "Hide All" Assignments Toggle (`apps/extension/src/options/App.tsx`, `i18n.ts`)**:
  - Added a bulk "הסתר את כל המטלות" / "בטל הסתרת הכל" button in `CourseDetailView` allowing one-click hiding or unhiding of all assignments within a course.
- **Dual File Actions (Open & Download) (`apps/extension/src/options/App.tsx`, `App.css`)**:
  - Provided distinct actions for all course and assignment files: green "פתח ↗" link (`#10b981`) and a dedicated SVG "הורדה ↓" button with the HTML `download` attribute.
- **Noodle v4 Dashboard & UI Rehaul (Issues #14, #20)**:
  - Added dedicated full-page **Assignments Tab (`assignments`)** matching redesign specifications with search bar (`search_assignments_feed`), 4 filter checkboxes ("לביצוע", "עברו", "הושלמו", "מוסתרים"), course filter banner with clear button, compact/minimized default cards, smooth accordion drawer with attachment download/open buttons, submitted files, topic pill, and action buttons.
  - Streamlined sidebar navigation to 5 focused items: `dashboard`, `assignments`, `grades`, `settings`, and `about`, removing legacy separate `courses` and `files` tabs.
  - Cleaned up Dashboard home view by removing duplicate assignments calendar at the bottom, converting the Dashboard into a clean, focused cockpit (Hero Action Strip + Multi-active Zoom + Semester Progress + My Tracked Courses).
  - Wired Dashboard course row "מטלות" button to navigate directly to the Assignments tab pre-filtered to the selected course with a dismissible course filter banner.
  - Added Dark Noodle "Coffee" theme (`coffee`) featuring deep dark brown background (`#0f0a07`), rich card panels (`rgba(36, 22, 12, 0.92)`), terracotta and sage accents, and quick 3-way cycle button (`☕ / 🍜 / 🌙`) in header.
  - Added Hero Action Strip on Dashboard: tranquil "המטלה הקרובה" ("Next Task") spotlight card with attachment chips ("פתח ↗", SVG "הורדה ↓") and Upcoming To-Do Queue excluding completed and hidden tasks with smooth expandable drawers.
  - Added smooth accordion drawer for course rows in "My Tracked Courses", expanding to reveal active/visible Zoom meetings and next 5 course assignments without page transitions.
  - Added "Manage Courses" modal dialog on Dashboard with semester groupings (`groupAndSortCourses`), custom nicknames, color pickers, and tracking checkboxes.
  - Added pure SVG `DownloadIcon` replacing emoji icons on file action buttons throughout the extension.
  - Added E2E tests `TC-DASH-REHAUL-01` to `TC-DASH-REHAUL-04` and `TC-ASN-09` validating course row expansion, upcoming to-do queue exclusion logic, manage courses modal, Coffee theme styling, and course-specific assignment filtering.
- **Optional Web Scraping Toggle & Pure-API Default (`apps/extension/src/options/App.tsx`, `packages/moodle-client/src/moodleApi.ts`)**:
  - Made all HTML web scraping functionality optional and disabled by default (`scrapingEnabled: false`, `enableScraping: false`).
  - Added a dedicated bilingual switch (`#scraping-enabled-toggle`) in the Extension Settings page: "Moodle Web Scraping (Fallback)" / "סריקת אתר Moodle (Web Scraping)".
  - When disabled (default), the sync engine operates in high-speed pure API mode using official Moodle REST and AJAX endpoints with zero HTML scraping overhead.
  - Users can enable the toggle in Settings whenever they need fallback scraping for legacy archive modules, past unlisted deadlines, or Zoom LTI links.
- **Real-Time Streaming Sync Data (`packages/moodle-client/src/syncEngine.ts`, `apps/extension/src/background/serviceWorker.ts`, `App.tsx`)**:
  - Implemented `onPartialSync` streaming callback in `runSync`, emitting incremental `SYNC_PARTIAL` messages to the UI as assignments, files, and meetings are discovered.
  - The UI updates dynamically without having to wait for the entire multi-course synchronization process to terminate.
- **High-Resolution Promotional Assets Suite for v4 Redesign (`apps/extension/scripts/generate-promo-assets.mjs`)**:
  - Completely refreshed the store promotional graphics suite rendered at 2× Retina resolution (2560×1600 slides, 2800×1120 marquee, 880×560 small tile) tailored specifically to the v4 Cockpit UI redesign:
    - **Slide 1 (`promo-1-hero-overview.png`)**: Showcases the new Cockpit Dashboard featuring the Hero Action Strip ("המטלה הקרובה"), Upcoming To-Do queue ("תור משימות קרובות"), and active Live Zoom strip.
    - **Slide 2 (`promo-2-deadlines-grades.png`)**: Showcases the dedicated full-page Assignments Hub with instant search, 4 filter checkboxes ("לביצוע", "עברו", "הושלמו", "מוסתרים"), and expanded drawer featuring attached prompts and weekly topic files.
    - **Slide 3 (`promo-3-zoom-hub.png`)**: Showcases Course Materials & Lecture Hub with active Zoom detection, weekly topic pills, and direct file downloads with exact file size badges.
    - **Slide 4 (`promo-4-course-files.png`)**: Showcases the centered frosted-glass Course Management modal with custom course nicknames, semester tracking toggles, and custom color tags.
    - **Slide 5 (`promo-5-productivity-themes.png`)**: Showcases the new dark espresso Coffee Theme (`theme-coffee`) side-by-side with the high-DPI English Toolbar Popup.
    - **Marquee Banner (`promo-marquee-banner.png`)**: 3D tilted v4 Cockpit dashboard and mascot with student-friendly branding ("Smart Moodle Companion").
    - **Small Promo Tile (`promo-small-tile.png`)**: Centered circular avatar featuring the smiling mascot bowl, real-time deadlines, and 1-click zoom with zero university mentions.
- **High-Resolution Promotional Assets & Store Suite (`apps/extension/scripts/generate-promo-assets.mjs`)**:
  - Generated full Webstore graphic suite rendered at 2× Retina resolution (2560×1600 slides, 2800×1120 marquee, 880×560 tile) with font preloading and mockups for Hero Overview, Deadlines & Grades, Zoom Lecture Hub, Course Files Explorer, and Midnight Dark Theme + Toolbar Popup.
  - Enforced unofficial, student-friendly branding ("Smart Moodle Companion" / "Modern Moodle Client") without claiming official university affiliation.
- **Retina 2× DPI Automation Harness (`apps/extension/e2e/fixtures.ts`, `apps/extension/e2e/sync-devtools.spec.ts`)**:
  - Configured Playwright browser context with `deviceScaleFactor: 2` and 1440×900 viewport to capture crisp Retina extension screenshots (`main-dashboard.png`, `toolbar-popup.png`, `courses-tab-view.png`).
- **Live Extension E2E Test Suite with Real Credentials (`apps/extension/e2e/live-extension.spec.ts`, `TC-EXT-LIVE-01`)**:
  - Added an end-to-end Playwright test suite executing real SSO authentication and data synchronization against Tel Aviv University's live servers using `moodle_test_credentials.env`.
  - Verifies the scraping toggle defaults to OFF, tests pure API sync, toggles scraping ON, verifies storage persistence, executes scraping-enabled sync, resets to clean default, and captures visual screenshots.

### Changed
- **Expandable Hero Spotlight Card Hiding Files Until Expanded (`apps/extension/src/options/App.tsx`)**:
  - Updated the Dashboard Hero Spotlight ("Next Task" / `"המטלה הקרובה"`) card to collapse its assignment attachments, subject files (`קבצי הנושא`), and submitted files by default (`isHeroExpanded: false`), revealing them only when the user clicks to expand the card.
- **Subject, Assignment, and Submitted Files Ordered in a Vertical Column (`apps/extension/src/options/App.tsx`, `App.css`, `TC-DASH-REHAUL-07`)**:
  - Updated all file lists (assignment attachments, subject/topic files `קבצי הנושא`, and student submitted files) across the Dashboard Hero Spotlight, Upcoming To-Do Queue, Tracked Course Rows, Assignments Tab feed, and Course Detail View to render in a clean vertical column layout (`.files-column-group`, `.files-column-list`, `.file-column-item`) instead of wrapping horizontally.
- **Isolated Sync Countdown Timer & Memoized Assignment Derivation (`apps/extension/src/options/App.tsx`)**:
  - Extracted the 1-second sync countdown interval into a dedicated `<SyncCountdown />` leaf component and memoized `assignmentsList` with `useMemo`, preventing the entire 5,000+ line Options page from re-rendering every second.
- **Debounced Remote Settings Broadcast (`apps/extension/src/shared/storage.ts`)**:
  - Added a 600ms debounce (`scheduleSettingsSyncBroadcast`) to `SYNC_SETTINGS` background messages triggered by `setSettings` and `setTrackedCourseIds`, coalescing rapid UI edits (such as typing a course nickname or dragging a color picker) into a single Moodle Calendar API write.
- **Concurrent Google Tasks API Batching (`packages/moodle-client/src/googleTasksSync.ts`)**:
  - Upgraded Google Tasks synchronization and deletion loops from sequential `await fetch` calls to bounded concurrency (`CONCURRENCY_LIMIT = 5`), accelerating multi-task syncs by ~5×.
- **Minimal Extension Permissions (`apps/extension/src/manifest.json`)**:
  - Removed the unused `"webRequest"` permission from `manifest.json` to reduce extension privilege surface and speed up store review.
- **Coffee Theme Complete Redesign (`apps/extension/src/index.css`)**:
  - Completely rebuilt the coffee theme palette eliminating reddish, orange, and burgundy hues. Features pure dark espresso bean background (`#14100d`), rich roasted coffee cards (`rgba(29, 23, 19, 0.94)`), silky golden crema accents (`#c4996c`, `#d8b18a`), sage matcha highlights (`#8da882`), and warm froth typography (`#fbf6f0`).
- **Enlarged Brand Logo & Full-Bleed Extension Bar Icons (`apps/extension/public/icon-*.png`, `apps/extension/src/assets/logo.png`, `App.css`, `Popup.tsx`)**:
  - Tightly cropped the master noodle bowl artwork to eliminate excessive horizontal transparency padding (which previously caused the graphic to render at only ~40% coverage).
  - Regenerated all extension toolbar icons (`icon-16.png`, `icon-32.png`, `icon-48.png`, `icon-128.png`) with area-averaging anti-aliased resampling, boosting toolbar icon visual height coverage from 43% (6×7px) to 95–100% (12×16px / 22×30px) so the Noodle bowl is crisp, bold, and easily recognizable on the browser extension bar.
  - Sized the options sidebar logo to 108px (expanded) and 54px (collapsed), enlarged popup brand logo to 34px, unauthenticated popup logo to 84px, and optimized login onboarding logo dimensions.
- **Enhanced Next Task Spotlight Card (`apps/extension/src/options/App.tsx`, `App.css`)**:
  - Upgraded the Next Task hero panel with dynamic course-colored accent borders and surfaces (`rgba(courseColor, 0.08)`), section/topic academic metadata strip, course subject files (`קבצי הנושא`), submitted files preview, direct 1-click action buttons (Mark Done / Incomplete, Go to Course, Hide / Unhide), and squircle file chips.
- **Upcoming To-Do Queue Subject Files & Full Actions Suite (`apps/extension/src/options/App.tsx`, `App.css`)**:
  - Expanded upcoming queue items to resolve and display course subject files (`קבצי הנושא`) matching the task's course and topic section, submitted files, and the full action toolbar ("עבור לקורס", "סמן כבוצע / כלא הושלם", "הסתר / בטל הסתרה", and "הגש במודל ↗").
  - Increased `.queue-item-expanded.open` max-height to 800px to ensure multi-file task drawers never truncate content.
- **Squircle Buttons & Arrow-Only Download Action (`apps/extension/src/options/App.css`, `App.tsx`)**:
  - Replaced all file chips and action buttons with 8px squircle geometry. Simplified download action buttons across the entire app to strictly display the SVG arrow icon (`<DownloadIcon size={12} />`) with tooltip accessibility (`title` and `aria-label`).
- **Button Sizing & Hierarchy Polish (`apps/extension/src/options/App.css`, `App.tsx`)**:
  - Enforced `.btn-xs` sizing rules with specific selectors (`.secondary-btn.btn-xs`, `.primary-btn.btn-xs`) ensuring "Mark Done", "Unhide", and secondary actions remain compact and never overridden.
- **Assignment Action Button & Pill Hierarchy (`apps/extension/src/options/App.css`, `App.tsx`)**:
  - Converted the subject/topic pill (`.subject-pill`) into unframed metadata text to prevent button-like confusion.
  - Sized action buttons down to compact `.btn-xs` (`font-size: 0.75rem; padding: 0.25rem 0.55rem;`).
  - Styled "Open in Moodle" as a secondary subtle button while preserving "Go to Course" as the vibrant primary action.
- **Streamlined Dashboard Header & Sync Animation (`apps/extension/src/options/App.tsx`, `App.css`)**:
  - Removed the theme switcher from the dashboard header (retained in Settings) and added a minimal SVG sync icon with smooth spinning animation (`.spinning-sync-icon`) during sync.
- **Interactive Course Row Assignments (`apps/extension/src/options/App.tsx`)**:
  - Transformed the 5 next assignments inside expanded course rows into full interactive, expandable assignment cards.
- **Streamlined Dashboard Course Management & Unified Config Table (`apps/extension/src/options/App.tsx`)**:
  - Removed course manual reordering arrows (`▲/▼`) for a clean, deterministic list of tracked courses.
  - Enlarged Noodle bowl logo in sidebar to 48px for enhanced brand presence.
  - Refactored `CoursesConfigTable` into a unified shared component reused across both `CoursesTab` and Dashboard Manage Courses modal.
- **Accelerated Synchronization & Parallel Batching (`packages/moodle-client/src/syncEngine.ts`)**:
  - Parallelized grade items, submission statuses, and course contents fetching using concurrent batch processing (`batchPromises`), reducing sync times from minutes to ~15 seconds.
- **Archive Scanning Pruning (`packages/moodle-client/src/strategies/scraperStrategy.ts`, `restStrategy.ts`)**:
  - Pruned archive queries to 1 year back (`currentYear - 1`), stopping redundant scanning of 2-year-old subpaths.
  - Eliminated redundant multi-phase scraper fetching when courses are already discovered.

- **Google Tasks Hidden & Completed Tasks Deletion (`packages/moodle-client/src/googleTasksSync.ts`, `apps/extension/src/background/serviceWorker.ts`, `App.tsx`, `apps/mobile/src/services/googleTasks.ts`, `TC-GT-05`, `TC-GT-06`)**:
  - Ensured hidden tasks (`hiddenAssignments`, `isHidden: true`) are never synced to Google Tasks, and automatically issued `DELETE` requests for any matching tasks already existing in Google Tasks.
  - Implemented automatic Google Tasks deletion for any task marked as done (submitted in Moodle, manually completed in Noodle via `completedAssignments`, or completed inside Google Tasks with `status: 'completed'`), keeping the student's task list focused on actionable work.
  - Retained uncompleted override support (`uncompletedAssignments`) so tasks submitted in Moodle that the student marked as "To Do" remain active with `status: 'needsAction'`.
  - Added immediate silent background Google Tasks sync when toggling completed or hidden status in the Options page if Google Tasks integration is enabled.
  - Exported `GoogleTasksSyncOptions` from `@tautracker/moodle-client` accepting `hiddenAssignmentIds`, `completedAssignmentIds`, and `uncompletedAssignmentIds`.
- **Cross-Browser Build Directory Isolation (`apps/extension/vite.config.ts`, `apps/extension/package.json`, `scripts/test-build-parity.mjs`)**:
  - Separated build output directories: Chrome builds strictly into `apps/extension/dist/` with Manifest V3 `background.service_worker`, while Firefox builds compile to `apps/extension/dist-firefox/` with `background.scripts` and `browser_specific_settings.gecko`.
  - Prevented Firefox builds or automated parity test runs (`test:parity`) from overwriting Chrome's `dist/manifest.json` with unsupported Firefox syntax, permanently resolving Chrome's failure to register the service worker (`Could not establish connection. Receiving end does not exist`).
  - Updated extension package script `"build"` to explicitly include `--mode chrome`.
- **Service Worker Wake-up & "Receiving end does not exist" Connection Failures (`apps/extension/src/background/serviceWorker.ts`, `apps/extension/src/shared/messaging.ts`, `apps/extension/vite.config.ts`)**:
  - Registered `onMessage` event listener synchronously at the very top of `serviceWorker.ts` before alarms or any async initialization, ensuring Chrome's C++ Manifest V3 static analyzer detects the message receiver on cold-boot spin-up.
  - Implemented standard `sendResponse` callback support with synchronous `return true;` in `serviceWorker.ts` to keep the native message channel open until asynchronous promises resolve in Chromium.
  - Added native `chrome.runtime.sendMessage` direct execution path in `messaging.ts` with structured error returns (`{ success: false, error: ... }`) instead of `null` on retry exhaustion, allowing UI callers like `handleManualSync` to present actionable toast messages.
  - Protected `setupAlarm` with `try/catch` and removed unhandled top-level `setupAlarm()` invocation during service worker module evaluation, binding alarm initialization exclusively to `runtime.onInstalled` and `runtime.onStartup`.
  - Added `emptyOutDir: true` to Vite build configuration to purge stale files (`background.js`, obsolete assets) from `apps/extension/dist` on every compilation.
- **Zoom Meetings Failing to Appear on Courses (`packages/moodle-client/src/syncEngine.ts`, `apps/extension/src/options/App.tsx`)**:
  - Fixed Zoom meetings not being extracted from courses using standard Moodle URL activities (`modname === 'url'`), direct Zoom modules (`modname === 'zoom'`), or Hebrew activity names ("קישור לזום", "שיעור זום", "מפגש מקוון").
  - Fixed Zoom LTI modules disappearing when web scraping was disabled or failed by introducing an automatic fallback to the Moodle LTI activity launch URL (`/mod/lti/view.php?id={cmid}`).
  - Fixed `isMeetingVisible` and `isMarked` in `App.tsx` where an empty `interestedMeetings: []` default array was erroneously treated as filtering out all meetings, hiding active and visible Zoom meetings from the dashboard.
- **Course Detail View Grid & Overflow Containment (`apps/extension/src/options/App.css`)**:
  - Resolved an issue where assignments and sidebar cards slid horizontally out of frame on the course detail page. Added `minmax(0, 1.8fr) minmax(0, 1fr)` column bounds, `overflow-wrap: anywhere`, and responsive single-column collapse at 960px.
- **Tracked Courses Task Alignment & Hidden Task Leakage (`apps/extension/src/options/App.tsx`, `App.css`)**:
  - Corrected task alignment in "My Tracked Courses" from centered to start-aligned (`align-items: stretch; text-align: start;`). Excluded hidden assignments from the next 5 assignments list.
- **Hidden Zoom Link Filtering in "Active Now" Strip (`apps/extension/src/options/App.tsx`)**:
  - Filtered active meetings against user visibility preferences (`isMeetingVisible`) so hidden or uninterested Zoom meetings never appear in the top Active Now banner.
- **Deterministic Raw Sync Ordering & Stable Undated Assignments (`packages/moodle-client/src/syncEngine.ts`, `apps/extension/src/options/App.tsx`)**:
  - Preserved raw Moodle discovery sequence using `rawOrderMap` in `SyncEngine` across asynchronous batches, and added stable tie-breakers (`a.id - b.id`) across all UI sort functions so undated assignments do not shuffle positions upon sync.
- **Redundant Course Navigation CTA Removal (`apps/extension/src/options/App.tsx`)**:
  - Removed redundant "Go to Course" primary button from expanded task items inside My Tracked Courses, and updated the Assignments tab "Go to Course" button to a compact secondary button.
- **Upcoming To-Do Queue & Hero Spotlight for Undated Tasks (`apps/extension/src/options/App.tsx`)**:
  - Resolved an issue where assignments without explicit deadlines were excluded from the upcoming to-do queue and hero task computation, falsely displaying "All completed! 🎉". Tasks are now partitioned (future -> undated -> overdue) to ensure all pending tasks remain visible.
- **Hero Card In-Place Expansion (`apps/extension/src/options/App.tsx`)**:
  - Prevented automatic navigation to the assignments tab when clicking the Hero spotlight card, maintaining the user's dashboard context and expanding/collapsing details inline.
- **Zoom Meeting Unhiding in Course Rows (`apps/extension/src/options/App.tsx`)**:
  - Rendered all Zoom meetings in course row accordions with eye toggle icons (`EyeIcon` / `EyeOffIcon`), allowing users to easily unhide previously hidden meetings.
  - Added "הצג את כל המפגשים" toggle button in `CourseDetailView` to review and unhide hidden meetings.
- **Accurate Manual Completion Status Tag (`apps/extension/src/options/App.tsx`, `i18n.ts`)**:
  - Replaced misleading "הוגש" (submitted) badge on manually marked-done assignments with "סומן כהושלם" (`marked_as_done`).
- **Course Detail View Localization & UI Polish (`apps/extension/src/options/App.tsx`)**:
  - Fixed Hebrew/English localization mixups in `CourseDetailView` by translating raw Moodle status strings into Hebrew (`הוגש`, `טרם הוגש`, `הוקצה`).
  - Removed unstyled, non-functional placeholder button in `CourseDetailView` Zoom empty state.
- **White Assignment Title in Next Assignment Banner (`apps/extension/src/options/App.css`, `apps/extension/src/index.css`)**:
  - Overrode hardcoded `color: white;` in `.next-assign-title` with `var(--text-primary)` (`#1e293b`), ensuring high-contrast dark text on the warm cream noodle theme.
- **Ambiguous Hebrew Singular Day Badge Format (`apps/extension/src/shared/dateUtils.ts`)**:
  - Corrected `diffDays === 1` formatting from bare `'יום'` or awkward `'1 ימים'` to clear and grammatically natural `'יום 1'`.
- **Suppressed Notifications for Assignments with No Deadline (`apps/extension/src/background/serviceWorker.ts`, `TC-BG-02`)**:
  - Filtered assignments in `checkAndNotify` so that only assignments with an active, non-null deadline and unsubmitted status produce notifications. Assignments with no deadline or already submitted no longer trigger new assignment discovery notifications.
- **Moodle Mobile Service Token Disambiguation (`packages/moodle-client/src/strategies/scraperStrategy.ts`, `apps/extension/src/background/serviceWorker.ts`, `apps/mobile/src/services/auth.ts`)**:
  - Fixed token scraping from `/user/managetoken.php` inadvertently selecting `Moodle Mobile additional features service` instead of the primary `Moodle mobile web service`. The additional features token lacked permissions for `core_calendar_*` and `core_webservice_get_site_info`, triggering `accessexception` errors. Regex matching now strictly prioritizes `Moodle mobile web service` / `moodle_mobile_app`.
- **Calendar Settings Sync Resiliency (`packages/moodle-client/src/strategies/restStrategy.ts`)**:
  - Added HTML entity decoding (`&quot;`, `&amp;`, `&#39;`, `&lt;`, `&gt;`) and safe JSON parsing in `loadNoodleSettings()` to protect against Moodle formatting and filter wrappers in calendar event descriptions.
- **Silent Sync Failure & SW Wakeup Port Closure (`apps/extension/src/shared/messaging.ts`, `apps/extension/vite.config.ts`)**:
  - Upgraded `sendMessageToBackground` from a fragile single 500ms delay to progressive backoff across 4 retry stages (`[200, 500, 1000, 1500]ms`, totaling ~3.2s) to prevent `Could not establish connection. Receiving end does not exist` when Chrome wakes dormant MV3 service workers on cold starts.
  - Added explicit handling and warnings for `Extension context invalidated` to clarify when the extension was reloaded in `chrome://extensions` while an options/popup tab remained open.
  - Cleaned up `browser_specific_settings` in Vite config for Chrome builds, and unified SSO login in `App.tsx` through `loginTauSsoOnBackground`.
- **Automatic Re-Login Fails When Moodle Session Cookies Are Still Valid (`apps/extension/src/background/serviceWorker.ts`)**:
  - Fixed background re-login passing `skipInvalidate: true`, which left stale Moodle session cookies in place. Those cookies made `/login/index.php` redirect to the dashboard instead of the SSO login page, causing `Did not redirect to TAU SSO` errors.
  - Added a dashboard fallback path in `loginTauSso`: when the browser is already authenticated with Moodle (valid cookies), the function now extracts the sesskey and resets the wstoken directly from the dashboard instead of throwing.
- **REST Strategy 1-Hour Cooldown Blocks All Operations When Scraping Is Disabled (`packages/moodle-client/src/strategies/restStrategy.ts`)**:
  - The REST strategy entered a 1-hour cooldown when it received a `servicenotavailable` or `accessexception` error, designed to fall back to the scraper. When scraping was disabled, REST was the only strategy, so the cooldown blocked everything with no fallback. Now the cooldown only activates when `enableScraping` is true.
- **Strict Web Scraper Disablement when Scraping Toggle is OFF (packages/moodle-client/src/moodleApi.ts, settingsSync.ts, pps/extension/src/background/serviceWorker.ts, App.tsx)**:
  - Resolved an issue where ScraperMoodleStrategy was inadvertently initialized and executed (fetching /grade/report/overview/index.php, archive years, and student profiles) even when the scraping setting was disabled.
  - Updated MoodleClient constructor to strictly respect options.enableScraping, omitting ScraperMoodleStrategy from the fallback strategy chain by default and whenever enableScraping: false.
  - Updated alidateToken, etchEnrolledCourses, and 
estoreMoodleSettingsForOnboarding across the extension background service worker and options UI to explicitly pass enableScraping: settings.scrapingEnabled ?? false.
  - Wrapped calendar saveNoodleSettings calls in SettingsSyncManager in resilient error handling so calendar-based settings synchronization fails gracefully without throwing unhandled errors when scraping is off.
  - Verified via unit test TC-FALLBACK-18 and live Playwright test TC-EXT-LIVE-01 that zero scraper network requests or log entries occur while the scraping toggle is off.
- **Corrupted Hebrew Regex in Scraper Assignment Timestamps (`packages/moodle-client/src/strategies/scraperStrategy.ts`)**:
  - Fixed UTF-8 encoding corruption in Hebrew month and deadline regex patterns (`הוגש ב`, `מועד הגשה:`, `פתוח מ:`) that caused dates to parse as `null`.
- **Direct Assignment Attachment Download Links (`packages/moodle-client/src/syncEngine.ts`, `scraperStrategy.ts`)**:
  - Fixed assignment file links pointing to the intermediate Moodle webpage instead of direct download URLs (`pluginfile.php`) by extracting attachments from `intro` and `attachments` HTML blocks and populating `introattachments`.
- **Mobile Web Service Token Extraction on SSO Login (`apps/extension/src/background/serviceWorker.ts`)**:
  - Fixed token reset in `loginTauSso` by sending a GET request with query parameters to `/user/managetoken.php` and parsing the newly generated 32-character hexadecimal wstoken, resolving `invalidtoken` fallback loops.
- **Onboarding Step State Degradation (`apps/extension/src/options/App.tsx`)**:
  - Fixed a race condition where `App.tsx` downgraded `onboardingStep` from 3 back to 2 when `cachedSyncResult` was null prior to initial sync completion.
- **Background Sync Lock & Deduplication (`apps/extension/src/background/serviceWorker.ts`)**:
  - Added `activeBackgroundSyncPromise` lock to prevent multiple concurrent sync operations from executing simultaneously.
- **High-Impact Promotional Assets Suite (`apps/extension/scripts/generate-promo-assets.mjs`, `apps/extension/promo/`)**: Created an automated Playwright-based generator for Chrome Web Store and project showcase promotional graphics. Generates 5 high-resolution (1280×800, 2× Retina) carousel slides highlighting core capabilities:
  1. *Hero Overview*: "Meet Noodle: Study Smarter at TAU" with client-only privacy and instant sync callouts.
  2. *Deadlines & Grades*: "Never Miss a Deadline Again" with color-coded urgent countdowns, 100/100 grade badges, and progress tracking.
  3. *Zoom Lecture Hub*: "Join Live Lectures in One Click" with live class banners (`● פעיל כעת`) and unified schedules.
  4. *Course Files*: "All Course Files, Cleanly Organized" with weekly topic pills, PDF slides, and code skeletons with exact MB sizes.
  5. *Themes & Productivity*: "Tailored to Your Workflow" featuring Midnight Dark Mode, high-DPI toolbar popup, and bilingual support.
  Also generates a 1400×560 Marquee Banner (`promo-marquee-banner.png`) and a 440×280 Small Promo Tile (`promo-small-tile.png`) featuring the smiling ramen bowl mascot.
- **Bilingual High-DPI Toolbar Popup Captures (`apps/extension/screenshots/toolbar-popup.png`, `toolbar-popup-he.png`)**: Enhanced e2e test suite to capture container-focused, high-resolution popup screenshots with zero empty whitespace in both English and Hebrew modes.
- **Automated Chrome DevTools Inspection & E2E Feedback Loop (`pnpm test:devtools` / `apps/extension/e2e/sync-devtools.spec.ts`)**: Built an automated browser testing feedback loop for agents and developers using Playwright with real unpacked Chrome extension loading (`TC-EXT-DEVTOOLS-01`, `TC-EXT-DEVTOOLS-02`). Hooks into Chrome DevTools console and network streams across both the Options Page UI and the Background Service Worker. Allows agents to trigger synchronization, inspect diagnostic logs, test failure recovery (unauthenticated/expired tokens), verify successful synchronization, assert UI DOM updates, and confirm local storage persistence without manual human intervention.

### Fixed
- **Persistent Google Tasks Authentication & Loopback Token Refresh (`apps/extension/src/background/serviceWorker.ts`, `TC-GT-03`)**:
  - Fixed Google Tasks repeatedly requiring re-authentication by preventing Moodle SSO teardowns (`clearUserSession`) from wiping `googleAccessToken` and `googleTokenExpiry`.
  - Added background silent OAuth token refresh with cached `googleUserEmail` via `login_hint` and non-interactive `launchWebAuthFlow({ prompt: 'none' })`, preserving authentication across browser restarts and Moodle sessions without repeated popups.
  - Fixed Google Tasks failing silently when unauthenticated: records `googleTasksAuthError` in `browser.storage.local` and dispatches browser notifications during background sync failures.
  - Added visual connection status badges (`● Connected to Google Tasks` / `⚠️ Not connected — Authentication required`) and prominent warning alerts with a 1-click "Connect Now ↗" button across both Dashboard and Settings tab.
- **Inline New-Tab Opening for Submitted & Course Files (`apps/extension/src/options/App.tsx`)**:
  - Fixed pressing `"פתח ↗"` ("Open") on submitted files (`assignsubmission_file` / `submission_files`) downloading the file instead of opening it in a new tab due to Moodle's `Content-Disposition: attachment` response header.
  - Added `handleOpenFileInNewTab` and `buildFileOpenUrl` (stripping `forcedownload=1`) to fetch inline-viewable files (PDFs, images, source code, and text files) with session credentials, wrap them in an inline-typed `Blob` (`application/pdf`, `image/*`, `text/plain;charset=utf-8`), and open the `Blob` URL in a new browser tab.
- **React Hook Order Violation in Options Page (`apps/extension/src/options/App.tsx`, Minified React error #310)**:
  - Fixed an unhandled conditional hook violation where `assignmentsList`'s `useMemo` was defined inside the step-3 dashboard block, below early return statements for loading and onboarding steps 1 and 2.
  - Moved the `useMemo` computation to the top-level hook declaration block alongside other state and effects, and directly referenced `syncResult?.assignments`, `settings?.completedAssignments`, and `settings?.uncompletedAssignments` in its dependency array.
  - Eliminates the runtime crash `Minified React error #310` ("Rendered more hooks than during the previous render") when transitioning from onboarding course selection to the main dashboard.
- **Zoom Link Date & Time Extraction for "No Fixed Time" and Active Recurring Meetings (`packages/moodle-client/src/zoomScraper.ts`, `TC-ZM-06`)**:
  - Fixed Zoom LTI Pro recurring meetings with "No Fixed Time" (`type === 3`), instant meetings (`type === 1`), and PMI rooms (`type === 4`) displaying arbitrary creation timestamps (e.g., `14:23:47` from months ago) by introducing `normalizeZoomStartTime()` which strips non-scheduled creation timestamps and past timestamps not aligned to 5-minute `:00` boundaries.
  - Deduplicated `previous` LTI meetings against `upComing` rooms in `scrapeZoomMeetingsWithToken`.
  - Fixed `collapseRecurringMeetings()` treating currently live sessions (`startTime < now <= startTime + 2h`) as past meetings and replacing them with next week's occurrence; active sessions within the 2-hour window are now retained as the active representative.
- **Toolbar Popup Assignment Filtering & Chronological Sorting (`apps/extension/src/popup/Popup.tsx`, `TC-EXT-01`)**:
  - Fixed the extension popup displaying hidden assignments, ignoring manual completion overrides (`completedAssignments` / `uncompletedAssignments`), and showing unsorted tasks. Popup tasks now strictly match Dashboard filtering and sort by nearest upcoming deadline $\rightarrow$ undated $\rightarrow$ overdue.
- **Dashboard `pendingTasks` Sort Comparator Dead-Code Typo (`apps/extension/src/options/App.tsx`)**:
  - Fixed a duplicate `if (aHasNoDl && !bHasNoDl)` condition in `DashboardTab`'s `pendingTasks` comparator that prevented deterministic tie-breaking (`a.id - b.id`) when both tasks lacked deadlines.
- **Settings Desktop Notifications Toggle State Sync (`apps/extension/src/options/App.tsx`)**:
  - Wired `onToggleNotifications` in `SettingsTab` so toggling Desktop Notifications immediately updates React `settings` state instead of requiring a page reload.
- **`SYNC_PARTIAL` Progressive Rendering (`apps/extension/src/options/App.tsx`)**:
  - Updated the `SYNC_PARTIAL` message listener to merge `msg.partial` into `syncResult` state in real time during synchronization.
- **Deadline Notification Window & Hidden/Completed Filtering (`apps/extension/src/background/serviceWorker.ts`, `TC-BG-03`)**:
  - Fixed `checkAndNotify` sending notifications for hidden or manually completed assignments.
  - Widened the 24-hour deadline alert window from `(23, 24]` hours to `(1, 24]` hours so hourly background alarm drift or browser sleep cannot miss the 24-hour reminder, and batched notification flag reads/writes into a single `storage.local` call.
- **File Download URLs with `web_session_` Fallback Token (`apps/extension/src/options/App.tsx`)**:
  - Added `buildFileDownloadUrl(rawUrl, token)` to avoid appending `?token=web_session_...` to Moodle file URLs when operating in cookie-authenticated web session mode.
- **Dynamic Manifest Version in About Tab (`apps/extension/src/options/App.tsx`)**:
  - Replaced hardcoded `v4.1` badge in `AboutTab` with `v{browser.runtime.getManifest().version}`.
- **Suppressed Notifications for Assignments with No Deadline (`apps/extension/src/background/serviceWorker.ts`, `TC-BG-02`)**:
  - Filtered assignments in `checkAndNotify` so that only assignments with an active, non-null deadline and unsubmitted status produce notifications. Assignments with no deadline or already submitted no longer trigger new assignment discovery notifications.
- **Silent Sync Failure When Service Worker Is Asleep (`apps/extension/src/shared/messaging.ts`)**:
  - Fixed `sendMessageToBackground` silently returning `null` when the MV3 service worker was terminated. The first `sendMessage` call wakes the SW but loses the message; added a 500ms delay + single retry so the message is delivered once the SW is back up.
- **Automatic Re-Login Fails When Moodle Session Cookies Are Still Valid (`apps/extension/src/background/serviceWorker.ts`)**:
  - Fixed background re-login passing `skipInvalidate: true`, which left stale Moodle session cookies in place. Those cookies made `/login/index.php` redirect to the dashboard instead of the SSO login page, causing `Did not redirect to TAU SSO` errors.
  - Added a dashboard fallback path in `loginTauSso`: when the browser is already authenticated with Moodle (valid cookies), the function now extracts the sesskey and resets the wstoken directly from the dashboard instead of throwing.
- **REST Strategy 1-Hour Cooldown Blocks All Operations When Scraping Is Disabled (`packages/moodle-client/src/strategies/restStrategy.ts`)**:
  - The REST strategy entered a 1-hour cooldown when it received a `servicenotavailable` or `accessexception` error, designed to fall back to the scraper. When scraping was disabled, REST was the only strategy, so the cooldown blocked everything with no fallback. Now the cooldown only activates when `enableScraping` is true.
- **Toolbar Popup Badge Grammar & English Localization (`apps/extension/src/shared/dateUtils.ts`, `apps/extension/src/popup/Popup.tsx`, `Popup.css`)**: Fixed awkward `"1ימים"` badge text in English mode by generating proper English strings (`"1 day"` / `"${diffDays} days"`), ensuring bilingual parity with Hebrew (`"יום"` / `"${diffDays} ימים"`), localizing header labels ("UPCOMING ASSIGNMENTS" vs "מטלות קרובות"), and fixing assignment title truncation in mixed RTL/LTR layouts.
- **Enriched Mock Dataset & Multi-Course Visual Validation**: Expanded `apps/extension/e2e/sync-devtools.spec.ts` with comprehensive mock data covering two tracked courses (`0368-1001-01 מבוא למדעי המחשב` and `0368-2158-01 מבני נתונים`). Includes assignments with exact timestamps (allowsubmissionsfromdate, duedate, cutoffdate), urgency badges, submissions, grades (100/100, 96/100), structured topic sections with downloadable files (PDFs, Python, C++ code), and active/upcoming Zoom meetings (`● פעיל כעת` live banner, meeting lists, and direct launch links). Captures full-page screenshots of the Main Dashboard (`main-dashboard.png`), Courses Tab (`courses-tab-view.png`), and both individual Course Detail views (`course-9999-detail.png`, `course-9998-detail.png`).
- **Agent Browser Execution & Visual Inspection Guide ([`docs/AGENT_BROWSER_EXECUTION.md`](file:///d:/ProgramFiles/Projects/Noodle/docs/AGENT_BROWSER_EXECUTION.md))**: Added comprehensive documentation explaining how AI agents can autonomously launch the unpacked extension via Playwright in Chromium, stream console logs and network traffic from both page and worker contexts, take full-page and popup screenshots (`apps/extension/screenshots/`), and verify visual rendering without requiring user intervention.
- **Multi-Instance REST Orchestrator (`packages/moodle-client`)**: Upgraded `RestMoodleStrategy` to natively support cross-instance REST API fetching. Since TAU physically isolates databases for past academic years (e.g. `/2025/`), the root REST API cannot access historical courses. `RestMoodleStrategy` now uses the user's active SSO cookies to silently follow SAML postback challenges into archive login endpoints, extracts a dedicated REST token per academic year, and aggregates/deduplicates the courses and assignments directly using the mobile web service API without relying on HTML scraping.
- **Automatic Mobile Web Service Token Renewal on Expiry (`packages/moodle-client`)**: Added `getMobileToken()` to `ScraperMoodleStrategy` and `setToken()` across all strategies. When `RestMoodleStrategy` encounters `invalidtoken`, `fallbackRunner.ts` silently resets and acquires a fresh mobile web service token from `/user/managetoken.php` using active SSO session cookies, updates all strategies, resets circuit breaker cooldowns, and retries the REST request seamlessly without requiring the user to re-authenticate (Fixes #26, resolves D2).
- **Direct Course-Page Assignment Scraping (`packages/moodle-client`)**: Rewrote `ScraperMoodleStrategy.getAssignments()` to extract assignments directly from individual course pages (`/course/view.php?id=X`) across all discovered academic years. Decoupled assignment discovery from the Moodle Calendar (which filtered out past deadlines), guaranteeing all historical and current course assignments are captured (Fixes #26, resolves D4).

### Fixed
- **Duplicate Assignments and Meetings List State in Options Page (`apps/extension/src/options/App.tsx`)**:
  - Deduplicated `assignmentsList`, `filesList`, and `meetingsList` declarations in the Options page component resulting from a merge conflict resolution, ensuring all derived states are declared once at the top level of `App()` before conditional returns.
- **Shared Client Build Artifacts Out of Sync (`packages/moodle-client`)**:
  - Rebuilt `@tautracker/moodle-client` via `pnpm run build:moodle-client` to refresh type declarations (`dist/index.d.ts`), resolving missing exported members (`isValidIsraeliId`, `collapseRecurringMeetings`) and `MoodleClient` constructor parameter count warnings.
- **Suppressed Notifications for Assignments with No Deadline (`apps/extension/src/background/serviceWorker.ts`, `TC-BG-02`)**:
  - Filtered assignments in `checkAndNotify` so that only assignments with an active, non-null deadline and unsubmitted status produce notifications. Assignments with no deadline or already submitted no longer trigger new assignment discovery notifications.
- **Silent Sync Failure When Service Worker Is Asleep (`apps/extension/src/shared/messaging.ts`)**:
  - Fixed `sendMessageToBackground` silently returning `null` when the MV3 service worker was terminated. The first `sendMessage` call wakes the SW but loses the message; added a 500ms delay + single retry so the message is delivered once the SW is back up.
- **Automatic Re-Login Fails When Moodle Session Cookies Are Still Valid (`apps/extension/src/background/serviceWorker.ts`)**:
  - Fixed background re-login passing `skipInvalidate: true`, which left stale Moodle session cookies in place. Those cookies made `/login/index.php` redirect to the dashboard instead of the SSO login page, causing `Did not redirect to TAU SSO` errors.
  - Added a dashboard fallback path in `loginTauSso`: when the browser is already authenticated with Moodle (valid cookies), the function now extracts the sesskey and resets the wstoken directly from the dashboard instead of throwing.
- **REST Strategy 1-Hour Cooldown Blocks All Operations When Scraping Is Disabled (`packages/moodle-client/src/strategies/restStrategy.ts`)**:
  - The REST strategy entered a 1-hour cooldown when it received a `servicenotavailable` or `accessexception` error, designed to fall back to the scraper. When scraping was disabled, REST was the only strategy, so the cooldown blocked everything with no fallback. Now the cooldown only activates when `enableScraping` is true.
- **Settings Sync Null Pointer Exception (`apps/extension/src/background/serviceWorker.ts`)**: Fixed `TypeError: Cannot convert undefined or null to object` in `performSettingsSync()` when examining nullish setting entries with `typeof value === 'object'`.
- **Notification Icon URL Resolution in MV3 (`apps/extension/src/background/serviceWorker.ts`)**: Replaced relative `'icon-128.png'` strings in `browser.notifications.create` with canonical absolute URLs via `browser.runtime.getURL('icon-128.png')` to prevent background fetch failures.
- **AJAX Course Year Mapping Bug (`packages/moodle-client`)**: Fixed an issue in `extractCoursesViaAjax` where courses added from timeline AJAX responses bypassed `this.courseYearMap`, preventing them from being scraped for assignments.
- **Archive Assignment Syncing (Missing Assignments)**: Discovered that past assignments from archive courses (e.g. `2025/`) were missing because the scraper strategy solely relied on the Moodle Calendar "Upcoming Events" view, which explicitly filters out past deadlines. `syncEngine.ts` has been refactored to first process `CourseContents`, injecting any discovered `assign` modules into the sync pipeline before fetching `SubmissionStatus` and `GradeItems`. This guarantees all assignments visible in course modules are parsed and tracked, even if their deadlines are in the past.
- **Scraper Strategy SSO Race Condition**: Fixed a critical bug where fetching archive instances (e.g. `2025/my/`) in parallel would sometimes yield unauthenticated guest sessions, causing AJAX course discovery to return 0 courses. The background extension now sequentially primes the SSO session for all known archive domains before fetching course contents.
- **Moodle 4.x Scraper Regex**: Fixed the module parsing regular expression (`modRegex`) in `ScraperStrategy` to correctly use `id="module-\d+"` as the lookahead boundary. Moodle 4.x nested the `modtype_` class inside the `activitytitle` element, causing the old lookahead to prematurely truncate the HTML string. This truncation was responsible for syncing returning 0 files and 0 zoom meetings.

- Added --live and --live-only flags to pnpm test wrapper to conditionally execute the Moodle API sandbox script (scripts/test-moodle-live.mjs) alongside the standard automated tests. - 2026-09-07

### Changed
- **Test Runner Cleanliness (`packages/moodle-client/jest.config.js`)**:
  - Enabled `silent: true` in Jest configuration to suppress expected handled warning and fallback logs emitted during failure mode unit tests.
  - Suppressed `ts-jest` hybrid module kind diagnostic code `151002` to prevent repetitive compiler warnings on each test file.

### Added
- **API Sandbox Testing Tool (`sandbox/test_moodle.mjs`, `docs/developer-guide.md`)**:
  - Added a dedicated sandbox testing script in `sandbox/test_moodle.mjs` for manual low-level verification of Moodle Web Service API endpoints (Courses, Assignments, Zoom LTI, and Calendar-based Settings Sync) using actual credentials.
  - Added support for `--env-file` configuration via `moodle_test_credentials.env` and interactive prompt fallback.
  - Added API Sandbox Testing section to `docs/developer-guide.md`.

- **Multi-Year Academic Archive Course Discovery & Contextual Routing (`packages/moodle-client`, `apps/extension`)**:
  - Added multi-year archive scanning in `ScraperMoodleStrategy` and `AjaxMoodleStrategy`, querying both current root and candidate past academic year instances (e.g. `2025`, `2024`) via `Promise.allSettled` to resolve empty course selections during academic year transitions (such as between September and October before the upcoming 2026 academic year courses open).
  - Added dynamic archive year discovery (`discoverArchiveYears`) scanning page HTML and dropdown options for archive subpaths (`/(20\d{2})\b`).
  - Added `year` and `instanceUrl` metadata properties to `RawMoodleCourse` and internal routing maps (`courseYearMap`, `assignYearMap`) in `ScraperMoodleStrategy`.
  - Added year-aware deep link generation in `syncEngine.ts`, routing assignment links (`/mod/assign/view.php`) to the appropriate archive year instance (`https://moodle.tau.ac.il/${year}/...`).
  - Updated `groupAndSortCourses` in `apps/extension/src/options/App.tsx` to group past year courses by academic year when metadata parsing lacks semester details, and updated course links (`getCourseMoodleUrl`) to navigate directly to the correct academic year instance.
  - Relaxed `parseTauCourseMetadata` regex to accept optional hyphens in course codes (`^(\d{4}-?\d{4})-(\d{2})-(\d{4})-(\d)$`).
  - Added test cases `TC-FALLBACK-08` and `TC-FALLBACK-09` in `fallbackStrategies.test.ts` and `docs/TEST_CASES.md`.
- **Modular Multi-Tier Moodle Client Fallback Architecture (`packages/moodle-client`, `apps/extension`, `apps/mobile`)**:
  - Implemented a Strategy Pattern with Chain-of-Responsibility fallback runner (`executeWithFallback`) in `@tautracker/moodle-client`:
    - **Tier 1 (`RestMoodleStrategy`)**: Uses the official Moodle Mobile REST API (`/webservice/rest/server.php`) with `wstoken`. When the university re-enables the mobile app or plugin, requests resolve immediately with zero overhead.
    - **Tier 2 (`AjaxMoodleStrategy`)**: Uses Moodle's internal AJAX endpoint (`/lib/ajax/service.php`) with the web `sesskey` and browser session cookies for supported endpoints (e.g. timeline courses). Statically lists unsupported operations to bypass redundant network requests and console noise.
    - **Tier 3 (`ScraperMoodleStrategy`)**: Uses pure TypeScript DOM/Regex parsing to fetch and extract course listings, assignment submission tables, course sections, files, and grades directly from standard Moodle web pages (`/my/courses.php`, `/user/profile.php`, `/my/`, `/course/view.php`, etc.) using session cookies.
  - Added a **1-hour circuit breaker** on `RestMoodleStrategy`: when Moodle returns access control exceptions (`accessexception` / `servicenotavailable`), the REST strategy enters a 1-hour cooldown window to prevent repeated hammering of the disabled mobile endpoint.
  - Enhanced course discovery in `ScraperMoodleStrategy.getEnrolledCourses()` using `Promise.allSettled` to query `/my/courses.php`, `/user/profile.php`, and `/my/`, parsing course cards (`data-course-id`), links (`/course/view.php?id=`), and inline JSON state scripts, extracting TAU course codes (`0368111801`).
  - Added real-time observability in dev mode (`devMode: true`) logging strategy attempts, unsupported function skips, failure reasons, and fallback transitions.
  - Added test cases `TC-FALLBACK-01` through `TC-FALLBACK-07` in `fallbackStrategies.test.ts`.
  - Added `sesskey` extraction, storage, and teardown in extension `serviceWorker.ts`, `storage.ts`, and mobile `auth.ts`.
  - Updated `docs/ARCHITECTURE.md` and `docs/TEST_CASES.md`.

### Fixed
- **Suppressed Notifications for Assignments with No Deadline (`apps/extension/src/background/serviceWorker.ts`, `TC-BG-02`)**:
  - Filtered assignments in `checkAndNotify` so that only assignments with an active, non-null deadline and unsubmitted status produce notifications. Assignments with no deadline or already submitted no longer trigger new assignment discovery notifications.
- **Silent Sync Failure When Service Worker Is Asleep (`apps/extension/src/shared/messaging.ts`)**:
  - Fixed `sendMessageToBackground` silently returning `null` when the MV3 service worker was terminated. The first `sendMessage` call wakes the SW but loses the message; added a 500ms delay + single retry so the message is delivered once the SW is back up.
- **Automatic Re-Login Fails When Moodle Session Cookies Are Still Valid (`apps/extension/src/background/serviceWorker.ts`)**:
  - Fixed background re-login passing `skipInvalidate: true`, which left stale Moodle session cookies in place. Those cookies made `/login/index.php` redirect to the dashboard instead of the SSO login page, causing `Did not redirect to TAU SSO` errors.
  - Added a dashboard fallback path in `loginTauSso`: when the browser is already authenticated with Moodle (valid cookies), the function now extracts the sesskey and resets the wstoken directly from the dashboard instead of throwing.
- **REST Strategy 1-Hour Cooldown Blocks All Operations When Scraping Is Disabled (`packages/moodle-client/src/strategies/restStrategy.ts`)**:
  - The REST strategy entered a 1-hour cooldown when it received a `servicenotavailable` or `accessexception` error, designed to fall back to the scraper. When scraping was disabled, REST was the only strategy, so the cooldown blocked everything with no fallback. Now the cooldown only activates when `enableScraping` is true.
- **Fixed Onboarding Reversion & Session Termination During Archive Discovery**:
  - Prevented `AjaxMoodleStrategy` from attempting to query past year archive subpaths (`/2025/`, `/2024/`) with the root `sesskey`, which caused Moodle CSRF security errors that terminated active browser session cookies. Archive year course discovery is safely and cleanly delegated to `ScraperMoodleStrategy` via standard HTML GET requests.
  - Fixed a race condition in `apps/extension/src/options/App.tsx` where `browser.storage.onChanged` triggered duplicate concurrent onboarding setup routines that kicked users back to step 1 (login) on background error.
  - Added in-flight promise deduplication to `fetchEnrolledCourses` in `serviceWorker.ts` and step 2 retention guards in `App.tsx` so transient network hiccups never demote users from active course selection.
- Fixed `getEnrolledCourses` in `AjaxMoodleStrategy` passing invalid `limit: 0` (which requested 0 courses from Moodle) and unsupported classifications; updated to query valid Moodle 4.x classifications (`'all'`, `'inprogress'`, `'future'`, `'past'`, `'favourites'`) with `limit: 100`, `sort: 'fullname'`, course accumulation across classifications, and `core_course_get_recent_courses` fallback.
- Enhanced `ScraperMoodleStrategy` course scraping to query `/grade/report/overview/index.php`, reject unauthenticated guest sessions (`userid <= 1`) in `getSiteInfo`, extract opening `<a>` tags with flexible attribute positioning, and parse course `<option>` dropdowns.
- **Fixed Zero Courses Extracted in Scraper HTML Parsing (Moodle 4.x)**:
  - Fixed `parseCoursesFromHtml` failing to extract courses on Moodle 4.x dashboards by updating `data-course-id` regex to support nested child span elements (`<span class="coursename">`) and flexible `aria-label`/`title` attribute positioning.
  - Fixed scraper failing to extract links from grade overview pages by adding `/grade/report/overview/index.php` to the course link regex.
  - Fixed greedy regex capturing in course link extraction that incorrectly captured user IDs (`userid=...`) instead of course IDs; updated to use precise word boundaries (`\bid=`).
  - Added test cases `TC-FALLBACK-10` through `TC-FALLBACK-15` verifying resilient regex parsing on realistic HTML structures without `course/view.php` links.
- Fixed Moodle login breaking after the academic year changed by scraping `user/managetoken.php` to reset and acquire the Web Service token, restoring API access after the university disabled the `tool_mobile` plugin.

### Added
- **Continuous Integration (CI) Test Pipeline on Every Commit (`.github/workflows/build-extension.yml`)**:
  - Updated GitHub Actions workflow to trigger on every `push` (all branches) and `pull_request`.
  - Integrated the full test suite into the CI pipeline:
    - Shared core unit tests (`pnpm test:moodle-client` - 12 suites, 61 tests).
    - Cross-browser extension build parity verification (`pnpm test:parity` - Chrome MV3 vs Firefox MV3).
    - Playwright Chromium extension E2E tests (`xvfb-run --auto-servernum -- pnpm test:e2e`).
    - Failure artifact capture (`playwright-report` upload on test failure).
    - Build and release artifact upload for both Chrome and Firefox extensions.
- **Comprehensive Automated Testing & Playwright E2E Suite (`packages/moodle-client`, `apps/extension`, `scripts/`)**:
  - Implemented 12 Jest test suites in `packages/moodle-client` with 61 unit/integration tests verifying categories 1 through 15 from `docs/TEST_CASES.md` (Authentication, Courses, Assignments, Grades, Zoom, Files, Google Tasks, Calendar Sync, Backup/Restore, Background Notifications, Stress/Volume).
  - Added shared validation and formatting utilities (`isValidIsraeliId`, `formatFileSize`, `getFileExtension`) in `@tautracker/moodle-client`.
  - Added automated cross-browser build parity suite (`scripts/test-build-parity.mjs`) for `TC-EXT-BRW-01` and `TC-EXT-BRW-02`.
  - Configured **Playwright** (`@playwright/test`) in `apps/extension` for automated headless testing and interactive headed browser agent testing:
    - `auth.spec.ts`: Tests login form, Israeli ID mod-10 validation toast, and "Remember Me" toggle.
    - `dashboard.spec.ts`: Tests "Next Up" spotlight banner, real-time search filtering, status filter checkboxes, and accordion expansion.
    - `theming.spec.ts`: Tests Hebrew (RTL) vs English (LTR) language toggle, and Slate Dark vs Warm Cream Noodle theme.
    - `sidebar.spec.ts`: Tests sidebar collapse width toggle and session logout.
  - Added root test scripts `pnpm test`, `pnpm test:moodle-client`, `pnpm test:parity`, `pnpm test:e2e`, and `pnpm test:e2e:headed`.
- **Master System Test Cases Catalog & Cross-Browser Parity (`docs/TEST_CASES.md`, `.agents/`)**:
  - Created comprehensive test catalog in `docs/TEST_CASES.md` detailing 70+ test cases across 15 functional domains.
  - Divided test cases into **Automated Testing** (Jest, Vitest, Playwright) and **Gemini Browser Interaction Agent Testing** (options page, popup, mobile web).
  - Explicitly specified platform coverage: Mobile, Extension (Chromium), and Extension (Firefox), including dedicated cross-browser parity test cases (`TC-EXT-BRW-*`).
  - Updated agent instructions (`AGENTS.md` and `.agents/rules/`) to mandate cross-browser parity and test case traceability.
  - Archived legacy test infrastructure specification (`docs/TEST_INFRA.md`).
- **Submitted Files Display & Download (`@tautracker/moodle-client`, `apps/extension`, `apps/mobile`)**:
  - Parsed `lastattempt.submission.plugins` for `submission_files` in `syncEngine.ts`, exposing typed `submittedFiles?: Attachment[]` on `Assignment`.
  - Added SQLite migration (`ALTER TABLE assignments ADD COLUMN submitted_files TEXT`) and data mapper updates in `apps/mobile/src/services/database.ts`.
  - Rendered submitted files as green download links in the web extension options dashboard and course view (`App.tsx`), and mobile screens (`index.tsx`, `courses.tsx`).
- **Moodle SSO Background Auto-Login for Links (`apps/extension`)**:
  - Added capture-phase global click interceptor on `moodle.tau.ac.il` assignment and course links.
  - Checks existing `MoodleSession` cookies to allow instantaneous navigation if already authenticated.
  - Automatically performs an invisible background SAML/Shibboleth SSO authentication via the Extension Service Worker using saved credentials, seeding browser cookies before opening the tab to bypass login prompts and prevent enrolment rejection loops.
  - Added `skipInvalidate` support to avoid wiping active sessions and ensure fast (sub-second) tab launching.
  - Updated storage configuration to retain Moodle credentials securely when "Remember me" is checked.
- **Assignment Card & Calendar Redesign, Lifecycle & Status Tags (`apps/extension`, `apps/mobile`, `packages/moodle-client`)**:
  - **Dual-Dimension Status Tracking & Tags**:
    - Added light green **"הוגש" (`Submitted`)** tag when a Moodle-submitted assignment is kept in **To Do** (`לביצוע`).
    - Added light orange **"לא הוגש" (`Not submitted`)** tag when an unsubmitted assignment is marked done manually (replacing the old `❗`).
    - Added full reversibility between "To Do" (`לביצוע`) and "Completed" (`הושלמו`) with contextual action menu items ("סמן כבוצע" / "סמן לביצוע").
    - Added `uncompletedAssignments` synchronization support across Extension settings, Mobile preferences, and `@tautracker/moodle-client` SharedSettings.
  - **Contextual Action Menu (`⋯`)**:
    - Integrated expanded toolbar options dropdown across desktop calendar cards and mobile drawers, revealing: Mark Done/To Do, Go to Course, Open in Moodle, and Hide/Unhide.
  - **Submit Button Visibility Optimization**:
    - Restyled and made the `Submit ↗` (`הגש ↗`) button visible exclusively on unsubmitted, active tasks, omitting it on completed tasks for a cleaner appearance.
  - **Terminology Standardization**:
    - Renamed all UI references from "Pending" (`ממתינים` / `פתוח`) to "To Do" (`לביצוע`) across filters, stat cards, headings, and empty state messages.
  - **Desktop Assignment Card Layout Fix (`apps/extension/src/options/App.css`)**:
    - Fixed card squashing and cropping when expanding multiple assignments by applying `flex-shrink: 0; min-height: fit-content;` and expanding `.assignments-list` scroll viewport to `75vh`.

### Fixed
- **Suppressed Notifications for Assignments with No Deadline (`apps/extension/src/background/serviceWorker.ts`, `TC-BG-02`)**:
  - Filtered assignments in `checkAndNotify` so that only assignments with an active, non-null deadline and unsubmitted status produce notifications. Assignments with no deadline or already submitted no longer trigger new assignment discovery notifications.
- **Silent Sync Failure When Service Worker Is Asleep (`apps/extension/src/shared/messaging.ts`)**:
  - Fixed `sendMessageToBackground` silently returning `null` when the MV3 service worker was terminated. The first `sendMessage` call wakes the SW but loses the message; added a 500ms delay + single retry so the message is delivered once the SW is back up.
- **Automatic Re-Login Fails When Moodle Session Cookies Are Still Valid (`apps/extension/src/background/serviceWorker.ts`)**:
  - Fixed background re-login passing `skipInvalidate: true`, which left stale Moodle session cookies in place. Those cookies made `/login/index.php` redirect to the dashboard instead of the SSO login page, causing `Did not redirect to TAU SSO` errors.
  - Added a dashboard fallback path in `loginTauSso`: when the browser is already authenticated with Moodle (valid cookies), the function now extracts the sesskey and resets the wstoken directly from the dashboard instead of throwing.
- **REST Strategy 1-Hour Cooldown Blocks All Operations When Scraping Is Disabled (`packages/moodle-client/src/strategies/restStrategy.ts`)**:
  - The REST strategy entered a 1-hour cooldown when it received a `servicenotavailable` or `accessexception` error, designed to fall back to the scraper. When scraping was disabled, REST was the only strategy, so the cooldown blocked everything with no fallback. Now the cooldown only activates when `enableScraping` is true.
- **Mobile Attachments Display & Download (`apps/mobile/src/app/index.tsx`, `courses.tsx`)**:
  - Fixed issue where all attachments displayed the literal label "Attachment" / "קובץ מצורף" by resolving property keys across `name`, `fileName`, and `filename`.
  - Fixed attachment download button non-responsiveness by resolving `url`, `fileUrl`, and `fileurl`, and adding a fallback to `Linking.openURL`.
- **Mobile Task Progress & Stats (`apps/mobile/src/app/index.tsx`)**:
  - Corrected calculation of `pendingTasksCount` and progress bar percentage to properly filter hidden and completed tasks.

---

## [3.2.0] - 2026-09-01

### Added
- **Mobile Courses Redesign & Extension Parity (`apps/mobile/src/app/courses.tsx`, `dateUtils.ts`, `i18n.ts`)**:
  - Added dedicated **Course Edit Modal** to customize course nicknames, pick from 14 curated color swatches or custom Hex codes, and toggle tracking status with automatic cross-platform sync.
  - Added expandable **Tracked Courses Configuration Panel** with semester grouping (`groupAndSortCourses` via `parseTauCourseMetadata`) and inline controls.
  - Added horizontal scrolling **Subjects Navigation Pill Bar** ("הכל 🌐" and section pills with active color highlight) and global "צמצם הכל / הרחב הכל" toggle.
  - Added **Dual-View Segmented Switcher**:
    - **Course Content Tab**: Interactive Zoom section with live meeting detection (`● פעיל כעת`), dashboard eye interest toggle, and collapsible section accordions with downloadable files and urgency-badged assignments.
    - **Assignments & Grades Tab**: Summary cards (Course Average %, Submitted, Pending) and full chronological assignment cards with status indicators, grades (`ציון: X / Y`), due countdowns, attachments, and direct Moodle links.
  - Ported `dateUtils.ts` for consistent urgency badges (`badge-success`, `badge-warning`, `badge-danger`) and countdown text.
  - Added complete Hebrew and English localization for all new course features.
- **Cross-Platform Settings Synchronization via Moodle Calendar (`@tautracker/moodle-client`, Extension, Mobile)**:
  - Added zero-backend configuration sync engine using hidden Moodle Calendar user events (`NOODLE_SYNC_DATA`).
  - Automatically synchronizes tracked courses, course nicknames, course colors, UI themes, language preferences, and Google Tasks preferences across devices.
  - Implemented conflict-free Last-Write-Wins (LWW) resolution with per-key millisecond timestamps and device identifiers.
  - Added automatic configuration restore on login/startup for both web extensions and mobile app, bypassing manual onboarding when existing configurations exist.
  - Tied settings synchronization directly into foreground and background assignment sync loops.
- **Mobile Google Tasks One-Tap OAuth Flow (`apps/mobile/src/services/googleTasks.ts`, `settings.tsx`)**:
  - Implemented one-tap OAuth login via `WebBrowser.openAuthSessionAsync` with scope `https://www.googleapis.com/auth/tasks`, matching the seamless flow of the browser extension.
  - Set default Google Tasks list name to `"University"`.
  - Added collapsible "Advanced Settings" section for manual OAuth client ID/access token overrides.
- **Mobile Resilient File Download Service (`apps/mobile/src/services/fileDownloadService.ts`)**:
  - Implemented robust downloader with browser User-Agent headers, URL and filename sanitization, and dual-strategy fallback.
  - Added automatic TAU SSO token renewal via `loginTauSso` when encountering 401/403 or socket timeouts (`java.net.SocketTimeoutException`).
- **Mobile Reactive Preferences Provider (`apps/mobile/src/hooks/use-preferences.tsx`)**:
  - Added global reactive context provider for theme, mode, language, and RTL state, eliminating "Please restart the app" alert popups on setting changes.
  - Set default theme to `'noodle'` (warm cream & terracotta) and default language to Hebrew (`'he'`).
- **Mobile Files Tab Accordion Explorer (`apps/mobile/src/app/files.tsx`)**:
  - Collapsed courses by default to prevent long scrolling.
  - Added "Expand All" / "Collapse All" global toggle and collapsible section folders.
  - Redesigned file cards with extension-inspired file-type badges (PDF, Word, Excel, PowerPoint, ZIP, Media, Code), file size badges, and one-tap download/open buttons.

### Changed
- **Mobile Branding & Bundling Assets (`apps/mobile/assets/images/*`, `app.json`, `animated-icon.tsx`)**:
  - Generated high-resolution adaptive app icons, foregrounds, backgrounds, splash screens (`#FAF5EB`), and favicons directly from the official Noodle brand logo (`assets/logo.png`).
  - Added "Noodle" brand name typography below the header logo in the mobile sidebar.
  - Updated mobile sidebar navigation to use smooth bouncing vertical scrolling to prevent clipping on smaller screens.
- **Logo & Asset System Refactor**:
  - Standardized all navigation icon filenames uniformly across both web extension and mobile app (`dashboard.svg`, `courses.svg`, `files.svg`, `grades.svg`, `settings.svg`, `about.svg`).
  - Updated web extension `index.html` and `options.html` page favicons and headers to use the official Noodle brand icon instead of the default Vite template icon.
  - Whitelisted all legitimate app assets in `.gitignore` (`!apps/**/assets/**`, `!apps/extension/public/*.png`, `!logo.png`) while keeping temporary scratch images and build archives (`*.zip`) safely ignored.

### Removed
- **Unused & Duplicate Assets**:
  - Removed duplicate root `/logos/` directory and root `logo_large.png`.
  - Removed boilerplate Vite template files (`react.svg`, `vite.svg`, `public/icons.svg`, `public/logo.png`).
  - Removed unused mobile Expo scaffolding assets (`assets/expo.icon/`).
