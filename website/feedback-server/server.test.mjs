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
      ipCooldownMs: 0,
      globalCooldownMs: 0,
      duplicateWindowMs: 0,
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

  it('blocks multiple reviews in a second globally even from rotating IPs, blocks duplicates, and checks Origin/storage cap', async () => {
    const strictTmp = await fs.mkdtemp(path.join(os.tmpdir(), 'noodle-feedback-strict-'));
    const strictServer = createFeedbackServer({
      dataDir: strictTmp,
      ipCooldownMs: 5000,
      globalCooldownMs: 1000,
      duplicateWindowMs: 60_000,
      allowedOrigins: ['https://noodle.mantin.dev'],
      maxStorageBytes: 120,
    });
    await new Promise((resolve) => strictServer.listen(0, '127.0.0.1', resolve));
    const strictUrl = `http://127.0.0.1:${strictServer.address().port}`;

    try {
      const badOriginRes = await fetch(`${strictUrl}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example.com',
          'CF-Connecting-IP': '203.0.113.1',
        },
        body: JSON.stringify({ rating: 5 }),
      });
      assert.equal(badOriginRes.status, 403);

      const firstRes = await fetch(`${strictUrl}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://noodle.mantin.dev',
          'CF-Connecting-IP': '203.0.113.2',
        },
        body: JSON.stringify({ rating: 5, comment: 'Great\x07\x1b app' }),
      });
      assert.equal(firstRes.status, 201);

      // Concurrent/immediate request from a DIFFERENT IP within the same second must be rejected (429)
      const secondIpSameSecond = await fetch(`${strictUrl}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://noodle.mantin.dev',
          'CF-Connecting-IP': '203.0.113.3',
        },
        body: JSON.stringify({ rating: 4, comment: 'Different comment' }),
      });
      assert.equal(secondIpSameSecond.status, 429);
      assert.ok(secondIpSameSecond.headers.get('retry-after'));

      // Wait >1s so global cooldown clears, then verify duplicate comment is still blocked
      await new Promise((r) => setTimeout(r, 1100));
      const dupRes = await fetch(`${strictUrl}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.4',
        },
        body: JSON.stringify({ rating: 5, comment: 'Great\x07\x1b app' }),
      });
      assert.equal(dupRes.status, 429);

      // Different comment hits 507 once maxStorageBytes (120B) is exceeded by the first entry
      const overCapRes = await fetch(`${strictUrl}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.5',
        },
        body: JSON.stringify({ rating: 4, comment: 'New feedback past storage quota' }),
      });
      assert.equal(overCapRes.status, 507);

      const stored = await fs.readFile(path.join(strictTmp, 'feedback.jsonl'), 'utf8');
      assert.equal(stored.includes('\x07') || stored.includes('\x1b'), false);
    } finally {
      await new Promise((resolve) => strictServer.close(resolve));
      await fs.rm(strictTmp, { recursive: true, force: true });
    }
  });
});
