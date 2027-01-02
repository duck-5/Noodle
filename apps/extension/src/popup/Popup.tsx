import browser from 'webextension-polyfill';
import { useState, useEffect } from 'react';
import {
  decodeHTMLEntities,
  type SyncResult,
  getActivityUid,
  groupEnrolledCourses,
  aggregateUnifiedCourseItems,
  parsePanoptoDate,
  isActivityHidden,
  isActivityCompleted,
  hasGracePeriod,
  isZoomUrl,
  isZoomJoinUrl,
  isZoomMeetingHidden,
  collapseRecurringMeetings,
  doesRecordingMatchStaffEntries,
  isPanoptoRecordingOnOrAfterDate,
  pruneWatchedRecordingsAt,
} from '@tautracker/moodle-client';
import {
  getStoredToken,
  getCachedSyncResult,
  getTrackedCourseIds,
  getSettings,
  updateSettings,
  getLocalFsConfig,
  getLocalFsStatus,
  DEFAULT_LOCAL_FS_CONFIG,
  DEFAULT_LOCAL_FS_STATUS,
  type LocalFsConfig,
  type LocalFsStatus,
  getEffectiveTheme,
} from '../shared/storage.js';
import {
  syncNowOnBackground,
  ensureAuthAndOpenUrlOnBackground,
  sendMessageToBackground,
} from '../shared/messaging.js';
import { getDueTextAndClass, formatGracePeriodTooltip } from '../shared/dateUtils.js';
import logoImg from '../assets/logo.png';
import './Popup.css';

const VideoIcon = ({ size = 12, style }: { size?: number; style?: React.CSSProperties }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    style={{ verticalAlign: 'middle', ...style }}
  >
    <polygon points="23 7 16 12 23 17 23 7" />
    <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
  </svg>
);

const FolderIcon = ({ size = 12, style }: { size?: number; style?: React.CSSProperties }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    style={{ verticalAlign: 'middle', ...style }}
  >
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
  </svg>
);

const ClockIcon = ({ size = 11, style }: { size?: number; style?: React.CSSProperties }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    style={style}
  >
    <circle cx="12" cy="12" r="10" />
    <polyline points="12 6 12 12 16 14" />
  </svg>
);

export default function Popup() {
  const [token, setToken] = useState<string | null>(null);
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [settings, setSettingsState] = useState<any>(null);
  const [signingInMoodle, setSigningInMoodle] = useState<boolean>(false);
  const [localFsConfig, setLocalFsConfig] = useState<LocalFsConfig>(DEFAULT_LOCAL_FS_CONFIG);
  const [localFsStatus, setLocalFsStatus] = useState<LocalFsStatus>(DEFAULT_LOCAL_FS_STATUS);
  const [trackedIdsState, setTrackedIdsState] = useState<number[]>([]);
  const [enrolledCacheState, setEnrolledCacheState] = useState<any[]>([]);

  async function loadData() {
    try {
      const storedToken = await getStoredToken();
      setToken(storedToken);
      const cached = await getCachedSyncResult();
      setSyncResult(cached);
      const s = await getSettings();
      setSettingsState(s);
      const [fsCfg, fsStat] = await Promise.all([getLocalFsConfig(), getLocalFsStatus()]);
      setLocalFsConfig(fsCfg);
      setLocalFsStatus(fsStat);
    } catch (e) {
      console.error('Error loading popup data:', e);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    const applyTheme = () => {
      const eff = getEffectiveTheme(settings);
      document.body.className = `theme-${eff}`;
    };
    applyTheme();
    if (settings?.theme === 'time') {
      const interval = setInterval(applyTheme, 30000);
      return () => clearInterval(interval);
    }
    if (settings?.theme === 'system' && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener?.('change', applyTheme);
      return () => mq.removeEventListener?.('change', applyTheme);
    }
  }, [settings?.theme, settings?.themeTimeDayStart, settings?.themeTimeDayEnd]);

  const handleOpenDashboard = () => {
    browser.runtime.openOptionsPage();
  };

  const handleSync = async () => {
    setLoading(true);
    try {
      const res = await syncNowOnBackground();
      if (res?.success && res.result) {
        setSyncResult(res.result);
      }
      const freshSettings = await getSettings();
      setSettingsState(freshSettings);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const handleMarkRecordingWatched = async (e: React.MouseEvent, recordingId: string) => {
    e.stopPropagation();
    if (!settings || !recordingId) return;
    const updated = await updateSettings((latestSettings) => {
      const watched = Array.from(new Set([...(latestSettings.watchedRecordings || []), recordingId]));
      const nextWatchedAt: Record<string, number> = {
        ...(latestSettings.watchedRecordingsAt || {}),
        [recordingId]: Math.floor(Date.now() / 1000),
      };
      const prunedWatchedAt = pruneWatchedRecordingsAt(nextWatchedAt, Date.now(), 90, watched);
      return { watchedRecordings: watched, watchedRecordingsAt: prunedWatchedAt };
    });
    setSettingsState(updated);
    // The popup may close before the debounced settings broadcast fires; push to Moodle now.
    sendMessageToBackground({ type: 'SYNC_SETTINGS' }).catch(() => { });
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      getTrackedCourseIds().catch(() => []),
      browser.storage.local.get('enrolledCoursesCache').catch(() => ({ enrolledCoursesCache: [] })),
    ]).then(([tIds, ecRes]) => {
      if (!active) return;
      setTrackedIdsState(Array.isArray(tIds) ? tIds : []);
      setEnrolledCacheState(Array.isArray((ecRes as any)?.enrolledCoursesCache) ? (ecRes as any).enrolledCoursesCache : []);
    });
    return () => {
      active = false;
    };
  }, []);

  if (loading && !syncResult) {
    return (
      <div className="popup-loading">
        <div className="spinner"></div>
      </div>
    );
  }

  const isHe = settings?.language === 'he';

  if (!token) {
    return (
      <div className="popup-container unauth" dir={isHe ? 'rtl' : 'ltr'}>
        <img src={logoImg} alt="Noodle Logo" style={{ width: '84px', height: '84px', objectFit: 'contain', marginBottom: '0.75rem' }} />
        <h3>Noodle</h3>
        <p className="subtitle" style={{ margin: '0.5rem 0 1.5rem', textAlign: 'center' }}>
          {isHe
            ? 'לוח הבקרה החכם למודל — מטלות ודדליינים, הקלטות Panopto, קבצי קורס וציונים במקום אחד'
            : 'Your TAU Moodle hub — deadlines, Panopto recordings, course files, and grades in one place'}
        </p>
        <button className="primary-btn" onClick={handleOpenDashboard}>
          {isHe ? 'התחבר למודל' : 'Connect Moodle'}
        </button>
      </div>
    );
  }

  const trackedSet = new Set<number>(trackedIdsState);
  const groupedCoursesPopup = enrolledCacheState.length > 0 ? groupEnrolledCourses(enrolledCacheState) : null;
  const multiPortalPopupGroups = groupedCoursesPopup
    ? groupedCoursesPopup.academicCourses
        .filter((u) => u.subCourses.length > 1 && (trackedSet.size === 0 || u.subCourses.some((s) => trackedSet.has(s.courseId))))
        .map((u) => ({
          ...u,
          subCourses: trackedSet.size > 0 ? u.subCourses.filter((s) => trackedSet.has(s.courseId)) : u.subCourses,
        }))
        .filter((u) => u.subCourses.length > 1)
    : [];
  const popupChildIds = new Set<number>();
  for (const u of multiPortalPopupGroups) {
    for (const s of u.subCourses) {
      if (s.courseId !== u.id) popupChildIds.add(s.courseId);
    }
  }
  const mergedPopupAssignments = (() => {
    let list = (syncResult?.assignments || []).filter((a: any) => !popupChildIds.has(a.courseId));
    if (syncResult && multiPortalPopupGroups.length > 0) {
      for (const u of multiPortalPopupGroups) {
        const agg = aggregateUnifiedCourseItems(u, syncResult);
        list = list.filter((a: any) => a.courseId !== u.id).concat(agg.assignments);
      }
    }
    return trackedSet.size > 0
      ? list.filter((a: any) => trackedSet.has(a.courseId) || multiPortalPopupGroups.some((u) => u.id === a.courseId))
      : list;
  })();
  const mergedPopupRecordings = (() => {
    let list = (syncResult?.recordings || []).filter((r: any) => !popupChildIds.has(r.courseId));
    if (syncResult && multiPortalPopupGroups.length > 0) {
      for (const u of multiPortalPopupGroups) {
        const agg = aggregateUnifiedCourseItems(u, syncResult);
        list = list.filter((r: any) => r.courseId !== u.id).concat(agg.recordings);
      }
    }
    return trackedSet.size > 0
      ? list.filter((r: any) => trackedSet.has(r.courseId) || multiPortalPopupGroups.some((u) => u.id === r.courseId))
      : list;
  })();

  const watchedSet = new Set<string>(settings?.watchedRecordings || []);
  const hiddenRecordingsSet = new Set<string>(settings?.hiddenRecordings || []);

  const isPanoptoEnabled = settings?.panoptoEnabled ?? true;
  const unwatchedRecordings = isPanoptoEnabled
    ? [...mergedPopupRecordings]
      .filter((r: any) => {
        if (!r?.id || watchedSet.has(r.id) || hiddenRecordingsSet.has(r.id)) return false;
        if (!isPanoptoRecordingOnOrAfterDate(r, settings?.panoptoSyncFromDate)) return false;
        const staffEntries =
          settings?.coursesPanoptoStaff?.[r.courseId] ||
          (r.sourceCourseId ? settings?.coursesPanoptoStaff?.[r.sourceCourseId] : undefined) ||
          (settings?.coursesPanoptoStaff as Record<string, typeof settings.coursesPanoptoStaff[number]> | undefined)?.[String(r.courseId)];
        if (Array.isArray(staffEntries) && staffEntries.length > 0) {
          return doesRecordingMatchStaffEntries(r, staffEntries);
        }
        return true;
      })
      .sort((a: any, b: any) => {
        const da = parsePanoptoDate(a.publishedDate);
        const db = parsePanoptoDate(b.publishedDate);
        if (db !== da) return db.localeCompare(da);
        return String(b.id).localeCompare(String(a.id));
      })
    : [];

  const now = Date.now();
  const pendingAssigns = mergedPopupAssignments
    .filter((a: any) => !isActivityHidden(a, settings?.hiddenAssignments) && !isActivityCompleted(a, settings?.completedAssignments, settings?.uncompletedAssignments))
    .sort((a: any, b: any) => {
      const aHasNoDl = !a.deadline;
      const bHasNoDl = !b.deadline;
      const aTime = a.deadline ? new Date(a.deadline).getTime() : 0;
      const bTime = b.deadline ? new Date(b.deadline).getTime() : 0;
      const aIsPast = !aHasNoDl && aTime < now;
      const bIsPast = !bHasNoDl && bTime < now;

      // 1. Active upcoming deadlines first (nearest first)
      if (!aHasNoDl && !aIsPast && !bHasNoDl && !bIsPast) return aTime - bTime;
      if (!aHasNoDl && !aIsPast) return -1;
      if (!bHasNoDl && !bIsPast) return 1;

      // 2. Tasks with no deadline next
      if (aHasNoDl && bHasNoDl) return a.id - b.id;
      if (aHasNoDl) return -1;
      if (bHasNoDl) return 1;

      // 3. Past-due tasks last (most recently overdue first)
      return bTime - aTime;
    });

  // Check for currently active Zoom sessions (within 15 min before start up to 2 hours after start)
  const activeMeetings = collapseRecurringMeetings(syncResult?.meetings || [], new Date(now)).filter((m: any) => {
    if (!m.startTime || (!isZoomJoinUrl(m.meetingUrl, m.meetingNumber) && !isZoomUrl(m.meetingUrl))) return false;
    if (isZoomMeetingHidden(m, settings?.hiddenZoomMeetings, settings?.interestedMeetings)) return false;
    const startMs = new Date(m.startTime).getTime();
    if (isNaN(startMs)) return false;
    const diffMinutes = (now - startMs) / (1000 * 60);
    return diffMinutes >= -15 && diffMinutes <= 120;
  });

  return (
    <div className="popup-container" dir={isHe ? 'rtl' : 'ltr'}>
      <header className="popup-header">
        <div className="popup-brand" onClick={handleOpenDashboard} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
          <img src={logoImg} alt="Noodle Logo" style={{ width: '34px', height: '34px', objectFit: 'contain' }} />
          <span>Noodle</span>
        </div>
        <button
          className="sync-icon-btn"
          onClick={handleSync}
          disabled={loading}
          title={isHe ? 'סנכרן עכשיו' : 'Sync now'}
          aria-label={isHe ? 'סנכרן עכשיו' : 'Sync now'}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={loading ? 'spinning-sync-icon' : ''}
          >
            <path d="M21 2v6h-6"></path>
            <path d="M3 12a9 9 0 0 1 15-6.7L21 8"></path>
            <path d="M3 22v-6h6"></path>
            <path d="M21 12a9 9 0 0 1-15 6.7L3 16"></path>
          </svg>
        </button>
      </header>

      <main className="popup-main-content">
        {localFsConfig.enabled && localFsStatus.state === 'needs_permission' && (
          <div
            onClick={handleOpenDashboard}
            style={{
              padding: '0.5rem 0.7rem',
              marginBottom: '0.6rem',
              borderRadius: '6px',
              background: 'rgba(245, 158, 11, 0.14)',
              border: '1px solid rgba(245, 158, 11, 0.35)',
              fontSize: '0.78rem',
              fontWeight: 600,
              color: 'var(--text-primary)',
              cursor: 'pointer',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.5rem',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}><FolderIcon size={13} /> {isHe ? 'נדרשת הרשאה לתיקיית הסנכרון המקומית' : 'Local folder permission needed'}</span>
            <span style={{ textDecoration: 'underline', flexShrink: 0 }}>
              {isHe ? 'פתח הגדרות' : 'Reconnect'}
            </span>
          </div>
        )}
        {signingInMoodle && (
          <div style={{ padding: '0.45rem 0.7rem', marginBottom: '0.6rem', borderRadius: '6px', background: 'rgba(99, 102, 241, 0.15)', border: '1px solid rgba(99, 102, 241, 0.3)', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)', textAlign: 'center' }}>
            <span className="spinning-sync-icon" style={{ display: 'inline-flex', marginInlineEnd: '6px' }}><ClockIcon size={13} /></span>{isHe ? 'מוודא חיבור מאובטח...' : 'Verifying session...'}
          </div>
        )}
        {activeMeetings.length > 0 && (
          <div className="popup-active-zoom-banner">
            {activeMeetings.slice(0, 2).map((m: any, idx: number) => {
              const courseTitle = settings?.coursesCustomNames?.[m.courseId] || m.courseName;
              return (
                <div key={`${m.meetingUrl}_${idx}`} className="popup-active-zoom-row">
                  <div className="popup-active-zoom-info">
                    <span className="popup-live-dot-badge">● {isHe ? 'פעיל כעת' : 'Live Now'}</span>
                    <span className="popup-active-zoom-title" title={`${courseTitle} - ${m.title}`}>
                      {courseTitle}: {m.title}
                    </span>
                  </div>
                  <a
                    href={m.meetingUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="popup-join-zoom-btn"
                  >
                    <VideoIcon size={12} />
                    <span>{isHe ? 'הצטרף' : 'Join'}</span>
                  </a>
                </div>
              );
            })}
          </div>
        )}

        <div className="popup-section-title">
          <span>{isHe ? 'מטלות לביצוע' : 'To-Do Assignments'}</span>
          <span className="count-badge">{pendingAssigns.length}</span>
        </div>

        <div className="popup-list">
          {pendingAssigns.length === 0 ? (
            <div className="popup-empty">{isHe ? 'אין מטלות לביצוע' : 'No pending assignments'}</div>
          ) : (
            pendingAssigns.slice(0, 5).map((a: any) => {
              const color = settings?.coursesColorMap?.[a.courseId] || '#e07a5f';
              const name = settings?.coursesCustomNames?.[a.courseId] || a.courseName;

              const { deadlineText: dueText } = getDueTextAndClass(
                a.deadline || null,
                settings?.language || 'en',
                settings?.assignmentGreenDaysThreshold,
                settings?.assignmentYellowDaysThreshold,
                true
              );

              return (
                <div
                  key={a.uid || getActivityUid(a)}
                  className="popup-assign-card clickable"
                  onClick={async () => {
                    if (a.link) {
                      const timer = setTimeout(() => setSigningInMoodle(true), 300);
                      try {
                        const res = await ensureAuthAndOpenUrlOnBackground(a.link, { active: true });
                        if (!res.opened) {
                          await browser.tabs.create({ url: a.link });
                        }
                      } finally {
                        clearTimeout(timer);
                        setSigningInMoodle(false);
                      }
                    } else {
                      handleOpenDashboard();
                    }
                  }}
                  title={isHe ? 'לחץ לפתיחת המטלה במודל' : 'Click to open assignment in Moodle'}
                  style={{
                    borderLeft: isHe ? 'none' : `3.5px solid ${color}`,
                    borderRight: isHe ? `3.5px solid ${color}` : 'none',
                  }}
                >
                  <div className="popup-assign-info">
                    <span className="popup-course-tag" style={{ color }}>
                      {name}
                    </span>
                    <span className="popup-assign-name">{decodeHTMLEntities(a.name || '')}</span>
                  </div>
                  <div className="popup-assign-actions">
                    <span className="popup-due-tag">{dueText}</span>
                    {a.cutoffDate && hasGracePeriod(a) && (
                      <span
                        className="grace-period-clock-icon"
                        title={formatGracePeriodTooltip(a.cutoffDate, isHe ? 'he' : 'en')}
                        style={{ marginInlineStart: '0.2rem', color: '#f59e0b', verticalAlign: 'middle', display: 'inline-flex' }}
                      >
                        <ClockIcon size={11} />
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
          {pendingAssigns.length > 5 && (
            <button className="more-btn" onClick={handleOpenDashboard}>
              {isHe ? `ועוד ${pendingAssigns.length - 5} נוספות... פתח לוח בקרה` : `And ${pendingAssigns.length - 5} more... Open Dashboard`}
            </button>
          )}
        </div>

        {isPanoptoEnabled && (
          <>
            <div className="popup-section-title" style={{ marginTop: '0.35rem' }}>
              <span>{isHe ? 'הרצאות ותרגולים' : 'Lectures & Recitations'}</span>
              <span className="count-badge">{unwatchedRecordings.length}</span>
            </div>

            <div className="popup-list">
              {unwatchedRecordings.length === 0 ? (
                <div className="popup-empty" style={{ padding: '1rem 0' }}>
                  {isHe ? 'אין הקלטות חדשות לצפייה' : 'No unwatched recordings'}
                </div>
              ) : (
                unwatchedRecordings.slice(0, 5).map((r: any) => {
                  const color = settings?.coursesColorMap?.[r.courseId] || '#e07a5f';
                  const courseName = settings?.coursesCustomNames?.[r.courseId] || r.courseName;
                  const isRecitation = r.type === 'Recitation';
                  const typeLabel = isRecitation
                    ? isHe
                      ? 'תרגול'
                      : 'Recitation'
                    : isHe
                      ? 'הרצאה'
                      : 'Lecture';

                  return (
                    <div
                      key={r.id}
                      className="popup-assign-card clickable"
                      onClick={async () => {
                        if (r.recordingUrl) {
                          const timer = setTimeout(() => setSigningInMoodle(true), 300);
                          try {
                            const res = await ensureAuthAndOpenUrlOnBackground(r.recordingUrl, { active: true });
                            if (!res.opened) {
                              await browser.tabs.create({ url: r.recordingUrl });
                            }
                          } finally {
                            clearTimeout(timer);
                            setSigningInMoodle(false);
                          }
                        } else {
                          handleOpenDashboard();
                        }
                      }}
                      title={isHe ? 'לחץ לצפייה בהקלטה ב-Panopto' : 'Click to watch recording in Panopto'}
                      style={{
                        borderLeft: isHe ? 'none' : `3.5px solid ${color}`,
                        borderRight: isHe ? `3.5px solid ${color}` : 'none',
                      }}
                    >
                      <div className="popup-assign-info">
                        <span className="popup-course-tag" style={{ color }}>
                          {courseName}
                        </span>
                        <span className="popup-assign-name">
                          {decodeHTMLEntities(r.title || '')}
                        </span>
                      </div>
                      <div className="popup-assign-actions">
                        <span className="popup-due-tag">{r.publishedDate || typeLabel}</span>
                        <button
                          type="button"
                          className="popup-done-btn"
                          onClick={(e) => handleMarkRecordingWatched(e, r.id)}
                          title={isHe ? 'סמן כנצפה' : 'Mark as Watched'}
                        >
                          ✓
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
              {unwatchedRecordings.length > 5 && (
                <button className="more-btn" onClick={handleOpenDashboard}>
                  {isHe
                    ? `ועוד ${unwatchedRecordings.length - 5} הקלטות... פתח לוח בקרה`
                    : `And ${unwatchedRecordings.length - 5} more... Open Dashboard`}
                </button>
              )}
            </div>
          </>
        )}
      </main>

      <footer className="popup-footer">
        <button className="footer-link-btn" onClick={handleOpenDashboard}>
          {isHe ? 'פתח לוח בקרה מלא' : 'Open Full Dashboard'}
        </button>
      </footer>
    </div>
  );
}
