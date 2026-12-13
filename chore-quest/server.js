#!/usr/bin/env node
/*
 * Chore Quest server — zero dependencies, just Node 18+.
 *   node server.js            (port 3000)
 *   PORT=8080 node server.js
 *
 * Serves the app and keeps ONE shared copy of the family's data in data/db.json,
 * so the TV, a tablet and parents' phones all see the same board.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const Logic = require('./public/logic.js');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const MAX_BODY = 5 * 1024 * 1024;

// ---------- storage ----------
function load() {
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
function save(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, DB_FILE); // atomic: a power cut never leaves a half-written file
}
let state = load();
save(state);

// Daily backup (keeps the last 14) — cheap insurance on an SD card.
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

// ---------- routes ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  try {
    if (url.pathname === '/api/health') return sendJson(res, 200, { ok: true, version: state.version });

    if (url.pathname === '/api/state' && req.method === 'GET') {
      // cheap polling: clients send the version they have; we answer 204 if nothing changed
      if (url.searchParams.get('v') === String(state.version)) { res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end(); }
      return sendJson(res, 200, { state });
    }

    if (url.pathname === '/api/action' && req.method === 'POST') {
      const action = await readBody(req);
      const draft = JSON.parse(JSON.stringify(state)); // apply to a copy; only commit on success
      try {
        const result = Logic.applyAction(draft, action);
        state = draft;
        save(state);
        return sendJson(res, 200, { result, state });
      } catch (e) {
        if (e instanceof Logic.GameError) return sendJson(res, 400, { error: e.message, state });
        throw e;
      }
    }

    if (req.method === 'GET') return serveStatic(req, res, url.pathname);
    res.writeHead(405); res.end();
  } catch (err) {
    console.error(err);
    sendJson(res, 500, { error: 'Something went wrong on the server.' });
  }
});

server.listen(PORT, HOST, () => {
  const ips = Object.values(os.networkInterfaces()).flat()
    .filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
  console.log('\n  🏆  Chore Quest is running!\n');
  console.log(`      On this computer:   http://localhost:${PORT}`);
  ips.forEach(ip => console.log(`      On TV / tablet:     http://${ip}:${PORT}`));
  console.log(`\n      Data file: ${DB_FILE}\n`);
});
