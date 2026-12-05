import {
  parseTauCourseMetadata,
  formatSafeCourseDisplayName,
  buildSafeCourseDisplayNameMap,
} from '../src/courseParser.js';

describe('parseTauCourseMetadata', () => {
  it('should parse valid TAU course idnumber correctly', () => {
    const parsed = parseTauCourseMetadata('03211100-01-2025-1');
    expect(parsed).toEqual({
      courseCode: '03211100',
      groupId: '01',
      year: '2025',
      semester: 'SemesterA',
    });
  });

  it('should handle SemesterB, Summer, and Yearly', () => {
    expect(parseTauCourseMetadata('03681118-02-2026-2')?.semester).toBe('SemesterB');
    expect(parseTauCourseMetadata('03681118-02-2026-3')?.semester).toBe('Summer');
    expect(parseTauCourseMetadata('03681118-02-2026-0')?.semester).toBe('Yearly');
  });

  it('should handle standalone 10-digit group code and 8-digit base code', () => {
    const parsed10 = parseTauCourseMetadata('0102231201');
    expect(parsed10?.courseCode).toBe('01022312');
    expect(parsed10?.groupId).toBe('01');

    const parsed8 = parseTauCourseMetadata('01022312');
    expect(parsed8?.courseCode).toBe('01022312');
    expect(parsed8?.groupId).toBe('00');
  });

  it('should handle course codes with trailing titles', () => {
    const parsedWithTitle = parseTauCourseMetadata('01022312 - ביוסטטיסטיקה מתקדמת');
    expect(parsedWithTitle?.courseCode).toBe('01022312');
    expect(parsedWithTitle?.groupId).toBe('00');

    const parsedSubWithTitle = parseTauCourseMetadata('0102231201 - ביוסטטיסטיקה מתקדמת');
    expect(parsedSubWithTitle?.courseCode).toBe('01022312');
    expect(parsedSubWithTitle?.groupId).toBe('01');
  });

  it('should handle reversed format year-group-code-semester', () => {
    const parsed = parseTauCourseMetadata('2026-01-01022312-1');
    expect(parsed?.courseCode).toBe('01022312');
    expect(parsed?.groupId).toBe('01');
    expect(parsed?.year).toBe('2026');
    expect(parsed?.semester).toBe('SemesterA');
  });

  it('should return null for invalid formats', () => {
    expect(parseTauCourseMetadata('invalid')).toBeNull();
    expect(parseTauCourseMetadata('03211100-01-2025')).toBeNull();
  });
});

describe('formatSafeCourseDisplayName', () => {
  it('strips Hebrew TAU catalog prefixes and semester/year suffixes cleanly', () => {
    expect(formatSafeCourseDisplayName('0368-2158 - מבנה מחשבים')).toBe('מבנה מחשבים');
    expect(formatSafeCourseDisplayName("0368-2158-01 - מבנה מחשבים - סמסטר ב' תשפ\"ו")).toBe('מבנה מחשבים');
    expect(formatSafeCourseDisplayName("0368215801: אלגוריתמים - סמסטר א' - תשפ\"ו")).toBe('אלגוריתמים');
    expect(formatSafeCourseDisplayName('03211100 | גלים ואופטיקה - תשפ״ז')).toBe('גלים ואופטיקה');
    expect(formatSafeCourseDisplayName("0321-1100-01 - פיזיקה קלאסית 1 - סמסטר א׳")).toBe('פיזיקה קלאסית 1');
  });

  it('strips English TAU catalog prefixes and semester/year suffixes cleanly', () => {
    expect(formatSafeCourseDisplayName('0368-3065 - Machine Learning - Semester A 2026')).toBe('Machine Learning');
    expect(formatSafeCourseDisplayName('0368306501: Operating Systems | Fall 2025/26')).toBe('Operating Systems');
    expect(formatSafeCourseDisplayName('0368-2160-02 – Software Project – Spring 2026')).toBe('Software Project');
    expect(formatSafeCourseDisplayName('03681118 - Data Structures - Summer 2025-2026')).toBe('Data Structures');
  });

  it('returns non-matching or weird titles verbatim without corruption', () => {
    expect(formatSafeCourseDisplayName('Algorithms')).toBe('Algorithms');
    expect(formatSafeCourseDisplayName('CS 101 - Intro to Programming')).toBe('CS 101 - Intro to Programming');
    expect(formatSafeCourseDisplayName('2026 - Special Topics Seminar')).toBe('2026 - Special Topics Seminar');
    expect(formatSafeCourseDisplayName('  סדנה בפיתוח תוכנה (צוות א)  ')).toBe('סדנה בפיתוח תוכנה (צוות א)');
    expect(formatSafeCourseDisplayName('מבוא לכלכלה - חלק ב')).toBe('מבוא לכלכלה - חלק ב');
  });

  it('returns numeric-only, single-char, or symbol-only remainder titles verbatim', () => {
    expect(formatSafeCourseDisplayName('12345678')).toBe('12345678');
    expect(formatSafeCourseDisplayName('0368-2158 - 12345')).toBe('0368-2158 - 12345');
    expect(formatSafeCourseDisplayName('0368-2158 - A')).toBe('0368-2158 - A');
    expect(formatSafeCourseDisplayName('0368-2158 - ---')).toBe('0368-2158 - ---');
    expect(formatSafeCourseDisplayName('   ')).toBe('');
  });
});

describe('buildSafeCourseDisplayNameMap', () => {
  it('cleans distinct courses and reverts colliding courses to their full original names', () => {
    const map = buildSafeCourseDisplayNameMap([
      { id: 1, name: "0368-2158-01 - מבנה מחשבים - סמסטר א' תשפ\"ו" },
      { id: 2, name: "0368-2158-02 - מבנה מחשבים - סמסטר ב' תשפ\"ו" },
      { id: 3, name: '0368-3065 - Machine Learning - Fall 2025' },
      { id: 4, name: '0368-3066 - machine learning - Spring 2026' },
      { id: 5, name: '0368-1118 - אלגוריתמים - תשפ"ו' },
    ]);

    // Courses 1 and 2 both clean to "מבנה מחשבים" -> both revert to full original name
    expect(map[1]).toBe("0368-2158-01 - מבנה מחשבים - סמסטר א' תשפ\"ו");
    expect(map[2]).toBe("0368-2158-02 - מבנה מחשבים - סמסטר ב' תשפ\"ו");

    // Courses 3 and 4 collide case-insensitively on "machine learning" -> both revert
    expect(map[3]).toBe('0368-3065 - Machine Learning - Fall 2025');
    expect(map[4]).toBe('0368-3066 - machine learning - Spring 2026');

    // Course 5 is unique -> gets the safe cleaned display name
    expect(map[5]).toBe('אלגוריתמים');
  });
});
