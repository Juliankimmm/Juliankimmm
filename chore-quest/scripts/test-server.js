#!/usr/bin/env node
/* Server API tests: parent sign-in, permissions, live updates. Run with: npm test */
'use strict';
const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const PORT = 3900 + Math.floor(Math.random() * 90);
const B = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'chorequest-test-'));
const today = require('../public/logic.js').ymd(new Date());

const call = async (p, { body, token, client } = {}) => {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (client) headers['X-Client-Id'] = client;
  const r = await fetch(B + p, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, data: text ? JSON.parse(text) : null };
};
const act = (type, payload, opts) => call('/api/action', Object.assign({ body: { type, payload } }, opts));

// Collect live-update events from /api/events.
function listen() {
  const events = [];
  const req = http.get(B + '/api/events', res => {
    let buf = '';
    res.on('data', c => {
      buf += c;
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const line = block.split('\n').find(l => l.startsWith('data: '));
        if (line) events.push(JSON.parse(line.slice(6)));
      }
    });
  });
  return { events, close: () => req.destroy() };
}
const wait = ms => new Promise(r => setTimeout(r, ms));

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

(async () => {
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: Object.assign({}, process.env, { PORT, HOST: '127.0.0.1', DATA_DIR: DATA }), stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/api/health'); break; } catch (_) { await wait(100); } }
  let token = '';

  try {
    await test('the passcode never reaches browsers', async () => {
      const { data } = await call('/api/state');
      assert.strictEqual(data.parent, false);
      assert.ok(!('parentPin' in data.state.settings));
      assert.strictEqual(data.state.settings.pinLength, 4);
      assert.strictEqual(data.state.settings.pinIsDefault, true);
      assert.ok(!fs.readFileSync(path.join(DATA, 'db.json'), 'utf8').includes('parentPin'));
      assert.ok(!fs.readFileSync(path.join(DATA, 'auth.json'), 'utf8').includes('"1234"'));
    });

    await test('parent actions need a signed-in parent', async () => {
      const r = await act('upsertReward', { reward: { title: 'Sneaky', cost: 1 } });
      assert.strictEqual(r.status, 401);
      const r2 = await act('approveAll', {}, { token: 'f'.repeat(64) });
      assert.strictEqual(r2.status, 401);
    });

    await test('a wrong passcode is refused; the right one gives a token', async () => {
      assert.strictEqual((await call('/api/login', { body: { pin: '9999' } })).status, 401);
      const r = await call('/api/login', { body: { pin: '1234', remember: true, device: 'iPhone' } });
      assert.strictEqual(r.status, 200);
      assert.match(r.data.token, /^[a-f0-9]{64}$/);
      token = r.data.token;
      assert.strictEqual((await call('/api/state', { token })).data.parent, true);
      assert.ok(!fs.readFileSync(path.join(DATA, 'auth.json'), 'utf8').includes(token)); // only a hash is stored
    });

    await test('kids\' check-offs wait for approval even if they claim to be a parent', async () => {
      const r = await act('complete', { choreId: 'ch_bed', kidId: 'kid_a', date: today, asParent: true }); // daily chore in the sample data
      assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      assert.strictEqual(r.data.result.entry.status, 'pending');
      const ok = await act('approve', { entryId: r.data.result.entry.id }, { token });
      assert.strictEqual(ok.status, 200);
    });

    await test('every change is pushed live, tagged with the device it came from', async () => {
      const l = listen();
      await wait(300);
      const r = await act('upsertGoal', { goal: { title: 'Zoo trip', icon: 'ticket', target: 500, period: 'once' } }, { token, client: 'phone-1' });
      assert.strictEqual(r.status, 200);
      await wait(300);
      l.close();
      const e = l.events.find(x => x.type === 'upsertGoal');
      assert.ok(e, 'no event received');
      assert.strictEqual(e.origin, 'phone-1');
      assert.strictEqual(e.version, r.data.state.version);
    });

    await test('changing the passcode keeps signed-in phones signed in', async () => {
      const r = await act('updateSettings', { settings: { parentPin: '24680' } }, { token });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.state.settings.pinLength, 5);
      assert.strictEqual(r.data.state.settings.pinIsDefault, false);
      assert.strictEqual((await call('/api/sessions', { token })).status, 200);
      assert.strictEqual((await call('/api/login', { body: { pin: '1234' } })).status, 401);
      assert.strictEqual((await call('/api/login', { body: { pin: '24680' } })).status, 200);
      const bad = await act('updateSettings', { settings: { parentPin: '12' } }, { token });
      assert.strictEqual(bad.status, 400);
    });

    await test('devices can be listed and signed out', async () => {
      const list = (await call('/api/sessions', { token })).data.sessions;
      assert.strictEqual(list.length, 2);
      const other = list.find(s => !s.current);
      await call('/api/sessions/revoke', { body: { id: other.id }, token });
      assert.strictEqual((await call('/api/sessions', { token })).data.sessions.length, 1);
      await call('/api/logout', { body: {}, token });
      assert.strictEqual((await call('/api/sessions', { token })).status, 401);
    });

    await test('passcode guessing is slowed down', async () => {
      const codes = [];
      for (let i = 0; i < 6; i++) codes.push((await call('/api/login', { body: { pin: '1111' } })).status);
      assert.strictEqual(codes[codes.length - 1], 429);
    });
  } finally {
    server.kill();
    fs.rmSync(DATA, { recursive: true, force: true });
  }
  console.log(`\n${passed} server tests passed`);
})();
