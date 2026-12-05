document.addEventListener('DOMContentLoaded', () => {
  const LANDING_URL = 'https://noodle.mantin.dev/';

  // 1. Theme Switcher (Noodle & Coffee)
  const themeBtns = document.querySelectorAll('.theme-btn');
  let savedTheme = localStorage.getItem('noodle-landing-theme') || 'light';
  if (savedTheme !== 'coffee') {
    savedTheme = 'light';
  }
  setTheme(savedTheme);

  themeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const theme = btn.getAttribute('data-theme');
      setTheme(theme);
    });
  });

  function setTheme(theme) {
    document.body.classList.remove('theme-dark', 'theme-coffee');
    if (theme === 'coffee') {
      document.body.classList.add('theme-coffee');
    }
    localStorage.setItem('noodle-landing-theme', theme === 'coffee' ? 'coffee' : 'light');

    themeBtns.forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-theme') === (theme === 'coffee' ? 'coffee' : 'light'));
    });
  }

  // 2. Hebrew / English Language Toggle
  const HE_TRANSLATIONS = {
    'nav.features': 'פיצ\'רים',
    'nav.why': 'למה Noodle?',
    'nav.comparison': 'השוואה',
    'nav.privacy': 'פרטיות',
    'nav.faq': 'שאלות נפוצות',
    'nav.install': 'התקנה',

    'hero.badge': 'תוסף דפדפן בקוד פתוח לסטודנטים באוניברסיטת תל אביב',
    'hero.title': 'חוויית Moodle מהירה ונקייה יותר<br><span>לאוניברסיטת תל אביב.</span>',
    'hero.subtitle':
      'כל הדדליינים, קישורי ה-Zoom, הקלטות ה-Panopto וחומרי הקורסים בלוח בקרה אחד מהיר וממוקד — עם סנכרון דו-כיווני אוטומטי ל-<strong>Google Tasks</strong>.',
    'hero.ctaChrome': 'הוסף ל-Chrome',
    'hero.ctaFirefox': 'הוסף ל-Firefox',
    'hero.ctaGithub': 'כוכב ב-GitHub',

    'trust.openSource': 'קוד פתוח ב-GitHub',
    'trust.clientOnly': '100% צד-לקוח, אפס שרתים חיצוניים',
    'trust.stores': 'Chrome Web Store ו-Firefox',

    'mobile.callout':
      'Noodle הוא תוסף דפדפן למחשב (Chrome ו-Firefox). שמרו את הקישור כדי להתקין מהלפטופ:',
    'mobile.copyLink': 'העתק קישור ללפטופ',
    'mobile.copied': 'הועתק!',
    'mobile.whatsapp': 'שלח לעצמי ב-WhatsApp',

    'mockup.dashboard': 'לוח בקרה',
    'mockup.recordings': 'הקלטות',
    'mockup.monthCal': 'לוח חודשי',
    'mockup.weekCal': 'לוח שבועי',
    'mockup.grades': 'ציונים וממוצע',
    'mockup.courseHub': 'דף קורס',
    'mockup.coffee': 'ערכת Coffee',
    'mockup.settings': 'הגדרות',

    'features.tag': 'פיצ\'רים',
    'features.title': 'הכל במקום אחד, בלי להסתבך.',
    'features.subtitle': 'כלים פרקטיים שחוסכים קליקים ושומרים אותך בשליטה לאורך כל הסמסטר.',
    'features.tab.cockpit': 'דדליינים ומוקד משימות',
    'features.tab.sync': 'סנכרון Google Tasks',
    'features.tab.calendar': 'לוח שנה',
    'features.tab.grades': 'ציונים וממוצע',
    'features.tab.zoom': 'Zoom ו-Panopto',
    'features.tab.custom': 'ערכות נושא והתאמה',

    'features.cockpit.title': 'הקורסים, הדדליינים וההקלטות שלך בקוקפיט אחד.',
    'features.cockpit.desc':
      '<strong>לוח הבקרה המודרני</strong> מארגן את כל הקורסים הפעילים שלך בכרטיסים נקיים עם פסי התקדמות וספירה לאחור למטלה הבאה, לצד תצוגה מפוצלת ותור השלמת הקלטות Panopto.',
    'features.sync.title': 'סנכרון דו-כיווני אוטומטי עם Google Tasks.',
    'features.sync.desc':
      'מחברים את חשבון Google פעם אחת. Noodle יוצר רשימת <strong>"University"</strong> ייעודית ב-Google Tasks ומסנכרן אוטומטית את שיעורי הבית והמבחנים גם ל-Google Calendar.',
    'features.calendar.title': 'תכנון חודשי ושבועי עם תגיות צבעוניות.',
    'features.calendar.desc':
      'מעבר מהיר בין תצוגת חודש ושבוע לצד פיד המטלות או ההקלטות, עם תגיות צבעוניות לכל קורס שמובילות ישירות לפרטי המטלה.',
    'features.grades.title': 'מעקב ציונים וחישוב ממוצע משוקלל חכם.',
    'features.grades.desc':
      'הערכת ממוצע תואר מצטבר בזמן אמת, ממוצע משוקלל לכל קורס והיסטוריה מלאה של ציוני הגשות ומשוב ללא חישובים ידניים.',
    'features.zoom.title': 'כל ההקלטות, קישורי הזום והמצגות במקום אחד.',
    'features.zoom.desc':
      'מפסיקים לחפש קישורים וסיסמאות בתוך בלוקים ופורומים. לשונית הקלטות ייעודית, סינון לפי מרצה או מתרגל, והצטרפות לזום פעיל בקליק אחד.',
    'features.custom.title': 'להפוך את המודל לסביבת עבודה שנעים לפתוח.',
    'features.custom.desc':
      'מחליפים מספרי קורסים כמו <code>0368-1111-01</code> בשמות ברורים כמו "אלגברה לינארית 1", ומתאימים צבע וערכת נושא לכל קורס.',

    'why.tag': 'למה בנינו את Noodle',
    'why.title': 'המודל לא נבנה לעבודה יומיומית מהירה.',
    'why.subtitle':
      'כל הקורסים נמצאים במודל של אוניברסיטת תל אביב, אבל למצוא מטלה או קישור לזום דורש יותר מדי קליקים בין תיקיות ותתי-עמודים.',
    'why.card1.title': 'דדליינים קבורים',
    'why.card1.text':
      'מועדי הגשה מפוזרים בין עמודי קורסים ואקורדיונים שונים. לעקוב אחרי מה שצריך להגיש השבוע דורש מאמץ מיותר.',
    'why.card1.solution':
      '<strong>תור משימות מרכזי:</strong> כל המטלות הפעילות מסודרות לפי דחיפות עם ספירה לאחור חיה.',
    'why.card2.title': 'לוח שנה מנותק',
    'why.card2.text':
      'המודל לא מסתנכרן עם היומן האישי שלך. העתקה ידנית של דדליינים ל-Google Calendar לוקחת זמן ומתיישנת מהר.',
    'why.card2.solution':
      '<strong>סנכרון דו-כיווני ל-Google Tasks:</strong> המטלות מסתנכרנות אוטומטית ומופיעות ישירות ב-Google Calendar.',
    'why.card3.title': 'הקלטות וקישורים מפוזרים',
    'why.card3.text':
      'קישורי Zoom והקלטות Panopto מתחבאים לעיתים קרובות בפורומים, הודעות וסילבוסים.',
    'why.card3.solution':
      '<strong>מרכז הקלטות ומפגשים:</strong> התראות זום פעיל והקלטות מסודרות לפי מרצה ומתרגל בתוך כל קורס.',

    'comparison.tag': 'השוואה',
    'comparison.title': 'Moodle רגיל מול Noodle',
    'comparison.subtitle': 'איך פעולות יומיומיות נראות כשמתקינים את התוסף.',

    'privacy.tag': 'פרטיות ואבטחה',
    'privacy.title': 'ארכיטקטורת צד-לקוח בלבד. אפס שרתי תיווך.',
    'privacy.subtitle':
      'Noodle פועל אך ורק בתוך הדפדפן שלך. פרטי ההתחברות, מספר הסטודנט, הציונים והמטלות שלך לא עוברים דרך שום שרת צד שלישי.',
    'privacy.card1.title': 'התחברות ישירה מול את"א',
    'privacy.card1.text':
      'פרטי ההתחברות נשארים 100% במכשיר שלך באחסון המקומי של הדפדפן, נשלחים אך ורק לאוניברסיטת תל אביב (<code>nidp.tau.ac.il</code> / <code>moodle.tau.ac.il</code>), ולעולם לא עוברים לשרת צד שלישי.',
    'privacy.card2.title': 'אחסון מקומי בלבד',
    'privacy.card2.text':
      'נתוני הקורסים, מטלות שמורות והעדפות נשמרים באופן בלעדי באחסון המקומי של התוסף על המכשיר שלך.',
    'privacy.card3.title': '100% קוד פתוח',
    'privacy.card3.text':
      'כל הקוד חשוף וניתן לבדיקה מלאה ב-GitHub. ללא אנליטיקס, סקריפטי מעקב או טלמטריה מכל סוג.',

    'faq.tag': 'שאלות נפוצות',
    'faq.title': 'שאלות נפוצות',
    'faq.subtitle': 'תשובות לשאלות נפוצות של סטודנטים באוניברסיטת תל אביב.',
    'faq.q1': 'האם זה תוסף רשמי של אוניברסיטת תל אביב?',
    'faq.a1':
      'לא. Noodle הוא פרויקט עצמאי בקוד פתוח שנבנה על ידי סטודנטים באת"א עבור סטודנטים באת"א, ומתממשק ישירות מול שירותי ה-Moodle שהדפדפן שלך ממילא משתמש בהם.',
    'faq.q2': 'האם הסיסמה ופרטי ההתחברות שלי לאת"א בטוחים?',
    'faq.a2':
      'כן. ל-Noodle אין <strong>שום שרתים חיצוניים או מסדי נתונים</strong>. פרטי ההתחברות ועוגיות הסשן נשארים 100% במכשיר שלך באחסון המקומי של הדפדפן, מתקשרים אך ורק מול אוניברסיטת תל אביב (<code>nidp.tau.ac.il</code> / <code>moodle.tau.ac.il</code>), ולעולם לא נשלחים לשרת צד שלישי.',
    'faq.q3': 'איך עובד הסנכרון עם Google Tasks?',
    'faq.a3':
      'כשמחברים את Google Tasks בהגדרות, הדפדפן מבקש טוקן OAuth ישירות מ-Google. Noodle יוצר רשימת "University" בחשבון שלך ומסנכרן את המטלות מקומית מהדפדפן, בלי שום שרת ביניים.',
    'faq.q4': 'האם Noodle חינמי? יש עלויות נסתרות?',
    'faq.a4':
      'Noodle חינמי לחלוטין ובקוד פתוח תחת רישיון MIT — בלי פרסומות, בלי מנויים ובלי מעקב.',

    'download.tag': 'התקנה',
    'download.title': 'התקינו את Noodle לדפדפן שלכם.',
    'download.subtitle': 'בחרו את הדפדפן המועדף עליכם והתחילו תוך שניות.',
    'download.chromeDesc': 'עובד ב-Chrome, Brave, Microsoft Edge, Opera ובכל דפדפני Chromium.',
    'download.chromeBtn': 'Chrome Web Store',
    'download.firefoxDesc': 'תוסף Firefox מלא עם בידוד עוגיות ותמיכה מלאה ב-Gecko.',
    'download.firefoxBtn': 'Firefox Add-ons',

    'footer.desc': 'תוסף דפדפן בקוד פתוח ל-Moodle של אוניברסיטת תל אביב. נבנה על ידי סטודנטים, למען סטודנטים.',
    'footer.product': 'מוצר',
    'footer.privacy': 'פרטיות ואבטחה',
    'footer.devs': 'פיתוח וקרדיטים',
    'footer.github': 'מאגר הקוד ב-GitHub',
    'footer.issue': 'דיווח על תקלה',
    'footer.contact': 'יצירת קשר: noodle.d3v@gmail.com',
    'footer.copyright':
      '© 2026 פרויקט Noodle. קוד פתוח תחת רישיון MIT. אינו משויך רשמית לאוניברסיטת תל אביב או ל-Moodle HQ.',
    'footer.madeWith':
      'נבנה עם <svg class="footer-heart" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" /></svg> בתל אביב'
  };

  // Snapshot original English content before any translation runs
  const enTextMap = new Map();
  const enHtmlMap = new Map();

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key && !enTextMap.has(key)) {
      enTextMap.set(key, el.textContent);
    }
  });

  document.querySelectorAll('[data-i18n-html]').forEach((el) => {
    const key = el.getAttribute('data-i18n-html');
    if (key && !enHtmlMap.has(key)) {
      enHtmlMap.set(key, el.innerHTML);
    }
  });

  const langToggleBtn = document.getElementById('lang-toggle');
  const mobileWhatsappBtn = document.getElementById('mobile-whatsapp-btn');
  let currentLang = localStorage.getItem('noodle-landing-lang') === 'he' ? 'he' : 'en';

  function applyLanguage(lang) {
    currentLang = lang === 'he' ? 'he' : 'en';
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === 'he' ? 'rtl' : 'ltr';
    localStorage.setItem('noodle-landing-lang', currentLang);

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (!key) return;
      if (currentLang === 'he' && HE_TRANSLATIONS[key]) {
        el.textContent = HE_TRANSLATIONS[key];
      } else if (enTextMap.has(key)) {
        el.textContent = enTextMap.get(key);
      }
    });

    document.querySelectorAll('[data-i18n-html]').forEach((el) => {
      const key = el.getAttribute('data-i18n-html');
      if (!key) return;
      if (currentLang === 'he' && HE_TRANSLATIONS[key]) {
        el.innerHTML = HE_TRANSLATIONS[key];
      } else if (enHtmlMap.has(key)) {
        el.innerHTML = enHtmlMap.get(key);
      }
    });

    if (langToggleBtn) {
      langToggleBtn.querySelectorAll('.lang-opt').forEach((opt) => {
        opt.classList.toggle('active', opt.getAttribute('data-lang') === currentLang);
      });
    }

    if (mobileWhatsappBtn) {
      const waText =
        currentLang === 'he'
          ? `Noodle — תוסף המודל של את"א להתקנה מהלפטופ: ${LANDING_URL}`
          : `Noodle — TAU Moodle browser extension for my laptop: ${LANDING_URL}`;
      mobileWhatsappBtn.href = `https://wa.me/?text=${encodeURIComponent(waText)}`;
    }
  }

  applyLanguage(currentLang);

  if (langToggleBtn) {
    langToggleBtn.addEventListener('click', () => {
      applyLanguage(currentLang === 'en' ? 'he' : 'en');
    });
  }

  // 3. Mobile Helper: 1-Click Copy Link for Laptop
  const copyLinkBtn = document.getElementById('mobile-copy-link-btn');
  const copyLinkLabel = document.getElementById('mobile-copy-link-label');
  let copyResetTimer = null;

  function fallbackCopyText(text) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand('copy');
    } finally {
      document.body.removeChild(textarea);
    }
  }

  if (copyLinkBtn && copyLinkLabel) {
    copyLinkBtn.addEventListener('click', async () => {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(LANDING_URL);
        } else {
          fallbackCopyText(LANDING_URL);
        }
      } catch {
        fallbackCopyText(LANDING_URL);
      }

      copyLinkBtn.classList.add('is-copied');
      copyLinkLabel.textContent = currentLang === 'he' ? HE_TRANSLATIONS['mobile.copied'] : 'Copied!';

      if (copyResetTimer) {
        clearTimeout(copyResetTimer);
      }
      copyResetTimer = setTimeout(() => {
        copyLinkBtn.classList.remove('is-copied');
        copyLinkLabel.textContent =
          currentLang === 'he'
            ? HE_TRANSLATIONS['mobile.copyLink']
            : enTextMap.get('mobile.copyLink') || 'Copy link for laptop';
      }, 2200);
    });
  }

  // 4. Hero Interactive Mockup Tabs
  const mockupTabBtns = document.querySelectorAll('.mockup-tab-btn');
  const mockupImages = document.querySelectorAll('.mockup-image');

  mockupTabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-target');

      mockupTabBtns.forEach((b) => b.classList.remove('active'));
      mockupImages.forEach((img) => img.classList.remove('active'));

      btn.classList.add('active');
      const targetImg = document.getElementById(targetId);
      if (targetImg) {
        targetImg.classList.add('active');
      }
    });
  });

  // 5. Feature Deep-Dive Tabs
  const featureNavBtns = document.querySelectorAll('.feature-nav-btn');
  const featurePanels = document.querySelectorAll('.feature-tab-panel');

  featureNavBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const panelId = btn.getAttribute('data-panel');

      featureNavBtns.forEach((b) => b.classList.remove('active'));
      featurePanels.forEach((p) => p.classList.remove('active'));

      btn.classList.add('active');
      const activePanel = document.getElementById(panelId);
      if (activePanel) {
        activePanel.classList.add('active');
      }
    });
  });

  // 6. Deep-link Hash Navigation for Feature Panels
  function handleHash() {
    const hash = window.location.hash.toLowerCase();
    const hashMap = {
      '#cockpit': 'panel-cockpit',
      '#deadlines': 'panel-cockpit',
      '#sync': 'panel-sync',
      '#tasks': 'panel-sync',
      '#google-tasks': 'panel-sync',
      '#calendar': 'panel-calendar',
      '#grades': 'panel-grades',
      '#gpa': 'panel-grades',
      '#zoom': 'panel-zoom',
      '#panopto': 'panel-zoom',
      '#custom': 'panel-custom',
      '#themes': 'panel-custom'
    };

    const targetPanelId = hashMap[hash];
    if (targetPanelId) {
      const targetBtn = document.querySelector(`.feature-nav-btn[data-panel="${targetPanelId}"]`);
      if (targetBtn) {
        targetBtn.click();
        const featuresSection = document.getElementById('features');
        if (featuresSection) {
          featuresSection.scrollIntoView({ behavior: 'smooth' });
        }
      }
    }
  }

  window.addEventListener('hashchange', handleHash);
  setTimeout(handleHash, 100);
});
