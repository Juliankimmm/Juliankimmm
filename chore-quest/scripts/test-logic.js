// Run: npm test   — checks the point/streak/reward rules.
'use strict';
const assert = require('assert');
const L = require('../public/logic.js');

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ✓ ' + name); };

const start = '2026-12-06'; // a Sunday
const fresh = () => {
  const s = L.defaultState(start);
  s.settings.requireApproval = false;
  return s;
};
const doAll = (s, kidId, date) => L.kidTasks(s, kidId, date).forEach(t =>
  L.applyAction(s, { type: 'complete', payload: { choreId: t.id, kidId, date } }));

test('scheduling: daily, weekly days and one-time', () => {
  const s = fresh();
  const bed = s.chores.find(c => c.id === 'ch_bed');
  const table = s.chores.find(c => c.id === 'ch_table');
  assert.ok(L.isScheduled(bed, '2026-12-08'));
  assert.ok(L.isScheduled(table, '2026-12-07'));   // Monday
  assert.ok(!L.isScheduled(table, '2026-12-08'));  // Tuesday
  assert.ok(!L.isScheduled(bed, '2026-12-01'));    // before it was created
});

test('completing chores earns points and XP', () => {
  const s = fresh();
  L.applyAction(s, { type: 'complete', payload: { choreId: 'ch_bed', kidId: 'kid_a', date: '2026-12-07' } });
  const st = L.kidStats(s, 'kid_a', '2026-12-07');
  assert.strictEqual(st.coins, 5);
  assert.strictEqual(st.xp, 5);
});

test('cannot check off the same chore twice', () => {
  const s = fresh();
  const p = { choreId: 'ch_bed', kidId: 'kid_a', date: '2026-12-07' };
  L.applyAction(s, { type: 'complete', payload: p });
  assert.throws(() => L.applyAction(s, { type: 'complete', payload: p }), /Already/);
});

test('bonus quests are first-come-first-served', () => {
  const s = fresh();
  L.applyAction(s, { type: 'complete', payload: { choreId: 'q_laundry', kidId: 'kid_a', date: '2026-12-07' } });
  assert.throws(() => L.applyAction(s, { type: 'complete', payload: { choreId: 'q_laundry', kidId: 'kid_b', date: '2026-12-07' } }), /Ava already grabbed/);
});

test('kid cannot do a chore not assigned to them', () => {
  const s = fresh();
  assert.throws(() => L.applyAction(s, { type: 'complete', payload: { choreId: 'ch_table', kidId: 'kid_b', date: '2026-12-07' } }), /isn't one of/);
});

test('pending check-offs earn nothing until approved', () => {
  const s = fresh();
  s.settings.requireApproval = true;
  const r = L.applyAction(s, { type: 'complete', payload: { choreId: 'ch_bed', kidId: 'kid_a', date: '2026-12-07' } });
  assert.strictEqual(L.kidStats(s, 'kid_a', '2026-12-07').coins, 0);
  L.applyAction(s, { type: 'approve', payload: { entryId: r.entry.id } });
  assert.strictEqual(L.kidStats(s, 'kid_a', '2026-12-07').coins, 5);
});

test('kids can undo pending, but not approved, check-offs', () => {
  const s = fresh();
  const r = L.applyAction(s, { type: 'complete', payload: { choreId: 'ch_bed', kidId: 'kid_a', date: '2026-12-07' } });
  assert.throws(() => L.applyAction(s, { type: 'undo', payload: { entryId: r.entry.id } }), /parent/);
  L.applyAction(s, { type: 'undo', payload: { entryId: r.entry.id, asParent: true } });
  assert.strictEqual(s.log.length, 0);
});

test('all-clear bonus and streaks', () => {
  const s = fresh();
  ['2026-12-06', '2026-12-07', '2026-12-08'].forEach(d => doAll(s, 'kid_a', d));
  const st = L.kidStats(s, 'kid_a', '2026-12-08');
  assert.strictEqual(st.streak, 3);
  assert.strictEqual(st.fullClears, 3);
  // today not finished yet → streak still counts through yesterday
  assert.strictEqual(L.kidStats(s, 'kid_a', '2026-12-09').streak, 3);
  // a missed day breaks it
  assert.strictEqual(L.kidStats(s, 'kid_a', '2026-12-10').streak, 0);
});

test('rewards spend coins but never lower XP/level', () => {
  const s = fresh();
  L.applyAction(s, { type: 'adjust', payload: { kidId: 'kid_a', amount: 100, reason: 'test' } });
  assert.throws(() => L.applyAction(s, { type: 'redeem', payload: { rewardId: 'rw_toy', kidId: 'kid_a', today: start } }), /needs 200 more/);
  L.applyAction(s, { type: 'redeem', payload: { rewardId: 'rw_movie', kidId: 'kid_a', today: start } });
  const st = L.kidStats(s, 'kid_a', start);
  assert.strictEqual(st.coins, 50);
  assert.strictEqual(st.xp, 100);
  assert.strictEqual(st.level.level, 2);
});

test('rejecting a reward request refunds the points', () => {
  const s = fresh();
  s.settings.requireApproval = true;
  L.applyAction(s, { type: 'adjust', payload: { kidId: 'kid_a', amount: 60 } });
  const r = L.applyAction(s, { type: 'redeem', payload: { rewardId: 'rw_movie', kidId: 'kid_a', today: start } });
  assert.strictEqual(L.kidStats(s, 'kid_a', start).coins, 10); // held while pending
  L.applyAction(s, { type: 'rejectRedemption', payload: { id: r.redemption.id } });
  assert.strictEqual(L.kidStats(s, 'kid_a', start).coins, 60);
});

test('weekly points reset each Sunday; family goal sums kids', () => {
  const s = fresh();
  doAll(s, 'kid_a', '2026-12-12'); // Saturday
  doAll(s, 'kid_b', '2026-12-12');
  assert.ok(L.kidStats(s, 'kid_a', '2026-12-12').weekPoints > 0);
  assert.strictEqual(L.kidStats(s, 'kid_a', '2026-12-13').weekPoints, 0); // new week
  const fw = L.familyWeek(s, '2026-12-12');
  assert.strictEqual(fw.total, L.kidStats(s, 'kid_a', '2026-12-12').weekPoints + L.kidStats(s, 'kid_b', '2026-12-12').weekPoints);
});

test('levels', () => {
  assert.strictEqual(L.levelInfo(0).level, 1);
  assert.strictEqual(L.levelInfo(49).level, 1);
  assert.strictEqual(L.levelInfo(50).level, 2);
  assert.strictEqual(L.levelInfo(150).level, 3);
});

test('archived chores keep their history', () => {
  const s = fresh();
  L.applyAction(s, { type: 'complete', payload: { choreId: 'ch_bed', kidId: 'kid_a', date: '2026-12-07' } });
  L.applyAction(s, { type: 'deleteChore', payload: { choreId: 'ch_bed' } });
  assert.strictEqual(L.kidStats(s, 'kid_a', '2026-12-07').coins, 5);
  assert.ok(!L.kidTasks(s, 'kid_a', '2026-12-08').some(c => c.id === 'ch_bed'));
});

console.log(`\n${passed} tests passed`);
