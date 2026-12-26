document.addEventListener('DOMContentLoaded', () => {
  const LANDING_URL = 'https://noodle.mantin.dev/';

  function safeStorageGet(key, fallback = null) {
    try {
      const value = localStorage.getItem(key);
      return value === null ? fallback : value;
    } catch {
      return fallback;
    }
  }

  function safeStorageSet(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Ignore storage errors in privacy-restricted browsers or sandboxed iframes
    }
  }

  // 1. Theme Switcher (Noodle & Coffee)
  const themeBtns = document.querySelectorAll('.theme-btn');
  let savedTheme = safeStorageGet('noodle-landing-theme', 'light') || 'light';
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
    safeStorageSet('noodle-landing-theme', theme === 'coffee' ? 'coffee' : 'light');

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
    'nav.feedback': 'משוב',
    'nav.install': 'התקנה',

    'hero.badge': 'תוסף דפדפן חינמי לסטודנטים באוניברסיטת תל אביב (קוד זמין ב-GitHub)',
    'hero.title': 'חוויית Moodle מהירה ונקייה יותר<br><span>לאוניברסיטת תל אביב.</span>',
    'hero.subtitle':
      'כל הדדליינים, קישורי ה-Zoom, הקלטות ה-Panopto וחומרי הקורסים בלוח בקרה אחד מהיר וממוקד — עם חיפוש גלובלי מיידי וסנכרון אוטומטי ל-<strong>Google Tasks</strong>.',
    'hero.ctaChrome': 'הוסף ל-Chrome',
    'hero.ctaFirefox': 'הוסף ל-Firefox',
    'hero.ctaGithub': 'כוכב ב-GitHub',

    'trust.openSource': 'הקוד גלוי ב-GitHub',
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
      '<strong>לוח הבקרה המודרני</strong> מארגן את הקורסים שלך עם שמות נקיים אוטומטית, מדדי התקדמות סמסטריאליים וספירה לאחור למטלה הבאה — בתוספת חיפוש מיידי עם <code>/</code> או <code>Alt+K</code>.',
    'features.cockpit.b1':
      '<strong>חיפוש מיידי ורצועת "מה חדש":</strong> לחיצה על <code>/</code> (או <code>Alt+K</code>) קופצת לכל קורס, מטלה, בוחן, קובץ או הקלטה, לצד תקציר שינויים של ציונים, קבצים ומועדי הגשה חדשים מהביקור האחרון.',
    'features.cockpit.b2':
      '<strong>תצוגה מפוצלת והסתרה בקליק:</strong> לחיצה על כל משימה פותחת הנחיות, קבצים מצורפים והגשות זה לצד זה עם התראות הארכה (Grace Period) והסתרת מטלות רשות בקליק.',
    'features.cockpit.b3':
      '<strong>התקדמות סמסטריאלית ותג ספירה לאחור:</strong> מעקב נפרד וכולל אחר מטלות והקלטות לצד מונה משימות דחופות ישירות על סמל התוסף בסרגל הדפדפן.',
    'features.sync.title': 'סנכרון Google Tasks אוטומטי ורענון ממוקד מהיר.',
    'features.sync.desc':
      'מחברים את חשבון Google פעם אחת. Noodle יוצר רשימת <strong>"Noodle"</strong> ייעודית (הניתנת לשינוי שם) ב-Google Tasks ומסנכרן את הדדליינים אוטומטית ל-Google Calendar.',
    'features.sync.b1':
      '<strong>סנכרון שקט ברקע:</strong> אימות Google OAuth מאובטח עם רענון רקע אוטומטי בתדירות לבחירתך (1 עד 120 דקות) מהגדרות התוסף.',
    'features.sync.b2':
      '<strong>ניקוי אוטומטי ומטלות ללא תאריך:</strong> משימות שהוגשו או הוסתרו מוסרות אוטומטית מ-Google Tasks, עם מתג לבחירה האם לכלול מטלות ללא דדליין.',
    'features.sync.b3':
      '<strong>רענון ממוקד מהיר (Scoped Sync):</strong> רענון מטלות בלבד או הקלטות Panopto בלבד מתוך הלשוניות תוך שניות בלי לסרוק מחדש את כל קבצי הקורסים.',
    'features.calendar.title': 'תכנון חודשי ושבועי עם תגיות צבעוניות.',
    'features.calendar.desc':
      'מעבר מהיר בין תצוגת חודש ושבוע לצד פיד המטלות או ההקלטות, עם תגיות צבעוניות לכל קורס שמובילות ישירות לפרטי המטלה.',
    'features.calendar.b1':
      '<strong>ניווט אינטראקטיבי מתוך הלוח:</strong> לחיצה על כל מטלה או הקלטה בלוח גוללת ישירות לפרטים המלאים שלה בפיד.',
    'features.calendar.b2':
      '<strong>סינון לפי סטטוס ומגירת מוסתרים:</strong> מעבר נוח בין מטלות לביצוע, איחורים, שהושלמו ומוסתרות מבלי לאבד שום משימה.',
    'features.calendar.b3':
      '<strong>זיהוי חכם של קורסי מעבדה:</strong> זיהוי אוטומטי של קורסי <code>מעבדה</code> והצעה מהירה להסתיר ניסויים לא רלוונטיים ברשימה.',
    'features.grades.title': 'ממוצע ציונים מפורסמים ופירוט לפי קורס.',
    'features.grades.desc':
      'חישוב ממוצע מצטבר בזמן אמת המבוסס אך ורק על ציונים שפורסמו במודל (0–100), עם פירוט מטלות ומשוב מרצים ללא חישובים ידניים.',
    'features.grades.b1':
      '<strong>דיוק מציונים שפורסמו בלבד:</strong> חישוב ממוצע לא משוקלל מציונים רשמיים שפורסמו — תוך החרגה אוטומטית של מטלות מוסתרות, מעבדות וסימונים מקומיים.',
    'features.grades.b2':
      '<strong>פירוט מלא ותיוג בונוס:</strong> הצגת ציון לכל מטלה, ציון מרבי, תגית בונוס והערות הבדיקה שפורסמו במודל.',
    'features.grades.b3':
      '<strong>שליטה בהרכב הממוצע וקישורים ישירים:</strong> אפשרות להחריג קורסים מהחישוב הכללי וקפיצה ישירה לדף ההגשה ב-Moodle.',
    'features.zoom.title': 'כל הקלטות ה-Panopto, קישורי הזום והמצגות במקום אחד.',
    'features.zoom.desc':
      'מפסיקים לחפש הקלטות וסיסמאות בתוך פורומים ובלוקים. לשונית הקלטות ייעודית עם סינון מרצים, אורכי הקלטה והצטרפות לזום פעיל בקליק אחד.',
    'features.zoom.b1':
      '<strong>סינון מרצים ומתרגלים בקליק:</strong> בחירה מהירה של מרצה ומתרגל (תומך במספר אנשי סגל), הצגת משך כל הקלטה ומעקב צפייה.',
    'features.zoom.b2':
      '<strong>סנכרון חכם של 14 יום ובאנר זום חי:</strong> הגדרה אוטומטית של שבועיים אחורה בהפעלה ראשונה כדי לא להציף בהקלטות ישנות, וגישה מיידית לשיעורים פעילים.',
    'features.zoom.b3':
      '<strong>הורדת תיקיות כ-ZIP וסנכרון לתיקייה במחשב:</strong> הורדת תיקיות שלמות בקובץ ZIP או סנכרון אוטומטי של קבצי הקורסים לתיקייה מקומית במחשב.',
    'features.custom.title': 'להפוך את המודל לסביבת עבודה שנעים לפתוח.',
    'features.custom.desc':
      'מחליפים קודים מסורבלים כמו <code>0368-1111-01</code> בשמות נקיים או כינויים אישיים, ומתאימים ערכות נושא וצבע לכל קורס.',
    'features.custom.b1':
      '<strong>ניקוי שמות בטוח וצבע לכל קורס:</strong> הסרת רעש מקודי קורסים של את"א בצורה בטוחה, כינויים מותאמים, בחירת צבע אישי וקיבוץ לפי סמסטרים.',
    'features.custom.b2':
      '<strong>4 ערכות נושא ומסך הגדרות צבעוני:</strong> Noodle בהיר, Coffee אספרסו, Dark כהה ומעבר אוטומטי יום/לילה בכרטיסיות מרוכזות עם תצוגת תגיות דחיפות חיה.',
    'features.custom.b3':
      '<strong>חיבור מהיר ומדריך מותאם אישית:</strong> בחירה אוטומטית של קורסי הסמסטר הנוכחי וסיור קצר של 7 שלבים המבוסס על המטלות וההקלטות האמיתיות שלך.',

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
      '<strong>סנכרון אוטומטי ל-Google Tasks:</strong> המטלות מתעדכנות אוטומטית ב-Google Tasks ומופיעות ישירות ב-Google Calendar.',
    'why.card3.title': 'הקלטות וקישורים מפוזרים',
    'why.card3.text':
      'קישורי Zoom והקלטות Panopto מתחבאים לעיתים קרובות בפורומים, הודעות וסילבוסים.',
    'why.card3.solution':
      '<strong>מרכז הקלטות ומפגשים:</strong> התראות זום פעיל והקלטות מסודרות לפי מרצה ומתרגל בתוך כל קורס.',

    'comparison.tag': 'השוואה',
    'comparison.title': 'Moodle רגיל מול Noodle',
    'comparison.subtitle': 'איך פעולות יומיומיות נראות כשמתקינים את התוסף.',
    'comparison.before.badge': 'Moodle רגיל',
    'comparison.before.title': 'ניווט מסורבל',
    'comparison.before.b1':
      '<strong>ניווט מקונן:</strong> עשרות קליקים בין דפי קורס ותתי-תיקיות רק כדי למצוא קובץ מטלה.',
    'comparison.before.b2':
      '<strong>הקלטות אבודות:</strong> חיפוש בתיקיות Panopto וניחוש איזו הקלטה שייכת למרצה או למתרגל שלך.',
    'comparison.before.b3':
      '<strong>העתקה ידנית ליומן:</strong> העתקה ידנית של מועדי הגשה ל-Google Calendar שיוצאת מסנכרון.',
    'comparison.before.b4':
      '<strong>קישורי זום מפוזרים:</strong> חיפוש קישורים וסיסמאות בתוך פורומים, מיילים וסילבוסים.',
    'comparison.before.b5':
      '<strong>בלי חיפוש רוחבי:</strong> אין שום דרך לחפש מטלה, קובץ או הקלטה על פני כל הקורסים יחד.',
    'comparison.after.badge': 'עם Noodle',
    'comparison.after.title': 'סביבת עבודה חכמה',
    'comparison.after.b1':
      '<strong>מוקד משימות ותצוגה מפוצלת:</strong> הדדליין הקרוב בראש המסך עם קבצים מצורפים והגשות בקליק.',
    'comparison.after.b2':
      '<strong>תור Panopto חכם:</strong> הקלטות שטרם נצפו עם אורך וידאו, סינון מרצים/מתרגלים בקליק וסימון צפייה.',
    'comparison.after.b3':
      '<strong>סנכרון Google Tasks אוטומטי:</strong> סנכרון דדליינים אוטומטי שמופיע ישירות ב-Google Calendar.',
    'comparison.after.b4':
      '<strong>זום חי וסנכרון למחשב:</strong> הצטרפות בקליק לשיעורים פעילים לצד סנכרון קבצי קורסים לתיקייה מקומית.',
    'comparison.after.b5':
      '<strong>חיפוש מיידי (/):</strong> קפיצה תוך אלפית שנייה לכל קורס, מטלה, הקלטה או PDF מכל מקום.',

    'privacy.tag': 'פרטיות ואבטחה',
    'privacy.title': 'ארכיטקטורת צד-לקוח בלבד. אפס שרתי תיווך.',
    'privacy.subtitle':
      'Noodle פועל אך ורק בתוך הדפדפן שלך. פרטי ההתחברות, מספר הסטודנט, הציונים והמטלות שלך לא עוברים דרך שום שרת צד שלישי.',
    'privacy.card1.title': 'התחברות ישירה מול את"א',
    'privacy.card1.text':
      'פרטי ההתחברות נשארים 100% במכשיר שלך באחסון המקומי של הדפדפן, נשלחים אך ורק לאוניברסיטת תל אביב (<code>nidp.tau.ac.il</code> / <code>moodle.tau.ac.il</code>), ולעולם לא עוברים לשרת צד שלישי.',
    'privacy.card2.title': 'נתונים מקומיים וסנכרון פרטי',
    'privacy.card2.text':
      'נתוני הקורסים, המטלות והטוקנים נשארים אך ורק על המכשיר שלך. רק העדפות ממשק (צבעים, כינויים, מעקב צפייה) מסתנכרנות דרך פרופיל הדפדפן או יומן ה-Moodle האישי שלך — בלי שרתים חיצוניים.',
    'privacy.card3.title': 'קוד זמין לבדיקה ואפס מעקב',
    'privacy.card3.text':
      'כל קוד התוסף גלוי לבדיקה ב-GitHub לשקיפות מלאה. בתוסף עצמו אין פרסומות, סקריפטי אנליטיקס או טלמטריה מכל סוג.',

    'faq.tag': 'שאלות נפוצות',
    'faq.title': 'שאלות נפוצות',
    'faq.subtitle': 'תשובות לשאלות נפוצות של סטודנטים באוניברסיטת תל אביב.',
    'faq.q1': 'האם זה תוסף רשמי של אוניברסיטת תל אביב?',
    'faq.a1':
      'לא. Noodle הוא פרויקט סטודנטיאלי עצמאי שמתממשק ישירות מול שירותי ה-Moodle שהדפדפן שלך ממילא משתמש בהם.',
    'faq.q2': 'האם הסיסמה ופרטי ההתחברות שלי לאת"א בטוחים?',
    'faq.a2':
      'כן. ל-Noodle אין <strong>שום שרתי ביניים צד שלישי</strong>. פרטי ההתחברות ונתוני הקורסים נשארים על המכשיר שלך ומתקשרים ישירות מול את"א (<code>nidp.tau.ac.il</code> / <code>moodle.tau.ac.il</code>); העדפות בין מכשירים נשמרות רק בפרופיל הדפדפן או ביומן ה-Moodle האישי שלך.',
    'faq.q3': 'איך עובד הסנכרון עם Google Tasks?',
    'faq.a3':
      'כשמחברים את Google Tasks בהגדרות, הדפדפן מבקש טוקן OAuth ישירות מ-Google. Noodle יוצר רשימת "Noodle" הניתנת להתאמה בחשבון שלך, דוחף מועדי הגשה אוטומטית ומסיר משימות שהושלמו או הוסתרו — ישירות מהדפדפן.',
    'faq.q4': 'האם Noodle חינמי? יש עלויות נסתרות?',
    'faq.a4':
      'Noodle חינמי לחלוטין עם קוד זמין לבדיקה מלאה ב-GitHub — בלי פרסומות, בלי מנויים ובלי מעקב.',

    'download.tag': 'התקנה',
    'download.title': 'התקינו את Noodle לדפדפן שלכם.',
    'download.subtitle': 'בחרו את הדפדפן המועדף עליכם והתחילו תוך שניות.',
    'download.chromeDesc': 'עובד ב-Chrome, Brave, Microsoft Edge, Opera ובכל דפדפני Chromium.',
    'download.chromeBtn': 'Chrome Web Store',
    'download.firefoxDesc': 'תוסף Firefox מלא עם בידוד עוגיות ותמיכה מלאה ב-Gecko.',
    'download.firefoxBtn': 'Firefox Add-ons',

    'feedback.tag': 'משוב מהיר',
    'feedback.title': 'עזרו לנו לשפר את הגרסה הבאה.',
    'feedback.subtitle': 'לוקח 20 שניות — ללא הרשמה או כתובת מייל.',
    'feedback.ratingLabel': 'איך החוויה שלך עם Noodle עד עכשיו? *',
    'feedback.ratingRequired': 'אנא בחרו דירוג כוכבים כדי לשלוח משוב.',
    'feedback.topicsLabel': 'מה הכי שימושי או דורש שיפור? (אופציונלי)',
    'feedback.tag.deadlines': 'מטלות ודדליינים',
    'feedback.tag.panopto': 'הקלטות Panopto',
    'feedback.tag.googleTasks': 'Google Tasks',
    'feedback.tag.calendar': 'לוח שנה',
    'feedback.tag.localSync': 'סנכרון לתיקייה במחשב',
    'feedback.tag.syncSpeed': 'מהירות וסנכרון',
    'feedback.tag.themes': 'עיצוב וערכות נושא',
    'feedback.tag.bugIdea': 'באג / רעיון לפיצ\'ר',
    'feedback.browserLabel': 'באיזה דפדפן אתם משתמשים? (אופציונלי)',
    'feedback.browser.chrome': 'Chrome / Brave / Edge',
    'feedback.browser.firefox': 'Firefox',
    'feedback.browser.notInstalled': 'עדיין לא התקנתי',
    'feedback.commentLabel': 'דבר אחד שחשוב שנתקן או נוסיף בקרוב (אופציונלי)',
    'feedback.commentPlaceholder': 'תקלה שנתקלתם בה, הצעה קטנה או משהו שחסר לכם...',
    'feedback.submit': 'שלח משוב',
    'feedback.sending': 'שולח...',
    'feedback.privacyHint': 'נשמר מקומית בשרת שלנו — ללא איסוף מייל, מספר סטודנט או עוגיות מעקב.',
    'feedback.thanksTitle': 'תודה רבה על המשוב!',
    'feedback.thanksDesc': 'התשובה שלך נשמרה בהצלחה ותעזור לנו לתעדף את השדרוגים הבאים.',
    'feedback.sendAnother': 'שלח משוב נוסף',
    'feedback.rateLimited': 'נשלח משוב ממש עכשיו — אנא המתינו מספר שניות ונסו שוב.',
    'feedback.fallbackDesc': 'שרת המשוב אינו זמין כרגע — ניתן לשלוח את התשובות בקליק אחד במייל:',
    'feedback.fallbackBtn': 'שליחה במייל ↗',

    'footer.desc': 'תוסף דפדפן חינמי ל-Moodle של אוניברסיטת תל אביב. נבנה על ידי סטודנטים, למען סטודנטים.',
    'footer.product': 'מוצר',
    'footer.privacy': 'פרטיות ואבטחה',
    'footer.devs': 'פיתוח וקרדיטים',
    'footer.github': 'מאגר הקוד ב-GitHub',
    'footer.issue': 'דיווח על תקלה',
    'footer.contact': 'יצירת קשר: noodle.d3v@gmail.com',
    'footer.copyright':
      '© 2026 פרויקט Noodle. חינמי ועם קוד זמין ב-GitHub. אינו משויך רשמית לאוניברסיטת תל אביב או ל-Moodle HQ.',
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

  const enPlaceholderMap = new Map();

  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (key && !enPlaceholderMap.has(key)) {
      enPlaceholderMap.set(key, el.getAttribute('placeholder') || '');
    }
  });

  const langToggleBtn = document.getElementById('lang-toggle');
  const mobileWhatsappBtn = document.getElementById('mobile-whatsapp-btn');
  let currentLang = safeStorageGet('noodle-landing-lang') === 'he' ? 'he' : 'en';

  function applyLanguage(lang) {
    currentLang = lang === 'he' ? 'he' : 'en';
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === 'he' ? 'rtl' : 'ltr';
    safeStorageSet('noodle-landing-lang', currentLang);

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

    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const key = el.getAttribute('data-i18n-placeholder');
      if (!key) return;
      if (currentLang === 'he' && HE_TRANSLATIONS[key]) {
        el.setAttribute('placeholder', HE_TRANSLATIONS[key]);
      } else if (enPlaceholderMap.has(key)) {
        el.setAttribute('placeholder', enPlaceholderMap.get(key));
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

  // 7. Quick Feedback Survey
  const feedbackForm = document.getElementById('feedback-form');
  const starButtons = document.querySelectorAll('.feedback-star-btn');
  const tagChips = document.querySelectorAll('#feedback-tags .feedback-chip');
  const browserChips = document.querySelectorAll('#feedback-browsers .browser-chip');
  const commentInput = document.getElementById('feedback-comment');
  const honeypotInput = document.getElementById('fb-website');
  const feedbackError = document.getElementById('feedback-error');
  const feedbackSubmitBtn = document.getElementById('feedback-submit-btn');
  const feedbackSuccess = document.getElementById('feedback-success');
  const feedbackResetBtn = document.getElementById('feedback-reset-btn');
  const feedbackFallback = document.getElementById('feedback-fallback');
  const feedbackMailtoLink = document.getElementById('feedback-mailto-link');

  let selectedRating = 0;
  let selectedBrowser = '';
  const selectedTags = new Set();

  function renderStars(hoverVal = 0) {
    const activeCutoff = hoverVal || selectedRating;
    starButtons.forEach((btn) => {
      const val = Number(btn.getAttribute('data-rating') || '0');
      btn.classList.toggle('is-active', val <= activeCutoff);
      btn.setAttribute('aria-checked', String(val === selectedRating));
    });
  }

  starButtons.forEach((btn) => {
    const val = Number(btn.getAttribute('data-rating') || '0');
    btn.addEventListener('mouseenter', () => renderStars(val));
    btn.addEventListener('mouseleave', () => renderStars(0));
    btn.addEventListener('click', () => {
      selectedRating = val;
      if (feedbackError) feedbackError.hidden = true;
      renderStars(0);
    });
  });

  tagChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const tag = chip.getAttribute('data-tag');
      if (!tag) return;
      if (selectedTags.has(tag)) {
        selectedTags.delete(tag);
        chip.classList.remove('is-selected');
      } else {
        selectedTags.add(tag);
        chip.classList.add('is-selected');
      }
    });
  });

  browserChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const val = chip.getAttribute('data-browser') || '';
      selectedBrowser = selectedBrowser === val ? '' : val;
      browserChips.forEach((c) => {
        c.classList.toggle('is-selected', (c.getAttribute('data-browser') || '') === selectedBrowser);
      });
    });
  });

  function showSurveyError(msg) {
    if (!feedbackError) return;
    feedbackError.textContent = msg;
    feedbackError.hidden = false;
  }

  function buildMailtoFallback(payload) {
    const subject = `Noodle Feedback (${payload.rating}/5)`;
    const lines = [
      `Rating: ${payload.rating}/5`,
      payload.tags.length ? `Topics: ${payload.tags.join(', ')}` : '',
      payload.browser ? `Browser: ${payload.browser}` : '',
      payload.comment ? `Comment:\n${payload.comment}` : '',
    ].filter(Boolean);
    return `mailto:noodle.d3v@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join('\n'))}`;
  }

  if (feedbackForm) {
    feedbackForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (feedbackError) feedbackError.hidden = true;
      if (feedbackFallback) feedbackFallback.hidden = true;

      if (selectedRating < 1 || selectedRating > 5) {
        const msg =
          currentLang === 'he'
            ? HE_TRANSLATIONS['feedback.ratingRequired']
            : 'Please pick a star rating before submitting.';
        showSurveyError(msg);
        return;
      }

      const payload = {
        rating: selectedRating,
        tags: Array.from(selectedTags),
        browser: selectedBrowser,
        comment: commentInput ? commentInput.value.trim() : '',
        lang: currentLang,
        website: honeypotInput ? honeypotInput.value : '',
      };

      const submitSpan = feedbackSubmitBtn?.querySelector('span');
      if (feedbackSubmitBtn) feedbackSubmitBtn.disabled = true;
      if (submitSpan) {
        submitSpan.textContent =
          currentLang === 'he' ? HE_TRANSLATIONS['feedback.sending'] : 'Sending...';
      }

      try {
        const res = await fetch('/api/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.status === 429) {
          const msg =
            currentLang === 'he'
              ? HE_TRANSLATIONS['feedback.rateLimited']
              : 'Please wait a few seconds before submitting again.';
          showSurveyError(msg);
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        feedbackForm.hidden = true;
        if (feedbackSuccess) feedbackSuccess.hidden = false;
      } catch {
        if (feedbackMailtoLink) {
          feedbackMailtoLink.href = buildMailtoFallback(payload);
        }
        if (feedbackFallback) feedbackFallback.hidden = false;
      } finally {
        if (feedbackSubmitBtn) feedbackSubmitBtn.disabled = false;
        if (submitSpan) {
          submitSpan.textContent =
            currentLang === 'he'
              ? HE_TRANSLATIONS['feedback.submit']
              : enTextMap.get('feedback.submit') || 'Send Feedback';
        }
      }
    });
  }

  if (feedbackResetBtn) {
    feedbackResetBtn.addEventListener('click', () => {
      selectedRating = 0;
      selectedBrowser = '';
      selectedTags.clear();
      renderStars(0);
      tagChips.forEach((c) => c.classList.remove('is-selected'));
      browserChips.forEach((c) => c.classList.remove('is-selected'));
      if (commentInput) commentInput.value = '';
      if (feedbackError) feedbackError.hidden = true;
      if (feedbackFallback) feedbackFallback.hidden = true;
      if (feedbackSuccess) feedbackSuccess.hidden = true;
      if (feedbackForm) feedbackForm.hidden = false;
    });
  }
});
