import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_TAGS = new Set([
  'deadlines',
  'panopto',
  'google_tasks',
  'calendar',
  'local_sync',
  'sync_speed',
  'themes_ux',
  'bug_idea',
]);

const ALLOWED_BROWSERS = new Set(['', 'chrome', 'firefox', 'not_installed']);
const MAX_BODY_BYTES = 8192;
const MAX_COMMENT_CHARS = 1500;
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function sanitizeText(str, maxLen) {
  return str.replace(CONTROL_CHARS_RE, ' ').trim().slice(0, maxLen);
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function resolveTrustProxy(value) {
  const raw = value ?? process.env.TRUST_PROXY ?? false;
  if (raw === 'cloudflare' || raw === 'nginx') return raw;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'cloudflare' || normalized === 'nginx') return normalized;
  }
  return false;
}

function getClientIp(req, trustProxy = false) {
  if (trustProxy === 'cloudflare') {
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) {
      return cfIp.trim().slice(0, 64);
    }
  } else if (trustProxy === 'nginx') {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      const hops = xff
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
      if (hops.length > 0) {
        return hops[hops.length - 1].slice(0, 64);
      }
    }
    const realIp = req.headers['x-real-ip'];
    if (typeof realIp === 'string' && realIp.trim()) {
      return realIp.trim().slice(0, 64);
    }
  }
  return req.socket?.remoteAddress || 'unknown';
}

async function readJsonBody(req) {
  const contentLength = Number(req.headers['content-length']);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    const err = new Error('Payload too large');
    err.statusCode = 413;
    throw err;
  }

  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_BODY_BYTES) {
      const err = new Error('Payload too large');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) {
    const err = new Error('Empty request body');
    err.statusCode = 400;
    throw err;
  }

  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON payload');
    err.statusCode = 400;
    throw err;
  }
}

export function createFeedbackServer(options = {}) {
  const dataDir = options.dataDir || process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  const feedbackFile = path.join(dataDir, 'feedback.jsonl');
  const adminToken = options.adminToken ?? process.env.FEEDBACK_ADMIN_TOKEN ?? '';
  const rateLimitMax = options.rateLimitMax ?? Number(process.env.FEEDBACK_RATE_LIMIT_MAX ?? 5);
  const rateLimitWindowMs =
    options.rateLimitWindowMs ?? Number(process.env.FEEDBACK_RATE_LIMIT_WINDOW_MS ?? 10 * 60 * 1000);
  const ipCooldownMs = options.ipCooldownMs ?? Number(process.env.FEEDBACK_IP_COOLDOWN_MS ?? 10_000);
  const globalCooldownMs =
    options.globalCooldownMs ?? Number(process.env.FEEDBACK_GLOBAL_COOLDOWN_MS ?? 1000);
  const globalBurstMax =
    options.globalBurstMax ?? Number(process.env.FEEDBACK_GLOBAL_BURST_MAX ?? 20);
  const globalBurstWindowMs =
    options.globalBurstWindowMs ?? Number(process.env.FEEDBACK_GLOBAL_BURST_WINDOW_MS ?? 10_000);
  const duplicateWindowMs =
    options.duplicateWindowMs ?? Number(process.env.FEEDBACK_DUPLICATE_WINDOW_MS ?? 5 * 60 * 1000);
  const maxStorageBytes =
    options.maxStorageBytes ?? Number(process.env.FEEDBACK_MAX_STORAGE_BYTES ?? 20 * 1024 * 1024);
  const trustProxy = resolveTrustProxy(options.trustProxy);
  const maxTrackedIps = Math.max(
    1,
    options.maxTrackedIps ?? Number(process.env.FEEDBACK_MAX_TRACKED_IPS ?? 5000)
  );
  const listRateLimitMax =
    options.listRateLimitMax ?? Number(process.env.FEEDBACK_LIST_RATE_LIMIT_MAX ?? 60);
  const listRateLimitWindowMs =
    options.listRateLimitWindowMs ?? Number(process.env.FEEDBACK_LIST_RATE_LIMIT_WINDOW_MS ?? 60_000);
  const maxPendingWrites = options.maxPendingWrites ?? 20;
  const allowedOrigins = new Set(
    options.allowedOrigins ??
      (process.env.FEEDBACK_ALLOWED_ORIGINS
        ? process.env.FEEDBACK_ALLOWED_ORIGINS.split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [])
  );

  const ipTimestamps = new Map();
  const authFailureTimestamps = new Map();
  const recentPayloadHashes = new Map();
  let globalRequestTimestamps = [];
  let listRequestTimestamps = [];
  let lastAcceptedGlobalAt = 0;
  let pendingWrites = 0;
  let writeChain = Promise.resolve();

  function pruneOldMapEntries(map, cutoff) {
    if (map.size <= maxTrackedIps) return;
    for (const [key, list] of map.entries()) {
      if (list.every((ts) => ts <= cutoff)) {
        map.delete(key);
      }
    }
    while (map.size > maxTrackedIps) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
  }

  function setIpMapEntry(map, key, list, cutoff) {
    map.delete(key);
    if (list.length > 0) {
      map.set(key, list);
      pruneOldMapEntries(map, cutoff);
    }
  }

  function checkListRateLimit(now = Date.now()) {
    if (listRateLimitMax <= 0 || listRateLimitWindowMs <= 0) {
      return { limited: false, retryAfterSec: 0 };
    }
    const cutoff = now - listRateLimitWindowMs;
    listRequestTimestamps = listRequestTimestamps.filter((ts) => ts > cutoff);
    if (listRequestTimestamps.length >= listRateLimitMax) {
      const oldestTs = listRequestTimestamps[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldestTs + listRateLimitWindowMs - now) / 1000));
      return { limited: true, retryAfterSec };
    }
    listRequestTimestamps.push(now);
    return { limited: false, retryAfterSec: 0 };
  }

  function checkIpAndBurstLimits(ip, now = Date.now()) {
    const cutoff = now - rateLimitWindowMs;
    const recent = (ipTimestamps.get(ip) || []).filter((ts) => ts > cutoff);
    const lastForIp = recent.length > 0 ? recent[recent.length - 1] : 0;

    if (ipCooldownMs > 0 && lastForIp && now - lastForIp < ipCooldownMs) {
      setIpMapEntry(ipTimestamps, ip, recent, cutoff);
      return {
        limited: true,
        retryAfterSec: Math.max(1, Math.ceil((ipCooldownMs - (now - lastForIp)) / 1000)),
      };
    }

    if (recent.length >= rateLimitMax) {
      setIpMapEntry(ipTimestamps, ip, recent, cutoff);
      return { limited: true, retryAfterSec: 60 };
    }

    if (globalBurstMax > 0 && globalBurstWindowMs > 0) {
      const burstCutoff = now - globalBurstWindowMs;
      globalRequestTimestamps = globalRequestTimestamps.filter((ts) => ts > burstCutoff);
      if (globalRequestTimestamps.length >= globalBurstMax) {
        setIpMapEntry(ipTimestamps, ip, recent, cutoff);
        return { limited: true, retryAfterSec: Math.max(1, Math.ceil(globalBurstWindowMs / 1000)) };
      }
      globalRequestTimestamps.push(now);
    }

    recent.push(now);
    setIpMapEntry(ipTimestamps, ip, recent, cutoff);
    return { limited: false, retryAfterSec: 0 };
  }

  function isDuplicatePayload(entry, now = Date.now()) {
    if (duplicateWindowMs <= 0 || !entry.comment) return false;
    const digest = crypto
      .createHash('sha256')
      .update(`${entry.rating}|${entry.tags.join(',')}|${entry.browser}|${entry.comment.toLowerCase()}`)
      .digest('hex');

    const cutoff = now - duplicateWindowMs;
    for (const [key, ts] of recentPayloadHashes.entries()) {
      if (ts <= cutoff) recentPayloadHashes.delete(key);
    }

    const prev = recentPayloadHashes.get(digest);
    if (prev && prev > cutoff) {
      return true;
    }
    recentPayloadHashes.set(digest, now);
    if (recentPayloadHashes.size > 2000) {
      const oldestKey = recentPayloadHashes.keys().next().value;
      if (oldestKey) recentPayloadHashes.delete(oldestKey);
    }
    return false;
  }

  function isAdminAuthRateLimited(ip, now = Date.now()) {
    const cutoff = now - 5 * 60 * 1000;
    const recent = (authFailureTimestamps.get(ip) || []).filter((ts) => ts > cutoff);
    setIpMapEntry(authFailureTimestamps, ip, recent, cutoff);
    return recent.length >= 10;
  }

  function recordAdminAuthFailure(ip, now = Date.now()) {
    const cutoff = now - 5 * 60 * 1000;
    const recent = (authFailureTimestamps.get(ip) || []).filter((ts) => ts > cutoff);
    recent.push(now);
    setIpMapEntry(authFailureTimestamps, ip, recent, cutoff);
  }

  async function appendFeedbackEntry(entry) {
    pendingWrites += 1;
    const next = writeChain.then(async () => {
      await fs.mkdir(dataDir, { recursive: true });
      const stat = await fs.stat(feedbackFile).catch((err) => {
        if (err?.code === 'ENOENT') return null;
        throw err;
      });
      if (stat && maxStorageBytes > 0 && stat.size >= maxStorageBytes) {
        const err = new Error('Feedback storage quota reached');
        err.statusCode = 507;
        throw err;
      }
      await fs.appendFile(feedbackFile, `${JSON.stringify(entry)}\n`, 'utf8');
    });
    writeChain = next.catch(() => {});
    try {
      return await next;
    } finally {
      pendingWrites = Math.max(0, pendingWrites - 1);
    }
  }

  const server = http.createServer(async (req, res) => {
    let reqUrl;
    try {
      reqUrl = new URL(req.url || '/', 'http://localhost');
    } catch {
      return sendJson(res, 400, { error: 'Malformed request URL' });
    }
    const pathname = reqUrl.pathname;
    const method = (req.method || 'GET').toUpperCase();

    if (method === 'GET' && pathname === '/api/feedback/health') {
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'GET' && pathname === '/api/feedback/list') {
      if (!adminToken) {
        return sendJson(res, 404, { error: 'Not found' });
      }
      const listLimit = checkListRateLimit();
      if (listLimit.limited) {
        return sendJson(
          res,
          429,
          { error: 'Too many requests' },
          { 'Retry-After': String(listLimit.retryAfterSec) }
        );
      }
      const ip = getClientIp(req, trustProxy);
      if (isAdminAuthRateLimited(ip)) {
        return sendJson(res, 429, { error: 'Too many failed attempts' }, { 'Retry-After': '300' });
      }
      const authHeader = req.headers.authorization || '';
      const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
      const expectedBuf = Buffer.from(adminToken, 'utf8');
      const providedBuf = Buffer.from(provided, 'utf8');
      if (
        expectedBuf.length !== providedBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, providedBuf)
      ) {
        recordAdminAuthFailure(ip);
        return sendJson(res, 401, { error: 'Unauthorized' });
      }
      try {
        const raw = await fs.readFile(feedbackFile, 'utf8').catch((err) => {
          if (err?.code === 'ENOENT') return '';
          throw err;
        });
        const entries = [];
        for (const rawLine of raw.split('\n')) {
          const line = rawLine.trim();
          if (!line) continue;
          try {
            entries.push(JSON.parse(line));
          } catch (parseErr) {
            console.warn(
              '[feedback-server] Skipping malformed feedback line:',
              parseErr?.message || parseErr
            );
          }
        }
        return sendJson(res, 200, { count: entries.length, entries });
      } catch (err) {
        console.error('[feedback-server] Failed reading entries:', err);
        return sendJson(res, 500, { error: 'Internal server error' });
      }
    }

    if (method === 'POST' && pathname === '/api/feedback') {
      if (allowedOrigins.size > 0 && typeof req.headers.origin === 'string' && req.headers.origin) {
        if (!allowedOrigins.has(req.headers.origin)) {
          return sendJson(res, 403, { error: 'Origin not allowed' });
        }
      }

      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      if (!contentType.includes('application/json')) {
        return sendJson(res, 415, { error: 'Expected application/json' });
      }

      const ip = getClientIp(req, trustProxy);
      const limitCheck = checkIpAndBurstLimits(ip);
      if (limitCheck.limited) {
        return sendJson(
          res,
          429,
          { error: 'Too many submissions. Please try again later.' },
          { 'Retry-After': String(limitCheck.retryAfterSec) }
        );
      }

      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, err?.statusCode || 400, { error: err?.message || 'Bad request' });
      }

      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return sendJson(res, 400, { error: 'JSON object required' });
      }

      // Honeypot trigger: return 200 silently without saving spam
      if (typeof body.website === 'string' && body.website.trim().length > 0) {
        return sendJson(res, 200, { ok: true });
      }

      const rating = Number(body.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return sendJson(res, 400, { error: 'rating must be an integer between 1 and 5' });
      }

      const rawTags = Array.isArray(body.tags) ? body.tags.slice(0, 16) : [];
      const tags = [];
      for (const tag of rawTags) {
        if (typeof tag === 'string' && ALLOWED_TAGS.has(tag) && !tags.includes(tag)) {
          tags.push(tag);
        }
      }

      const browser = typeof body.browser === 'string' ? body.browser.trim() : '';
      if (!ALLOWED_BROWSERS.has(browser)) {
        return sendJson(res, 400, { error: 'Invalid browser value' });
      }

      const comment =
        typeof body.comment === 'string' ? sanitizeText(body.comment, MAX_COMMENT_CHARS) : '';
      const lang = body.lang === 'he' ? 'he' : 'en';
      const userAgent =
        typeof req.headers['user-agent'] === 'string'
          ? sanitizeText(req.headers['user-agent'], 300)
          : '';

      if (pendingWrites >= maxPendingWrites) {
        return sendJson(
          res,
          503,
          { error: 'Server is busy, please try again shortly.' },
          { 'Retry-After': '5' }
        );
      }

      const now = Date.now();
      if (globalCooldownMs > 0 && lastAcceptedGlobalAt && now - lastAcceptedGlobalAt < globalCooldownMs) {
        const waitSec = Math.max(1, Math.ceil((globalCooldownMs - (now - lastAcceptedGlobalAt)) / 1000));
        return sendJson(
          res,
          429,
          { error: 'Please wait a moment before submitting.' },
          { 'Retry-After': String(waitSec) }
        );
      }

      const entry = {
        id: crypto.randomUUID(),
        receivedAt: new Date(now).toISOString(),
        rating,
        tags,
        browser,
        comment,
        lang,
        userAgent,
      };

      if (isDuplicatePayload(entry, now)) {
        return sendJson(
          res,
          429,
          { error: 'Duplicate submission ignored.' },
          { 'Retry-After': '60' }
        );
      }

      // Reserve global slot synchronously before awaiting disk I/O to block concurrent sub-second bursts
      lastAcceptedGlobalAt = now;

      try {
        await appendFeedbackEntry(entry);
        return sendJson(res, 201, { ok: true, id: entry.id });
      } catch (err) {
        if (err?.statusCode === 507) {
          return sendJson(res, 507, { error: 'Feedback storage full' });
        }
        console.error('[feedback-server] Failed saving feedback:', err);
        return sendJson(res, 500, { error: 'Failed to store feedback' });
      }
    }

    return sendJson(res, 404, { error: 'Not found' });
  });

  server.requestTimeout = 5000;
  server.headersTimeout = 3000;
  server.keepAliveTimeout = 2000;
  return server;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const host = process.env.HOST || '0.0.0.0';
  const port = Number(process.env.PORT || 3080);
  const server = createFeedbackServer();
  server.listen(port, host, () => {
    console.log(`[noodle-feedback] Listening on http://${host}:${port}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
