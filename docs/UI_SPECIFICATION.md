# Noodle — Cross-Platform UI Design Specification

This specification documents every UI screen, component, configuration setting, and state transition required for the Noodle user experience. It serves as a unified reference to ensure layout, behavior, and styling parity between the Chrome Extension options page and the React Native mobile app.

---

## 1. Onboarding & Authentication Views

### A. Step 1: Moodle Login Screen
The entry point for unauthorized users. It captures Moodle credentials and initiates the SSO redirect handshake.

*   **Header Section**:
    *   **Noodle Logo**: Responsive brand mark centered at the top. Max-width `1080px` in CSS (scales to fill available container bounds).
    *   **App Name**: `<h1>Noodle</h1>` using the accent gradient typography.
    *   **Description**: Localized text prompting credentials input.
    *   **Language Selector**: Dropdown menu at the top corner (RTL/LTR toggling). Swaps the translation locale and structural direction of the page layout.
*   **SSO Login Form**:
    *   **Username Field**: Text input.
    *   **Israeli National ID Field**: Text input (requires ID format validation).
    *   **Password Field**: Secure password input (toggable visibility recommended).
    *   **Remember Me Checkbox**: Toggle to save credentials in local secure storage.
    *   **Submit Button**: Primary action button labeled "Connect to Moodle".
        - *Active State*: Triggers SSO token capture.
        - *Loading State*: Text changes to "Connecting..." with a spinner; input fields are disabled.
*   **Status Indicators**:
    *   **Toast Notifications**: Bottom-floating toast alerts for error responses (e.g. "Invalid credentials", "Connection timeout").

### B. Step 2: Course Selection Screen
Presented immediately after successful authentication or when manually triggered from course settings.

*   **Header Section**:
    *   **Title**: "Select Courses to Track".
    *   **Subtitle**: Description informing users that only selected courses will populate their dashboard and Google Tasks.
*   **Course List Layout**:
    *   **Grouped Semester Headers**: Section separators displaying academic terms (e.g. "Semester A - 2025", "Semester B - 2025", "Summer - 2025").
    *   **Course Card**: Clickable layout card for each course:
        - **Checkbox**: Check indicator aligning with selection state.
        - **Course Code**: Academic reference code (e.g., `0368-1118`).
        - **Course Full Name**: Official title from Moodle.
        - **Press/Click Behavior**: Toggles selection state. Selected cards change background border color to the primary theme color.
        - **Laboratory Course Prompt**: Selecting a course containing `"מעבדה"` in its name detects the laboratory keyword and presents a confirmation prompt offering to automatically hide all of its assignments to prevent clutter from extensive catalogs of optional or unassigned lab experiments (while allowing manual unhiding later).
*   **Footer Action Bar**:
    *   **Start Tracking Button**: Prominent primary button displaying: "Start Tracking (X Courses)" where X is the count of selected courses. Disabled if X = 0.
    *   **Import Configuration Button**: Secondary button/file picker icon to restore profile configurations from a JSON backup.

---

## 2. Navigation Layout & Shell

### A. Navigation Sidebar (Desktop Options Page)
*   **Header**: Scaled Noodle Logo (`108px` expanded, transitions to `54px` when collapsed) and "Noodle" application title (`1.45rem` bold font).
*   **Extension Bar Action Icon**: High-contrast, full-bleed icons (`16px`, `32px`, `48px`, `128px`) generated with 95–100% canvas height coverage so the noodle bowl is prominent, sharp, and bold on browser toolbars.
*   **Navigation Layout Parity (Extension Sidebar vs. Mobile Responsive Cockpit: 6-Tab Swipeable Portrait / 5-Tab Landscape Tablet)**:
    - **Extension Options Sidebar (`apps/extension`)**: Collapsible sidebar (`240px` expanded / `72px` collapsed) with `Dashboard`, `Assignments`, `Recordings`, `Grades`, `Settings`, `About`, `Take Tour` button, optional Store Update Banner, and Disconnect footer.
    - **Mobile Responsive Cockpit (`apps/mobile`)**: Expo Router cockpit with push navigation to `course/[id]` and `onboarding`, plus an RTL-aware top safe-area `"Session Expired — Reconnect"` banner (`app/_layout.tsx`) surfaced when `sessionExpired` is true without stored credentials, opening `SsoWebViewModal` (`mode="moodle"`) -> `reconnectWithToken` (**C5**):
      - **Phone & Portrait Tablet (`!isLandscapeTablet`)**: **6-tab** anchored bottom bar (`bottom-tab-bar`) and 1:1 UI-thread horizontal swipe order **`Home` (`(tabs)/index`) -> `Courses` (`(tabs)/courses`) -> `Assignments` (`(tabs)/assignments`) -> `Recordings` (`(tabs)/recordings`) -> `Grades` (`(tabs)/grades`) -> `Settings` (`(tabs)/settings`)** (About & Guided Tour integrated into Settings), driven by a custom `withLayoutContext` + `TabRouter` navigator with `Gesture.Pan()` + `react-native-reanimated` (`tabs-swipe-container`, velocity-inherited spring snap, RTL-reversed visual track, anchored bottom bar outside the swipe viewport, and RNGH `ScrollView` priority for `RtlHorizontalScrollView` filter strips) (**C2, D4**), single-column stacked Hero queues (initially capped to top 5 items on Home with inline `"View all (N)"` / `"Show less"` expand-in-place toggles and first-sync loading skeletons, **D1, D2, D3**), bottom-sheet modal `AssignmentDetailSheet`, stacked Calendar, and 3-segment Course Detail.
      - **Landscape Tablet (`isLandscapeTablet`: `width > height && width >= 768 && shortestEdge >= 600`)**: **5-tab** Extension-style collapsible `220px`/`68px` sidebar omitting `Courses` (`href: null` + `/courses` -> `/` redirect on orientation change) and keeping `TrackedCoursesSection` directly on `Home` (`(tabs)/index`), with the sidebar collapse button (`sidebar-toggle-btn`, `"Collapse"` / `"צמצם תפריט"`) positioned at the **bottom-left (`sidebarFooter`)** and the Noodle logo mark centered in `sidebarHeader` (**E3, C2**), inline Master–Detail task split pane in Dashboard Upcoming To-Do Queue, `onLayout`-measured 2–3 column course cards, split Calendar, and 2-column Course Detail.

### B. Resizable Dashboard Container & Edge Dividers
* **Default Width**: `1200px` centered within the main viewport for optimal reading density.
* **Edge Drag Handles**:
  - Subtle, symmetrical vertical dividers (`.content-resize-handle`) along the outer left and right edges.
  - Hovering or dragging reveals an accent line (`var(--primary)`) and a floating frosted-glass pill (`.resize-handle-pill`) showing live pixel width (e.g., `⋮ 1200px`) and guidance tooltip.
  - Symmetrical resizing calculates distance from the viewport center line (`Math.abs(e.clientX - centerX) * 2`), working seamlessly in both LTR and RTL directions.
  - Double-clicking either handle instantly resets the container width back to `1200px`.
  - Automatically persists the chosen width in `localStorage` (`noodle_dashboard_max_width`).
* **Settings Control**: Companion range slider and 1-click "Reset to 1200px" button in the Settings tab under Appearance.

---

## 3. Dashboard Tab (v4 Home View)

* **Header Strip & Subtle Sync Progress Window (`.sync-progress-window`)**:
  - Minimalist SVG sync icon with smooth spinning animation during synchronization (`.spinning-sync-icon`) across both Dashboard and Extension Toolbar Popup (`Popup.tsx`), strictly adhering to zero-emoji design guidelines.
  - Clicking the "Sync now" button (`.header-sync-btn`) triggers synchronization and toggles a subtle, non-overlapping floating progress tray (`.sync-progress-window`) docked in the bottom corner (`bottom: 1.5rem; inset-inline-end: 1.5rem; width: 248px;`).
  - Because it is docked in the bottom viewport corner with a compact width of 248px, it never overlaps the header, search bars, assignment filters, or dashboard cards.
  - Conforms natively to active theme styling:
    * **Noodle Theme**: Warm cream translucent glass (`rgba(253, 246, 240, 0.96)`), warm terracotta borders (`rgba(194, 112, 68, 0.22)`), and dark text.
    * **Coffee Theme**: Deep espresso translucent glass (`rgba(34, 25, 20, 0.94)` over `#15100c`), warm caramel crema primary (`#e09f5a`), emerald green secondary (`#22c55e`), and high-contrast `#1a120c` active button ink across both Extension and Mobile.
    * **Dark Theme**: Dark slate translucent glass (`rgba(24, 25, 36, 0.95)`), subtle white borders (`rgba(255, 255, 255, 0.1)`), and indigo accents.
    * **Light & System Themes (`body.theme-light` / `Colors.light` & `system`)**: Clean crisp surface palette (`#f8fafc` canvas, `#ffffff` cards, `#0f172a` ink, `#4f46e5` primary, `#cbd5e1` borders) plus automatic OS `prefers-color-scheme` resolution (`system`) supported identically across Extension and Mobile.
  - The window presents discrete, step-by-step progress tracking:
    1. **User Information & Authentication** (`sync_task_init`)
    2. **Enrolled Courses & Academic Routing** (`sync_task_mapping`)
    3. **Assignments & Quizzes Global Manifest** (`sync_task_global_fetch`)
    4. **Course Contents, Files & Media** (`sync_task_courses`) with live scanned counter (`X / Y courses scanned`)
    5. **Activity Submissions & Attempt Statuses** (`sync_task_activities`) with live verified counter (`X / Y activities checked`)
    6. **Panopto Recordings** (`sync_task_panopto`, conditionally rendered when Panopto integration is enabled) with live recording counter (`X / Y courses scanned`)
    7. **Finalizing, Late-Box Heuristics & Cache** (`sync_task_finalizing`)
  - Each task displays a state badge: pending neutral dot (`.sync-task-dot`), active spinning indicator (`.sync-task-badge.active`), completed green checkmark (`.sync-task-badge.done`), or error badge (`.sync-task-badge.failed`).
  - Window footer displays live stage message and overall completion percentage.
  - **Collapsible Mini Dock & Outside-Click Collapse**:
    * An exclusive chevron arrow button (`.sync-window-collapse-btn`) in the header (without an X close button) allows collapsing the progress window to the bottom corner.
    * Clicking anywhere outside the window automatically collapses it into a compact, minimal floating pill (`.sync-progress-collapsed`) displaying the spinning sync icon, live progress percentage, and an expand arrow.
    * Clicking anywhere on the collapsed pill or on the header "Sync" button while sync is in progress expands it back to the full progress window.
  - **Automatic Dismissal on Completion**: On Extension, both the expanded window and collapsed dock automatically close 2.5 seconds after synchronization finishes. On Mobile (`SyncProgressBanner.tsx`, **E7**), starting a sync keeps `syncWindowVisible` closed until the user taps `"Sync Now"` while a sync is actively running (`openSyncWindow`), and completion dismisses the banner immediately with no 2.5-second post-complete linger (while preserving dismissible non-auth sync error banners).
  - **Mobile Header Streamlining (`(tabs)/index.tsx`)**: Mobile Home displays the official Noodle icon mark (`dashboard-header-logo`, **E9**) and `"Sync Now"` button only in the greeting header (top-right Tour button removed per **E4**; `"Manage Courses"` moved to `TrackedCoursesSection` header per **E5**).
  - **Anti-Jitter Stage Boundaries**: Sync results are emitted atomically at complete stage boundaries (Level 1: Course Contents Complete, Level 2: Activities & Submissions Complete, Level 3: Panopto Complete) rather than per-item. This eliminates page jitter, layout shifts, jumping assignment cards, and progress bar thrashing.
  - **Silent Background Synchronization**: Automatic periodic syncs (triggered via alarms or extension startup) execute in the background with only the spinning sync icon animating on the header button (`.spinning-sync-icon`), keeping the `.sync-progress-window` closed unless explicitly opened by a manual user click (`handleManualSync`).
  - Header subtitle cleanly displays the "Last synced: ..." timestamp without a countdown timer. Theme controls are centralized in Settings for a clutter-free header.

### A. Hero Action Strip
The top of the dashboard features a focused action strip designed for rapid orientation and zero-anxiety productivity:
1. **Upcoming To-Do Queue ("תור משימות קרובות")**:
   - Primary card listing imminent tasks with smooth internal scrollbar.
   - **Closest Task Flowing Edge Glow**: The single nearest pending deadline features an animated, smoothly flowing border light beam (`.closest-task-glow` / `@keyframes flow-glow-beam`) with a purple-to-orange gradient traveling continuously around the card perimeter using a masked `conic-gradient` and dual drop-shadow glow. Tasks remain collapsed by default for maximum density and clutter-free scanning. On Mobile, `ClosestTaskGlowWrap` (`NoodleAnimations.tsx`, **E2**) matches this subtle appearance using a `1.25px` border-aligned SVG stroke (`padding: 0`), `18%` perimeter arc, `4500ms` cycle, soft `stopOpacity` (`0.15` -> `0.55` -> `0.15`), and faint `rgba(160, 73, 119, 0.14)` base border.
   - **Exclusion & Sorting Filters**: Automatically excludes completed tasks (both Moodle-submitted and manually marked done) as well as hidden assignments.
   - Tasks are partitioned: future-dated tasks $\rightarrow$ tasks without deadlines $\rightarrow$ overdue tasks. Tasks without a deadline are explicitly included in the queue with stable deterministic ordering.
   - **Late Submission Grace Period Clock Indicator**: If an assignment has an extended cutoff date (`hasGracePeriod(assignment) === true`), a delicate vector SVG clock icon (`.grace-period-clock-icon`) is rendered alongside the due date. Hovering reveals a localized tooltip: `"מטלות באיחור יתקבלו עד {date}"` / `"Late assignment accepted til {date}"`. (No emojis used).
   - **Unified Master–Detail Split Pane (`.queue-card.is-split` / `.queue-detail-pane`)**: Clicking any item in the queue splits the `.queue-card` horizontally into two side-by-side panes (`.queue-master-pane` for the scrollable task list and `.queue-detail-pane` for the selected assignment's details) without changing the `310px` vertical card height or causing page layout shifts. The opened detail pane is framed by a border in the course's color (`border: 1.5px solid <courseColor>; border-inline-start-width: 4px`) and contains:
     - **Pinned Header (`.queue-detail-header`)**: Course color dot + name, subject/topic pill, deadline urgency badge, grace period clock icon, close `✕` button (`.queue-detail-close-btn`), and full 2-line assignment title.
     - **Scrollable Middle Body (`.queue-detail-body`)**: Vertical file columns for assignment prompt attachments, course subject files (`קבצי הנושא`) matching the task's course and topic section, and submitted files chips (or a clean empty state when no files are attached).
     - **Pinned Action Footer (`.queue-detail-footer`)**: "עבור לקורס" (`go_to_course`), text-only "סמן כבוצע / כלא הושלם" (`mark_done`) with an explanatory hover tooltip noting that Moodle submissions update automatically on sync, "הסתר / בטל הסתרה" (`hide_assignment`), and prominent "הגש במודל ↗" (`submit_assignment`). Collapsed assignment rows in the Dashboard Queue, Assignments Tab, and Course Page also include a compact `.queue-delete-btn` (`<TrashIcon />` / `<EyeIcon />`) that moves irrelevant or bonus tasks into the hidden assignments list and excludes them from grades and progress without deleting them from storage.
2. **Catch-Up Recordings Queue ("השלמת שיעורים")**: When Panopto integration is active, renders alongside the upcoming tasks queue in a balanced grid (`repeat(2, minmax(0, 1fr))` by default, widening the split tasks card to `2.05fr 0.95fr` when a task is open) with synchronized height, scrollable unwatched lecture/recitation queue, quick `✓` watched button, and `.queue-delete-btn` (`<TrashIcon />`) to move irrelevant recordings into the course's hidden recordings list.

### B. Live Session & Progress Bar
* **Multi-Zoom Active Strip**: When one or more courses have live sessions running (`● פעיל כעת`), a prominent live meeting strip appears directly beneath the hero strip, strictly filtering out hidden or uninterested meetings.
* **Semester Progress**: Compact single progress card (`.semester-progress-card`) with a 5-option segmented multiswitch on Extension (`.view-mode-toggle-group.semester-progress-switch`, matching the Courses card switcher and persisted in `localStorage` `noodle_semester_progress_mode`, defaulting to `Total`) across **Lectures**, **Recitations**, **Assignments**, **Total**, and **All**. On Mobile (**E6**), renders a compact press-to-open dropdown selector pill (`semester-progress-mode-btn`) displaying the active mode and chevron; pressing it opens `semester-progress-mode-menu` with the 5 categories and closes immediately upon selection. Single-category views render a full-width progress bar (`.semester-progress-single`), while **All** expands `.semester-progress-grid` showing all four bars together, with inline SVG icons and exact `done/total (pct%)` counts respecting hidden items, `panoptoEnabled`, and per-course host filters.

### C. My Tracked Courses ("הקורסים שלי")
* **Placement & Deterministic Course Order**: Predictable, clean list of tracked courses. On Mobile (**C2**), `TrackedCoursesSection` (`TrackedCoursesSection.tsx`) renders on the dedicated **`Courses` tab (`(tabs)/courses.tsx`)** in phone/portrait layouts and directly on **`Home` (`(tabs)/index.tsx`)** in landscape tablet mode (`isLandscapeTablet`).
* **View Options Toggle & Manage Courses Trigger (`E5`)**: Segmented switcher ("רשימה" / "List" vs "כרטיסים" / "Cards") allows toggling between a vertical rows list and a responsive card grid (`.courses-cards-grid`), persisted in local storage. On Mobile, `"Manage Courses"` (`dashboard-manage-courses-btn`) is grouped horizontally (`gap: 8`) beside the `"Cards / List"` segmented switcher in `coursesHeader` (**E5**).
* **Manage Courses Modal & Pastel Palette / Gradient CTA (`E1`, `C4`)**: A signature purple-orange gradient action button (`.manage-courses-trigger-btn`) featuring a clean `<BookOpenIcon size={13} />` opens a centered frosted-glass modal partitioned into semester groups, with course code/full name, display nickname text inputs, color pickers, and tracking checkboxes. On Mobile, `NoodleGradientButton` (and gradient `AnimatedProgressBar`) applies React Native 0.85 native `experimental_backgroundImage` / Web `backgroundImage` CSS linear gradients (backed by solid fallback `backgroundColor`) directly on `<Pressable>` with padding on an inner content view, guaranteeing full-bleed gradients with zero Android Fabric `<Svg>` offset (**E1**), and course color selection (`ManageCoursesModal.tsx`, `onboarding.tsx`) uses the curated 14-color pastel `COURSE_COLOR_PALETTE` (`#E58C7A`–`#A69382`) with `getReadableTextColor` WCAG checkmarks and a `+` / `<PaletteIcon />` button opening `ColorPalettePickerModal` (2D HSV SV canvas, 360° Hue slider, 36-tile `SPECTRUM_GRID_COLORS`, live card preview, `#RRGGBB` input) (**C4**).
* **Dual View Modes (List & Cards)**:
   - **List Mode**: Single horizontal flex row with course info, breakdown statistics, progress bar, next task, and 1-click navigation buttons ("Assignments", "Go to Course" featuring the signature 135deg `#5b48b6` -> `#a04977` -> `#d46337` gradient CTA).
   - **Cards Mode**: Clean 3-row layout partitioned into maximum 3 cards per row (`repeat(3, minmax(0, 1fr))` on desktop & wide landscape tablets, adapting to 2-column paired cards in vertical/portrait mobile & tablet views so course tiles stay compact and scannable):
     - **1st Row**: Course display title + real title/code with color indicator (`4px` start border + course-colored title) on the start side (clicking anywhere on the card smoothly navigates to the course).
     - **2nd Row**: Next task preview with due date (`.course-card-next-task`) and secondary "Assignments" button (`.course-card-assignments-btn`).
     - **3rd Row**: Stat breakdown pills for assignments, lectures, and recitations (`.course-card-gaps` displaying amber `#f59e0b` when pending gaps exist and emerald `#10b981` when clear), and an animated overall course progress bar with percentage (`.course-card-progress-box`).
* **Direct Navigation**: Course cards and list rows are clean, focused overview cards with no clutter or collapse/expand accordion. Clicking anywhere on a card smoothly navigates directly to the comprehensive course detail page.

---

## 4. Dedicated Assignments Tab ("מטלות")

A dedicated full-page assignment feed providing comprehensive management of all academic tasks:
* **Filter Bar**:
  - **Full Text Search**: Immediate debounced filter by assignment or course name.
  - **Filter Checkboxes**: Real-time filters for Pending ("לביצוע", keeping unsubmitted assignments within an active `cutoffDate` grace period visible alongside upcoming tasks), Past ("עברו"), Completed ("הושלמו"), and Hidden ("מוסתרים").
  - **Calendar View Toggle Button (`📅 תצוגת לוח שנה` / `📅 Calendar View`)**: Toggles an interactive split-pane monthly calendar alongside the assignments list.
* **Split-Pane Calendar View (`.assignments-workspace.calendar-open`)**:
  - Shrinking the width of the feed (`grid-template-columns: minmax(340px, 1.05fr) minmax(420px, 0.95fr)`), a sticky interactive calendar pane (`ScheduleCalendarPane`) appears on the side.
  - Supports **Monthly** and **Weekly** view modes via a segmented `.calendar-mode-switcher` control persisted under `localStorage.noodle_calendar_view_mode`:
    - **Monthly Mode**: 7-column month grid displaying prev/today/next month navigation (`◀`, `היום` / `Today`, `▶`) and color-coded `.calendar-assign-pill` pills. When an assignment has a late submission grace period, the pill displays `.calendar-pill-clock` and extends the tooltip (`Late assignment accepted til {date}`).
    - **Weekly Mode**: 7-column day card grid (`.calendar-week-grid` with `min-height: 180px` `.calendar-week-day-card` columns) showing prev/today/next week navigation and full non-truncated `.calendar-week-item-card` entries (course accent bar, display name, Lecture/Recitation or Assignment badge, full title, host/time metadata).
  - Includes an optional cross-overlay toggle (`.calendar-overlay-toggle`: `"הצג גם הקלטות" / "Also show recordings"` in Assignments; `"הצג גם מטלות" / "Also show assignments"` in Recordings) to overlay Panopto recordings and assignment deadlines on the same schedule. Clicking an overlay item switches to its corresponding tab and focuses it.
  - Clicking any item pill in the calendar automatically enables its status filter if currently unchecked, expands/highlights its card in the feed, and smoothly scrolls it into view.

---

## 4B. Dedicated Recordings Tab ("הקלטות")

A full-page Panopto recording feed complementing the Assignments tab (`RecordingsTab`), built exclusively with inline SVG vector icons (zero unicode emojis):
* **Panopto Disabled & Permission States**:
  - When `settings.panoptoEnabled` is `false`, renders an empty-state card with `<VideoIcon />` and a direct **"Open Settings"** button.
  - When enabled without granted Panopto host permission, surfaces `.panopto-permission-banner` with a 1-click grant CTA.
* **Filter Bar**:
  - **Search & Course Selector**: Text filter matching recording title, host name, section name, or course name paired with a course `<select>` (`All Courses` + tracked courses).
  - **5 Filter Checkboxes**: `Unwatched` (`טרם נצפו`, default checked), `Watched` (`נצפו`), `Lectures` (`הרצאות`, default checked), `Recitations` (`תרגולים`, default checked), and `Hidden` (`מוסתרים`).
* **Calendar View Toggle**: Toggles the split-pane `ScheduleCalendarPane` (persisted via `localStorage.noodle_show_recordings_calendar_view`), paired with a subtle contextual **Refresh Recordings** button (`.scoped-refresh-btn`, triggers `SYNC_NOW` with `scope: 'recordings'`) alongside the Assignments tab's **Refresh Assignments** button (`scope: 'assignments'`).
* **Recording Feed Cards (`.recording-feed-card`)**:
  - Sorted newest-first via `parseRecordingDateToKey(rec.publishedDate)`.
  - Displays a clickable course badge (`onGoToCourse`), Lecture/Recitation `.recording-type-tag`, optional `.badge-hidden-tag`, title, host & published date badges, duration pill (`.recording-duration-badge` formatted as `M:SS` / `H:MM:SS` with `<ClockIcon />` when `durationSeconds > 0`), and optional section label.
  - Action row surfaces a clickable **Unfollowed** (`"לא במעקב"` / `"Unfollowed"`) pill (`onToggleTrackHost`) *only* when the recording's host is unfollowed (omitted on followed recordings), alongside **Mark Watched / Watched** (`onToggleRecordingWatched`), direct **Watch** link (`rec.recordingUrl`), and **Dismiss / Restore** (`.queue-delete-btn` persisting in `ExtensionSettings.hiddenRecordings`).
  - Dismissed and host-hidden recordings are accessible either via the `Hidden` filter checkbox or via the collapsible bottom `.panopto-hidden-recordings-drawer`.
* **Course Filter Banner**:
  - Appears when navigating from a course row's "מטלות" button: `מסנן לפי קורס: [Course Name]`.
  - Includes an inline "הצג את כל הקורסים ✕" button to easily clear the filter and return to the complete assignments feed.
* **Compact / Minimized Cards**:
  - Collapsed by default to maximize visible density.
  - Shows course dot, course display name, task title, manual completion tag ("סומן כהושלם") or submission tag ("הוגש"), proximity deadline badge, grace period vector SVG clock indicator (`.grace-period-clock-icon` with `"Late assignment accepted til {date}"` / `"מטלות באיחור יתקבלו עד {date}"` tooltip), direct Moodle submission link, inline `.queue-delete-btn` (`<TrashIcon />` / `<EyeIcon />`), and expansion chevron.
  - **Collapsible Hidden Assignments Drawer (`.hidden-assignments-drawer-wrapper` / `.hidden-assignments-drawer`)**: When the `Hidden` filter checkbox is unchecked and hidden or auto-dismissed locked assignments exist for the current course/search filter, a collapsible `"הצג מטלות מוסתרות (N)"` / `"Show hidden assignments (N)"` toggle appears at the bottom of the feed so dismissed or group-locked assignments can be inspected and restored in one click.
* **Smooth Accordion Drawer & Vertical File Columns**:
  - All file lists across the application (Hero Spotlight, Upcoming To-Do Queue, Tracked Course Rows, Assignments Feed, and Course Detail View) are ordered in a clean vertical column (`.files-column-group` / `.files-column-list` / `.file-column-item`).
  - **Subject Files ("קבצי הנושא")**: Section files matching the assignment's course ID and topic section, stacked vertically in a column with green "פתח ↗" link and SVG "הורדה ↓" button.
  - **Attachments**: Assignment prompt/instruction files stacked vertically in a column with green "פתח ↗" and SVG "הורדה ↓" buttons.
  - **Submitted Files**: Files uploaded by the student stacked vertically in a column with checkmark indicator and green "פתח ↗" / SVG "הורדה ↓" buttons.
  - **Subject / Topic Text**: Unframed metadata text (`נושא: ...`) avoiding button-like framing.
  - **Action Toolbar**: Compact `.btn-xs` buttons ("עבור לקורס", "סמן כבוצע / לביצוע", "הסתר / בטל הסתרה", and secondary styled "פתח במודל ↗").

---

## 5. Course Detail View

### A. Tracked Courses Catalog
*   Grid of cards representing active courses.
*   **Course Overview Card**:
    - Top banner colored with the custom course color.
    - Course nickname and code.
    - Progress Bar: Completed assignments out of total (e.g. `3/4 Completed`).
    - Click behavior: Navigates to the Course Detail View.
*   **Manage Courses Button**: FAB or bottom button that re-opens the Step 2 selection menu.

### B. Course Detail View
*   **Header & Direct Moodle Link**:
    - Includes a direct **"פתח במודל ↗" / "Open in Moodle ↗"** (`data-moodle-link="true"`) button in `.detail-header` to open the course's Moodle page directly (displaying a `"מתחבר למודל..."` / `"Signing in to Moodle..."` status indicator while SSO session verification runs).
*   **Personalization Editor**:
    - **Nickname Field**: Real-time editable text input. Saving changes re-labels the course everywhere.
    - **Color Palette Picker**: 14 preset palette swatches plus a custom color picker (`<input type="color">` on Extension; 14 pastel `COURSE_COLOR_PALETTE` swatches with `getReadableTextColor` checkmarks + `ColorPalettePickerModal` in `ManageCoursesModal` / `onboarding` on Mobile, **C4**). Selecting a color updates the course's primary accent color.
*   **Layout Containment & Responsiveness**:
    - `.detail-grid` utilizes `grid-template-columns: minmax(0, 1.8fr) minmax(0, 1fr)` ensuring sidebars and content never slide out of frame or cause horizontal viewport scrolling.
    - Responsive single-column breakpoint at `960px` with `overflow-wrap: anywhere` for long titles and file names.
*   **Course-Level Assignment Actions**:
    - **Hide All Assignments Button**: "הסתר את כל המטלות" / "בטל הסתרת הכל" button to bulk-hide or unhide all assignments in this course.
    - **Per-Section Hidden Assignments Drawer (`.section-hidden-assignments-wrapper` / `.section-hidden-assignments-drawer`)**: Whenever a section (week) card has dismissed or auto-hidden locked assignments, a collapsible `"הצג מטלות מוסתרות (N)"` / `"Show hidden assignments (N)"` toggle appears at the bottom of that section card (below the section's visible assignments, files, folders, links, and recordings), allowing students to inspect and restore hidden assignments right inside the week they belong to.
*   **Course Resources Tabs**:
    1.  **Assignments**: List of assignments specific to this course with compact `.btn-xs` action buttons, unframed subject metadata text, dynamic threshold due date coloring (`.assign-deadline.due-green`, `.due-yellow`, `.due-red`, `.due-muted`) reflecting user urgency rules, "סומן כהושלם" status tags for manual completions, and expanded drawers displaying topic/subject files (`קבצי הנושא`), attachments, and submitted files.
    2.  **Lectures & Zoom**: Live session schedule containing:
        - Active live meeting highlights.
        - Section header equipped with vector `<VideoIcon size={16} />` (zero unicode emojis).
        - Modern action buttons (`.secondary-btn.btn-xs`) with `<EyeIcon size={12} />` and `<EyeOffIcon size={12} />` vector icons for bulk "Show all" / "Hide all" visibility management, matching the application's secondary button design language.
        - Strict joinable meeting validation (`isZoomJoinUrl`) ensuring that only actual joinable sessions with valid meeting IDs or vanity rooms are displayed, rejecting generic portal or LTI links.
        - Zoom link button, meeting ID & passcode text fields with quick copy buttons.
    3.  **Files, Links & Panopto Recordings (Course Card + Course Sections)**: Folder structure organizing PDF/PPT course documents, external links, and Panopto video recordings by Moodle topic section using strictly vector SVG icons (zero unicode emojis):
        - **Course-Level Panopto Recordings Card (`.panopto-section-card`)**: Always rendered right below the Zoom card in `CourseDetailView` when `panoptoEnabled: true`. Displays the watched progress counter with `<VideoIcon size={16} />` (`הקלטות פנופטו (X/Y נצפו)`), a direct `"פתח את Panopto ↗"` / `"Open Panopto ↗"` button, an inline Panopto Folder URL / UUID override input with `"שמור וסנכרן"` / `"Save & Sync"` (guarded by the `showPanoptoFolderOverride` toggle, default off), any Panopto sync diagnostic warnings (`<WarningTriangleIcon />`), and the full list of recordings for the course.
        - **Course Files & Links**: Each file item is equipped with `<FileIcon />`, a green squircle "פתח ↗" direct open button (`border-radius: 8px`), and a squircle arrow-only SVG "הורדה" button (`<DownloadIcon size={12} />`) with the HTML `download` attribute. Section external links (`.section-link-item`) render vector SVG icons matching the link kind (`<LinkIcon />`, `<FolderIcon />` for Drive, `<GitHubIcon />` for GitHub, and `<VideoIcon />` for Zoom/Panopto), while section assignment/quiz items display `<AssignmentsIcon />` or `<QuestionCircleIcon />`.
        - **Panopto Recordings (Inside Course Sections)**: When Panopto tracking is enabled (`panoptoEnabled: true`), matched lecture and recitation recordings are also rendered inside each topic section (with unmatched recordings grouped under a `'הקלטות פנופטו'` / `'Panopto Recordings'` section, and quick-filter pills using `<GlobeIcon />` and `<VideoIcon />`). Each recording item displays:
          - **Watched / Unwatched Toggle (`watchedRecordings`)**: Interactive checkmark button (`נצפה ✓` when watched, `סמן כנצפה` when unwatched) that dims watched recordings (`opacity: 0.68`) and persists state in `ExtensionSettings.watchedRecordings`.
          - **Recording Title & Metadata Badges**: Color-coded type badge (`<VideoIcon size={11} /> הרצאה` / `Lecture` in indigo, `<BookOpenIcon size={11} /> תרגול` / `Recitation` in green), section tag, and localized recording date (`YYYY-MM-DD`).
          - **Direct Watch Action**: Squircle `"צפה בהקלטה ↗"` / `"Watch ↗"` link opening the Panopto viewer (`Viewer.aspx?id={deliveryId}`) in a new tab.

---

## 5. Files Tab (Central Repository)

*   **Search File Field**: Filters file names.
*   **Course Filter Dropdown**: Option to view files from a single course or all courses.
*   **Grouped Files View**:
    - Organized in folder structures mapping to weeks (e.g. "Week 1", "Week 2").
    - **File Item Card**:
        - **File Format Icon**: PDF, slide (PPTX), document (DOCX), or archive (ZIP).
        - **File Name**: Localized filename.
        - **Course Name**: Small indicator showing course origin.
        - **Download/Open Action**: Click to open. On Mobile (**C3, E8**), tapping a file row opens it in the native viewer (`openMoodleFile`), and tapping the single Download action invokes Android's native system File Explorer (`Intent.ACTION_CREATE_DOCUMENT` via `saveFileWithSystemExplorerNative`); the redundant Share button was removed from file rows.

---

## 6. Settings Tab

The Settings tab is organized into **4 color-accented category glass cards** (`.settings-card-appearance`, `.settings-card-sync`, `.settings-card-courses`, `.settings-card-account`) with inline SVG icon headers — eliminating flat horizontal dividers:

### A. Appearance & Display (`.settings-card-appearance`)
*   **Language Selection**: Segmented pill selector switching between `עברית` and `English`.
*   **Theme Selection**: Visual 4-card swatch grid (with mini theme palette bars) supporting:
        - `Noodle Light` (`noodle`): Warm paper terracotta aesthetic.
        - `Coffee Espresso` (`coffee`): Refined dark espresso roast with warm caramel crema accents (`#e09f5a`) and high-contrast typography (`#1a120c` ink on active caramel controls).
        - `Dark Slate` (`dark`): Deep slate dark theme.
        - `Auto Day / Night` (`time`): Automatically transitions between Noodle (day) and Coffee (evening/night).
    - **Time Threshold Configuration** (when `time` is selected):
        - Noodle (Day) start hour: default 7:00 (configurable 0–23).
        - Coffee (Night) start hour: default 17:00 (configurable 0–23).
        - Dynamic background timer updates effective body classes every 30 seconds.
*   **Dashboard Width Adjustment**:
    - Slider (760px to 2560px, default 1200px) with monospace pixel readout pill and one-click reset to default width.
*   **Due Date Colors (Urgency Thresholds)**:
    - Configurable **Green** (>7 days) and **Yellow** (>3 days) numeric day thresholds paired with a **live badge preview row** (`Safe`, `Soon`, `Urgent`).

### C. Manage Tracked Courses
*   Dedicated management section with a clean, vector-icon button (`<BookOpenIcon />`) to trigger the Course Configuration modal directly from Settings without navigating away.

### D. Configuration Backup & Restore
*   **Export Configuration**: One-click JSON export of all settings, course nicknames, custom colors, and authentication tokens (`<DownloadIcon />`).
*   **Import Configuration**: One-click file picker restoring saved preferences (`<UploadIcon />`), strictly avoiding unicode file emojis.

### E. Sandbox & Testing Data
*   **Mock Course Generator ("הוסף קורס לדוגמה")**:
    - One-click button in Settings that instantly injects Course 9999 ("0368-9999-01 קורס לדוגמה - מבני נתונים ואלגוריתמים") into local storage.
    - Includes active live Zoom meeting, upcoming meeting, assignments in all states (with attachments, submitted files, and no-deadline assignments), and course materials.
    - Enables instantaneous UI testing, screenshot generation, and feature verification without requiring live student credentials.

### F. Synchronization Integrations
*   **Google Tasks Sync**:
    - Toggle switch to enable/disable.
    - **Connection Status Indicator**:
        - Green pill badge (`Connected to Google Tasks` / `מחובר ל-Google Tasks`) when authenticated with a valid token.
        - Red warning pill badge (`Not connected — Authentication required` / `לא מחובר — נדרש אימות`) when Google Tasks is enabled but unauthenticated or token refresh failed.
    - **Unauthenticated Alert Banner**:
        - When `googleTasksEnabled === true` and unauthenticated or authentication failed, displays a prominent alert card on both the Dashboard and the Settings tab with title "Google Tasks sync is enabled but not connected" / "סנכרון Google Tasks מופעל אך החשבון אינו מחובר", explanatory text, and a 1-click "Connect Now ↗" / "התחבר עכשיו ↗" button.
    - **OAuth & Silent Re-Authentication**:
        - Preserves Google tokens across Moodle logout / SSO session resets.
        - Performs non-interactive silent token refresh in the background using cached account email (`login_hint`).
        - If silent refresh fails in the background, records error in `browser.storage.local` (`googleTasksAuthError`) and delivers a browser desktop notification instead of failing silently.
    - Status labels: Task List ID name, and "Last Synced" timestamp.
    - **Sync Now / Connect Button**: Triggers interactive authentication or manual sync. Displays spinner during sync. Dynamic label displays `Sync Google Tasks Now` when connected, or `Authenticate & Sync Google Tasks` when unauthenticated.
    - **Sync Assignments Without Deadline Toggle** (`syncWithoutDeadline`):
        - Switch to toggle syncing assignments lacking explicit due dates to Google Tasks.
        - Default state: **OFF** (`syncWithoutDeadline: false`).
        - Description: "Sync assignments without deadline to Google Tasks (Default: Off. When off, undated tasks will be pruned from Google Tasks)." / "סנכרון מטלות ללא תאריך יעד ל-Google Tasks (ברירת מחדל: כבוי. במצב כבוי, מטלות ללא מועד יוסרו מ-Google Tasks)."
    - **Hidden & Completed Task Deletion**: Tasks set as hidden or marked as done are automatically deleted from Google Tasks and never synced as active tasks. Toggling hidden or completed status triggers an immediate silent background sync if Google Tasks integration is enabled.
    - **Advanced Google OAuth Settings (Collapsible)**:
        - Collapsible section toggled via `הגדרות מתקדמות ל-Google Tasks` / `Advanced Google OAuth Settings` with a rotating `<ChevronDownIcon />`.
        - **Authorized Redirect URI Display**: Shows the active runtime redirect URI (`http://127.0.0.1/mozoauth2/<subdomain>` in Firefox per RFC 8252, or `https://<id>.chromiumapp.org/` in Chrome) in a read-only monospace input with a 1-click **Copy** (`העתק` / `Copy`) button.
        - **Help Guidance**: Clear instructional text explaining how to resolve `redirect_uri_mismatch (Error 400)` by registering the redirect URI in Google Cloud Console.
        - **Custom Client ID Input**: Optional input allowing self-hosters or custom GCP project owners to override the default Google OAuth 2.0 Client ID (`googleClientId`).
        - **Manual Access Token Fallback**: Secure password input field allowing direct paste of a Google OAuth access token with a **Save & Sync** button for environments where browser OAuth dialogs cannot be opened.
*   **Automatic Sync Interval (`syncIntervalMinutes`)**:
    - Segmented pill strip allowing one-click selection between `1m`, `5m`, `10m`, `15m`, `30m`, `60m` (default: 1 hour), or `120m`.
    - Connected directly to the Moodle Storage API (`NOODLE_SYNC_DATA` private calendar storage) so the preference persists and propagates across all devices.
    - Dynamically reschedules the browser background `periodicSync` alarm.

### D. Notification Configurations
*   **Push Alerts**: Toggle switch to enable/disable deadline reminders.
*   **Alert Windows**: Numeric input selectors to schedule alerts (e.g. "Remind me 24 hours before", "Remind me 3 days before").

### E. Backup & Session Management
*   **Export Configuration**: Button to download a backup file (`noodle_config.json`).
*   **Import Configuration**: Button to upload and parse a backup file.
*   **Account & Development Card**:
    - Displays User ID, Full Name, and Moodle connection state.
    - **Developer Credits**: Yuval Mantin & Michael Kushnir.
    - **Direct Links**:
        - GitHub Repository (`https://github.com/duck-5/Noodle`)
        - GitHub Issues & Bug Reports (`https://github.com/duck-5/Noodle/issues`)
        - Support & Suggestions Email (`noodle.d3v@gmail.com`)
        - Chrome Web Store Review (`https://chromewebstore.google.com/detail/noodle/nelflkccefbdpnaphjabcgkpakhdoope`)
*   **Disconnect Button**: Destructive button labeled "Disconnect from Moodle" that wipes all tokens, logs, local databases, and cookie records.

### F. Panopto Tracking Configuration *(Legacy Web Scraping toggle removed)*
*   **Moodle Web Scraping Fallback *(Legacy / Removed from UI)***: Previously exposed as `#scraping-enabled-toggle`, now removed so extension synchronization strictly uses pure Moodle REST and AJAX endpoints.
*   **Panopto Lecture & Recitation Tracking** (`#panopto-enabled-toggle`):
    - Switch toggle to enable or disable automatic discovery and tracking of Panopto lecture and recitation recordings per course.
    - Default state: **OFF** (`panoptoEnabled: false`).
    - Bilingual Description: "Automatically discover and display course lecture and recitation recordings from Panopto inside each course page, with watched status tracking and manual folder override." / "איתור והצגה אוטומטית של הקלטות הרצאות ותרגולים מפנופטו בתוך עמודי הקורסים, כולל סימון הרצאות שנצפו ואפשרות להזנת קישור תיקייה ידני בניהול קורסים."
    - When enabled, the **Manage Courses** modal (`CoursesConfigTable`) and `CourseDetailView` display Panopto folder inputs only if `showPanoptoFolderOverride` is enabled.
    - **Manual Folder Override Input Toggle (`showPanoptoFolderOverride`)**:
        - Opt-in switch toggle (default: **OFF**) labeled "Show manual Panopto folder override (URL / UUID)" / "הצגת הגדרה ידנית של תיקיית Panopto".
        - Description: "Allows manually entering a custom Panopto folder link or UUID for courses where automatic discovery does not find recordings." / "מאפשר הזנה ידנית של קישור או מזהה UUID לתיקיית Panopto עבור קורסים שהסריקה האוטומטית לא מזהה."
        - When disabled (default), raw UUID and folder URL override inputs in `CourseDetailView` and the Panopto column in `CoursesConfigTable` remain hidden to provide a clean, non-intimidating experience for non-technical users. When enabled, power users can supply custom folder overrides.
    - **Per-Course Staff Mapping, Manage Courses Host Columns & Exclusive Filtering (`PanoptoStaffEditor` / `CourseStaffHostColumnCell` in `CourseDetailView` & `CoursesConfigTable`)**:
        - When `panoptoEnabled` is true, the **Manage Courses** modal expands to `min(1280px, 95vw)` (`.manage-courses-modal`) and adds dedicated **Lecturer (Lecture Host)** and **TA (Recitation Host)** columns (`CourseStaffHostColumnCell`). Each column displays selected host chips, a role label paired with a `<select>` combobox auto-populated from cached Moodle staff (fetched once per course and stored in `browser.storage.local` `cachedCourseStaff`, with an explicit refresh button), and a manual host name input/add control. Both `CoursesConfigTable` rows and `CourseDetailView` also retain the `Staff (N)` (`סגל (N)`) drawer (`PanoptoStaffEditor`, using vector SVG icons) for detailed Moodle-to-English alias editing and detected-host chips.
        - **Track This Host & Hidden Recordings List**: Every recording row with a detected `host` exposes a **Track this host** / **Tracking host** button (`.recording-track-host-btn`) that assigns or removes that host for the recording's type (`Lecture` / `Recitation`). Once at least one lecturer or TA is picked for a course, the recording list, Dashboard course card/list gaps and progress bars, Dashboard Catch-Up queue, and Toolbar Popup count display recordings matching picked hosts exclusively and move all other recordings into a collapsible **Show hidden recordings (`N`)** drawer (`.panopto-hidden-recordings-drawer`) without counting hidden recordings as gaps or in progress totals; when zero hosts are selected, nothing is hidden.

### G. Local Filesystem Sync Configuration (`LocalFsSettingsSection`)
*   **Master Switch (`#local-fs-enabled-toggle`)**: Opt-in toggle (default: **OFF**) with live status pill (`Off` / `Connected` / `Syncing files...` / `Paused` / `Cooldown` / `Permission needed` / `Re-login needed`). On Firefox, enabling the toggle saves configuration cleanly without auto-starting downloads so users can run **Scan existing folder** (`#local-fs-firefox-scan-btn`) first; changing the target Firefox subfolder prompts via an accessible Escape-dismissible confirmation modal before clearing manifest/queue tracking (`LOCAL_FS_RESET_FOLDER`).
*   **Browser-Adaptive Folder Setup**:
    - **Chromium (`ChromiumFsaProvider`)**: Displays selected root folder badge (`.local-fs-path-chip`), **Choose Folder / Change Folder** button (`#local-fs-choose-folder-btn`), and **Reconnect Folder** button (`#local-fs-reconnect-btn`) if permission returns to `prompt`.
    - **Firefox (`FirefoxDownloadsProvider`)**: Displays target Downloads subfolder input (`#local-fs-firefox-subfolder-input`, default `Noodle`) + **Save** (`#local-fs-firefox-save-btn`), live preview `Downloads/<subfolder>/`, a **Scan existing folder (`#local-fs-firefox-scan-btn`)** picker (`<input webkitdirectory>`) so files already on disk after reinstall or `rclone` sync can be adopted without re-downloading, and a collapsible **"Want to sync outside Downloads?"** `<details>` panel with 1-click copy buttons for Linux/macOS (`ln -s`) and Windows (`mklink /J`) commands. Scanned/`rclone` manifest entries lacking a `downloadId` display the blue Web link (`.file-action-web`) with an informative local-path tooltip instead of an emerald PC button that cannot open via `browser.downloads.open()`.
*   **Queue Telemetry & Controls** (visible when enabled): Synchronized vs planned file counters (`syncedCountTotal / plannedTotal`), pending queue remaining (`pendingCount`), formatted `lastSyncAt` timestamp, failed/skipped counters, linear progress bar (`.local-fs-progress-fill`) shown across active `syncing`, `paused`, `cooldown`, `needs_permission`, and `needs_auth` states, `Sync Now` (`#local-fs-sync-now-btn`), `Pause` (`#local-fs-pause-btn`), `Resume` (`#local-fs-resume-btn`), `Retry Failed` (`#local-fs-retry-btn`), and collapsible skipped/failed logs drawer (auto-clearing resolved/obsolete entries).
*   **Machine-Local Sub-Toggles & Selectors**:
    - **Automatically re-sync missing files (`#local-fs-auto-resync-toggle`)**: Default **OFF** (manual deletions remain deleted unless enabled).
    - **Include assignment prompt attachments (`#local-fs-include-assignments-toggle`)**: Default **ON**.
    - **Include my submitted assignment files (`#local-fs-include-submissions-toggle`)**: Default **OFF**.
    - **Use custom course nicknames (`#local-fs-use-nicknames-toggle`)**: Default **OFF**.
    - **Max single file size (`#local-fs-max-size-select`)**: `50 MB`, `100 MB` (default), `250 MB`, `500 MB`, or `Unlimited`.
    - **Initial sync throughput profile (`#local-fs-speed-profile-select`)**: `Safe & polite` (default) or `Moderate`.
*   **Permission Prompts**: If folder permissions reset (`needs_permission`), both the Dashboard (`.local-fs-perm-warning-banner`) and Popup surface a non-blocking banner linking directly to reconnect.


---

## 7. About Tab

*   **Brand Hero**: Responsive logo mark, gradient Noodle branding heading, and active version pill badge with live status dot (`v{manifestVersion}`).
*   **Developer Credits**: Special recognition for developers Yuval Mantin and Michael Kushnir housed in a styled accent pill (`.about-credits-author-chip`) with user avatar vector icon.
*   **Actionable Quick-Link Grid**: High-contrast, interactive link cards with dedicated accent color styling and themed icon containers (`.about-link-icon-box`):
    - **Official Website**: Cyan/Sky accented card (`https://noodle.mantin.dev/`).
    - **Chrome Web Store Review**: Amber/Gold star accented card (`https://chromewebstore.google.com/detail/noodle/nelflkccefbdpnaphjabcgkpakhdoope`).
    - **GitHub Repository**: Purple accented card (`https://github.com/duck-5/Noodle`).
    - **Issues & Suggestions**: Coral/Rose accented card (`https://github.com/duck-5/Noodle/issues`).
    - **Support Email**: Emerald/Green accented mailto shortcut to `noodle.d3v@gmail.com`.
    - **Relaunch Tour Button**: Indigo accented button that re-triggers the interactive onboarding walkthrough.
*   **Expandable Information Accordions** (`<details className="about-accordion">`):
    Each accordion features a category-specific SVG icon badge in the header, section title, numeric count pill badge (`7`, `5`, `4`), and smooth animated vector chevron. Content is rendered as modern, colorful item cards (`.about-item-card`) with theme-adaptive color accents instead of dense plain text:
    1. **Core Features & Cockpit (`✨ פיצ'רים עיקריים וניהול אקדמי` / `Core Features`)**:
       - 7 distinct feature cards with dedicated vector SVG icons and color accents:
         * *2-Way Google Tasks & Calendar Sync*: Sky Blue (`accent-sky`) with calendar-check icon.
         * *Lab Course Experiment Detection*: Purple (`accent-purple`) with chemistry flask icon.
         * *Next Task Spotlight & Live Countdown*: Amber (`accent-amber`) with stopwatch icon.
         * *Zoom Hub*: Emerald (`accent-emerald`) with video camera icon.
         * *Panopto Recordings Tracking (Beta)*: Rose (`accent-rose`) with media play icon.
         * *Fast File Browser & Attachments*: Sky Blue (`accent-sky`) with folder-download icon.
         * *Custom Themes*: Orange (`accent-orange`) with palette icon.
    2. **Pro Tips & Shortcuts (`💡 טיפים לשימוש וקיצורי דרך` / `Pro Tips & Shortcuts`)**:
       - 5 tip cards with distinct color-coded icons covering lab course filtering, deadline-less task sync, custom course colors/nicknames, cross-device configuration backup/restore, and keyboard navigation.
    3. **Privacy & Security Architecture (`🛡️ פרטיות ואבטחה` / `Privacy & Architecture`)**:
       - 4 security principle cards with trust-focused emerald, teal, sky, and purple icons covering 100% decentralized execution, zero telemetry, secure browser-local storage, and open-source transparency.

---

## 8. Zoom Links UI Integration & Filtering

To manage the multiple Zoom meetings extracted per course (such as lectures, tutorials, and recitations), both the Chrome Extension options page and the React Native mobile app implement a dedicated **Zoom Links** section on the main Dashboard view.

### A. Meeting Sorting & Color States
Meetings are grouped and sorted dynamically based on their status and schedule:
1. **Active State (Green)**: 
   - *Condition*: `startTime <= CurrentTime <= startTime + 2 hours`
   - *Styling*: Render card border or badge in vibrant Green.
   - *Sorting*: Pinned to the very top of the list.
2. **Unknown State (Standard Theme)**: 
   - *Condition*: Meeting has no fixed schedule / no `startTime` (recurring links).
   - *Styling*: Standard card color (blue/gray/dark theme color).
   - *Sorting*: Placed in the middle of the list.
3. **Inactive State (Grey)**: 
   - *Condition*: Meeting is not currently active (either in the past or far in the future).
   - *Styling*: Faded out with a grey accent color.
   - *Sorting*: Pushed to the bottom of the list.

### B. Interest & Custom Visibility Configuration
Users can filter out Zoom links they are not interested in (e.g., hiding other recitation groups they do not attend):
1. **Recurring Session Collapsing**: Weekly recurring sessions sharing the same meeting number or room URL are collapsed by default into a single entry representing the nearest upcoming meeting (or the latest past meeting if all sessions concluded).
2. **Uncluttered Visible-Only List**: Only user-selected (visible) meetings are rendered in the course card's main meeting list. Hidden meetings are completely removed from the primary list rather than taking up vertical space.
3. **Collapsible "Show Hidden" Toggle**: If a course contains hidden meetings, a toggle button (`👁️‍🗨️ הצג פגישות מוסתרות (X)` / `Show hidden meetings (X)`) appears below the visible list. Clicking expands a muted, dashed container showing the hidden meetings with eye-off buttons to unhide them.
4. **Course-Level Bulk Actions**: Header action buttons ("הצג הכל" / "Show all" and "הסתר הכל" / "Hide all") allow students to configure 10+ group instances in two clicks without affecting other courses.
5. **Empty State Notice**: If all meetings in a course are hidden, a friendly message ("כל קישורי הזום מוסתרים עבור קורס זה") is displayed alongside the "Show hidden meetings" button.

---

## 9. Theming Engine & Palettes

The extension and companion platforms support three distinct, high-contrast visual themes switchable via the Settings Tab:

1. **Slate Dark (`dark`)**:
   - Modern, ultra-deep dark palette optimized for late-night study sessions.
   - Background: `#0b0f19` / Card panels: `rgba(20, 27, 45, 0.75)`.
   - Accent borders: `rgba(255, 255, 255, 0.08)` / Primary: `#6366f1`.
2. **Warm Cream Noodle (`noodle`)**:
   - Soft, paper-like warm aesthetic inspired by artisanal noodle bowls.
   - Background: `#faf6ee` / Card panels: `rgba(255, 255, 255, 0.75)`.
   - Accent borders: `rgba(215, 204, 184, 0.6)` / Primary: `#b85d19`.
3. **Dark Noodle "Coffee" (`coffee`)**:
   - Refined, high-contrast dark roast palette free of cold indigo/magenta leaks, built with stepped espresso tones, warm caramel crema accents, and crisp espresso ink (`#1a120c`) on all active pills and buttons.
   - Background: `#15100c` (deep espresso canvas).
   - Card panels: `rgba(34, 25, 20, 0.94)` with `inset 0 1px 0 rgba(255, 224, 190, 0.08)` top-edge specular highlight.
   - Card borders: `rgba(224, 159, 90, 0.24)`.
   - Primary: `#e09f5a` (`--primary-rgb: 224, 159, 90`, warm caramel crema).
   - Secondary: `#22c55e` (emerald green accent).
   - Warning: `#fbbf24` (radiant warm honey amber).
   - Danger: `#f87171` (warm terracotta coral red).
   - Text Primary: `#fdf8f3` (steamed milk froth) / Secondary: `#d7c5b4` / Active Caramel Control Ink: `#1a120c`.
   - Student Custom Course Colors: Preserved across course cards, rows, and queue items (preventing blanket header color resets).

4. **Theme by Time (`time`)**:
   - Automatic dynamic schedule cycling between Warm Cream Noodle during daytime hours (default 7:00–17:00) and Dark Noodle "Coffee" during nighttime hours (default 17:00–7:00).
   - Monitored on a 30-second runtime interval in both popup and full options views.

---

## 10. Interactive Landing & Onboarding Tour (v4 Cockpit)

The extension includes a 10-step interactive walkthrough designed in the v4 frosted glassmorphic aesthetic to orient first-time users and showcase Noodle's core features. It triggers automatically upon first successful setup (when `hasSeenTour` is falsy) and can be relaunched anytime from the **About** tab. On Mobile (**E4**), the top-right Dashboard Tour button is removed; the 6-step tour is launched from **Settings** (and the tablet sidebar footer).

### A. Walkthrough Progression & Steps
1. **Step 0 — Cockpit Overview (`tour_welcome`)**:
   - *Target View*: Centered modal dialog on Dashboard.
   - *Contents*: SVG icon badge (`DashboardIcon`), category pill (`Overview • Cockpit`), decentralized local-first architecture highlights with zero backend servers.
2. **Step 1 — Live API Sync & Progress Dock (`tour_sync_btn`)**:
   - *Target View*: Highlights `.header-sync-btn` on Dashboard.
   - *Contents*: Manual Moodle sync trigger, direct Moodle REST APIs inside the collapsible floating sync progress dock, and Google Tasks sync.
3. **Step 2 — To-Do Queue, Split Detail & Catch-Up (`tour_next_task`)**:
   - *Target View*: Docks to bottom center; highlights `.hero-action-strip`.
   - *Contents*: Clicking any assignment opens the inline Master-Detail split pane with prompt files, subject files, submissions, and grace-period clock indicators; Panopto Catch-Up Queue appears alongside when enabled; `.queue-delete-btn` SVG trash button placeholder marks where irrelevant/bonus task dismissal will live (`TODO(hide-task-button)`).
4. **Step 3 — Active Zoom Sessions & Gap Progress (`tour_tasks_actions`)**:
   - *Target View*: Highlights `.multi-zoom-strip` (when live meetings exist), the first `.course-row-card`, and falls back to `.courses-rows-container` if no active meetings exist.
   - *Contents*: Direct Zoom joining from Active Now banner, Cards/List view toggle, and course progress/gap tracking excluding hidden assignments and hidden-host Panopto recordings.
5. **Step 4 — Manage Courses & Staff Mapping (`tour_courses_custom`)**:
   - *Target View*: Stays on Dashboard without auto-opening `.manage-courses-modal`; highlights `.courses-list-header` and pulses `.manage-courses-trigger-btn`.
   - *Contents*: Toggling semester tracking, setting short nicknames and colors, and assigning Lecturer and TA hosts from cached Moodle staff lists.
6. **Step 5 — Course Hub, ZIP Folders & Host Tracking (`tour_zoom_visibility`)**:
   - *Target View*: Automatically opens the first tracked course (`CourseDetailView`, `.course-detail-view.tour-highlight`), or falls back to `.courses-rows-container` when zero courses are tracked.
   - *Contents*: Hierarchical course sections, Download Folder as ZIP, opening locally synced files on PC, Zoom meeting filtering, and Panopto `Track this host` filtering.
7. **Step 6 — Assignments Hub & Deadlines Feed (`tour_tab_assignments`)**:
   - *Target View*: Automatically switches to the `assignments` tab; highlights `.filter-bar`.
   - *Contents*: Instant search, 4 status filters (To Do, Past, Completed, Hidden), grace-period indicators, and expandable materials drawers.
8. **Step 7 — Grades & GPA Tracker (`tour_tab_grades`)**:
   - *Target View*: Automatically switches to the `grades` tab; highlights `.stat-card`.
   - *Contents*: Cumulative weighted GPA and per-course grade components (exams, assignments, quizzes) synced from Moodle.
9. **Step 8 — Local Folder Sync, Google Tasks & Settings (`tour_google_tasks`)**:
   - *Target View*: Automatically switches to the `settings` tab; highlights both `.google-tasks-section` and `.local-fs-section`.
   - *Contents*: Local PC folder automatic sync & adoption, 2-way Google Tasks / Calendar sync, Panopto toggle, urgency thresholds, and 4 themes including Time-Adaptive mode.
10. **Step 9 — Ready to Roll & About Tab (`tour_finish`)**:
   - *Target View*: Automatically switches to the `about` tab; highlights `.tab-about`.
   - *Contents*: Restarting the tour anytime, keyboard navigation shortcuts (`ArrowRight`/`ArrowLeft`, `Esc`), GitHub feedback links, and version information. Exiting cleanly returns the user to Dashboard (`setActiveTab('dashboard')`).

### B. UI/UX Design System
- **Zero-Emoji Iconography**: All `.tour-icon-badge` step badges render crisp inline SVG icons in `--primary` stroke, with plain-text titles and feature chips (zero unicode emojis).
- **Viewport Docking**:
  - *Steps 0 & 9*: Centered modal with `rgba(10, 12, 20, 0.72)` blurred backdrop overlay.
  - *Steps 1–8 (Highlight Mode)*: Transparent backdrop (`pointer-events: none`); card docks at the bottom viewport center (`max-width: 560px`), leaving the target highlighted UI elements completely visible and interactive.
- **Segmented Progress Stepper**: 10 segmented pill bars at the top of the card indicating progress. Users can click any step segment to jump directly to that step.
- **Glowing Element Pulse**: Target elements receive `.tour-highlight` with `outline: 2px solid var(--primary)` and smooth ambient glow (`box-shadow: 0 0 28px rgba(var(--primary-rgb), 0.5)`).
- **Keyboard Navigation**:
  - `ArrowRight` / `ArrowLeft` adapted to RTL (Hebrew) and LTR (English) locales.
  - `Escape` key immediately closes the tour and sets `hasSeenTour: true`.
  - On-screen monospace keyboard badge row (`[←] [→] [Esc]`) informs users of keyboard shortcuts.
- **Multi-Theme Parity**: Complete visual integration across `dark`, `theme-noodle`, and `theme-coffee` palettes.

---

## 7. Hierarchical Course Detail, Quizzes & Gradebook Components

### A. 2-Level Section Navigation Chip Bar
Course Detail views in the desktop extension and mobile apps render a format-aware 2-level topic chip bar:
1. **Top-Level Topic Bar**: Horizontally scrollable row displaying main course sections (e.g. "Intro", "Lectures", "Recitations", "Home assignments", "Quick-check quizzes").
2. **Child Subtopic Pill Row**: When a top-level topic containing nested subtopics or Moodle 4.5 subsections (`mod_subsection`) is selected, an indented secondary row appears displaying its child sections (e.g. "Week 1", "Week 2").
3. **Smooth Scroll Docking**: Clicking any chip smoothly scrolls the viewport to the matching section card and automatically expands it.

### B. Quizzes & בחנים (`mod_quiz`) UI Components
1. **Activity Badges**:
   - Distinctive purple badge with monochrome `<QuizIcon />`: `בוחן` (Hebrew) / `Quiz` (English).
   - Time limit pill with `<ClockIcon />`: `30 דק'` / `30 min` displayed whenever `timelimit > 0`.
2. **Interactive Two-Way Completion Checkbox**:
   - For activities with manual completion tracking (`requiresManualCompletion`), renders an interactive `Mark as done` (`סמן כבוצע`) button.
   - Clicking toggles state locally and synchronously dispatches completion back to Moodle server via `core_completion_update_activity_completion_status_manually`.
   - Visual state changes to green `<CheckIcon />` `בוצע` / `Done`.

### C. Folder Cards, Interactive Directory Browser & Pure-TS ZIP Downloader
1. **Folder Container**: Renders a dedicated card for Moodle folders (`mod_folder`) displaying folder title, description, file count, and total size.
2. **Interactive Directory Tree & Single-File Access**:
   - Folders are expandable and collapsible via header click or toggle chevron, defaulting to expanded so students can immediately see and access files.
   - Files inside the folder and section rows are rendered with a clean, minimalist monochrome `<FileIcon />`, file sizes, 1-click opening (via `FileOpenAction` on Extension or native OS viewer `openMoodleFile` on Mobile), and a dedicated Download action (`downloadMoodleFile`, which on Android opens the native File Explorer via `Intent.ACTION_CREATE_DOCUMENT` / `saveFileWithSystemExplorerNative`, falling back to MediaStore/SAF/Sharing only if unsupported and never on user cancel; `MoodleFileRow.tsx` removed `<ShareIcon />` and made `onShare` optional/deprecated, **C3, E8**). Zero emojis are used.
   - Preserves nested directory paths (`relativePath`), visually grouping files under styled subfolder headers (`<FolderIcon /> <subfolder>/`).
   - Empty folders display an empty state note (`No files in this folder` / `אין קבצים בתיקייה זו`) and disable ZIP downloading.
3. **Bulk ZIP Download Button**:
   - Prominent action button with `<ZipIcon />` / `<DownloadIcon />` labeled `הורד תיקייה כ-ZIP` / `Download Folder ZIP`.
   - On click, triggers pure TypeScript in-memory ZIP assembly with live progress (`מוריד 2/5 קבצים...`).
   - Automatically prompts native browser save dialog or, on Android (**C3**), builds the UTF-8 ZIP in cache and opens Android's native File Explorer (`saveFileWithSystemExplorerNative`), guaranteeing temporary ZIP cleanup (`cleanupTempZip()`) across all exit paths (falling back to MediaStore/SAF/`expo-sharing` only on iOS or unsupported devices, never on user cancel) with UTF-8 Hebrew filename preservation.
4. **Direct Moodle Deep Link**: Provides a secondary link button (`פתח תיקייה במודל` / `Open in Moodle`) with `<ExternalLinkIcon />` pointing directly to `/mod/folder/view.php?id={cmid}`.

### D. Course Announcements Noticeboard Card
Renders a blue accent noticeboard card at the top of the course detail page for courses with active announcement forums (`mod_forum`):
- Icon: monochrome `<AnnouncementIcon />`.
- Title: `הודעות ופורומים` / `Announcements & News`.
- Direct action buttons linking straight to individual Moodle forum views.

### E. Gradebook Fidelity, Bonus Badges, Feedback & Calculation Policy
1. **Consistent Course Average Display**:
   - Both Course Detail and Grades Tab display the consistent calculated course average (`Avg: 92.50` / `ממוצע: 92.50`) derived from published graded activities, matching the Estimated GPA formula and preventing mid-semester distortions where partial point accumulations (e.g. 16.67 or 33.33) are misinterpreted as final course totals.
2. **Bonus Badges**: Assignments and grade items flagged as bonus (`grademax <= 5` or `בונוס` in title) carry a minimalist amber `בונוס` / `Bonus` badge without unicode emojis.
3. **Instructor Feedback**: Assignment and grade rows display feedback notes in an indented green callout without unicode emojis.
4. **Grades Calculation Engine & Policy Notice**:
   - Pedagogical filtering strictly includes only activities with an official published grade in Moodle:
     * Excludes course-level exclusions and administrative / safety tutorials (course code prefixes `5800...`, `5900...` or `isAdministrativeCourse`).
     * Excludes hidden assignments (`isHidden` or present in `settings.hiddenAssignments`).
     * Excludes unsubmitted assignments locally marked as done (`isCompleted && !isMoodleSubmitted`).
     * Excludes future pending unsubmitted assignments, overdue unsubmitted assignments without a grade, and submitted assignments awaiting instructor grading (unsubmitted/overdue tasks are NOT defaulted to 0; only official grades assigned in Moodle are included).
   - Only assignments with an official published grade are displayed in the grades list.
   - A short, subtle explanatory notice banner (`.grades-calc-notice`) sits at the top of the Grades tab informing students of this policy across both Extension and Mobile.

### F. Local-First File Opening & PC vs Web Visual Indicators
* **Visual Status Differentiation (`FileOpenAction`)**: Every file row across Dashboard, Assignments Tab, and Course Detail renders an immediately distinguishable action button:
  - **Locally Synced Files (`.file-action-local`)**: Displays an emerald **PC/Monitor icon** (`<PcIcon />`) + **`Open` / `פתח`** as a `<button>` (suppressing the browser's bottom-left Moodle URL status preview on hover and instead displaying a local relative-path tooltip).
  - **Remote / Unsynced Files (`.file-action-web`)**: Displays a blue **Globe icon** (`<GlobeIcon />`) + **`Open ↗` / `פתח ↗`** as an `<a href={openUrl}>` linking to Moodle.
* **Synchronous Local Dispatch & Fallback**: Clicking a locally synced file reads `LocalFilesContext` synchronously in the click handler (`handleOpenFileInNewTab`) so Firefox preserves click activation for `browser.downloads.open(downloadId)` without losing user gesture across storage awaits, and Chromium opens a `blob:` preview tab from the `FileSystemFileHandle`. If the local copy is missing on disk, it flips cleanly to the Web icon and falls back seamlessly to Moodle HTTPS.

---

## 13. Minimalist Iconography & Zero-Emoji Standard

* **Zero Emojis**: The Noodle UI enforces a strict, professional design language. Colorful unicode emojis (such as file type emojis) are strictly prohibited across all screens, cards, badges, and file trees. They create a cheap, AI-generated appearance.
* **Minimalist Monochrome Icons**: When visual affordances are necessary, use crisp SVG vector components (<FileIcon />, <FolderIcon />, <ClockIcon />, <DownloadIcon />, <EyeIcon />, <ShieldIcon />).
* **Official Brand Assets (`E9`)**: Mobile launcher icons, adaptive foreground/monochrome layers, splash screen (`#FAF5EB` cream background), and Dashboard/Sidebar header brand marks use the official Noodle bowl icon (`apps/mobile/assets/logo.png`).
* **Clean Restraint**: Never overuse icons. Prefer typography, clear hierarchy, and subtle neutral badges over icon clutter.

---

## 14. Persistent Login ("Always Stay Logged In") Controls & Mobile In-App Viewer

* **Settings Controls (Extension & Mobile)**: Both Extension Settings (`SettingsTab`) and Mobile Settings (`Courses & Sync` card) provide a machine-local **"Always Stay Logged In (Moodle & Panopto)"** toggle (`keepSessionsAlive`), live status indicator (Active with last-verified timestamps / Paused — Password Update Required when the NIDP circuit breaker trips / Disabled), manual **"Refresh Sessions Now"** button, and a clear shared-device privacy note using SVG icons (no unicode emojis). Extension Settings also supports inline updating or forgetting saved browser credentials. Extension settings merge `storage.local` and `storage.sync` per-key by timestamp (`settings_timestamps_local` vs `settings_timestamps`) with atomic `updateSettings()` updates inside `settingsWriteChain`, while UI activity expansion/focus states key uniformly by composite `uid` (`assign:<id>` / `quiz:<id>`). What's New (`whatsNew.ts`) ignores gradebook `course`/`category` aggregate rows and auto-baselines newly tracked courses without losing existing course diffs.
* **Mobile Modal, RTL & Splash Ergonomics**: `ManageCoursesModal` embeds `ColorPalettePickerModal` via `inlineOverlay` (avoiding UIKit nested-modal failures on iOS) with parent `<ScrollView>` drag locking during SV/Hue interaction, `GlobalSearchModal` defers detail-sheet presentation until iOS modal dismissal (`onDismiss` with 600ms fallback), `course/[id].tsx` horizontal topic bars use `RtlHorizontalScrollView` for proper Hebrew RTL right-edge scrolling, and `AnimatedSplashOverlay` applies `pointerEvents="none"` with a `useMemo`-scoped `Keyframe` and fallback unmount timer so reduced-motion or remounted devices never stall touch input.
* **Mobile `AuthenticatedWebViewModal`**: Opening any Moodle or Panopto URL on Android/iOS (with `keepSessionsAlive` enabled) presents a clean modal WebView toolbar (Close, Back, Forward, Reload, page domain/title, and `"Open in Browser"` external handoff) with fullscreen/PiP Panopto video playback, `originWhitelist={['*']}` funneling all navigation through strict `onShouldStartLoadWithRequest` scheme filtering (`http:`/`https:`/`about:`/`blob:`/`data:`/`javascript:` in-app; `mailto:`/`zoomus:`/`zoommtg:`/`panopto:` external), Android hardware Back navigation (`goBack()` restricted to Android), HTTPS `nidp.tau.ac.il`-verified credential injection, and shared session cookies.
