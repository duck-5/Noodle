import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mobileRoot = path.resolve(__dirname, '..');
const rawDir = path.resolve(mobileRoot, 'promo', '_raw');
const outRoot = path.resolve(mobileRoot, 'promo', 'google-play');
const phoneOutDir = path.join(outRoot, 'phone');
const tablet7OutDir = path.join(outRoot, 'tablet-7inch');
const tablet10OutDir = path.join(outRoot, 'tablet-10inch');
const logoPath = path.resolve(mobileRoot, 'assets', 'images', 'icon.png');

for (const dir of [outRoot, phoneOutDir, tablet7OutDir, tablet10OutDir]) {
  fs.mkdirSync(dir, { recursive: true });
}

function getBase64Image(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing required image: ${filePath}`);
  }
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const mime = ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/svg+xml';
  return `data:${mime};base64,${fs.readFileSync(filePath).toString('base64')}`;
}

const imgs = {
  logo: getBase64Image(logoPath),
  phoneHome: getBase64Image(path.join(rawDir, 'phone-home.png')),
  phoneCourses: getBase64Image(path.join(rawDir, 'phone-courses.png')),
  phoneAssignments: getBase64Image(path.join(rawDir, 'phone-assignments.png')),
  phoneCalendar: getBase64Image(path.join(rawDir, 'phone-calendar.png')),
  phoneRecordings: getBase64Image(path.join(rawDir, 'phone-recordings.png')),
  phoneCourseDetail: getBase64Image(path.join(rawDir, 'phone-course-detail.png')),
  phoneGrades: getBase64Image(path.join(rawDir, 'phone-grades.png')),
  phoneHomeCoffee: getBase64Image(path.join(rawDir, 'phone-home-coffee.png')),
  tabletHome: getBase64Image(path.join(rawDir, 'tablet-home.png')),
  tabletAssignments: getBase64Image(path.join(rawDir, 'tablet-assignments.png')),
  tabletCalendar: getBase64Image(path.join(rawDir, 'tablet-calendar.png')),
  tabletRecordings: getBase64Image(path.join(rawDir, 'tablet-recordings.png')),
  tabletCourseDetail: getBase64Image(path.join(rawDir, 'tablet-course-detail.png')),
  tabletGrades: getBase64Image(path.join(rawDir, 'tablet-grades.png')),
  tabletHomeCoffee: getBase64Image(path.join(rawDir, 'tablet-home-coffee.png')),
};

const SHARED_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');

  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  html, body {
    font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #fdfaf5;
    color: #1e293b;
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
    text-rendering: optimizeLegibility;
  }

  .dot-grid {
    position: absolute;
    inset: 0;
    background-image: radial-gradient(#d6c7b2 1.3px, transparent 1.3px);
    background-size: 26px 26px;
    opacity: 0.35;
    pointer-events: none;
  }

  .brand-pill {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    background: rgba(255, 255, 255, 0.94);
    border: 1.5px solid rgba(194, 112, 68, 0.25);
    box-shadow: 0 8px 24px rgba(194, 112, 68, 0.12);
    padding: 10px 20px;
    border-radius: 999px;
    font-size: 18px;
    font-weight: 800;
    color: #c2410c;
    letter-spacing: 0.7px;
    text-transform: uppercase;
  }

  .brand-pill img {
    width: 26px;
    height: 26px;
    border-radius: 6px;
    object-fit: contain;
  }

  .accent-coral { color: #e07a5f; }
  .accent-mocha { color: #a0613e; }
  .accent-blue  { color: #3b82f6; }
  .accent-mint  { color: #2d8a61; }

  /* Realistic Android Phone Frame */
  .phone-frame {
    position: relative;
    background: #1c1917;
    border-radius: 58px;
    padding: 16px;
    box-shadow:
      0 40px 90px rgba(61, 64, 91, 0.24),
      0 14px 32px rgba(194, 112, 68, 0.16),
      inset 0 0 0 2px rgba(255, 255, 255, 0.18);
  }

  .phone-screen-wrap {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 44px;
    overflow: hidden;
    background: #faf5eb;
  }

  .phone-screen-wrap img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
    display: block;
  }

  .phone-camera {
    position: absolute;
    top: 14px;
    left: 50%;
    transform: translateX(-50%);
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: #0c0a09;
    box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.12);
    z-index: 20;
  }

  /* Realistic Android Landscape Tablet Frame */
  .tablet-frame {
    position: relative;
    background: #1c1917;
    border-radius: 36px;
    padding: 18px;
    box-shadow:
      0 36px 85px rgba(61, 64, 91, 0.24),
      0 12px 30px rgba(194, 112, 68, 0.16),
      inset 0 0 0 2px rgba(255, 255, 255, 0.16);
  }

  .tablet-screen-wrap {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 22px;
    overflow: hidden;
    background: #faf5eb;
  }

  .tablet-screen-wrap img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top left;
    display: block;
  }

  .tablet-camera {
    position: absolute;
    top: 7px;
    left: 50%;
    transform: translateX(-50%);
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #44403c;
    z-index: 20;
  }

  .float-card {
    position: absolute;
    background: rgba(255, 255, 255, 0.96);
    border: 1.5px solid rgba(194, 112, 68, 0.2);
    border-radius: 22px;
    padding: 16px 22px;
    box-shadow: 0 20px 44px rgba(61, 64, 91, 0.16);
    display: flex;
    align-items: center;
    gap: 14px;
    z-index: 30;
  }

  .float-icon {
    width: 44px;
    height: 44px;
    border-radius: 14px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .float-title {
    font-size: 20px;
    font-weight: 800;
    color: #1e293b;
    line-height: 1.2;
  }

  .float-sub {
    font-size: 15px;
    font-weight: 600;
    color: #64748b;
    margin-top: 2px;
  }
`;

// ── 1. FEATURE GRAPHIC (1024 x 500) ─────────────────────────────────────────
function buildFeatureGraphicHtml() {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    ${SHARED_CSS}
    .fg-canvas {
      width: 1024px;
      height: 500px;
      position: relative;
      overflow: hidden;
      display: flex;
      align-items: center;
      padding: 36px 46px;
      background:
        radial-gradient(circle at 82% 20%, rgba(224, 122, 95, 0.22) 0%, transparent 48%),
        radial-gradient(circle at 12% 88%, rgba(245, 158, 11, 0.16) 0%, transparent 45%),
        linear-gradient(135deg, #fffdf9 0%, #faf2e4 100%);
    }
    .fg-left {
      position: relative;
      z-index: 15;
      width: 480px;
    }
    .fg-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: rgba(255,255,255,0.95);
      border: 1px solid rgba(194, 112, 68, 0.28);
      padding: 7px 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 800;
      color: #c2410c;
      letter-spacing: 0.6px;
      text-transform: uppercase;
      box-shadow: 0 4px 14px rgba(194, 112, 68, 0.12);
      margin-bottom: 16px;
    }
    .fg-pill img { width: 20px; height: 20px; border-radius: 5px; }
    .fg-title {
      font-size: 46px;
      font-weight: 800;
      line-height: 1.08;
      letter-spacing: -0.025em;
      color: #1e293b;
      margin-bottom: 14px;
    }
    .fg-sub {
      font-size: 17px;
      line-height: 1.5;
      color: #475569;
      font-weight: 500;
      margin-bottom: 22px;
      max-width: 440px;
    }
    .fg-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .fg-chip {
      background: rgba(255,255,255,0.9);
      border: 1px solid rgba(194, 112, 68, 0.22);
      padding: 7px 13px;
      border-radius: 12px;
      font-size: 13px;
      font-weight: 700;
      color: #3d405b;
      box-shadow: 0 4px 12px rgba(61,64,91,0.06);
    }
    .fg-right {
      position: absolute;
      right: 28px;
      top: 50%;
      transform: translateY(-50%);
      width: 500px;
      height: 430px;
      z-index: 10;
    }
    .fg-tablet {
      position: absolute;
      right: 12px;
      top: 42px;
      width: 410px;
      height: 266px;
      border-radius: 22px;
      padding: 10px;
      transform: perspective(1000px) rotateY(-8deg) rotateX(3deg);
    }
    .fg-tablet .tablet-screen-wrap { border-radius: 14px; }
    .fg-phone {
      position: absolute;
      left: 16px;
      bottom: 20px;
      width: 168px;
      height: 344px;
      border-radius: 28px;
      padding: 8px;
      z-index: 25;
      transform: perspective(900px) rotateY(8deg) rotateZ(-2deg);
    }
    .fg-phone .phone-screen-wrap { border-radius: 21px; }
    .fg-phone .phone-camera { width: 8px; height: 8px; top: 8px; }
  </style></head><body>
    <div class="fg-canvas">
      <div class="dot-grid"></div>
      <div class="fg-left">
        <div class="fg-pill">
          <img src="${imgs.logo}" alt="Noodle">
          <span>Smart Moodle Companion</span>
        </div>
        <h1 class="fg-title">Upgrade Your <span class="accent-coral">Study Life</span></h1>
        <p class="fg-sub">Deadlines, Panopto recordings, live Zoom links &amp; grades — synced privately on your phone and tablet.</p>
        <div class="fg-chips">
          <span class="fg-chip">100% Client-Only</span>
          <span class="fg-chip">Phone &amp; Tablet</span>
          <span class="fg-chip">Pastel &amp; Coffee Themes</span>
        </div>
      </div>
      <div class="fg-right">
        <div class="tablet-frame fg-tablet">
          <div class="tablet-camera"></div>
          <div class="tablet-screen-wrap">
            <img src="${imgs.tabletHome}" alt="Tablet Cockpit">
          </div>
        </div>
        <div class="phone-frame fg-phone">
          <div class="phone-camera"></div>
          <div class="phone-screen-wrap">
            <img src="${imgs.phoneHome}" alt="Phone Cockpit">
          </div>
        </div>
      </div>
    </div>
  </body></html>`;
}

// ── 2. PHONE SLIDES (1080 x 1920) ───────────────────────────────────────────
const PHONE_SLIDES = [
  {
    filename: '01-phone-cockpit.png',
    bg: 'radial-gradient(circle at 85% 12%, rgba(224,122,95,0.22) 0%, transparent 45%), radial-gradient(circle at 15% 88%, rgba(245,158,11,0.16) 0%, transparent 45%), linear-gradient(180deg, #fffdf9 0%, #faf2e4 100%)',
    pill: 'Mobile Cockpit',
    title: 'Your Semester.<br><span class="accent-coral">Crystal Clear.</span>',
    subtitle: 'See upcoming deadlines, live Zoom rooms, and semester progress the moment you open Noodle.',
    screen: imgs.phoneHome,
    floatA: {
      style: 'left: 34px; top: 615px;',
      iconBg: 'rgba(224,122,95,0.14)',
      iconColor: '#e07a5f',
      title: 'Priority Glow',
      sub: 'Highlights your next due task',
    },
    floatB: {
      style: 'right: 34px; bottom: 92px;',
      iconBg: 'rgba(160,97,62,0.14)',
      iconColor: '#a0613e',
      title: '100% Private Sync',
      sub: 'Direct to Moodle, zero servers',
    },
  },
  {
    filename: '02-phone-courses.png',
    bg: 'radial-gradient(circle at 20% 18%, rgba(116,174,227,0.22) 0%, transparent 45%), radial-gradient(circle at 88% 82%, rgba(229,140,122,0.18) 0%, transparent 45%), linear-gradient(180deg, #fcfdff 0%, #f5efe6 100%)',
    pill: 'Course Cards',
    title: 'Every Course,<br><span class="accent-blue">Color-Coded.</span>',
    subtitle: 'Track assignments, lectures, and recitations per course with 14 pastel themes & custom names.',
    screen: imgs.phoneCourses,
    floatA: {
      style: 'right: 34px; top: 585px;',
      iconBg: 'rgba(116,174,227,0.16)',
      iconColor: '#3b82f6',
      title: 'Cards & List Views',
      sub: 'Switch layouts in one tap',
    },
    floatB: {
      style: 'left: 34px; bottom: 105px;',
      iconBg: 'rgba(125,184,153,0.18)',
      iconColor: '#2d8a61',
      title: 'Smart Grouping',
      sub: 'Merges portals & tutorials',
    },
  },
  {
    filename: '03-phone-assignments.png',
    bg: 'radial-gradient(circle at 82% 20%, rgba(245,158,11,0.2) 0%, transparent 45%), radial-gradient(circle at 12% 78%, rgba(224,122,95,0.16) 0%, transparent 45%), linear-gradient(180deg, #fffdf8 0%, #f8efe2 100%)',
    pill: 'Assignments Hub',
    title: 'Deadlines Under<br><span class="accent-coral">Total Control.</span>',
    subtitle: 'Filter by To Do, Past, Completed, or Hidden — with late-submission grace periods built right in.',
    screen: imgs.phoneAssignments,
    floatA: {
      style: 'left: 34px; top: 610px;',
      iconBg: 'rgba(245,158,11,0.16)',
      iconColor: '#d97706',
      title: 'Grace Period Clocks',
      sub: 'Clear late-cutoff visibility',
    },
    floatB: {
      style: 'right: 34px; bottom: 96px;',
      iconBg: 'rgba(224,122,95,0.14)',
      iconColor: '#e07a5f',
      title: '1-Tap Dismiss',
      sub: 'Hide optional or bonus tasks',
    },
  },
  {
    filename: '04-phone-calendar.png',
    bg: 'radial-gradient(circle at 18% 15%, rgba(125,184,153,0.22) 0%, transparent 45%), radial-gradient(circle at 85% 85%, rgba(226,184,107,0.2) 0%, transparent 45%), linear-gradient(180deg, #fbfdfb 0%, #f6efe4 100%)',
    pill: 'Schedule Planner',
    title: 'Month & Week<br><span class="accent-mint">Visual Calendar.</span>',
    subtitle: 'Plan ahead with color-coded due dates and an optional Panopto recordings overlay.',
    screen: imgs.phoneCalendar,
    floatA: {
      style: 'right: 34px; top: 590px;',
      iconBg: 'rgba(125,184,153,0.18)',
      iconColor: '#2d8a61',
      title: 'Month & Week Modes',
      sub: 'Tap any day for full details',
    },
    floatB: {
      style: 'left: 34px; bottom: 100px;',
      iconBg: 'rgba(160,97,62,0.14)',
      iconColor: '#a0613e',
      title: 'Google Tasks Sync',
      sub: 'Two-way deadline sync',
    },
  },
  {
    filename: '05-phone-recordings.png',
    bg: 'radial-gradient(circle at 85% 15%, rgba(224,122,95,0.2) 0%, transparent 45%), radial-gradient(circle at 15% 80%, rgba(116,174,227,0.18) 0%, transparent 45%), linear-gradient(180deg, #fffdf9 0%, #f5efe6 100%)',
    pill: 'Recordings Hub',
    title: 'Catch Up On<br><span class="accent-coral">Every Lecture.</span>',
    subtitle: 'Filter unwatched lectures & recitations, follow your preferred lecturers, and track watch progress.',
    screen: imgs.phoneRecordings,
    floatA: {
      style: 'left: 34px; top: 615px;',
      iconBg: 'rgba(224,122,95,0.16)',
      iconColor: '#e07a5f',
      title: 'Track Your Hosts',
      sub: 'Auto-filters other sections',
    },
    floatB: {
      style: 'right: 34px; bottom: 96px;',
      iconBg: 'rgba(116,174,227,0.18)',
      iconColor: '#3b82f6',
      title: '1-Tap Watch Status',
      sub: 'Synced across devices',
    },
  },
  {
    filename: '06-phone-course-hub.png',
    bg: 'radial-gradient(circle at 20% 20%, rgba(194,112,68,0.18) 0%, transparent 45%), radial-gradient(circle at 85% 85%, rgba(245,158,11,0.18) 0%, transparent 45%), linear-gradient(180deg, #fffdf9 0%, #f6ede0 100%)',
    pill: 'Course Workspace',
    title: 'Files, Folders &<br><span class="accent-mocha">Live Zoom Hub.</span>',
    subtitle: 'Browse nested sections, download whole folders as ZIP archives, and join lectures in one tap.',
    screen: imgs.phoneCourseDetail,
    floatA: {
      style: 'right: 34px; top: 600px;',
      iconBg: 'rgba(194,112,68,0.14)',
      iconColor: '#a0613e',
      title: 'Folder ZIP Export',
      sub: 'Save to Files in one tap',
    },
    floatB: {
      style: 'left: 34px; bottom: 100px;',
      iconBg: 'rgba(59,130,246,0.14)',
      iconColor: '#3b82f6',
      title: 'Live Zoom Strip',
      sub: 'Instant join links & times',
    },
  },
  {
    filename: '07-phone-grades.png',
    bg: 'radial-gradient(circle at 82% 16%, rgba(125,184,153,0.22) 0%, transparent 45%), radial-gradient(circle at 18% 86%, rgba(224,122,95,0.16) 0%, transparent 45%), linear-gradient(180deg, #fbfdfb 0%, #f7f0e4 100%)',
    pill: 'Grades & GPA',
    title: 'Track Your<br><span class="accent-mint">Official GPA.</span>',
    subtitle: 'Live GPA calculation from published Moodle grades with per-course averages and feedback.',
    screen: imgs.phoneGrades,
    floatA: {
      style: 'left: 34px; top: 595px;',
      iconBg: 'rgba(125,184,153,0.18)',
      iconColor: '#2d8a61',
      title: 'Published Grades Only',
      sub: 'Accurate real-time GPA',
    },
    floatB: {
      style: 'right: 34px; bottom: 100px;',
      iconBg: 'rgba(224,122,95,0.14)',
      iconColor: '#e07a5f',
      title: 'Grader Feedback',
      sub: 'Comments right inline',
    },
  },
];

function buildPhoneSlideHtml(slide) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    ${SHARED_CSS}
    .phone-slide {
      width: 1080px;
      height: 1920px;
      position: relative;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 86px 68px 0;
      background: ${slide.bg};
    }
    .header {
      position: relative;
      z-index: 10;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      margin-bottom: 54px;
    }
    .header .brand-pill { margin-bottom: 26px; }
    .h-title {
      font-size: 78px;
      font-weight: 800;
      line-height: 1.08;
      letter-spacing: -0.03em;
      color: #1e293b;
      margin-bottom: 24px;
    }
    .h-sub {
      font-size: 31px;
      line-height: 1.42;
      font-weight: 500;
      color: #475569;
      max-width: 860px;
    }
    .device-stage {
      position: relative;
      z-index: 10;
      flex: 1;
      width: 100%;
      display: flex;
      justify-content: center;
      align-items: flex-start;
    }
    .glow-orb {
      position: absolute;
      width: 780px;
      height: 780px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(224,122,95,0.22) 0%, rgba(245,158,11,0.08) 45%, transparent 72%);
      top: 80px;
      left: 50%;
      transform: translateX(-50%);
      pointer-events: none;
    }
    .main-phone {
      width: 680px;
      height: 1470px;
    }
  </style></head><body>
    <div class="phone-slide">
      <div class="dot-grid"></div>
      <div class="header">
        <div class="brand-pill">
          <img src="${imgs.logo}" alt="Noodle">
          <span>${slide.pill}</span>
        </div>
        <h1 class="h-title">${slide.title}</h1>
        <p class="h-sub">${slide.subtitle}</p>
      </div>
      <div class="device-stage">
        <div class="glow-orb"></div>
        <div class="phone-frame main-phone">
          <div class="phone-camera"></div>
          <div class="phone-screen-wrap">
            <img src="${slide.screen}" alt="${slide.pill}">
          </div>
        </div>
      </div>
      <div class="float-card" style="${slide.floatA.style}">
        <div class="float-icon" style="background:${slide.floatA.iconBg}; color:${slide.floatA.iconColor};">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
        </div>
        <div>
          <div class="float-title">${slide.floatA.title}</div>
          <div class="float-sub">${slide.floatA.sub}</div>
        </div>
      </div>
      <div class="float-card" style="${slide.floatB.style}">
        <div class="float-icon" style="background:${slide.floatB.iconBg}; color:${slide.floatB.iconColor};">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
        </div>
        <div>
          <div class="float-title">${slide.floatB.title}</div>
          <div class="float-sub">${slide.floatB.sub}</div>
        </div>
      </div>
    </div>
  </body></html>`;
}

function buildPhoneDualThemesHtml() {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    ${SHARED_CSS}
    .phone-slide {
      width: 1080px;
      height: 1920px;
      position: relative;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 86px 64px 0;
      background:
        radial-gradient(circle at 80% 25%, rgba(224,159,90,0.22) 0%, transparent 45%),
        radial-gradient(circle at 20% 75%, rgba(224,122,95,0.18) 0%, transparent 45%),
        linear-gradient(180deg, #fffdf9 0%, #f4eadc 100%);
    }
    .header {
      position: relative;
      z-index: 10;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      margin-bottom: 48px;
    }
    .header .brand-pill { margin-bottom: 24px; }
    .h-title {
      font-size: 76px;
      font-weight: 800;
      line-height: 1.08;
      letter-spacing: -0.03em;
      color: #1e293b;
      margin-bottom: 22px;
    }
    .h-sub {
      font-size: 30px;
      line-height: 1.42;
      font-weight: 500;
      color: #475569;
      max-width: 860px;
    }
    .dual-stage {
      position: relative;
      width: 100%;
      flex: 1;
    }
    .phone-back {
      position: absolute;
      left: 36px;
      top: 40px;
      width: 560px;
      height: 1210px;
      transform: rotate(-4deg);
      z-index: 10;
    }
    .phone-front {
      position: absolute;
      right: 36px;
      top: 150px;
      width: 580px;
      height: 1255px;
      transform: rotate(3deg);
      z-index: 20;
    }
    .theme-badge-row {
      position: absolute;
      bottom: 64px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 30;
      display: flex;
      gap: 16px;
      background: rgba(255,255,255,0.96);
      padding: 16px 28px;
      border-radius: 999px;
      border: 1.5px solid rgba(194,112,68,0.22);
      box-shadow: 0 20px 44px rgba(61,64,91,0.18);
    }
    .t-chip {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 20px;
      font-weight: 700;
      color: #1e293b;
      white-space: nowrap;
    }
    .swatch {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      border: 1.5px solid rgba(0,0,0,0.12);
    }
  </style></head><body>
    <div class="phone-slide">
      <div class="dot-grid"></div>
      <div class="header">
        <div class="brand-pill">
          <img src="${imgs.logo}" alt="Noodle">
          <span>Themes &amp; Languages</span>
        </div>
        <h1 class="h-title">Daylight Warmth.<br><span class="accent-mocha">Coffee Dark.</span></h1>
        <p class="h-sub">Switch effortlessly between Noodle, Coffee, Dark, Light, or Sunrise-to-Sunset auto themes in English &amp; Hebrew.</p>
      </div>
      <div class="dual-stage">
        <div class="phone-frame phone-back">
          <div class="phone-camera"></div>
          <div class="phone-screen-wrap">
            <img src="${imgs.phoneHome}" alt="Noodle Warm Theme">
          </div>
        </div>
        <div class="phone-frame phone-front">
          <div class="phone-camera"></div>
          <div class="phone-screen-wrap">
            <img src="${imgs.phoneHomeCoffee}" alt="Coffee Dark Theme">
          </div>
        </div>
      </div>
      <div class="theme-badge-row">
        <div class="t-chip"><span class="swatch" style="background:#faf5eb;"></span> Noodle</div>
        <div class="t-chip"><span class="swatch" style="background:#221914;"></span> Coffee</div>
        <div class="t-chip"><span class="swatch" style="background:#0f111a;"></span> Dark</div>
        <div class="t-chip"><span class="swatch" style="background:#f8fafc;"></span> Light</div>
        <div class="t-chip"><span class="swatch" style="background:#e09f5a;"></span> Auto Day/Night</div>
      </div>
    </div>
  </body></html>`;
}

// ── 3. TABLET SLIDES (1920 x 1080 base, scaled cleanly for 7-inch & 10-inch) ──
const TABLET_SLIDES = [
  {
    filename: '01-tablet-cockpit.png',
    bg: 'radial-gradient(circle at 80% 20%, rgba(224,122,95,0.2) 0%, transparent 45%), radial-gradient(circle at 12% 85%, rgba(245,158,11,0.16) 0%, transparent 45%), linear-gradient(135deg, #fffdf9 0%, #faf1e2 100%)',
    pill: 'Tablet Cockpit',
    title: 'Desktop-Class<br><span class="accent-coral">Tablet Workspace.</span>',
    subtitle: 'Adaptive landscape layout with a collapsible sidebar, split queues, and real-time semester progress.',
    bullets: [
      { title: 'Collapsible Sidebar', sub: 'Fast navigation across Home, Assignments, Recordings & Grades' },
      { title: 'Master–Detail Queues', sub: 'Upcoming deadlines & catch-up recordings side-by-side' },
      { title: 'Priority Deadline Glow', sub: 'Highlights your next due assignment automatically' },
    ],
    screen: imgs.tabletHome,
  },
  {
    filename: '02-tablet-calendar.png',
    bg: 'radial-gradient(circle at 75% 15%, rgba(125,184,153,0.2) 0%, transparent 45%), radial-gradient(circle at 15% 85%, rgba(226,184,107,0.18) 0%, transparent 45%), linear-gradient(135deg, #fbfdfb 0%, #f5eee2 100%)',
    pill: 'Split Calendar',
    title: 'Schedule &amp; Tasks.<br><span class="accent-mint">Side by Side.</span>',
    subtitle: 'See your full assignment feed right next to an interactive Monthly & Weekly schedule planner.',
    bullets: [
      { title: 'Monthly & Weekly Modes', sub: 'Switch views with one tap to plan busy exam weeks' },
      { title: 'Recordings Overlay', sub: 'Optionally display Panopto lectures on your calendar' },
      { title: 'Grace Period Visibility', sub: 'Clear late-submission cutoffs on every task card' },
    ],
    screen: imgs.tabletCalendar,
  },
  {
    filename: '03-tablet-recordings.png',
    bg: 'radial-gradient(circle at 82% 20%, rgba(116,174,227,0.2) 0%, transparent 45%), radial-gradient(circle at 15% 85%, rgba(224,122,95,0.16) 0%, transparent 45%), linear-gradient(135deg, #fcfdff 0%, #f5efe6 100%)',
    pill: 'Recordings Hub',
    title: 'Every Lecture.<br><span class="accent-blue">Tracked &amp; Filtered.</span>',
    subtitle: 'Auto-detects lecturers & TAs so you only see the sessions relevant to your section.',
    bullets: [
      { title: '1-Tap Host Tracking', sub: 'Follow your lecturer & hide parallel group recordings' },
      { title: 'Smart Type Filters', sub: 'Filter Unwatched, Watched, Lectures, or Recitations' },
      { title: 'Cross-Device Sync', sub: 'Syncs watched status seamlessly with Noodle Extension' },
    ],
    screen: imgs.tabletRecordings,
  },
  {
    filename: '04-tablet-course-hub.png',
    bg: 'radial-gradient(circle at 78% 18%, rgba(194,112,68,0.2) 0%, transparent 45%), radial-gradient(circle at 12% 88%, rgba(245,158,11,0.16) 0%, transparent 45%), linear-gradient(135deg, #fffdf9 0%, #f6ede0 100%)',
    pill: '2-Column Course Hub',
    title: 'All Materials.<br><span class="accent-mocha">Zero Clutter.</span>',
    subtitle: 'Explore 2-level nested sections, live Zoom rooms, and assignments in a clean two-column view.',
    bullets: [
      { title: 'Nested Section Chips', sub: 'Jump straight to any week or subsection in one tap' },
      { title: 'Folder ZIP Downloads', sub: 'Bundle course folders directly to your device storage' },
      { title: 'Live Zoom Hub', sub: 'Upcoming lectures & recitations with instant join buttons' },
    ],
    screen: imgs.tabletCourseDetail,
  },
  {
    filename: '05-tablet-grades.png',
    bg: 'radial-gradient(circle at 82% 18%, rgba(125,184,153,0.22) 0%, transparent 45%), radial-gradient(circle at 18% 82%, rgba(224,122,95,0.14) 0%, transparent 45%), linear-gradient(135deg, #fbfdfb 0%, #f6efe4 100%)',
    pill: 'Grades & GPA',
    title: 'Real-Time GPA<br><span class="accent-mint">At a Glance.</span>',
    subtitle: 'Clean multi-column gradebook cards powered strictly by your official published Moodle grades.',
    bullets: [
      { title: 'Estimated GPA Card', sub: 'Live unweighted average across all graded courses' },
      { title: 'Course Breakdowns', sub: 'Inspect every assignment score, weight & grader comment' },
      { title: '100% Private', sub: 'Calculated locally on your tablet with zero cloud storage' },
    ],
    screen: imgs.tabletGrades,
  },
  {
    filename: '06-tablet-themes.png',
    bg: 'radial-gradient(circle at 80% 25%, rgba(224,159,90,0.22) 0%, transparent 45%), radial-gradient(circle at 15% 80%, rgba(194,112,68,0.18) 0%, transparent 45%), linear-gradient(135deg, #fffdf9 0%, #f4eadc 100%)',
    pill: 'Coffee & Dark Themes',
    title: 'Built For<br><span class="accent-mocha">Late-Night Study.</span>',
    subtitle: 'Choose Noodle Warm, Coffee Dark, Dark, Light, or Sunrise-to-Sunset automatic theme switching.',
    bullets: [
      { title: '4+2 Adaptive Themes', sub: 'Easy on the eyes in lecture halls or late-night study' },
      { title: 'Full RTL & LTR Support', sub: 'Instant switching between English and Hebrew layouts' },
      { title: 'Two-Way Google Tasks', sub: 'Keep Moodle deadlines synced with your personal planner' },
    ],
    screen: imgs.tabletHomeCoffee,
  },
];

function buildTabletSlideHtml(slide) {
  const bulletsHtml = slide.bullets
    .map(
      (b) => `
      <div class="tb-bullet">
        <div class="tb-check">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
        </div>
        <div>
          <div class="tb-b-title">${b.title}</div>
          <div class="tb-b-sub">${b.sub}</div>
        </div>
      </div>`
    )
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    ${SHARED_CSS}
    .tablet-slide {
      width: 1920px;
      height: 1080px;
      position: relative;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 64px 72px;
      gap: 56px;
      background: ${slide.bg};
    }
    .tb-left {
      position: relative;
      z-index: 15;
      width: 660px;
      flex-shrink: 0;
    }
    .tb-left .brand-pill { margin-bottom: 24px; }
    .tb-title {
      font-size: 66px;
      font-weight: 800;
      line-height: 1.08;
      letter-spacing: -0.03em;
      color: #1e293b;
      margin-bottom: 22px;
    }
    .tb-sub {
      font-size: 25px;
      line-height: 1.45;
      font-weight: 500;
      color: #475569;
      margin-bottom: 34px;
    }
    .tb-bullets {
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .tb-bullet {
      display: flex;
      align-items: flex-start;
      gap: 16px;
      background: rgba(255,255,255,0.92);
      border: 1.5px solid rgba(194,112,68,0.18);
      border-radius: 20px;
      padding: 18px 22px;
      box-shadow: 0 10px 26px rgba(61,64,91,0.06);
    }
    .tb-check {
      width: 38px;
      height: 38px;
      border-radius: 12px;
      background: rgba(224,122,95,0.14);
      color: #e07a5f;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      margin-top: 2px;
    }
    .tb-b-title {
      font-size: 21px;
      font-weight: 800;
      color: #1e293b;
      margin-bottom: 3px;
    }
    .tb-b-sub {
      font-size: 17px;
      font-weight: 500;
      color: #64748b;
      line-height: 1.35;
    }
    .tb-right {
      position: relative;
      z-index: 10;
      flex: 1;
      display: flex;
      justify-content: center;
      align-items: center;
    }
    .tb-glow {
      position: absolute;
      width: 900px;
      height: 680px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(224,122,95,0.2) 0%, rgba(245,158,11,0.08) 48%, transparent 72%);
      pointer-events: none;
    }
    .main-tablet {
      width: 1080px;
      height: 690px;
      transform: perspective(1400px) rotateY(-4deg) rotateX(1.5deg);
    }
  </style></head><body>
    <div class="tablet-slide">
      <div class="dot-grid"></div>
      <div class="tb-left">
        <div class="brand-pill">
          <img src="${imgs.logo}" alt="Noodle">
          <span>${slide.pill}</span>
        </div>
        <h1 class="tb-title">${slide.title}</h1>
        <p class="tb-sub">${slide.subtitle}</p>
        <div class="tb-bullets">
          ${bulletsHtml}
        </div>
      </div>
      <div class="tb-right">
        <div class="tb-glow"></div>
        <div class="tablet-frame main-tablet">
          <div class="tablet-camera"></div>
          <div class="tablet-screen-wrap">
            <img src="${slide.screen}" alt="${slide.pill}">
          </div>
        </div>
      </div>
    </div>
  </body></html>`;
}

function stripAlphaAndVerify(filePaths) {
  const pyScript = `
import sys
from PIL import Image

for p in sys.argv[1:]:
    im = Image.open(p)
    if im.mode != "RGB":
        bg = Image.new("RGB", im.size, (253, 250, 245))
        if im.mode == "RGBA":
            bg.paste(im, mask=im.split()[3])
        else:
            bg = im.convert("RGB")
        bg.save(p, format="PNG", optimize=True)
    else:
        im.save(p, format="PNG", optimize=True)
    verified = Image.open(p)
    print(f"OK {p} -> {verified.size[0]}x{verified.size[1]} mode={verified.mode}")
`;
  const out = execFileSync('python', ['-c', pyScript, ...filePaths], { encoding: 'utf8' });
  console.log(out.trim());
}

async function renderHtmlToPng(page, html, outPath, width, height, deviceScaleFactor = 1) {
  await page.setViewportSize({ width, height });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  await page.screenshot({ path: outPath, type: 'png', omitBackground: false });
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const generatedFiles = [];

  try {
    // 1. Feature Graphic (1024x500 @ 1x)
    console.log('Generating Feature Graphic (1024x500)...');
    const fgCtx = await browser.newContext({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1 });
    const fgPage = await fgCtx.newPage();
    const fgPath = path.join(outRoot, 'feature-graphic.png');
    await renderHtmlToPng(fgPage, buildFeatureGraphicHtml(), fgPath, 1024, 500);
    generatedFiles.push(fgPath);
    await fgCtx.close();

    // 2. Phone Slides (1080x1920 @ 1x)
    console.log('Generating Phone Promos (1080x1920)...');
    const phoneCtx = await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
    const phonePage = await phoneCtx.newPage();
    for (const slide of PHONE_SLIDES) {
      const outPath = path.join(phoneOutDir, slide.filename);
      await renderHtmlToPng(phonePage, buildPhoneSlideHtml(slide), outPath, 1080, 1920);
      generatedFiles.push(outPath);
    }
    const phoneDualPath = path.join(phoneOutDir, '08-phone-themes.png');
    await renderHtmlToPng(phonePage, buildPhoneDualThemesHtml(), phoneDualPath, 1080, 1920);
    generatedFiles.push(phoneDualPath);
    await phoneCtx.close();

    // 3. 7-inch Tablet Slides (1920x1080 @ 1x)
    console.log('Generating 7-inch Tablet Promos (1920x1080)...');
    const tab7Ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    const tab7Page = await tab7Ctx.newPage();
    for (const slide of TABLET_SLIDES) {
      const outPath = path.join(tablet7OutDir, slide.filename);
      await renderHtmlToPng(tab7Page, buildTabletSlideHtml(slide), outPath, 1920, 1080);
      generatedFiles.push(outPath);
    }
    await tab7Ctx.close();

    // 4. 10-inch Tablet Slides (2560x1440 via 1920x1080 @ 4/3 = 1.333333... or exact 2560x1440!)
    // Using deviceScaleFactor: 4/3 on 1920x1080 yields exact 2560x1440 with 0 layout shift!
    console.log('Generating 10-inch Tablet Promos (2560x1440)...');
    const tab10Ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2560 / 1920 });
    const tab10Page = await tab10Ctx.newPage();
    for (const slide of TABLET_SLIDES) {
      const outPath = path.join(tablet10OutDir, slide.filename);
      await renderHtmlToPng(tab10Page, buildTabletSlideHtml(slide), outPath, 1920, 1080);
      generatedFiles.push(outPath);
    }
    await tab10Ctx.close();

    console.log('Converting all PNGs to strict 24-bit RGB (no alpha) for Google Play...');
    stripAlphaAndVerify(generatedFiles);
    console.log(`\nDone! Generated ${generatedFiles.length} Google Play assets in ${outRoot}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
