import { describe, it, expect } from '@jest/globals';
import { getInlineMimeType } from '../src/shared/mimeUtils.js';

describe('getInlineMimeType', () => {
  it('returns expected MIME types for safe inline document, image, text, and JSON files', () => {
    expect(getInlineMimeType('lecture.pdf')).toBe('application/pdf');
    expect(getInlineMimeType('Lecture_01.PDF')).toBe('application/pdf');
    expect(getInlineMimeType('diagram.png')).toBe('image/png');
    expect(getInlineMimeType('photo.jpg')).toBe('image/jpeg');
    expect(getInlineMimeType('photo.jpeg')).toBe('image/jpeg');
    expect(getInlineMimeType('anim.gif')).toBe('image/gif');
    expect(getInlineMimeType('banner.webp')).toBe('image/webp');
    expect(getInlineMimeType('notes.txt')).toBe('text/plain;charset=utf-8');
    expect(getInlineMimeType('script.py')).toBe('text/plain;charset=utf-8');
    expect(getInlineMimeType('analysis.r')).toBe('text/plain;charset=utf-8');
    expect(getInlineMimeType('matrix.m')).toBe('text/plain;charset=utf-8');
    expect(getInlineMimeType('data.json')).toBe('application/json;charset=utf-8');
    expect(getInlineMimeType('archive.tar.pdf')).toBe('application/pdf');
  });

  it('returns null for active untrusted markup formats (html, htm, svg, xml)', () => {
    expect(getInlineMimeType('index.html')).toBeNull();
    expect(getInlineMimeType('INDEX.HTML')).toBeNull();
    expect(getInlineMimeType('page.htm')).toBeNull();
    expect(getInlineMimeType('icon.svg')).toBeNull();
    expect(getInlineMimeType('vector.SVG')).toBeNull();
    expect(getInlineMimeType('feed.xml')).toBeNull();
    expect(getInlineMimeType('pom.XML')).toBeNull();
    expect(getInlineMimeType('page.backup.html')).toBeNull();
  });

  it('returns null for extensionless files, dotfiles, and unknown extensions', () => {
    expect(getInlineMimeType('')).toBeNull();
    expect(getInlineMimeType('pdf')).toBeNull();
    expect(getInlineMimeType('html')).toBeNull();
    expect(getInlineMimeType('r')).toBeNull();
    expect(getInlineMimeType('m')).toBeNull();
    expect(getInlineMimeType('json')).toBeNull();
    expect(getInlineMimeType('Makefile')).toBeNull();
    expect(getInlineMimeType('.pdf')).toBeNull();
    expect(getInlineMimeType('.gitignore')).toBeNull();
    expect(getInlineMimeType('trailingdot.')).toBeNull();
    expect(getInlineMimeType('archive.zip')).toBeNull();
    expect(getInlineMimeType('slides.pptx')).toBeNull();
  });
});
