import {
  isPanoptoUrl,
  extractPanoptoFolderId,
  extractPanoptoDeliveryId,
  buildPanoptoFolderUrl,
  buildPanoptoViewerUrl,
  extractPanoptoFromCourseHtml,
  isValidPanoptoRecording,
  classifyRecordingType,
  parsePanoptoDate,
  filterAndDeduplicateRecordings,
  matchRecordingToSection,
  resolveFolderIdFromDelivery,
  fetchPanoptoFolderSessions,
  discoverCourseFolderFromBrowse,
  extractPanoptoHostFromAbstract,
  transliterateHebrewNameToEnglish,
  doesHostMatchPersonName,
  classifyRecordingWithSource,
  reclassifyPanoptoRecordings,
  doesRecordingMatchStaffEntries,
  partitionPanoptoRecordingsByTrackedHosts,
  toggleTrackedHostEntry,
  parseCourseStaffRole,
  extractMultilangPersonNames,
  parseParticipantsHtml,
  fetchCourseStaffFromParticipantsPage,
  discoverPanoptoFromMoodleBlocks,
  resolvePanoptoViaLti,
  ensureMoodleWebSessionWithCreds,
  ensurePanoptoAuthenticated,
  normalizePanoptoSyncFromDate,
  computePanoptoDateDaysAgo,
  isPanoptoRecordingOnOrAfterDate,
  filterPanoptoRecordingsByStartDate,
} from '../src/panoptoScraper.js';
import { CookieJar } from '../src/zoomScraper.js';
import { RestMoodleStrategy } from '../src/strategies/restStrategy.js';
import { runSync } from '../src/syncEngine.js';
import type { CoursePanoptoStaffEntry, CourseStaffMember, PanoptoRecording } from '../src/types.js';

describe('Panopto Lecture & Recitation Tracking', () => {
  describe('TC-PAN-01: Folder & Delivery ID Extraction and Course HTML Discovery', () => {
    it('should detect Panopto URLs with isPanoptoUrl', () => {
      expect(isPanoptoUrl('https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=05c6571f-fd73-4f88-a06c-b3ff00a6d491')).toBe(true);
      expect(isPanoptoUrl('https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx#folderID=%22d971b6fd-f437-4df9-ab9b-b3eb00918477%22')).toBe(true);
      expect(isPanoptoUrl('https://moodle.tau.ac.il/course/view.php?id=12345')).toBe(false);
    });

    it('should extract folder UUID from raw UUID, quoted UUID, or Panopto List.aspx URL', () => {
      const uuid = 'd971b6fd-f437-4df9-ab9b-b3eb00918477';
      expect(extractPanoptoFolderId(uuid.toUpperCase())).toBe(uuid);
      expect(extractPanoptoFolderId(`"${uuid}"`)).toBe(uuid);
      expect(extractPanoptoFolderId(`%22${uuid}%22`)).toBe(uuid);
      expect(
        extractPanoptoFolderId(
          `https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx#folderID=%22${uuid}%22`
        )
      ).toBe(uuid);
      expect(
        extractPanoptoFolderId(
          `https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx?folderID="${uuid}"`
        )
      ).toBe(uuid);
      expect(
        extractPanoptoFolderId(
          `https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=${uuid}`
        )
      ).toBeNull();
      expect(extractPanoptoFolderId('not-a-uuid')).toBeNull();
    });

    it('should extract delivery UUID from Viewer.aspx and Embed.aspx URLs', () => {
      const deliveryId = '05c6571f-fd73-4f88-a06c-b3ff00a6d491';
      expect(
        extractPanoptoDeliveryId(
          `https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=${deliveryId}`
        )
      ).toBe(deliveryId);
      expect(
        extractPanoptoDeliveryId(
          `https://tau.cloud.panopto.eu/Panopto/Pages/Embed.aspx?id=${deliveryId}&autoplay=false`
        )
      ).toBe(deliveryId);
    });

    it('should build canonical Panopto folder and viewer URLs', () => {
      const id = 'd971b6fd-f437-4df9-ab9b-b3eb00918477';
      expect(buildPanoptoFolderUrl(id)).toBe(
        `https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx#folderID=%22${id}%22`
      );
      expect(buildPanoptoViewerUrl(id)).toBe(
        `https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=${id}`
      );
    });

    it('should extract side-panel block_panopto recordings and folder links from Moodle course HTML (including Login.aspx?ReturnUrl= encoded links)', () => {
      const html = `
        <section class="block_panopto block">
          <div class="card-body">
            <a href="https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=05c6571f-fd73-4f88-a06c-b3ff00a6d491">הרצאה 1 - מבוא</a>
            <a href="https://tau.cloud.panopto.eu/Panopto/Pages/Auth/Login.aspx?ReturnUrl=%2fPanopto%2fPages%2fViewer.aspx%3fid%3d15c6571f-fd73-4f88-a06c-b3ff00a6d492&amp;instance=moodle">תרגול 1 - סיבוכיות</a>
            <a href="https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx#folderID=%22d971b6fd-f437-4df9-ab9b-b3eb00918477%22">כל ההקלטות</a>
          </div>
        </section>
      `;
      const extracted = extractPanoptoFromCourseHtml(html);
      expect(extracted.folderIds).toEqual(['d971b6fd-f437-4df9-ab9b-b3eb00918477']);
      expect(extracted.deliveries).toHaveLength(2);
      expect(extracted.deliveries[0].id).toBe('05c6571f-fd73-4f88-a06c-b3ff00a6d491');
      expect(extracted.deliveries[0].title).toBe('הרצאה 1 - מבוא');
      expect(extracted.deliveries[1].id).toBe('15c6571f-fd73-4f88-a06c-b3ff00a6d492');
      expect(extracted.deliveries[1].title).toBe('תרגול 1 - סיבוכיות');
    });
  });

  describe('TC-PAN-02: Garbage Filtering, Classification & Session ID Deduplication', () => {
    it('should filter out short or non-alphabetical garbage titles and < 60s accidental clips', () => {
      expect(isValidPanoptoRecording('1')).toBe(false);
      expect(isValidPanoptoRecording('---')).toBe(false);
      expect(isValidPanoptoRecording('123456')).toBe(false);
      expect(isValidPanoptoRecording('הרצאה 1 - מבוא', 35)).toBe(false);
      expect(isValidPanoptoRecording('הרצאה 1 - מבוא', 3600)).toBe(true);
      expect(isValidPanoptoRecording('Recitation 2 - Trees')).toBe(true);
    });

    it('should classify recordings into Lecture vs Recitation', () => {
      expect(classifyRecordingType('הרצאה 3 - עצי חיפוש')).toBe('Lecture');
      expect(classifyRecordingType('Lecture 5: Dynamic Programming')).toBe('Lecture');
      expect(classifyRecordingType('תרגול 2 - ערימות')).toBe('Recitation');
      expect(classifyRecordingType('Tirgul 4 part 1')).toBe('Recitation');
      expect(classifyRecordingType('Recitation 1: Asymptotics')).toBe('Recitation');
    });

    it('should parse ASP.NET AJAX dates, ISO dates, and slash dates to YYYY-MM-DD', () => {
      expect(parsePanoptoDate('/Date(1710460800000)/')).toBe('2024-03-15');
      expect(parsePanoptoDate('2026-04-10T08:30:00Z')).toBe('2026-04-10');
      expect(parsePanoptoDate('03/25/2026')).toBe('2026-03-25');
      expect(parsePanoptoDate('')).toBe('');
    });

    it('should deduplicate exact session IDs while preserving recurring Zoom recitations and multi-TA uploads across dates', () => {
      const raw: PanoptoRecording[] = [
        // Garbage entry (should be filtered out)
        {
          id: 'garbage-1',
          title: '123',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=00000000-0000-0000-0000-000000000001',
          publishedDate: '2026-12-03',
          type: 'Lecture',
          courseId: 321210299,
          courseName: 'Waves',
        },
        // Recurring Zoom recitation title across multiple weeks/days (Waves: "תרגול שלישי רביעי 17:00-18:00")
        {
          id: 'waves-rec-dec02',
          title: 'תרגול שלישי רביעי 17:00-18:00',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=00000000-0000-0000-0000-000000000010',
          publishedDate: '2026-12-02',
          type: 'Recitation',
          host: 'Adam Hitin Bialus',
          courseId: 321210299,
          courseName: 'Waves',
        },
        {
          id: 'waves-rec-dec01',
          title: 'תרגול שלישי רביעי 17:00-18:00',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=00000000-0000-0000-0000-000000000011',
          publishedDate: '2026-12-01',
          type: 'Recitation',
          host: 'Adam Hitin Bialus',
          courseId: 321210299,
          courseName: 'Waves',
        },
        {
          id: 'waves-rec-nov25',
          title: 'תרגול שלישי רביעי 17:00-18:00',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=00000000-0000-0000-0000-000000000012',
          publishedDate: '2026-11-25',
          type: 'Recitation',
          host: 'Adam Hitin Bialus',
          courseId: 321210299,
          courseName: 'Waves',
        },
        // Exact duplicate DeliveryID from LTI/HTML fallback without date/host -> deduplicated & enriched
        {
          id: 'waves-rec-nov25',
          title: 'תרגול שלישי רביעי 17:00-18:00',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=00000000-0000-0000-0000-000000000012',
          publishedDate: '',
          type: 'Recitation',
          courseId: 321210299,
          courseName: 'Waves',
        },
        // Numbered recitation uploaded by two different TAs on different days in the same course
        {
          id: 'ta-a-rec-3',
          title: 'תרגול 3',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=00000000-0000-0000-0000-000000000013',
          publishedDate: '2026-11-01',
          type: 'Recitation',
          host: 'Shahar',
          courseId: 321210299,
          courseName: 'Waves',
        },
        {
          id: 'ta-b-rec-3',
          title: 'תרגול 3',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=00000000-0000-0000-0000-000000000014',
          publishedDate: '2026-11-03',
          type: 'Recitation',
          host: 'Or',
          courseId: 321210299,
          courseName: 'Waves',
        },
        // Lecture
        {
          id: 'lec-13',
          title: 'הרצאה 13 - גלים דו ותלת מימדיים',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=00000000-0000-0000-0000-000000000015',
          publishedDate: '2026-12-03',
          type: 'Lecture',
          courseId: 321210299,
          courseName: 'Waves',
        },
      ];

      const result = filterAndDeduplicateRecordings(raw);
      expect(result.map(r => r.id)).toEqual([
        'lec-13',
        'waves-rec-dec02',
        'waves-rec-dec01',
        'waves-rec-nov25',
        'ta-b-rec-3',
        'ta-a-rec-3',
      ]);
      const nov25 = result.find(r => r.id === 'waves-rec-nov25');
      expect(nov25?.publishedDate).toBe('2026-11-25');
      expect(nov25?.host).toBe('Adam Hitin Bialus');
    });
  });

  describe('TC-PAN-03: Course Section Matching', () => {
    const sections = [
      'סילבוס והודעות',
      'שבוע 1: מבוא וסיבוכיות',
      'שבוע 2: מיון וחיפוש',
      'שבוע 3: עצי חיפוש מאוזנים (AVL)',
      'שבוע 4: טבלאות גיבוב',
    ];

    it('should match recordings to Moodle sections by lecture/recitation/week number', () => {
      expect(
        matchRecordingToSection({ title: 'הרצאה 3 - עצי AVL', type: 'Lecture' }, sections)
      ).toBe('שבוע 3: עצי חיפוש מאוזנים (AVL)');

      expect(
        matchRecordingToSection({ title: 'תרגול 2 חלק א', type: 'Recitation' }, sections)
      ).toBe('שבוע 2: מיון וחיפוש');
    });

    it('should match recordings to Moodle sections by title keyword overlap when no number is present', () => {
      expect(
        matchRecordingToSection({ title: 'חזרה על טבלאות גיבוב', type: 'Recitation' }, sections)
      ).toBe('שבוע 4: טבלאות גיבוב');
    });

    it('should return undefined when no section matches so UI groups into Panopto Recordings section', () => {
      expect(
        matchRecordingToSection({ title: 'מפגש שאלות ותשובות לקראת הבחינה', type: 'Lecture' }, sections)
      ).toBeUndefined();
    });
  });

  describe('TC-PAN-04: DeliveryInfo Folder Resolution & GetSessions API', () => {
    const originalFetch = global.fetch;

    afterEach(() => {
      global.fetch = originalFetch;
    });

    it('should resolve parent folder UUID from DeliveryInfo.aspx', async () => {
      const deliveryId = '05c6571f-fd73-4f88-a06c-b3ff00a6d491';
      const folderId = 'd971b6fd-f437-4df9-ab9b-b3eb00918477';

      global.fetch = (async () =>
        new Response(
          JSON.stringify({
            Delivery: {
              SessionGroupPublicID: folderId,
            },
          }),
          { status: 200 }
        )) as any;

      const resolved = await resolveFolderIdFromDelivery(deliveryId);
      expect(resolved).toBe(folderId);
    });

    it('should traverse child subfolders when root course folder contains both direct sessions and subfolders', async () => {
      const rootFolderId = 'bdcd4a66-2843-4918-a672-b4e70090358b';
      const subFolderId = '11111111-2222-3333-4444-555555555555';

      global.fetch = (async (_url: string, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        const fid = body?.queryParameters?.folderID;
        if (fid === rootFolderId) {
          return new Response(
            JSON.stringify({
              d: {
                Results: [
                  {
                    DeliveryID: '05c6571f-fd73-4f88-a06c-b3ff00a6d491',
                    SessionName: 'גלים 1',
                    StartTime: '/Date(1710460800000)/',
                    Duration: 3600,
                  },
                ],
                Subfolders: [{ ID: subFolderId, Name: 'תרגולים' }],
              },
            }),
            { status: 200 }
          );
        }
        if (fid === subFolderId) {
          return new Response(
            JSON.stringify({
              d: {
                Results: [
                  {
                    DeliveryID: '15c6571f-fd73-4f88-a06c-b3ff00a6d492',
                    SessionName: 'תרגול 1 - גלים',
                    StartTime: '/Date(1710547200000)/',
                    Duration: 3600,
                  },
                ],
                Subfolders: [],
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ d: { Results: [] } }), { status: 200 });
      }) as any;

      const sessions = await fetchPanoptoFolderSessions(rootFolderId, 321210299, 'Waves');
      expect(sessions).toHaveLength(2);
      expect(sessions.map(s => s.title)).toEqual(['תרגול 1 - גלים', 'גלים 1']);
      expect(sessions[0].folderUrl).toBe(
        `https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx#folderID=%22${subFolderId}%22`
      );
    });

    it('should fetch and deduplicate sessions from Data.svc/GetSessions', async () => {
      const folderId = 'd971b6fd-f437-4df9-ab9b-b3eb00918477';

      global.fetch = (async () =>
        new Response(
          JSON.stringify({
            d: {
              Results: [
                {
                  DeliveryID: '05c6571f-fd73-4f88-a06c-b3ff00a6d491',
                  SessionName: 'הרצאה 1 - מבוא למבני נתונים',
                  StartTime: '/Date(1710460800000)/',
                  Duration: 5400,
                },
                {
                  DeliveryID: '15c6571f-fd73-4f88-a06c-b3ff00a6d492',
                  SessionName: '12', // Garbage title -> filtered out
                  StartTime: '/Date(1710460800000)/',
                  Duration: 120,
                },
              ],
            },
          }),
          { status: 200 }
        )) as any;

      const sessions = await fetchPanoptoFolderSessions(folderId, 9999, 'Data Structures');
      expect(sessions).toHaveLength(1);
      expect(sessions[0].title).toBe('הרצאה 1 - מבוא למבני נתונים');
      expect(sessions[0].publishedDate).toBe('2024-03-15');
      expect(sessions[0].type).toBe('Lecture');
    });

    it('should discover course folder when Hebrew title ending in a digit is concatenated with the 10-digit course code', async () => {
      const targetFolderId = 'aaaa1111-2222-3333-4444-555555555555';

      global.fetch = (async (_url: string, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        const query = body?.queryParameters?.query;
        if (query === '0368215799' || query === '03682157') {
          return new Response(
            JSON.stringify({
              d: {
                Results: [
                  {
                    FolderID: targetFolderId,
                    FolderName: '(0368215799-2026-1) - תוכנה 1 - Introduction to Software Engineering',
                    SessionName: 'הרצאה 1',
                  },
                ],
                Subfolders: [],
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ d: { Results: [], Subfolders: [] } }), { status: 200 });
      }) as any;

      const resolved = await discoverCourseFolderFromBrowse({
        courseId: 368215799,
        courseCode: '1036821579',
        fullName: 'תוכנה 10368215799 - Java Software 1',
      });
      expect(resolved).toBe(targetFolderId);
    });
  });

  describe('TC-PAN-09: Host Extraction, Hebrew-English Name Mapping, Moodle Staff Discovery & Reclassification (#40)', () => {
    it('extracts Host from Panopto SessionRow Abstract with bullet markers, newlines, entities, and fallbacks', () => {
      const sampleAbstract =
        'Zoom Meeting ID: 82300742209\r\n• Host: Yoav Lahini\r\n• Meeting Start: 11/12/2026 @ 2:08 PM\r\n• Recording Start: 11/12/2026 @ 2:08 PM\r\n• Duration: 1 hr 50 mins \r\n• Participants: Alice, Bob';
      expect(extractPanoptoHostFromAbstract(sampleAbstract)).toBe('Yoav Lahini');

      expect(extractPanoptoHostFromAbstract('&#8226; Host: Eli Eisenberg<br/>Duration: 50 mins')).toBe(
        'Eli Eisenberg'
      );
      expect(extractPanoptoHostFromAbstract('Recorded via Zoom\nHost:   אדם חיטין ביאלוס  \nParticipants: 12')).toBe(
        'אדם חיטין ביאלוס'
      );
      expect(extractPanoptoHostFromAbstract('No host listed here', 'Fallback Presenter')).toBe('Fallback Presenter');
      expect(extractPanoptoHostFromAbstract('• Host: N/A')).toBeUndefined();
      expect(extractPanoptoHostFromAbstract('')).toBeUndefined();
    });

    it('matches Hebrew Moodle names to English Panopto host names (including reversed order and negatives)', () => {
      expect(transliterateHebrewNameToEnglish('יואב לחיני').length).toBeGreaterThan(3);

      expect(doesHostMatchPersonName('Yoav Lahini', 'יואב לחיני')).toBe(true);
      expect(doesHostMatchPersonName('Lahini Yoav', 'יואב לחיני')).toBe(true);
      expect(doesHostMatchPersonName('Adam Hitin Bialos', 'אדם חיטין ביאלוס')).toBe(true);
      expect(doesHostMatchPersonName('Eli Eisenberg', 'אלי אייזנברג')).toBe(true);
      expect(doesHostMatchPersonName('David Cohen', 'יואב לחיני')).toBe(false);
    });

    it('prioritizes explicit staff mapping over title keywords, with Moodle staff and title fallbacks', () => {
      const staffEntries: CoursePanoptoStaffEntry[] = [
        { moodleName: 'יואב לחיני', panoptoName: 'Yoav Lahini', role: 'Lecture' },
        { panoptoName: 'Noa Levi', role: 'Recitation' },
      ];

      // Even if a recording title happens to contain "תרגול" or is ambiguous, explicit Lecturer wins
      const lecByHost = classifyRecordingWithSource('שיעור חזרה ותרגול לקראת בוחן', {
        host: 'Yoav Lahini',
        staffEntries,
      });
      expect(lecByHost).toEqual({ type: 'Lecture', source: 'staff' });

      // Neutral title classified as Recitation because host is mapped as TA
      const recByHost = classifyRecordingWithSource('Zoom Recording 14.11.2026', {
        host: 'Noa Levi',
        staffEntries,
      });
      expect(recByHost).toEqual({ type: 'Recitation', source: 'staff' });

      // Moodle staff fallback when no explicit user mapping exists (Hebrew name matched against English Host)
      const moodleStaff: CourseStaffMember[] = [
        { fullName: 'יואב לחיני', role: 'Lecture', rawRole: 'Teacher' },
        { fullName: 'נועה לוי', role: 'Recitation', rawRole: 'Teaching Assistant' },
      ];
      const byMoodleStaff = classifyRecordingWithSource('Session 07', {
        host: 'Yoav Lahini',
        moodleStaff,
      });
      expect(byMoodleStaff).toEqual({ type: 'Lecture', source: 'moodle_staff' });

      // Title keyword fallback when host is missing or unmapped
      const byTitle = classifyRecordingWithSource('תרגול 5 - אינדוקציה', {
        host: 'Unknown Guest',
        staffEntries,
        moodleStaff,
      });
      expect(byTitle).toEqual({ type: 'Recitation', source: 'title' });
    });

    it('reclassifies existing recordings immediately across courseIdAliases when staff mapping changes', () => {
      const recordings: PanoptoRecording[] = [
        {
          id: 'r1',
          title: 'Zoom Meeting 1',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=1',
          publishedDate: '2026-11-12',
          type: 'Lecture',
          host: 'Tal Golan',
          courseId: 100,
          sourceCourseId: 101,
          courseName: 'Physics 1',
          sectionName: 'Lectures',
        },
      ];

      const staffMap: Record<number, CoursePanoptoStaffEntry[]> = {
        100: [{ panoptoName: 'Tal Golan', role: 'Recitation' }],
      };
      const aliases = new Map<number, number[]>([
        [100, [100, 101]],
        [101, [100, 101]],
      ]);

      const updated = reclassifyPanoptoRecordings(recordings, staffMap, undefined, aliases);
      expect(updated[0].type).toBe('Recitation');
      expect(updated[0].classificationSource).toBe('staff');
      expect(updated[0].sectionName).toBe('Recitations');
    });

    it('parses Moodle staff roles, multilang names, and participants HTML safely (ignoring Students)', () => {
      expect(parseCourseStaffRole('editingteacher', 'Teacher')).toBe('Lecture');
      expect(parseCourseStaffRole('teacher', 'Teaching Assistant')).toBe('Recitation');
      expect(parseCourseStaffRole(undefined, 'מרצה')).toBe('Lecture');
      expect(parseCourseStaffRole(undefined, 'מתרגל')).toBe('Recitation');
      expect(parseCourseStaffRole('student', 'Student')).toBeNull();

      expect(
        extractMultilangPersonNames(
          '<span class="multilang" lang="he">יואב לחיני</span><span class="multilang" lang="en">Yoav Lahini</span>'
        )
      ).toEqual({ primary: 'יואב לחיני', english: 'Yoav Lahini' });

      expect(
        extractMultilangPersonNames('{mlang he}אדם חיטין ביאלוס{mlang}{mlang en}Adam Hitin Bialos{mlang}')
      ).toEqual({ primary: 'אדם חיטין ביאלוס', english: 'Adam Hitin Bialos' });

      const sampleHtml = `
        <table id="participants">
          <tbody>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=10"><span class="userinitials size-35">אח</span>אדם חיטין ביאלוס</a></th>
              <td class="cell c2">Teacher</td>
            </tr>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=11"><span class="userinitials size-35">יל</span>יואב לחיני</a></th>
              <td class="cell c2">Teaching Assistant</td>
            </tr>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=12">סטודנט לדוגמה</a></th>
              <td class="cell c2">Student</td>
            </tr>
          </tbody>
        </table>
      `;
      const parsed = parseParticipantsHtml(sampleHtml);
      expect(parsed).toEqual([
        { userId: 10, fullName: 'אדם חיטין ביאלוס', role: 'Lecture', rawRole: 'Teacher' },
        { userId: 11, fullName: 'יואב לחיני', role: 'Recitation', rawRole: 'Teaching Assistant' },
      ]);
    });

    it('ignores Students assigned to Moodle groups like "Recitation 01" or "Tutorial Group A" in parseParticipantsHtml', () => {
      // 1. Standard Moodle table with <thead> (checkbox td + th name + Roles td + Groups td + Last access td)
      const withTheadHtml = `
        <table id="participants">
          <thead>
            <tr>
              <th class="header c0" scope="col"><input type="checkbox" /></th>
              <th class="header c1" scope="col"><a href="#">First name / Last name</a></th>
              <th class="header c2" scope="col"><a href="#">Roles<span class="accesshide"> Sort by Roles Ascending</span></a></th>
              <th class="header c3" scope="col">Groups</th>
              <th class="header c4" scope="col">Last access to course</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="cell c0"><input type="checkbox" name="user10" /></td>
              <th class="cell c1" scope="row"><a href="/user/view.php?id=10">Yoav Lahini</a></th>
              <td class="cell c2"><span data-itemtype="roles">Teacher</span></td>
              <td class="cell c3"><span data-itemtype="groups">No groups</span></td>
              <td class="cell c4">5 mins 10 secs</td>
            </tr>
            <tr>
              <td class="cell c0"><input type="checkbox" name="user11" /></td>
              <th class="cell c1" scope="row"><a href="/user/view.php?id=11">Noa Levi</a></th>
              <td class="cell c2">Teaching Assistant</td>
              <td class="cell c3">Recitation 01</td>
              <td class="cell c4">1 hour 2 mins</td>
            </tr>
            <tr>
              <td class="cell c0"><input type="checkbox" name="user12" /></td>
              <th class="cell c1" scope="row"><a href="/user/view.php?id=12">Dana Student</a></th>
              <td class="cell c2">Student</td>
              <td class="cell c3">Recitation 01</td>
              <td class="cell c4">2 days</td>
            </tr>
            <tr>
              <td class="cell c0"><input type="checkbox" name="user13" /></td>
              <th class="cell c1" scope="row"><a href="/user/view.php?id=13">Omer Student</a></th>
              <td class="cell c2">Student</td>
              <td class="cell c3">Tutorial Group A</td>
              <td class="cell c4">Never</td>
            </tr>
            <tr>
              <td class="cell c0"><input type="checkbox" name="user14" /></td>
              <th class="cell c1" scope="row"><a href="/user/view.php?id=14">Maya Student</a></th>
              <td class="cell c2">Student</td>
              <td class="cell c3">Tutor Group A</td>
              <td class="cell c4">3 mins</td>
            </tr>
          </tbody>
        </table>
      `;
      expect(parseParticipantsHtml(withTheadHtml)).toEqual([
        { userId: 10, fullName: 'Yoav Lahini', role: 'Lecture', rawRole: 'Teacher' },
        { userId: 11, fullName: 'Noa Levi', role: 'Recitation', rawRole: 'Teaching Assistant' },
      ]);

      // 2. Hebrew <thead> column header ("תפקידים")
      const hebrewTheadHtml = `
        <table id="participants">
          <thead>
            <tr>
              <th scope="col">שם פרטי / שם משפחה</th>
              <th scope="col">תפקידים</th>
              <th scope="col">קבוצות</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=21">אלי אייזנברג</a></th>
              <td class="cell c2">מרצה</td>
              <td class="cell c3">אין קבוצות</td>
            </tr>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=22">תלמיד לדוגמה</a></th>
              <td class="cell c2">סטודנט</td>
              <td class="cell c3">תרגול 01</td>
            </tr>
          </tbody>
        </table>
      `;
      expect(parseParticipantsHtml(hebrewTheadHtml)).toEqual([
        { userId: 21, fullName: 'אלי אייזנברג', role: 'Lecture', rawRole: 'מרצה' },
      ]);

      // 3. Headerless table fragment with data-itemtype="roles" and data-itemtype="groups"
      const headlessDataItemtypeHtml = `
        <table id="participants">
          <tbody>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=31">Prof. Dan</a></th>
              <td class="cell c2"><span class="inplaceeditable" data-itemtype="roles"><a href="#">Teacher <span class="quickediticon"></span></a></span></td>
              <td class="cell c3"><span class="inplaceeditable" data-itemtype="groups">No groups</span></td>
            </tr>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=32">Student Ben</a></th>
              <td class="cell c2"><span class="inplaceeditable" data-itemtype="roles"><a href="#">Student <span class="quickediticon"></span></a></span></td>
              <td class="cell c3"><span class="inplaceeditable" data-itemtype="groups">Recitation 01</span></td>
            </tr>
          </tbody>
        </table>
      `;
      expect(parseParticipantsHtml(headlessDataItemtypeHtml)).toEqual([
        { userId: 31, fullName: 'Prof. Dan', role: 'Lecture', rawRole: 'Teacher' },
      ]);

      // 4. Headerless table fragment without data-itemtype="roles"
      const headlessPlainHtml = `
        <table id="participants">
          <tbody>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=41">Dr. Cohen</a></th>
              <td class="cell c2">Teacher</td>
              <td class="cell c3">No groups</td>
            </tr>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=42">TA Tal</a></th>
              <td class="cell c2">Teaching Assistant</td>
              <td class="cell c3">Tutorial Group A</td>
            </tr>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=43">Student Ron</a></th>
              <td class="cell c2">Student</td>
              <td class="cell c3">Recitation 01</td>
            </tr>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=44">Student Gal</a></th>
              <td class="cell c2">Student</td>
              <td class="cell c3">Tutorial Group A</td>
            </tr>
          </tbody>
        </table>
      `;
      expect(parseParticipantsHtml(headlessPlainHtml)).toEqual([
        { userId: 41, fullName: 'Dr. Cohen', role: 'Lecture', rawRole: 'Teacher' },
        { userId: 42, fullName: 'TA Tal', role: 'Recitation', rawRole: 'Teaching Assistant' },
      ]);

      // 5. Full Moodle 4.x page with earlier block <table> and <table id="user-index-participants-101">
      const moodle4PageHtml = `
        <html>
          <body>
            <table class="block-table">
              <thead><tr><th>Calendar</th><th>Events</th></tr></thead>
              <tbody><tr><td>Today</td><td>No events</td></tr></tbody>
            </table>
            <table id="user-index-participants-101" class="flexible table">
              <thead>
                <tr>
                  <th class="header c0" scope="col"><input type="checkbox" /></th>
                  <th class="header c1" scope="col">First name / Last name</th>
                  <th class="header c2" scope="col">Roles</th>
                  <th class="header c3" scope="col">Groups</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td class="cell c0"><input type="checkbox" /></td>
                  <th class="cell c1" scope="row"><a href="/user/view.php?id=51">Prof. Levi</a></th>
                  <td class="cell c2">Teacher</td>
                  <td class="cell c3">No groups</td>
                </tr>
                <tr>
                  <td class="cell c0"><input type="checkbox" /></td>
                  <th class="cell c1" scope="row"><a href="/user/view.php?id=52">Student Avi</a></th>
                  <td class="cell c2">Student</td>
                  <td class="cell c3">Recitation</td>
                </tr>
              </tbody>
            </table>
          </body>
        </html>
      `;
      expect(parseParticipantsHtml(moodle4PageHtml)).toEqual([
        { userId: 51, fullName: 'Prof. Levi', role: 'Lecture', rawRole: 'Teacher' },
      ]);

      // 6. Header row without <thead> or scope="col" (leading <td> checkbox + <th> headers) and themed <th> role cell
      const mixedHeaderNoTheadHtml = `
        <table>
          <tbody>
            <tr>
              <td class="header c0"><input type="checkbox" /></td>
              <th class="header c1">First name / Last name</th>
              <th class="header c2">Roles</th>
              <th class="header c3">Groups</th>
            </tr>
            <tr>
              <td class="cell c0"><input type="checkbox" /></td>
              <th class="cell c1"><a href="/user/view.php?id=61">TA Shira</a></th>
              <th class="cell c2">Teaching Assistant</th>
              <td class="cell c3">Recitation 01</td>
            </tr>
            <tr>
              <td class="cell c0"><input type="checkbox" /></td>
              <th class="cell c1"><a href="/user/view.php?id=62">Student Nir</a></th>
              <td class="cell c2">-</td>
              <td class="cell c3">Recitation</td>
            </tr>
          </tbody>
        </table>
      `;
      expect(parseParticipantsHtml(mixedHeaderNoTheadHtml)).toEqual([
        { userId: 61, fullName: 'TA Shira', role: 'Recitation', rawRole: 'Teaching Assistant' },
      ]);

      // 7. Headerless fragment without data-itemtype="roles": bare/numbered group names vs real Tutor / Recitation TA roles
      const headlessEdgeGroupsHtml = `
        <table id="participants">
          <tbody>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=71">Student Bare</a></th>
              <td class="cell c2">-</td>
              <td class="cell c3">Recitation</td>
            </tr>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=72">Student Heb</a></th>
              <td class="cell c2">תלמיד</td>
              <td class="cell c3">Tutorial</td>
            </tr>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=73">Student Num</a></th>
              <td class="cell c2">None</td>
              <td class="cell c3">TA 01</td>
            </tr>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=74">Student TutorGrp</a></th>
              <td class="cell c2">None</td>
              <td class="cell c3">Tutor 01</td>
            </tr>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=75">Real Tutor</a></th>
              <td class="cell c2">Tutor</td>
              <td class="cell c3">No groups</td>
            </tr>
            <tr>
              <th class="cell c1"><a href="/user/view.php?id=76">Real Recitation TA</a></th>
              <td class="cell c2">Recitation TA</td>
              <td class="cell c3">Recitation 02</td>
            </tr>
          </tbody>
        </table>
      `;
      expect(parseParticipantsHtml(headlessEdgeGroupsHtml)).toEqual([
        { userId: 75, fullName: 'Real Tutor', role: 'Recitation', rawRole: 'Tutor' },
        { userId: 76, fullName: 'Real Recitation TA', role: 'Recitation', rawRole: 'Recitation TA' },
      ]);
    });

    it('extracts host from Abstract in fetchPanoptoFolderSessions and classifies using staffEntries', async () => {
      const folderId = 'bbbb1111-2222-3333-4444-555555555555';
      global.fetch = (async () =>
        new Response(
          JSON.stringify({
            d: {
              Results: [
                {
                  DeliveryID: '05c6571f-fd73-4f88-a06c-b3ff00a6d491',
                  SessionName: 'שיעור 05 - פתרון מבחן',
                  StartTime: '/Date(1710460800000)/',
                  Duration: 5400,
                  Abstract: 'Zoom Meeting ID: 82300742209\r\n• Host: Eli Eisenberg\r\n• Duration: 1 hr 30 mins',
                },
                {
                  DeliveryID: '15c6571f-fd73-4f88-a06c-b3ff00a6d499',
                  SessionName: 'Session 05',
                  StartTime: '/Date(1710547200000)/',
                  Duration: 3600,
                  Abstract: 'Zoom Meeting ID: 82300742210\r\n• Host: Yoav Lahini\r\n• Duration: 60 mins',
                },
              ],
              Subfolders: [],
            },
          }),
          { status: 200 }
        )) as any;

      const sessions = await fetchPanoptoFolderSessions(folderId, 200, 'Quantum Mechanics', undefined, null, 0, {
        staffEntries: [
          { panoptoName: 'Eli Eisenberg', role: 'Lecture' },
          { panoptoName: 'Yoav Lahini', role: 'Recitation' },
        ],
      });

      expect(sessions).toHaveLength(2);
      const eliSession = sessions.find((s) => s.host === 'Eli Eisenberg');
      const yoavSession = sessions.find((s) => s.host === 'Yoav Lahini');
      expect(eliSession).toMatchObject({
        host: 'Eli Eisenberg',
        type: 'Lecture',
        classificationSource: 'staff',
      });
      expect(yoavSession).toMatchObject({
        host: 'Yoav Lahini',
        type: 'Recitation',
        classificationSource: 'staff',
      });
    });

    it('populates result.courseStaff in runSync even when 0 Panopto recordings exist (start of year)', async () => {
      const folderId = 'cccc1111-2222-3333-4444-555555555555';
      const seenWsCalls: Array<{ wsfunction: string | null; filter: string | null }> = [];

      global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = String(input);
        const bodyStr = init?.body ? String(init.body) : '';
        const params = new URLSearchParams(urlStr.includes('?') ? urlStr.split('?')[1] : bodyStr);
        const wsfn = params.get('wsfunction');
        if (urlStr.includes('webservice/rest/server.php')) {
          seenWsCalls.push({ wsfunction: wsfn, filter: params.get('moodlewssettingfilter') });
        }

        if (wsfn === 'core_webservice_get_site_info') {
          return new Response(JSON.stringify({ userid: 42, fullname: 'Test Student' }), { status: 200 });
        }
        if (wsfn === 'core_enrol_get_users_courses') {
          return new Response(
            JSON.stringify([{ id: 501, fullname: '0321-1101 - Classical Mechanics', shortname: '03211101' }]),
            { status: 200 }
          );
        }
        if (wsfn === 'mod_assign_get_assignments') {
          return new Response(JSON.stringify({ courses: [] }), { status: 200 });
        }
        if (wsfn === 'core_course_get_contents') {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (wsfn === 'mod_quiz_get_quizzes_by_courses') {
          return new Response(JSON.stringify({ quizzes: [] }), { status: 200 });
        }
        if (wsfn === 'gradereport_user_get_grade_items') {
          return new Response(JSON.stringify({ usergrades: [] }), { status: 200 });
        }
        if (wsfn === 'core_enrol_get_enrolled_users') {
          return new Response(
            JSON.stringify([
              {
                id: 77,
                fullname: 'יואב לחיני',
                roles: [{ shortname: 'editingteacher', name: 'Teacher' }],
              },
              {
                id: 78,
                fullname: 'סטודנט אחר',
                roles: [{ shortname: 'student', name: 'Student' }],
              },
            ]),
            { status: 200 }
          );
        }
        if (urlStr.includes('Data.svc/GetSessions')) {
          return new Response(JSON.stringify({ d: { Results: [], Subfolders: [] } }), { status: 200 });
        }
        if (urlStr.includes('Sessions/List.aspx')) {
          return new Response('<html><body></body></html>', { status: 200 });
        }
        return new Response('', { status: 200 });
      }) as any;

      const syncRes = await runSync(
        'TEST_TOKEN',
        [501],
        () => {},
        'https://moodle.tau.ac.il',
        undefined,
        undefined,
        undefined,
        undefined,
        {
          enablePanopto: true,
          lang: 'en',
          coursesPanoptoMap: { 501: folderId },
        }
      );

      const enrolledCall = seenWsCalls.find((c) => c.wsfunction === 'core_enrol_get_enrolled_users');
      expect(enrolledCall).toBeDefined();
      expect(enrolledCall?.filter).toBe('false');
      expect(syncRes.recordings).toEqual([]);
      expect(syncRes.courseStaff?.[501]).toEqual([
        { userId: 77, fullName: 'יואב לחיני', englishName: undefined, role: 'Lecture', rawRole: 'Teacher' },
      ]);
    });

    it('extracts Host from single-line bullet/pipe abstracts and matches hyphenated Hebrew names', () => {
      expect(
        extractPanoptoHostFromAbstract('Zoom Meeting ID: 82300742209 • Host: Yoav Lahini • Start: 11/12/2026')
      ).toBe('Yoav Lahini');
      expect(
        extractPanoptoHostFromAbstract('Meeting | Host: Eli Eisenberg | Duration: 50 mins')
      ).toBe('Eli Eisenberg');
      expect(doesHostMatchPersonName('Adam Hitin Bialos', 'אדם חיטין-ביאלוס')).toBe(true);
    });

    it('maps Non-editing teacher and regional multilang subtags accurately', () => {
      expect(parseCourseStaffRole(undefined, 'Non-editing teacher')).toBe('Recitation');
      expect(parseCourseStaffRole(undefined, 'מורה ללא הרשאות עריכה')).toBe('Recitation');
      expect(parseCourseStaffRole(undefined, 'מורה שאינו עורך')).toBe('Recitation');
      expect(parseCourseStaffRole(undefined, 'Teacher')).toBe('Lecture');

      expect(
        extractMultilangPersonNames('<span lang="he_il" class="multilang">יואב לחיני</span><span lang="en_us" class="multilang">Yoav Lahini</span>')
      ).toEqual({ primary: 'יואב לחיני', english: 'Yoav Lahini' });

      expect(
        extractMultilangPersonNames('{mlang he_il}אלי אייזנברג{mlang}{mlang en-US}Eli Eisenberg{mlang}')
      ).toEqual({ primary: 'אלי אייזנברג', english: 'Eli Eisenberg' });
    });

    it('routes root-fetched courses (including Semester A next-year and prior-year titles) to root URL and archive-instance strategies to /YYYY in getCourseStaff', async () => {
      const currentYear = new Date().getFullYear();
      const archiveYear = currentYear - 1;
      const semAYear = currentYear + 1;
      const staffRequestUrls: string[] = [];
      const origFetch = global.fetch;

      global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const body = init?.body ? String(init.body) : '';
        const combined = `${url} ${body}`;

        if (combined.includes('core_enrol_get_users_courses')) {
          return new Response(
            JSON.stringify([
              { id: 801, shortname: `0368-1111-01-${currentYear}-1`, fullname: 'Current Course', idnumber: `0368-1111-01-${currentYear}-1` },
              { id: 802, shortname: `0368-1111-01-${archiveYear}-1`, fullname: `Safety Tutorial ${archiveYear}`, idnumber: `0368-1111-01-${archiveYear}-1` },
              { id: 803, shortname: `0368-1111-01-${semAYear}-1`, fullname: 'Semester A Course', idnumber: `0368-1111-01-${semAYear}-1` },
            ]),
            { status: 200 }
          );
        }

        if (combined.includes('core_enrol_get_enrolled_users')) {
          staffRequestUrls.push(url);
          return new Response(
            JSON.stringify([
              { id: 11, fullname: 'יואב לחיני', roles: [{ shortname: 'editingteacher', name: 'Teacher' }] },
            ]),
            { status: 200 }
          );
        }

        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      try {
        const rootStrategy = new RestMoodleStrategy({
          token: 'TEST_TOKEN',
          baseUrl: 'https://moodle.tau.ac.il',
          lang: 'en',
        });
        await rootStrategy.getEnrolledCourses(999);
        const currentStaff = await rootStrategy.getCourseStaff(801);
        const priorTitleStaff = await rootStrategy.getCourseStaff(802);
        const semAStaff = await rootStrategy.getCourseStaff(803);

        const archiveStrategy = new RestMoodleStrategy({
          token: 'ARCHIVE_TOKEN',
          baseUrl: `https://moodle.tau.ac.il/${archiveYear}`,
          lang: 'en',
        });
        const archiveStaff = await archiveStrategy.getCourseStaff(802);

        expect(currentStaff).toHaveLength(1);
        expect(priorTitleStaff).toHaveLength(1);
        expect(semAStaff).toHaveLength(1);
        expect(archiveStaff).toHaveLength(1);

        expect(staffRequestUrls).toHaveLength(4);
        expect(staffRequestUrls[0]).toContain('https://moodle.tau.ac.il/webservice/rest/server.php');
        expect(staffRequestUrls[0]).not.toContain(`/${currentYear}/`);
        expect(staffRequestUrls[1]).toContain('https://moodle.tau.ac.il/webservice/rest/server.php');
        expect(staffRequestUrls[1]).not.toContain(`/${archiveYear}/`);
        expect(staffRequestUrls[2]).toContain('https://moodle.tau.ac.il/webservice/rest/server.php');
        expect(staffRequestUrls[2]).not.toContain(`/${semAYear}/`);
        expect(staffRequestUrls[3]).toContain(`https://moodle.tau.ac.il/${archiveYear}/webservice/rest/server.php`);
      } finally {
        global.fetch = origFetch;
      }
    });

    it('retries /user/index.php with lang=he and restores lang=en when English HTML hides Hebrew-only staff', async () => {
      const seenPageUrls: string[] = [];
      const origFetch = global.fetch;

      global.fetch = jest.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        seenPageUrls.push(url);

        if (url.includes('lang=he')) {
          return {
            ok: true,
            status: 200,
            url,
            text: async () => `
              <html lang="he">
              <body>
                <table id="participants">
                  <tbody>
                    <tr id="user-index-participants-100_r0">
                      <th class="cell c1"><a href="/user/view.php?id=77">יואב לחיני</a></th>
                      <td class="cell c2">מרצה</td>
                    </tr>
                  </tbody>
                </table>
              </body>
              </html>
            `,
          } as Response;
        }

        return {
          ok: true,
          status: 200,
          url,
          text: async () => '<html lang="en"><body><table id="participants"><tbody></tbody></table></body></html>',
        } as Response;
      }) as typeof fetch;

      try {
        const staff = await fetchCourseStaffFromParticipantsPage(601, 'https://moodle.tau.ac.il');
        expect(staff).toEqual([
          { userId: 77, fullName: 'יואב לחיני', role: 'Lecture', rawRole: 'מרצה' },
        ]);
        expect(seenPageUrls.some((u) => u.includes('perpage=5000'))).toBe(true);
        expect(seenPageUrls.some((u) => u.includes('lang=he'))).toBe(true);
        expect(seenPageUrls.some((u) => u.includes('lang=en'))).toBe(true);
      } finally {
        global.fetch = origFetch;
      }
    });

    it('shares coursesPanoptoStaff across unified parent and child course portals during runSync', async () => {
      const origFetch = global.fetch;
      global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const body = init?.body ? String(init.body) : '';

        if (url.includes('core_webservice_get_site_info')) {
          return new Response(JSON.stringify({ userid: 1 }), { status: 200 });
        }
        if (url.includes('core_enrol_get_users_courses')) {
          return new Response(
            JSON.stringify([
              { id: 701, shortname: '0368-2154-01-2026-1', fullname: 'Physics 2 (Lecture)', idnumber: '0368215401' },
              { id: 702, shortname: '0368-2154-06-2026-1', fullname: 'Physics 2 (Recitation)', idnumber: '0368215406' },
            ]),
            { status: 200 }
          );
        }
        if (url.includes('core_course_get_contents')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.includes('mod_assign_get_assignments')) {
          return new Response(JSON.stringify({ courses: [] }), { status: 200 });
        }
        if (url.includes('core_block_get_course_blocks')) {
          const isChild = body.includes('courseid=702') || url.includes('courseid=702');
          const folderUuid = isChild
            ? 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
            : 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
          return new Response(
            JSON.stringify({
              blocks: [
                {
                  name: 'panopto',
                  contents: {
                    content: `<a href="https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx#folderID=%22${folderUuid}%22">Panopto</a>`,
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url.includes('core_enrol_get_enrolled_users')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.includes('Data.svc/GetSessions')) {
          const payload = JSON.parse(body || '{}');
          const folderId = payload?.queryParameters?.folderID || '';
          if (folderId.includes('aaaaaaaa')) {
            return new Response(
              JSON.stringify({
                d: {
                  Results: [
                    {
                      DeliveryID: '11111111-1111-4111-8111-111111111111',
                      SessionName: 'Weekly Session 01',
                      Abstract: '• Host: Adam Hitin Bialos\n• Start: 11/12/2026',
                      StartTime: '/Date(1794400000000)/',
                      Duration: 3000,
                      ViewerUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=11111111-1111-4111-8111-111111111111',
                    },
                  ],
                  Subfolders: [],
                },
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({ d: { Results: [], Subfolders: [] } }), { status: 200 });
        }
        if (url.includes('Sessions/List.aspx')) {
          return new Response('<html><body></body></html>', { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      try {
        const syncRes = await runSync(
          'TEST_TOKEN',
          [701, 702],
          () => {},
          'https://moodle.tau.ac.il',
          undefined,
          undefined,
          undefined,
          undefined,
          {
            enablePanopto: true,
            coursesPanoptoMap: {
              701: 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',
              702: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
            },
            coursesPanoptoStaff: {
              // Configured ONLY on parent unified course 701
              701: [
                {
                  moodleName: 'אדם חיטין ביאלוס',
                  panoptoName: 'Adam Hitin Bialos',
                  role: 'Recitation',
                },
              ],
            },
          }
        );

        expect(syncRes.recordings).toHaveLength(1);
        expect(syncRes.recordings?.[0]?.courseId).toBe(702);
        expect(syncRes.recordings?.[0]?.type).toBe('Recitation');
        expect(syncRes.recordings?.[0]?.classificationSource).toBe('staff');
      } finally {
        global.fetch = origFetch;
      }
    });

    it('partitions recordings exclusively by picked hosts and hides all others unless none are chosen', () => {
      const sampleRecs: PanoptoRecording[] = [
        {
          id: 'r1',
          title: 'Lecture 1',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=r1',
          publishedDate: '2026-11-12',
          type: 'Lecture',
          courseId: 101,
          courseName: 'Physics 2',
          host: 'Yoav Lahini',
        },
        {
          id: 'r2',
          title: 'Recitation 1',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=r2',
          publishedDate: '2026-11-13',
          type: 'Recitation',
          courseId: 101,
          courseName: 'Physics 2',
          host: 'Adam Hitin Bialos',
        },
        {
          id: 'r3',
          title: 'Other Group',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=r3',
          publishedDate: '2026-11-14',
          type: 'Recitation',
          courseId: 101,
          courseName: 'Physics 2',
          host: 'Dana Levi',
        },
        {
          id: 'r4',
          title: 'Guest Upload',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=r4',
          publishedDate: '2026-11-15',
          type: 'Lecture',
          courseId: 101,
          courseName: 'Physics 2',
        },
      ];

      // 1. When no lecturers/TAs are chosen, nothing is hidden
      const noFilter = partitionPanoptoRecordingsByTrackedHosts(sampleRecs, []);
      expect(noFilter.isFilteringActive).toBe(false);
      expect(noFilter.visible).toHaveLength(4);
      expect(noFilter.hidden).toHaveLength(0);

      // 2. When only Yoav is picked, show Yoav exclusively and hide all other recordings
      const oneHost = partitionPanoptoRecordingsByTrackedHosts(sampleRecs, [
        { panoptoName: 'Yoav Lahini', role: 'Lecture' },
      ]);
      expect(oneHost.isFilteringActive).toBe(true);
      expect(oneHost.visible.map((r) => r.id)).toEqual(['r1']);
      expect(oneHost.hidden.map((r) => r.id)).toEqual(['r2', 'r3', 'r4']);

      // 3. Phonetic Hebrew match in entries keeps matching English host visible
      const hebrewStaff = partitionPanoptoRecordingsByTrackedHosts(sampleRecs, [
        { moodleName: 'אדם חיטין ביאלוס', panoptoName: '', role: 'Recitation' },
      ]);
      expect(hebrewStaff.visible.map((r) => r.id)).toEqual(['r2']);
      expect(doesRecordingMatchStaffEntries({ host: 'Dana Levi' }, [{ panoptoName: 'Yoav Lahini', role: 'Lecture' }])).toBe(false);
    });

    it('toggleTrackedHostEntry adds host with recording type, attaches moodleName, and untoggles when re-clicked', () => {
      const moodleStaff: CourseStaffMember[] = [
        { fullName: 'אדם חיטין ביאלוס', role: 'Recitation' },
      ];
      const added = toggleTrackedHostEntry([], 'Adam Hitin Bialos', 'Recitation', moodleStaff);
      expect(added).toEqual([
        {
          moodleName: 'אדם חיטין ביאלוס',
          panoptoName: 'Adam Hitin Bialos',
          role: 'Recitation',
        },
      ]);

      const addedSecond = toggleTrackedHostEntry(added, 'Yoav Lahini', 'Lecture', moodleStaff);
      expect(addedSecond).toHaveLength(2);
      expect(addedSecond[1]).toEqual({ panoptoName: 'Yoav Lahini', role: 'Lecture' });

      const untoggled = toggleTrackedHostEntry(addedSecond, 'Adam Hitin Bialos', 'Recitation', moodleStaff);
      expect(untoggled).toEqual([{ panoptoName: 'Yoav Lahini', role: 'Lecture' }]);
    });

    it('partitions manually dismissed recordings into hidden even when no staff filter is active', () => {
      const recs: PanoptoRecording[] = [
        {
          id: 'rec-a',
          courseId: 705,
          courseName: 'Physics C',
          title: 'Lecture 1',
          type: 'Lecture',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=rec-a',
          publishedDate: '2026-11-01',
          host: 'Yoav Lahini',
        },
        {
          id: 'rec-b',
          courseId: 705,
          courseName: 'Physics C',
          title: 'Lecture 2',
          type: 'Lecture',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=rec-b',
          publishedDate: '2026-11-08',
          host: 'Yoav Lahini',
        },
      ];

      const partitioned = partitionPanoptoRecordingsByTrackedHosts(recs, [], ['rec-a']);
      expect(partitioned.isFilteringActive).toBe(true);
      expect(partitioned.visible.map((r) => r.id)).toEqual(['rec-b']);
      expect(partitioned.hidden.map((r) => r.id)).toEqual(['rec-a']);
    });

    it('runSync reuses cachedCourseStaff and avoids re-fetching Moodle staff on subsequent syncs', async () => {
      const origFetch = global.fetch;
      let enrolledUsersFetchCount = 0;

      global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const body = typeof init?.body === 'string' ? init.body : '';
        if (url.includes('core_enrol_get_enrolled_users')) {
          enrolledUsersFetchCount++;
        }
        if (url.includes('core_webservice_get_site_info')) {
          return new Response(JSON.stringify({ userid: 1, fullname: 'Test' }), { status: 200 });
        }
        if (url.includes('core_enrol_get_users_courses')) {
          return new Response(
            JSON.stringify([{ id: 705, shortname: '0321-1000-01-2026-1', fullname: 'Physics C' }]),
            { status: 200 }
          );
        }
        if (url.includes('core_course_get_contents') || url.includes('mod_assign_get_assignments') || url.includes('core_block_get_course_blocks')) {
          return new Response(JSON.stringify(url.includes('mod_assign') ? { courses: [] } : url.includes('blocks') ? { blocks: [] } : []), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      try {
        const cachedStaff: Record<number, CourseStaffMember[]> = {
          705: [{ fullName: 'יואב לחיני', role: 'Lecture' }],
        };
        const res = await runSync(
          'TEST_TOKEN',
          [705],
          () => {},
          'https://moodle.tau.ac.il',
          undefined,
          undefined,
          undefined,
          undefined,
          {
            enablePanopto: true,
            cachedCourseStaff: cachedStaff,
          }
        );

        expect(enrolledUsersFetchCount).toBe(0);
        expect(res.courseStaff?.[705]).toEqual(cachedStaff[705]);
      } finally {
        global.fetch = origFetch;
      }
    });
  });

  describe('TC-PAN-C1: panopto_content.php AJAX Discovery, Panopto 17.18 Auth Probes & Un-Gated Tier 3', () => {
    it('discovers folder UUID via POST /blocks/panopto/panopto_content.php on lazy placeholder (raw HTML and JSON-wrapped)', async () => {
      const folderUuid = 'a1b2c3d4-e5f6-4789-abcd-ef0123456789';
      const ajaxRequests: Array<{ url: string; headers: Record<string, string>; body: string }> = [];

      const customFetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const headers = (init?.headers || {}) as Record<string, string>;
        const body = init?.body ? String(init.body) : '';

        if (url.includes('core_block_get_course_blocks')) {
          return new Response(
            JSON.stringify({
              blocks: [
                {
                  name: 'panopto',
                  instanceid: 3802,
                  contents: {
                    title: 'Panopto',
                    content: '<div id="panopto_block_3802"><div id="loading_text">Loading...</div></div>',
                    footer: '',
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }

        if (url.endsWith('/blocks/panopto/panopto_content.php')) {
          ajaxRequests.push({ url, headers, body });
          // Return JSON-escaped string payload to verify unwrapping
          return new Response(
            JSON.stringify(
              `<div class="panoptoLink"><a href="https:\\/\\/tau.cloud.panopto.eu\\/Panopto\\/Pages\\/Sessions\\/List.aspx?folderID=${folderUuid}">Course Recordings</a></div>`
            ),
            { status: 200 }
          );
        }

        return new Response('', { status: 404 });
      });

      const jar = CookieJar.fromCookies('MoodleSession=testSess');
      const result = await discoverPanoptoFromMoodleBlocks(
        'WS_TOK',
        321213001,
        'https://moodle.tau.ac.il',
        'https://tau.cloud.panopto.eu',
        { fetch: customFetch as any },
        { jar, sesskey: 'SK_PANOPT' }
      );

      expect(result.folderIds).toEqual([folderUuid]);
      expect(ajaxRequests).toHaveLength(1);
      expect(ajaxRequests[0].headers['X-Requested-With']).toBe('XMLHttpRequest');
      expect(ajaxRequests[0].headers['Referer']).toBe('https://moodle.tau.ac.il/course/view.php?id=321213001');
      const params = new URLSearchParams(ajaxRequests[0].body);
      expect(params.get('courseid')).toBe('321213001');
      expect(params.get('sesskey')).toBe('SK_PANOPT');

      // Non-lazy block with existing folder link must NOT call panopto_content.php, and login HTML is ignored
      let ajaxCallsSecond = 0;
      const directFetch = jest.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('core_block_get_course_blocks')) {
          return new Response(
            JSON.stringify({
              blocks: [
                {
                  name: 'panopto',
                  contents: {
                    content: `<a href="https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx?folderID=${folderUuid}">Open</a>`,
                    footer: '',
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url.includes('panopto_content.php')) {
          ajaxCallsSecond++;
        }
        return new Response('', { status: 404 });
      });

      const directRes = await discoverPanoptoFromMoodleBlocks(
        'WS_TOK',
        321213001,
        'https://moodle.tau.ac.il',
        'https://tau.cloud.panopto.eu',
        { fetch: directFetch as any },
        { jar }
      );
      expect(directRes.folderIds).toEqual([folderUuid]);
      expect(ajaxCallsSecond).toBe(0);
    });

    it('detects Panopto 17.18 Home.aspx / Data.svc auth and falls back to SSO.php?course_id on guest response', async () => {
      // 1. Unquoted JS marker on Home.aspx when /Api/v1/users/me returns 401
      const homeAuthFetch = jest.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/Panopto/Api/v1/users/me')) {
          return new Response('{}', { status: 401 });
        }
        if (url.includes('/Panopto/Pages/Home.aspx')) {
          return new Response(
            `<script>Panopto.user = { isAuthenticated: true, userId: '12345678-1234-1234-1234-123456789abc' };</script>`,
            { status: 200 }
          );
        }
        throw new Error(`Unexpected URL: ${url}`);
      });
      expect(
        await ensurePanoptoAuthenticated(
          'https://tau.cloud.panopto.eu',
          'https://moodle.tau.ac.il',
          new CookieJar(),
          undefined,
          { fetch: homeAuthFetch as any }
        )
      ).toBe(true);

      // 2. Guest Home.aspx (isAuthenticated: false) + empty Data.svc Results: [] must NOT false-positive; falls back to SSO.php?course_id=...
      let ssoUrlSeen = '';
      const guestFallbackFetch = jest.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/Panopto/Api/v1/users/me')) {
          return new Response('{}', { status: 401 });
        }
        if (url.includes('/Panopto/Pages/Home.aspx')) {
          return new Response(
            `<script>Panopto.user = { isAuthenticated: false, userId: '00000000-0000-0000-0000-000000000000' };</script>`,
            { status: 200 }
          );
        }
        if (url.includes('/Panopto/Services/Data.svc/GetSessions')) {
          return new Response(JSON.stringify({ d: { Results: [] } }), { status: 200 });
        }
        if (url.includes('/blocks/panopto/SSO.php')) {
          ssoUrlSeen = url;
          return new Response('', {
            status: 302,
            headers: {
              location: 'https://tau.cloud.panopto.eu/Panopto/Pages/Home.aspx',
              'set-cookie': '.ASPXAUTH=SSO_COURSE_OK; Path=/',
            },
          });
        }
        return new Response('', { status: 404 });
      });

      const okGuestSso = await ensurePanoptoAuthenticated(
        'https://tau.cloud.panopto.eu',
        'https://moodle.tau.ac.il',
        CookieJar.fromCookies('MoodleSession=active'),
        undefined,
        { fetch: guestFallbackFetch as any, sampleCourseId: 321213001 }
      );
      expect(okGuestSso).toBe(true);
      expect(ssoUrlSeen).toBe('https://moodle.tau.ac.il/blocks/panopto/SSO.php?course_id=321213001');
    });

    it('un-gates Tier 3 discoverCourseFolderFromBrowse in runSync and persists discoveredPanoptoFolders (excluding manual overrides)', async () => {
      const discoveredUuid = 'd1d2d3d4-1111-2222-3333-444455556666';
      const manualUuid = 'e1e2e3e4-9999-8888-7777-666655554444';
      const partialSnapshots: Array<any> = [];

      const customFetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = init?.body ? String(init.body) : '';
        const fnMatch = (fn: string) => url.includes(fn) || body.includes(fn);

        if (fnMatch('core_webservice_get_site_info')) {
          return new Response(JSON.stringify({ userid: 1, fullname: 'Test Student' }), { status: 200 });
        }
        if (fnMatch('core_enrol_get_users_courses')) {
          return new Response(
            JSON.stringify([
              { id: 321213001, shortname: '0321-2130-01-2026-1', fullname: '0321213001 - Quantum Mechanics' },
              { id: 502, shortname: '0321-5020-01-2026-1', fullname: '0321502001 - Optics' },
            ]),
            { status: 200 }
          );
        }
        if (fnMatch('mod_assign_get_assignments')) {
          return new Response(JSON.stringify({ courses: [] }), { status: 200 });
        }
        if (fnMatch('mod_quiz_get_quizzes_by_courses')) {
          return new Response(JSON.stringify({ quizzes: [] }), { status: 200 });
        }
        if (fnMatch('gradereport_user_get_grade_items')) {
          return new Response(JSON.stringify({ usergrades: [] }), { status: 200 });
        }
        if (fnMatch('core_enrol_get_enrolled_users')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (fnMatch('core_course_get_contents')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (fnMatch('core_block_get_course_blocks')) {
          return new Response(JSON.stringify({ blocks: [] }), { status: 200 });
        }
        if (url.includes('/Panopto/Api/v1/users/me') || url.includes('/Panopto/Pages/Home.aspx')) {
          return new Response('', { status: 401 });
        }
        if (url.includes('/blocks/panopto/SSO.php')) {
          return new Response('', { status: 403 });
        }
        if (url.includes('/Panopto/Services/Data.svc/GetSessions')) {
          const parsed = body ? JSON.parse(body) : {};
          const qp = parsed.queryParameters || {};
          // Auth probe (no query, no folderID) fails so ensurePanoptoSession returns false
          if (!qp.folderID && !qp.query) {
            return new Response('', { status: 401 });
          }
          // Tier 3 search query returns folder match for 0321213001
          if (qp.query) {
            return new Response(
              JSON.stringify({
                d: {
                  Results: [
                    {
                      DeliveryID: 'del-tier3-1',
                      SessionName: 'Lecture 1',
                      FolderID: discoveredUuid,
                      FolderName: '0321213001 - Quantum Mechanics',
                      StartTime: '/Date(1730000000000)/',
                      Duration: 3600,
                    },
                  ],
                },
              }),
              { status: 200 }
            );
          }
          // Folder fetch for discoveredUuid or manualUuid
          return new Response(
            JSON.stringify({
              d: {
                Results: [
                  {
                    DeliveryID: qp.folderID === discoveredUuid ? 'del-tier3-1' : 'del-manual-1',
                    SessionName: qp.folderID === discoveredUuid ? 'Quantum Lecture 1' : 'Optics Lecture 1',
                    FolderID: qp.folderID,
                    FolderName: qp.folderID === discoveredUuid ? 'Quantum' : 'Optics',
                    StartTime: '/Date(1730000000000)/',
                    Duration: 3600,
                  },
                ],
                Subfolders: [],
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      });

      const syncRes = await runSync(
        'TEST_TOKEN',
        [321213001, 502],
        () => {},
        'https://moodle.tau.ac.il',
        undefined,
        undefined,
        undefined,
        (partial) => {
          if (partial.recordings || partial.discoveredPanoptoFolders) {
            partialSnapshots.push(partial);
          }
        },
        {
          enablePanopto: true,
          useNativeCookies: false,
          coursesPanoptoMap: { 502: manualUuid },
          fetch: customFetch as any,
        }
      );

      expect(syncRes.recordings?.length).toBeGreaterThanOrEqual(2);
      expect(syncRes.discoveredPanoptoFolders).toEqual({ 321213001: discoveredUuid });
      expect(syncRes.errors.some((e) => e.context === 'Panopto Authentication')).toBe(false);
      expect(partialSnapshots.some((p) => p.discoveredPanoptoFolders?.[321213001] === discoveredUuid)).toBe(true);
    });

    it('deduplicates and awaits concurrent Tier 3 forced re-auth across multiple courses without spurious auth errors', async () => {
      const folder1 = '11111111-1111-4111-8111-111111111111';
      const folder2 = '22222222-2222-4222-8222-222222222222';
      let panoptoAuthed = false;
      const authCalls: boolean[] = [];

      const customFetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = init?.body ? String(init.body) : '';
        const fnMatch = (fn: string) => url.includes(fn) || body.includes(fn);

        if (fnMatch('core_webservice_get_site_info')) {
          return new Response(JSON.stringify({ userid: 1, fullname: 'Test Student' }), { status: 200 });
        }
        if (fnMatch('core_enrol_get_users_courses')) {
          return new Response(
            JSON.stringify([
              { id: 321213001, shortname: '0321-2130-01-2026-1', fullname: '0321213001 - Quantum Mechanics' },
              { id: 321213002, shortname: '0321-2131-01-2026-1', fullname: '0321213101 - Statistical Mechanics' },
            ]),
            { status: 200 }
          );
        }
        if (fnMatch('mod_assign_get_assignments')) {
          return new Response(JSON.stringify({ courses: [] }), { status: 200 });
        }
        if (fnMatch('mod_quiz_get_quizzes_by_courses')) {
          return new Response(JSON.stringify({ quizzes: [] }), { status: 200 });
        }
        if (fnMatch('gradereport_user_get_grade_items')) {
          return new Response(JSON.stringify({ usergrades: [] }), { status: 200 });
        }
        if (fnMatch('core_enrol_get_enrolled_users')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (fnMatch('core_course_get_contents')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (fnMatch('core_block_get_course_blocks')) {
          return new Response(JSON.stringify({ blocks: [] }), { status: 200 });
        }
        if (url.includes('/Panopto/Services/Data.svc/GetSessions')) {
          if (!panoptoAuthed) {
            return new Response('', { status: 401 });
          }
          const parsed = body ? JSON.parse(body) : {};
          const qp = parsed.queryParameters || {};
          if (qp.query) {
            const isCourse1 = String(qp.query).includes('321213001') || String(qp.query).includes('0321213001') || String(qp.query).includes('Quantum');
            const fid = isCourse1 ? folder1 : folder2;
            const fname = isCourse1 ? '0321213001 - Quantum Mechanics' : '0321213101 - Statistical Mechanics';
            return new Response(
              JSON.stringify({
                d: {
                  Results: [
                    {
                      DeliveryID: isCourse1 ? 'del-c1' : 'del-c2',
                      SessionName: 'Lecture 1',
                      FolderID: fid,
                      FolderName: fname,
                      StartTime: '/Date(1730000000000)/',
                      Duration: 3600,
                    },
                  ],
                },
              }),
              { status: 200 }
            );
          }
          return new Response(
            JSON.stringify({
              d: {
                Results: [
                  {
                    DeliveryID: qp.folderID === folder1 ? 'del-c1' : 'del-c2',
                    SessionName: qp.folderID === folder1 ? 'Quantum Lecture 1' : 'Stat Mech Lecture 1',
                    FolderID: qp.folderID,
                    FolderName: qp.folderID === folder1 ? 'Quantum' : 'Stat Mech',
                    StartTime: '/Date(1730000000000)/',
                    Duration: 3600,
                  },
                ],
                Subfolders: [],
              },
            }),
            { status: 200 }
          );
        }
        return new Response('', { status: 200 });
      });

      const syncRes = await runSync(
        'TEST_TOKEN',
        [321213001, 321213002],
        () => {},
        'https://moodle.tau.ac.il',
        undefined,
        undefined,
        undefined,
        undefined,
        {
          enablePanopto: true,
          useNativeCookies: true,
          fetch: customFetch as any,
          onEnsurePanoptoAuth: async (forceRefresh) => {
            authCalls.push(Boolean(forceRefresh));
            if (!forceRefresh) return false;
            await new Promise((r) => setTimeout(r, 40));
            panoptoAuthed = true;
            return true;
          },
        }
      );

      expect(authCalls).toEqual([false, true]);
      expect(syncRes.discoveredPanoptoFolders).toEqual({
        321213001: folder1,
        321213002: folder2,
      });
      expect(syncRes.recordings?.length).toBeGreaterThanOrEqual(2);
      expect(syncRes.errors.filter((e) => e.context === 'Panopto Authentication')).toEqual([]);
    });

    it('shares normalized formatSesskeyCache for root Moodle URL and never leaks root sesskey to archive-year courses', async () => {
      const currentYear = new Date().getFullYear();
      const archiveYear = currentYear - 1;
      let rootMyCount = 0;
      const contentCalls: Array<{ url: string; sesskey: string | null }> = [];

      const customFetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = init?.body ? String(init.body) : '';
        const fnMatch = (fn: string) => url.includes(fn) || body.includes(fn);

        if (fnMatch('core_webservice_get_site_info')) {
          return new Response(JSON.stringify({ userid: 1, fullname: 'Test Student' }), { status: 200 });
        }
        if (fnMatch('core_enrol_get_users_courses')) {
          return new Response(
            JSON.stringify([
              {
                id: 901,
                shortname: `0368-1111-01-${currentYear}-1`,
                idnumber: `0368-1111-01-${currentYear}-1`,
                fullname: 'Current Course',
              },
              {
                id: 902,
                shortname: `0368-1111-01-${archiveYear}-1`,
                idnumber: `0368-1111-01-${archiveYear}-1`,
                fullname: 'Archive Course',
                instanceUrl: `https://moodle.tau.ac.il/${archiveYear}`,
              },
            ]),
            { status: 200 }
          );
        }
        if (fnMatch('mod_assign_get_assignments')) {
          return new Response(JSON.stringify({ courses: [] }), { status: 200 });
        }
        if (fnMatch('mod_quiz_get_quizzes_by_courses')) {
          return new Response(JSON.stringify({ quizzes: [] }), { status: 200 });
        }
        if (fnMatch('gradereport_user_get_grade_items')) {
          return new Response(JSON.stringify({ usergrades: [] }), { status: 200 });
        }
        if (fnMatch('core_enrol_get_enrolled_users')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (fnMatch('core_course_get_contents')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url === `https://moodle.tau.ac.il/${archiveYear}/my/` || url === `https://moodle.tau.ac.il/${archiveYear}/my`) {
          return new Response('Not Found', { status: 404 });
        }
        if (url === 'https://moodle.tau.ac.il/my/' || url === 'https://moodle.tau.ac.il/my') {
          rootMyCount++;
          return new Response('<script>M.cfg = {"sesskey":"SKROOT0001"};</script>', { status: 200 });
        }
        if (fnMatch('core_block_get_course_blocks')) {
          return new Response(
            JSON.stringify({
              blocks: [
                {
                  name: 'panopto',
                  contents: {
                    content: '<div id="panopto_block_1"><div id="loading_text">Loading...</div></div>',
                    footer: '',
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url.endsWith('/blocks/panopto/panopto_content.php')) {
          const params = new URLSearchParams(body);
          contentCalls.push({ url, sesskey: params.get('sesskey') });
          return new Response('<div></div>', { status: 200 });
        }
        if (url.includes('/Panopto/Services/Data.svc/GetSessions')) {
          return new Response(JSON.stringify({ d: { Results: [] } }), { status: 200 });
        }
        return new Response('', { status: 200 });
      });

      await runSync(
        'TEST_TOKEN',
        [901, 902],
        () => {},
        'https://moodle.tau.ac.il',
        undefined,
        undefined,
        undefined,
        undefined,
        {
          enablePanopto: true,
          useNativeCookies: true,
          fetch: customFetch as any,
          onEnsurePanoptoAuth: async () => true,
        }
      );

      expect(rootMyCount).toBe(1);
      const rootCall = contentCalls.find((c) => c.url === 'https://moodle.tau.ac.il/blocks/panopto/panopto_content.php');
      const archiveCall = contentCalls.find(
        (c) => c.url === `https://moodle.tau.ac.il/${archiveYear}/blocks/panopto/panopto_content.php`
      );
      expect(rootCall?.sesskey).toBe('SKROOT0001');
      expect(archiveCall).toBeDefined();
      expect(archiveCall?.sesskey).toBeNull();
    });

    it('extracts folder from panopto_content.php JSON html field despite loginUrl metadata and rejects logintoken/saml2 forms', async () => {
      const folderUuid = 'f1f2f3f4-1111-4222-8333-444455556666';
      const jar = CookieJar.fromCookies('MoodleSession=testSess');

      const mockBlockAjax = (payload: string) =>
        jest.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('core_block_get_course_blocks')) {
            return new Response(
              JSON.stringify({
                blocks: [
                  {
                    name: 'panopto',
                    contents: {
                      content: '<div id="panopto_block_1"><div id="loading_text">Loading...</div></div>',
                      footer: '',
                    },
                  },
                ],
              }),
              { status: 200 }
            );
          }
          if (url.endsWith('/blocks/panopto/panopto_content.php')) {
            return new Response(payload, { status: 200 });
          }
          return new Response('', { status: 404 });
        });

      const jsonWithLoginUrl = await discoverPanoptoFromMoodleBlocks(
        'WS_TOK',
        321213001,
        'https://moodle.tau.ac.il',
        'https://tau.cloud.panopto.eu',
        {
          fetch: mockBlockAjax(
            JSON.stringify({
              html: `<a href="https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx?folderID=${folderUuid}">Recs</a>`,
              loginUrl: 'https://moodle.tau.ac.il/login/index.php',
            })
          ) as any,
        },
        { jar }
      );
      expect(jsonWithLoginUrl.folderIds).toEqual([folderUuid]);

      const loginTokenForm = await discoverPanoptoFromMoodleBlocks(
        'WS_TOK',
        321213001,
        'https://moodle.tau.ac.il',
        'https://tau.cloud.panopto.eu',
        {
          fetch: mockBlockAjax(
            `<form action="/login/sso.php"><input name="logintoken" value="abc" /><input name="next" value="https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx?folderID=${folderUuid}" /></form>`
          ) as any,
        },
        { jar }
      );
      expect(loginTokenForm.folderIds).toEqual([]);

      const samlForm = await discoverPanoptoFromMoodleBlocks(
        'WS_TOK',
        321213001,
        'https://moodle.tau.ac.il',
        'https://tau.cloud.panopto.eu',
        {
          fetch: mockBlockAjax(
            `<form action="/auth/saml2/login.php"><input name="next" value="https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx?folderID=${folderUuid}" /></form>`
          ) as any,
        },
        { jar }
      );
      expect(samlForm.folderIds).toEqual([]);

      const ecomForm = await discoverPanoptoFromMoodleBlocks(
        'WS_TOK',
        321213001,
        'https://moodle.tau.ac.il',
        'https://tau.cloud.panopto.eu',
        {
          fetch: mockBlockAjax(
            `<form action="/nidp/app"><input name="Ecom_User_ID" value="" /><input name="next" value="https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx?folderID=${folderUuid}" /></form>`
          ) as any,
        },
        { jar }
      );
      expect(ecomForm.folderIds).toEqual([]);
    });

    it('awaits in-flight forced re-auth across staggered concurrent Tier 3 courses when initial stale cookie returned true', async () => {
      const folder1 = '11111111-1111-4111-8111-111111111111';
      const folder2 = '22222222-2222-4222-8222-222222222222';
      const folder3 = '33333333-3333-4333-8333-333333333333';
      let panoptoAuthed = false;
      const authCalls: boolean[] = [];

      const customFetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = init?.body ? String(init.body) : '';
        const fnMatch = (fn: string) => url.includes(fn) || body.includes(fn);

        if (fnMatch('core_webservice_get_site_info')) {
          return new Response(JSON.stringify({ userid: 1, fullname: 'Test Student' }), { status: 200 });
        }
        if (fnMatch('core_enrol_get_users_courses')) {
          return new Response(
            JSON.stringify([
              { id: 321213001, shortname: '0321-2130-01-2026-1', fullname: '0321213001 - Quantum Mechanics' },
              { id: 321213002, shortname: '0321-2131-01-2026-1', fullname: '0321213101 - Statistical Mechanics' },
              { id: 321213003, shortname: '0321-2132-01-2026-1', fullname: '0321213201 - Electromagnetism' },
            ]),
            { status: 200 }
          );
        }
        if (fnMatch('mod_assign_get_assignments')) {
          return new Response(JSON.stringify({ courses: [] }), { status: 200 });
        }
        if (fnMatch('mod_quiz_get_quizzes_by_courses')) {
          return new Response(JSON.stringify({ quizzes: [] }), { status: 200 });
        }
        if (fnMatch('gradereport_user_get_grade_items')) {
          return new Response(JSON.stringify({ usergrades: [] }), { status: 200 });
        }
        if (fnMatch('core_enrol_get_enrolled_users')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (fnMatch('core_course_get_contents')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (fnMatch('core_block_get_course_blocks')) {
          // Stagger Course 2 (20ms, while 60ms forced re-auth is pending) and Course 3 (90ms, after it resolves)
          if (body.includes('courseid=321213002') || url.includes('courseid=321213002')) {
            await new Promise((r) => setTimeout(r, 20));
          } else if (body.includes('courseid=321213003') || url.includes('courseid=321213003')) {
            await new Promise((r) => setTimeout(r, 90));
          }
          return new Response(JSON.stringify({ blocks: [] }), { status: 200 });
        }
        if (url.includes('/Panopto/Services/Data.svc/GetSessions')) {
          if (!panoptoAuthed) {
            return new Response('', { status: 401 });
          }
          const parsed = body ? JSON.parse(body) : {};
          const qp = parsed.queryParameters || {};
          if (qp.query) {
            const q = String(qp.query);
            const fid =
              q.includes('321213001') || q.includes('0321213001') || q.includes('Quantum')
                ? folder1
                : q.includes('321213002') || q.includes('0321213101') || q.includes('Statistical')
                  ? folder2
                  : folder3;
            const fname =
              fid === folder1
                ? '0321213001 - Quantum Mechanics'
                : fid === folder2
                  ? '0321213101 - Statistical Mechanics'
                  : '0321213201 - Electromagnetism';
            return new Response(
              JSON.stringify({
                d: {
                  Results: [
                    {
                      DeliveryID: `del-${fid.slice(0, 4)}`,
                      SessionName: 'Lecture 1',
                      FolderID: fid,
                      FolderName: fname,
                      StartTime: '/Date(1730000000000)/',
                      Duration: 3600,
                    },
                  ],
                },
              }),
              { status: 200 }
            );
          }
          return new Response(
            JSON.stringify({
              d: {
                Results: [
                  {
                    DeliveryID: `del-${String(qp.folderID).slice(0, 4)}`,
                    SessionName: 'Lecture 1',
                    FolderID: qp.folderID,
                    FolderName: 'Course Folder',
                    StartTime: '/Date(1730000000000)/',
                    Duration: 3600,
                  },
                ],
                Subfolders: [],
              },
            }),
            { status: 200 }
          );
        }
        return new Response('', { status: 200 });
      });

      const syncRes = await runSync(
        'TEST_TOKEN',
        [321213001, 321213002, 321213003],
        () => {},
        'https://moodle.tau.ac.il',
        undefined,
        undefined,
        undefined,
        undefined,
        {
          enablePanopto: true,
          useNativeCookies: true,
          fetch: customFetch as any,
          onEnsurePanoptoAuth: async (forceRefresh) => {
            authCalls.push(Boolean(forceRefresh));
            if (!forceRefresh) {
              // Stale .ASPXAUTH cookie exists initially
              return true;
            }
            await new Promise((r) => setTimeout(r, 60));
            panoptoAuthed = true;
            return true;
          },
        }
      );

      expect(authCalls).toEqual([false, true]);
      expect(syncRes.discoveredPanoptoFolders).toEqual({
        321213001: folder1,
        321213002: folder2,
        321213003: folder3,
      });
      expect(syncRes.recordings?.length).toBeGreaterThanOrEqual(3);
      expect(syncRes.errors.filter((e) => e.context === 'Panopto Authentication')).toEqual([]);
    });

    it('emits Panopto Authentication error when initial stale cookie fails Data.svc and forced re-auth returns false', async () => {
      const authCalls: boolean[] = [];

      const customFetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = init?.body ? String(init.body) : '';
        const fnMatch = (fn: string) => url.includes(fn) || body.includes(fn);

        if (fnMatch('core_webservice_get_site_info')) {
          return new Response(JSON.stringify({ userid: 1, fullname: 'Test Student' }), { status: 200 });
        }
        if (fnMatch('core_enrol_get_users_courses')) {
          return new Response(
            JSON.stringify([
              { id: 321213001, shortname: '0321-2130-01-2026-1', fullname: '0321213001 - Quantum Mechanics' },
              { id: 321213002, shortname: '0321-2131-01-2026-1', fullname: '0321213101 - Statistical Mechanics' },
            ]),
            { status: 200 }
          );
        }
        if (fnMatch('mod_assign_get_assignments')) {
          return new Response(JSON.stringify({ courses: [] }), { status: 200 });
        }
        if (fnMatch('mod_quiz_get_quizzes_by_courses')) {
          return new Response(JSON.stringify({ quizzes: [] }), { status: 200 });
        }
        if (fnMatch('gradereport_user_get_grade_items')) {
          return new Response(JSON.stringify({ usergrades: [] }), { status: 200 });
        }
        if (fnMatch('core_enrol_get_enrolled_users')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (fnMatch('core_course_get_contents')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (fnMatch('core_block_get_course_blocks')) {
          if (body.includes('courseid=321213002') || url.includes('courseid=321213002')) {
            await new Promise((r) => setTimeout(r, 20));
          }
          return new Response(JSON.stringify({ blocks: [] }), { status: 200 });
        }
        if (url.includes('/Panopto/Services/Data.svc/GetSessions')) {
          return new Response('', { status: 401 });
        }
        return new Response('', { status: 200 });
      });

      const syncRes = await runSync(
        'TEST_TOKEN',
        [321213001, 321213002],
        () => {},
        'https://moodle.tau.ac.il',
        undefined,
        undefined,
        undefined,
        undefined,
        {
          enablePanopto: true,
          useNativeCookies: true,
          fetch: customFetch as any,
          onEnsurePanoptoAuth: async (forceRefresh) => {
            authCalls.push(Boolean(forceRefresh));
            if (!forceRefresh) {
              // Stale .ASPXAUTH cookie exists initially
              return true;
            }
            await new Promise((r) => setTimeout(r, 40));
            return false;
          },
        }
      );

      expect(authCalls).toEqual([false, true]);
      expect(syncRes.discoveredPanoptoFolders).toBeUndefined();
      expect(syncRes.errors.filter((e) => e.context === 'Panopto Authentication')).toHaveLength(1);
    });
  });

  describe('TC-PAN-09: Panopto Sync Start Date Cutoff Filtering', () => {
    it('normalizes valid YYYY-MM-DD and reject invalid dates', () => {
      expect(normalizePanoptoSyncFromDate('2026-11-24')).toBe('2026-11-24');
      expect(normalizePanoptoSyncFromDate(' 2026-11-01 ')).toBe('2026-11-01');
      expect(normalizePanoptoSyncFromDate('')).toBeNull();
      expect(normalizePanoptoSyncFromDate(null)).toBeNull();
      expect(normalizePanoptoSyncFromDate(undefined)).toBeNull();
      expect(normalizePanoptoSyncFromDate('2026-02-30')).toBeNull();
      expect(normalizePanoptoSyncFromDate('not-a-date')).toBeNull();
    });

    it('computes local YYYY-MM-DD N days ago across month/year boundaries', () => {
      const ref = new Date(2026, 11, 1); // Dec 1, 2026
      expect(computePanoptoDateDaysAgo(0, ref)).toBe('2026-12-01');
      expect(computePanoptoDateDaysAgo(7, ref)).toBe('2026-11-24');
      expect(computePanoptoDateDaysAgo(30, ref)).toBe('2026-11-01');
      const janRef = new Date(2026, 0, 3); // Jan 3, 2026
      expect(computePanoptoDateDaysAgo(7, janRef)).toBe('2025-12-27');
    });

    it('filters recordings strictly before the start date while keeping boundary, newer, and undated recordings', () => {
      const recs: PanoptoRecording[] = [
        {
          id: 'old-1',
          title: 'Lecture 1',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=11111111-1111-1111-1111-111111111111',
          publishedDate: '2026-11-05',
          type: 'Lecture',
          courseId: 101,
          courseName: 'Course A',
        },
        {
          id: 'boundary-2',
          title: 'Lecture 4',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=22222222-2222-2222-2222-222222222222',
          publishedDate: '2026-11-24',
          type: 'Lecture',
          courseId: 101,
          courseName: 'Course A',
        },
        {
          id: 'recent-3',
          title: 'Lecture 5',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=33333333-3333-3333-3333-333333333333',
          publishedDate: '2026-11-30',
          type: 'Lecture',
          courseId: 101,
          courseName: 'Course A',
        },
        {
          id: 'undated-4',
          title: 'Special Review',
          recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=44444444-4444-4444-4444-444444444444',
          publishedDate: '',
          type: 'Lecture',
          courseId: 101,
          courseName: 'Course A',
        },
      ];

      expect(isPanoptoRecordingOnOrAfterDate(recs[0], '2026-11-24')).toBe(false);
      expect(isPanoptoRecordingOnOrAfterDate(recs[1], '2026-11-24')).toBe(true);
      expect(isPanoptoRecordingOnOrAfterDate(recs[2], '2026-11-24')).toBe(true);
      expect(isPanoptoRecordingOnOrAfterDate(recs[3], '2026-11-24')).toBe(true);

      const filtered = filterPanoptoRecordingsByStartDate(recs, '2026-11-24');
      expect(filtered.map((r) => r.id)).toEqual(['boundary-2', 'recent-3', 'undated-4']);

      // Null/empty cutoff preserves all recordings
      expect(filterPanoptoRecordingsByStartDate(recs, null)).toHaveLength(4);
    });

    it('applies panoptoSyncFromDate in runSync without emitting a false error when a manual folder only has older recordings', async () => {
      const folderUuid = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
      const customFetch = jest.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes('wsfunction=core_webservice_get_site_info')) {
          return new Response(JSON.stringify({ userid: 42 }), { status: 200 });
        }
        if (url.includes('wsfunction=core_enrol_get_users_courses')) {
          return new Response(
            JSON.stringify([
              { id: 101, shortname: '0368111801-2026-1', fullname: 'Algorithms' },
            ]),
            { status: 200 }
          );
        }
        if (url.includes('wsfunction=mod_assign_get_assignments')) {
          return new Response(JSON.stringify({ courses: [] }), { status: 200 });
        }
        if (url.includes('wsfunction=mod_quiz_get_quizzes_by_courses')) {
          return new Response(JSON.stringify({ quizzes: [] }), { status: 200 });
        }
        if (url.includes('wsfunction=core_course_get_contents')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.includes('wsfunction=gradereport_user_get_grade_items')) {
          return new Response(JSON.stringify({ usergrades: [] }), { status: 200 });
        }
        if (url.includes('wsfunction=core_enrol_get_enrolled_users')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.includes('Data.svc/GetSessions')) {
          return new Response(
            JSON.stringify({
              d: {
                Results: [
                  {
                    DeliveryID: '11111111-1111-1111-1111-111111111111',
                    SessionName: 'Lecture 1 - Old',
                    StartTime: '/Date(1793491200000)/', // 2026-11-01
                    Duration: 3600,
                  },
                  {
                    DeliveryID: '22222222-2222-2222-2222-222222222222',
                    SessionName: 'Lecture 2 - Also Old',
                    StartTime: '/Date(1794700800000)/', // 2026-11-15
                    Duration: 3600,
                  },
                ],
                Subfolders: [],
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      });

      const syncRes = await runSync(
        'TEST_TOKEN',
        [101],
        () => {},
        'https://moodle.tau.ac.il',
        undefined,
        undefined,
        undefined,
        undefined,
        {
          enablePanopto: true,
          panoptoSyncFromDate: '2026-11-24',
          coursesPanoptoMap: { 101: folderUuid },
          cachedCourseStaff: { 101: [] },
          useNativeCookies: true,
          fetch: customFetch as any,
          onEnsurePanoptoAuth: async () => true,
        }
      );

      expect(syncRes.recordings || []).toEqual([]);
      // Must NOT report a false "No recordings returned for folder" error just because older recordings were filtered out
      expect(syncRes.errors.filter((e) => e.context.includes('Panopto'))).toHaveLength(0);
    });
  });

  describe('TC-PAN-10: Cached Discovered Panopto Folder Fast-Path & Fallback', () => {
    it('uses cachedDiscoveredPanoptoFolders fast-path and skips Tier 2/3 discovery when cached folder yields sessions', async () => {
      const cachedFolderUuid = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
      let blockWsCalls = 0;
      let ltiWsCalls = 0;
      let getSessionsCalls = 0;

      const customFetch = jest.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('wsfunction=core_webservice_get_site_info')) {
          return new Response(JSON.stringify({ userid: 42 }), { status: 200 });
        }
        if (url.includes('wsfunction=core_enrol_get_users_courses')) {
          return new Response(
            JSON.stringify([{ id: 101, shortname: '0368111801-2026-1', fullname: 'Algorithms' }]),
            { status: 200 }
          );
        }
        if (url.includes('wsfunction=mod_assign_get_assignments')) {
          return new Response(JSON.stringify({ courses: [] }), { status: 200 });
        }
        if (url.includes('wsfunction=mod_quiz_get_quizzes_by_courses')) {
          return new Response(JSON.stringify({ quizzes: [] }), { status: 200 });
        }
        if (url.includes('wsfunction=core_course_get_contents')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.includes('wsfunction=gradereport_user_get_grade_items')) {
          return new Response(JSON.stringify({ usergrades: [] }), { status: 200 });
        }
        if (url.includes('wsfunction=core_block_get_course_blocks')) {
          blockWsCalls += 1;
          return new Response(JSON.stringify({ blocks: [] }), { status: 200 });
        }
        if (url.includes('wsfunction=mod_lti_get_tool_launch_data')) {
          ltiWsCalls += 1;
          return new Response(JSON.stringify({}), { status: 200 });
        }
        if (url.includes('Data.svc/GetSessions')) {
          getSessionsCalls += 1;
          const body = init?.body ? JSON.parse(String(init.body)) : {};
          expect(body?.queryParameters?.folderID).toBe(cachedFolderUuid);
          return new Response(
            JSON.stringify({
              d: {
                Results: [
                  {
                    DeliveryID: '11111111-2222-4333-8444-555555555555',
                    SessionName: 'Lecture 1 - Fast Path',
                    StartTime: '/Date(1795478400000)/', // 2026-11-24
                    Duration: 3600,
                  },
                ],
                Subfolders: [],
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      });

      const syncRes = await runSync(
        'TEST_TOKEN',
        [101],
        () => {},
        'https://moodle.tau.ac.il',
        undefined,
        undefined,
        undefined,
        undefined,
        {
          enablePanopto: true,
          cachedDiscoveredPanoptoFolders: { 101: cachedFolderUuid },
          cachedCourseStaff: { 101: [] },
          useNativeCookies: true,
          fetch: customFetch as any,
          onEnsurePanoptoAuth: async () => true,
        }
      );

      expect(syncRes.recordings).toHaveLength(1);
      expect(syncRes.recordings?.[0]?.title).toBe('Lecture 1 - Fast Path');
      expect(syncRes.discoveredPanoptoFolders?.[101]).toBe(cachedFolderUuid);
      expect(getSessionsCalls).toBe(1);
      expect(blockWsCalls).toBe(0);
      expect(ltiWsCalls).toBe(0);
    });

    it('gracefully falls back to Tier 2/3 discovery when cached folder fails with 404/unauthorized', async () => {
      const staleFolderUuid = '11111111-1111-4111-8111-111111111111';
      const freshFolderUuid = '22222222-2222-4222-8222-222222222222';
      let blockWsCalls = 0;

      const customFetch = jest.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('wsfunction=core_webservice_get_site_info')) {
          return new Response(JSON.stringify({ userid: 42 }), { status: 200 });
        }
        if (url.includes('wsfunction=core_enrol_get_users_courses')) {
          return new Response(
            JSON.stringify([{ id: 101, shortname: '0368111801-2026-1', fullname: 'Algorithms' }]),
            { status: 200 }
          );
        }
        if (url.includes('wsfunction=mod_assign_get_assignments')) {
          return new Response(JSON.stringify({ courses: [] }), { status: 200 });
        }
        if (url.includes('wsfunction=mod_quiz_get_quizzes_by_courses')) {
          return new Response(JSON.stringify({ quizzes: [] }), { status: 200 });
        }
        if (url.includes('wsfunction=core_course_get_contents')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.includes('wsfunction=gradereport_user_get_grade_items')) {
          return new Response(JSON.stringify({ usergrades: [] }), { status: 200 });
        }
        if (url.includes('wsfunction=core_block_get_course_blocks')) {
          blockWsCalls += 1;
          return new Response(
            JSON.stringify({
              blocks: [
                {
                  name: 'panopto',
                  contents: {
                    title: 'Panopto',
                    content: `<a href="https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx#folderID=%22${freshFolderUuid}%22">Recordings</a>`,
                    footer: '',
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url.includes('Data.svc/GetSessions')) {
          const body = init?.body ? JSON.parse(String(init.body)) : {};
          if (body?.queryParameters?.folderID === staleFolderUuid) {
            return new Response('Not Found', { status: 404 });
          }
          if (body?.queryParameters?.folderID === freshFolderUuid) {
            return new Response(
              JSON.stringify({
                d: {
                  Results: [
                    {
                      DeliveryID: '99999999-8888-4777-8666-555555555555',
                      SessionName: 'Lecture 2 - Recovered via Tier 2C',
                      StartTime: '/Date(1795478400000)/',
                      Duration: 3600,
                    },
                  ],
                  Subfolders: [],
                },
              }),
              { status: 200 }
            );
          }
        }
        if (url.includes('List.aspx')) {
          return new Response('Unauthorized', { status: 401 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      });

      const syncRes = await runSync(
        'TEST_TOKEN',
        [101],
        () => {},
        'https://moodle.tau.ac.il',
        undefined,
        undefined,
        undefined,
        undefined,
        {
          enablePanopto: true,
          cachedDiscoveredPanoptoFolders: { 101: staleFolderUuid },
          cachedCourseStaff: { 101: [] },
          useNativeCookies: true,
          fetch: customFetch as any,
          onEnsurePanoptoAuth: async () => true,
        }
      );

      expect(blockWsCalls).toBe(1);
      expect(syncRes.recordings).toHaveLength(1);
      expect(syncRes.recordings?.[0]?.title).toBe('Lecture 2 - Recovered via Tier 2C');
      expect(syncRes.discoveredPanoptoFolders?.[101]).toBe(freshFolderUuid);
    });
  });

  describe('TC-PAN-11: Guest/Login Redirect & Demo Session Rejection (#70)', () => {
    it('does NOT false-positive when Home.aspx redirects to Login.aspx and Data.svc returns empty or demo sessions; recovers via AllowBounce', async () => {
      const seenUrls: string[] = [];
      const customFetch = jest.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        seenUrls.push(url);
        if (url.includes('/Panopto/Api/v1/users/me')) {
          return new Response('{}', { status: 401 });
        }
        if (url.includes('/Panopto/Pages/Home.aspx')) {
          return new Response('<html><title>Sign In</title></html>', {
            status: 302,
            headers: { location: 'https://tau.cloud.panopto.eu/Panopto/Pages/Auth/Login.aspx' },
          });
        }
        if (url.includes('/Panopto/Services/Data.svc/GetSessions')) {
          return new Response(
            JSON.stringify({
              d: {
                Results: [{ SessionName: 'Get Started with Panopto', FolderName: 'Open2019' }],
                Subfolders: [],
              },
            }),
            { status: 200 }
          );
        }
        if (url.includes('/blocks/panopto/SSO.php')) {
          return new Response('No block', { status: 404 });
        }
        if (url === 'https://tau.cloud.panopto.eu/Panopto/Pages/Auth/Login.aspx') {
          return new Response(
            '<select id="PageContentPlaceholder_loginControl_providerDropdown"><option value="Moodle2026">Moodle 2026</option></select>',
            { status: 200 }
          );
        }
        if (url.includes('instance=Moodle2026') && url.includes('AllowBounce=true')) {
          return new Response('', {
            status: 302,
            headers: {
              location: 'https://tau.cloud.panopto.eu/Panopto/Pages/Home.aspx',
              'set-cookie': '.ASPXAUTH=BOUNCE_OK; Path=/',
            },
          });
        }
        return new Response('', { status: 404 });
      });

      const ok = await ensurePanoptoAuthenticated(
        'https://tau.cloud.panopto.eu',
        'https://moodle.tau.ac.il',
        new CookieJar(),
        undefined,
        { fetch: customFetch as any, sampleCourseId: 101 }
      );
      expect(ok).toBe(true);
      expect(seenUrls.some((u) => u.includes('instance=Moodle2026') && u.includes('AllowBounce=true'))).toBe(true);
    });

    it('rejects unrelated numeric-search Panopto folders whose FolderName does not match the course and handles CSS % in HTML', async () => {
      const htmlWithCssPercent = `
        <div style="width: 100%">
          <script>var u = "https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx#folderID=%22aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee%22";</script>
        </div>
      `;
      const extracted = extractPanoptoFromCourseHtml(htmlWithCssPercent);
      expect(extracted.folderIds).toContain('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');

      global.fetch = (async () =>
        new Response(
          JSON.stringify({
            d: {
              Results: [
                {
                  DeliveryID: '99999999-9999-9999-9999-999999999999',
                  FolderID: 'ffffffff-1111-2222-3333-444444444444',
                  FolderName: '0368999901 - Completely Different Course',
                  SessionName: 'Mentions 0368111801 in transcript',
                },
              ],
              Subfolders: [],
            },
          }),
          { status: 200 }
        )) as any;

      const wrongMatch = await discoverCourseFolderFromBrowse({
        courseCode: '0368111801',
        fullName: 'Algorithms',
      });
      expect(wrongMatch).toBeNull();
    });
  });

  describe('TC-PAN-12: Single-Flight Creds, LTI UUID Hardening, Archive Staff & Auth Chain Fixes', () => {
    const originalFetch = global.fetch;

    afterEach(() => {
      global.fetch = originalFetch;
    });

    it('inFlightMoodleWebSessionLogins isolates credential fingerprints and delivers callbacks & cookies to every joined caller', async () => {
      // 1. Concurrent callers with same credentials share 1 flight and both receive cookies, sesskey, and onInvalidCredentials
      let nidpPosts = 0;
      const sharedSuccessFetch = jest.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('/login/index.php')) {
          return {
            ok: true,
            status: 200,
            url: 'https://nidp.tau.ac.il/nidp/saml2/sso?id=10',
            headers: new Headers(),
            text: async () => '<form action="sso?sid=1"><input name="x" value="1"></form>',
          } as unknown as Response;
        }
        if (u.includes('nidp.tau.ac.il')) {
          nidpPosts++;
          if (nidpPosts <= 3) {
            await new Promise((r) => setTimeout(r, 20));
            return { ok: true, status: 200, url: u, headers: new Headers(), text: async () => '{}' } as unknown as Response;
          }
          return {
            ok: true,
            status: 200,
            url: u,
            headers: new Headers(),
            text: async () => '<form action="/auth/saml2/sp/acs.php" data-note="relative"><input name="SAMLResponse" value="S1" /></form>',
          } as unknown as Response;
        }
        return { ok: false, status: 404, headers: new Headers(), text: async () => '' } as unknown as Response;
      });

      // Custom fetch with absolute SAML ACS and Moodle dashboard sesskey
      let flightCount = 0;
      const flightFetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input);
        const body = String(init?.body || '');
        if (u.includes('/login/index.php')) {
          flightCount++;
          return {
            ok: true,
            status: 200,
            url: 'https://nidp.tau.ac.il/nidp/saml2/sso?id=10',
            headers: new Headers(),
            text: async () => '<form action="sso?sid=1"><input name="x" value="1"></form>',
          } as unknown as Response;
        }
        if (u.startsWith('https://nidp.tau.ac.il/nidp/saml2/sso')) {
          if (body.includes('Ecom_Password=bad')) {
            await new Promise((r) => setTimeout(r, 30));
            return {
              ok: true,
              status: 200,
              url: u,
              headers: new Headers(),
              text: async () => '{"isError":true}',
            } as unknown as Response;
          }
          if (init?.method === 'POST') {
            await new Promise((r) => setTimeout(r, 15));
            return {
              ok: true,
              status: 200,
              url: u,
              headers: new Headers({ 'set-cookie': 'JSESSIONID=nidpOk; Path=/' }),
              text: async () => '{}',
            } as unknown as Response;
          }
          return {
            ok: true,
            status: 200,
            url: u,
            headers: new Headers(),
            text: async () =>
              '<form action="https://moodle.tau.ac.il/auth/saml2/sp/acs.php"><input name="SAMLResponse" value="SAML_OK" /></form>',
          } as unknown as Response;
        }
        if (u.includes('/auth/saml2/sp/acs.php')) {
          return {
            ok: true,
            status: 200,
            url: 'https://moodle.tau.ac.il/my/',
            headers: new Headers({ 'set-cookie': 'MoodleSession=freshShared; Path=/' }),
            text: async () => '<html><script>M.cfg={"sesskey":"SK_SHARED_1"};</script></html>',
          } as unknown as Response;
        }
        return { ok: false, status: 404, headers: new Headers(), text: async () => '' } as unknown as Response;
      });
      void sharedSuccessFetch;

      const jarA = new CookieJar();
      const jarB = new CookieJar();
      const sesskeysA: string[] = [];
      const sesskeysB: string[] = [];

      const [okA, okB] = await Promise.all([
        ensureMoodleWebSessionWithCreds(
          'https://moodle.tau.ac.il',
          { username: 'sameuser', idNumber: '111', password: 'good' },
          jarA,
          { fetch: flightFetch as any, onSesskeyExtracted: (s) => sesskeysA.push(s) }
        ),
        ensureMoodleWebSessionWithCreds(
          'https://moodle.tau.ac.il',
          { username: 'sameuser', idNumber: '111', password: 'good' },
          jarB,
          { fetch: flightFetch as any, onSesskeyExtracted: (s) => sesskeysB.push(s) }
        ),
      ]);

      expect(okA).toBe(true);
      expect(okB).toBe(true);
      expect(flightCount).toBe(1);
      expect(sesskeysA).toEqual(['SK_SHARED_1']);
      expect(sesskeysB).toEqual(['SK_SHARED_1']);
      expect(jarA.get('MoodleSession')).toBe('freshShared');
      expect(jarB.get('MoodleSession')).toBe('freshShared');

      // 2. Different password for same username does NOT join failing stale-password flight, and joined failing callers all get onInvalidCredentials
      const invalidCb1 = jest.fn();
      const invalidCb2 = jest.fn();
      const [badOk1, badOk2, goodOk] = await Promise.all([
        ensureMoodleWebSessionWithCreds(
          'https://moodle.tau.ac.il',
          { username: 'userX', idNumber: '111', password: 'bad' },
          new CookieJar(),
          { fetch: flightFetch as any, onInvalidCredentials: invalidCb1 }
        ),
        ensureMoodleWebSessionWithCreds(
          'https://moodle.tau.ac.il',
          { username: 'userX', idNumber: '111', password: 'bad' },
          new CookieJar(),
          { fetch: flightFetch as any, onInvalidCredentials: invalidCb2 }
        ),
        ensureMoodleWebSessionWithCreds(
          'https://moodle.tau.ac.il',
          { username: 'userX', idNumber: '111', password: 'good' },
          new CookieJar(),
          { fetch: flightFetch as any }
        ),
      ]);

      expect(badOk1).toBe(false);
      expect(badOk2).toBe(false);
      expect(goodOk).toBe(true);
      expect(invalidCb1).toHaveBeenCalledTimes(1);
      expect(invalidCb2).toHaveBeenCalledTimes(1);
    });

    it('ensureMoodleWebSessionWithCreds rejects HTTP 200 /login/, /auth/saml2/, login forms, and missing sesskey responses', async () => {
      const makePostAcsFetch = (finalUrl: string, html: string) =>
        jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const u = String(input);
          if (u.includes('/login/index.php')) {
            return {
              ok: true,
              status: 200,
              url: 'https://nidp.tau.ac.il/nidp/saml2/sso?id=1',
              headers: new Headers(),
              text: async () => '',
            } as unknown as Response;
          }
          if (u.startsWith('https://nidp.tau.ac.il')) {
            if (init?.method === 'POST') {
              return { ok: true, status: 200, url: u, headers: new Headers(), text: async () => '{}' } as unknown as Response;
            }
            return {
              ok: true,
              status: 200,
              url: u,
              headers: new Headers(),
              text: async () => '<form action="https://moodle.tau.ac.il/auth/saml2/sp/acs.php"><input name="SAMLResponse" value="S1" /></form>',
            } as unknown as Response;
          }
          return {
            ok: true,
            status: 200,
            url: finalUrl,
            headers: new Headers(),
            text: async () => html,
          } as unknown as Response;
        });

      const creds = { username: 'u_reject', idNumber: '123', password: 'p' };
      expect(
        await ensureMoodleWebSessionWithCreds(
          'https://moodle.tau.ac.il',
          creds,
          new CookieJar(),
          { fetch: makePostAcsFetch('https://moodle.tau.ac.il/login/confirm.php', '{"sesskey":"ABC"}') as any }
        )
      ).toBe(false);

      expect(
        await ensureMoodleWebSessionWithCreds(
          'https://moodle.tau.ac.il',
          creds,
          new CookieJar(),
          { fetch: makePostAcsFetch('https://moodle.tau.ac.il/auth/saml2/sp/acs.php', '{"sesskey":"ABC"}') as any }
        )
      ).toBe(false);

      expect(
        await ensureMoodleWebSessionWithCreds(
          'https://moodle.tau.ac.il',
          creds,
          new CookieJar(),
          { fetch: makePostAcsFetch('https://moodle.tau.ac.il/my/', '<form id="login"><input name="logintoken" value="x"></form>{"sesskey":"ABC"}') as any }
        )
      ).toBe(false);

      expect(
        await ensureMoodleWebSessionWithCreds(
          'https://moodle.tau.ac.il',
          creds,
          new CookieJar(),
          { fetch: makePostAcsFetch('https://moodle.tau.ac.il/my/', '<html><body>No sesskey here</body></html>') as any }
        )
      ).toBe(false);
    });

    it('rejects arbitrary UUIDs from oauth/guid/non-folder Panopto URLs and prioritizes LTI response folder IDs', async () => {
      const nonceUuid = 'aaaaaaaa-0000-0000-0000-000000000001';
      const consumerUuid = 'aaaaaaaa-0000-0000-0000-000000000002';
      const guidUuid = 'aaaaaaaa-0000-0000-0000-000000000003';
      const paramFolderUuid = 'bbbbbbbb-1111-2222-3333-444444444444';
      const responseFolderUuid = 'cccccccc-1111-2222-3333-444444444444';

      // extractPanoptoFolderId rejects arbitrary Panopto URLs without folder path/param
      expect(
        extractPanoptoFolderId(`https://tau.cloud.panopto.eu/Panopto/LTI/LTI.aspx?oauth_nonce=${nonceUuid}`)
      ).toBeNull();
      expect(
        extractPanoptoFolderId(`https://tau.cloud.panopto.eu/Panopto/Pages/Auth/Login.aspx?id=${guidUuid}`)
      ).toBeNull();

      // resolvePanoptoViaLti ignores oauth_nonce / oauth_consumer_key / tool_consumer_instance_guid and prioritizes response folder ID
      const ltiFetch = jest.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('mod_lti_get_tool_launch_data')) {
          return new Response(
            JSON.stringify({
              endpoint: `https://tau.cloud.panopto.eu/Panopto/LTI/LTI.aspx?id=${guidUuid}`,
              parameters: [
                { name: 'oauth_nonce', value: nonceUuid },
                { name: 'oauth_consumer_key', value: consumerUuid },
                { name: 'tool_consumer_instance_guid', value: guidUuid },
                { name: 'custom_folder', value: paramFolderUuid },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(
          `<a href="https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx#folderID=%22${responseFolderUuid}%22">Recordings</a>`,
          { status: 200 }
        );
      });

      const res = await resolvePanoptoViaLti(
        'tok',
        77,
        101,
        'Course',
        'https://moodle.tau.ac.il',
        'https://tau.cloud.panopto.eu',
        new CookieJar(),
        { fetch: ltiFetch as any }
      );

      expect(res.folderIds).toEqual([responseFolderUuid, paramFolderUuid]);
      expect(res.folderIds).not.toContain(nonceUuid);
      expect(res.folderIds).not.toContain(consumerUuid);
      expect(res.folderIds).not.toContain(guidUuid);
    });

    it('discoverPanoptoFromMoodleBlocks only seeds cookies missing from blockJar', async () => {
      const blockJar = new CookieJar();
      blockJar.set('MoodleSession', 'fresh_session_value');
      let sentCookie = '';

      const blockFetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input);
        if (u.includes('core_block_get_course_blocks')) {
          return new Response(
            JSON.stringify({
              blocks: [{ name: 'panopto', contents: { content: '<div id="panopto_block_loading_text">Loading</div>' } }],
            }),
            { status: 200 }
          );
        }
        if (u.includes('panopto_content.php')) {
          sentCookie = (init?.headers as Record<string, string>)?.['Cookie'] || '';
          return new Response('<div></div>', { status: 200 });
        }
        return new Response('', { status: 404 });
      });

      await discoverPanoptoFromMoodleBlocks(
        'tok',
        101,
        'https://moodle.tau.ac.il',
        'https://tau.cloud.panopto.eu',
        { fetch: blockFetch as any },
        { jar: blockJar, moodleCookies: 'MoodleSession=stale_value; ExtraCookie=extra_val' }
      );

      expect(blockJar.get('MoodleSession')).toBe('fresh_session_value');
      expect(blockJar.get('ExtraCookie')).toBe('extra_val');
      expect(sentCookie).toContain('MoodleSession=fresh_session_value');
      expect(sentCookie).toContain('ExtraCookie=extra_val');
    });

    it('ensurePanoptoAuthenticated avoids self-POSTing generic forms, checks auth markers when jar is null, and aborts on invalid credentials', async () => {
      // 1. jar = null rejects guest Home.aspx / Error.aspx from followSsoChain and never self-POSTs Login.aspx
      let loginPostCount = 0;
      const guestChainFetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input);
        if (u.includes('/Api/v1/users/me')) return new Response('', { status: 401 });
        if (u.includes('/Pages/Home.aspx')) return new Response('<html>isAuthenticated: false</html>', { status: 200 });
        if (u.includes('/Data.svc/GetSessions')) return new Response('{"d":{"Results":[]}}', { status: 200 });
        if (u.includes('/blocks/panopto/SSO.php')) {
          return {
            ok: true,
            status: 200,
            url: 'https://tau.cloud.panopto.eu/Panopto/Pages/Auth/Login.aspx',
            headers: new Headers(),
            text: async () => '<form action="./Login.aspx"><input name="__VIEWSTATE" value="abc"></form>',
          } as unknown as Response;
        }
        if (u.includes('/Auth/Login.aspx') && init?.method === 'POST') {
          loginPostCount++;
        }
        return new Response('<html><form action="./Login.aspx"><input name="__VIEWSTATE" value="abc"></form></html>', {
          status: 200,
        });
      });

      const okGuestNullJar = await ensurePanoptoAuthenticated(
        'https://tau.cloud.panopto.eu',
        'https://moodle.tau.ac.il',
        null,
        undefined,
        { fetch: guestChainFetch as any }
      );
      expect(okGuestNullJar).toBe(false);
      expect(loginPostCount).toBe(0);

      // 2. Aborts immediately when onInvalidCredentials fires (never hits SSO.php or AllowBounce)
      const seenAfterInvalid: string[] = [];
      const onInvalid = jest.fn();
      const invalidFetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input);
        seenAfterInvalid.push(u);
        if (u.includes('/Api/v1/users/me')) return new Response('', { status: 401 });
        if (u.includes('/Pages/Home.aspx')) return new Response('<html>isAuthenticated: false</html>', { status: 200 });
        if (u.includes('/Data.svc/GetSessions')) return new Response('{"d":{"Results":[]}}', { status: 200 });
        if (u.includes('/login/index.php')) {
          return {
            ok: true,
            status: 200,
            url: 'https://nidp.tau.ac.il/nidp/saml2/sso?id=1',
            headers: new Headers(),
            text: async () => '',
          } as unknown as Response;
        }
        if (u.startsWith('https://nidp.tau.ac.il')) {
          const body = String(init?.body || '');
          if (body.includes('Ecom_Password')) {
            return new Response('{"isError":true}', { status: 200 });
          }
          return new Response('{}', { status: 200 });
        }
        return new Response('', { status: 404 });
      });

      const okInvalid = await ensurePanoptoAuthenticated(
        'https://tau.cloud.panopto.eu',
        'https://moodle.tau.ac.il',
        new CookieJar(),
        { username: 'u_abort', idNumber: '123', password: 'wrong' },
        { fetch: invalidFetch as any, onInvalidCredentials: onInvalid }
      );
      expect(okInvalid).toBe(false);
      expect(onInvalid).toHaveBeenCalledTimes(1);
      expect(seenAfterInvalid.some((u) => u.includes('SSO.php') || u.includes('AllowBounce'))).toBe(false);
    });

    it('discoverCourseFolderFromBrowse strips course codes 2000-2099 before extracting folderYear', async () => {
      const targetFolderId = 'dddd1111-2222-3333-4444-555555555555';
      global.fetch = jest.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const qp = JSON.parse(String(init?.body || '{}')).queryParameters || {};
        if (qp.query === '0368202501') {
          return new Response(
            JSON.stringify({
              d: {
                Subfolders: [
                  {
                    ID: targetFolderId,
                    Name: '(0368-2025-01-2026-1) - Computational Complexity',
                  },
                ],
                Results: [],
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ d: { Subfolders: [], Results: [] } }), { status: 200 });
      }) as any;

      const found = await discoverCourseFolderFromBrowse({
        courseCode: '0368-2025-01',
        fullName: 'Computational Complexity',
        year: '2026',
      });
      expect(found).toBe(targetFolderId);
    });

    it('fetchCourseStaffFromParticipantsPage preserves /YYYY archive baseUrl for SSO login and serializes lang toggles', async () => {
      const loginUrls: string[] = [];
      const langSequence: string[] = [];
      let releaseFirstHe!: () => void;
      const firstHeGate = new Promise<void>((resolve) => {
        releaseFirstHe = resolve;
      });

      const archiveFetch = jest.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('/2025/user/index.php') && !u.includes('lang=')) {
          return {
            ok: true,
            status: 200,
            url: 'https://moodle.tau.ac.il/2025/login/index.php',
            headers: new Headers(),
            text: async () => '<form id="login"></form>',
          } as unknown as Response;
        }
        if (u.includes('/login/index.php')) {
          loginUrls.push(u);
          return new Response('<html></html>', { status: 200 });
        }
        if (u.includes('id=1&perpage=5000&lang=he')) {
          langSequence.push('he:1:start');
          await firstHeGate;
          langSequence.push('he:1:end');
          return new Response(
            '<html lang="he"><table id="participants"><tbody><tr><th><a href="/user/view.php?id=10">דנה לוי</a></th><td>מרצה</td></tr></tbody></table></html>',
            { status: 200 }
          );
        }
        if (u.includes('id=2&perpage=5000&lang=he')) {
          langSequence.push('he:2');
          return new Response(
            '<html lang="he"><table id="participants"><tbody><tr><th><a href="/user/view.php?id=11">רוני כהן</a></th><td>מתרגל</td></tr></tbody></table></html>',
            { status: 200 }
          );
        }
        if (u.includes('/my/?lang=en')) {
          langSequence.push('en:restore');
          return new Response('<html></html>', { status: 200 });
        }
        return new Response(
          '<html lang="en"><table id="participants"><tbody></tbody></table></html>',
          { status: 200 }
        );
      });

      await fetchCourseStaffFromParticipantsPage(
        501,
        'https://moodle.tau.ac.il/2025',
        undefined,
        new CookieJar(),
        { username: 'u_arch', idNumber: '123', password: 'p' },
        { fetch: archiveFetch as any }
      );
      expect(loginUrls).toContain('https://moodle.tau.ac.il/2025/login/index.php');

      const pStaff1 = fetchCourseStaffFromParticipantsPage(1, 'https://moodle.tau.ac.il', undefined, new CookieJar(), undefined, {
        fetch: archiveFetch as any,
      });
      const pStaff2 = fetchCourseStaffFromParticipantsPage(2, 'https://moodle.tau.ac.il', undefined, new CookieJar(), undefined, {
        fetch: archiveFetch as any,
      });
      await new Promise((r) => setTimeout(r, 25));
      expect(langSequence).toEqual(['he:1:start']);
      releaseFirstHe();
      const [s1, s2] = await Promise.all([pStaff1, pStaff2]);
      expect(s1[0]?.fullName).toBe('דנה לוי');
      expect(s2[0]?.fullName).toBe('רוני כהן');
      expect(langSequence).toEqual(['he:1:start', 'he:1:end', 'en:restore', 'he:2', 'en:restore']);
    });

    it('filterAndDeduplicateRecordings applies classified.type and extractPanoptoFromCourseHtml fills empty thumbnail titles', () => {
      const recs = filterAndDeduplicateRecordings(
        [
          {
            id: 'r-1',
            title: 'Lecture 1', // title says Lecture, but host is mapped as Recitation TA
            recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=05c6571f-fd73-4f88-a06c-b3ff00a6d491',
            publishedDate: '2026-11-12',
            type: 'Lecture',
            host: 'Noa Levi',
            courseId: 101,
            courseName: 'Course',
          },
        ],
        {
          staffEntries: [{ panoptoName: 'Noa Levi', role: 'Recitation' }],
        }
      );
      expect(recs[0].type).toBe('Recitation');
      expect(recs[0].classificationSource).toBe('staff');

      const html = `
        <div>
          <a href="https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=05c6571f-fd73-4f88-a06c-b3ff00a6d491"><img src="thumb.jpg" /></a>
          <a href="https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=05c6571f-fd73-4f88-a06c-b3ff00a6d491">הרצאה 2 - אלגוריתמים</a>
        </div>
      `;
      const extracted = extractPanoptoFromCourseHtml(html);
      expect(extracted.deliveries).toHaveLength(1);
      expect(extracted.deliveries[0].title).toBe('הרצאה 2 - אלגוריתמים');
    });

    it('ensureMoodleWebSessionWithCreds returns ok:true on samlRes or afterInitUrl Moodle redirects with sesskey', async () => {
      const samlAutoFetch = jest.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('/login/index.php')) {
          return {
            ok: true,
            status: 200,
            url: 'https://moodle.tau.ac.il/login/index.php',
            headers: new Headers(),
            text: async () => '<a href="https://moodle.tau.ac.il/auth/saml2/login.php">SSO</a>',
          } as unknown as Response;
        }
        if (u.includes('/auth/saml2/login.php')) {
          return {
            ok: true,
            status: 200,
            url: 'https://moodle.tau.ac.il/my/',
            headers: new Headers({ 'set-cookie': 'MoodleSession=samlAutoSess; Path=/' }),
            text: async () => '<html><script>M.cfg={"sesskey":"SK_SAML_AUTO"};</script></html>',
          } as unknown as Response;
        }
        throw new Error(`Unexpected URL: ${u}`);
      });

      const jarSaml = new CookieJar();
      const samlKeys: string[] = [];
      const okSaml = await ensureMoodleWebSessionWithCreds(
        'https://moodle.tau.ac.il',
        { username: 'u_saml', idNumber: '123', password: 'p' },
        jarSaml,
        { fetch: samlAutoFetch as any, onSesskeyExtracted: (s) => samlKeys.push(s) }
      );
      expect(okSaml).toBe(true);
      expect(samlKeys).toEqual(['SK_SAML_AUTO']);
      expect(jarSaml.get('MoodleSession')).toBe('samlAutoSess');

      const initAutoFetch = jest.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('/login/index.php')) {
          return {
            ok: true,
            status: 200,
            url: 'https://nidp.tau.ac.il/nidp/saml2/sso?id=1',
            headers: new Headers(),
            text: async () => '<form action="https://nidp.tau.ac.il/nidp/saml2/sso?sid=init"><input name="x" value="1"></form>',
          } as unknown as Response;
        }
        if (u.includes('sid=init')) {
          return {
            ok: true,
            status: 200,
            url: 'https://moodle.tau.ac.il/my/',
            headers: new Headers({ 'set-cookie': 'MoodleSession=initAutoSess; Path=/' }),
            text: async () => '<html><script>M.cfg={"sesskey":"SK_INIT_AUTO"};</script></html>',
          } as unknown as Response;
        }
        throw new Error(`Unexpected URL: ${u}`);
      });

      const jarInit = new CookieJar();
      const initKeys: string[] = [];
      const okInit = await ensureMoodleWebSessionWithCreds(
        'https://moodle.tau.ac.il',
        { username: 'u_init', idNumber: '123', password: 'p' },
        jarInit,
        { fetch: initAutoFetch as any, onSesskeyExtracted: (s) => initKeys.push(s) }
      );
      expect(okInit).toBe(true);
      expect(initKeys).toEqual(['SK_INIT_AUTO']);
      expect(jarInit.get('MoodleSession')).toBe('initAutoSess');
    });

    it('followSsoChain requires positive auth markers when non-null jar has no .ASPXAUTH or useNativeCookies is true', async () => {
      const makeChainFetch = (homeBody: string) =>
        jest.fn(async (input: RequestInfo | URL) => {
          const u = String(input);
          if (u.includes('/Api/v1/users/me')) return new Response('', { status: 401 });
          if (u.includes('/Pages/Home.aspx')) return new Response('<html>isAuthenticated: false</html>', { status: 200 });
          if (u.includes('/Data.svc/GetSessions')) return new Response('{"d":{"Results":[]}}', { status: 200 });
          if (u.includes('/blocks/panopto/SSO.php')) {
            return {
              ok: true,
              status: 200,
              url: 'https://tau.cloud.panopto.eu/Panopto/Pages/Home.aspx',
              headers: new Headers(),
              text: async () => homeBody,
            } as unknown as Response;
          }
          return new Response('', { status: 404 });
        });

      // Non-null empty jar + generic 200 HTML without .ASPXAUTH or positive auth markers -> false
      expect(
        await ensurePanoptoAuthenticated(
          'https://tau.cloud.panopto.eu',
          'https://moodle.tau.ac.il',
          new CookieJar(),
          undefined,
          { fetch: makeChainFetch('<html><body>Generic Panopto Shell</body></html>') as any }
        )
      ).toBe(false);

      // Non-null empty jar + positive auth marker -> true
      expect(
        await ensurePanoptoAuthenticated(
          'https://tau.cloud.panopto.eu',
          'https://moodle.tau.ac.il',
          new CookieJar(),
          undefined,
          { fetch: makeChainFetch('<html><script>isAuthenticated: true</script></html>') as any }
        )
      ).toBe(true);

      // useNativeCookies: true ignores jar .ASPXAUTH -> requires positive auth markers
      const jarWithStaleCookie = CookieJar.fromCookies('.ASPXAUTH=stale_cookie');
      expect(
        await ensurePanoptoAuthenticated(
          'https://tau.cloud.panopto.eu',
          'https://moodle.tau.ac.il',
          jarWithStaleCookie,
          undefined,
          { fetch: makeChainFetch('<html><body>Generic Panopto Shell</body></html>') as any, useNativeCookies: true }
        )
      ).toBe(false);
    });
  });
});

