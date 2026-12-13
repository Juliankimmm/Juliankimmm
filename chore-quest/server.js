#!/usr/bin/env node
/*
 * Chore Quest server — zero dependencies, just Node 18+.
 *   node server.js            (port 3000)
 *   PORT=8080 node server.js
 *
 * Serves the app and keeps ONE shared copy of the family's data in data/db.json,
 * so the TV, a tablet and parents' phones all see the same board.
 *
 * Parent sign-in: the passcode is checked HERE (stored hashed in data/auth.json) and parent
 * actions need a session token, so kids' screens can't approve anything. Phones can stay
 * signed in ("remember this device"), and every change is pushed live to all screens.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const Logic = require('./public/logic.js');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const AUTH_FILE = path.join(DATA_DIR, 'auth.json');
const MAX_BODY = 5 * 1024 * 1024;
const SHORT_SESSION_MS = 15 * 60 * 1000;          // shared screens: signed out after 15 idle minutes
const LONG_SESSION_MS = 365 * 24 * 60 * 60 * 1000; // "keep me signed in" on a parent's own phone

// Actions only a signed-in parent may perform.
const PARENT_ACTIONS = new Set([
  'approve', 'approveAll', 'reject', 'approveRedemption', 'fulfillRedemption', 'rejectRedemption',
  'adjust', 'upsertKid', 'deleteKid', 'upsertChore', 'deleteChore', 'upsertReward', 'deleteReward',
  'upsertGoal', 'deleteGoal', 'updateSettings', 'replaceState',
]);

// ---------- storage ----------
function writeJson(file, obj) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file); // atomic: a power cut never leaves a half-written file
}
function loadState() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') {
      const bad = DB_FILE + '.broken-' + Date.now();
      console.error(`Could not read ${DB_FILE} (${err.message}); keeping it as ${bad} and starting fresh.`);
      try { fs.renameSync(DB_FILE, bad); } catch (_) { /* ignore */ }
    }
    return Logic.defaultState();
  }
}
let state = Logic.migrate(loadState());

// ---------- parent passcode + sessions ----------
const hashPin = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString('hex');
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
function makeAuth(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: hashPin(pin, salt), pinLength: String(pin).length, isDefault: String(pin) === '1234', sessions: [] };
}
let auth;
try { auth = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8')); } catch (_) { auth = null; }
if (!auth) auth = makeAuth(state.settings.parentPin || '1234'); // first run, or upgrading an older install
syncPinInfo();
function syncPinInfo() {
  // The passcode itself never goes to browsers; they only learn its length (for the dots) and whether it's the default.
  delete state.settings.parentPin;
  state.settings.pinLength = auth.pinLength;
  state.settings.pinIsDefault = auth.isDefault;
}
function checkPin(pin) {
  const a = Buffer.from(hashPin(pin, auth.salt), 'hex');
  const b = Buffer.from(auth.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function pruneSessions() {
  const now = Date.now();
  auth.sessions = auth.sessions.filter(s => now - s.lastSeen < (s.remember ? LONG_SESSION_MS : SHORT_SESSION_MS));
}
function sessionFor(req) {
  const m = /^Bearer\s+([a-f0-9]{64})$/i.exec(req.headers.authorization || '');
  if (!m) return null;
  pruneSessions();
  const s = auth.sessions.find(x => x.tokenHash === sha256(m[1]));
  if (!s) return null;
  const now = Date.now();
  if (now - s.lastSeen > 60 * 1000) { s.lastSeen = now; saveAuthSoon(); } // sliding expiry, written at most once a minute
  else s.lastSeen = now;
  return s;
}
let authTimer = null;
function saveAuthSoon() { clearTimeout(authTimer); authTimer = setTimeout(() => writeJson(AUTH_FILE, auth), 500); }

// Slow down passcode guessing: 5 wrong tries from one address → wait a minute.
const failures = new Map();
function tooManyTries(ip) { const f = failures.get(ip); return f && f.count >= 5 && Date.now() < f.until; }
function noteFailure(ip) {
  const f = failures.get(ip) || { count: 0, until: 0 };
  if (Date.now() > f.until && f.count >= 5) f.count = 0;
  f.count++; f.until = Date.now() + 60 * 1000;
  failures.set(ip, f);
}

function save() { writeJson(DB_FILE, state); }
save();
writeJson(AUTH_FILE, auth);

// Daily backup (keeps the last 14) — cheap insurance.
function backup() {
  const dir = path.join(DATA_DIR, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `db-${Logic.ymd(new Date())}.json`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(state));
  const old = fs.readdirSync(dir).filter(f => f.startsWith('db-')).sort().slice(0, -14);
  old.forEach(f => fs.unlinkSync(path.join(dir, f)));
}
backup();
setInterval(backup, 60 * 60 * 1000).unref();

// ---------- live updates (Server-Sent Events) ----------
const listeners = new Set();
function broadcast(event) {
  const msg = `data: ${JSON.stringify(Object.assign({ version: state.version }, event))}\n\n`;
  for (const res of listeners) res.write(msg);
}
setInterval(() => { for (const res of listeners) res.write(': keep-alive\n\n'); }, 25000).unref();

// ---------- http helpers ----------
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};
function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('Body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}
function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}
const clientIp = req => req.socket.remoteAddress || '?';

// ---------- routes ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  const p = url.pathname;
  try {
    if (p === '/api/health') return sendJson(res, 200, { ok: true, version: state.version });

    if (p === '/api/events' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(`retry: 3000\ndata: ${JSON.stringify({ version: state.version })}\n\n`);
      listeners.add(res);
      req.on('close', () => listeners.delete(res));
      return;
    }

    if (p === '/api/state' && req.method === 'GET') {
      const parent = !!sessionFor(req);
      // cheap polling: clients send the version they have; 204 if nothing changed
      if (url.searchParams.get('v') === String(state.version)) { res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end(); }
      return sendJson(res, 200, { state, parent });
    }

    if (p === '/api/login' && req.method === 'POST') {
      const ip = clientIp(req);
      if (tooManyTries(ip)) return sendJson(res, 429, { error: 'Too many tries. Wait a minute and try again.' });
      const body = await readBody(req);
      if (!checkPin(body.pin || '')) { noteFailure(ip); return sendJson(res, 401, { error: 'Wrong passcode.' }); }
      failures.delete(ip);
      const token = crypto.randomBytes(32).toString('hex');
      pruneSessions();
      const now = Date.now();
      auth.sessions.push({
        id: crypto.randomBytes(6).toString('hex'), tokenHash: sha256(token),
        name: String(body.device || 'Browser').slice(0, 40), remember: !!body.remember, created: now, lastSeen: now,
      });
      writeJson(AUTH_FILE, auth);
      return sendJson(res, 200, { token, remember: !!body.remember });
    }

    if (p === '/api/logout' && req.method === 'POST') {
      const s = sessionFor(req);
      if (s) { auth.sessions = auth.sessions.filter(x => x !== s); writeJson(AUTH_FILE, auth); }
      return sendJson(res, 200, { ok: true });
    }

    if (p === '/api/sessions' && req.method === 'GET') {
      const s = sessionFor(req);
      if (!s) return sendJson(res, 401, { error: 'Parents only.' });
      return sendJson(res, 200, { sessions: auth.sessions.map(x => ({ id: x.id, name: x.name, remember: x.remember, created: x.created, lastSeen: x.lastSeen, current: x === s })) });
    }

    if (p === '/api/sessions/revoke' && req.method === 'POST') {
      const s = sessionFor(req);
      if (!s) return sendJson(res, 401, { error: 'Parents only.' });
      const body = await readBody(req);
      auth.sessions = auth.sessions.filter(x => body.all ? x === s : x.id !== body.id);
      writeJson(AUTH_FILE, auth);
      return sendJson(res, 200, { ok: true });
    }

    if (p === '/api/action' && req.method === 'POST') {
      const action = await readBody(req);
      const session = sessionFor(req);
      const payload = action.payload = action.payload || {};
      if (PARENT_ACTIONS.has(action.type) && !session) {
        return sendJson(res, 401, { error: 'That needs a parent. Enter the passcode in Parents.', parent: false, state });
      }
      if (!session) payload.asParent = false; // kids' check-offs always wait for approval
      let newPin = null;
      if (action.type === 'updateSettings' && payload.settings && payload.settings.parentPin !== undefined) {
        newPin = String(payload.settings.parentPin);
        if (!/^\d{4,8}$/.test(newPin)) return sendJson(res, 400, { error: 'Passcode must be 4 to 8 digits.', state, parent: true });
        delete payload.settings.parentPin;
      }
      const draft = JSON.parse(JSON.stringify(state)); // apply to a copy; only commit on success
      try {
        const result = Logic.applyAction(draft, action);
        state = draft;
        if (newPin) {
          const sessions = auth.sessions;
          auth = makeAuth(newPin);
          auth.sessions = sessions; // changing the passcode keeps everyone signed in
          writeJson(AUTH_FILE, auth);
        }
        syncPinInfo(); // also strips a passcode that came in with a restored backup
        save();
        const origin = String(req.headers['x-client-id'] || '').slice(0, 40);
        broadcast({ type: action.type, origin, entry: result && result.entry, fullClear: result && result.fullClear, redemption: result && result.redemption });
        return sendJson(res, 200, { result, state, parent: !!session });
      } catch (e) {
        if (e instanceof Logic.GameError) return sendJson(res, 400, { error: e.message, state, parent: !!session });
        throw e;
      }
    }

    if (req.method === 'GET') return serveStatic(req, res, p);
    res.writeHead(405); res.end();
  } catch (err) {
    console.error(err);
    sendJson(res, 500, { error: 'Something went wrong on the server.' });
  }
});

server.listen(PORT, HOST, () => {
  const ips = Object.values(os.networkInterfaces()).flat()
    .filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
  console.log('\n  Chore Quest is running\n');
  console.log(`      On this computer:        http://localhost:${PORT}`);
  ips.forEach(ip => console.log(`      On phones / TV / tablet: http://${ip}:${PORT}`));
  console.log(`\n      Data folder: ${DATA_DIR}\n`);
});
