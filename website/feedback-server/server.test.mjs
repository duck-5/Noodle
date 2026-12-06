import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createFeedbackServer } from './server.mjs';

describe('noodle feedback-server', () => {
  let tmpDir;
  let server;
  let baseUrl;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'noodle-feedback-test-'));
    server = createFeedbackServer({
      dataDir: tmpDir,
      adminToken: 'secret-test-token',
      rateLimitMax: 3,
      rateLimitWindowMs: 60_000,
    });
    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('responds 200 on health check', async () => {
    const res = await fetch(`${baseUrl}/api/feedback/health`);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.deepEqual(json, { ok: true });
  });

  it('persists valid feedback to feedback.jsonl and exposes admin list with Bearer token', async () => {
    const res = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '203.0.113.10',
      },
      body: JSON.stringify({
        rating: 5,
        tags: ['deadlines', 'panopto', 'unknown_ignored_tag'],
        browser: 'chrome',
        comment: '  Super helpful!  ',
        lang: 'he',
        website: '',
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.ok(typeof body.id === 'string' && body.id.length > 0);

    const saved = await fs.readFile(path.join(tmpDir, 'feedback.jsonl'), 'utf8');
    const parsed = JSON.parse(saved.trim());
    assert.equal(parsed.rating, 5);
    assert.deepEqual(parsed.tags, ['deadlines', 'panopto']);
    assert.equal(parsed.browser, 'chrome');
    assert.equal(parsed.comment, 'Super helpful!');
    assert.equal(parsed.lang, 'he');

    const unauthRes = await fetch(`${baseUrl}/api/feedback/list`);
    assert.equal(unauthRes.status, 401);

    const listRes = await fetch(`${baseUrl}/api/feedback/list`, {
      headers: { Authorization: 'Bearer secret-test-token' },
    });
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.count, 1);
    assert.equal(listJson.entries[0].comment, 'Super helpful!');
  });

  it('silently drops honeypot spam without writing to disk', async () => {
    const res = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rating: 5,
        website: 'http://spam.example.com',
      }),
    });
    assert.equal(res.status, 200);
    const exists = await fs
      .access(path.join(tmpDir, 'feedback.jsonl'))
      .then(() => true)
      .catch(() => false);
    assert.equal(exists, false);
  });

  it('rejects invalid rating with 400 and enforces per-IP rate limiting with 429', async () => {
    const badRes = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.7',
      },
      body: JSON.stringify({ rating: 9 }),
    });
    assert.equal(badRes.status, 400);

    for (let i = 0; i < 2; i++) {
      const okRes = await fetch(`${baseUrl}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.7',
        },
        body: JSON.stringify({ rating: 4 }),
      });
      assert.equal(okRes.status, 201);
    }

    const limitedRes = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.7',
      },
      body: JSON.stringify({ rating: 4 }),
    });
    assert.equal(limitedRes.status, 429);
  });
});
