# Noodle — Master System Test Cases Catalog

This document is the authoritative test catalog for **Noodle**. It is designed specifically for **AI Coding Agents** and **QA Developers** to understand, implement, and verify tests across the entire monorepo:
* **Browser Extension** (`apps/extension`): Tested on both **Chromium** (Google Chrome, Brave, Edge) and **Firefox** (Gecko)
* **Mobile App** (`apps/mobile`): Tested on iOS, Android, and Expo Web
* **Shared Client Core** (`packages/moodle-client`): Pure TypeScript shared engine

---

## 1. Agent Testing Guide & Target Platforms

Every test case in this catalog defines its target platform and testing modality:

### A. Testing Modalities

#### 1. Automated Testing (`Automated`)
* **Definition**: Programmatic, headless tests executed via CLI or CI/CD pipelines.
* **Test Runners**:
  * **Unit & Parser Tests**: `jest` in `packages/moodle-client` (`pnpm --filter @tautracker/moodle-client test`).
  * **Extension Tests**: Vitest / Playwright headless with Chromium and Firefox contexts (`playwright.chromium` and `playwright.firefox`).
  * **Mobile Tests**: Jest / React Native Testing Library in `apps/mobile`.
* **Agent Role**: Write test files, mock network responses (`fetch`, `chrome.*`, `browser.*`, `expo-*`), execute test commands, and assert outputs.

#### 2. Gemini Browser Interaction Agent Testing (`Browser Agent`)
* **Definition**: Interactive, manual-style testing performed by an AI Agent equipped with browser interaction tools (Chrome DevTools Protocol, Playwright sessions, or Gemini `/browser` commands).
* **Target Contexts**:
  * **Chromium Extension Dev**: Launched via `pnpm --filter extension run dev` or unpacked from `apps/extension/dist`.
  * **Firefox Extension Dev**: Launched via `pnpm --filter extension run dev:firefox` or loaded as temporary add-on via `about:debugging` from `apps/extension/dist`.
  * **Mobile Web Client**: Launched via `pnpm --filter mobile run web` (available at `http://localhost:8081`).
* **Agent Role**: Launch browser session, interact with UI controls, verify layout responses in Hebrew (RTL) and English (LTR), validate modal dialogs, and inspect local storage/cookies.

---

### B. Platform & Browser Target Key

| Platform Identifier | Meaning & Scope |
| :--- | :--- |
| **`All (Mobile + Chrome + Firefox)`** | Must function identically across the Mobile App and both extension targets (Chromium & Firefox). |
| **`Extension (Chrome & Firefox)`** | Desktop browser extension feature; must pass on both Chromium (MV3 Service Worker) and Firefox (MV3 Scripts). |
| **`Extension (Chromium Specific)`** | Tests Chromium-exclusive behaviors (Chrome MV3 ephemeral service worker 30s idle lifecycle, `chromiumapp.org` OAuth). |
| **`Extension (Firefox Specific)`** | Tests Firefox/Gecko-exclusive behaviors (`background.scripts`, Gecko ID `noodle@tau`, Total Cookie Protection). |
| **`Mobile Only`** | Mobile app feature relying on native React Native / Expo hardware APIs (SQLite, SecureStore, Sharing, etc.). |

---

### C. Extension Architecture Differences: Chromium vs. Firefox

Agents implementing or testing extension features must account for the following engine variations:

```mermaid
graph LR
    subgraph Monorepo Source
        src[apps/extension/src]
        manifest[src/manifest.json]
        vite[vite.config.ts]
    end

    subgraph Build: Chromium
        distChrome[dist/]
        SW[background.service_worker]
        AuthC[https://...chromiumapp.org/]
    end

    subgraph Build: Firefox
        distFF[dist/]
        BGScripts[background.scripts]
        GeckoID[gecko.id: noodle@tau]
        AuthF[https://...extensions.allizom.org/]
    end

    vite -->|build:chrome| distChrome
    distChrome --> SW
    distChrome --> AuthC

    vite -->|build:firefox| distFF
    distFF --> BGScripts
    distFF --> GeckoID
    distFF --> AuthF
```

1. **Manifest Background Declaration**:
   * **Chromium**: Uses `"background": { "service_worker": "src/background/serviceWorker.ts", "type": "module" }`. Service worker is ephemeral and shuts down after 30 seconds of inactivity.
   * **Firefox**: In `vite.config.ts`, `manifest.background.service_worker` is converted to `manifest.background.scripts = [...]`. Runs as an event page script under Gecko.
2. **Browser Extension Polyfill**:
   * Code uses `import browser from 'webextension-polyfill'` to normalize `chrome.*` and `browser.*` APIs.
3. **Google OAuth Redirect URLs**:
   * **Chromium**: `https://<extension-id>.chromiumapp.org/`.
   * **Firefox**: `browser.identity.getRedirectURL()` resolves to `https://<extension-id>.extensions.allizom.org/`.
4. **Cookie APIs & Partitioning**:
   * Firefox uses **Total Cookie Protection (dFPI)**, which partitions cookies by top-level site. Clearing cookies on logout requires sweeping all partition stores.
5. **Commands for Extension Dev & Build**:
   * **Chromium Dev**: `pnpm --filter extension run dev`
   * **Firefox Dev**: `pnpm --filter extension run dev:firefox`
   * **Chromium Build**: `pnpm --filter extension run build:chrome`
   * **Firefox Build**: `pnpm --filter extension run build:firefox`

---

## 2. Quick Reference Matrix

| ID | Feature / Action | Platform Target | Modality | Category |
| :--- | :--- | :--- | :--- | :--- |
| **TC-AUTH-01** | TAU SSO Login Redirect Chain | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Auth & Session |
| **TC-AUTH-02** | Israeli ID Mod-10 Validation | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Auth & Session |
| **TC-AUTH-03** | Invalid Credentials Error Handling | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Auth & Session |
| **TC-AUTH-04** | "Remember Me" Credential Persistence | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Auth & Session |
| **TC-AUTH-05** | Silent Re-Authentication on Token Expiry | All (Mobile + Chrome + Firefox) | Automated | Auth & Session |
| **TC-AUTH-06** | Full User Session Teardown & Logout | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Auth & Session |
| **TC-AUTH-07** | Browser Cookie Cleansing on Logout | Extension (Chrome & Firefox) | Automated & Browser Agent | Auth & Session |
| **TC-AUTH-08** | WebRequest Token Interception | Extension (Chrome & Firefox) | Automated & Browser Agent | Auth & Session |
| **TC-CRS-01** | Fetch Enrolled Courses | All (Mobile + Chrome + Firefox) | Automated | Courses |
| **TC-CRS-02** | Semester Parsing & Academic Grouping | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Courses |
| **TC-CRS-03** | Course Tracking Toggle (`is_active`) | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Courses |
| **TC-CRS-04** | Custom Course Nickname Editing | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Courses |
| **TC-CRS-05** | Course Color Swatch & Hex Picker | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Courses |
| **TC-CRS-06** | Course Search & Real-Time Filtering | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Courses |
| **TC-CRS-07** | Direct Moodle Course Link Launch | All (Mobile + Chrome + Firefox) | Browser Agent | Courses |
| **TC-CRS-08** | Laboratory Course Assignment Hiding Prompt | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Courses |
| **TC-CRS-09** | Opt-In `syncArchive` Setting Default & Archive Suppression (Historical v4.0.3; removed in v4.1.0) | Extension (Chrome & Firefox) | Automated | Courses |
| **TC-CRS-10** | Past Academic Year Archive Discovery When `syncArchive` Enabled (Historical v4.0.3; removed in v4.1.0) | Extension (Chrome & Firefox) | Automated | Courses |
| **TC-ASN-01** | Aggregated Chronological Assignment Feed | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Dashboard |
| **TC-ASN-02** | Proximity Urgency Badges & Colors | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Dashboard |
| **TC-ASN-03** | Submission Status & Grade Pill | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Dashboard |
| **TC-ASN-04** | Manual Completion Toggle (Override) | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Dashboard |
| **TC-ASN-05** | Hide, Dismiss & Unhide Assignments Across All Views (Queue, Assignments Tab, Course Page & Locked Auto-Dismissal) | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Dashboard, Assignments & Course Detail |
| **TC-ASN-06** | Status Filter Tabs (Pending/Past/Done/Hidden) | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Assignments |
| **TC-ASN-07** | Global Assignment & Course Text Search | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Assignments |
| **TC-ASN-08** | In-Place Subject & Material Accordion | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Assignments |
| **TC-ASN-09** | Course-Specific Filter Banner & Deep Navigation | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Assignments |
| **TC-ASN-10** | "Next Up" Urgent Deadline Banner | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Dashboard |
| **TC-ASN-11** | Pull-to-Refresh Gesture | Mobile Only | Browser Agent | Dashboard |
| **TC-ASN-12** | Assignments Split-Pane Calendar View & Deep Item Selection | Extension (Chrome & Firefox) | Automated & Browser Agent | Assignments |
| **TC-ASN-13** | True Deadline & Late Submission Grace Period Clock Indicator | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Dashboard & Assignments |
| **TC-ASN-14** | Two-Way Mark Done & Mark as To Do State Synchronization | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Dashboard & Assignments |
| **TC-ASN-15** | Decoupled Local Completion from Moodle Submission Status | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Dashboard & Assignments |
| **TC-ACT-02** | Two-Way Mark Done and Mark as To Do Activity State Transitions (`activityState.ts`) | All (Mobile + Chrome + Firefox) | Automated | Core Client / State |
| **TC-DEADLINE-01** | True Deadline & Late Submission Cutoff / Grace Period Computation (`assignments.test.ts`) | All (Mobile + Chrome + Firefox) | Automated | Core Client / Deadlines |
| **TC-DASH-REHAUL-01** | Tracked Course Card Row Expansion (Zoom & 5 Assignments) | Extension (Chrome & Firefox) | Automated & Browser Agent | Dashboard |
| **TC-DASH-REHAUL-02** | Upcoming To-Do Queue Item Filtering & Drawer Expansion | Extension (Chrome & Firefox) | Automated & Browser Agent | Dashboard |
| **TC-DASH-REHAUL-03** | Manage Courses Modal Dialog & Semester Partitioning | Extension (Chrome & Firefox) | Automated & Browser Agent | Dashboard |
| **TC-DASH-REHAUL-04** | Dark Noodle "Coffee" Theme Visual Verification | Extension (Chrome & Firefox) | Automated & Browser Agent | Theming |
| **TC-DASH-REHAUL-05** | Settings Mock Course Sandbox Generation & Multi-State Data | Extension (Chrome & Firefox) | Automated & Browser Agent | Settings / Sandbox |
| **TC-DASH-REHAUL-06** | Zoom Meeting Unhide & Direct Action Controls | Extension (Chrome & Firefox) | Automated & Browser Agent | Dashboard |
| **TC-DASH-REHAUL-07** | Squircle File Buttons & Arrow-Only Download Action | Extension (Chrome & Firefox) | Automated & Browser Agent | UI Components |
| **TC-DASH-REHAUL-08** | Tracked Courses Cards Grid View & Deterministic Sync Order | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Dashboard & Sync Engine |
| **TC-DASH-REHAUL-09** | Hidden Tasks Excluded from Gaps Count & Course Page Grid Containment | Extension (Chrome & Firefox) | Automated & Browser Agent | Dashboard & Course Detail |
| **TC-DET-01** | Horizontal Topic / Section Pill Bar | All (Mobile + Chrome + Firefox) | Browser Agent | Course Detail |
| **TC-DET-02** | Expand / Collapse All Sections | All (Mobile + Chrome + Firefox) | Browser Agent | Course Detail |
| **TC-DET-03** | Course Statistics Summary Banner | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Course Detail |
| **TC-DET-04** | Section Materials & Attachments | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Course Detail |
| **TC-DET-05** | Course Detail "Hide All" Toggle & Dual File Actions | Extension (Chrome & Firefox) | Automated & Browser Agent | Course Detail |
| **TC-ZM-01** | Zoom Module & Schedule Scraping | All (Mobile + Chrome + Firefox) | Automated | Zoom Meetings |
| **TC-ZM-02** | Active Meeting Detection (`● פעיל כעת`) | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Zoom Meetings |
| **TC-ZM-03** | Zoom Meeting Interest / Favorite Toggle | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Zoom Meetings |
| **TC-ZM-04** | One-Tap Join Zoom Meeting | All (Mobile + Chrome + Firefox) | Browser Agent | Zoom Meetings |
| **TC-ZM-05** | Multi-Modal Zoom Link Extraction & Deduplication | All (Mobile + Chrome + Firefox) | Automated | Zoom Meetings |
| **TC-ZM-06** | Recurring Zoom Session Collapsing, Uncluttered Panel & Show-Hidden Toggle | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Zoom Meetings |
| **TC-ZM-07** | Moodle Native `mod_zoom` & LTI Pro Server-Rendered HTML Table Scraping | All (Mobile + Chrome + Firefox) | Automated | Zoom Meetings |
| **TC-ZM-08** | Default Visible Zoom Links, Denylist Persistence & Extension Popup Filter Synchronization | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Zoom Meetings |
| **TC-PAN-01** | Panopto URL, Folder UUID & Delivery ID Extraction | All (Mobile + Chrome + Firefox) | Automated | Panopto Recordings |
| **TC-PAN-02** | Course Page & Block HTML Panopto Discovery | All (Mobile + Chrome + Firefox) | Automated | Panopto Recordings |
| **TC-PAN-03** | Garbage Title Filtering & Session ID Deduplication | All (Mobile + Chrome + Firefox) | Automated | Panopto Recordings |
| **TC-PAN-04** | Recording-to-Course-Section Matching & Fallback Grouping | All (Mobile + Chrome + Firefox) | Automated | Panopto Recordings |
| **TC-PAN-05** | CourseDetailView Panopto Rendering, Watched Toggle & Manual Folder Override | Extension (Chrome & Firefox) | Automated & Browser Agent | Panopto Recordings |
| **TC-PAN-06** | Cross-Device Panopto Tracking Sync via Moodle Storage | Extension (Chrome & Firefox) | Browser Agent | Panopto Recordings |
| **TC-PAN-08** | Cross-Browser Panopto Authentication (Chrome, Firefox, Brave) & `panopto_content.php` Discovery | Extension (Chrome, Brave & Firefox) | Automated & Browser Agent | Panopto Recordings |
| **TC-PAN-09** | Host Extraction, Hebrew-English Staff Mapping, Moodle Staff Import & Instant Reclassification (#40) | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Panopto Recordings |
| **TC-FILE-01** | Aggregated Course Files Tree | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Files Explorer |
| **TC-FILE-02** | File Search by Keyword & Extension | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Files Explorer |
| **TC-FILE-03** | File-Type Badges & Size Formatting | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Files Explorer |
| **TC-FILE-04** | Authenticated Download with WAF Bypass | All (Mobile + Chrome + Firefox) | Automated | Files Explorer |
| **TC-FILE-05** | Native Document Sharing Sheet / File Explorer Fallback (iOS & Legacy) | Mobile Only | Automated & Browser Agent | Files Explorer |
| **TC-FILE-06** | Dual-Engine Buffer vs Legacy Download | Mobile Only | Automated | Files Explorer |
| **TC-GRD-01** | Grade Items Query & Parsing | All (Mobile + Chrome + Firefox) | Automated | Grades & GPA |
| **TC-GRD-02** | Graded Assignment Item Breakdown | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Grades & GPA |
| **TC-GRD-03** | Course Average & Overall GPA Calculation | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Grades & GPA |
| **TC-GRD-04** | Pedagogical Policy Filtering (Hidden, Locally Done, Pending) | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Grades & GPA |
| **TC-GRD-05** | Exclusion of Ungraded Overdue & Pending Tasks | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Grades & GPA |
| **TC-GRD-06** | Administrative / Safety Course Exclusion & Bonus Handling | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Grades & GPA |
| **TC-GRD-07** | Empty Grades Placeholder State & Policy Notice | All (Mobile + Chrome + Firefox) | Browser Agent | Grades & GPA |
| **TC-GT-01** | Google OAuth 2.0 Authorization Flow | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Google Tasks |
| **TC-GT-02** | Automatic "Noodle" Task List Provisioning | All (Mobile + Chrome + Firefox) | Automated | Google Tasks |
| **TC-GT-03** | Assignment Mapping to Task Format | All (Mobile + Chrome + Firefox) | Automated | Google Tasks |
| **TC-GT-04** | Idempotent Tag Injection (`Noodle:assignId`) | All (Mobile + Chrome + Firefox) | Automated | Google Tasks |
| **TC-GT-05** | Completed Task Deletion from Google Tasks | All (Mobile + Chrome + Firefox) | Automated | Google Tasks |
| **TC-GT-06** | Hidden Task Exclusion & Google Tasks Deletion | All (Mobile + Chrome + Firefox) | Automated | Google Tasks |
| **TC-GT-07** | Manual Google Tasks Sync Trigger | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Google Tasks |
| **TC-GT-08** | Assignments Without Deadline Sync Setting & Deletion Logic | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Google Tasks |
| **TC-GT-09** | Persistent Auth, Silent Refresh & Unauthenticated Sync Alert | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Google Tasks |
| **TC-GT-10** | Graded & Automatic Completion Quiz Sync & Multi-Portal Deduplication | All (Mobile + Chrome + Firefox) | Automated | Google Tasks |
| **TC-SYNC-01** | Serialize Settings to Calendar Event | All (Mobile + Chrome + Firefox) | Automated | Cross-Device Sync |
| **TC-SYNC-02** | Remote Settings Pull & LWW Merge | All (Mobile + Chrome + Firefox) | Automated | Cross-Device Sync |
| **TC-SYNC-03** | Cross-Client Settings Reflection | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Cross-Device Sync |
| **TC-SYNC-04** | Stale "Syncing..." State Recovery | Extension (Chrome & Firefox) | Browser Agent | Cross-Device Sync |
| **TC-SYNC-05** | Automatic Sync Interval Configuration & Moodle Storage Sync | Extension (Chrome & Firefox) | Automated & Browser Agent | Cross-Device Sync |
| **TC-BCK-01** | Export `TauTrackerConfig-v1` JSON | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Backup & Restore |
| **TC-BCK-02** | Import & Validate Backup JSON | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Backup & Restore |
| **TC-BCK-03** | Native Sharing Sheet Export | Mobile Only | Browser Agent | Backup & Restore |
| **TC-BCK-04** | Native Document Picker Import | Mobile Only | Browser Agent | Backup & Restore |
| **TC-BCK-05** | Direct Browser File Download Export | Extension (Chrome & Firefox) | Browser Agent | Backup & Restore |
| **TC-UI-01** | Hebrew (RTL) vs English (LTR) Toggle | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Localization & Theme |
| **TC-UI-02** | Slate Dark vs Warm Cream Noodle Theme | All (Mobile + Chrome + Firefox) | Browser Agent | Localization & Theme |
| **TC-UI-03** | Reactive Theme/Language Update (No Reload) | All (Mobile + Chrome + Firefox) | Browser Agent | Localization & Theme |
| **TC-UI-04** | Custom Urgency Days Thresholds | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Localization & Theme |
| **TC-UI-05** | Account Section Links & Elaborated About Page Experience | All (Mobile + Chrome + Firefox) | Browser Agent | Localization & Theme |
| **TC-UI-06** | Theme-by-Time Auto Switching (Noodle Day, Coffee Night) | Extension (Chrome & Firefox) | Automated & Browser Agent | Localization & Theme |
| **TC-UI-07** | Prioritized Settings Hierarchy & Direct Manage Courses Access | Extension (Chrome & Firefox) | Browser Agent | Settings & Course Management |
| **TC-UI-08** | Button Action Consistency & Default Cards and Calendar Views | Extension (Chrome & Firefox) | Automated & Browser Agent | Layout & Visual Hierarchy |
| **TC-BG-01** | Recurring Background Sync Alarm / Task | All (Mobile + Chrome + Firefox) | Automated | Background Sync |
| **TC-BG-02** | New Assignment Discovery Notification | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Background Sync |
| **TC-BG-03** | 24-Hour and 1-Hour Deadline Alerts | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Background Sync |
| **TC-BG-04** | Notification Permission Handshake | All (Mobile + Chrome + Firefox) | Browser Agent | Background Sync |
| **TC-BG-05** | Toolbar Icon Badge Count | Extension (Chrome & Firefox) | Automated & Browser Agent | Extension Specials |
| **TC-BG-06** | Smart Weighted Sync Progress Calculation & Monotonic State Progression | All (Mobile + Chrome + Firefox) | Automated | Background Sync |
| **TC-EXT-01** | Toolbar Popup Quick-Access View | Extension (Chrome & Firefox) | Browser Agent | Extension Specials |
| **TC-EXT-02** | Collapsible Sidebar (240px to 72px) | Extension (Chrome & Firefox) | Browser Agent | Extension Specials |
| **TC-EXT-03** | First-Time Interactive Onboarding Tour | Extension (Chrome & Firefox) | Automated & Browser Agent | Extension Specials |
| **TC-EXT-04** | Options Dashboard React Hook Invariant Parity | Extension (Chrome & Firefox) | Automated | Extension Specials |
| **TC-EXT-05** | Sidebar Update Checker Banner & Dismiss Persistence | Extension (Chrome & Firefox) | Automated & Browser Agent | Extension Specials |
| **TC-EXT-BRW-01** | Manifest Build Transformation Parity | Extension (Chrome & Firefox) | Automated | Cross-Browser |
| **TC-EXT-BRW-02** | OAuth Redirect URI Resolution Parity | Extension (Chrome & Firefox) | Automated & Browser Agent | Cross-Browser |
| **TC-EXT-BRW-03** | Gecko Protocol Interception Parity | Extension (Firefox Specific) | Automated & Browser Agent | Cross-Browser |
| **TC-EXT-BRW-04** | Firefox Total Cookie Protection Logout | Extension (Firefox Specific) | Automated & Browser Agent | Cross-Browser |
| **TC-EXT-BRW-05** | MV3 Ephemeral Service Worker Lifecycle | Extension (Chromium Specific)| Automated | Cross-Browser |
| **TC-EXT-BRW-06** | MV3 Dormant Service Worker Message Wake-Up & Channel Preservation | Extension (Chromium Specific) | Automated | Cross-Browser |
| **TC-EXT-DEVTOOLS-01** | Chrome DevTools Service Worker & Options Log Stream | Extension (Chromium Specific) | Automated & Browser Agent | DevTools & Sync Lifecycle |
| **TC-EXT-DEVTOOLS-02** | Full Sync Pipeline DevTools Network & UI Validation | Extension (Chromium Specific) | Automated & Browser Agent | DevTools & Sync Lifecycle |
| **TC-EXT-PROMO-01** | High-Resolution Webstore Promotional Asset Suite Generation | Extension (Chrome & Webstore) | Automated | Extension Branding & Assets |
| **TC-EXT-LIVE-01** | Real Credentials Live E2E Authentication & Pure API Sync Verification | Extension (Chromium Specific) | Automated & Real Network | Live E2E |
| **TC-REC-TAB-01** | Dedicated Recordings Tab & Weekly/Monthly Calendar View Modes | Extension (Chrome & Firefox) | Automated & Browser Agent | Recordings & Calendar |
| **TC-DASH-PROG-01** | Semester Cumulative Progress Bar Multiswitch & All-Categories View | Extension (Chrome & Firefox) | Automated & Browser Agent | Dashboard Progress |
| **TC-WEB-001** | Official Website Showcase & Responsive Feature Explorer | Website (noodle.mantin.dev) | Automated & Browser Agent | Web Showcase & Landing |
| **TC-MOB-01** | Animated Splash & Brand Launch Screen | Mobile Only | Browser Agent | Mobile Specials |
| **TC-MOB-02** | Offline SQLite Cache Rendering | Mobile Only | Automated & Browser Agent | Mobile Specials |
| **TC-MOB-029** | Mobile WorkManager Background Sync (`expo-background-task`), Configurable New Assignment & Threshold-Based Deadline Notifications (`#72`) | Mobile Only | Automated | Mobile Background Sync & Notifications |
| **TC-MOB-025** | Expo `withNoodleNative` CNG Plugin, Monotonic Semver `versionCode` & GitHub Releases APK Update Checker (`#62`) | Mobile Only | Automated | Mobile Release & Updates |
| **TC-CICD-02** | Tag-Triggered Signed Android Release APK & App Bundle (`.aab`) Build, Signature Verification & GitHub Release Asset (`#62`) | Mobile & CI | Automated | CI/CD Release |
| **TC-EDGE-01** | Token Expiration During Active Sync | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Edge & Stress |
| **TC-EDGE-02** | Corrupted / Malformed Course Metadata | All (Mobile + Chrome + Firefox) | Automated | Edge & Stress |
| **TC-EDGE-03** | High Course Volume Stress (30+ Courses) | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Edge & Stress |
| **TC-FALLBACK-01** | Primary REST Strategy Execution | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-02** | REST Failure to AJAX Fallback | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-03** | AJAX Unsupported Operation to Scraper Fallback | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-04** | Aggregate Error on Complete Strategy Failure | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-05** | 1-Hour Circuit Breaker on REST Strategy | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-06** | Static AJAX Operation Support Filtering | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-07** | Multi-Page Course Scraping & Resilient Regex/JSON Parsing | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-08** | Multi-Year Academic Archive Course Discovery | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-09** | Year-Aware Endpoint Routing for Sections & Deep Links | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-10** | (Reserved for Future Regex Extensions) | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-11** | SSO Re-Auth Trigger on Manual Login Form Detection | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-12** | Data-Course-Id Extraction with Nested Span Course Names | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-13** | Course Parsing from Grade Overview Index PHP Links | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-14** | Aria-Label Attribute Ordering Resiliency | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-15** | HTML Scraper Execution on Pages without View PHP Links | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-16** | Automatic Silent Token Renewal via Scraper on REST `invalidtoken` | All (Mobile + Chrome + Firefox) | Automated & Sandbox | Fallback Architecture |
| **TC-FALLBACK-17** | Direct Course-Page Assignment Discovery Across Multi-Year Archives | All (Mobile + Chrome + Firefox) | Automated & Sandbox | Fallback Architecture |
| **TC-FALLBACK-18** | Scraper Strategy Gated by enableScraping Configuration | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-FALLBACK-19** | `MoodleApiError` Extraction to `errors.ts` & Zero Require-Cycle Strategy Imports | All (Mobile + Chrome + Firefox) | Automated | Fallback Architecture |
| **TC-API-009** | Multilang Filter & Hebrew Entity Sanitization | All (Mobile + Chrome + Firefox) | Automated | Core Client / API |
| **TC-API-010** | 2-Level Section Hierarchy & Course Format State Extraction | All (Mobile + Chrome + Firefox) | Automated | Core Client / API |
| **TC-API-011** | Pure-TS IEEE 802.3 CRC-32 PKZIP Archive Builder | All (Mobile + Chrome + Firefox) | Automated | Core Client / API |
| **TC-SYNC-008** | Quizzes (`mod_quiz`) & Interactive Two-Way Completion Sync | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Sync Engine |
| **TC-SYNC-009** | Academic Course Merging (Mode A) & Administrative Umbrella (Mode B) | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Sync Engine |
| **TC-SYNC-010** | Late-Submission Box Auto-Suppression & Bonus Detection | All (Mobile + Chrome + Firefox) | Automated | Sync Engine |
| **TC-EXT-015** | Extension 2-Level Section Navigation, ZIP Downloader & Gradebook | Extension (Chrome & Firefox) | Automated & Browser Agent | Extension UI |
| **TC-EXT-016** | Grades Tab Authoritative Course Total, Bonus Tags & Instructor Feedback | Extension (Chrome & Firefox) | Automated & Browser Agent | Extension UI & Grades |
| **TC-MOB-015** | Mobile SQLite `assignments_v2` Migration & 2-Level Section Navigation | Mobile Only | Automated & Browser Agent | Mobile UI & SQLite |
| **TC-SYNC-011** | Selective Course Tracking Freedom & Absorbed Sub-Course Card Dedup | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Course Grouping & UI |
| **TC-SYNC-012** | Unified Activity State Identity (`uid`) & Partial-Sync Protection | All (Mobile + Chrome + Firefox) | Automated & Browser Agent | Sync Engine & State |
| **TC-SYNC-013** | Expandable Step-by-Step Sync Progress Window & Smart Stage Weighting | Extension (Chrome & Firefox) | Automated & Browser Agent | Sync Engine & Extension UI |
| **TC-SYNC-014** | Assignment Visibility Safety, Partial-Hiding Isolation, Grace-Period Pending & Sync Race Hardening | All (Mobile + Chrome + Firefox) | Automated | Sync Engine, Storage & Visibility |
| **TC-EXT-017** | Hierarchical Course Management, Assignment Deduplication, Card Urgency Thresholds & Unhide Filter Activation | Extension (Chrome & Firefox) | Automated & Browser Agent | Extension UI & Sync Engine |
| **TC-EXT-018** | Empty Course Sections Suppression by Default & Interactive Visibility Toggle | Extension (Chrome & Firefox) | Automated & Browser Agent | Extension UI |
| **TC-LFS-01** | Local FS Sync Defaults OFF & Strict Cloud Settings Exclusion | Extension (Chrome & Firefox) | Automated & Browser Agent | Storage & Settings |
| **TC-LFS-02** | Cross-Browser Mirrored Hierarchy, Sanitization, Folder Dedup & Permission Parity | Extension (Chrome & Firefox) | Automated & Browser Agent | Planner, FSA, Downloads & Build Parity |
| **TC-LFS-03** | Incremental Diff Sync & Adaptive Initial Throttling | Extension (Chrome & Firefox) | Automated & Browser Agent | Diff Engine & Queue |
| **TC-LFS-04** | Manual Deletion Policy, `autoResyncMissingFiles` Toggle & HTML SSO Trap Guard | Extension (Chrome & Firefox) | Automated & Browser Agent | Service Worker & Disk Verification |
| **TC-LFS-05** | Instant Local-First File Opening (`Open ↗`) with Moodle Fallback | Extension (Chrome & Firefox) | Automated & Browser Agent | Options UI & Providers |
| **TC-LFS-06** | Logout Session Teardown Preserving User Files on Disk | Extension (Chrome & Firefox) | Automated & Browser Agent | Service Worker & IndexedDB |
| **TC-LFS-07** | Pre-Existing Disk & Download-History Adoption After Reinstall | Extension (Chrome & Firefox) | Automated & Browser Agent | Adoption Engine & Queue |
| **TC-LFS-08** | Scan/`rclone` Unverifiable Protection with `autoResyncMissingFiles` & Firefox UI Safeguards | Extension (Firefox) | Automated & Browser Agent | Options UI, Scanner & Downloads |
| **TC-LFS-09** | State Serialization, Pause/Resume Race Drain, Manifest Pruning & Counter Invariants | Extension (Chrome & Firefox) | Automated & Browser Agent | Lock Mutex, Queue & Telemetry |
| **TC-LFS-10** | Single-Pass Firefox Downloads, Chromium Streaming & `NotAllowedError` Mapping | Extension (Chrome & Firefox) | Automated | Providers & Stream Guard |
| **TC-MOB-016** | Mobile 6-Tab Portrait / 5-Tab Landscape Cockpit, Horizontal Swipe & UI Quick Wins (`E1`–`E7`, `E9`) | Mobile Only | Automated & Browser Agent | Mobile UI & State |
| **TC-MOB-017** | Mobile Assignments Hub, Detail Sheet, Month/Week Calendar & Open/Download File Rows (`E8`) | Mobile Only | Automated & Browser Agent | Mobile UI & Calendar |
| **TC-MOB-018** | Mobile Panopto Recordings, `.ASPXAUTH` Native Check, Automated WebView SSO & SQLite Persistence (`C1`) | Mobile Only | Automated & Browser Agent | Mobile UI & Auth |
| **TC-MOB-019** | Mobile Themes (`coffee`/`time`), Brand Assets (`E9`) & Zero-Emoji SVG Compliance | Mobile Only | Automated | Mobile UI & Hygiene |
| **TC-MOB-020** | `@tautracker/moodle-client` RN/Hermes `CookieJar` & Redirect Compatibility | All (Mobile + Chrome + Firefox) | Automated | Core Client / RN |
| **TC-PAN-C1** | Panopto `/blocks/panopto/panopto_content.php` AJAX Discovery, 17.18 Auth & Concurrent Tier 3 (`C1`) | All (Mobile + Chrome + Firefox) | Automated | Panopto Recordings |
| **TC-MOB-021** | Mobile SQLite `runInTransaction` Re-Entrancy Safety & Android Notification Sound/Channel (`E10`, `E11`) | Mobile Only | Automated | Mobile Storage & Notifications |
| **TC-MOB-022** | Mobile Native `ACTION_CREATE_DOCUMENT` File Explorer Download & Zero-Fallback Cancel (`C3`, `E8`) | Mobile Only | Automated & Browser Agent | Mobile Files & Native |
| **TC-MOB-023** | Mobile 14-Color Pastel Course Palette & Interactive `ColorPalettePickerModal` (`C4`) | Mobile Only | Automated & Browser Agent | Mobile UI & Theming |
| **TC-MOB-024** | Mobile OkHttp `moodlemobile://` Silent Token Renewal & Session-Expired Reconnect Banner (`C5`) | Mobile Only | Automated & Browser Agent | Mobile Auth & Native |
| **TC-MOB-025** | Expo `withNoodleNative` CNG Plugin, Monotonic Semver `versionCode` & GitHub Releases APK Update Checker (`D6`, `#62`) | Mobile Only | Automated | Mobile Native & Updates |
| **TC-MOB-026** | Mobile Parity Pack (Overhauled Coffee, Scoped Sync, Global Search, Multi-Host Picker, Onboarding & Splash) | Mobile Only | Automated | Mobile Parity & State |
| **TC-MOB-027** | Mobile Native Panopto Auto-SSO, Guest/Demo Auth Rejection & Friendly Empty-Sync UX (`#70`, `TC-PAN-11`) | All (Mobile + Core) | Automated | Panopto & Mobile UX |
| **TC-EXT-PAR-01** | Extension Parity Pack (Light/System Themes, Enhanced Grades Tab, Cross-Device Progress Mode & Localized Alerts) | Extension (Chrome & Firefox) | Automated | Extension Themes & Grades |


---

## 3. Detailed Test Cases Specifications

---

### Category 1: Authentication, SSO & Session Management

#### TC-AUTH-01: TAU SSO Login Redirect Chain
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that submitting valid credentials initiates the multi-step SAML redirect chain (`nidp.tau.ac.il` -> TAU IdP -> `launch.php`) and successfully captures the `wstoken` from the `Location` header redirecting to `moodlemobile://token=...`. Must succeed identically across Chrome, Firefox, and Mobile.
* **Preconditions**: Valid test credentials or mock SSO endpoints configured.
* **Automated Test Flow**:
  1. Mock `fetch()` to simulate 302 redirects through `nidp.tau.ac.il/nidp/saml2/sso` ending with `Location: moodlemobile://token=MOCK_WSTOKEN_12345`.
  2. Call `loginTauSso('testuser', '123456782', 'testpass')`.
  3. Assert function resolves with token `'MOCK_WSTOKEN_12345'`.
* **Browser Agent Prompt / Action**:
  1. In Chrome (`pnpm --filter extension run dev`) or Firefox (`pnpm --filter extension run dev:firefox`), open the login view.
  2. Fill in username, Israeli ID, and password.
  3. Click **Connect Moodle** / **התחבר למודל**.
  4. Verify the loading spinner appears, redirects resolve, and the dashboard is displayed.

#### TC-AUTH-02: Israeli ID Mod-10 Validation
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that the Israeli ID input strictly validates the checksum algorithm before allowing login across both browser extension variants and the mobile app.
* **Automated Test Flow**:
  1. Test `isValidIsraeliId('123456782')` -> Returns `true`.
  2. Test `isValidIsraeliId('123456789')` -> Returns `false`.
  3. Test `isValidIsraeliId('abc')` and `isValidIsraeliId('1234567890')` -> Returns `false`.
* **Browser Agent Prompt / Action**:
  1. In the login screen, enter an invalid ID (e.g. `111111111`).
  2. Click login.
  3. Verify error message "מספר תעודת זהות לא תקין" or "Invalid Israeli ID" is displayed and no request is dispatched.

#### TC-AUTH-03: Invalid Credentials Error Handling
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Submitting incorrect credentials fails gracefully with an explicit error alert, without freezing the UI or leaving orphaned spinners across Chrome, Firefox, and Mobile.
* **Automated Test Flow**:
  1. Mock SSO endpoint returning HTTP 401 or redirecting back to login with error query params.
  2. Call `loginTauSso`.
  3. Assert promise rejects with `Invalid credentials` error message.
* **Browser Agent Prompt / Action**:
  1. Enter valid format ID but incorrect password.
  2. Click submit.
  3. Assert an error toast or banner appears stating authentication failed. Assert login button re-enables.

#### TC-AUTH-04: "Remember Me" Credential Persistence
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: When "Remember Me" is checked, credentials are securely stored (SecureStore keychain on mobile, `browser.storage.local` in both Chrome and Firefox extensions). When unchecked, credentials are wiped.
* **Automated Test Flow**:
  1. Trigger login with `rememberMe: true`.
  2. Inspect storage: verify username, ID, and password exist.
  3. Trigger login with `rememberMe: false`.
  4. Assert credential keys are removed or empty.
* **Browser Agent Prompt / Action**:
  1. Check the "Remember Me" checkbox on the login card.
  2. Complete login.
  3. Reload the extension in Chrome / Firefox. Verify the user remains authenticated and credentials persist.

#### TC-AUTH-05: Silent Re-Authentication on Token Expiry
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: If a Moodle Web Service call fails with `invalidtoken`, the background client automatically invokes `loginTauSso()` using stored credentials, obtains a fresh `wstoken`, and retries the failed API call.
* **Automated Test Flow**:
  1. Store initial token `'EXPIRED_TOKEN'`.
  2. Mock Moodle API to return `{ errorcode: 'invalidtoken' }` on first call, and `{ id: 101, fullname: 'Student' }` on second call.
  3. Mock `loginTauSso()` returning `'FRESH_TOKEN'`.
  4. Trigger `syncNow()`.
  5. Assert that `loginTauSso` was invoked, token was updated in storage, and the final sync succeeded.

#### TC-AUTH-06: Full User Session Teardown & Logout
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Initiating logout invalidates server sessions at `nidp.tau.ac.il` and `moodle.tau.ac.il`, clears all cached user data (assignments, courses, Google tokens), but preserves UI preferences (theme, language).
* **Automated Test Flow**:
  1. Populate storage with `wstoken`, `cachedSyncResult`, `googleAccessToken`, `theme: 'noodle'`.
  2. Invoke `logout()` / `clearUserSession()`.
  3. Assert `wstoken`, `cachedSyncResult`, and `googleAccessToken` are `null`/deleted.
  4. Assert `theme` remains `'noodle'`.
* **Browser Agent Prompt / Action**:
  1. Navigate to Settings in Chrome, Firefox, or Mobile.
  2. Click **Disconnect / Logout** (`התנתק`).
  3. Confirm modal.
  4. Verify the screen transitions back to the Login / Onboarding screen.

#### TC-AUTH-07: Browser Cookie Cleansing on Logout
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that extension logout iterates over `moodle.tau.ac.il`, `nidp.tau.ac.il`, and `tau.ac.il` to remove all session cookies (`MoodleSession`, `JSESSIONID`), preventing SAML session poisoning on both Blink and Gecko engines.
* **Automated Test Flow**:
  1. Set mock cookies in `browser.cookies`.
  2. Call `invalidateSsoSession()`.
  3. Assert `browser.cookies.remove` was called for all matching domain cookies.
* **Browser Agent Prompt / Action**:
  1. In Chrome / Firefox DevTools > Application / Storage > Cookies.
  2. Observe `moodle.tau.ac.il` cookies present.
  3. Click Logout in Noodle extension.
  4. Verify all `moodle.tau.ac.il` cookies are deleted.

#### TC-AUTH-08: WebRequest Token Interception
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Ensures `browser.webRequest.onBeforeRedirect` captures the `moodlemobile://` token parameter before the browser halts navigation due to an unsupported protocol in both Chrome and Firefox.
* **Automated Test Flow**:
  1. Simulate `onBeforeRedirect` event with `redirectUrl: 'moodlemobile://token=MY_SECRET_TOKEN'`.
  2. Verify promise resolves with `MY_SECRET_TOKEN`.

---

### Category 2: Course Management & Tracking

#### TC-CRS-01: Fetch Enrolled Courses
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Calls `core_enrol_get_users_courses` with `userid`, receiving the array of all courses the user is enrolled in.
* **Automated Test Flow**:
  1. Mock Moodle API returning 5 course objects.
  2. Invoke `client.getEnrolledCourses(12345)`.
  3. Assert array length is 5 and course IDs, shortnames, and fullnames are mapped.

#### TC-CRS-02: Semester Parsing & Academic Grouping
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Tests `courseParser.ts` against TAU shortname conventions (`XXXX-X-YYYY-01` -> Semester A, `XXXX-X-YYYY-02` -> Semester B, `XXXX-X-YYYY-00` -> Yearly) and verifies grouped display across Chrome, Firefox, and Mobile.
* **Automated Test Flow**:
  1. Parse `'0368-2154-01-2025'` -> `{ semester: 'SemesterA', year: '2025' }`.
  2. Parse `'0368-1111-02-2025'` -> `{ semester: 'SemesterB', year: '2025' }`.
  3. Verify unknown course names group under `'Other'`.
* **Browser Agent Prompt / Action**:
  1. Open Courses screen (`/courses` or Courses tab).
  2. Assert courses are categorized under headers: "סמסטר א׳", "סמסטר ב׳", "שנתי", or "אחר".

#### TC-CRS-03: Course Tracking Toggle (`is_active`)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Toggling tracking for a course immediately updates local persistence and includes/excludes that course's assignments from the main dashboard.
* **Automated Test Flow**:
  1. Initialize with course 101 tracked, 102 untracked.
  2. Toggle course 102 to tracked.
  3. Assert `trackedCourseIds` includes both 101 and 102.
  4. Perform sync and assert assignments from course 102 now appear in sync result.
* **Browser Agent Prompt / Action**:
  1. Go to Courses tab.
  2. Uncheck course A.
  3. Go to Dashboard.
  4. Verify assignments belonging to course A are no longer visible in the pending list.

#### TC-CRS-04: Custom Course Nickname Editing
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Editing a course nickname replaces the official long name across all screens (cards, accordion, files, Google Tasks).
* **Automated Test Flow**:
  1. Set nickname `'לינארית 1'` for course `0368-1111-01`.
  2. Verify `getCourseDisplayName(101)` returns `'לינארית 1'`.
  3. Clear nickname; verify it falls back to the original Moodle course fullname.
* **Browser Agent Prompt / Action**:
  1. Click the edit pencil ✏️ on a course card.
  2. Change nickname to "אלגוריתמים".
  3. Click Save.
  4. Check the Dashboard and Course Header; assert "אלגוריתמים" is rendered.

#### TC-CRS-05: Course Color Swatch & Hex Picker
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Selecting one of the 14 preset palette swatches or entering a custom hex code updates the course's visual identity. (Extension uses its 14-swatch palette; Mobile uses the curated 14-pastel palette + interactive HSV/Hue/Spectrum `ColorPalettePickerModal` — see `TC-MOB-023`.)
* **Browser Agent Prompt / Action**:
  1. Open the course edit modal.
  2. Click the Emerald Green swatch (`#10b981`) on Extension, or any pastel swatch on Mobile.
  3. Verify color preview updates immediately.
  4. Type custom hex `#ff007f`.
  5. Save and confirm course card border and dashboard tags reflect `#ff007f`.

#### TC-CRS-06: Course Search & Real-Time Filtering
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Real-time filtering in the Courses screen by code, original name, or nickname.
* **Browser Agent Prompt / Action**:
  1. In the Courses search input, type a partial course code (e.g. `0368`).
  2. Assert only matching courses are visible.
  3. Type a non-matching string (e.g. `xyz123`); assert empty placeholder message is displayed.

#### TC-CRS-07: Direct Moodle Course Link Launch
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Browser Agent`
* **Description**: Clicking the external link on a course opens `https://moodle.tau.ac.il/course/view.php?id={id}` in a new browser tab with active session cookies.
* **Browser Agent Prompt / Action**:
  1. Click the external link icon ↗ on any course card in Chrome or Firefox.
  2. Verify browser tab opens to the correct course URL.

#### TC-CRS-08: Laboratory Course Assignment Hiding Prompt
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that when a student selects or tracks a course whose title contains `"מעבדה"` (laboratory, e.g. "מעבדה בפיסיקה א", "מעבדה במערכות ספרתיות"), the UI detects the keyword and prompts the user with an option to automatically hide all assignments for that course. This prevents dashboard clutter from extensive catalogs of optional or unassigned lab experiments while allowing students to manually unhide specific assignments later.
* **Automated Test Flow**:
  1. Trigger course tracking toggle on a course containing `"מעבדה"` in its name.
  2. Confirm detection logic identifies the lab course.
  3. Assert confirming the prompt adds all assignment IDs belonging to that course into `hiddenAssignments`.
* **Browser Agent Prompt / Action**:
  1. In Onboarding or Manage Courses modal, toggle on a course containing "מעבדה".
  2. Verify confirmation modal appears asking whether to hide all assignments for the laboratory course.
  3. Confirm the modal and verify that the course's assignments are populated in `hiddenAssignments` and hidden from the active dashboard feed.

#### TC-CRS-09: Opt-In `syncArchive` Setting Default & Archive Suppression (Historical v4.0.3; Removed in v4.1.0)
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated`
* **Description**: Historical v4.0.3 behavior verifying that the `syncArchive` setting defaulted to `false`, suppressing redundant `/${currentYear - 1}/` archive portal queries during REST/Scraper sync. *(Note: `syncArchive` and `#sync-archive-toggle` were subsequently removed in v4.1.0 because past academic year archive portals use separate Moodle databases whose mobile web services reject active REST tokens when `enableScraping: false`.)*

#### TC-CRS-10: Past Academic Year Archive Discovery When `syncArchive` Enabled (Historical v4.0.3; Removed in v4.1.0)
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated`
* **Description**: Historical v4.0.3 behavior verifying that enabling `syncArchive: true` included `moodle.tau.ac.il/${currentYear - 1}/` course enrollment and assignment discovery for deferred exam (`מועד ב'/ג'`) courses. *(Note: Removed in v4.1.0 alongside `#sync-archive-toggle` when pure REST operation replaced `ScraperMoodleStrategy` archive scraping; see `TC-FALLBACK-08` and `TC-FALLBACK-09` for multi-year scraper coverage when `enableScraping: true`.)*

---

### Category 3: Unified Assignments Dashboard

#### TC-ASN-01: Aggregated Chronological Assignment Feed
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: All assignments from all tracked courses are combined and sorted in ascending order of deadline (earliest deadline first). Assignments without deadlines appear at the end.
* **Automated Test Flow**:
  1. Provide mock assignments: A (due in 2 days), B (due in 10 days), C (due yesterday), D (no deadline).
  2. Run dashboard sort logic.
  3. Assert order is: C, A, B, D.

#### TC-ASN-02: Proximity Urgency Badges & Colors
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Tests `dateUtils`:
  * `< 3 days`: Red badge / `badge-danger` ("בעוד X שעות" / "Due in X hours")
  * `3 - 7 days`: Yellow badge / `badge-warning` ("בעוד X ימים")
  * `> 7 days`: Green badge / `badge-success` ("בעוד X ימים")
  * Past deadline: Red badge ("המועד עבר" / "Overdue")
* **Automated Test Flow**:
  1. Test `getDueTextAndClass(Date.now() + 3600*1000)` -> returns class `badge-danger`.
  2. Test `getDueTextAndClass(Date.now() + 4*86400*1000)` -> returns class `badge-warning`.
  3. Test `getDueTextAndClass(Date.now() + 10*86400*1000)` -> returns class `badge-success`.

#### TC-ASN-03: Submission Status & Grade Pill
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that assignments with status `'Submitted'` display a green check badge ("הוגש!") and their grade if graded (`100/100`), whereas non-submitted items show deadline countdowns.
* **Browser Agent Prompt / Action**:
  1. Inspect Dashboard assignment items.
  2. Verify submitted assignments have distinct styling (green border/pill) and are excluded from the default pending count.

#### TC-ASN-04: Manual Assignment Completion Toggle (Override)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Users can click the check button on any assignment card to mark it completed manually. Clicking again marks it uncompleted.
* **Automated Test Flow**:
  1. Toggle assignment 501 as completed.
  2. Verify assignment 501 status updates to completed in local DB/state.
  3. Re-toggle; assert status returns to pending.
* **Browser Agent Prompt / Action**:
  1. On a pending assignment card, click the checkmark button.
  2. Verify card disappears from "Pending" view and appears in "Completed" view.

#### TC-ASN-05: Hide & Unhide Assignments
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Clicking the eye-slash / hide action in the assignment context menu hides it from the default feed.
* **Browser Agent Prompt / Action**:
  1. Click assignment action menu `...`.
  2. Select "הסתר מטלה" (Hide assignment).
  3. Verify it disappears from the pending list.
  4. Switch to the "Hidden" filter tab; verify the hidden item is listed with an "Unhide" button.

#### TC-ASN-06: Status Filter Tabs (Pending / Past / Done / Hidden)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Clicking filter pills (Pending, Past Due, Completed, Hidden) filters the displayed list without refetching from the network.
* **Browser Agent Prompt / Action**:
  1. Click "Past Due" (`עבר זמנן`); assert all displayed items have deadlines in the past.
  2. Click "Completed" (`הוגשו`); assert all displayed items have status Submitted/Done.
  3. Click "Pending" (`פתוחות`); assert only open upcoming items appear.

#### TC-ASN-07: Global Assignment & Course Text Search
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Search input matches against both assignment names (e.g. "תרגיל 3") and course names (e.g. "פיסיקה 1"). Supports Hebrew and English substring matching.
* **Browser Agent Prompt / Action**:
  1. Type "תרגיל" into dashboard search.
  2. Assert only matching cards remain visible.
  3. Clear search; verify all items restore.

#### TC-ASN-08: In-Place Subject & Material Accordion
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Browser Agent`
* **Description**: Clicking an assignment card expands an inline drawer showing course section details, instructions, description, and attached files without leaving the dashboard.
* **Browser Agent Prompt / Action**:
  1. Click on an assignment card.
  2. Assert accordion expands smoothly, revealing assignment description and downloadable attachments.

#### TC-ASN-09: Course-Specific Assignment Filtering & Deep Navigation
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Clicking "מטלות" (Assignments) on any tracked course card row navigates to the dedicated Assignments tab pre-filtered to that specific course. Displays the course filter banner (`מסנן לפי קורס: [Course Name]`) with a clear button ("הצג את כל הקורסים ✕") that restores the full assignment feed.
* **Automated Test Flow**:
  1. Click "מטלות" button inside course card row (e.g. courseId: 1).
  2. Verify navigation to Assignments tab and `.course-filter-banner` visibility with course name.
  3. Verify only assignments belonging to course 1 are listed.
  4. Click clear filter button (`.course-filter-banner button`); assert banner disappears and full assignment feed is restored.
* **Browser Agent Prompt / Action**:
  1. Click "מטלות" on a course row.
  2. Confirm the filter banner is visible and matches the course name.
  3. Click "הצג את כל הקורסים ✕" and confirm all courses' assignments return.

#### TC-ASN-10: "Next Up" Urgent Deadline Banner
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: If pending assignments exist, the topmost urgent one is spotlighted in a prominent "Next Up" banner card with countdown timer and course badge.
* **Browser Agent Prompt / Action**:
  1. Verify the presence of the spotlight card above the main feed.
  2. Confirm it matches the earliest pending deadline in the list.

#### TC-ASN-11: Pull-to-Refresh Gesture
* **Platform Target**: `Mobile Only`
* **Modality**: `Browser Agent`
* **Description**: Pulling down on the mobile dashboard `ScrollView` triggers a refresh indicator, runs `syncNow()`, updates the SQLite DB, and dismisses the indicator.
* **Browser Agent Prompt / Action**:
  1. Perform downward drag gesture at top of list.
  2. Verify refresh spinner activates.
  3. Verify toast/sync complete status appears upon completion.

#### TC-DASH-REHAUL-01: Tracked Course Card Row Expansion (Zoom & 5 Assignments)
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Clicking a course row card (`.course-row-card`) in "My Tracked Courses" expands a smooth accordion drawer (`.course-expanded-panel`) that displays active and visible Zoom meetings followed by up to 5 next chronological assignments for that course with inline direct links.
* **Automated Playwright Command**: `pnpm --filter extension test:e2e e2e/dashboard.spec.ts -g "TC-DASH-REHAUL-01"`
* **Browser Agent Prompt / Action**:
  1. Click anywhere on a course card row (excluding action buttons).
  2. Verify smooth downward expansion animation.
  3. Verify chevron flips upward.
  4. Verify visible Zoom meetings section and up to 5 next course assignments are displayed.

#### TC-DASH-REHAUL-02: Upcoming To-Do Queue Item Filtering & Split Detail Pane Expansion
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that the upcoming to-do queue (`.queue-card`) completely filters out completed and hidden assignments, displaying only urgent pending assignments with a `.queue-delete-btn` SVG trash UI placeholder (`stopPropagation` no-op until task hiding is wired). Clicking any queue item smoothly splits `.queue-card` (`is-split`) to open the side-by-side detail pane (`.queue-detail-pane.queue-item-expanded.open`) framed by a border in the course's color, while keeping the task list scrollable alongside it.
* **Automated Playwright Command**: `pnpm --filter extension test:e2e e2e/dashboard.spec.ts -g "TC-DASH-REHAUL-02"`
* **Browser Agent Prompt / Action**:
  1. Verify queue list does not contain completed or hidden assignments, and verify `.queue-item .queue-delete-btn svg` renders and does not expand the detail pane when clicked.
  2. Click a queue item card.
  3. Verify `.queue-card.is-split` opens `.queue-detail-pane.queue-item-expanded.open` alongside the scrollable list, framed by a course-colored border, displaying attachments, subject files matching topic, submitted files, and action buttons ("Go to Course", "Mark Done", "Hide", "Submit").

#### TC-DASH-REHAUL-03: Manage Courses Modal Dialog & Semester Partitioning
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Clicking "Manage Courses" (`⚙️ ניהול קורסים`) opens a modal dialog with a frosted glass backdrop, partitioning courses by semester (`groupAndSortCourses`), allowing custom display nickname editing, course color picking, and tracking checkbox toggles.
* **Automated Playwright Command**: `pnpm --filter extension test:e2e e2e/dashboard.spec.ts -g "TC-DASH-REHAUL-03"`
* **Browser Agent Prompt / Action**:
  1. Click `.manage-courses-trigger-btn`.
  2. Verify modal appears with backdrop blur.
  3. Verify courses are grouped by semester with full table controls.
  4. Close modal via `✕` button or backdrop click.

#### TC-DASH-REHAUL-04: Dark Noodle "Coffee" Theme Visual Verification
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that selecting the `coffee` theme activates the refined dark roast palette (`#14100d` dark espresso background, no reddish/burgundy hues), dark roast cards (`rgba(29, 23, 19, 0.94)`), silky golden crema accents (`#c4996c`), sage matcha accents (`#8da882`), and velvety froth typography (`#fbf6f0`) with high legibility across all views.
* **Automated Playwright Command**: `pnpm --filter extension test:e2e e2e/dashboard.spec.ts -g "TC-DASH-REHAUL-04"`
* **Browser Agent Prompt / Action**:
  1. Toggle theme to "Coffee" in Settings.
  2. Verify document body receives `.theme-coffee`.
  3. Verify cards and panels have dark roast background with golden crema border highlights and sharp, readable text.

#### TC-DASH-REHAUL-05: Settings Mock Course Sandbox Generation & Multi-State Data
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Clicking "➕ הוסף קורס לדוגמה" (Add Mock Course) in the Settings Tab injects Course 9999 ("0368-9999-01 קורס לדוגמה - מבני נתונים ואלגוריתמים") containing an active live Zoom meeting, an upcoming meeting, assignments across all states (with attachments, submitted files, and no-deadline tasks), and course topic files.
* **Browser Agent Prompt / Action**:
  1. Navigate to Settings Tab.
  2. Click "➕ הוסף קורס לדוגמה" (`#add-mock-course-btn`).
  3. Verify toast notification confirms mock course injection.
  4. Navigate to Dashboard; verify Course 9999 is tracked, live Zoom banner appears, and Hero spotlight displays the nearest task.
  5. Expand course row; assert active Zoom and next 5 assignments render with expandable cards.

#### TC-DASH-REHAUL-06: Zoom Meeting Unhide & Direct Action Controls
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that all Zoom meetings in course row accordions display an interactive eye icon (`EyeIcon` / `EyeOffIcon`), enabling users to hide and subsequently unhide meetings without permanently losing them.
* **Browser Agent Prompt / Action**:
  1. Expand a course row with Zoom meetings.
  2. Click the eye toggle icon to hide a meeting; verify the icon switches to slashed eye (`EyeOffIcon`).
  3. Click the eye icon again; verify the meeting returns to visible state (`EyeIcon`).

#### TC-DASH-REHAUL-07: Squircle File Buttons, Vertical File Column Layout & Arrow-Only Download Action
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that all file lists (attachments, subject files, and submitted files) render in a vertical column layout (`.files-column-group`, `.files-column-list`, `.file-column-item`) and that file chips (`.submitted-file-chip`) and file action buttons (`.file-action-btn`) use squircle borders (`border-radius: 8px`). Verifies that the download action button (`.file-download-btn`) displays exclusively the SVG download arrow icon without extraneous text, equipped with accessible `title` and `aria-label` tooltips.
* **Browser Agent Prompt / Action**:
  1. Inspect any assignment card drawer or Course Detail files list.
  2. Verify `.files-column-list` stacks file chips vertically in a single column (`flex-direction: column`).
  3. Verify `.file-action-btn` elements have rounded squircle corners (`border-radius: 8px`).
  4. Verify `.file-download-btn` displays only the arrow icon with `title="הורדת קובץ"`.

#### TC-DASH-REHAUL-08: Tracked Courses Cards Grid View, Two-Section Horizontal Card Layout & Deterministic Sync Order
* **Platform Target**: `All (Mobile + Chrome + Firefox)` (Cards Grid UI: `Extension (Chrome & Firefox)`)
* **Modality**: `Automated` & `Browser Agent`
* **Description**:
  * **Part A — Cards Grid View**: Verifies that the "My Tracked Courses" section supports toggling between List and Cards views via the segmented header buttons (`.view-mode-toggle-group`). In Cards mode, courses render in a responsive CSS grid (`.courses-cards-grid`) capped at max 3 cards per row: Row 1 features the course title + real title and color indicator, Row 2 displays the next task preview and secondary "Assignments" button, and Row 3 shows the counts summary alongside an overall course progress bar. Clicking the card navigates directly to the comprehensive course details view without accordion clutter.
  * **Part B — Deterministic Sync Order**: Verifies that assignments returned by `SyncEngine` preserve the exact discovery order from Moodle REST/Scraper APIs regardless of asynchronous network completion timings, and that UI sort algorithms use stable tie-breakers (`a.id - b.id`) preventing undated assignments from jumping positions upon sync.
* **Automated Commands**: `pnpm --filter extension test:e2e e2e/dashboard.spec.ts -g "TC-DASH-REHAUL-08"` and `pnpm --filter @tautracker/moodle-client test -t "syncEngine"`
* **Browser Agent Prompt / Action**:
  1. In the Dashboard "My Tracked Courses" header, click the "Cards" button (`.view-mode-btn`).
  2. Verify `.courses-rows-container` receives `.courses-cards-grid` with a maximum of 3 cards per row.
  3. Verify each course card displays the 3-row layout: Row 1 (`.course-card-row-top`) with title and real title; Row 2 (`.course-card-row-middle`) with next task (`.course-card-next-task`) and "Assignments" button (`.course-card-assignments-btn`); Row 3 (`.course-card-row-bottom`) with count breakdown chips (`.course-card-gaps-container`) and progress bar (`.course-card-progress-box`).
  4. Click a course card; verify it navigates directly to the course details view (`CourseDetailView`).
  5. Click the "List" button; verify layout switches back to top-down row list.

#### TC-ASN-12: Assignments Split-Pane Calendar View & Deep Item Selection
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that clicking the "📅 תצוגת לוח שנה" / "📅 Calendar View" toggle button in the Assignments tab shrinks the assignments feed into a split-pane workspace (`.assignments-workspace.calendar-open`) and renders a sticky monthly calendar grid. Clicking an assignment pill inside a calendar day cell ensures its status filter is enabled, expands the assignment card in the feed, and scrolls it into view.
* **Browser Agent Prompt / Action**:
  1. Navigate to the Assignments Tab (`assignments`).
  2. Click `#toggle-assignments-calendar-btn`.
  3. Verify `.assignments-workspace` receives `.calendar-open` and `.assignments-calendar-pane` is visible alongside the feed.
  4. Click an assignment pill (`.calendar-assign-pill`) on the calendar.
  5. Verify the corresponding `#assign-card-{id}` in the feed expands (`expandedAssignId === id`) and scrolls into view.

#### TC-ASN-13: True Deadline & Late Submission Grace Period Clock Indicator
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that the official submission due date (`duedate`) is prioritized as the assignment deadline rather than being overridden by the late submission cut-off date (`cutoffdate`). When `cutoffdate` extends beyond `duedate` (grace period), a subtle clock icon (`.grace-period-clock-icon`) appears adjacent to the deadline badge across assignment cards, queue items, and calendar pills. Hovering over the clock icon displays a localized tooltip: `"Late assignment accepted til {date}"` / `"מטלות באיחור יתקבלו עד {date}"`. When an individual extension (`extensionduedate`) is present, it takes absolute precedence over both nominal due date and cut-off date.
* **Automated Test Command**: `pnpm --filter @tautracker/moodle-client test -t "TC-DEADLINE-01"`
* **Browser Agent Prompt / Action**:
  1. Navigate to Dashboard or Assignments Tab where an assignment with a late-submission cut-off is displayed.
  2. Verify the primary deadline badge reflects `duedate` (e.g. 9 November 23:59).
  3. Locate the clock icon (`.grace-period-clock-icon`) next to the deadline badge.
  4. Hover over the clock icon; verify the tooltip explicitly displays `"Late assignment accepted til [Date]"` in English or `"מטלות באיחור יתקבלו עד [תאריך]"` in Hebrew.

#### TC-ASN-14: Two-Way Mark Done & Mark as To Do State Synchronization
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that clicking "Mark Done" (סמן כבוצע) or "Mark as To Do" (סמן לביצוע) reliably updates assignment completion status across the Upcoming Tasks queue, Assignments feed, Course Detail view, toolbar badge counter, and mobile app. Ensures canonical UID strings (`assign:<id>`, `quiz:<id>`) and numeric identifiers match seamlessly via `matchesActivityIdentifier` without type mismatches (`Set.has(a.id)`), that gradebook grades and automatic completion flags are properly respected, and that completed tasks can be smoothly toggled back to to-do and vice versa.
* **Automated Test Command**: `pnpm --filter @tautracker/moodle-client test -t "TC-ACT-02"`
* **Browser Agent Prompt / Action**:
  1. In the Dashboard Upcoming Queue, click the checkmark button ("Mark Done") on a pending assignment.
  2. Verify the task immediately drops out of the pending queue.
  3. Navigate to the Assignments tab; verify the task card displays `Submitted` / `הוגש` and the button label reads "Mark as To Do" (`סמן לביצוע`).
  4. Click "Mark as To Do"; verify the task returns to `Assigned` status and reappears in the Dashboard Upcoming Queue.

#### TC-ASN-15: Decoupled Local Completion from Moodle Submission Status
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that manually marking an unsubmitted assignment as "Done" on the personal checklist sets `isCompleted: true` and renders the dedicated `Marked as done` (`סמן כהושלם`) badge, while strictly preserving the authentic Moodle submission status (`status: 'Assigned'` or `'Not submitted'`). Confirms that the assignment is NOT mislabeled as `Submitted!` (`הוגש!`) in Moodle, and that the "Submit in Moodle" action button remains accessible so students are never misled into believing an unsubmitted assignment was turned in.
* **Browser Agent Prompt / Action**:
  1. Locate an unsubmitted assignment in the Course Detail view or Assignments Hub.
  2. Click "Mark Done" (`סמן כבוצע`).
  3. Verify the card displays a single Marked as done (סומן כהושלם) badge on the right (without a duplicate tag in the title row) and Not submitted (לא הוגש), and does NOT display Submitted! (הוגש!).
  4. Verify the "Submit in Moodle" action link is still visible and functional.

#### TC-ACT-02: Two-Way Mark Done and Mark as To Do Activity State Transitions (`activityState.ts`)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Target Components**: `packages/moodle-client/src/activityState.ts`, `packages/moodle-client/__tests__/activityState.test.ts`
* **Description**: Verifies `isMoodleActivitySubmitted`, `isActivityCompleted`, and `matchesActivityIdentifier` support bidirectional manual completion overrides across canonical string UIDs (`assign:ID`, `quiz:ID`) and legacy numeric assignment IDs without colliding across activity types.
* **Verification**: `pnpm --filter @tautracker/moodle-client test -- activityState.test.ts` (`TC-ACT-02`).

#### TC-DEADLINE-01: True Deadline & Late Submission Cutoff / Grace Period Computation (`assignments.test.ts`)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Target Components**: `packages/moodle-client/src/syncEngine.ts`, `packages/moodle-client/src/dateUtils.ts`, `packages/moodle-client/__tests__/assignments.test.ts`
* **Description**: Verifies that `extensionduedate` takes top priority over `duedate` and `cutoffdate`, `duedate` is retained as the official deadline when `cutoffdate > duedate`, `cutoffDate` is exposed when a grace period exists, and `hasGracePeriod()` accurately detects active late-submission windows.
* **Verification**: `pnpm --filter @tautracker/moodle-client test -- assignments.test.ts` (`TC-DEADLINE-01`).

#### TC-DASH-REHAUL-09: Hidden Tasks Excluded from Gaps Count & Course Page Grid Containment
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Target Components**: `apps/extension/src/options/App.tsx`, `apps/extension/e2e/dashboard.spec.ts`
* **Description**:
  1. In the course cards grid and list views, active assignments breakdown (`doneAssigns` / `totalAssigns`) and gaps count (`gapAssigns`) strictly filter out assignments where `isActivityHidden(a, settings?.hiddenAssignments)` is true, so hiding an unsubmitted assignment removes it immediately from the gaps count (`פערים` / `gaps`).
  2. The overall progress bar and percentage reflect completed tasks relative to active (non-hidden) tasks.
  3. The Course Detail View (`.course-detail-view`) and its detail grid (`.detail-grid`) contain all assignment cards, long file titles, and action buttons within the viewport without horizontal overflow, transitioning smoothly to a single-column layout below `960px`.
* **Verification**: Run Playwright suite `pnpm --filter extension test:e2e -- dashboard.spec.ts -g "TC-DASH-REHAUL-09"`.

---

### Category 4: Course Detail & Content View

#### TC-DET-01: Horizontal Topic / Section Pill Bar
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Browser Agent`
* **Description**: Course Detail header features a horizontal scrolling bar with pills ("All 🌐", "מבוא", "שבוע 1", etc.). Clicking a pill instantly filters sections to that topic.
* **Browser Agent Prompt / Action**:
  1. Navigate into a Course Detail view.
  2. Click a specific topic pill.
  3. Assert only that section is visible in the view.
  4. Click "All"; assert all sections return.

#### TC-DET-02: Expand / Collapse All Sections
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Browser Agent`
* **Description**: Clicking "פתח הכל" (Expand All) opens all section accordions; clicking "סגור הכל" (Collapse All) folds all sections.
* **Browser Agent Prompt / Action**:
  1. Click "פתח הכל"; verify all section chevrons point down and all file lists are visible.
  2. Click "סגור הכל"; verify all section bodies collapse.

#### TC-DET-03: Course Statistics Summary Banner
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Course Detail Assignments tab displays 3 key metrics: Course Average Grade, Submitted Count, and Pending Count.
* **Automated Test Flow**:
  1. Given 4 assignments (2 submitted with grades 80 and 100, 1 submitted unrated, 1 pending):
  2. Assert Average Grade = `90.0`.
  3. Assert Submitted Count = `3`.
  4. Assert Pending Count = `1`.

#### TC-DET-04: Section Materials & Attachments
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Moodle section items (PDFs, Word docs, Zoom links, announcements) are categorized with correct icons and metadata.
* **Browser Agent Prompt / Action**:
  1. Expand a section containing files.
  2. Verify file size (e.g. `2.4 MB`) and upload date are visible on file pills.

#### TC-DET-05: Course Detail "Hide All" Toggle & Dual File Actions
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that the Course Detail View provides a "הסתר את כל המטלות" / "בטל הסתרת הכל" (Hide All / Unhide All) button that bulk-toggles hidden status across all assignments in that course. In addition, each course file item displays both a green "פתח ↗" direct view button and an SVG "הורדה ↓" download button with the `download` HTML attribute.
* **Browser Agent Prompt / Action**:
  1. Navigate to Course Detail View.
  2. Click "הסתר את כל המטלות"; verify all assignments in this course are marked hidden.
  3. Click "בטל הסתרת הכל"; verify all assignments return to unhidden state.
  4. Inspect course files list; verify "פתח" is green and adjacent "הורדה" button is present.

---

### Category 5: Zoom Meetings & Live Sessions

#### TC-ZM-01: Zoom Module & Schedule Scraping
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Tests `zoomScraper.ts` parsing HTML descriptions and Moodle zoom module URLs, extracting meeting ID, passcode, join URL, and weekly recurring day/time.
* **Automated Test Flow**:
  1. Provide sample Moodle HTML with embedded Zoom link: `https://tau-ac-il.zoom.us/j/123456789?pwd=abc`.
  2. Call `extractZoomMeetings()`.
  3. Assert meeting object contains `meetingNumber: '123456789'`, `password: 'abc'`, and extracted weekly day.

#### TC-ZM-02: Active Meeting Detection (`● פעיל כעת`)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Compares current time against meeting schedule. If current time is within meeting start and end window, marks status as `'active'` with a pulsing green indicator (`● פעיל כעת` / `Live Now`). Future meetings prior to the scheduled start time are marked `'upcoming'` (`קרוב` / `Upcoming`) and past meetings are marked `'inactive'` (`הסתיים` / `Finished`). Normalizes Zoom LTI start times with respect to meeting timezones (`m.timezone` / UTC / `Asia/Jerusalem`) to prevent premature live activation caused by UTC vs local timezone mismatches (Issue #35).
* **Automated Test Flow**:
  1. Mock `Date.now()` to Monday 10:30.
  2. Test meeting scheduled for Monday 10:00 - 12:00 -> returns `'active'`.
  3. Test meeting scheduled for Monday 14:00 - 16:00 -> returns `'inactive'` or `'upcoming'`.
  4. Test Zoom LTI meeting returned with `startTime: "2026-11-03 10:00:00", timezone: "UTC"`:
     - At 08:00:00 UTC (10:00:00 Israel local time, 2 hours prior to class), verify meeting is NOT marked active.
     - At 10:00:00 UTC (12:00:00 Israel local time, on schedule), verify meeting is marked active.
* **Browser Agent Prompt / Action**:
  1. Navigate to dashboard or course with a live meeting.
  2. Verify the live meeting banner is displayed with prominent green highlight and "Join Now" button.

#### TC-ZM-03: Zoom Meeting Interest / Favorite Toggle
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Clicking the eye icon on a Zoom card toggles interest. Interested meetings appear on the main dashboard overview; non-interested meetings remain only in the course detail view.
* **Browser Agent Prompt / Action**:
  1. In Course Detail Zoom section, click the eye icon 👁️ to toggle interest.
  2. Navigate to Dashboard.
  3. Verify the meeting is pinned in the dashboard Zoom widget.

#### TC-ZM-04: One-Tap Join Zoom Meeting
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Browser Agent`
* **Description**: Clicking "הצטרף לזום" / "Join Zoom" launches the Zoom client or browser tab with the pre-authenticated join URL and password.
* **Browser Agent Prompt / Action**:
  1. Click "הצטרף לזום".
  2. Verify browser attempts to launch `zoommtg://` protocol or opens `tau-ac-il.zoom.us` join URL.

#### TC-ZM-05: Multi-Modal Zoom Link Extraction & Deduplication
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Validates extraction of genuine Zoom meeting links across multiple Moodle activity modalities: URL modules with direct Zoom links, Page modules (`modname === 'page'`) with embedded links in `c.content`, Label modules (`modname === 'label'`) and Section Summaries. Enforces strict `isZoomJoinUrl()` and `parseZoomUrl()` normalization (sanitizing meeting IDs containing spaces or dashes like "862 9509 2403" to canonical "86295092403" and direct `/j/` join URLs) to ensure only real, joinable meetings or webinars are stored in `meetings`, strictly rejecting generic portal roots (`tau-ac-il.zoom.us`, `zoom.us`), internal LTI endpoints (`applications.zoom.us`), and non-meeting URLs. Verifies that Moodle LTI modules are saved to `links` (with `linkKind: 'zoom'`) for opening the course Zoom page, but strictly prevents non-Zoom Moodle view URLs (`mod/lti/view.php`) from ever entering `meetings` as fake Zoom meetings with misleading "Join Zoom" buttons. Verifies that duplicate meeting entries within the same course are deterministically deduplicated.
* **Automated Test Flow**:
  1. Mock `core_course_get_contents` with a course containing: URL module (`zoom.us`), URL module with Hebrew keyword and Moodle URL, LTI module (`modname === 'lti'`), Label module with `<a href="...zoom.us...">`, Page module with `<a href="...zoom.us...">` in `contents[0].content`, and section summary with embedded link.
  2. Execute `runSync` with `enableScraping: false`.
  3. Assert all genuine Zoom meeting sources are detected, normalized (`https://tau-ac-il.zoom.us/j/...`), and populated with meetingNumber and password.
  4. Assert non-Zoom Moodle URLs are excluded from `result.meetings`, and LTI module is registered under `result.links` with `linkKind: 'zoom'`.
  5. Assert duplicate Zoom links across sections are collapsed into a single meeting record.

#### TC-ZM-06: Recurring Zoom Session Collapsing, Uncluttered Panel & Show-Hidden Toggle
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Validates that recurring weekly sessions of the same room/meetingNumber are collapsed into a single entry representing the nearest upcoming meeting (or the latest past meeting if none upcoming). Validates that the Dashboard and Course Detail Zoom panels render only visible meetings by default, preventing clutter when courses have 10+ recitation/lecture groups. Provides a toggle button ("הצג פגישות מוסתרות" / "Show hidden meetings") to expand hidden sessions with unhide actions, alongside modernized `.secondary-btn.btn-xs` buttons with `<EyeIcon size={12} />` and `<EyeOffIcon size={12} />` icons for bulk "הצג הכל" / "הסתר הכל" visibility toggling and drawer expansion without raw unicode camera emojis.
* **Automated Test Flow**:
  1. Call `collapseRecurringMeetings(meetings, referenceDate)` with 3 weekly instances of Lecture 01 (one past, two upcoming).
  2. Verify it collapses to the single nearest upcoming slot (`2026-10-16`).
  3. Verify past-only recurring sessions collapse to the latest past session (`2026-10-12`).
  4. Verify meetings without dates are preserved.
  5. Verify `parseAppConf` parses `window.__appConf__` JSON and regex configurations.
* **Browser Agent Prompt / Action**:
  1. In the Dashboard (`pnpm --filter extension run dev`), expand a course with multiple Zoom meetings.
  2. Verify that only visible meetings are rendered in the primary list without opacity clutter.
  3. Click "הסתר הכל" ("Hide all"); verify all meetings for that course are hidden and empty state "כל קישורי הזום מוסתרים עבור קורס זה" is displayed.
  4. Click "הצג פגישות מוסתרות"; verify hidden meetings expand in a dashed container.
  5. Click the eye icon on one meeting; verify it moves immediately to the visible list.
  6. Verify meetings in other courses remain unaffected.

#### TC-ZM-07: Moodle Native `mod_zoom` & LTI Pro Server-Rendered HTML Table Scraping
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Asserts that `scrapeZoomMeetingsWithToken` accurately fetches and parses Moodle native Zoom activities (`/mod/zoom/view.php?id=...`) and embedded Zoom LTI iframes. Extracts meeting IDs with arbitrary space/dash formatting (e.g. `840 9026 3132` -> `84090263132`), Hebrew session topics (e.g., `תרגול שלישי רביעי 17:00-18:00`), relative/recurring human-readable start times (`Tomorrow (Recurring) 7:05 AM`, `Thu, Nov 12 (Recurring) 4:00 AM`), and canonical direct join URLs (`https://tau-ac-il.zoom.us/j/...`).
* **Automated Test Flow**:
  1. Mock `/mod/zoom/view.php?id=301` returning an HTML table with 4 Hebrew recurring lecture and recitation sessions.
  2. Call `scrapeZoomMeetingsWithToken('mock-token', 301, 'https://moodle.tau.ac.il', 301, null, 'zoom')`.
  3. Verify all 4 meetings are parsed into structured `LtiZoomMeeting` objects with topics, normalized numeric IDs, and valid join URLs.

#### TC-ZM-08: Default Visible Zoom Links, Denylist Persistence & Extension Popup Filter Synchronization
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Asserts that all detected and future course Zoom meetings default to **visible** (`hiddenZoomMeetings: []`). When a user explicitly hides a meeting, its composite key or meeting identifier is stored in `hiddenZoomMeetings`. In the extension popup, active live sessions (`diffMinutes >= -15 && diffMinutes <= 120`) are strictly filtered using `!isZoomMeetingHidden()`, preventing hidden meetings from ever displaying in the popup or dashboard live banner.
* **Automated Test Flow**:
  1. Call `isZoomMeetingHidden(meeting, [], [])` and assert it returns `false` (default visible).
  2. Call `isZoomMeetingHidden(meeting, [getZoomMeetingKey(meeting)])` and assert it returns `true` (hidden).
  3. Verify normalization supports space-separated IDs (`840 9026 3132` vs `84090263132`), meeting URLs, and legacy `hidden_` prefixes.
  4. Verify recurring sessions collapse to active instance and that hidden active meetings are excluded from `activeMeetings` in popup and dashboard.
* **Browser Agent Prompt / Action**:
  1. Expand course Zoom section in Dashboard; verify all discovered Zoom links are marked with `<EyeIcon />` (visible by default).
  2. Click the eye icon to hide a Zoom link.
  3. Open extension popup during the active meeting window; verify the hidden meeting does NOT appear in the "Live Now" banner.
  4. Verify visible live meetings display with clean `<VideoIcon />` join buttons and zero unicode emojis.


---

### Category 6: Files Explorer & Document Downloader

#### TC-FILE-01: Aggregated Course Files Tree
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: The Files tab aggregates all documents across all tracked courses into collapsible course accordions, collapsed by default to prevent scroll fatigue.
* **Browser Agent Prompt / Action**:
  1. Open the Files screen (`/files` or Files tab).
  2. Verify courses are collapsed by default.
  3. Click a course accordion; verify its internal folders/sections expand.

#### TC-FILE-02: File Search by Keyword & Extension
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Keyword search in the Files screen filters across filename and course name (e.g. typing `.pdf` filters to PDF files; typing "הרצאה" filters to lecture slides).
* **Browser Agent Prompt / Action**:
  1. Type "סיכום" into the files search bar.
  2. Verify only matching documents remain visible.

#### TC-FILE-03: File-Type Badges & Size Formatting
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies visual badges for PDF (red), Word (blue), Excel (green), PowerPoint (orange), ZIP (purple), Code (gray), and human-readable file sizes (`512 KB`, `3.2 MB`).
* **Automated Test Flow**:
  1. Test size formatting: `1024` -> `'1 KB'`, `1048576` -> `'1.0 MB'`.
  2. Test extension extraction: `'homework.docx'` -> `'DOCX'`.

#### TC-FILE-04: Authenticated Download with WAF Bypass
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Downloads dispatched to `moodle.tau.ac.il` append `?token={wstoken}` and send browser-like `User-Agent` headers to prevent TAU Moodle firewall drops.
* **Automated Test Flow**:
  1. Mock Moodle file endpoint.
  2. Trigger file download via download service.
  3. Assert outgoing request includes `User-Agent: Mozilla/5.0...` and URL parameter `token=VALID_TOKEN`.

#### TC-FILE-05: Native Document Sharing Sheet / File Explorer Fallback (iOS & Legacy)
* **Platform Target**: `Mobile Only`
* **Modality**: `Automated & Browser Agent`
* **Description**: On Android (`C3` + `E8`), `MoodleFileRow` exposes **Open** and **Download** actions only (Share button removed), and tapping Download invokes Android's native `ACTION_CREATE_DOCUMENT` File Explorer (`saveFileWithSystemExplorerNative`); `expo-sharing` applies only to iOS or legacy/unsupported fallback paths (`TC-MOB-022`).
* **Browser Agent Prompt / Action**:
  1. Tap Download on any PDF card on iOS/legacy fallback (or Open on Android).
  2. Verify native file explorer (`ACTION_CREATE_DOCUMENT` on Android) or share/viewer sheet (`expo-sharing` on iOS/unsupported fallback) opens.

#### TC-FILE-06: Dual-Engine Buffer vs Legacy Download
* **Platform Target**: `Mobile Only`
* **Modality**: `Automated`
* **Description**: Tests `fileDownloadService.ts` dual-engine pipeline: attempts `fetch()` buffer write first; if buffer fails or times out, falls back to `FileSystemLegacy.downloadAsync`.
* **Automated Test Flow**:
  1. Mock primary buffer download throwing network error.
  2. Verify fallback to `downloadAsync` is executed seamlessly.

---

### Category 7: Grades & Academic Progress

#### TC-GRD-01: Grade Items Query & Parsing
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Calls `gradereport_user_get_grade_items`, parses grade tables, ignores empty/hidden items, and maps assignment IDs to grades.
* **Automated Test Flow**:
  1. Mock grade response with 3 graded homework items and 1 ungraded item.
  2. Call `getGradeItems(courseId)`.
  3. Assert 3 graded items are returned with numeric grades and `grade_max`.

#### TC-GRD-02: Graded Assignment Item Breakdown
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Displays individual graded tasks with their grade ratio (e.g. `95 / 100`) and percentage score (`95%`).
* **Browser Agent Prompt / Action**:
  1. Open Grades tab (`/grades`).
  2. Inspect graded items list. Verify points, max points, and percentages are formatted accurately.

#### TC-GRD-03: Course Average & Overall GPA Calculation
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Calculates the unweighted or weighted average of all graded assignments for each course, and computes overall GPA across all courses.
* **Automated Test Flow**:
  1. Course A has grades: 90/100 (90%) and 100/100 (100%) -> Average: 95.0.
  2. Course B has grades: 80/100 (80%) -> Average: 80.0.
  3. Assert Overall Average = `(95.0 + 80.0) / 2 = 87.5`.
* **Browser Agent Prompt / Action**:
  1. View Grades tab header.
  2. Assert "Overall Average" card displays `87.5`.

#### TC-GRD-04: Pedagogical Policy Filtering (Hidden, Locally Done, Pending Tasks)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that hidden assignments (auto-suppressed or student-hidden), assignments locally checked off as done without actual Moodle submission, and pending future tasks do not skew course averages or cumulative GPA.
* **Automated Test Flow**:
  1. Provide mock assignments: 1 graded (90/100), 1 hidden, 1 marked done locally with no Moodle submission, 1 future pending task, 1 submitted task awaiting grading.
  2. Invoke `calculateGradesSummary`.
  3. Assert only the graded assignment is included; overall GPA is `90.00`.

#### TC-GRD-05: Exclusion of Ungraded Overdue & Pending Tasks (Only Published Grades Included)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Confirms overdue unsubmitted tasks are NOT defaulted to zero; only assignments with an actual published grade in Moodle are displayed and included in calculation (an official 0 assigned in Moodle by the instructor is included).
* **Automated Test Flow**:
  1. Provide mock assignments: 1 graded (100/100), 1 overdue unsubmitted task without grade (deadline in past), 1 official zero in Moodle (0/100).
  2. Run `calculateGradesSummary`.
  3. Assert only the 2 tasks with published grades are calculated; course average and GPA are `50.00`.

#### TC-GRD-06: Administrative / Safety Course Exclusion & Bonus Activity Handling
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Confirms administrative and laboratory safety tutorial courses (`5800...`, `5900...`) are completely excluded from GPA calculations, and bonus items are listed without inflating the unweighted course average denominator.
* **Automated Test Flow**:
  1. Provide mock assignments for safety tutorial (code 58001001), regular course homework, and regular course bonus item.
  2. Run `calculateGradesSummary`.
  3. Assert safety course is excluded; bonus item appears in course list with badge but does not count in course group count.

#### TC-GRD-07: Empty Grades Placeholder State & Policy Notice
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Browser Agent`
* **Description**: If a student has no graded or overdue assignments, renders an encouraging empty state instead of broken NaN/0 values. Confirms the subtle policy notice banner (`.grades-calc-notice`) renders above the GPA card.
* **Browser Agent Prompt / Action**:
  1. Clear assignments table or mock zero grades.
  2. Navigate to Grades tab (`/grades`).
  3. Verify subtle policy notice banner is present and empty state is rendered cleanly.

---

### Category 8: Google Tasks Two-Way Sync Integration

#### TC-GT-01: Google OAuth 2.0 Authorization Flow & Cross-Browser Redirect Resolution
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Connects to Google OAuth 2.0 endpoint with `https://www.googleapis.com/auth/tasks` scope, returning an access token and expiry timestamp across Chrome, Firefox, and Mobile. In Firefox, automatically resolves redirect URI via RFC 8252 loopback `http://127.0.0.1/mozoauth2/<subdomain>` to avoid `redirect_uri_mismatch (Error 400)` and provides custom Client ID override and manual token fallback options.
* **Automated Test Flow**:
  1. Mock OAuth token response `{ access_token: 'G_TOKEN', expires_in: 3600 }`.
  2. Verify `getGoogleOAuthRedirectUrl()` returns `http://127.0.0.1/mozoauth2/<subdomain>` in Firefox environment instead of un-verifiable `*.extensions.allizom.org`.
  3. Call OAuth helper and assert token and expiry are saved in storage/SecureStore.
  4. Test manual token input fallback saving directly to storage.
* **Browser Agent Test Flow**:
  1. In Settings, open Google Tasks Advanced Settings accordion.
  2. Verify authorized redirect URI matches extension ID / Mozilla loopback address and copy button succeeds.
  3. Enter custom Client ID or manual access token and assert successful synchronization.

#### TC-GT-02: Automatic "Noodle" Task List Provisioning
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Queries user task lists via Google Tasks API; if a list named "Noodle" (or user-customized name) does not exist, creates it automatically.
* **Automated Test Flow**:
  1. Mock `GET /tasks/v1/users/@me/lists` returning empty array.
  2. Call `getOrCreateTaskList()`.
  3. Assert `POST /tasks/v1/users/@me/lists` was called with `{ title: 'Noodle' }`.

#### TC-GT-03: Assignment Mapping to Task Format
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Verifies task attributes created in Google Tasks:
  * **Title**: `[Course Nickname] Assignment Name`
  * **Due**: `YYYY-MM-DD` (ISO date formatted to RFC 3339)
  * **Notes**: Contains Moodle assignment description and stable ID tag.
* **Automated Test Flow**:
  1. Provide assignment: Course "אלגוריתמים", Name "מטלה 2", Due "2026-10-15T23:59:00Z".
  2. Run mapping logic.
  3. Assert Title = `'[אלגוריתמים] מטלה 2'`, Due = `'2026-10-15T00:00:00.000Z'`.

#### TC-GT-04: Idempotent Tag Injection (`Noodle:assignId`)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Sync engine tags task notes with `Noodle:assignId:{id}`. On subsequent syncs, existing tasks are updated rather than duplicated.
* **Automated Test Flow**:
  1. Mock existing task with `notes: 'Some notes... Noodle:assignId:999'`.
  2. Sync assignment with ID 999.
  3. Assert `PATCH` was called for existing task ID, and `POST` was NOT called.

#### TC-GT-05: Completed Task Deletion from Google Tasks
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: When an assignment is submitted in Moodle or manually marked as done (`completedAssignments`), the sync engine ensures it is deleted from Google Tasks (`DELETE /tasks/{id}`) and never synced as an active task. Also verifies that tasks marked completed inside Google Tasks are deleted on sync.
* **Automated Test Flow**:
  1. Mock Moodle assignment submitted, or in `completedAssignmentIds`.
  2. Mock existing Google task with `status: 'needsAction'`.
  3. Run `syncAssignmentsToGoogleTasks()`.
  4. Assert outgoing request calls `DELETE` for the existing task ID and no `POST` or `PATCH` is performed.

#### TC-GT-06: Hidden Task Exclusion & Google Tasks Deletion
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Verifies that assignments set as hidden (`hiddenAssignments`) are never synced to Google Tasks. If an existing task in Google Tasks belongs to a hidden assignment, it is immediately deleted (`DELETE /tasks/{id}`).
* **Automated Test Flow**:
  1. Mock active assignment added to `hiddenAssignmentIds`.
  2. Mock existing Google task matching the assignment.
  3. Run `syncAssignmentsToGoogleTasks()`.
  4. Assert `DELETE` is called for the existing task, and no new task is created for hidden assignments.

#### TC-GT-07: Manual Google Tasks Sync Trigger
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Clicking "סנכרן משימות כעת" (Sync Google Tasks Now) in Settings triggers an immediate sync and displays a feedback status (e.g. "Synced 8 tasks to Google Tasks").
* **Browser Agent Prompt / Action**:
  1. In Settings, expand Google Tasks section.
  2. Click "Sync Now".
  3. Verify status message updates with success count.

#### TC-GT-08: Assignments Without Deadline Sync Setting & Deletion Logic
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies the `syncWithoutDeadline` setting (default: `false` / off) in `GoogleTasksSyncOptions`.
  * **When `syncWithoutDeadline === false` (default)**: Assignments without an explicit deadline (`duedate === 0` or missing) are excluded from Google Tasks creation and updates. Furthermore, if a task matching an undated assignment already exists in Google Tasks, the sync engine cleans it up and deletes it (`DELETE /tasks/{id}`).
  * **When `syncWithoutDeadline === true`**: Assignments without deadlines are synced with the `due` date property omitted.
* **Automated Test Flow**:
  1. Provide mock assignments: Assignment A (due in 2 days), Assignment B (no deadline, `duedate: 0`).
  2. Run `syncAssignmentsToGoogleTasks()` with `syncWithoutDeadline: false`. Assert Task A is created, Task B is omitted.
  3. Mock an existing task for Assignment B in Google Tasks. Run sync with `syncWithoutDeadline: false`. Assert `DELETE` is called for Task B's ID.
  4. Run `syncAssignmentsToGoogleTasks()` with `syncWithoutDeadline: true`. Assert Task B is created without `due`.
* **Browser Agent Prompt / Action**:
  1. Open Settings -> Google Tasks.
  2. Verify the toggle "סנכרון מטלות ללא תאריך יעד ל-Google Tasks" / "Sync assignments without deadline to Google Tasks" defaults to OFF with descriptive explanation text.
  3. Enable the switch and trigger "Sync Now". Verify undated assignments populate Google Tasks.
  4. Disable the switch and trigger "Sync Now". Verify undated assignments are pruned from Google Tasks.

#### TC-GT-09: Persistent Auth, Silent Refresh & Unauthenticated Sync Alert
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies Google Tasks authentication persists across sessions, executes silent background token refresh without repeated user prompts, and warns the user when Google Tasks sync is enabled but unauthenticated.
* **Automated Test Flow**:
  1. Simulate Moodle logout; assert `googleAccessToken` and `googleTokenExpiry` are preserved in storage.
  2. Run background sync with expired token; verify silent refresh executes with `login_hint`.
  3. Simulate background sync authentication failure; assert `googleTasksAuthError` is written to storage and desktop notification is created.
* **Browser Agent Prompt / Action**:
  1. In Settings, enable Google Tasks sync without logging in.
  2. Verify red status badge "⚠️ Not connected — Authentication required" is visible.
  3. Navigate to Dashboard; verify warning banner "Google Tasks sync is enabled but not connected" is displayed with a "Connect Now ↗" button.
  4. Click "Connect Now ↗", authenticate, and verify status changes to "● Connected to Google Tasks" and the warning banner dismisses.

#### TC-GT-10: Graded & Automatic Completion Quiz Sync & Multi-Portal Deduplication
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Verifies that quizzes with recorded grades in the gradebook (`grade !== null`) or automatic completion criteria satisfied (`completion === 2` with `state === 1 || state === 2`) are recognized as completed/submitted, deleted from Google Tasks (`DELETE /tasks/{id}`), and never recreated as active tasks upon deletion. Also verifies that activities duplicated across multiple course portals (e.g. Lecture and Recitation portals in unified courses like Software 1) are deduplicated, prioritizing completed and graded entries.
* **Automated Test Flow**:
  1. Prepare a quiz with past deadline, empty attempts response, but a valid numeric grade in the gradebook.
  2. Run `syncAssignmentsToGoogleTasks` with an existing matching task in Google Tasks; assert `DELETE` is called.
  3. Run sync again with no existing task in Google Tasks; assert `POST` is NOT called (task is not re-added).
  4. Run sync with two duplicate sub-course portal entries (one submitted/graded, one unsubmitted); assert only one entry is evaluated and the graded version is recognized as done with 0 active tasks created.

---

### Category 9: Cross-Device Settings Sync (Moodle Calendar Private Storage)

#### TC-SYNC-01: Serialize Settings to Calendar Event
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Encodes user settings (tracked courses, nicknames, color map, urgency thresholds) into private Moodle Calendar event storage via `settingsSync.ts`.
* **Automated Test Flow**:
  1. Prepare local settings dictionary.
  2. Call `settingsSyncManager.saveToCalendar()`.
  3. Assert `core_calendar_create_calendar_events` is called with private event format.

#### TC-SYNC-02: Remote Settings Pull & LWW Merge
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Pulls the settings event from Moodle calendar. For each key, applies Last-Write-Wins (LWW) conflict resolution using timestamps.
* **Automated Test Flow**:
  1. Local setting `'coursesColorMap'` timestamp: `1000`.
  2. Remote setting `'coursesColorMap'` timestamp: `2000`.
  3. Call `syncSettings()`.
  4. Assert remote color map overwrites local color map.

#### TC-SYNC-03: Cross-Client Settings Reflection
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: A nickname changed in the Chrome or Firefox Extension automatically appears in the Mobile App (and vice versa) after the next sync cycle.
* **Browser Agent Prompt / Action**:
  1. Change a course nickname in the extension options page (in Chrome or Firefox).
  2. Trigger sync.
  3. Open mobile app / mobile web view.
  4. Trigger sync and verify updated nickname appears on mobile.

---

### Category 10: Backup & Restore (Configuration JSON)

#### TC-BCK-01: Export `TauTrackerConfig-v1` JSON
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Exports configuration matching `TauTrackerConfig-v1` schema, containing: `version: 1`, `trackedCourseIds`, `coursesColorMap`, `coursesCustomNames`, `theme`, `language`, and `googleTasks`.
* **Automated Test Flow**:
  1. Generate export payload.
  2. Validate payload matches JSON schema (contains all required fields, non-empty tracked IDs).

#### TC-BCK-02: Import & Validate Backup JSON
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Imports a `TauTrackerConfig-v1` file, validates structure, and merges settings. Rejects corrupt or incompatible JSON without crashing.
* **Automated Test Flow**:
  1. Attempt to import invalid JSON `{ foo: 'bar' }` -> rejects with validation error.
  2. Import valid JSON -> updates SQLite / storage successfully.
* **Browser Agent Prompt / Action**:
  1. In Settings, click "ייבוא הגדרות" (Import Settings).
  2. Select test config JSON.
  3. Verify success toast appears and colors/nicknames update immediately.

#### TC-BCK-03: Native Sharing Sheet Export
* **Platform Target**: `Mobile Only`
* **Modality**: `Browser Agent`
* **Description**: Tapping "ייצוא הגדרות" (Export Settings) on mobile creates a temporary file and presents the native iOS/Android sharing sheet.

#### TC-BCK-04: Native Document Picker Import
* **Platform Target**: `Mobile Only`
* **Modality**: `Browser Agent`
* **Description**: Tapping "ייבוא הגדרות" opens `expo-document-picker` filtering for `application/json`.

#### TC-BCK-05: Direct Browser File Download Export
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Browser Agent`
* **Description**: Tapping Export in the extension initiates a standard browser download of `noodle-config-YYYY-MM-DD.json` in both Chrome and Firefox.

---

### Category 11: Localization & Theming

#### TC-UI-01: Hebrew (RTL) vs English (LTR) Toggle
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Switching language flips text orientation, document direction (`dir="rtl"` vs `dir="ltr"`), and replaces all translation keys across Chrome, Firefox, and Mobile.
* **Browser Agent Prompt / Action**:
  1. In Settings, switch Language from עברית to English.
  2. Assert dashboard titles switch ("מטלות קרובות" -> "Upcoming Assignments").
  3. Assert layout flips to LTR.

#### TC-UI-02: Slate Dark vs Warm Cream Noodle Theme
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Browser Agent`
* **Description**: Toggling between **Dark Theme** (`#0f111a` slate background) and **Noodle Theme** (`#faf5eb` warm cream background) updates all component colors, borders, and text contrasts in Chrome, Firefox, and Mobile.
* **Browser Agent Prompt / Action**:
  1. In Settings, click "Noodle Theme" swatch.
  2. Verify background turns warm cream (`#faf5eb`) and cards turn off-white (`#ffffff`).
  3. Click "Dark Theme" swatch.
  4. Verify background turns dark slate (`#0f111a`).

#### TC-UI-03: Reactive Theme/Language Update (No Reload)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Browser Agent`
* **Description**: Confirms that theme and language updates are driven by reactive state (`PreferencesProvider` / React context) without requiring an app reload or alert prompt.

#### TC-UI-04: Custom Urgency Days Thresholds
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Setting custom thresholds (e.g. Green: 14 days, Yellow: 5 days) alters deadline color classification on the dashboard.
* **Automated Test Flow**:
  1. Update settings: `assignmentGreenDaysThreshold = 14`.
  2. Assignment due in 10 days classified as Yellow instead of Green.

#### TC-UI-05: Account Section Links & Elaborated About Page Experience
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Browser Agent`
* **Description**: Verifies that both the Account card (in Settings) and the About Tab present comprehensive developer information, external links, and interactive guidance:
  * **Account Section (Settings)**: Displays developer credits for **Yuval Mantin** and **Michael Kushnir**, official GitHub repository link (`https://github.com/duck-5/Noodle`), issue reporting link (`https://github.com/duck-5/Noodle/issues`), support email `noodle.d3v@gmail.com`, and Chrome Web Store review link (`https://chromewebstore.google.com/detail/noodle/nelflkccefbdpnaphjabcgkpakhdoope`).
  * **Elaborated About Tab**: Features brand hero banner, actionable quick-link cards, tour relaunch button, and 3 collapsible accordions (`<details className="about-accordion">`) detailing:
    1. Core Features & Cockpit Overview
    2. Pro Tips & Shortcuts (keyboard shortcuts `[←] [→] [Esc]`, 3-way theme toggle, search filters)
    3. Privacy & Architecture (100% client-side, zero analytics, direct REST/AJAX)
* **Browser Agent Prompt / Action**:
  1. Navigate to Settings and locate the Account card. Verify all links (GitHub, Issues, Email, Chrome Web Store) and credits for Yuval Mantin & Michael Kushnir are rendered and clickable.

#### TC-UI-06: Theme-by-Time Auto Switching (Noodle Day, Coffee Night)
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Confirms that configuring `theme: 'time'` switches dynamically between Noodle theme (daytime hours, e.g. 7:00–17:00) and Coffee theme (nighttime hours, e.g. 17:00–7:00).
* **Automated Test Flow**:
  1. Call `getEffectiveTheme({ theme: 'time', themeTimeDayStart: 7, themeTimeDayEnd: 17 })` at 12:00 -> returns `'noodle'`.
  2. Call `getEffectiveTheme({ theme: 'time', themeTimeDayStart: 7, themeTimeDayEnd: 17 })` at 21:00 -> returns `'coffee'`.
  3. Verify dynamic interval updates body classes in both Options dashboard and Extension Popup.

#### TC-UI-07: Prioritized Settings Hierarchy & Direct Manage Courses Access
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Browser Agent`
* **Description**: Validates that critical user configuration sections (General/Theme, Due Date Colors, Manage Courses, and Config Backup) are rendered at the top of the Settings page. Verifies clicking "Manage Courses" opens the modal dialog over Settings and saves preferences cleanly.
* **Browser Agent Action**:
  1. Navigate to Settings Tab.
  2. Verify Appearance, Due Date thresholds, Manage Tracked Courses, and Backup are the first sections visible.
  3. Click "Manage Courses" button; verify modal opens without navigating away from Settings.
  4. Edit custom course color and click "Save Tracking Options". Verify modal closes and stays on Settings.

#### TC-UI-08: Button Action Consistency & Default Cards and Calendar Views
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies consistent visual styling across buttons: "Go to Course" buttons on assignments and "Manage Courses" buttons feature the signature purple-orange Noodle gradient (`.btn-go-to-course`, `.manage-courses-trigger-btn`), and all "Submit" actions use primary CTA styling (`.action-submit-btn`). Verifies default courses view is `cards` and default calendar view is open (`true`).
  2. Navigate to the About tab.
  3. Verify the 5 action link cards render.
  4. Click each of the 3 accordion sections to verify they expand and collapse smoothly with localized content.

---

### Category 12: Background Synchronization & Notifications Engine

#### TC-BG-01: Recurring Background Sync Alarm / Task
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Verifies periodic sync registration:
  * Extension: `browser.alarms` alarm `'periodicSync'` registered for 5-minute intervals (verified in both Chromium and Firefox).
  * Mobile: `expo-background-fetch` registered with `expo-task-manager`.
* **Automated Test Flow**:
  1. Trigger alarm event `'periodicSync'`.
  2. Verify `performBackgroundSync()` is executed.

#### TC-BG-02: New Assignment Discovery Notification
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: During sync, any new assignment ID not present in the previous sync cache triggers a notification alert ("New Moodle Assignment: [Assignment Name]") only if it has an active deadline and is unsubmitted. Assignments with no deadline or already submitted do not produce notifications.
* **Automated Test Flow**:
  1. Previous cache: IDs `[1, 2]`. New sync: ID `3` (with active deadline, unsubmitted), ID `4` (no deadline), ID `5` (submitted).
  2. Verify notification helper called only for ID `3`.

#### TC-BG-03: 24-Hour and 1-Hour Deadline Alerts
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Sends an alert when an assignment deadline is between 23-24 hours away ("Due Tomorrow"), and another when it is between 0-1 hour away ("Due in 1 hour!"). Prevents duplicate notifications for the same interval.
* **Automated Test Flow**:
  1. Mock assignment due in 45 minutes.
  2. Run notification evaluation.
  3. Assert 1h alert dispatched and key `notified_1h_{id}` recorded in storage.
  4. Run evaluation again; assert alert is NOT redispatched.

#### TC-BG-04: Notification Permission Handshake
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Browser Agent`
* **Description**: Checks whether notifications permission is granted; if denied, displays a prompt in Settings allowing the user to request permission.

#### TC-BG-05: Toolbar Icon Badge Count
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/extension/src/background/serviceWorker.ts` (`updateActionBadge`)
* **Description**: Displays the live count of active, uncompleted, non-hidden assignments on the browser extension toolbar icon (`setBadgeText`, capped at `'99+'`), dynamically colors the badge background (`#ef4444` when <= 24h left, `#f59e0b` when <= 72h left, `#6366f1` otherwise), updates automatically on sync/storage/startup, and clears (`''`) when zero active tasks remain or on logout.

#### TC-BG-06: Smart Weighted Sync Progress Calculation & Monotonic State Progression
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Verifies the `SmartProgressCalculator` engine in `@tautracker/moodle-client` dynamically computes real progress percentages across the 6 synchronization stages, strictly prevents retrograde percentage jumps, and handles edge cases (zero tracked courses, zero activities) gracefully without getting stuck.
* **Automated Test Flow**:
  1. Instantiate `SmartProgressCalculator` with 2 courses and 2 activities.
  2. Advance through stages: init (0% -> 7%), mapping (7% -> 15%), global fetch (15% -> 28%), courses (28% -> 75%), activities (75% -> 95%), finalizing (95% -> 98%), and complete (100%).
  3. Assert progress percentages are strictly non-decreasing throughout all emissions.
  4. Instantiate calculator with 0 courses and 0 activities; assert progress reaches 100% without hanging.

---

### Category 13: Extension & Browser Engine Specific Tests

#### TC-EXT-01: Toolbar Popup Quick-Access View
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Browser Agent`
* **Description**: Clicking the toolbar icon opens `popup.html`: displays the top 5 urgent deadlines, a count badge, a "Sync Now" button, and an "Open Full Dashboard" link in both Chrome and Firefox.
* **Browser Agent Prompt / Action**:
  1. Open Extension Popup in Chrome / Firefox.
  2. Verify top 5 upcoming assignments are rendered with course color stripes.
  3. Click "Open Full Dashboard"; assert Options page tab opens.

#### TC-EXT-02: Collapsible Sidebar (240px to 72px)
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Browser Agent`
* **Description**: Clicking the sidebar toggle button collapses the navigation drawer from `240px` to `72px`, hiding text labels and showing only icons, saving the state in `browser.storage.local`.
* **Browser Agent Prompt / Action**:
  1. Click sidebar collapse toggle button in Chrome / Firefox.
  2. Verify CSS grid transition and width reduction.
  3. Reload tab; assert collapsed state persists.

#### TC-EXT-03: First-Time Interactive Spotlight Tour (`#49`)
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Browser Agent` & `Automated`
* **Automated Playwright Command**: `pnpm --filter extension test:e2e e2e/dashboard.spec.ts -g "TC-EXT-03"`
* **Description**: For a fresh installation without `hasSeenTour` (or when relaunched from `.sidebar-tour-btn` / About `.card-accent-tour`), renders the non-blocking 7-step personalized Spotlight Tour (`.tour-spotlight-card`) with SVG icon badges and zero unicode emojis in both Chrome and Firefox:
  1. **Step 1 (Upcoming To-Do Queue)**: Highlights `.queue-card.tour-highlight`.
  2. **Step 2 (Catch-Up Recordings)**: Highlights `.catchup-queue-card.tour-highlight` (or `.nav-item-recordings.tour-highlight` when Panopto is disabled).
  3. **Step 3 (Global Instant Search)**: Highlights `.header-search-trigger.tour-highlight`.
  4. **Step 4 (Courses & Assignments Hub)**: Automatically switches to `assignments`, highlighting `.tab-assignments .filter-bar.tour-highlight` without opening `.manage-courses-modal`.
  5. **Step 5 (Grades & GPA Tracker)**: Automatically switches to `grades`, highlighting `.tab-grades .stat-card.tour-highlight`.
  6. **Step 6 (Header Sync)**: Highlights `.header-sync-btn.tour-highlight`.
  7. **Step 7 (Local Folder Sync, Google Tasks & Settings)**: Automatically switches to `settings`, highlighting `.google-tasks-section.tour-highlight` and `.local-fs-section.tour-highlight`. Finishing returns the user cleanly to Dashboard.


#### TC-EXT-04: Options Dashboard React Hook Invariant Parity
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated`
* **Description**: Verifies that all React hooks (`useState`, `useEffect`, `useMemo`) in `apps/extension/src/options/App.tsx` execute unconditionally at top level across all onboarding states (loading, onboarding step 1 credentials, step 2 course selection, and step 3 dashboard view). Prevents runtime React error #310 ("Rendered more hooks than during the previous render") during state transitions.
* **Automated Runner**: `pnpm --filter extension run lint` (ESLint `react-hooks/rules-of-hooks`), `pnpm --filter extension run build`, and `pnpm test:devtools`.

#### TC-EXT-05: Sidebar Store Version Checker & Update Banner
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Automated Commands**:
  - `pnpm --filter extension test -- versionChecker.test.ts` (unit tests for Chrome Web Store HTML/CRX and Firefox AMO API/HTML parsing, cache invalidation on `manifest.version` change, and semver comparison)
  - `pnpm --filter extension test:e2e e2e/dashboard.spec.ts -g "TC-EXT-05"`
* **Description**: Checks the relevant browser extension store (Chrome Web Store for Chromium builds, Firefox AMO API/listing for Firefox builds) and displays `.sidebar-update-banner` above `.sidebar-footer` when `latestVersion > manifest.version`, collapsing into a compact `.sidebar-update-compact` icon link when sidebar is collapsed and persisting dismissal (`dismissedUpdateVersion`) per version.

#### TC-EXT-BRW-01: Manifest Build Transformation Parity
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated`
* **Description**: Tests that running `pnpm --filter extension run build:chrome` generates a valid Manifest V3 containing `"background": { "service_worker": ... }` in `dist/`, while `pnpm --filter extension run build:firefox` generates a valid Manifest V3 containing `"background": { "scripts": ... }` and `"browser_specific_settings": { "gecko": { "id": "noodle@tau", ... } }` in `dist-firefox/`. Ensures strict build output isolation between browsers.
* **Automated Test Flow**:
  1. Execute `pnpm --filter extension run build:chrome`.
  2. Parse output `dist/manifest.json`; assert `background.service_worker` exists and `background.scripts` is undefined.
  3. Execute `pnpm --filter extension run build:firefox`.
  4. Parse output `dist-firefox/manifest.json`; assert `background.scripts` is an array and `browser_specific_settings.gecko.id` equals `"noodle@tau"`.
  5. Assert that `dist/manifest.json` remains completely unmodified and preserved with `background.service_worker`.
  6. Assert that `manifest.key` is preserved in `dist/manifest.json` for static local developer OAuth redirect resolution, and stripped from `dist-firefox/manifest.json` as well as release zip packaging (`scripts/build-releases.py`, `.github/workflows/release-extension.yml`) for store upload compliance.
  7. Execute `node --test scripts/verify-release.test.mjs` to verify `v*` tag matching against `apps/extension/src/manifest.json` + `apps/extension/package.json` and `CHANGELOG.md` release-note extraction.

#### TC-EXT-BRW-02: OAuth Redirect URI Resolution Parity
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Verifies that Google OAuth redirect URL resolution adapts to the runtime browser:
  * On Chromium: Uses `https://<extension-id>.chromiumapp.org/`.
  * On Firefox: Uses `browser.identity.getRedirectURL()` resolving to `https://<extension-id>.extensions.allizom.org/`.
* **Automated Test Flow**:
  1. Mock `browser.identity.getRedirectURL` in Firefox test context.
  2. Assert `getLaunchWebAuthFlowToken` uses the Firefox-generated redirect URL.
  3. Verify OAuth token exchange succeeds in both browser runtimes.

#### TC-EXT-BRW-03: Gecko Protocol Interception Parity
* **Platform Target**: `Extension (Firefox Specific)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Tests that Firefox's Gecko engine properly catches `webRequest.onBeforeRedirect` for `moodlemobile://` protocol hops without triggering Firefox's native "Choose application to open moodlemobile" OS modal.
* **Browser Agent Prompt / Action**:
  1. Run `pnpm --filter extension run dev:firefox`.
  2. Trigger login in Firefox.
  3. Verify the token is captured cleanly from the redirect URL without external application prompt blockers.

#### TC-EXT-BRW-04: Firefox Total Cookie Protection Logout
* **Platform Target**: `Extension (Firefox Specific)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Under Firefox Total Cookie Protection (dFPI / First-Party Isolation), cookies partitioned under `moodle.tau.ac.il` and `nidp.tau.ac.il` are completely cleared across all containers/stores on logout.
* **Browser Agent Prompt / Action**:
  1. Log into Noodle in Firefox.
  2. Open Firefox Storage Inspector (`about:debugging` console).
  3. Click Logout in Noodle.
  4. Confirm all cookies across all containers for `moodle.tau.ac.il` and `nidp.tau.ac.il` are deleted.

#### TC-EXT-BRW-05: MV3 Ephemeral Service Worker Lifecycle
* **Platform Target**: `Extension (Chromium Specific)`
* **Modality**: `Automated`
* **Description**: In Chromium, MV3 Service Workers terminate after 30 seconds of inactivity. Verifies that when Chrome wakes the service worker via `chrome.alarms.onAlarm`, the worker:
  1. Restores token and settings from `chrome.storage.local`.
  2. Does not rely on in-memory variables.
  3. Reconstructs alarm schedules without resetting the 5-minute interval timer.
* **Automated Test Flow**:
  1. Simulate service worker process termination (clear in-memory module scope).
  2. Fire `periodicSync` alarm.

#### TC-EXT-BRW-06: MV3 Dormant Service Worker Message Wake-Up & Channel Preservation
* **Platform Target**: `Extension (Chromium Specific)`
* **Modality**: `Automated`
* **Description**: Verifies that when the MV3 Service Worker is stopped/terminated in Chromium, sending a message (`chrome.runtime.sendMessage({ type: 'SYNC_NOW' })`) from an Options or Popup page:
  1. Triggers Chrome's native event router to restart the Service Worker.
  2. Binds immediately to top-level synchronous `chrome.runtime.onMessage` listeners.
  3. Returns `true` synchronously to preserve the one-time messaging port for asynchronous `sendResponse`.
  4. Returns structured results or errors rather than throwing `Could not establish connection. Receiving end does not exist`.
* **Automated Test Flow**:
  1. Launch Chromium with extension, load Options page.
  2. Close/stop the Service Worker target via Chrome DevTools Protocol (`Target.closeTarget`).
  3. Dispatch `SYNC_NOW` from the Options page.
  4. Assert the Service Worker restarts cleanly, processes the message, and returns the response without connection errors.

#### TC-EXT-DEVTOOLS-01: Chrome DevTools Service Worker & Options Log Stream
* **Platform Target**: `Extension (Chromium Specific)`
* **Modality**: `Automated & Browser Agent`
* **Test Runner**: `pnpm test:devtools` (`apps/extension/e2e/sync-devtools.spec.ts`)
* **Description**: Verifies that agents and developers can autonomously load the unpacked extension in Chromium, hook into Chrome DevTools console and network streams across both the Options Page and Background Service Worker, trigger synchronization, and inspect diagnostic logs. Tests token absence handling and token expiry recovery flows, ensuring error pipelines, scraper fallbacks, and UI toast messages stream cleanly.
* **Automated Test Flow**:
  1. Launch Chromium with `--load-extension=dist` and connect to the Service Worker.
  2. Attach console wrappers and fetch interceptors to the Service Worker.
  3. Send `SYNC_NOW` without credentials -> assert Service Worker logs unauthenticated skip and returns `{ success: false, error: 'Not authenticated with Moodle' }`.
  4. Seed state with test token (or expired/invalid token), open `options.html`, click "Sync Now" button.
  5. Assert Moodle API request and error responses are captured, scraper fallbacks log diagnostics, and session expiration triggers desktop notification.

#### TC-EXT-DEVTOOLS-02: Full Sync Pipeline DevTools Network & UI Validation
* **Platform Target**: `Extension (Chromium Specific)`
* **Modality**: `Automated & Browser Agent`
* **Test Runner**: `pnpm test:devtools` (`apps/extension/e2e/sync-devtools.spec.ts`)
* **Description**: Validates the complete end-to-end sync lifecycle under DevTools inspection against a mocked Moodle environment (`0368-1001-01 מבוא למדעי המחשב` and `0368-2158-01 מבני נתונים`). Intercepts and validates REST API functions (`core_webservice_get_site_info`, `core_enrol_get_users_courses`, `mod_assign_get_assignments`, `core_course_get_contents`, `gradereport_user_get_grade_items`, `mod_assign_get_submission_status`, `mod_lti_get_tool_launch_data`) and Zoom LTI endpoints (`applications.zoom.us/lti/rich`, `/meeting/upComing`), streams Service Worker milestones, verifies assignment cards persist and render in the DOM, and captures dashboard/course screenshots (`main-dashboard.png`, `courses-tab-view.png`, `course-9999-detail.png`, `course-9998-detail.png`).

#### TC-EXT-PROMO-01: High-Resolution Webstore & Website Promotional Asset Suite Generation
* **Platform Target**: `Extension (Chrome & Webstore) & Website`
* **Modality**: `Automated & Visual Verification`
* **Test Runner**: `node apps/extension/scripts/generate-promo-assets.mjs`
* **Description**: Renders and exports high-DPI marketing and web showcase assets at Retina 2× resolution: 8 full 2560×1600 carousel slides (Cockpit Dashboard, Assignments Hub, Course Materials & Zoom Hub, Manage Courses, Late-Night Themes, Split Calendar, Academic GPA Tracker, Two-Way Google Tasks Sync), a 2800×1120 marquee banner, an 880×560 clean non-industrial small promo tile, and bilingual Toolbar Popup captures (`toolbar-popup.png`, `toolbar-popup-he.png`), enforcing `#E07A5F`/`#A0613E` warm pastel palette and zero institutional affiliation mentions.

#### TC-WEB-001: Official Website Showcase & Responsive Feature Explorer
* **Platform Target**: `Website (noodle.mantin.dev)`
* **Modality**: `Automated & Browser Agent`
* **Description**: Validates that the official landing site renders the 6-tab Hero Mockup Frame with authentic 2880×1900 high-resolution desktop application captures (`main-dashboard.png`, `calendar-view.png`, `grades-page.png`, `course-9999-detail.png`, `dashboard-coffee-theme.png`, `settings-page.png`), the 6-tab interactive Feature Explorer (`#features`), deep-link hash navigation (`#sync`, `#calendar`, `#grades`, `#zoom`), responsive mobile styling with clean navigation bar, zero duplicate HTML IDs, and zero emojis.
* **Automated Runner Command**: `python3 -c "import html.parser; ..."` & `curl -sI https://noodle.mantin.dev`

---

### Category 14: Mobile-Exclusive Features

#### TC-MOB-01: Animated Splash & Brand Launch Screen
* **Platform Target**: `Mobile Only`
* **Modality**: `Browser Agent`
* **Description**: On mobile app startup, displays the Noodle branded splash icon on a `#FAF5EB` cream canvas, smoothly animating out once preferences and fonts load.

#### TC-MOB-02: Offline SQLite Cache Rendering
* **Platform Target**: `Mobile Only`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: When device is offline (airplane mode), the mobile app renders all cached courses, assignments, files, and zoom links from SQLite without infinite loading spinners or crash screens.
* **Automated Test Flow**:
  1. Populate SQLite `assignments` table.
  2. Mock network offline (`fetch` throws network error).
  3. Load dashboard screen; assert assignments render from SQLite.

---

### Category 15: Edge Cases, Failure Modes & Stress Scenarios

#### TC-EDGE-01: Token Expiration During Active Sync
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: If the Moodle token expires midway through fetching course sections (e.g. course 5 of 10), the sync engine catches the error, halts cleanly, and alerts the user to re-authenticate without corrupting cached data across all three targets.

#### TC-EDGE-02: Corrupted / Malformed Course Metadata
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: If a Moodle course has an empty shortname, missing ID number, or irregular non-standard naming format, `courseParser.ts` falls back gracefully to semester `'Other'` and preserves the course.

#### TC-EDGE-03: High Course Volume Stress (30+ Courses)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated` & `Browser Agent`
* **Description**: Simulates a student enrolled in 30+ historical courses with 200+ assignments and 500+ files.
* **Verification Criteria**:
  * Dashboard load time < 500ms in Chrome, Firefox, and Mobile.
  * Memory usage remains stable.
  * Lists render smoothly using virtualization (`FlatList` on mobile / windowed DOM rendering).

---

### Category 16: Moodle Client Modular Fallback Architecture

#### TC-FALLBACK-01: Primary REST Strategy Execution
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: When the Moodle Mobile Web Service is online and enabled, `MoodleClient` resolves requests via `RestMoodleStrategy` immediately without triggering secondary fallbacks.
* **Automated Test Flow**:
  1. Initialize `MoodleClient` with valid REST token and mock strategies.
  2. Execute `client.getSiteInfo()`.
  3. Assert `RestMoodleStrategy.getSiteInfo` is called once and `AjaxMoodleStrategy` is not called.

#### TC-FALLBACK-02: REST Failure to AJAX Fallback
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: When the REST endpoint throws `accessexception` (Access control exception) due to server-side mobile plugin restrictions, `MoodleClient` logs the warning in dev mode and successfully delegates to `AjaxMoodleStrategy`.
* **Automated Test Flow**:
  1. Mock `RestMoodleStrategy.getEnrolledCourses` rejecting with `MoodleApiError('accessexception')`.
  2. Mock `AjaxMoodleStrategy.getEnrolledCourses` resolving with valid enrolled courses.
  3. Call `client.getEnrolledCourses(userId)`.
  4. Assert result matches expected courses and both strategies were attempted in sequence.

#### TC-FALLBACK-03: AJAX Unsupported Operation to Scraper Fallback
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: When an operation (such as `getCourseContents`) is not exposed over AJAX in Moodle core, `AjaxMoodleStrategy` throws `UnsupportedStrategyError`, immediately falling back to `ScraperMoodleStrategy` without logging a failure.
* **Automated Test Flow**:
  1. Mock `RestMoodleStrategy.getCourseContents` rejecting with `accessexception`.
  2. Mock `AjaxMoodleStrategy.getCourseContents` rejecting with `UnsupportedStrategyError`.
  3. Mock `ScraperMoodleStrategy.getCourseContents` resolving with parsed course sections.
  4. Call `client.getCourseContents(courseId)`.
  5. Assert result matches parsed sections from Scraper strategy.

#### TC-FALLBACK-04: Aggregate Error on Complete Strategy Failure
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: When all strategies in the fallback chain fail, `MoodleClient` throws an error detailing the failure message of each strategy.
* **Automated Test Flow**:
  1. Mock REST, AJAX, and Scraper rejecting on an operation.
  2. Call the operation.
  3. Assert promise rejects with an error matching `All strategies failed for <operation>`.

#### TC-FALLBACK-05: 1-Hour Circuit Breaker on REST Strategy
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: When `RestMoodleStrategy` receives an `accessexception` (`חריגת בקרת גישה`) or `servicenotavailable` response from Moodle (indicating that the university has disabled the mobile web service or plugin), it enters a 1-hour cooldown window. During this cooldown, subsequent API calls bypass REST immediately without making network calls to avoid latency and console error noise.
* **Automated Test Flow**:
  1. Invoke `RestMoodleStrategy.getSiteInfo()` where Moodle returns `errorcode: 'accessexception'`.
  2. Assert `RestMoodleStrategy.isCoolingDown()` is `true`.
  3. Invoke subsequent API call; assert REST call is rejected immediately with cooldown error and zero fetch requests are dispatched.

#### TC-FALLBACK-06: Static AJAX Operation Support Filtering
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Statically identifies operations not supported by Moodle's internal AJAX endpoint (`/lib/ajax/service.php`). When `isOperationSupported(operationName)` returns `false`, `fallbackRunner` skips `AjaxMoodleStrategy` immediately without throwing errors or creating console log spam.
* **Automated Test Flow**:
  1. Initialize `AjaxMoodleStrategy`.
  2. Assert `isOperationSupported('getEnrolledCourses')` is `true`.
  3. Assert `isOperationSupported('getSiteInfo')`, `isOperationSupported('getAssignments')`, and `isOperationSupported('getCourseContents')` return `false`.

#### TC-FALLBACK-07: Multi-Page Course Scraping & Resilient Regex/JSON Parsing
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Tests `ScraperMoodleStrategy.getEnrolledCourses()` querying multiple Moodle pages (`/my/courses.php`, `/user/profile.php`, `/my/`) using `Promise.allSettled`. Verifies extraction from HTML card attributes (`data-course-id`), links (`/course/view.php?id=`), and embedded JSON scripts (`"courses": [...]`), properly parsing TAU course numbers (`0368111801`).
* **Automated Test Flow**:
  1. Mock responses for `/my/courses.php` (containing card markup with `data-course-id`), `/user/profile.php` (containing standard links and inline JSON script), and `/my/`.
  2. Call `ScraperMoodleStrategy.getEnrolledCourses(userId)`.
  3. Assert all enrolled courses are extracted, deduplicated, and contain correct `id`, `fullname`, `shortname`, and `idnumber`.

#### TC-FALLBACK-08: Multi-Year Academic Archive Course Discovery
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Tests `ScraperMoodleStrategy.getEnrolledCourses()` and `AjaxMoodleStrategy.getEnrolledCourses()` discovering and scraping courses across the active semester and past academic archive years (e.g. `/2025/`, `/2024/`). Verifies that courses returned are tagged with their respective academic `year` and `instanceUrl`, and registered into the client's year mapping table.
* **Automated Test Flow**:
  1. Mock root Moodle overview returning 0 courses (typical before new academic year starts).
  2. Mock `/2025/grade/report/overview/index.php` returning past year courses.
  3. Call `ScraperMoodleStrategy.getEnrolledCourses(userId)`.
  4. Assert courses from `/2025/` are parsed, deduplicated, and contain `year: '2025'` and `instanceUrl: 'https://moodle.tau.ac.il/2025'`.

#### TC-FALLBACK-09: Year-Aware Endpoint Routing for Sections & Deep Links
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Verifies that requests for course contents (`getCourseContents`), assignments (`getAssignments`), submission status (`getSubmissionStatus`), and grade items (`getGradeItems`) for courses belonging to past academic years are routed to the corresponding year instance URL (e.g., `https://moodle.tau.ac.il/2025/course/view.php?id=...`). Also verifies that module URLs and resource download URLs preserve the year prefix.
* **Automated Test Flow**:
  1. Configure course `301` mapped to year `2025`.
  2. Call `getCourseContents(301)`.
  3. Verify fetch request is routed to `https://moodle.tau.ac.il/2025/course/view.php?id=301`.
  4. Assert module URLs and resource file URLs include `/2025/`.

#### TC-FALLBACK-10: (Reserved for Future Regex Extensions)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Placeholder for future regex fallback coverage.

#### TC-FALLBACK-11: SSO Re-Auth Trigger on Manual Login Form Detection
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Verifies that when the scraper encounters a page containing an SSO manual login form (`<input type="text" name="Ecom_User_ID" />`), it aborts parsing and throws an `AUTH_SESSION_EXPIRED` error to trigger re-authentication.

#### TC-FALLBACK-12: Data-Course-Id Extraction with Nested Span Course Names
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Tests `parseCoursesFromHtml` extracting from Moodle 4.x dashboard cards where `data-course-id` is on a container div, and the course name is nested inside child elements like `<span class="multiline">`, rather than as a direct `aria-label` attribute on the container itself.

#### TC-FALLBACK-13: Course Parsing from Grade Overview Index PHP Links
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Tests the scraper's ability to extract course IDs and names from links pointing to `/grade/report/overview/index.php?id=...`, which is the primary link type generated on the Moodle grade overview page.

#### TC-FALLBACK-14: Aria-Label Attribute Ordering Resiliency
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Tests that regex parsing of `data-course-id` correctly extracts the course name regardless of whether `aria-label` or `title` appears before or after the `data-course-id` attribute on the same HTML tag.

#### TC-FALLBACK-15: HTML Scraper Execution on Pages without View PHP Links
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Description**: Validates that even if a year-specific archive page has no standard `/course/view.php` links (for instance, a grade overview page that only lists grades), the scraper correctly assigns the academic year based on the URL context (`detectedYear = yearContext`) and caches the courses under the correct sub-instance mapping.

#### TC-FALLBACK-16: Automatic Silent Token Renewal via Scraper on REST invalidtoken
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated & Sandbox`
* **Description**: Verifies that when `RestMoodleStrategy` fails with an `invalidtoken` or `accessexception` Moodle error code, `fallbackRunner.ts` automatically attempts silent token regeneration via `ScraperMoodleStrategy.getMobileToken()`. It issues an authenticated POST to `/user/managetoken.php` with `action=resetwstoken`, parses the new token from `#copytoclipboardtoken`, synchronizes it across all strategies via `setToken()`, resets the REST cooldown, and retries the REST call without requiring the user to re-enter credentials or log in again.

#### TC-FALLBACK-18: Scraper Strategy Gated by enableScraping Configuration
* **Platform Target**: All (Mobile + Chrome + Firefox)
* **Modality**: Automated & Sandbox
* **Test Runner**: pnpm --filter @tautracker/moodle-client test fallbackStrategies.test.ts
* **Description**: Asserts that MoodleClient strictly excludes ScraperMoodleStrategy from its active strategy array by default and whenever enableScraping: false is configured. Validates that ScraperMoodleStrategy is only appended to the fallback list when enableScraping: true is explicitly provided, ensuring pure API operation and zero HTML scraping requests when the feature is turned off.

#### TC-FALLBACK-17: Direct Course-Page Assignment Discovery Across Multi-Year Archives
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated & Sandbox`
* **Description**: Verifies that `ScraperMoodleStrategy.getAssignments()` discovers assignments directly by scraping individual course pages (`/course/view.php?id=X`) across all active and archive years registered in `courseYearMap`. Asserts that anchor tags pointing to `/mod/assign/view.php?id=(\d+)` and their assignment titles are correctly extracted, bypassing the Moodle Calendar and successfully discovering past or unlisted course assignments.

#### TC-FALLBACK-19: `MoodleApiError` Extraction to `errors.ts` & Zero Require-Cycle Strategy Imports (E11)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Target Components**: `packages/moodle-client/src/errors.ts`, `packages/moodle-client/src/moodleApi.ts`, `packages/moodle-client/src/strategies/{types,ajaxStrategy,restStrategy,scraperStrategy,fallbackRunner}.ts`, `packages/moodle-client/__tests__/fallbackStrategies.test.ts`
* **Description**: Verifies that `MoodleApiError` is isolated in `packages/moodle-client/src/errors.ts` (and re-exported by `moodleApi.ts`), while `strategies/*.ts` import `MoodleApiError` from `../errors.js` and use `import type` for `moodleApi.js` types so compiled `dist/strategies/*.js` modules have zero runtime imports of `moodleApi.js`, zero circular dependency cycles across `dist/**/*.js`, and preserved `instanceof MoodleApiError` checks for Metro/Hermes.
* **Verification**: `pnpm run build:moodle-client && pnpm --filter @tautracker/moodle-client test -- fallbackStrategies.test.ts` (`TC-FALLBACK-19`).

#### TC-EXT-LIVE-01: Real Credentials Live E2E Authentication & Pure API Sync Verification
* **Platform Target**: `Extension (Chromium Specific)`
* **Modality**: `Automated & Real Network (Live Credentials)`
* **Test Runner**: `pnpm --filter extension exec playwright test e2e/live-extension.spec.ts`
* **Description**: End-to-end live testing with real student credentials (`moodle_test_credentials.env`) against Tel Aviv University's live SSO server and Moodle platform:
  - Authenticates through TAU SSO (`nidp.tau.ac.il`), following SAML challenge responses.
  - Successfully navigates onboarding and course selection, persisting tracked courses.
  - Verifies that the legacy Web Scraping toggle (`#scraping-enabled-toggle`) is removed from the Settings page (`count === 0`).
  - Executes pure API sync, verifying zero `[ScraperStrategy]` log entries, confirms `scrapingEnabled` remains falsy in `chrome.storage.sync`, and captures validation screenshots (`live-settings.png`, `live-dashboard-after-sync.png`).

---

### Category 15: Panopto Lecture & Recitation Tracking (#13)

#### TC-PAN-01: Panopto URL, Folder UUID & Delivery ID Extraction
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Test Runner**: `pnpm --filter @tautracker/moodle-client test panopto.test.ts`
* **Description**: Validates `isPanoptoUrl`, `extractPanoptoFolderId`, and `extractPanoptoDeliveryId` across standard and URL-encoded Panopto links (`Sessions/List.aspx#folderID="UUID"`, `?folderID=UUID`, `Viewer.aspx?id=UUID`, `Embed.aspx?id=UUID`, and raw UUID strings).

#### TC-PAN-02: Course Page & Block HTML Panopto Discovery
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Test Runner**: `pnpm --filter @tautracker/moodle-client test panopto.test.ts`
* **Description**: Verifies `extractPanoptoFromCourseHtml` extracts folder UUIDs and individual session delivery IDs from Moodle course HTML, including the `block_panopto` side block, section summaries, and embedded anchor links, while deduplicating repeated IDs.

#### TC-PAN-03: Garbage Title Filtering & Session ID Deduplication
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Test Runner**: `pnpm --filter @tautracker/moodle-client test panopto.test.ts`
* **Description**: Verifies `isValidPanoptoRecording`, `classifyRecordingType`, and `filterAndDeduplicateRecordings`:
  1. Rejects titles shorter than 5 characters (unless containing Hebrew letters with >= 3 characters), titles containing no alphabetical/Hebrew characters or formatted dates (numeric/punctuation garbage), and accidental short clips (`durationSeconds < 60`).
  2. Classifies recordings into `Lecture` or `Recitation` using configured/Moodle staff host matching and Hebrew (`הרצאה`, `תרגול`, `תרגיל`) / English (`lecture`, `recitation`, `tirgul`, `tutorial`) keywords.
  3. Deduplicates recordings strictly by Panopto session/delivery ID (`DeliveryID` / `ViewerUrl` ID), enriching missing metadata (`publishedDate`, `host`, `folderId`, `durationSeconds`) across sources while preserving all distinct weekly recurring Zoom sessions sharing the same meeting title (e.g. `"תרגול שלישי רביעי 17:00-18:00"`) and multi-TA uploads across dates.

#### TC-PAN-04: Recording-to-Course-Section Matching & Fallback Grouping
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Test Runner**: `pnpm --filter @tautracker/moodle-client test panopto.test.ts`
* **Description**: Verifies `matchRecordingToSection` matches Panopto recordings to existing Moodle course sections by lecture/recitation/week number (e.g., `הרצאה 1` -> `שבוע 1 - מבוא וסיבוכיות`) or title keyword overlap, and falls back to `'הקלטות פנופטו'` when no section matches.

#### TC-PAN-05: CourseDetailView, Dashboard & Popup Panopto Rendering, Watched Toggle & Manual Folder Override
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Description**: Verifies the end-to-end UI integration of Panopto recordings in the extension:
  1. In **Settings**, enabling `#panopto-enabled-toggle` sets `panoptoEnabled: true`. Manual folder URL/UUID overrides in both the **Manage Courses** modal (`CoursesConfigTable`) and `CourseDetailView` are guarded by the `showPanoptoFolderOverride` toggle (default: false), remaining hidden from non-technical students unless explicitly toggled on in Settings.
  2. In **Dashboard ("My Tracked Courses")**, each course card (Cards mode) and row (List mode) displays breakdown completion and gap badges for `Assignments (x/y) [z gaps]`, `Lectures (x/y) [z gaps]`, and `Recitations (x/y) [z gaps]`, accompanied by an overall combined progress bar (`x/y (z%)`).
  3. In **Dashboard Hero Action Strip**, when `panoptoEnabled` is true, a **Lectures & Recitations to Catch Up** panel (`.catchup-queue-card`) appears in a balanced 3-column layout alongside the Spotlight card and Upcoming To-Do queue, listing up to 5 unwatched recordings ordered from oldest to newest with 1-click mark-as-watched (`✓`) and direct watch links.
  4. In **CourseDetailView**, recordings appear grouped inside dedicated localized **Lectures (`הרצאות`)** and **Recitations (`תרגולים`)** sections with direct `Panopto ↗` (`פנופטו ↗`) links to the course's Panopto folder page, displaying type badges (`הרצאה` / `תרגול`), date, Watched/Unwatched toggle button (`watchedRecordings`), and direct `צפה בהקלטה ↗` / `Watch ↗` link.
  5. In **Toolbar Popup (`Popup.tsx`)**, when `panoptoEnabled` is true, an unwatched **Lectures & Recitations** section renders below **To-Do Assignments** with 1-click video launch and 1-click mark-as-watched (`✓`) buttons.

#### TC-PAN-06: Cross-Device Panopto Tracking Sync via Moodle Storage
* **Platform Target**: `Extension (Chrome & Firefox)` (Mobile preserves keys untouched)
* **Modality**: `Browser Agent`
* **Description**: Verifies `panoptoEnabled`, `coursesPanoptoMap`, and `watchedRecordings` (keyed by stable Panopto `DeliveryID`) round-trip through the Moodle `NOODLE_SYNC_DATA` calendar event with per-key LWW (see `TC-SYNC-02`):
  1. On browser A, mark a recording watched (dashboard or popup) and change a course's Panopto folder override. The popup immediately sends `SYNC_SETTINGS`.
  2. On browser B (same Moodle account), run a sync → the recording shows as **Watched** and the new folder override is applied; clearing an override on B propagates back to A (no local-wins merge).
  3. If `storage.sync` rejects the `settings` write (8 KB per-item quota), the stale `storage.sync` copy is removed so the local copy remains authoritative.

#### TC-SYNC-04: Stale "Syncing..." State Recovery
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Browser Agent`
* **Description**: Reload the extension mid-sync (or let the worker terminate), then open the dashboard without pressing Sync. The header subtitle must show the last synced timestamp (not `Syncing...`), the progress bar on the Sync button must reset, and the Sync button must be enabled: the worker resets `isSyncing` on load and the dashboard queries the live state via `GET_SYNC_STATUS`.

#### TC-SYNC-05: Automatic Sync Interval Configuration & Moodle Storage Sync
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Description**:
  1. Default automatic sync interval is configured to 60 minutes (`syncIntervalMinutes: 60`, 1 hour).
  2. In **Settings**, changing the **Automatic Sync Interval** dropdown (`syncIntervalMinutes`, e.g. 10m) saves locally and dispatches `SYNC_SETTINGS`.
  3. The background service worker re-arms the `periodicSync` alarm with the chosen interval.
  4. The `SyncCountdown` timer in the dashboard header reflects the new interval immediately.
  5. The setting syncs to Moodle Calendar private storage (`NOODLE_SYNC_DATA`) and propagates across devices with Last-Write-Wins (LWW) conflict resolution.

---

## 4. Moodle Missing Structures Overhaul Test Suite

#### TC-API-009: Multilang Filter & Hebrew Entity Sanitization
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Target Components**: `packages/moodle-client/src/strategies/restStrategy.ts`, `syncEngine.ts`
* **Description**:
  1. REST strategy passes `moodlewssettingfilter: 'true'` and `moodlewssettinglang: 'he'` in all POST bodies to Moodle REST endpoint.
  2. `cleanMoodleString()` strips `<span class="multilang" lang="he">...` wrappers, decodes HTML entities (`&quot;`, `&#039;`, `&amp;`), and removes residual HTML tags while preserving pure Hebrew text.
* **Verification**: `jest packages/moodle-client/__tests__/grades.test.ts` and `syncEngine.ts` assertions.

#### TC-API-010: 2-Level Section Hierarchy & Course Format State Extraction
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Target Components**: `packages/moodle-client/src/courseFormatState.ts`
* **Description**:
  1. Queries Moodle AJAX `core_courseformat_get_state` using `sesskey`.
  2. Resolves `tabsdata` in `multitopic` courses into parent tabs and child subtopic tabs, strictly setting `level: 0` for all root tabs.
  3. Detects `sectionZeroId` so topics pointing to Section 0 are treated as root level, and resolves `levelsan >= 2` as genuine nested subtopics while keeping `levelsan === 1` as top-level pages.
  4. Resolves Moodle 4.3+ delegated subsections (`mod_subsection`) using `uservisible` and non-empty module presence, linking them with `parentSectionId`.
* **Verification**: `jest packages/moodle-client/__tests__/courseFormatState.test.ts`.

#### TC-API-011: Pure-TS IEEE 802.3 CRC-32 PKZIP Archive Builder
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Target Components**: `packages/moodle-client/src/zipBuilder.ts`
* **Description**:
  1. Generates valid PKZIP 2.0 archives without Node.js native dependencies (`fs`, `zlib`, `buffer`), running seamlessly in Browser MV3 Service Workers and React Native Hermes engine.
  2. Calculates accurate IEEE 802.3 CRC-32 polynomials table and sets bit 11 (`0x0800`) in the general purpose bit flag for UTF-8 Hebrew filename encoding.
  3. Disambiguates duplicate filenames with sequential indexing (`file (1).pdf`).
  4. Validates bounded concurrency download with Moodle token injection and catches `{ exception: ... }` JSON error payloads.
* **Verification**: `jest packages/moodle-client/__tests__/zipBuilder.test.ts`.

#### TC-SYNC-008: Quizzes (`mod_quiz`) & Interactive Two-Way Completion Sync
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `packages/moodle-client/src/strategies/restStrategy.ts`, `syncEngine.ts`, `googleTasksSync.ts`, `apps/extension/src/options/App.tsx`
* **Description**:
  1. Sync engine invokes `mod_quiz_get_quizzes_by_courses` and `mod_quiz_get_user_attempts`, mapping quizzes into unified `Assignment` records with `activityType: 'quiz'` and composite UID (`quiz:ID`).
  2. Quizzes with `timeclose` map to deadlines; finished attempts (`state === 'finished'`) automatically set `isCompleted: true` and status `Submitted`.
  3. Clicking "Mark as done" (`סמן כבוצע`) on a manual-completion quiz dispatches `core_completion_update_activity_completion_status_manually` with `cmid` and `completed: 1`, synchronizing back to Moodle server.
  4. Google Tasks sync recognizes `Noodle:quizId:X` and `Noodle:uid:quiz:X`, synchronizing quizzes with bidirectional completion tracking.
* **Verification**: `jest packages/moodle-client/__tests__/quizSync.test.ts` and `googleTasks.test.ts`.

#### TC-SYNC-009: Academic Course Merging (Mode A) & Administrative Umbrella (Mode B)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `packages/moodle-client/src/courseGrouping.ts`, `courseParser.ts`
* **Description**:
  1. Mode A: Pairs 8-digit lecture portal (e.g. `01022312` or `-99-`) with 10-digit group/recitation (e.g. `0102231201`), merging them into a unified course card while aggregating sub-courses, assignments, folders, and meetings.
  2. Mode B: Consolidates safety and compliance tutorials (`5900*`, `5800*`, or category `בטיחות` / `Safety`) into a single administrative umbrella card (`הדרכות בטיחות והדרכות חובה`) with `excludeFromGpa: true`.
  3. Course code parser accurately resolves Summer semester (`-3`), standalone 8- and 10-digit codes, and reversed year-first syntax.
* **Verification**: `jest packages/moodle-client/__tests__/courseGrouping.test.ts` and `courseParser.test.ts`.

#### TC-SYNC-010: Late-Submission Box Auto-Suppression & Bonus Detection
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Target Components**: `packages/moodle-client/src/syncEngine.ts`
* **Description**:
  1. Sync engine detects late submission boxes matching regex (`הגשה באיחור`, `תיבת הגשה באיחור`, `מועד מיוחד`, `late submission`).
  2. Pairs late box with its regular assignment in the same course. If regular assignment has `status === 'Submitted'` or `isCompleted === true`, the late box is automatically suppressed (`isHidden: true` and `status: 'Submitted'`).
  3. If regular assignment is unsubmitted, late box remains visible as a safety net.
  4. Identifies bonus assignments and grade items with `grademax <= 5` or `בונוס` / `bonus` keywords, marking `isBonus: true`.
* **Verification**: `jest packages/moodle-client/__tests__/gradebookAndHeuristics.test.ts`.

#### TC-EXT-015: Extension 2-Level Section Navigation, ZIP Downloader & Gradebook
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/extension/src/options/App.tsx`
* **Description**:
  1. Course Detail view displays 2-level topic chips (top-level topics and nested subtopics) with smooth scrolling to matching section cards.
  2. Displays folder cards with interactive directory browser, file count, total size, expand/collapse toggles, subfolder groupings, individual file open/download actions, and `📦 הורד כ-ZIP` button triggering bounded parallel file downloads with live progress bar.
  3. Displays course announcements banner (`📢`) linking directly to Moodle forum notices.
  4. Grades Tab and Course Detail view prioritize authoritative course totals (`🏆 ציון כולל`) from gradebook summaries, bonus badges (`✨ בונוס`), and instructor feedback notes (`💬`).
* **Verification**: Headless Chromium & Firefox build verification (`pnpm --filter extension run build`).

#### TC-EXT-016: Grades Tab Authoritative Course Total, Bonus Tags & Instructor Feedback
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/extension/src/options/App.tsx`, `apps/extension/e2e/moodle-structures.spec.ts`
* **Description**: Verifies that navigating to the Grades Tab displays the computed course average badge (`.course-avg-badge`) in each `.course-grades-group` header, renders bonus badges (`בונוס`/`Bonus`) on bonus grade rows, and surfaces instructor feedback text inline on graded items.
* **Verification**: `pnpm --filter extension exec playwright test e2e/moodle-structures.spec.ts -g "TC-EXT-016"`.

#### TC-EXT-018: Empty Course Sections Suppression by Default & Interactive Visibility Toggle
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/extension/src/options/App.tsx`, `apps/extension/src/shared/i18n.ts`, `apps/extension/e2e/moodle-structures.spec.ts`
* **Description**:
  1. Empty sections (0 files, 0 assignments, 0 recordings, 0 folders, 0 links, and no summary text) are automatically hidden by default in Course Detail view.
  2. Hidden sections do not appear as top-level buttons or subtopic pills in "Navigate subjects" (`.subjects-nav-tree`, `.subsections-nav-row`) and do not render as cards in the Course Sections list.
  3. Parent sections in hierarchical courses remain visible if any child sub-section has content.
  4. Clicking the empty sections toggle button (`.toggle-empty-sections-btn` or `.toggle-empty-sections-nav-btn`) reveals all empty sections across both Navigate subjects and Course Section cards.
  5. Revealed empty sections display a subtle placeholder notice (`.empty-section-placeholder`) when expanded.
  6. The toggle state persists across page reloads in `localStorage` under `noodle_show_empty_sections`.
* **Verification**: Run Playwright suite `pnpm --filter extension test:e2e -- moodle-structures.spec.ts`.

#### TC-MOB-015: Mobile SQLite `assignments_v2`, Recordings/Staff/Grades Schema & 2-Level Section Navigation
* **Platform Target**: `Mobile Only`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/mobile/src/services/database.ts`, `apps/mobile/src/app/course/[id].tsx`
* **Description**:
  1. Non-destructive schema initializes `assignments` (with built-in `is_hidden` and `uid TEXT UNIQUE NOT NULL`), `course_sections`, `course_folders`, `course_links`, `course_announcements`, `recordings`, `course_staff`, and `grade_summaries` (with Web/Jest in-memory fallback).
  2. Mobile Course Detail view (`course/[id].tsx`) renders 2-level topic and subtopic chips (`core_courseformat_get_state`), empty-section suppression toggle, `mod_folder` directory tree with pure-TS ZIP download via Android native `ACTION_CREATE_DOCUMENT` File Explorer (`saveFileWithSystemExplorerNative`, `TC-MOB-022`; `expo-sharing` only on iOS/unsupported fallback), announcements card, and external resource links.
* **Verification**: `pnpm --filter mobile exec tsc --noEmit` and `pnpm --filter mobile test`.

#### TC-SYNC-011: Selective Course Tracking Freedom & Absorbed Sub-Course Card Dedup
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `packages/moodle-client/src/courseGrouping.ts`, `apps/extension/src/options/App.tsx`
* **Description**:
  1. In the Course Management table, selecting a parent course portal without selecting its child groups tracks only the parent course without auto-expanding or saving unselected children.
  2. In the Course Management table, selecting both a parent course and a child group syncs both Moodle portals while aggregating items under the unified parent course on the dashboard.
  3. Absorbed child sub-courses are filtered out from `displayCourseIds` on the Dashboard, preventing empty duplicate ghost cards.
  4. When tracking a child sub-course without tracking the parent portal, child course items are preserved independently and not remapped to the unselected parent.
  5. Prefix-tolerant parsing in `parseTauCourseMetadata` identifies 8/10-digit codes with appended course titles (e.g. `01022312 - ביוסטטיסטיקה מתקדמת`).
* **Verification**: `jest packages/moodle-client/__tests__/courseGrouping.test.ts`.

#### TC-SYNC-012: Unified Activity State Identity (`uid`) & Partial-Sync Protection
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `packages/moodle-client/src/activityState.ts`, `apps/extension/src/options/App.tsx`, `apps/mobile/src/services/database.ts`
* **Description**:
  1. Activity completion and visibility (`isActivityHidden`, `isActivityCompleted`, `getActivityUid`) match by composite `uid` (`assign:ID` vs `quiz:ID`) while maintaining backwards-compatibility with legacy numeric storage IDs.
  2. Auto-suppressed late submission boxes (`isHidden: true`) are excluded from active task listings, progress calculations, and deadline notifications.
  3. Incremental `SYNC_PARTIAL` messages preserve existing `sections`, `folders`, `links`, and `gradeSummaries`, preventing subjects from disappearing mid-sync.
  4. Mobile partial sync updates do not execute table-wide `DELETE` pruning in SQLite until the final sync payload with `syncedAt` arrives.
* **Verification**: `jest packages/moodle-client/__tests__/activityState.test.ts`.

#### TC-SYNC-013: Expandable Step-by-Step Sync Progress Window & Smart Stage Weighting
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `packages/moodle-client/src/syncProgress.ts`, `packages/moodle-client/src/syncEngine.ts`, `apps/extension/src/background/serviceWorker.ts`, `apps/extension/src/options/App.tsx`, `apps/extension/src/options/App.css`
* **Description**:
  1. `SmartProgressCalculator` strictly enforces monotonic percentage updates across lifecycle stages (`init`, `mapping`, `global_fetch`, `courses`, `activities`, `panopto`, `finalizing`, `complete`).
  2. Panopto recording resolution and session discovery are completely decoupled from Stage 1 course contents fetching into a dedicated Stage 3 (`panopto`), ensuring core Moodle course contents, files, and assignments finish in seconds without slow Panopto network bottlenecks.
  3. Clicking "Sync now" (`.header-sync-btn`) displays a subtle floating progress window (`.sync-progress-window`) docked in the bottom corner (`bottom: 1.5rem; inset-inline-end: 1.5rem; width: 248px;`) that never overlaps headers, search bars, filter buttons, or dashboard cards.
  4. Fully adheres to active theme styling: light warm cream with terracotta borders in `theme-noodle`, rich espresso with amber borders in `theme-coffee`, and slate with indigo borders in `theme-dark`.
  5. Task status badges transition accurately between `pending` (subtle dot), `active` (spinning icon), `done` (green checkmark), and `failed` (red cross icon).
  6. **Collapsible Mini Dock & Outside-Click Collapse**:
     * In the expanded window header, an exclusive collapse arrow button (`.sync-window-collapse-btn`) collapses the window to the bottom corner (with no close `✕` button).
     * Clicking anywhere outside the window automatically collapses it into a sleek, minimal floating pill (`.sync-progress-collapsed`) displaying the spinning sync glyph, live progress percentage, and an expand arrow.
     * Clicking anywhere on the collapsed pill or on the header "Sync" button while sync is running expands it back to the full progress window.
  7. **Automatic Dismissal on Completion**:
     * On completion (`SYNC_COMPLETE`), all items mark done, title indicates success, and the entire sync progress UI (whether expanded or collapsed) automatically closes after 2.5 seconds.
  8. **Anti-Jitter Level-Based Atomic Updates**: Instead of emitting `onPartialSync` on every single assignment, file, or folder in loops (which causes high-frequency React re-renders, jumping layout, and progress bar jitter), `runSync` buffers items in memory and emits atomic updates strictly at stage boundaries: Level 1 (Course Contents Complete), Level 2 (Assignments & Quizzes Complete), and Level 3 (Panopto Complete).
  9. **Silent Background Sync vs. Interactive Manual Sync**: Periodic background syncs (triggered via alarms) run silently without popping open `.sync-progress-window` unprompted, displaying only the spinning sync glyph on the header button; manual sync explicitly displays the progress window.
* **Verification**: `pnpm --filter @tautracker/moodle-client test` (`__tests__/syncProgress.test.ts`), `pnpm --filter extension run build:chrome`, and `pnpm --filter extension run build:firefox`.

#### TC-EXT-017: Hierarchical Course Management, Assignment Deduplication, Card Urgency Thresholds & Unhide Filter Activation
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/extension/src/options/App.tsx`, `apps/extension/src/options/App.css`, `packages/moodle-client/src/syncEngine.ts`
* **Description**:
  1. Manage courses modal renders a hierarchical tree view grouping parent course portals with "פורטל ראשי" badge and indented sub-courses (`↳`, `קבוצה 01`, `מעבדה`) and administrative umbrella tutorials.
  2. Multi-portal and content-fallback assignments (e.g. "גלים" - "תרגיל בית 1") are deduplicated without duplicated rows or submission links.
  3. Course card "המטלה הבאה" prioritizes upcoming future deadlines over past-due tasks and applies rule-based threshold classes (`due-green`, `due-yellow`, `due-red`).
  4. Unhiding an overdue assignment in the assignments tab automatically enables `filterPast` so the assignment stays visible instead of vanishing into a disabled filter.
  5. Emoji visual cleanup: total grade badge is clean without 🏆 emoji, and sync timer countdown uses minimalistic `<SyncClockIcon />` SVG glyph.
* **Verification**: Headless Chromium & Firefox build verification (`pnpm --filter extension run build`).

#### TC-LFS-01: Local FS Sync Defaults OFF & Strict Cloud Settings Exclusion
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/extension/src/shared/storage.ts`, `apps/extension/src/background/serviceWorker.ts`, `apps/extension/src/options/LocalFsSettingsSection.tsx`
* **Description**:
  1. `DEFAULT_LOCAL_FS_CONFIG.enabled` is `false` and `#local-fs-enabled-toggle` is unchecked with sub-settings hidden until opted in.
  2. All `localFs*` configuration, manifest, queue, and status records live exclusively in `browser.storage.local` and Chromium IndexedDB (`NoodleLocalFsDB`) and are never included in `browser.storage.sync` or `NOODLE_SYNC_DATA`.
* **Verification**: `pnpm --filter extension exec playwright test e2e/local-fs-sync.spec.ts`.

#### TC-LFS-02: Cross-Browser Mirrored Hierarchy, Sanitization, Folder Dedup & Permission Parity
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `packages/moodle-client/src/localFsPlanner.ts`, `apps/extension/vite.config.ts`, `scripts/test-build-parity.mjs`, `apps/extension/src/services/fs/`
* **Description**:
  1. Sanitizes invalid OS path characters (`< > : " / \ | ? *`), guards Windows reserved names (`CON`, `NUL`, etc.), compacts deep paths within 210 characters, and disambiguates collisions.
  2. Mirrors `mod_resource` (`!folderId` excluding `mod_folder` duplicates per `CR-09`), `mod_folder` nested `relativePath` subfolders, and optional `mod_assign` attachments/submissions across 2-level sections and Mode A unified portals.
  3. Chrome build (`dist/`) excludes `downloads` and `downloads.open` permissions while Firefox build (`dist-firefox/`) injects both permissions cleanly without duplicating files in OPFS.
* **Verification**: `pnpm --filter @tautracker/moodle-client test`, `pnpm test:parity`, and `pnpm --filter extension exec playwright test e2e/local-fs-sync.spec.ts`.

#### TC-LFS-03: Incremental Diff Sync & Adaptive Initial Throttling
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `packages/moodle-client/src/localFsPlanner.ts`, `apps/extension/src/background/localFsSync.ts`
* **Description**:
  1. Subsequent syncs run `planLocalFsDiff` comparing against persisted Moodle metadata (`lastModified`, `size`, `canonicalUrlPath`) and fetch strictly newly added or modified files (even if raw HTTP transfer byte length differs slightly from Moodle metadata `fileSize`).
  2. Initial bulk runs throttle sequentially with jitter, size cooldown, batch breathers, exponential backoff, and a 15-minute cooldown circuit breaker on repeated HTTP `401/403/429/502/503`.
* **Verification**: `pnpm --filter @tautracker/moodle-client test` and `pnpm --filter extension exec playwright test e2e/local-fs-sync.spec.ts`.

#### TC-LFS-04: Manual Deletion Policy, `autoResyncMissingFiles` Toggle & HTML SSO Trap Guard
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/extension/src/background/localFsSync.ts`, `apps/extension/src/options/LocalFsSettingsSection.tsx`
* **Description**:
  1. HTML SSO login redirects or JSON exception responses during file fetch never overwrite disk files and transition status to `needs_auth`.
  2. When `#local-fs-auto-resync-toggle` is OFF (default), manually deleted files stay deleted across subsequent syncs; when toggled ON, missing files are detected on disk and automatically re-downloaded.
* **Verification**: `pnpm --filter extension exec playwright test e2e/local-fs-sync.spec.ts`.

#### TC-LFS-05: Instant Local-First File Opening & PC vs Web Visual Indicators
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/extension/src/options/App.tsx`, `apps/extension/src/services/fs/ChromiumFsaProvider.ts`, `apps/extension/src/services/fs/FirefoxDownloadsProvider.ts`
* **Description**:
  1. Locally synced files render as `<button className="file-action-local">` with `<PcIcon />`, local path tooltip, and no `href` Moodle URL preview; unsynced files render as `<a className="file-action-web">` with `<GlobeIcon />` and Moodle URL.
  2. Clicking a synced file resolves `localFsManifest` synchronously from `LocalFilesContext` in the click handler (`browser.downloads.open(downloadId)` in Firefox before any awaits; `blob:` tab in Chromium) with zero Moodle network fetches.
  3. Falls back cleanly to opening the authenticated Moodle HTTPS URL and flips to the Web icon if the local file is missing on disk.
* **Verification**: `pnpm --filter extension exec playwright test e2e/local-fs-sync.spec.ts`.

#### TC-LFS-06: Logout Session Teardown Preserving User Files on Disk
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/extension/src/background/serviceWorker.ts`, `apps/extension/src/background/localFsSync.ts`
* **Description**:
  1. Executing `LOGOUT` clears `localFsConfig`, `localFsManifest`, `localFsQueue`, `localFsStatus`, the `localFsResume` alarm, and Chromium's IndexedDB `NoodleLocalFsDB` directory handle (`rootDirHandle`).
  2. User files already mirrored on the local filesystem remain untouched on disk.
* **Verification**: `pnpm --filter extension exec playwright test e2e/local-fs-sync.spec.ts`.

#### TC-LFS-07: Pre-Existing Disk & Download-History Adoption After Reinstall
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/extension/src/background/localFsSync.ts`, `apps/extension/src/services/fs/ChromiumFsaProvider.ts`, `apps/extension/src/services/fs/FirefoxDownloadsProvider.ts`, `apps/extension/src/options/LocalFsSettingsSection.tsx`
* **Description**:
  1. When `localFsManifest` is empty (e.g. after extension reinstall or switching back to an existing synced folder), `enqueueLocalFsSync()` invokes `provider.adoptExistingFiles()` before queueing `'new'` downloads (checking disk files on Chromium and `browser.downloads.search` on Firefox) and skips re-downloading already-present non-HTML files.
  2. Invoking `LOCAL_FS_ADOPT_SCANNED` (`adoptScannedDiskFiles` from Firefox's folder scanner) matches selected relative paths against `buildLocalFsTreePlan`, saves manifest records (`origin: 'scan'`, attaching matching Firefox `downloadId`s when available), and prunes duplicates from `localFsQueue`.
* **Verification**: `pnpm --filter extension test` (`__tests__/localFsSync.test.ts`, `__tests__/FirefoxDownloadsProvider.test.ts`) and `pnpm --filter extension exec playwright test e2e/local-fs-sync.spec.ts`.

#### TC-LFS-08: Scan/`rclone` Unverifiable Protection with `autoResyncMissingFiles` & Firefox UI Safeguards
* **Platform Target**: `Extension (Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/extension/src/services/fs/FirefoxDownloadsProvider.ts`, `apps/extension/src/background/localFsSync.ts`, `apps/extension/src/options/App.tsx`, `apps/extension/src/options/LocalFsSettingsSection.tsx`
* **Description**:
  1. Scanned/`rclone` manifest entries lacking a `downloadId` (`origin === 'scan'` or purged history) evaluate to `'unverifiable'` under `batchCheckFilePresence()` / `checkFilePresence()` and are NEVER re-queued as `'missing'` when `autoResyncMissingFiles: true`. Scanning a file restored externally clears stale `exists === false` download IDs, handles Unicode NFC/NFD normalization and nested `rootLabel` prefixes, and settles `'paused'` queues to `'idle'` if all items were adopted.
  2. Verified Firefox downloads whose underlying file no longer exists on disk (`exists === false`) still evaluate to `'missing'` (and are pruned cleanly only if excluded by updated plan/tracked courses) while scanned/`rclone` entries render the blue `.file-action-web` badge with an explanatory tooltip rather than a misleading green PC button.
  3. Toggling Local FS ON in Firefox persists config cleanly without triggering immediate file downloads before the user can click **Scan existing folder**, toggling Local FS OFF resets status cleanly to `'idle'`, and changing the normalized Firefox target subfolder opens a busy-safe Escape-dismissible confirmation modal before invoking `LOCAL_FS_RESET_FOLDER`.
* **Verification**: `pnpm --filter extension test` (`__tests__/FirefoxDownloadsProvider.test.ts`, `__tests__/localFsSync.test.ts`).

#### TC-LFS-09: State Serialization, Pause/Resume Race Drain, Manifest Pruning & Counter Invariants
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/extension/src/background/localFsSync.ts`, `apps/extension/src/background/serviceWorker.ts`, `apps/extension/src/options/LocalFsSettingsSection.tsx`, `packages/moodle-client/src/localFsPlanner.ts`
* **Description**:
  1. All background storage mutations serialize through `withStateLock` with `mutationEpoch`/`controlEpoch` checks (so mid-flight queue evictions never commit removed files back into `manifest.files`), while UI folder reconciliation delegates to background `LOCAL_FS_RECONCILE` rather than racing `browser.storage.local`.
  2. Calling `pauseLocalFsSync()` followed immediately by `resumeLocalFsSync()` drains the aborting promise safely, preserves `completedInCycle`, `totalQueued`, and `isInitialBulkMode`, yields to subsequent `pauseLocalFsSync()` calls via `controlEpoch`, re-arms `LOCAL_FS_RESUME_ALARM`, settles paused last-item completions cleanly to `'idle'`, and never lets in-flight `RateLimitError`s overwrite `'paused'` with `'cooldown'`.
  3. Changing `trackedCourseIds` or assignment inclusion flags evicts obsolete queued/manifest items, prunes orphan `courseFolderNames` and resolved/obsolete logs, preserves `totalQueued === completedInCycle + pendingCount`, renders `syncedCountTotal / plannedTotal`, `pendingCount`, and formatted `lastSyncAt` in `.local-fs-status-panel`, and pre-seeds `usedCourseFoldersLower` from `existingCourseFolderNames` in `buildLocalFsTreePlan`.
* **Verification**: `pnpm --filter extension test` (`__tests__/localFsSync.test.ts`), `pnpm --filter @tautracker/moodle-client test` (`__tests__/localFsPlanner.test.ts`), and `pnpm --filter extension exec playwright test e2e/local-fs-sync.spec.ts`.

#### TC-LFS-10: Single-Pass Firefox Downloads, Chromium Streaming & `NotAllowedError` Mapping
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated`
* **Target Components**: `apps/extension/src/background/localFsSync.ts`, `apps/extension/src/services/fs/FirefoxDownloadsProvider.ts`, `apps/extension/src/services/fs/ChromiumFsaProvider.ts`
* **Description**:
  1. Firefox sync performs zero `fetch()` GET preflights (`fetch` is not invoked prior to `browser.downloads.download`), enforces `maxBytes` (`LocalFsDownloadOversizedError`), detects `text/html`/small non-`.json` `application/json`/`url`+`finalUrl` SAML redirects and `SERVER_UNAUTHORIZED`/`SERVER_FORBIDDEN` (`LocalFsDownloadAuthError`), awaits temporary download cleanup before rejecting, and runs a 1-shot `reauthenticate()` retry.
  2. `ChromiumFsaProvider` translates `NotAllowedError` / `SecurityError` from `getDirectoryHandle`, `getFileHandle`, `createWritable`, `pipeTo`, and `queryPermission` into `LocalFsPermissionError`, enforces `Content-Length > maxBytes` prior to bounded (<=16 KB) `checkIsJsonApiError()` stream reads, and streams `ReadableStream` bodies directly into `FileSystemWritableFileStream`.
* **Verification**: `pnpm --filter extension test` (`__tests__/localFsSync.test.ts`, `__tests__/FirefoxDownloadsProvider.test.ts`, `__tests__/ChromiumFsaProvider.test.ts`).

#### TC-PAN-08: Cross-Browser Panopto Authentication (Chrome, Firefox, Brave) & `panopto_content.php` Block Discovery
* **Platform Target**: `Extension (Chrome, Brave & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/extension/src/background/serviceWorker.ts`, `packages/moodle-client/src/syncEngine.ts`, `packages/moodle-client/src/panoptoScraper.ts`
* **Description**:
  1. `getPanoptoCookies()` checks both standard cookies and CHIPS partitioned cookies (`partitionKey: {}`) with `try/catch` safety for Firefox compatibility.
  2. `isPanoptoServerSessionAuthenticated()` checks `/Panopto/Api/v1/users/me` (`credentials: 'include'`) alongside `Data.svc/GetSessions` without prematurely failing if `.ASPXAUTH` is partitioned.
  3. `injectedPanoptoLoginStep` detects `window.Panopto.user.isAuthenticated` on `Login.aspx` / `Home.aspx` (preventing 25s timeouts when `externalLoginButton` is hidden for already-authenticated users) and falls back to `?instance=Moodle<year>&AllowBounce=true` if `Panopto.Login.checkStorageAccess()` stalls `extBtn.click()` in inactive background tabs.
  4. When `core_block_get_course_blocks` returns a lazy `<div id="loading_text">` placeholder, Stage 3 does **not** call `/blocks/panopto/ajax/load_panopto_block.php` (which returns HTTP 404 on TAU Moodle); instead `discoverPanoptoFromMoodleBlocks()` queries `POST /blocks/panopto/panopto_content.php` (`sesskey` + `courseid`), parsing JSON `response`/`content`/`html`/`result` fields and rejecting login `<form>` HTML (`syncEngine.ts:1695-1722`, `panoptoScraper.ts:2572-2637`; cross-ref `TC-PAN-C1`).
* **Verification**: `pnpm --filter @tautracker/moodle-client test`, `pnpm --filter extension run build:chrome`, and `pnpm --filter extension run build:firefox`.

#### TC-PAN-09: Host Extraction, Hebrew-English Staff Mapping, Start-of-Year Moodle Staff Import & Instant Reclassification (#40)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Test Runner**: `pnpm --filter @tautracker/moodle-client test -- panopto.test.ts` and `pnpm --filter extension exec playwright test e2e/panopto-staff.spec.ts`
* **Target Components**: `packages/moodle-client/src/panoptoScraper.ts`, `packages/moodle-client/src/strategies/restStrategy.ts`, `packages/moodle-client/src/syncEngine.ts`, `apps/extension/src/background/serviceWorker.ts`, `apps/extension/src/options/PanoptoStaffEditor.tsx`, `apps/extension/src/options/App.tsx`
* **Description**:
  1. `extractPanoptoHostFromAbstract` extracts `Host` from `SessionRow.Abstract` (e.g. `Zoom Meeting ID: ...\r\n• Host: Yoav Lahini\r\n...`, single-line bullet/pipe abstracts, HTML entities, Hebrew `מארח:`, fallback host properties) and rejects empty/`N/A` placeholders.
  2. `doesHostMatchPersonName` & `transliterateHebrewNameToEnglish` match Hebrew Moodle names (`יואב לחיני`, `אדם חיטין ביאלוס`, hyphenated `אדם חיטין-ביאלוס`, `אלי אייזנברג`) against English Panopto host names (including reversed token order) while avoiding false positives.
  3. `classifyRecordingWithSource` and `reclassifyPanoptoRecordings` prioritize per-course user-configured staff entries (`coursesPanoptoStaff`) over title regexes, fall back to `moodleStaff` and then title keywords, and propagate across `courseIdAliases` / unified parent-child portals during `runSync`.
  4. `RestMoodleStrategy.getCourseStaff` queries `core_enrol_get_enrolled_users` with `moodlewssettingfilter: 'false'` (using root URL for current-year courses and `/{year}` only for archive courses), maps `Non-editing teacher` / `מורה ללא הרשאות עריכה` to `'Recitation'`, `parseParticipantsHtml` scopes role extraction to the `Roles`/`תפקידים` column (`<thead>`/`<th>` index or `data-itemtype="roles"`, with non-role/student guards on headerless fragments so Students in groups like `"Recitation 01"` / `"Tutorial Group A"` are never misclassified as staff) while stripping `.userinitials` and retrying `&lang=he` when English HTML hides Hebrew-only names, and `runSync` populates `SyncResult.courseStaff` even with 0 Panopto recordings.
  5. UI exposes `PanoptoStaffEditor` in `CourseDetailView` and **Manage Courses** (`CoursesConfigTable`, widened `.manage-courses-modal`), dedicated **Lecturer (Lecture Host)** and **TA (Recitation Host)** columns (`CourseStaffHostColumnCell` with role label, Moodle-populated combobox backed by first-time local storage `cachedCourseStaff`, manual host entry, and no redundant Moodle re-fetches), plus a **Track this host** button on every recording row paired with `partitionPanoptoRecordingsByTrackedHosts` exclusive visibility filtering, collapsible `.panopto-hidden-recordings-drawer`, and exclusion of hidden recordings from Dashboard course gaps, progress bars, Catch-Up queue, and Popup counts (verified via `panopto.test.ts` and `e2e/panopto-staff.spec.ts`).

#### TC-REC-TAB-01: Dedicated Recordings Tab & Weekly/Monthly Calendar View Modes
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Test Runner**: `pnpm --filter extension exec playwright test e2e/dashboard.spec.ts`
* **Target Components**: `apps/extension/src/options/App.tsx`, `apps/extension/src/options/App.css`, `apps/extension/src/shared/i18n.ts`, `apps/extension/src/shared/storage.ts`, `apps/extension/e2e/dashboard.spec.ts`
* **Description**:
  1. Navigating to the dedicated **Recordings** (`הקלטות`) sidebar item opens `RecordingsTab` populated with Panopto recordings filtered by `Unwatched`, `Watched`, `Lectures`, `Recitations`, `Hidden`, course dropdown, and text search.
  2. Dismissing and restoring a recording via `.queue-delete-btn` updates `ExtensionSettings.hiddenRecordings` and moves recordings into/out of the collapsible `.panopto-hidden-recordings-drawer`.
  3. Both `AssignmentsTab` and `RecordingsTab` render `ScheduleCalendarPane` supporting `Monthly` and `Weekly` modes (`.calendar-week-grid` with 7 `.calendar-week-day-card` day columns), optional cross-overlay toggles (`Also show assignments` / `Also show recordings`), and click-to-focus scrolling to recording/assignment cards.
  4. Filter checkboxes in both `AssignmentsTab` and `RecordingsTab` as well as `.settings-range-slider` in `SettingsTab` adopt the active theme's accent palette (`--primary` / `color-scheme`).
* **Verification**: Covered by `TC-REC-TAB-01` in `apps/extension/e2e/dashboard.spec.ts`.

#### TC-DASH-PROG-01: Semester Cumulative Progress Bar Multiswitch & All-Categories View
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Test Runner**: `pnpm --filter extension exec playwright test e2e/dashboard.spec.ts`
* **Target Components**: `apps/extension/src/options/App.tsx`, `apps/extension/src/options/App.css`, `apps/extension/src/shared/i18n.ts`, `apps/extension/e2e/dashboard.spec.ts`
* **Description**:
  1. Dashboard section 3 (`.semester-progress-card`) renders a 4-way segmented multiswitch (`.view-mode-toggle-group.semester-progress-switch`) with **Assignments**, **Recordings**, **Total**, and **All**, defaulting to the single-bar **Total** view and persisting the selected mode via synced settings (`semesterProgressMode`).
  2. Switching across **Assignments**, **Recordings**, and **Total** updates the full-width progress bar (`.semester-progress-single`) with inline SVG icons and `done/total (pct%)` metrics matching `panoptoEnabled`, `watchedRecordings`, `hiddenRecordings`, `coursesPanoptoStaff`, and `hiddenAssignments`; selecting **All** expands `.semester-progress-grid` to display all three bars side by side.
* **Verification**: Covered by `TC-DASH-PROG-01` in `apps/extension/e2e/dashboard.spec.ts` and `apps/mobile/__tests__/unit/screens.test.tsx`.

#### TC-MOB-016: Mobile 6-Tab Portrait / 5-Tab Landscape Cockpit, Horizontal Swipe & UI Quick Wins (`E1`–`E7`, `E9`)
* **Platform Target**: `Mobile Only`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/mobile/src/app/(tabs)/_layout.tsx`, `apps/mobile/src/app/(tabs)/index.tsx`, `apps/mobile/src/app/(tabs)/courses.tsx`, `apps/mobile/src/components/TrackedCoursesSection.tsx`, `apps/mobile/src/app/onboarding.tsx`, `apps/mobile/src/app/course/[id].tsx`, `apps/mobile/src/components/AssignmentDetailSheet.tsx`, `apps/mobile/src/components/ManageCoursesModal.tsx`, `apps/mobile/src/components/SyncProgressBanner.tsx`, `apps/mobile/src/components/ui/NoodleAnimations.tsx`, `apps/mobile/src/hooks/use-app-state.tsx`
* **Description**:
  1. Phone (`412x915`, `915x412` via `sw600dp` shortest-edge guard) and portrait tablet (`800x1280`): **6-tab** Expo Router bottom bar in exact order `Home` (`index`) -> `Courses` (`courses`) -> `Assignments` (`assignments`) -> `Recordings` (`recordings`) -> `Grades` (`grades`) -> `Settings` (`settings`), with `CoursesScreen` rendering `TrackedCoursesSection`. Landscape tablet (`isLandscapeTablet`, `Math.min(width, height) >= 600 && width > height && width >= 768`, e.g. `1280x800`): **5-tab** Extension-style collapsible `220px`/`68px` sidebar omitting `Courses` (`href: null`, `sidebar-nav-courses` absent, `/courses` -> `/` redirect on mount/resize) while rendering `TrackedCoursesSection` directly on `DashboardScreen`; sidebar collapse toggle (`sidebar-toggle-btn`) sits in `sidebarFooter` (bottom-start) with `t('sidebar_collapse')` when expanded, and Noodle logo is centered in `sidebarHeader` (`E3`).
  2. Horizontal swipe (`tabs-swipe-container` UI-thread `Gesture.Pan()` + `react-native-reanimated` track inside a `withLayoutContext` + `TabRouter` navigator in `(tabs)/_layout.tsx`, wrapped by `GestureHandlerRootView` in `app/_layout.tsx`) tracks 1:1 with velocity inheritance across visible top-level tabs in LTR and RTL while keeping the bottom tab bar (`bottom-tab-bar`) anchored outside the viewport and yielding horizontal scroll priority to child `RtlHorizontalScrollView` filter strips (`react-native-gesture-handler` `ScrollView`) and vertical scrolls (`C2`, `D4`).
  3. Dashboard greeting header includes `<Image testID="dashboard-header-logo" />` (`E9`), omits top-right Tour button (`E4`) and Manage Courses button (`E5` — moved beside `Cards`/`List` switcher in `TrackedCoursesSection` `coursesHeader`). Home Upcoming Tasks and Catch-Up Recordings queues cap initially rendered rows to `HOME_QUEUE_LIMIT = 5` while keeping full counts in header pills and showing an inline expand/collapse toggle (`"View all (N)"` / `"Show less"` on `home-view-all-assignments-btn`, `home-view-all-recordings-btn`) that smoothly expands the tile in place across both phone and wide tablet views (`D1`), apply full-width/overflow flex guards across `index.tsx` and `recordings.tsx` (`D2`), and render `home-first-sync-skeleton` when `!lastSyncedAt && isSyncing` (`D3`). `NoodleGradientButton` and `AnimatedProgressBar` render native `experimental_backgroundImage` / Web `backgroundImage` CSS linear gradients (plus solid fallback `backgroundColor`) directly on their container without offset `<Svg>` background overlays (`E1`); `ClosestTaskGlowWrap` renders a UI-thread `react-native-reanimated` rotating `#5b48b6 -> #a04977 -> #d46337 -> transparent` comet-tail border behind a `1.5px` inset opaque inner mask over an immediate `rgba(160, 73, 119, 0.16)` base hairline (`E2`, `D5`).
  4. Onboarding Step 1 displays the client-only Trust Card (`onboarding-trust-card`) and `"Sign in via TAU Web Page"` hint (`webview-sso-hint`); brand-new users silently default `panoptoSyncFromDate` to 14 days via `applyDefaultPanoptoStartDateForNewUser()` (preserving `null` for existing users), and Settings exposes `panopto-start-date-picker` (`1w`/`2w`/`All past` with `panopto-all-past-warning` + enable prompt `panopto-enable-prompt`, zero leftover Beta copy) (`D3`). Semester Progress Card (`semester-progress-mode-btn`) opens `semester-progress-mode-menu` **only on press** (`E6`). `SyncProgressBanner` (`sync-progress-window`) opens **only** when the user taps Sync while `activeSyncPromiseRef.current` is running (`openSyncWindow`), dismisses immediately on completion with zero 2.5s post-complete delay (`E7`), and surfaces dismissible non-auth sync errors (suppressed when `sessionExpired === true`).
* **Verification**: `pnpm --filter mobile test` (`__tests__/unit/screens.test.tsx`, `__tests__/unit/services.test.ts`).

#### TC-MOB-017: Mobile Assignments Hub, Detail Sheet, Month/Week Calendar & Open/Download File Rows (`E8`)
* **Platform Target**: `Mobile Only`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/mobile/src/app/(tabs)/assignments.tsx`, `apps/mobile/src/app/course/[id].tsx`, `apps/mobile/src/components/AssignmentDetailSheet.tsx`, `apps/mobile/src/components/MoodleFileRow.tsx`, `apps/mobile/src/components/ScheduleCalendarView.tsx`, `apps/mobile/src/services/fileDownloadService.ts`
* **Description**:
  1. Assignments Hub filters across `To Do`, `Past`, `Completed`, `Hidden`, text search, and optional `?courseId=` filter banner, plus collapsible Hidden Assignments drawer.
  2. `AssignmentDetailSheet` keeps Moodle submission status separate from local manual completion, shows grace-period `<ClockIcon />` notices (`hasGracePeriod`), signature gradient `detail-go-to-course-btn`, and `MoodleFileRow` renders **Open** (`openMoodleFile`) and **Download** (`downloadMoodleFile`) actions only — **Share button removed (`E8`)** (`onShare` deprecated/optional) — across Attachments, Subject Files, Submitted Files, and Course Detail file rows. Android `downloadMoodleFile` and `downloadMoodleFolderZip` invoke native `ACTION_CREATE_DOCUMENT` File Explorer (`TC-MOB-022`).
  3. `ScheduleCalendarView` switches cleanly between Monthly grid and Weekly agenda views with `"Also show recordings"` overlay.
* **Verification**: `pnpm --filter mobile test` (`__tests__/unit/screens.test.tsx`, `__tests__/unit/services.test.ts`).

#### TC-MOB-018: Mobile Panopto Recordings, `.ASPXAUTH` Native Check, Automated WebView SSO & SQLite Persistence (`C1`)
* **Platform Target**: `Mobile Only`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/mobile/src/app/(tabs)/recordings.tsx`, `apps/mobile/src/components/SsoWebViewModal.tsx`, `apps/mobile/android/app/src/main/java/com/noodle/tau/NoodleNativeModule.kt`, `apps/mobile/src/services/nativeBridge.ts`, `apps/mobile/src/services/auth.ts`, `apps/mobile/src/services/backgroundSync.ts`
* **Description**:
  1. Displays opt-in CTA when `panoptoEnabled` is false; when enabled, renders header & empty-state `"Connect Panopto (SSO)"` (`recordings-panopto-sso-btn`) triggers launching `SsoWebViewModal` (`mode="panopto"`) with automatic `triggerSync()` on completion, partitions recordings via `partitionPanoptoRecordingsByTrackedHosts` with `Track this host`, quick mark-watched, calendar mode, and Hidden Recordings drawer.
  2. In `SsoWebViewModal` (`mode="panopto"`), reads `getStoredCredentials()` on open, restricts credential auto-fill strictly to `https://nidp.tau.ac.il`, deduplicates `AllowBounce=true` and `extLoginClickCountRef`, and checks `.ASPXAUTH` via `flushCookiesNative()` + `hasPanoptoAuthCookieNative()` (`CookieManager` on `https://tau.cloud.panopto.eu` & `/Panopto/`) with `visibleRef` + `isMountedRef` guards across the 250ms retry. `persistDiscoveredPanoptoFolders` merges discovered positive-integer `courseId -> folderId` mappings into `coursesPanoptoMap` in SQLite/local settings during `onPartialResult` and post-sync while preserving manual overrides (`C1`).
* **Verification**: `pnpm --filter mobile test` (`__tests__/unit/foundation.test.ts`, `__tests__/unit/services.test.ts`, `__tests__/unit/screens.test.tsx`) and `.\gradlew.bat :app:compileDebugKotlin`.

#### TC-MOB-019: Mobile Themes (`coffee`/`time`), Brand Assets (`E9`) & Zero-Emoji SVG Compliance
* **Platform Target**: `Mobile Only`
* **Modality**: `Automated`
* **Target Components**: `apps/mobile/src/constants/theme.ts`, `apps/mobile/src/services/i18n.ts`, `apps/mobile/src/components/icons/NoodleIcons.tsx`, `apps/mobile/src/hooks/use-preferences.tsx`, `apps/mobile/assets/logo.png`, `apps/mobile/assets/images/*`, `apps/mobile/android/app/src/main/res/{mipmap-*,drawable-*}/*`
* **Description**:
  1. Supports `noodle`, `coffee`, `dark`, `light`, `time` (30s day/night watcher via `getEffectiveTheme`), and `system` palettes alongside reactive `he` (RTL) / `en` (LTR) switching.
  2. Enforces zero unicode emojis across all `apps/mobile/src/**/*.{ts,tsx}` translation strings and UI components (including `notifications.ts`, `i18n.ts`, `ColorPalettePickerModal.tsx`) using 43 monochrome `react-native-svg` icons, plus regenerated `#FAF5EB` Noodle launcher, adaptive foreground/monochrome, and splash assets replacing placeholder icons (`E9`).
* **Verification**: `pnpm --filter mobile test` (`__tests__/unit/foundation.test.ts`, `__tests__/unit/services.test.ts`) + zero-emoji PowerShell regex scan.

#### TC-MOB-020: `@tautracker/moodle-client` React Native / Hermes `CookieJar` & Redirect Compatibility
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Target Components**: `packages/moodle-client/src/runtimeEnv.ts`, `packages/moodle-client/src/panoptoScraper.ts`, `packages/moodle-client/src/zoomScraper.ts`, `packages/moodle-client/src/syncEngine.ts`, `packages/moodle-client/__tests__/rnEnvironment.test.ts`
* **Description**:
  1. `isBrowserEnvironment()` checks `typeof document !== 'undefined'` and `navigator.product !== 'ReactNative'` so React Native executes `CookieJar` and manual `3xx` hop-by-hop `Set-Cookie` ingestion instead of bypassing cookies.
  2. `syncEngine.ts` passes `jar` / `cookieAdapter`-backed `formatJar` to `fetchCourseFormatState`, guarantees a non-null `CookieJar` in `getPanoptoJar()` for RN `.ASPXAUTH` persistence, prioritizes Tier 2B `resolvePanoptoViaLti` / Tier 2C–2D discovery before Tier 3 `Data.svc` browse fallback, batches Stage 1/Stage 3 + `Promise.all` Zoom LTI fetches, and attaches `User-Agent: MoodleMobile` on non-browser REST calls. (See also `TC-FALLBACK-19` for `errors.ts` require-cycle elimination and `TC-PAN-C1` for `panopto_content.php` / Panopto 17.18 / concurrent Tier 3 behavior.)
* **Verification**: `pnpm --filter @tautracker/moodle-client test` (`__tests__/rnEnvironment.test.ts`).

#### TC-PAN-C1: Panopto `/blocks/panopto/panopto_content.php` AJAX Discovery, 17.18 Auth & Concurrent Tier 3 (`C1`)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Target Components**: `packages/moodle-client/src/panoptoScraper.ts`, `packages/moodle-client/src/syncEngine.ts`, `packages/moodle-client/__tests__/panopto.test.ts`
* **Description**:
  1. Fixes `fetchSesskeyFromJar(initialJar, ...)` argument order, unifies `normalizeBaseUrl`, and isolates archive-year `sesskey` caches from root `activeBlockSesskey`.
  2. Discovers folder UUIDs via `POST /blocks/panopto/panopto_content.php` (handling raw HTML and JSON `response`/`content`/`html`/`result` fields while rejecting `logintoken`/`saml2` login forms).
  3. Detects Panopto 17.18 auth (`isAuthenticated: true` unquoted JS / `Home.aspx` / `Data.svc`) and falls back to `SSO.php?course_id=...` on guest response.
  4. Un-gates Tier 3 `discoverCourseFolderFromBrowse`, deduplicates/awaits concurrent Tier 3 `ensurePanoptoSession(..., true)` across staggered courses, and resets `initialPanoptoAuthed`/`hasPanoptoSession` on failed forced re-auth so `'Panopto Authentication'` errors emit accurately.
* **Verification**: `pnpm --filter @tautracker/moodle-client test -- panopto.test.ts`.

#### TC-MOB-021: Mobile SQLite `runInTransaction` Re-Entrancy Safety & Android Notification Sound/Channel (`E10`, `E11`)
* **Platform Target**: `Mobile Only`
* **Modality**: `Automated`
* **Target Components**: `apps/mobile/src/services/database.ts`, `apps/mobile/src/services/settingsSyncService.ts`, `apps/mobile/src/services/notifications.ts`, `apps/mobile/__tests__/unit/services.test.ts`
* **Description**:
  1. All transactional writes (`saveTrackedCourses`, `saveSyncResultToDatabase`, `clearUserTablesOnLogout`, `writeSettingsToLocalStorage`) execute through `runInTransaction` (`txDepth` re-entrancy guard) rather than nested raw `db.withTransactionSync` calls.
  2. `notifications.ts` enables `shouldPlaySound: true`, omits invalid `sound: 'default'` from `scheduleNotificationAsync` `content` so Android uses the channel default sound, ensures the Android `deadline-reminders` high-importance notification channel (`ensureNotificationChannel`), and schedules emoji-free `he`/`en` reminders.
* **Verification**: `pnpm --filter mobile test` (`__tests__/unit/services.test.ts`).

#### TC-MOB-022: Mobile Native `ACTION_CREATE_DOCUMENT` File Explorer Download & Zero-Fallback Cancel (`C3`, `E8`)
* **Platform Target**: `Mobile Only`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/mobile/android/app/src/main/java/com/noodle/tau/NoodleNativeModule.kt`, `apps/mobile/src/services/nativeBridge.ts`, `apps/mobile/src/services/fileDownloadService.ts`, `apps/mobile/src/components/MoodleFileRow.tsx`, `apps/mobile/__tests__/unit/services.test.ts`, `apps/mobile/__tests__/unit/screens.test.tsx`
* **Description**:
  1. `NoodleNativeModule.saveFileWithSystemExplorer` launches `Intent.ACTION_CREATE_DOCUMENT` via `BaseActivityEventListener` with `saveLock` concurrency guard and `ioExecutor` streaming.
  2. `downloadMoodleFile` and `downloadMoodleFolderZip` invoke `saveFileWithSystemExplorerNative` first on Android, returning `{ cancelled: true, savedToDownloads: false }` with **zero** fallback to MediaStore/SAF/`expo-sharing` on user cancellation, falling back only on `unsupported`/`ACTIVITY_NOT_FOUND`, and cleaning up temp ZIPs across all exit/error paths.
  3. `MoodleFileRow` renders Open and Download actions only (`E8`).
* **Browser Agent Prompt / Action**: Tap Download on a course file or folder ZIP on Android; verify native system file picker opens, cancelling returns cleanly without opening Share sheet, and choosing a location saves the file cleanly.
* **Verification**: `pnpm --filter mobile test` (`services.test.ts`, `screens.test.tsx`) and `.\gradlew.bat :app:compileDebugKotlin`.

#### TC-MOB-023: Mobile 14-Color Pastel Course Palette & Interactive `ColorPalettePickerModal` (`C4`)
* **Platform Target**: `Mobile Only`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/mobile/src/constants/theme.ts`, `apps/mobile/src/components/ColorPalettePickerModal.tsx`, `apps/mobile/src/components/ManageCoursesModal.tsx`, `apps/mobile/src/app/onboarding.tsx`, `apps/mobile/__tests__/unit/foundation.test.ts`, `apps/mobile/__tests__/unit/screens.test.tsx`
* **Description**:
  1. `COURSE_COLOR_PALETTE` defines 14 pastel hex colors (`#E58C7A`..`#A69382`) with `getReadableTextColor(hex)` WCAG contrast for swatch and checkbox checkmarks.
  2. Pressing `custom-color-btn-${courseId}` in `ManageCoursesModal` or `onboarding.tsx` opens `ColorPalettePickerModal` with pure RN + `react-native-svg` + `PanResponder` 2D Saturation/Value canvas, 360-deg Hue bar, 36-tile `SPECTRUM_GRID_COLORS`, live course preview (`color-picker-preview`), and `#RRGGBB` input (`color-picker-hex-input`), persisting arbitrary hex colors in `coursesColorMap` and SQLite `tracked_courses.color`.
* **Browser Agent Prompt / Action**: Open Manage Courses or Onboarding Step 2; verify pastel swatches have readable checkmarks, open the custom palette modal, tap a spectrum tile or drag SV/Hue sliders, enter a `#RRGGBB` hex, apply, and verify course card accent updates immediately.
* **Verification**: `pnpm --filter mobile test` (`foundation.test.ts`, `screens.test.tsx`).

#### TC-MOB-024: Mobile OkHttp `moodlemobile://` Silent Token Renewal & Session-Expired Reconnect Banner (`C5`)
* **Platform Target**: `Mobile Only`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `apps/mobile/android/app/src/main/java/com/noodle/tau/NoodleNativeModule.kt`, `apps/mobile/src/services/nativeBridge.ts`, `apps/mobile/src/services/auth.ts`, `apps/mobile/src/services/backgroundSync.ts`, `apps/mobile/src/hooks/use-app-state.tsx`, `apps/mobile/src/app/_layout.tsx`, `apps/mobile/__tests__/unit/services.test.ts`, `apps/mobile/__tests__/unit/foundation.test.ts`
* **Description**:
  1. `NoodleNativeModule.fetchMoodleMobileTokenViaLaunch` executes non-redirecting OkHttp + WebView `CookieManager` hybrid `CookieJar` SAML launch against HTTPS `nidp.tau.ac.il` hosts and extracts `+`-preserving `moodlemobile://token=...` values.
  2. `auth.ts` (`loginTauSso`, `renewTokenSilently`) attempts cookie-backed and credential-backed silent renewal and short-circuits on `INVALID_CREDENTIALS`.
  3. `isTokenAuthError` detects Moodle `invalidtoken`/`accessexception`/`auth_session_expired` errors (excluding Panopto auth failures) and triggers `sessionExpired = true`, displaying an RTL-aware top safe-area `"Session Expired — Reconnect"` banner in `InnerLayout` that opens `SsoWebViewModal` (`mode="moodle"`) -> `reconnectWithToken`.
* **Browser Agent Prompt / Action**: Trigger an expired Moodle token without saved credentials; verify the Reconnect banner appears, tap it to complete WebView SSO, and verify `reconnectWithToken` clears the banner and resumes sync.
* **Verification**: `pnpm --filter mobile test` (`services.test.ts`, `foundation.test.ts`) and `.\gradlew.bat :app:compileDebugKotlin`.

#### TC-PAN-09: Panopto Default-ON (Non-Beta) & Fixed Start-Date Cutoff (`panoptoSyncFromDate`)
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated & Browser Agent`
* **Target Components**: `packages/moodle-client/src/panoptoScraper.ts`, `packages/moodle-client/src/syncEngine.ts`, `apps/extension/src/shared/storage.ts`, `apps/extension/src/options/App.tsx`, `apps/extension/src/popup/Popup.tsx`, `apps/extension/src/background/serviceWorker.ts`, `apps/mobile/src/services/settingsSyncService.ts`, `apps/mobile/src/services/backgroundSync.ts`
* **Description**:
  1. `DEFAULT_SETTINGS.panoptoEnabled` and `DEFAULT_MOBILE_SETTINGS.panoptoEnabled` default to `true`, and all Panopto Beta badges/labels are removed across Extension Settings, About, and Mobile Settings/Recordings screens.
  2. Onboarding Step 2 displays a Panopto start-date selector defaulting new users to `Last week` (`computePanoptoDateDaysAgo(7)`), anchoring `panoptoSyncFromDate` to a fixed `YYYY-MM-DD` date so past backlogs are excluded on first sync without expiring future recordings after 7 days.
  3. Settings -> Panopto Recordings exposes quick presets (`Today`, `Last week`, `Last 2 weeks`, `Last month`, `All semester`) and `#panopto-sync-from-date` (`<input type="date">`), pruning cached recordings immediately when made stricter and triggering sync when widened.
  4. `runSync` filters recordings via `filterPanoptoRecordingsByStartDate` after deduplication and session verification, preserving undated recordings and avoiding false empty-folder errors when a manual folder only contains recordings older than `panoptoSyncFromDate`.
* **Verification**: `pnpm --filter @tautracker/moodle-client test` (`__tests__/panopto.test.ts`), `pnpm --filter extension run build:chrome`, `pnpm --filter extension run build:firefox`, `pnpm test:parity`.

#### TC-SYNC-014: Assignment Visibility Safety, Partial-Hiding Isolation, Grace-Period Pending & Sync Race Hardening
* **Platform Target**: `All (Mobile + Chrome + Firefox)`
* **Modality**: `Automated`
* **Target Components**: `packages/moodle-client/src/syncEngine.ts`, `packages/moodle-client/src/courseFormatState.ts`, `packages/moodle-client/src/courseGrouping.ts`, `packages/moodle-client/src/googleTasksSync.ts`, `apps/extension/src/shared/assignmentVisibility.ts`, `apps/extension/src/shared/storage.ts`, `apps/extension/src/background/serviceWorker.ts`, `apps/extension/src/options/App.tsx`, `apps/extension/src/popup/Popup.tsx`, `apps/mobile/src/services/database.ts`, `apps/mobile/src/services/settingsSyncService.ts`, `apps/mobile/src/hooks/use-app-state.tsx`, `apps/mobile/src/components/ManageCoursesModal.tsx`, `apps/mobile/src/components/TrackedCoursesSection.tsx`, `apps/mobile/src/app/(tabs)/assignments.tsx`
* **Description**:
  1. **Partial Weekly Hiding Isolation**: Hiding one optional assignment per week in a course while completing the other never auto-hides newly published assignments in subsequent weeks.
  2. **Same-Name & Locked-Module Isolation**: Locked sibling modules (`uservisible: false`) with identical titles never overwrite unlocked assignments/quizzes with distinct `cmid`/`instance` IDs; unlocked same-name assignments in the same course are both retained across `syncEngine.ts`, `aggregateUnifiedCourseItems`, and `googleTasksSync.ts`.
  3. **`uservisible: true` Precedence**: `isCourseModuleLocked`, `fetchCourseFormatState`, `processAssignment`, and `processQuiz` never lock or auto-hide modules where Moodle reports `uservisible === true` (even with non-empty `availabilityinfo`, `accessvisible: false`, or omitted `url`).
  4. **Late-Box Numeric-Token Matching**: Late-submission box auto-suppression requires identical numeric tokens (`extractNumericTokens`) and same `activityType` so generic/differently numbered assignments never falsely hide unrelated late boxes.
  5. **Extension & Mobile Safety**: Lab auto-hide uses canonical `getActivityUid()` (never colliding numeric IDs with `quiz:ID`) and exact course scoping (`{ exactCourseOnly: true }` after sync); Extension `setSettings` falls back safely to `settings_timestamps_local` under `storage.sync` quota errors; `isAssignmentPastDeadline` / Mobile To-Do keeps `cutoffDate` grace-period assignments visible in Pending; Mobile SQLite preserves cached assignments on assignment/quiz fetch errors; Mobile `performSettingsSync` preserves newer local `hiddenAssignments` edits made while a sync is in flight and schedules a follow-up push; `buildTrackedUnifiedCourses` preserves all sub-courses when the parent unified course ID is tracked.
* **Verification**: `pnpm --filter @tautracker/moodle-client test` (`__tests__/assignmentVisibilitySafety.test.ts`), `pnpm --filter extension test` (`__tests__/assignmentVisibility.test.ts`), `pnpm --filter mobile test` (`__tests__/unit/assignmentVisibility.test.ts`), `pnpm --filter extension run build:chrome`, `pnpm --filter extension run build:firefox`, `pnpm --filter mobile run typecheck`.

#### TC-EXT-PAN-DUR-01: Panopto Recording Duration Display & Unfollowed-Only Pill
* **Target Components**: `apps/extension/src/options/App.tsx`, `apps/extension/src/options/App.css`, `apps/extension/src/shared/i18n.ts`
* **Expected Behavior**:
  1. Recordings with positive `durationSeconds` render a `.recording-duration-badge` (`<ClockIcon />`, `M:SS` or `H:MM:SS`, `dir="ltr"`) across Dashboard Catch-Up queue, `RecordingsTab` feed cards, and `CourseDetailView` rows.
  2. Recordings whose host IS already followed (`isHostTracked === true`) do NOT display a *"Tracking host"* pill; only unfollowed recordings (`!isHostTracked`) render the clickable `.recording-track-host-btn.recording-unfollowed-btn` pill (`"Unfollowed"` / `"לא במעקב"`, clicking calls `onToggleTrackHost`).

#### TC-EXT-COF-01: Extension Coffee Theme Contrast & Zero-Indigo Parity (`#64`)
* **Target Components**: `apps/extension/src/index.css`, `apps/extension/src/options/App.css`
* **Expected Behavior**:
  1. `body.theme-coffee` defines `--primary: #e09f5a`, `--primary-rgb: 224, 159, 90`, `--secondary: #22c55e`, stepped card elevation (`rgba(34, 25, 20, 0.94)` over `#15100c`), and specular top-edge panel shadow.
  2. All active Coffee buttons/pills (`.view-mode-btn.active`, `.panopto-preset-btn.active`, `.sidebar-update-cta`, `.lecturer-picker-done-btn`, `.lecturer-picker-chip.is-selected`, `.settings-pill-btn.active`, `.manage-courses-trigger-btn`, `.btn-go-to-course`) use high-contrast dark espresso ink (`#1a120c`) on caramel crema backgrounds, with zero `#6366f1` indigo or purple-magenta gradient leaks.

#### TC-EXT-SET-01: Colorful Card-Based Extension Settings UI (`#65`)
* **Target Components**: `apps/extension/src/options/App.tsx`, `apps/extension/src/options/App.css`, `apps/extension/src/shared/i18n.ts`
* **Expected Behavior**:
  1. `.tab-settings` renders 4 category-accented `.settings-card` sections (`Appearance & Display`, `Sync & Integrations`, `Courses & Config Backup`, `Account, Community & Testing`) with SVG icon badges and zero `<hr className="settings-divider" />` elements.
  2. Appearance card renders segmented Language pills, 4 Theme swatch preview cards (and time-theme hour inputs when `theme === 'time'`), Dashboard width slider + reset, and `#green-threshold` / `#yellow-threshold` inputs with live `.threshold-preview-row` badges.
  3. Sync card renders segmented Sync Interval pills (`1m`–`120m`), deduplicated Notifications and Panopto toggle rows (`#panopto-enabled-toggle`, `#panopto-sync-from-date`, `#panopto-folder-override-toggle`), Google Tasks (`tourStep === 6` highlight, `var(--border)` styling), and `LocalFsSettingsSection`.

#### TC-CICD-01: Tag-Triggered Chrome Web Store Auto-Publish Job (`#66`)
* **Target Components**: `.github/workflows/release-extension.yml`, `docs/developer-guide.md`
* **Expected Behavior**:
  1. `release` job exports `outputs.version` matching `steps.meta.outputs.version`.
  2. `publish-chrome-web-store` (`needs: release`, `continue-on-error: true`) checks `CWS_EXTENSION_ID`, `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, and `CWS_REFRESH_TOKEN`, logs an informational notice and skips gracefully if any secret is missing, and otherwise downloads `noodle-release-v<version>` and submits `releases/noodle-v<version>-chrome.zip` via `chrome-webstore-upload-cli upload --auto-publish`.

#### TC-SYNC-SCOPE-01: Scoped Partial Sync (`C1`, `#63`)
* **Target Components**: `packages/moodle-client/src/syncEngine.ts`, `packages/moodle-client/src/syncProgress.ts`, `apps/extension/src/background/serviceWorker.ts`, `apps/extension/src/shared/messaging.ts`, `apps/extension/src/options/App.tsx`
* **Expected Behavior**:
  1. `runSync(..., { scope: 'assignments', cachedAssignments })` fetches assignments, quizzes, grades, and submission statuses while skipping `core_course_get_contents` and Panopto Stage 3, preserving `sectionId`/`sectionName` from `cachedAssignments` (`__tests__/scopedSync.test.ts`).
  2. `runSync(..., { scope: 'recordings', cachedDiscoveredPanoptoFolders })` skips assignments, quizzes, grades, and `core_course_get_contents`, executing only bootstrap + Panopto Stage 3 (`__tests__/scopedSync.test.ts`).
  3. `performBackgroundSync` merges scoped results into `cachedSyncResult` without wiping cached files, recordings, or assignments, and restricts Local FS mirroring to `scope === 'all'` and Google Tasks/deadline alerts to `'all' | 'assignments'`.
  4. Enabling Panopto or widening `panoptoSyncFromDate` triggers `'recordings'` scoped sync when cached data exists; Assignments and Recordings filter bars render contextual `.scoped-refresh-btn` icons without cluttering Dashboard **Sync Now**; `SyncProgressWindow` filters visible stages cleanly to `syncState.scope`.

#### TC-WEB-002: Website Fact-Checking, Full Hebrew Translation & Self-Hosted Feedback Survey
* **Target Components**: `website/index.html`, `website/app.js`, `website/styles.css`, `website/feedback-server/server.mjs`, `website/feedback-server/Dockerfile`, `website/feedback-server/server.test.mjs`
* **Expected Behavior**:
  1. Website copy removes inaccurate MIT license, credit-point/weighted GPA, letter-grade/class-average/rubric, 2-way Google Tasks, `"University"` list, and local-only preference sync claims, adding accurate documentation of Global Search (`/` / `Alt+K`), What's New strip, Semester Progress, Scoped Sync (`C1`), Lecturer/TA filtering with durations, 4 Theme modes, Card-based Settings, and Local Folder Sync across both English and full Hebrew (`data-i18n` / RTL).
  2. `#feedback` survey validates 1–5 star rating, supports optional topic tags, browser pill, comment, and honeypot, and posts JSON to `POST /api/feedback` (falling back gracefully to a pre-filled `mailto:` link if the endpoint is unreachable).
  3. `website/feedback-server/server.mjs` persists valid submissions to `feedback.jsonl`, silently ignores honeypot spam, enforces global 1-per-second cooldown (`globalCooldownMs`), per-IP cooldown (`ipCooldownMs`) + sliding-window rate limiting (`429`), duplicate comment suppression, optional `Origin` allowlist (`403`), control-char sanitization, and storage quota (`507`), rejects bad payloads (`400`), and passes all 5 `node --test` assertions (`website/feedback-server/server.test.mjs`).

#### TC-MOB-025: Expo `withNoodleNative` CNG Plugin, Monotonic Semver `versionCode` & GitHub Releases APK Update Checker (`D6`, `#62`)
* **Platform Target**: `Mobile Only`
* **Modality**: `Automated`
* **Target Components**: `apps/mobile/native/android/com/noodle/tau/NoodleNativeModule.kt`, `apps/mobile/native/android/com/noodle/tau/NoodleNativePackage.kt`, `apps/mobile/plugins/withNoodleNative.js`, `apps/mobile/app.json`, `apps/mobile/src/services/updateChecker.ts`, `apps/mobile/src/app/_layout.tsx`, `apps/mobile/src/app/(tabs)/settings.tsx`, `apps/mobile/__tests__/unit/releaseAndUpdate.test.ts`
* **Expected Behavior**:
  1. `withNoodleNative.js` derives strictly monotonic Android `versionCode = (major * 100000 + minor * 1000 + patch * 10 + fourth) * 100 + channelOffset` (honoring `NOODLE_RELEASE_VERSION`, unnumbered/`.0`/`.N` prerelease `alpha`/`beta`/`rc` tags, and 4th segments without collisions or downgrades), copies `NoodleNativeModule.kt` and `NoodleNativePackage.kt` (`BaseReactPackage` New Architecture interop) into `android/app/src/main/java/com/noodle/tau/`, registers `add(NoodleNativePackage())` in `MainApplication.kt`, injects Android 11+ `<queries>` (`VIEW */*`, `CREATE_DOCUMENT */*`, `https`/`http`, `CustomTabsService`, `zoomus`, `mailto`), `POST_NOTIFICATIONS`, `ACCESS_NETWORK_STATE`, and `android:resizeableActivity="true"` into `AndroidManifest.xml`, adds `com.squareup.okhttp3:okhttp` and v1/v2/v3 `signingConfigs.release` (`NOODLE_REQUIRE_RELEASE_SIGNING` guard) into `app/build.gradle`, and trims `reactNativeArchitectures` to `armeabi-v7a,arm64-v8a` with `-Xmx4096m` Gradle heap.
  2. `updateChecker.ts` disables automatic startup APK update checks (`shouldAutoCheckForApkUpdates()` returns `false`) while Google Play is the primary distribution channel so Play users are never prompted to sideload GitHub Release APKs. Its manual check API (`https://api.github.com/repos/duck-5/Noodle/releases/latest`, 6-hour SQLite cache, draft/prerelease exclusion, strict `https://github.com/duck-5/Noodle/` `.apk` asset verification, per-version dismissal in `dismissed_update_version`) remains available behind `settings-check-updates-btn` with the synced `v<version>` badge in `settings.tsx`.
* **Verification**: `pnpm --filter mobile run typecheck`, `pnpm --filter mobile test` (`__tests__/unit/releaseAndUpdate.test.ts`), and `pnpm --filter mobile exec expo prebuild --platform android --no-install --clean`.

#### TC-CICD-02: Parallel Signed Android Release APK & App Bundle (`.aab`) Build, Signature Verification & GitHub Release Publishing (`D6`, `#62`)
* **Platform Target**: `Mobile & GitHub Actions CI`
* **Modality**: `Automated`
* **Target Components**: `.github/workflows/release-extension.yml`, `.github/workflows/build-extension.yml`, `scripts/verify-release.mjs`, `scripts/verify-release.test.mjs`, `docs/developer-guide.md`
* **Expected Behavior**:
  1. On `v*` tag pushes (and standalone via `workflow_dispatch`), `build-android` validates `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` upfront with `keytool -list`, runs mobile `typecheck` & sequential Jest unit tests, runs `expo prebuild --platform android --no-install --clean`, and assembles both a signed release APK and signed release App Bundle (`app:assembleRelease app:bundleRelease`, `armeabi-v7a,arm64-v8a`) with `NOODLE_REQUIRE_RELEASE_SIGNING=true`.
  2. Post-build verification writes `unzip -l`, `apksigner verify`, `jarsigner -verify`, and `aapt2 dump badging` outputs to temporary files (preventing `SIGPIPE` false negatives under `set -o pipefail`) and asserts embedded `assets/index.android.bundle` / `base/assets/index.android.bundle`, APK Signature Scheme v2+ (`apksigner verify --min-sdk-version 24 --print-certs`) and AAB JAR signature with a non-debug certificate, and `aapt2 dump badging` match for `com.noodle.tau`, `versionCode`, `versionName`, `armeabi-v7a`, and `arm64-v8a`, wiping the temporary keystore in `if: always()`.
  3. On stable `v*` tag pushes, `release` combines browser extension archives, `noodle-v<version>-android.apk`, and `noodle-v<version>-android.aab`, generates a unified `SHA256SUMS.txt`, asserts all required release files are non-empty, and publishes all assets atomically via `gh release create --repo "$GH_REPO"` (with idempotent `gh release edit` + `gh release upload --clobber` fallback on job re-runs). On prerelease `vX.Y.Z-beta.N` (or `-alpha`/`-rc`) tags, `parseReleaseTag` validates against base numeric `X.Y.Z` manifests while `release-extension.yml` skips `build-extension`/`publish-chrome-web-store`, stamps Android `versionName` with `X.Y.Z-beta.N`, and publishes `noodle-v<tag_version>-android.apk`, `noodle-v<tag_version>-android.aab`, and `SHA256SUMS.txt` with `--prerelease`.

#### TC-MOB-026: Mobile Parity Pack (Overhauled Coffee Theme, Scoped Sync, Global Search, Multi-Host Picker & Onboarding)
* **Platform Target**: `Mobile Only`
* **Modality**: `Automated`
* **Target Components**: `apps/mobile/src/constants/theme.ts`, `apps/mobile/src/services/database.ts`, `apps/mobile/src/services/backgroundSync.ts`, `apps/mobile/src/components/GlobalSearchModal.tsx`, `apps/mobile/src/components/MultiHostPickerStrip.tsx`, `apps/mobile/src/components/TourOverlay.tsx`, `apps/mobile/src/app/(tabs)/index.tsx`, `apps/mobile/src/app/(tabs)/settings.tsx`, `apps/mobile/src/app/onboarding.tsx`, `apps/mobile/__tests__/unit/parityFeatures.test.ts`
* **Expected Behavior**:
  1. `Colors.coffee` matches Extension tokens (`#15100c`, `#221914`, `#e09f5a`, `#22c55e`, `#fbbf24`, `#f87171`, `onPrimary: '#1a120c'`); `DEFAULT_MOBILE_SETTINGS.googleTasksListName === 'Noodle'`.
  2. `saveSyncResultToDatabase` and `triggerForegroundSync` accept `scope: 'all' | 'assignments' | 'recordings'`, updating only scoped tables and skipping Google Tasks/notifications on `'recordings'`-only syncs; narrowing `panoptoSyncFromDate` filters locally without syncing, while widening triggers `'recordings'` sync.
  3. Recordings views render `M:SS` / `H:MM:SS` duration badges (`formatRecordingDuration`), hide the `"Tracking host"` pill on followed recordings (showing `"Unfollowed"` only), and surface the inline multi-select `MultiHostPickerStrip`.
  4. `GlobalSearchModal` queries shared `searchNoodleItems` with colored course chips per result; Onboarding auto-preselects latest semester courses cleanly with inline lab pills, `classifySsoLoginError`, and Panopto start-date strip; `TourOverlay` renders 7 steps including Global Search with live personalized next deadline & unwatched recording counts.
* **Verification**: `pnpm --filter mobile run typecheck`, `pnpm --filter mobile test` (`__tests__/unit/parityFeatures.test.ts`, `foundation.test.ts`, `services.test.ts`, `screens.test.tsx`).

#### TC-EXT-PAR-01: Extension Parity Pack (Light/System Themes, Enhanced Grades Tab, Cross-Device Progress Mode & Localized Alerts)
* **Platform Target**: `Extension (Chrome & Firefox)`
* **Modality**: `Automated`
* **Target Components**: `apps/extension/src/index.css`, `apps/extension/src/shared/storage.ts`, `apps/extension/src/options/App.tsx`, `apps/extension/src/popup/Popup.tsx`, `apps/extension/src/background/serviceWorker.ts`
* **Expected Behavior**:
  1. `ExtensionSettings.theme` supports `'light'` and `'system'`, applying `body.theme-light` or reactive `matchMedia('(prefers-color-scheme: dark)')` theme resolution across Options and Toolbar Popup.
  2. `GradesTab` displays graded item & course count pills, Moodle Gradebook Total badges (`syncResult.gradeSummaries`), percentage sub-labels for non-100 scales, HTML-stripped feedback, and clickable course titles navigating to `CourseDetailView`.
  3. `semesterProgressMode` persists cleanly inside synced `ExtensionSettings`; `invalidateSsoSession` sends `sesskey` and Panopto `Logout.aspx?_t=...` with `cache: 'no-store'`; `checkAndNotify` localizes assignment/deadline notifications in Hebrew and English.
* **Verification**: `pnpm --filter extension exec tsc -b`, `pnpm --filter extension run build:chrome`, `pnpm --filter extension run build:firefox`, `pnpm run test:parity`, `pnpm --filter extension test`.

#### TC-MOB-027 / TC-PAN-11: Mobile Native Panopto Auto-SSO, Guest/Demo Rejection & Friendly Empty-Sync UX (`#70`)
* **Platform Target**: `Mobile & @tautracker/moodle-client`
* **Modality**: `Automated`
* **Target Components**: `packages/moodle-client/src/panoptoScraper.ts`, `packages/moodle-client/src/syncEngine.ts`, `apps/mobile/native/android/com/noodle/tau/NoodleNativeModule.kt`, `apps/mobile/src/services/nativeBridge.ts`, `apps/mobile/src/services/backgroundSync.ts`, `apps/mobile/src/hooks/use-app-state.tsx`, `apps/mobile/src/app/(tabs)/index.tsx`, `apps/mobile/src/app/(tabs)/recordings.tsx`, `apps/mobile/src/services/i18n.ts`, `packages/moodle-client/__tests__/panopto.test.ts`, `apps/mobile/__tests__/unit/screens.test.tsx`, `apps/mobile/__tests__/unit/services.test.ts`, `apps/mobile/__tests__/unit/releaseAndUpdate.test.ts`
* **Expected Behavior**:
  1. `ensurePanoptoAuthenticated` treats `/Auth/Login.aspx` redirects as unauthenticated, ignores public demo `Data.svc/GetSessions` results (`Open2019` / `Get Started with Panopto`), parses attribute-order-independent `<input>` forms, and falls back to `Auth/Login.aspx?instance=Moodle<year>&AllowBounce=true`.
  2. `NoodleNativeModule.ensurePanoptoSso` (bridged via `ensurePanoptoSsoNative` and wired to `onEnsurePanoptoAuth` in `backgroundSync.ts`) authenticates `.ASPXAUTH` automatically using `OkHttpClient().followRedirects(false)` + `WebView CookieManager` on first install and re-syncs.
  3. Neither `syncEngine.ts` nor `recordings.tsx` shows intimidating `"No recordings returned for folder ..."` copy, and Home/Recordings never display `"All recordings watched."` when 0 recordings exist (showing localized Panopto sign-in or date-range guidance instead).
* **Verification**: `pnpm run test:moodle-client`, `pnpm --filter mobile run typecheck`, `pnpm --filter mobile test --runInBand`.

#### TC-AUTH-KEEP-01: Persistent Moodle & Panopto Sessions + Account-Lockout Circuit Breaker
* **Platform Target**: `@tautracker/moodle-client` & `Extension (Chrome & Firefox MV3)`
* **Modality**: `Automated`
* **Target Components**: `packages/moodle-client/src/sessionKeepAlive.ts`, `packages/moodle-client/src/panoptoScraper.ts`, `apps/extension/src/shared/storage.ts`, `apps/extension/src/shared/messaging.ts`, `apps/extension/src/background/serviceWorker.ts`, `apps/extension/src/options/App.tsx`, `apps/extension/src/popup/Popup.tsx`, `packages/moodle-client/__tests__/sessionKeepAlive.test.ts`, `apps/extension/__tests__/sessionKeepAlive.test.ts`
* **Expected Behavior**:
  1. `touchMoodleWebSession` keeps `MoodleSession` alive via `core_session_touch` / `/my/` without calling `managetoken.php?action=resetwstoken` (preserving mobile `wstoken`) and without hitting Panopto `Logout.aspx`.
  2. Clicking or middle-clicking any Moodle (including multi-year archive paths like `/2025/`) or Panopto link in Options (`handleGlobalClick` / `auxclick`) or Popup routes through `ENSURE_AUTH_AND_OPEN_URL`, verifying/refreshing the target session cleanly (promoting CHIPS `.ASPXAUTH` cookies if partitioned) with a 3-minute verification TTL and 8-second pre-open timeout cap; non-TAU links (Zoom, `mailto:`, GitHub) open directly.
  3. On `WRONG_USERNAME_OR_PASSWORD` / NIDP DOM error (`injectedPanoptoLoginStep` single-submit guard or `onInvalidCredentials`), automated logins halt immediately (`credentialsInvalidatedAt` circuit breaker) until credentials are updated or cleared; `clearUserSession` tears down the `sessionKeepAlive` alarm and state.
  4. `ExtensionSettings.keepSessionsAlive` remains strictly machine-local (excluded from `NOODLE_SYNC_DATA` cloud sync).
* **Verification**: `pnpm run build:moodle-client`, `pnpm --filter @tautracker/moodle-client test`, `pnpm --filter extension test`, `pnpm --filter extension run build:chrome`, `pnpm --filter extension run build:firefox`.

#### TC-MOB-028: Mobile Persistent Sessions, `privatetoken` Autologin & In-App `AuthenticatedWebViewModal`
* **Platform Target**: `Mobile (Android + iOS fallback)` & `@tautracker/moodle-client`
* **Modality**: `Automated`
* **Target Components**: `apps/mobile/native/android/com/noodle/tau/NoodleNativeModule.kt`, `apps/mobile/src/services/nativeBridge.ts`, `apps/mobile/src/services/auth.ts`, `apps/mobile/src/services/backgroundSync.ts`, `apps/mobile/src/services/sessionKeepAliveStore.ts`, `apps/mobile/src/services/sessionKeepAlive.ts`, `apps/mobile/src/services/moodleLink.ts`, `apps/mobile/src/components/AuthenticatedWebViewModal.tsx`, `apps/mobile/src/hooks/use-app-state.tsx`, `apps/mobile/src/app/(tabs)/settings.tsx`, `apps/mobile/__tests__/unit/sessionKeepAlive.test.ts`
* **Expected Behavior**:
  1. `parseMoodleMobileTokenUrl` and `NoodleNativeModule.extractMoodleTokenFromUrl` preserve `privatetoken` alongside `wstoken`, and `resolveAutoLoginUrl` passes `privatetoken` to `client.getAutoLoginKey(privateToken)` without caching single-use keys.
  2. Tapping a Moodle or Panopto URL (`openMoodleUrl`) when `Platform.OS !== 'web'`, `keepSessionsAlive !== false`, and `AuthenticatedWebViewModal` is mounted opens in-app (`AuthenticatedWebViewModal` sharing Android `CookieManager` / iOS `sharedCookiesEnabled` `NSHTTPCookieStorage`, with fullscreen/PiP video and single-attempt NIDP handling); Zoom, `mailto:`, external hosts, `forceExternal: true`, `Platform.OS === 'web'`, or disabled `keepSessionsAlive` open externally via `Linking.openURL`.
  3. Native `INVALID_CREDENTIALS` in `backgroundSync.ts` aborts immediately without falling through to JS `ensurePanoptoAuthenticated`, trips the persistent circuit breaker, clears stored credentials, and surfaces `sessionExpired = true`.
  4. `AppState` transitions to `'active'` trigger `keepMobileSessionsAlive()` (throttled `>= 15` minutes) with single-flight deduplication and Settings `"Refresh Sessions Now"` controls.
* **Verification**: `pnpm --filter mobile run typecheck`, `pnpm --filter mobile test`.

#### TC-MOB-029: Mobile WorkManager Background Sync (`expo-background-task`), Configurable New Assignment & Threshold-Based Deadline Notifications (`#72`)
* **Platform Target**: `Mobile Only`
* **Modality**: `Automated`
* **Target Components**: `apps/mobile/app.json`, `apps/mobile/package.json`, `apps/mobile/assets/images/notification-icon.png`, `apps/mobile/src/app/_layout.tsx`, `apps/mobile/src/services/backgroundSync.ts`, `apps/mobile/src/services/notifications.ts`, `apps/mobile/src/services/settingsSyncService.ts`, `apps/mobile/src/hooks/use-app-state.tsx`, `apps/mobile/src/app/(tabs)/settings.tsx`, `apps/mobile/src/services/i18n.ts`, `apps/mobile/__tests__/unit/backgroundNotifications.test.ts`
* **Expected Behavior**:
  1. `registerBackgroundSyncTask()` registers `NOODLE_BACKGROUND_SYNC` via `expo-background-task` (`WorkManager` / `BGTaskScheduler`) with `minimumInterval` clamped in **minutes** (`>= 15`), skipping duplicate registrations and migrating cleanly off legacy `expo-background-fetch` tasks.
  2. Headless `NOODLE_BACKGROUND_SYNC` execution attempts `renewTokenSilently()` if no token is cached, snapshots pre-sync assignments before partial DB writes, awaits `notifyNewAssignments()`, `scheduleDeadlineNotifications()`, and `performGoogleTasksSync()` before returning `BackgroundTaskResult.Success`, and records `last_background_sync_at` / `last_background_sync_status`.
  3. Mobile notifications are strictly scoped to **new assignments** and **deadlines**: `notifyNewAssignments()` respects `notifyNewAssignments` and baseline/dedup guards; `scheduleDeadlineNotifications()` obeys `deadlineNotificationMode` (`all` = Yellow `dueDateGreenDays` + Red `dueDateYellowDays` + `24h`/`1h`; `urgent_only` = Red `dueDateYellowDays` + `24h`/`1h`; `off` = disabled) and reschedules automatically when thresholds change.
  4. `app.json` configures monochrome `./assets/images/notification-icon.png` with `#C47D4E` accent on `sync-updates`, and Settings displays background sync status, `"New assignments"` switch, `"Deadline reminders"` threshold mode pills, `"Send Test Notification"`, and device settings shortcut when denied.
* **Verification**: `pnpm --filter mobile run typecheck`, `pnpm --filter mobile test --runInBand`, `pnpm --filter mobile exec expo prebuild --platform android --no-install --clean`.

#### TC-SYNC-HARDEN-01: Sync Pipeline Serialization, Scoped Cache Integrity, Panopto/Zoom Hardening & Cross-View Display Consistency
* **Platform Target**: `@tautracker/moodle-client`, `Mobile`, & `Extension (Chrome & Firefox)`
* **Modality**: `Automated`
* **Target Components**: `packages/moodle-client/src/{syncEngine,panoptoScraper,zoomScraper,googleTasksSync}.ts`, `packages/moodle-client/src/strategies/{fallbackRunner,restStrategy}.ts`, `apps/mobile/src/services/{backgroundSync,database,sessionKeepAlive,notifications,googleTasks}.ts`, `apps/mobile/native/android/com/noodle/tau/NoodleNativeModule.kt`, `apps/mobile/src/{hooks/use-app-state.tsx,components/TrackedCoursesSection.tsx,components/SyncProgressBanner.tsx,app/(tabs)/index.tsx,app/(tabs)/assignments.tsx,app/(tabs)/recordings.tsx,app/course/[id].tsx}`, `apps/extension/src/{shared/storage.ts,shared/dateUtils.ts,background/serviceWorker.ts,background/localFsSync.ts,popup/Popup.tsx,options/App.tsx,options/PanoptoStaffEditor.tsx}`
* **Expected Behavior**:
  1. `runSync` preserves cached completion/hidden locks on `scope: 'assignments'`, hides `gradeishidden` items from `gradeSummaries`, applies `LATE_BOX_REGEX` + `rawOrderMap` sorting before Level 2 `onPartialSync`, and rejects mismatched Tier 3 `discoverCourseFolderFromBrowse` folder names even on numeric course code queries while surviving `%` characters (e.g., CSS `100%`) in course HTML.
  2. Mobile `database.ts` prevents duplicate Zoom `meetings` rows on partial `hasMeetingError`, preserves out-of-scope warnings across scoped syncs, and treats future `cutoffDate` grace periods as urgent (`bucket: 0`) in `getDeadlineSortBucket`.
  3. Extension `setSettings` serializes concurrent writes cleanly without losing keys, `getDueTextAndClass` guards invalid dates cleanly (`badge-muted`), and unmarked `"Mark as To Do"` assignments render due countdowns/overdue states uniformly across Extension and Mobile dashboards.
* **Verification**: `pnpm run test:moodle-client`, `pnpm run build:moodle-client`, `pnpm --filter mobile run typecheck`, `pnpm --filter mobile test --runInBand`, `pnpm --filter extension test -- --runInBand`, `pnpm --filter extension run build:chrome`, `pnpm --filter extension run build:firefox`.

#### TC-BUGFIX-AUDIT-01: Full-Codebase Security, Concurrency, Lifecycle & Parity Audit Verification
* **Platform Target**: `@tautracker/moodle-client`, `Extension (Chrome & Firefox)`, `Mobile`, `Website & Feedback Server`, & `Scripts/CI`
* **Modality**: `Automated`
* **Target Components**:
  - `packages/moodle-client`: `strategies/restStrategy.ts`, `moodleApi.ts`, `localFsPlanner.ts`, `syncEngine.ts`, `courseGrouping.ts`, `zipBuilder.ts`, `googleTasksSync.ts`, `sessionKeepAlive.ts`, `panoptoScraper.ts`, `zoomScraper.ts`, `__tests__/{panopto,zoom,fallbackStrategies,settingsSync,localFsPlanner,courseGrouping,zipBuilder,googleTasks,sessionKeepAlive,scopedSync}.test.ts`
  - `apps/extension`: `background/{serviceWorker,localFsSync}.ts`, `services/fs/{FileSystemProvider,ChromiumFsaProvider,FirefoxDownloadsProvider}.ts`, `shared/{storage,mimeUtils,whatsNew}.ts`, `popup/{Popup.tsx,Popup.css}`, `options/{App,LocalFsSettingsSection,PanoptoStaffEditor}.tsx`, `manifest.json`, `vite.config.ts`, `__tests__/{sessionKeepAlive,FirefoxDownloadsProvider,ChromiumFsaProvider,localFsSync,whatsNew,mimeUtils}.test.ts`
  - `apps/mobile`: `native/android/com/noodle/tau/NoodleNativeModule.kt`, `plugins/withNoodleNative.js`, `src/services/{auth,sessionKeepAlive,backgroundSync,database,notifications,settingsSyncService,fileDownloadService,googleTasks,moodleLink}.ts`, `src/hooks/use-app-state.tsx`, `src/app/{+native-intent.tsx,course/[id].tsx,(tabs)/assignments.tsx,(tabs)/recordings.tsx,(tabs)/grades.tsx}`, `src/components/{AuthenticatedWebViewModal,SsoWebViewModal,animated-icon,ManageCoursesModal,ColorPalettePickerModal,GlobalSearchModal}.tsx`, `__tests__/unit/{releaseAndUpdate,sessionKeepAlive,backgroundNotifications,foundation}.test.ts`
  - `website/feedback-server/server.mjs`, `website/feedback-server/server.test.mjs`, `website/app.js`, `website/index.html`, `scripts/{package-source,build-releases}.py`, `.github/workflows/release-extension.yml`
* **Expected Behavior**:
  1. `RestMoodleStrategy` strips `/webservice/rest/server.php` via `getRootUrl()` so default `baseUrl` never leaks into `instanceUrl`, routes root-fetched courses (including Semester A `currentYear + 1` and prior-year-named root courses) to root `baseUrl`, tries raw JSON first and rethrows malformed `NOODLE_SYNC_DATA` parse failures, and restricts cooldown lockouts to `enableScraping === true`; `zoomScraper.ts` serializes shared-cookie LTI launches (`withZoomLtiMutex`), scopes `CookieJar` by `(domain, path, name)` + domain-precedence + expiry, handles post-init SAML tokens, and parses balanced JSON arrays past regex literals; `panoptoScraper.ts` fans out `inFlightMoodleWebSessionLogins` results/callbacks to all waiters, requires positive auth markers when no `.ASPXAUTH` cookie was observed, and filters OAuth LTI nonces out of `extractPanoptoFolderId`; `localFsPlanner.ts` pre-reserves `existingManifest` paths against newly added same-name files; `syncEngine.ts` gates Stage 3 `onPartialSync` `recordings` against Panopto errors.
  2. Extension injects NIDP credentials strictly in `world: 'ISOLATED'` (`allFrames: false`, exact `nidp.tau.ac.il` host), checks `sessionEpoch` across async auth/sync boundaries (including auto-relogin catch), merges `settings_local` vs `storage.sync` per-key by timestamp (`updateSettings()`), prevents infinite `storage.onChanged` settings-sync loops via `lastSyncedTimestampsJson`, clears `LOCAL_FS_RESUME_ALARM` on `needs_auth`/`needs_permission`, warms verified Firefox `downloadId` mappings (`warmVerifiedIds`) for synchronous `downloads.open()` user activation, blocks extension-origin `blob:` previews for active `.html`/`.svg`/`.xml`/`.mhtml` in `App.tsx`, `ChromiumFsaProvider`, and `mimeUtils.ts`, and hoists all React hooks above early returns (`Popup.tsx`, `CoursesConfigTable`, `SettingsTab`).
  3. Mobile returns `null` (not `false`) from `+native-intent.tsx` on OAuth redirects, encodes non-colliding prerelease/4-segment Android `versionCode = (major*100000 + minor*1000 + patch*10 + fourth)*100 + channelOffset`, enforces shared `authSessionEpoch` + `ssoAuthLock` + `cookieClearEpoch` across native/JS SSO and login/reconnect flows, clears `google_tasks_client_secret` on logout, adds `PRAGMA busy_timeout = 5000` and preserves migration flags on logout, sorts/caps selective `deadline_*` notifications (60 iOS / 100 Android), routes all schemes through `AuthenticatedWebViewModal`/`SsoWebViewModal` (`originWhitelist={['*']}`) with Android-only `goBack()`, renders Manage Courses color picker via `inlineOverlay` with `ScrollView` drag locking, and unmounts `AnimatedSplashOverlay` cleanly via `useMemo` Keyframe.
  4. `website/feedback-server/server.mjs` ignores spoofed proxy headers unless `TRUST_PROXY` is explicitly set (preferring rightmost `X-Forwarded-For` under `'nginx'`), enforces per-IP limits before incrementing global burst quotas, caps IP tracking maps (`maxTrackedIps`), enforces a global `/api/feedback/list` rate limit (`429`), and skips malformed JSONL lines cleanly; `scripts/package-source.py` bundles `scripts/build-releases.py` for standalone Firefox AMO source verification.
  5. **Round 3 Audit & PR #77 Integration**: `fallbackRunner.ts` never wedges `tokenRefreshPromise` when `getMobileToken` is absent and honors `noFallback` on malformed `NOODLE_SYNC_DATA` JSON; `syncEngine.ts` keeps cached late-submission boxes unlocked and preserves `submittedAt` on `scope: 'assignments'`; `statistics.ts` honors user completion overrides alongside `a.isCompleted`, scopes `gradeItemDateByCmid` by course ID, and checks `sourceCourseId` in `excludedCourseIds`; Firefox `warmVerifiedIds` shares verified download IDs across provider instances; Extension & Mobile keep-alive/sync/settings services enforce epoch isolation across chained continuations, follow-up pushes, and logout cleanup; Extension Popup records `watchedRecordingsAt` and Mobile `assignments_v2` preserves `submitted_at`/`graded_at`.
* **Verification**: `pnpm run build:moodle-client`, `pnpm --filter @tautracker/moodle-client test`, `pnpm --filter extension test`, `pnpm --filter extension run build:chrome`, `pnpm --filter extension run build:firefox`, `pnpm --filter mobile run typecheck`, `pnpm --filter mobile test`, `node --test scripts/verify-release.test.mjs website/feedback-server/server.test.mjs`.

#### TC-PROG-REL-01: Relative Progress Window, Stacked Micro-Ribbons & Settings (`#76`)
* **Platform Target**: `@tautracker/moodle-client`, `Extension (Chrome & Firefox)`, `Mobile (Expo)`
* **Modality**: `Automated`
* **Target Components**: `packages/moodle-client/src/statistics.ts`, `packages/moodle-client/src/settingsSync.ts`, `apps/extension/src/options/RelativeProgressBar.tsx`, `apps/extension/src/options/App.tsx`, `apps/mobile/src/components/RelativeProgressTrack.tsx`, `apps/mobile/src/app/(tabs)/index.tsx`, `apps/mobile/src/app/(tabs)/settings.tsx`
* **Expected Behavior**:
  1. Settings exposes an opt-in Relative Progress toggle (default `false`) and a numeric up/down stepper for window `N` days clamped to `[1, 15]` (default `7`) via `clampRelativeProgressDays`.
  2. `calculateRelativeProgress` evaluates Assignments over the symmetric `[now - N, now + N]` deadline window, Recordings over the past `N` days (`publishedDate`), and Total over both combined.
  3. When enabled, the Semester Progress bar renders two stacked `4px` micro-ribbons separated by a `1px` gap (top = Semester, bottom = Relative `N` days) with theme-aware semantic tinting (`ahead`, `on_pace`, `behind`, `empty`), flush alignment when equal, and no delta badge.
* **Verification**: `pnpm --filter @tautracker/moodle-client test -- __tests__/statistics.test.ts`, `pnpm --filter extension test`, `pnpm --filter mobile test`.

#### TC-STAT-01: Timestamp Capture, `watchedRecordingsAt` Sync, Dashboard Insights Strip & Statistics Tab (`#76`)
* **Platform Target**: `@tautracker/moodle-client`, `Extension (Chrome & Firefox)`, `Mobile (Expo)`
* **Modality**: `Automated`
* **Target Components**: `packages/moodle-client/src/syncEngine.ts`, `packages/moodle-client/src/statistics.ts`, `apps/extension/src/options/StatisticsTab.tsx`, `apps/extension/src/shared/storage.ts`, `apps/extension/src/background/serviceWorker.ts`, `apps/mobile/src/services/database.ts`, `apps/mobile/src/services/settingsSyncService.ts`, `apps/mobile/src/components/DashboardInsightsStrip.tsx`, `apps/mobile/src/app/(tabs)/statistics.tsx`
* **Expected Behavior**:
  1. `syncEngine` captures `Assignment.submittedAt` and `Assignment.gradedAt` / `CourseGradeItem.gradedAt` with zero extra Moodle API calls, and Mobile `database.ts` persists `submitted_at` and `graded_at`.
  2. `watchedRecordingsAt` updates atomically on recording watch/unwatch, prunes to a rolling 90-day window & active `watchedRecordings` via `pruneWatchedRecordingsAt`, and syncs cross-device through `NOODLE_SYNC_DATA`.
  3. `computeDashboardStatistics` computes all 7 v1 statistics (excluding early-vs-late grade correlation) with minimum sample guards and KISS natural-language copy (no statistical jargon).
  4. The Dashboard Insights Strip spans full container width while keeping its clickable highlight box sized to content, transitioning smoothly with fade-in/fade-out animations via vertical dots, bounded up/down arrows, mouse-wheel cycling (non-passive `wheel` listener while hovering), and 7-second auto-scroll paused on hover; tapping an insight navigates to the Statistics tab and highlights the matching card, with larger widescreen grid cards and persisted Grid/List layout toggle across Dark, Noodle, Coffee, and Light themes in Hebrew (RTL) and English.
* **Verification**: `pnpm --filter @tautracker/moodle-client test`, `pnpm --filter extension test`, `pnpm --filter extension run build:chrome`, `pnpm --filter extension run build:firefox`, `pnpm --filter mobile run typecheck`, `pnpm --filter mobile test`.
