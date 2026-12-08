# Noodle Product Roadmap & Launch Milestones

This roadmap organizes Noodle's upcoming work around **student adoption**: getting a Tel Aviv University student from clicking a WhatsApp link to experiencing an immediate *"this is way better than Moodle"* moment within 30–60 seconds, with zero upfront configuration friction.

**Scoring Scale (1–5):**
- **Value** *(for the WhatsApp-launch adoption milestone)*: `1` = low impact for first-time adoption · `3` = solid polish/retention · `5` = makes or breaks first-impression "wow"
- **Difficulty**: `1` = quick change (1–2 files) · `3` = moderate cross-file or native work · `5` = major architectural / infra effort

---

## Milestone 1: Extension Distributable v1 (`extension-launch`) — COMPLETED (`#44`–`#56`)
*Goal: Ship a browser extension & landing page that any TAU student can install from WhatsApp, connect safely, and immediately love on day one and week one.*

### Tier 1A — The First 60 Seconds (Install -> Wow)

| ID | Item | Details & Implementation Notes | Value | Difficulty |
| :--- | :--- | :--- | :---: | :---: |
| **A1** | **Link preview & landing page (`website/`)** | Add WhatsApp/Open Graph preview meta tags (`og:title`, `og:description`, `og:image`, `og:url`, `twitter:card`) with a real dashboard screenshot. Add a Hebrew/English toggle (`עברית / EN`), a concise 3-bullet Trust Bar right under the hero CTA, fix inaccurate privacy wording (credentials are stored locally in browser storage, never sent to a third-party server), fix raw backtick typos in HTML, and add a mobile-friendly *"Send link to my laptop"* CTA for phone visitors from WhatsApp. | 5 | 2 |
| **A2** | **Auto-open onboarding on install (`apps/extension`)** | Trigger `browser.runtime.openOptionsPage()` inside `browser.runtime.onInstalled` when `details.reason === 'install'` so students aren't lost hunting under Chrome's puzzle icon. Update the unauthenticated `Popup.tsx` tagline (currently mentions only Google Tasks) to reflect deadlines, recordings, files, and grades. | 5 | 1 |
| **A3** | **A login screen students trust** | Keep the credential login flow (needed for silent token renewal, background Panopto SSO, and Local FS re-auth), but replace the cold form with clear trust messaging: one concise line explaining why credentials are needed, explicit confirmation that they stay on-device and are sent only to TAU, a link to the open-source repository, and clear error messages. | 4 | 1 |
| **A4** | **Zero-decision course & recordings step** | Pre-select the current semester's courses grouped cleanly via `groupEnrolledCourses` (unifying Lecture + Recitation). Replace blocking per-lab modals (`"מעבדה"`) with a pre-checked inline pill. Silently default Panopto Recordings to the **last 14 days** with only a subtle *"Change"* link; show the full start-date picker + warning (*"All past recordings will show as unwatched"*) only when clicking *Change* or enabling Recordings for the first time later. | 5 | 2 |
| **A5** | **Honest, progressive first sync** | Replace false `"All caught up!"` and `"✓ All recordings watched"` empty states with pulsing loading skeletons while `isSyncing && !syncResult`. Render assignments as soon as Level 2 completes. Pass `prevResult.discoveredPanoptoFolders` back into `runSync()` as a fast-path cache. On Firefox/Zen, request Panopto host permission inline on the Step 2 submit gesture so the first sync doesn't stall 25s and fail. | 5 | 2 |
| **A6** | **Personalized interactive tour** | Start automatically once real synced data has loaded (never before). Spotlight one element at a time without blurring the entire dashboard. Keep to 6–7 crisp one-sentence steps grounded in the student's actual data (next deadline, recordings to catch up on, search, calendar, grades, toolbar popup, what's new). Remove the dead Zoom-only step, add progress dots + Skip, and keep relaunchable from the sidebar. | 5 | 3 |
| **A7** | **Eliminate Day-1 Panopto multi-lecturer flood** | When a tracked course has `> 1` distinct recording host and no `coursesPanoptoStaff` configured, surface a 1-click inline prompt inside the Catch-Up queue (*"Multiple lecturers in [Course] — pick yours"* `[Prof. A] [TA B]`) so students filter noise without hunting 3 levels deep. Merge `origin/panopto` (`ec9c6c9`) session-ID deduplication fix so recitations aren't dropped. | 5 | 2 |
| **A8** | **Compact dashboard layout (queues untouched)** | Keep both Upcoming Tasks & Catch-Up Recordings queues at full size, and reclaim ~150–230px above Courses by tightening `.content-header` dead space, collapsing stacked warning banners into one slim alert strip, and placing Semester Progress + active Zoom side-by-side (or a slim bar when no class is live) so Courses sit above the fold on `1366x768` laptops. | 4 | 2 |

### Tier 1B — The First Week (Retention & Daily Habit)

| ID | Item | Details & Implementation Notes | Value | Difficulty |
| :--- | :--- | :--- | :---: | :---: |
| **B1** | **Global search with full context (`Ctrl+K` + header bar)** | Add a visible search bar in the header dead space plus `Ctrl+K` / `Cmd+K` shortcut searching cached files, assignments, recordings, courses, and folders. Each result row displays type icon, title, colored course chip, section/week (`שבוע 4`), and due date or recording date/host. Include Hebrew-aware matching (ignore niqqud, normalize `״`/`"`, out-of-order word matching) and sensible ranking (current semester & upcoming deadlines first) + keyboard navigation. | 5 | 3 |
| **B2** | **What's New since your last visit** | Compare synced data against the **last time the user opened Noodle** (not the last background sync, which runs every few minutes). Show a dismissible 1-line strip summarizing new grades, newly uploaded files, new recordings, and changed deadlines. Skip on the very first sync. | 5 | 2 |
| **B3** | **Simpler Semester Progress + hover/tap scope note** | Simplify categories to **Assignments / Recordings / Total / All** (no separate Lectures vs. Recitations split). Show the scope clarification (*counts reflect currently published/tracked items so far*) only on hover (info icon tooltip) on extension and on tap on mobile. | 4 | 1 |
| **B4** | **100%-safe course name cleanup** | Display-only cleanup using strict pattern matching on known TAU course formats, sanity checks (non-empty, letters, verbatim substring), collision detection (if two tracked courses collapse to the same short name, keep both full names), user nickname precedence, and full title on hover. Ship only after validating against real multi-account course lists. | 4 | 2 |
| **B5** | **Easy student feedback button** | Add a `"Send feedback"` button in the sidebar opening a short form or WhatsApp/contact link (not GitHub Issues, which non-CS students won't use), with an optional `"Copy diagnostics"` helper. | 4 | 1 |

---

## Milestone 2: Mobile Distributable v1 (`mobile-launch`) — COMPLETED (`D1`–`D6`, `#57`–`#62`)
*Goal: Polish the Mobile Cockpit (`apps/mobile`) to match Extension quality and automate signed Android APK releases on GitHub.*

| ID | Item | Details & Implementation Notes | Value | Difficulty |
| :--- | :--- | :--- | :---: | :---: |
| **D1** *(Done, #57)* | **Cap Home queues to top X items + "View all (N)"** | Slice `pendingQueue` and `catchUpQueue` in `apps/mobile/src/app/(tabs)/index.tsx` to `HOME_QUEUE_LIMIT` (`5` items) while keeping full `.length` in header count pills and adding a `"View all (N)"` row navigating to Assignments / Recordings. | 5 | 1 |
| **D2** *(Done, #58)* | **Fix recording card width glitches** | Add `minWidth: 0` on `heroColumnHalf`, `queueRowLeft`, `queueTextCol`, and `flexShrink: 0` on `queueRowRight` (`index.tsx`); add `width: '100%'`, `overflow: 'hidden'`, `minWidth: 0, flexShrink: 1` on `card`/`courseChip`/`metaChip`, `flexShrink: 0` on `iconActionBtn`, and portrait tablet `maxWidth: 860` (`recordings.tsx`). | 4 | 1 |
| **D3** *(Done, #59)* | **Mobile first-run polish & silent 14-day recordings default** | Add client-only Trust Card on `onboarding.tsx` Step 1, show loading skeletons on Home during first sync, default `panoptoSyncFromDate` silently to 14 days for new users (instead of `null` full-semester flood), show the start-date picker + *"All past recordings will appear unwatched"* warning in Settings and when enabling Recordings for the first time, and remove leftover Beta wording in `settings.tsx` / `i18n.ts`. | 5 | 2 |
| **D4** *(Done, #60)* | **Buttery-smooth horizontal tab swiping** | Replace the competing `PanResponder` + `Tabs` wrapper in `(tabs)/_layout.tsx` (which slid the bottom bar off-screen) with a `withLayoutContext` + `TabRouter` UI-thread `Gesture.Pan()` + Reanimated 1:1 horizontal pager keeping the bottom tab bar anchored. | 4 | 4 |
| **D5** *(Done, #61)* | **Smoother flowing glow on closest task** | Rebuild `ClosestTaskGlowWrap` in `NoodleAnimations.tsx` using a UI-thread `react-native-reanimated` rotating gradient border mask (`1.5px` ring) matching the extension's `conic-gradient` beam. | 3 | 3 |
| **D6** *(Done, #62)* | **Signed Android APK on tag + in-app update check** | Tracked `NoodleNativeModule.kt` & `NoodleNativePackage.kt` under `apps/mobile/native/android/com/noodle/tau/` wired via Expo config plugin `apps/mobile/plugins/withNoodleNative.js`, configured v1/v2/v3 release keystore signing via GitHub Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`), derived monotonic `versionCode` (`major*10000 + minor*100 + patch`), trimmed release ABIs (`armeabi-v7a,arm64-v8a`), attached verified `noodle-v<version>-android.apk` + `SHA256SUMS.txt` to GitHub Releases on `v*` tag push (plus `workflow_dispatch`), and added an in-app GitHub Releases APK update check (`updateChecker.ts`). | 5 | 3 |

---

## Milestone 3: Next Great Version (`next-polish-and-automation`)
*Goal: Visual polish, smart partial sync, store release automation, and post-launch enhancements.*

### Extension Polish & Release Automation

| ID | Item | Details & Implementation Notes | Value | Difficulty |
| :--- | :--- | :--- | :---: | :---: |
| **C1** | **Scoped / partial sync (used automatically)** | Add `scope?: 'all' \| 'assignments' \| 'recordings'` to `runSync()` (`syncEngine.ts`) and merge partial results safely in `serviceWorker.ts`. Trigger automatically when toggling Recordings on for the first time or via small refresh icons inside the Recordings & Assignments tabs (no extra settings or split-button clutter). | 3 | 3 |
| **C2** | **More colorful Coffee theme** | Unify the 3 conflicting coffee accent hexes, fix broken white-on-tan contrast (`~2.2:1`) on active pills, remove indigo/purple-magenta leaks, and add stepped espresso elevation with caramel/terracotta/sage/sky semantic accents. | 3 | 2 |
| **C3** | **More colorful Settings page** | Break the flat monolith into grouped cards with tinted SVG icon badges, visual theme preview swatches (replacing `<select>`), segmented pills, live deadline badge previews, and fix the undefined `var(--border-color)` bug. | 3 | 2 |
| **C4** | **Auto-upload Chrome extension to Chrome Web Store on tag** | Add a CWS upload step (`chrome-webstore-upload-cli` / CWS API v2) to `.github/workflows/release-extension.yml` using GitHub Secrets (`CWS_EXTENSION_ID`, `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, `CWS_REFRESH_TOKEN`). | 3 | 2 |

### Post-Adoption Backlog

| ID | Item | Details | Value | Difficulty |
| :--- | :--- | :--- | :---: | :---: |
| **L1** | **Green & Purple themes** | Add Matcha/Sage and Lavender/Amethyst theme presets across Extension & Mobile. | 2 | 3 |
| **L2** | **Arabic language support (`ar`)** | Translate ~500+ UI strings leveraging existing RTL infrastructure across Extension & Mobile. | 2 | 3 |
| **L3** | **Per-course minimum assignment submission limit** | Let students configure required submission quotas per course and track quota status. | 1 | 3 |
