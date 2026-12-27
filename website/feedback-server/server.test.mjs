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
      trustProxy: 'cloudflare',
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

  it('ignores spoofed proxy headers by default and honors TRUST_PROXY when configured', async () => {
    // Default server (trustProxy unset/false): rotating proxy headers must NOT bypass per-IP rate limit
    for (let i = 0; i < 3; i++) {
      const okRes = await fetch(`${baseUrl}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': `203.0.113.${10 + i}`,
          'X-Forwarded-For': `198.51.100.${10 + i}`,
          'X-Real-IP': `192.0.2.${10 + i}`,
        },
        body: JSON.stringify({ rating: 5 }),
      });
      assert.equal(okRes.status, 201);
    }

    const spoofBlocked = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '203.0.113.99',
        'X-Forwarded-For': '198.51.100.99',
        'X-Real-IP': '192.0.2.99',
      },
      body: JSON.stringify({ rating: 5 }),
    });
    assert.equal(spoofBlocked.status, 429);

    // TRUST_PROXY='nginx': prefers rightmost hop of X-Forwarded-For over spoofable X-Real-IP, falling back to X-Real-IP when X-Forwarded-For is absent
    const prevTrustProxy = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = 'nginx';
    const nginxTmp = await fs.mkdtemp(path.join(os.tmpdir(), 'noodle-feedback-nginx-'));
    const nginxServer = createFeedbackServer({
      dataDir: nginxTmp,
      rateLimitMax: 1,
      rateLimitWindowMs: 60_000,
      ipCooldownMs: 0,
      globalCooldownMs: 0,
      duplicateWindowMs: 0,
    });
    await new Promise((resolve) => nginxServer.listen(0, '127.0.0.1', resolve));
    const nginxUrl = `http://127.0.0.1:${nginxServer.address().port}`;

    try {
      const firstXff = await fetch(`${nginxUrl}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '1.1.1.1, 198.51.100.50',
        },
        body: JSON.stringify({ rating: 5 }),
      });
      assert.equal(firstXff.status, 201);

      // Spoofing a new leftmost hop while rightmost hop stays 198.51.100.50 must still hit 429
      const spoofedLeftHop = await fetch(`${nginxUrl}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '8.8.8.8, 198.51.100.50',
        },
        body: JSON.stringify({ rating: 5 }),
      });
      assert.equal(spoofedLeftHop.status, 429);

      // Different rightmost hop succeeds
      const newRightHop = await fetch(`${nginxUrl}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '8.8.8.8, 198.51.100.51',
        },
        body: JSON.stringify({ rating: 5 }),
      });
      assert.equal(newRightHop.status, 201);

      // Spoofed X-Real-IP must NOT override the rightmost X-Forwarded-For hop
      const spoofedRealIpRes = await fetch(`${nginxUrl}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Real-IP': '192.0.2.77',
          'X-Forwarded-For': '8.8.8.8, 198.51.100.50',
        },
        body: JSON.stringify({ rating: 4 }),
      });
      assert.equal(spoofedRealIpRes.status, 429);

      // When X-Forwarded-For is absent, falls back to X-Real-IP
      const fallbackRealIpRes = await fetch(`${nginxUrl}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Real-IP': '192.0.2.77',
        },
        body: JSON.stringify({ rating: 4 }),
      });
      assert.equal(fallbackRealIpRes.status, 201);

      const fallbackRealIpBlocked = await fetch(`${nginxUrl}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Real-IP': '192.0.2.77',
        },
        body: JSON.stringify({ rating: 4 }),
      });
      assert.equal(fallbackRealIpBlocked.status, 429);
    } finally {
      if (prevTrustProxy === undefined) {
        delete process.env.TRUST_PROXY;
      } else {
        process.env.TRUST_PROXY = prevTrustProxy;
      }
      await new Promise((resolve) => nginxServer.close(resolve));
      await fs.rm(nginxTmp, { recursive: true, force: true });
    }
  });

  it('caps tracked IP maps with oldest-entry eviction, rate-limits /api/feedback/list, and skips malformed JSONL lines', async () => {
    const capTmp = await fs.mkdtemp(path.join(os.tmpdir(), 'noodle-feedback-cap-'));
    const capServer = createFeedbackServer({
      dataDir: capTmp,
      adminToken: 'cap-token',
      trustProxy: 'cloudflare',
      maxTrackedIps: 2,
      rateLimitMax: 1,
      rateLimitWindowMs: 60_000,
      ipCooldownMs: 0,
      globalCooldownMs: 0,
      duplicateWindowMs: 0,
      listRateLimitMax: 3,
      listRateLimitWindowMs: 60_000,
    });
    await new Promise((resolve) => capServer.listen(0, '127.0.0.1', resolve));
    const capUrl = `http://127.0.0.1:${capServer.address().port}`;

    try {
      // Populate ipTimestamps beyond maxTrackedIps=2: A -> B -> C evicts A
      for (const ip of ['203.0.113.1', '203.0.113.2', '203.0.113.3']) {
        const res = await fetch(`${capUrl}/api/feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
          body: JSON.stringify({ rating: 5 }),
        });
        assert.equal(res.status, 201);
      }

      // IP C is still tracked -> 429; IP A was evicted -> 201
      const cBlocked = await fetch(`${capUrl}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.3' },
        body: JSON.stringify({ rating: 5 }),
      });
      assert.equal(cBlocked.status, 429);

      const aEvicted = await fetch(`${capUrl}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.1' },
        body: JSON.stringify({ rating: 5 }),
      });
      assert.equal(aEvicted.status, 201);

      // Malformed line in feedback.jsonl is skipped without 500
      await fs.writeFile(
        path.join(capTmp, 'feedback.jsonl'),
        `${JSON.stringify({ id: '1', rating: 5 })}\n{not valid json\n\n${JSON.stringify({ id: '2', rating: 4 })}\n`,
        'utf8'
      );

      // /api/feedback/list allows up to listRateLimitMax=3 requests, then returns 429
      for (let i = 0; i < 3; i++) {
        const listRes = await fetch(`${capUrl}/api/feedback/list`, {
          headers: { Authorization: 'Bearer cap-token' },
        });
        assert.equal(listRes.status, 200);
        const data = await listRes.json();
        assert.equal(data.count, 2);
        assert.deepEqual(
          data.entries.map((e) => e.id),
          ['1', '2']
        );
      }

      const listLimited = await fetch(`${capUrl}/api/feedback/list`, {
        headers: { Authorization: 'Bearer cap-token' },
      });
      assert.equal(listLimited.status, 429);
      assert.ok(listLimited.headers.get('retry-after'));
    } finally {
      await new Promise((resolve) => capServer.close(resolve));
      await fs.rm(capTmp, { recursive: true, force: true });
    }
  });

  it('evicts oldest authFailureTimestamps entries when maxTrackedIps cap is reached', async () => {
    const authTmp = await fs.mkdtemp(path.join(os.tmpdir(), 'noodle-feedback-authcap-'));
    const authServer = createFeedbackServer({
      dataDir: authTmp,
      adminToken: 'secret-token',
      trustProxy: 'cloudflare',
      maxTrackedIps: 2,
      listRateLimitMax: 50,
    });
    await new Promise((resolve) => authServer.listen(0, '127.0.0.1', resolve));
    const authUrl = `http://127.0.0.1:${authServer.address().port}`;

    try {
      // Lock out IP 1 with 10 failed auth attempts
      for (let i = 0; i < 10; i++) {
        const res = await fetch(`${authUrl}/api/feedback/list`, {
          headers: { Authorization: 'Bearer wrong', 'CF-Connecting-IP': '198.51.100.1' },
        });
        assert.equal(res.status, 401);
      }
      const lockedOut = await fetch(`${authUrl}/api/feedback/list`, {
        headers: { Authorization: 'Bearer wrong', 'CF-Connecting-IP': '198.51.100.1' },
      });
      assert.equal(lockedOut.status, 429);

      // Fail auth from two newer IPs -> evicts IP 1 because maxTrackedIps=2
      for (const ip of ['198.51.100.2', '198.51.100.3']) {
        const res = await fetch(`${authUrl}/api/feedback/list`, {
          headers: { Authorization: 'Bearer wrong', 'CF-Connecting-IP': ip },
        });
        assert.equal(res.status, 401);
      }

      const evictedIpRes = await fetch(`${authUrl}/api/feedback/list`, {
        headers: { Authorization: 'Bearer wrong', 'CF-Connecting-IP': '198.51.100.1' },
      });
      assert.equal(evictedIpRes.status, 401);
    } finally {
      await new Promise((resolve) => authServer.close(resolve));
      await fs.rm(authTmp, { recursive: true, force: true });
    }
  });

  it('does not exhaust globalBurstMax when a single IP hits per-IP cooldown or rate limit', async () => {
    const cases = [
      { label: 'ipCooldownMs', ipCooldownMs: 30_000, rateLimitMax: 5 },
      { label: 'rateLimitMax', ipCooldownMs: 0, rateLimitMax: 1 },
    ];

    for (const cfg of cases) {
      const burstTmp = await fs.mkdtemp(path.join(os.tmpdir(), 'noodle-feedback-burst-'));
      const burstServer = createFeedbackServer({
        dataDir: burstTmp,
        trustProxy: 'cloudflare',
        rateLimitMax: cfg.rateLimitMax,
        rateLimitWindowMs: 60_000,
        ipCooldownMs: cfg.ipCooldownMs,
        globalCooldownMs: 0,
        globalBurstMax: 2,
        globalBurstWindowMs: 60_000,
        duplicateWindowMs: 0,
      });
      await new Promise((resolve) => burstServer.listen(0, '127.0.0.1', resolve));
      const burstUrl = `http://127.0.0.1:${burstServer.address().port}`;

      try {
        // First request from spammer IP succeeds and consumes 1 of 2 global burst slots
        const firstSpammer = await fetch(`${burstUrl}/api/feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
          body: JSON.stringify({ rating: 5 }),
        });
        assert.equal(firstSpammer.status, 201, `${cfg.label}: initial request should succeed`);

        // Repeated requests from the same spammer IP are rejected per-IP
        // and must NOT consume the remaining global burst slot
        for (let i = 0; i < 5; i++) {
          const rejectedSpam = await fetch(`${burstUrl}/api/feedback`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
            body: JSON.stringify({ rating: 5 }),
          });
          assert.equal(rejectedSpam.status, 429, `${cfg.label}: spam request ${i} should be 429`);
        }

        // Another IP must still succeed using the 2nd global burst slot
        const otherIpRes = await fetch(`${burstUrl}/api/feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.11' },
          body: JSON.stringify({ rating: 5 }),
        });
        assert.equal(otherIpRes.status, 201, `${cfg.label}: other IP should still succeed`);

        // A third IP now hits the global burst cap (2/2 consumed by valid per-IP requests)
        const thirdIpRes = await fetch(`${burstUrl}/api/feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.12' },
          body: JSON.stringify({ rating: 5 }),
        });
        assert.equal(thirdIpRes.status, 429, `${cfg.label}: 3rd IP should hit globalBurstMax`);
      } finally {
        await new Promise((resolve) => burstServer.close(resolve));
        await fs.rm(burstTmp, { recursive: true, force: true });
      }
    }
  });
});
