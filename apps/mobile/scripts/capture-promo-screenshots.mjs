import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mobileRoot = path.resolve(__dirname, '..');
const webDir = path.resolve(mobileRoot, '.expo-promo-web');
const rawDir = path.resolve(mobileRoot, 'promo', '_raw');

if (!fs.existsSync(webDir)) {
  console.error(`Missing ${webDir}. Run: pnpm --filter mobile exec expo export --platform web --output-dir .expo-promo-web`);
  process.exit(1);
}

fs.mkdirSync(rawDir, { recursive: true });

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      let relPath = decodeURIComponent(reqUrl.pathname);
      if (relPath === '/') relPath = '/index.html';
      let filePath = path.join(webDir, relPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        // Try .html or SPA fallback
        if (fs.existsSync(`${filePath}.html`)) {
          filePath = `${filePath}.html`;
        } else {
          filePath = path.join(webDir, 'index.html');
        }
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

const nowSec = Math.floor(Date.now() / 1000);
const day = 86400;

const MOCK_COURSES = [
  {
    id: 101,
    shortname: 'CS-2161',
    fullname: '0368-2161 Data Structures',
    idnumber: '0368216101-2026B',
    visible: 1,
    startdate: nowSec - 60 * day,
    enddate: nowSec + 60 * day,
    coursecategory: 'Computer Science',
    summary: 'Trees, heaps, hashing, balanced search trees, and graph algorithms.',
  },
  {
    id: 102,
    shortname: 'CS-3104',
    fullname: '0368-3104 Algorithms & Complexity',
    idnumber: '0368310401-2026B',
    visible: 1,
    startdate: nowSec - 60 * day,
    enddate: nowSec + 60 * day,
    coursecategory: 'Computer Science',
    summary: 'Dynamic programming, greedy algorithms, network flows, and NP-completeness.',
  },
  {
    id: 103,
    shortname: 'CS-2205',
    fullname: '0368-2205 Operating Systems',
    idnumber: '0368220501-2026B',
    visible: 1,
    startdate: nowSec - 60 * day,
    enddate: nowSec + 60 * day,
    coursecategory: 'Computer Science',
    summary: 'Processes, threads, scheduling, virtual memory, and file systems.',
  },
  {
    id: 104,
    shortname: 'MATH-1052',
    fullname: '0366-1052 Linear Algebra II',
    idnumber: '0366105201-2026B',
    visible: 1,
    startdate: nowSec - 60 * day,
    enddate: nowSec + 60 * day,
    coursecategory: 'Mathematics',
    summary: 'Inner product spaces, spectral theorem, Jordan canonical form.',
  },
];

function buildMoodleRouteHandler() {
  return async (route) => {
    const url = route.request().url();
    const u = new URL(url);

    // 1. Moodle REST API
    if (url.includes('/webservice/rest/server.php')) {
      let bodyText = route.request().postData() || '';
      const params = new URLSearchParams(bodyText || u.search);
      const wsfunction = params.get('wsfunction') || u.searchParams.get('wsfunction') || '';
      let data = {};

      if (wsfunction === 'core_webservice_get_site_info') {
        data = {
          userid: 4242,
          username: 'alex_student',
          firstname: 'Alex',
          lastname: 'Morgan',
          fullname: 'Alex Morgan',
          sitename: 'University Moodle',
          siteurl: 'https://moodle.tau.ac.il',
          lang: 'en',
        };
      } else if (wsfunction === 'core_enrol_get_users_courses') {
        data = MOCK_COURSES;
      } else if (wsfunction === 'core_course_get_contents') {
        const courseid = Number(params.get('courseid') || u.searchParams.get('courseid') || 101);
        if (courseid === 101) {
          data = [
            {
              id: 1010,
              name: 'General & Course Hub',
              section: 0,
              visible: 1,
              summary: '<p>Welcome to Data Structures. Find syllabus, live Zoom links, and lecture notes here.</p>',
              modules: [
                {
                  id: 10101,
                  instance: 101,
                  name: 'Live Lecture Zoom Room',
                  modname: 'lti',
                  visible: 1,
                  uservisible: true,
                  url: 'https://moodle.tau.ac.il/mod/lti/view.php?id=10101',
                },
                {
                  id: 10102,
                  instance: 1,
                  name: 'Course Announcements',
                  modname: 'forum',
                  visible: 1,
                  uservisible: true,
                  url: 'https://moodle.tau.ac.il/mod/forum/view.php?id=10102',
                },
              ],
            },
            {
              id: 1011,
              name: 'Week 4: Balanced Search Trees (AVL)',
              section: 4,
              visible: 1,
              summary: '<p>Single &amp; double rotations, height invariants, and O(log n) worst-case operations.</p>',
              modules: [
                {
                  id: 10111,
                  name: 'Lecture 07 Slides - AVL Trees.pdf',
                  modname: 'resource',
                  visible: 1,
                  uservisible: true,
                  url: 'https://moodle.tau.ac.il/mod/resource/view.php?id=10111',
                  contents: [
                    {
                      type: 'file',
                      filename: 'Lecture_07_AVL_Trees.pdf',
                      filesize: 2450000,
                      fileurl: 'https://moodle.tau.ac.il/pluginfile.php/101/Lecture_07_AVL_Trees.pdf',
                      timemodified: nowSec - 3 * day,
                    },
                  ],
                },
                {
                  id: 10112,
                  name: 'AVL Practice Worksheet & Code',
                  modname: 'folder',
                  visible: 1,
                  uservisible: true,
                  url: 'https://moodle.tau.ac.il/mod/folder/view.php?id=10112',
                  contents: [
                    {
                      type: 'file',
                      filename: 'avl_rotations_guide.pdf',
                      filesize: 840000,
                      fileurl: 'https://moodle.tau.ac.il/pluginfile.php/101/avl_rotations_guide.pdf',
                      timemodified: nowSec - 2 * day,
                    },
                    {
                      type: 'file',
                      filename: 'avl_starter.py',
                      filesize: 12400,
                      fileurl: 'https://moodle.tau.ac.il/pluginfile.php/101/avl_starter.py',
                      timemodified: nowSec - 2 * day,
                    },
                  ],
                },
                {
                  id: 10113,
                  instance: 501,
                  name: 'HW 3: AVL Tree Implementation',
                  modname: 'assign',
                  visible: 1,
                  uservisible: true,
                  url: 'https://moodle.tau.ac.il/mod/assign/view.php?id=10113',
                  dates: [{ label: 'Due:', timestamp: nowSec + 1 * day + 6 * 3600 }],
                },
              ],
            },
            {
              id: 1012,
              name: 'Week 5: Graph Traversal & Shortest Paths',
              section: 5,
              visible: 1,
              summary: '<p>BFS, DFS, topological sort, and Dijkstra priority queue analysis.</p>',
              modules: [
                {
                  id: 10121,
                  name: 'Visualizing Dijkstra Interactive Guide',
                  modname: 'url',
                  visible: 1,
                  uservisible: true,
                  url: 'https://moodle.tau.ac.il/mod/url/view.php?id=10121',
                  contents: [{ type: 'url', fileurl: 'https://visualgo.net/en/sssp' }],
                },
                {
                  id: 10122,
                  instance: 502,
                  name: 'Weekly Quiz 4: Graph Traversals',
                  modname: 'quiz',
                  visible: 1,
                  uservisible: true,
                  url: 'https://moodle.tau.ac.il/mod/quiz/view.php?id=10122',
                  dates: [{ label: 'Closes:', timestamp: nowSec + 5 * day }],
                },
              ],
            },
          ];
        } else if (courseid === 102) {
          data = [
            {
              id: 1021,
              name: 'Week 5: Dynamic Programming',
              section: 5,
              visible: 1,
              modules: [
                {
                  id: 10211,
                  name: 'DP_Patterns_CheatSheet.pdf',
                  modname: 'resource',
                  visible: 1,
                  uservisible: true,
                  contents: [
                    {
                      type: 'file',
                      filename: 'DP_Patterns_CheatSheet.pdf',
                      filesize: 1120000,
                      fileurl: 'https://moodle.tau.ac.il/pluginfile.php/102/DP_Patterns_CheatSheet.pdf',
                      timemodified: nowSec - 4 * day,
                    },
                  ],
                },
              ],
            },
          ];
        } else {
          data = [];
        }
      } else if (wsfunction === 'mod_assign_get_assignments') {
        data = {
          courses: [
            {
              id: 101,
              assignments: [
                {
                  id: 501,
                  cmid: 10113,
                  course: 101,
                  name: 'HW 3: AVL Tree Implementation',
                  intro: '<p>Implement insertion, deletion, and rank queries on a self-balancing AVL tree in Python. Submit your <code>avl_tree.py</code> before the deadline.</p>',
                  duedate: nowSec + 1 * day + 6 * 3600,
                  cutoffdate: nowSec + 2 * day + 6 * 3600,
                  allowsubmissionsfromdate: nowSec - 7 * day,
                  grade: 100,
                  introattachments: [
                    {
                      filename: 'hw3_instructions.pdf',
                      filesize: 420000,
                      fileurl: 'https://moodle.tau.ac.il/pluginfile.php/101/hw3_instructions.pdf',
                    },
                    {
                      filename: 'avl_template.py',
                      filesize: 8600,
                      fileurl: 'https://moodle.tau.ac.il/pluginfile.php/101/avl_template.py',
                    },
                  ],
                },
                {
                  id: 500,
                  cmid: 10109,
                  course: 101,
                  name: 'HW 2: Binary Heaps & Priority Queues',
                  intro: '<p>Build a d-ary heap and analyze amortized complexity.</p>',
                  duedate: nowSec - 6 * day,
                  cutoffdate: nowSec - 5 * day,
                  grade: 100,
                },
              ],
            },
            {
              id: 102,
              assignments: [
                {
                  id: 503,
                  cmid: 10212,
                  course: 102,
                  name: 'Problem Set 4: Dynamic Programming',
                  intro: '<p>Solve 4 sequence alignment &amp; tree DP problems with formal correctness proofs.</p>',
                  duedate: nowSec + 3 * day + 2 * 3600,
                  cutoffdate: nowSec + 4 * day + 2 * 3600,
                  grade: 100,
                  introattachments: [
                    {
                      filename: 'ps4_dp.pdf',
                      filesize: 315000,
                      fileurl: 'https://moodle.tau.ac.il/pluginfile.php/102/ps4_dp.pdf',
                    },
                  ],
                },
                {
                  id: 504,
                  cmid: 10205,
                  course: 102,
                  name: 'Problem Set 3: Greedy Proofs',
                  duedate: nowSec - 10 * day,
                  grade: 100,
                },
              ],
            },
            {
              id: 103,
              assignments: [
                {
                  id: 505,
                  cmid: 10311,
                  course: 103,
                  name: 'Lab 2: Multi-Threaded Scheduler in C',
                  intro: '<p>Implement a round-robin &amp; priority thread scheduler using POSIX threads.</p>',
                  duedate: nowSec + 6 * day,
                  cutoffdate: nowSec + 8 * day,
                  grade: 100,
                },
              ],
            },
            {
              id: 104,
              assignments: [
                {
                  id: 506,
                  cmid: 10411,
                  course: 104,
                  name: 'Assignment 5: Spectral Theorem',
                  intro: '<p>Exercises on unitary diagonalization and normal operators.</p>',
                  duedate: nowSec + 4 * day,
                  grade: 100,
                },
              ],
            },
          ],
        };
      } else if (wsfunction === 'mod_quiz_get_quizzes_by_courses') {
        data = {
          quizzes: [
            {
              id: 601,
              coursemodule: 10122,
              course: 101,
              name: 'Weekly Quiz 4: Graph Traversals',
              intro: '<p>15-minute online concept check covering BFS &amp; DFS.</p>',
              timeclose: nowSec + 5 * day,
              grade: 100,
            },
          ],
        };
      } else if (wsfunction === 'mod_assign_get_submission_status') {
        const assignid = Number(params.get('assignid') || u.searchParams.get('assignid') || 0);
        if (assignid === 500 || assignid === 504) {
          data = {
            lastattempt: {
              submission: { id: 900 + assignid, status: 'submitted' },
            },
          };
        } else {
          data = {
            lastattempt: {
              submission: { id: 900 + assignid, status: 'new' },
            },
          };
        }
      } else if (wsfunction === 'gradereport_user_get_grade_items') {
        const courseid = Number(params.get('courseid') || u.searchParams.get('courseid') || 0);
        const gradesMap = {
          101: [
            { id: 1, itemname: 'HW 1: Asymptotic Analysis', itemtype: 'mod', itemmodule: 'assign', cmid: 10108, graderaw: 96, grademax: 100, gradeformatted: '96.00', percentageformatted: '96%', weightformatted: '15%', feedback: '<p>Clean proofs and great edge-case coverage!</p>' },
            { id: 2, itemname: 'HW 2: Binary Heaps & Priority Queues', itemtype: 'mod', itemmodule: 'assign', cmid: 10109, graderaw: 94, grademax: 100, gradeformatted: '94.00', percentageformatted: '94%', weightformatted: '15%' },
            { id: 3, itemname: 'Course total', itemtype: 'course', graderaw: 95, grademax: 100, gradeformatted: '95.00' },
          ],
          102: [
            { id: 4, itemname: 'Problem Set 2: Divide & Conquer', itemtype: 'mod', itemmodule: 'assign', cmid: 10204, graderaw: 91, grademax: 100, gradeformatted: '91.00', percentageformatted: '91%', weightformatted: '20%' },
            { id: 5, itemname: 'Problem Set 3: Greedy Proofs', itemtype: 'mod', itemmodule: 'assign', cmid: 10205, graderaw: 93, grademax: 100, gradeformatted: '93.00', percentageformatted: '93%', weightformatted: '20%' },
            { id: 6, itemname: 'Course total', itemtype: 'course', graderaw: 92, grademax: 100, gradeformatted: '92.00' },
          ],
          103: [
            { id: 7, itemname: 'Lab 1: UNIX Shell & Syscalls', itemtype: 'mod', itemmodule: 'assign', cmid: 10310, graderaw: 89, grademax: 100, gradeformatted: '89.00', percentageformatted: '89%', weightformatted: '25%' },
            { id: 8, itemname: 'Course total', itemtype: 'course', graderaw: 89, grademax: 100, gradeformatted: '89.00' },
          ],
          104: [
            { id: 9, itemname: 'Midterm Quiz: Inner Products', itemtype: 'mod', itemmodule: 'quiz', cmid: 10410, graderaw: 97, grademax: 100, gradeformatted: '97.00', percentageformatted: '97%', weightformatted: '30%' },
            { id: 10, itemname: 'Course total', itemtype: 'course', graderaw: 97, grademax: 100, gradeformatted: '97.00' },
          ],
        };
        data = {
          usergrades: [{ courseid, userid: 4242, gradeitems: gradesMap[courseid] || [] }],
        };
      } else if (wsfunction === 'mod_lti_get_tool_launch_data') {
        data = {
          endpoint: 'https://applications.zoom.us/lti/rich?course_ref=cs101',
          parameters: [{ name: 'custom_course_id', value: '101' }],
        };
      } else if (wsfunction === 'mod_forum_get_forums_by_courses') {
        data = [{ id: 1, course: 101, name: 'Course Announcements', type: 'news' }];
      } else if (wsfunction === 'mod_forum_get_forum_discussions') {
        data = {
          discussions: [
            {
              id: 701,
              name: 'HW 3 Office Hours & AVL Visualization Tool',
              message: '<p>Extra office hours this Thursday 14:00-16:00. Check out the AVL starter template before starting!</p>',
              userfullname: 'Prof. David Miller',
              created: nowSec - 1 * day,
            },
          ],
        };
      } else if (wsfunction === 'core_courseformat_get_state') {
        data = JSON.stringify({
          course: { sectionlist: ['1010', '1011', '1012'] },
          section: [
            { id: '1010', number: 0, title: 'General & Course Hub', cmlist: ['10101', '10102'], visible: true },
            { id: '1011', number: 4, title: 'Week 4: Balanced Search Trees (AVL)', cmlist: ['10111', '10112', '10113'], visible: true },
            { id: '1012', number: 5, title: 'Week 5: Graph Traversal & Shortest Paths', cmlist: ['10121', '10122'], visible: true },
          ],
          cm: [
            { id: '10101', visible: true, name: 'Live Lecture Zoom Room' },
            { id: '10102', visible: true, name: 'Course Announcements' },
            { id: '10111', visible: true, name: 'Lecture 07 Slides - AVL Trees.pdf' },
            { id: '10112', visible: true, name: 'AVL Practice Worksheet & Code' },
            { id: '10113', visible: true, name: 'HW 3: AVL Tree Implementation' },
            { id: '10121', visible: true, name: 'Visualizing Dijkstra Interactive Guide' },
            { id: '10122', visible: true, name: 'Weekly Quiz 4: Graph Traversals' },
          ],
        });
      }

      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(data),
      });
    }

    // 2. Zoom LTI mock
    if (url.includes('applications.zoom.us')) {
      if (url.includes('/lti/rich') && !url.includes('/meeting/')) {
        return route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: `<!DOCTYPE html><html><head><script>var appConf = { ajaxHeaders: [{ key: "X-Lti-Token", value: "mock-zoom-token" }] };</script></head><body></body></html>`,
        });
      }
      if (url.includes('/meeting/upComing')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            result: {
              list: [
                {
                  topic: 'Lecture 08: Red-Black Trees & B-Trees',
                  meetingId: '9876543210',
                  joinUrl: 'https://zoom.us/j/9876543210',
                  startTime: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
                },
                {
                  topic: 'Recitation 08: AVL Rotations Practice',
                  meetingId: '9876543211',
                  joinUrl: 'https://zoom.us/j/9876543211',
                  startTime: new Date(Date.now() + 2 * day).toISOString(),
                },
              ],
            },
          }),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: { list: [] } }) });
    }

    // 3. Panopto Block & API mocks
    if (url.includes('panopto_content.php')) {
      const html = `<div class="listItem"><a href="https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx#folderID=%2211111111-1111-4111-8111-111111111101%22">Open in Panopto</a></div>`;
      return route.fulfill({ status: 200, contentType: 'text/html', body: html });
    }

    if (url.includes('panopto.eu') || url.includes('panopto.com') || url.includes('panopto.tau.ac.il')) {
      if (url.includes('GetSessions')) {
        const postBody = route.request().postData() || '';
        const isAlg = postBody.includes('22222222-2222-4222-8222-222222222202');
        const results = isAlg
          ? [
              {
                DeliveryID: '33333333-3333-4333-8333-333333333301',
                SessionName: 'Lecture 05: Dynamic Programming Patterns',
                FolderName: '0368-3104 Algorithms & Complexity',
                StartTime: `/Date(${Date.now() - 1 * day * 1000})/`,
                Duration: 4860,
                HostName: 'Dr. Maya Levi',
                ViewerUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=33333333-3333-4333-8333-333333333301',
                ThumbUrl: '',
              },
              {
                DeliveryID: '33333333-3333-4333-8333-333333333302',
                SessionName: 'Recitation 05: Tree DP & Bitmasking',
                FolderName: '0368-3104 Algorithms & Complexity',
                StartTime: `/Date(${Date.now() - 3 * day * 1000})/`,
                Duration: 3120,
                HostName: 'Tom Ben-Ari',
                ViewerUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=33333333-3333-4333-8333-333333333302',
                ThumbUrl: '',
              },
            ]
          : [
              {
                DeliveryID: '33333333-3333-4333-8333-333333333303',
                SessionName: 'Lecture 07: AVL Trees & Rotations',
                FolderName: '0368-2161 Data Structures',
                StartTime: `/Date(${Date.now() - 2 * day * 1000})/`,
                Duration: 5120,
                HostName: 'Prof. David Miller',
                ViewerUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=33333333-3333-4333-8333-333333333303',
                ThumbUrl: '',
              },
              {
                DeliveryID: '33333333-3333-4333-8333-333333333304',
                SessionName: 'Recitation 06: Heapify & QuickSort',
                FolderName: '0368-2161 Data Structures',
                StartTime: `/Date(${Date.now() - 4 * day * 1000})/`,
                Duration: 3240,
                HostName: 'Sarah Cohen',
                ViewerUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=33333333-3333-4333-8333-333333333304',
                ThumbUrl: '',
              },
            ];
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            d: {
              Results: results,
              TotalNumber: results.length,
            },
          }),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    }

    return route.continue();
  };
}

async function seedAndBootPage(context, { width, height, deviceScaleFactor, theme = 'noodle' }) {
  const page = await context.newPage();
  await page.setViewportSize({ width, height });

  await page.addInitScript(({ themeMode }) => {
    window.localStorage.setItem('noodle_secure_moodle_wstoken', 'MOCK_MOBILE_TOKEN');
    window.localStorage.setItem('noodle_pref_onboarding_completed', 'true');
    window.localStorage.setItem('noodle_pref_tour_completed', 'true');
    window.localStorage.setItem('noodle_pref_language', 'en');
    window.localStorage.setItem('noodle_pref_theme', themeMode);
    window.localStorage.setItem('noodle_pref_panopto_enabled', 'true');
    window.localStorage.setItem(
      'noodle_pref_discovered_panopto_folders_cache',
      JSON.stringify({
        101: '11111111-1111-4111-8111-111111111101',
        102: '22222222-2222-4222-8222-222222222202',
      })
    );
    window.localStorage.setItem(
      'noodle_pref_courses_panopto_map',
      JSON.stringify({
        101: '11111111-1111-4111-8111-111111111101',
        102: '22222222-2222-4222-8222-222222222202',
      })
    );
    window.localStorage.setItem('noodle_pref_courses_view_mode', 'cards');
    window.localStorage.setItem('noodle_pref_semester_progress_mode', 'all');
    window.localStorage.setItem('noodle_pref_tracked_course_ids', JSON.stringify([101, 102, 103, 104]));
    window.localStorage.setItem(
      'noodle_pref_courses_color_map',
      JSON.stringify({ 101: '#E58C7A', 102: '#74AEE3', 103: '#7DB899', 104: '#E2B86B' })
    );
    window.localStorage.setItem(
      'noodle_pref_courses_custom_names',
      JSON.stringify({
        101: 'Data Structures',
        102: 'Algorithms & Complexity',
        103: 'Operating Systems',
        104: 'Linear Algebra II',
      })
    );
  }, { themeMode: theme });

  await page.route('**/*', buildMoodleRouteHandler());
  return page;
}

async function main() {
  const { server, port } = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Serving mobile web build at ${baseUrl}`);

  const browser = await chromium.launch({ headless: true });

  try {
    // ── 1. PHONE CAPTURES (412x892 @ 3x) ──
    console.log('Capturing Phone raw screenshots...');
    const phoneCtx = await browser.newContext({
      viewport: { width: 412, height: 892 },
      deviceScaleFactor: 3,
    });
    const phonePage = await seedAndBootPage(phoneCtx, { width: 412, height: 892, deviceScaleFactor: 3, theme: 'noodle' });
    await phonePage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await phonePage.waitForTimeout(2500);
    await phonePage.waitForFunction(() => !document.body.innerText.includes('Syncing...'), { timeout: 15000 }).catch(() => {});
    await phonePage.waitForTimeout(1000);
    await phonePage.screenshot({ path: path.join(rawDir, 'phone-home.png') });

    // Courses tab
    await phonePage.goto(`${baseUrl}/courses`, { waitUntil: 'domcontentloaded' });
    await phonePage.waitForTimeout(2000);
    await phonePage.screenshot({ path: path.join(rawDir, 'phone-courses.png') });

    // Assignments tab (feed + calendar)
    await phonePage.goto(`${baseUrl}/assignments`, { waitUntil: 'domcontentloaded' });
    await phonePage.waitForTimeout(2000);
    await phonePage.screenshot({ path: path.join(rawDir, 'phone-assignments.png') });

    // Open Calendar toggle
    const calBtn = phonePage.getByText('Calendar', { exact: true }).first();
    if (await calBtn.isVisible().catch(() => false)) {
      await calBtn.click().catch(() => {});
      await phonePage.waitForTimeout(1200);
    }
    await phonePage.screenshot({ path: path.join(rawDir, 'phone-calendar.png') });

    // Recordings tab
    await phonePage.goto(`${baseUrl}/recordings`, { waitUntil: 'domcontentloaded' });
    await phonePage.waitForTimeout(2500);
    await phonePage.screenshot({ path: path.join(rawDir, 'phone-recordings.png') });

    // Course Detail 101
    await phonePage.goto(`${baseUrl}/course/101`, { waitUntil: 'domcontentloaded' });
    await phonePage.waitForTimeout(2500);
    await phonePage.screenshot({ path: path.join(rawDir, 'phone-course-detail.png') });

    // Grades tab
    await phonePage.goto(`${baseUrl}/grades`, { waitUntil: 'domcontentloaded' });
    await phonePage.waitForTimeout(2500);
    await phonePage.screenshot({ path: path.join(rawDir, 'phone-grades.png') });

    // Phone Coffee Theme Home
    const phoneCoffeeCtx = await browser.newContext({
      viewport: { width: 412, height: 892 },
      deviceScaleFactor: 3,
    });
    const phoneCoffeePage = await seedAndBootPage(phoneCoffeeCtx, { width: 412, height: 892, deviceScaleFactor: 3, theme: 'coffee' });
    await phoneCoffeePage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await phoneCoffeePage.waitForTimeout(2500);
    await phoneCoffeePage.waitForFunction(() => !document.body.innerText.includes('Syncing...'), { timeout: 15000 }).catch(() => {});
    await phoneCoffeePage.waitForTimeout(800);
    await phoneCoffeePage.screenshot({ path: path.join(rawDir, 'phone-home-coffee.png') });

    await phoneCtx.close();
    await phoneCoffeeCtx.close();

    // ── 2. LANDSCAPE TABLET CAPTURES (1180x740 @ 2x) ──
    console.log('Capturing Landscape Tablet raw screenshots...');
    const tabCtx = await browser.newContext({
      viewport: { width: 1180, height: 740 },
      deviceScaleFactor: 2,
    });
    const tabPage = await seedAndBootPage(tabCtx, { width: 1180, height: 740, deviceScaleFactor: 2, theme: 'noodle' });
    await tabPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await tabPage.waitForTimeout(2500);
    await tabPage.waitForFunction(() => !document.body.innerText.includes('Syncing...'), { timeout: 15000 }).catch(() => {});
    await tabPage.waitForTimeout(1000);
    await tabPage.screenshot({ path: path.join(rawDir, 'tablet-home.png') });

    await tabPage.goto(`${baseUrl}/assignments`, { waitUntil: 'domcontentloaded' });
    await tabPage.waitForTimeout(2500);
    await tabPage.screenshot({ path: path.join(rawDir, 'tablet-assignments.png') });

    const tabCalBtn = tabPage.getByText('Calendar', { exact: true }).first();
    if (await tabCalBtn.isVisible().catch(() => false)) {
      await tabCalBtn.click().catch(() => {});
      await tabPage.waitForTimeout(1200);
    }
    await tabPage.screenshot({ path: path.join(rawDir, 'tablet-calendar.png') });

    await tabPage.goto(`${baseUrl}/recordings`, { waitUntil: 'domcontentloaded' });
    await tabPage.waitForTimeout(2500);
    await tabPage.screenshot({ path: path.join(rawDir, 'tablet-recordings.png') });

    await tabPage.goto(`${baseUrl}/course/101`, { waitUntil: 'domcontentloaded' });
    await tabPage.waitForTimeout(2500);
    await tabPage.screenshot({ path: path.join(rawDir, 'tablet-course-detail.png') });

    await tabPage.goto(`${baseUrl}/grades`, { waitUntil: 'domcontentloaded' });
    await tabPage.waitForTimeout(2500);
    await tabPage.screenshot({ path: path.join(rawDir, 'tablet-grades.png') });

    // Tablet Coffee Theme
    const tabCoffeeCtx = await browser.newContext({
      viewport: { width: 1180, height: 740 },
      deviceScaleFactor: 2,
    });
    const tabCoffeePage = await seedAndBootPage(tabCoffeeCtx, { width: 1180, height: 740, deviceScaleFactor: 2, theme: 'coffee' });
    await tabCoffeePage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await tabCoffeePage.waitForTimeout(3500);
    await tabCoffeePage.screenshot({ path: path.join(rawDir, 'tablet-home-coffee.png') });

    await tabCtx.close();
    await tabCoffeeCtx.close();
    console.log('All raw mobile & tablet screenshots captured successfully!');
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
