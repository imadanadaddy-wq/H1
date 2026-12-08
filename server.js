// V1 League dashboard server: serves the static site and a small JSON data API.
// Data lives in DATA_DIR (a Railway volume in production) and is seeded from ./seed on first boot.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, 'data');
const API_TOKEN = process.env.API_TOKEN || '';
const PUBLIC_DIR = path.join(__dirname, 'public');
const SEED_DIR = path.join(__dirname, 'seed');
const COLLECTIONS = ['leagues', 'entries', 'cars', 'components', 'schedule'];
const MAX_BODY = 5 * 1024 * 1024;

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };

function seed() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  for (const c of COLLECTIONS) {
    const target = path.join(DATA_DIR, c + '.json');
    if (!fs.existsSync(target)) fs.copyFileSync(path.join(SEED_DIR, c + '.json'), target);
  }
}

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function authorized(req) {
  if (!API_TOKEN) return false;
  const got = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(got), b = Buffer.from(API_TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleApi(req, res, name) {
  if (!COLLECTIONS.includes(name)) return send(res, 404, { error: 'unknown collection' });
  const file = path.join(DATA_DIR, name + '.json');
  if (req.method === 'GET') {
    return fs.readFile(file, (err, buf) => err ? send(res, 500, { error: 'read failed' }) : send(res, 200, buf));
  }
  if (req.method === 'PUT') {
    if (!authorized(req)) return send(res, 401, { error: 'unauthorized' });
    let rows;
    try { rows = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: 'invalid JSON' }); }
    if (!Array.isArray(rows)) return send(res, 400, { error: 'body must be a JSON array of rows' });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(rows));
    fs.renameSync(tmp, file);
    return send(res, 200, { ok: true, rows: rows.length });
  }
  res.setHeader('Allow', 'GET, PUT');
  return send(res, 405, { error: 'method not allowed' });
}

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'forbidden', 'text/plain');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'not found', 'text/plain');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'public, max-age=300' });
    res.end(buf);
  });
}

seed();
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/health') return send(res, 200, { ok: true });
  const m = url.pathname.match(/^\/api\/([a-z]+)$/);
  if (m) return handleApi(req, res, m[1]).catch(() => send(res, 500, { error: 'server error' }));
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed', 'text/plain');
  return serveStatic(req, res, url.pathname);
}).listen(PORT, () => console.log(`V1 league dashboard on :${PORT}, data in ${DATA_DIR}`));
