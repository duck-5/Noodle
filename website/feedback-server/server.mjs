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

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function getClientIp(req) {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) {
    return cfIp.trim();
  }
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

async function readJsonBody(req) {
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
  const rateLimitMax = options.rateLimitMax ?? Number(process.env.FEEDBACK_RATE_LIMIT_MAX || 5);
  const rateLimitWindowMs =
    options.rateLimitWindowMs ?? Number(process.env.FEEDBACK_RATE_LIMIT_WINDOW_MS || 10 * 60 * 1000);

  const ipTimestamps = new Map();
  let writeChain = Promise.resolve();

  function isRateLimited(ip, now = Date.now()) {
    const cutoff = now - rateLimitWindowMs;
    const recent = (ipTimestamps.get(ip) || []).filter((ts) => ts > cutoff);
    if (recent.length >= rateLimitMax) {
      ipTimestamps.set(ip, recent);
      return true;
    }
    recent.push(now);
    ipTimestamps.set(ip, recent);
    if (ipTimestamps.size > 5000) {
      for (const [key, list] of ipTimestamps.entries()) {
        if (list.every((ts) => ts <= cutoff)) {
          ipTimestamps.delete(key);
        }
      }
    }
    return false;
  }

  async function appendFeedbackEntry(entry) {
    writeChain = writeChain.then(async () => {
      await fs.mkdir(dataDir, { recursive: true });
      await fs.appendFile(feedbackFile, `${JSON.stringify(entry)}\n`, 'utf8');
    });
    return writeChain;
  }

  return http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const pathname = reqUrl.pathname;
    const method = (req.method || 'GET').toUpperCase();

    if (method === 'GET' && pathname === '/api/feedback/health') {
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'GET' && pathname === '/api/feedback/list') {
      if (!adminToken) {
        return sendJson(res, 404, { error: 'Not found' });
      }
      const authHeader = req.headers.authorization || '';
      const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
      const expectedBuf = Buffer.from(adminToken, 'utf8');
      const providedBuf = Buffer.from(provided, 'utf8');
      if (
        expectedBuf.length !== providedBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, providedBuf)
      ) {
        return sendJson(res, 401, { error: 'Unauthorized' });
      }
      try {
        const raw = await fs.readFile(feedbackFile, 'utf8').catch((err) => {
          if (err?.code === 'ENOENT') return '';
          throw err;
        });
        const entries = raw
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => JSON.parse(line));
        return sendJson(res, 200, { count: entries.length, entries });
      } catch (err) {
        console.error('[feedback-server] Failed reading entries:', err);
        return sendJson(res, 500, { error: 'Internal server error' });
      }
    }

    if (method === 'POST' && pathname === '/api/feedback') {
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      if (!contentType.includes('application/json')) {
        return sendJson(res, 415, { error: 'Expected application/json' });
      }

      const ip = getClientIp(req);
      if (isRateLimited(ip)) {
        return sendJson(res, 429, { error: 'Too many submissions. Please try again later.' });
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

      const rawTags = Array.isArray(body.tags) ? body.tags : [];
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
        typeof body.comment === 'string' ? body.comment.trim().slice(0, MAX_COMMENT_CHARS) : '';
      const lang = body.lang === 'he' ? 'he' : 'en';
      const userAgent =
        typeof req.headers['user-agent'] === 'string'
          ? req.headers['user-agent'].slice(0, 300)
          : '';

      const entry = {
        id: crypto.randomUUID(),
        receivedAt: new Date().toISOString(),
        rating,
        tags,
        browser,
        comment,
        lang,
        userAgent,
      };

      try {
        await appendFeedbackEntry(entry);
        return sendJson(res, 201, { ok: true, id: entry.id });
      } catch (err) {
        console.error('[feedback-server] Failed saving feedback:', err);
        return sendJson(res, 500, { error: 'Failed to store feedback' });
      }
    }

    return sendJson(res, 404, { error: 'Not found' });
  });
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const host = process.env.HOST || '0.0.0.0';
  const port = Number(process.env.PORT || 3080);
  const server = createFeedbackServer();
  server.listen(port, host, () => {
    console.log(`[noodle-feedback] Listening on http://${host}:${port}`);
  });
}
