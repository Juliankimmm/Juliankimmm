/*
 * Chore Quest — shared game logic.
 * Loaded by the browser (window.ChoreLogic) AND by server.js (require), so the
 * rules for points, streaks, levels and rewards live in exactly one place.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChoreLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // ---------- dates (always local "YYYY-MM-DD" strings) ----------
  function ymd(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  function parseYmd(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function addDays(s, n) {
    const d = parseYmd(s);
    d.setDate(d.getDate() + n);
    return ymd(d);
  }
  function weekStart(s) {
    const d = parseYmd(s);
    d.setDate(d.getDate() - d.getDay()); // weeks start on Sunday
    return ymd(d);
  }
  function dayOfWeek(s) { return parseYmd(s).getDay(); }

  function uid(prefix) {
    return prefix + '_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
  }

  // ---------- levels ----------
  const TITLES = ['Rookie Helper', 'Helper', 'Super Helper', 'Sidekick', 'Hero', 'Super Hero',
    'Champion', 'Captain', 'Legend', 'Mythic Legend', 'Grand Master'];
  // XP needed to reach a level: 0, 50, 150, 300, 500, 750, 1050 ...
  function xpForLevel(level) { return 25 * (level - 1) * level; }
  function levelInfo(xp) {
    let level = 1;
    while (xp >= xpForLevel(level + 1)) level++;
    const floor = xpForLevel(level);
    const next = xpForLevel(level + 1);
    return {
      level,
      title: TITLES[Math.min(level - 1, TITLES.length - 1)],
      xpIntoLevel: xp - floor,
      xpForNext: next - floor,
      progress: (xp - floor) / (next - floor),
    };
  }

  // ---------- default / sample data ----------
  function defaultState(today) {
    today = today || ymd(new Date());
    const kids = [
      { id: 'kid_a', name: 'Ava', color: '#FF2D55', createdOn: today },
      { id: 'kid_b', name: 'Max', color: '#007AFF', createdOn: today },
    ];
    const both = kids.map(k => k.id);
    const c = (id, title, icon, points, type, repeat, extra) =>
      Object.assign({ id, title, icon, points, type, repeat, days: [], date: null, assignees: both, createdOn: today, archived: false }, extra);
    const chores = [
      c('ch_bed', 'Make your bed', 'bed-double', 5, 'routine', 'daily'),
      c('ch_teeth', 'Brush teeth, morning and night', 'toothbrush', 5, 'routine', 'daily'),
      c('ch_toys', 'Tidy your room', 'sparkles', 10, 'routine', 'weekly', { days: [3, 6] }),
      c('ch_table', 'Set the table', 'utensils', 10, 'routine', 'weekly', { days: [1, 3, 5], assignees: ['kid_a'] }),
      c('ch_pet', 'Feed the dog', 'dog', 10, 'routine', 'weekly', { days: [2, 4, 6], assignees: ['kid_b'] }),
      c('ch_read', 'Read for 20 minutes', 'book-open', 10, 'routine', 'weekly', { days: [1, 2, 3, 4, 5] }),
      // Bonus quests: extra jobs outside the normal list, worth more, first come first served.
      c('q_car', 'Help wash the car', 'car', 30, 'bonus', 'weekly', { days: [0, 6], assignees: [] }),
      c('q_laundry', 'Fold a load of laundry', 'shirt', 20, 'bonus', 'daily', { assignees: [] }),
      c('q_groceries', 'Unload the groceries', 'shopping-cart', 15, 'bonus', 'weekly', { days: [0, 3], assignees: [] }),
      c('q_leaves', 'Rake the leaves', 'leaf', 40, 'bonus', 'weekly', { days: [6], assignees: [] }),
    ];
    const r = (id, title, icon, cost) => ({ id, title, icon, cost });
    const rewards = [
      r('rw_movie', 'Pick the family movie', 'film', 50),
      r('rw_screen', '30 minutes of extra screen time', 'gamepad-2', 60),
      r('rw_late', 'Stay up 30 minutes late', 'moon', 80),
      r('rw_dinner', 'Choose what\'s for dinner', 'pizza', 100),
      r('rw_date', 'Ice cream date with a parent', 'ice-cream-cone', 150),
      r('rw_toy', 'Pick a small toy', 'gift', 300),
    ];
    return {
      version: 1,
      settings: {
        familyName: 'Our Family',
        parentPin: '1234',
        requireApproval: true,   // kids' check-offs wait for a parent "thumbs up"
        fullClearBonus: 5,       // extra points for finishing ALL of today's chores
        sound: true,
        familyGoal: { title: 'Family Pizza Night', icon: 'pizza', target: 250 },
        theme: 'auto',           // 'auto' | 'light' | 'dark'  (TV defaults to dark)
      },
      kids, chores, rewards,
      log: [],          // { id, choreId, kidId, date, status: 'pending'|'approved', points, ts }
      redemptions: [],  // { id, rewardId, kidId, title, icon, cost, status, ts }
      adjustments: [],  // { id, kidId, amount, reason, ts }
    };
  }

  // ---------- scheduling ----------
  function isScheduled(chore, date) {
    if (!chore || chore.archived) return false;
    if (chore.createdOn && date < chore.createdOn && chore.repeat !== 'once') return false;
    if (chore.repeat === 'once') return chore.date === date;
    if (chore.repeat === 'daily') return true;
    if (chore.repeat === 'weekly') return (chore.days || []).includes(dayOfWeek(date));
    return false;
  }
  const isShared = chore => !chore.assignees || chore.assignees.length === 0;

  /** Routine chores a specific kid must do on a date. */
  function kidTasks(state, kidId, date) {
    return state.chores.filter(c => c.type === 'routine' && !isShared(c) && c.assignees.includes(kidId) && isScheduled(c, date));
  }
  /** Shared routine chores ("anyone can do it") — first come, first served. */
  function sharedTasks(state, date) {
    return state.chores.filter(c => c.type === 'routine' && isShared(c) && isScheduled(c, date));
  }
  /** Bonus quests available on a date (shared, or limited to some kids). */
  function quests(state, date) {
    return state.chores.filter(c => c.type === 'bonus' && isScheduled(c, date));
  }

  function findEntry(state, chore, date, kidId) {
    return state.log.find(e => e.choreId === chore.id && e.date === date && (isShared(chore) || e.kidId === kidId));
  }

  // ---------- derived stats ----------
  function isFullClear(state, kidId, date, approvedOnly) {
    const tasks = kidTasks(state, kidId, date);
    if (!tasks.length) return false;
    return tasks.every(t => {
      const e = findEntry(state, t, date, kidId);
      return e && (!approvedOnly || e.status === 'approved');
    });
  }

  function kidStats(state, kidId, today) {
    today = today || ymd(new Date());
    const kid = state.kids.find(k => k.id === kidId);
    const mine = state.log.filter(e => e.kidId === kidId);
    const approved = mine.filter(e => e.status === 'approved');
    const bonus = state.settings.fullClearBonus || 0;

    const earned = approved.reduce((s, e) => s + e.points, 0);
    const dates = [...new Set(approved.map(e => e.date))];
    const clearDates = dates.filter(d => isFullClear(state, kidId, d, true));
    const clearPoints = clearDates.length * bonus;
    const adj = state.adjustments.filter(a => a.kidId === kidId);
    const adjTotal = adj.reduce((s, a) => s + a.amount, 0);
    const adjPositive = adj.reduce((s, a) => s + Math.max(0, a.amount), 0);
    const reds = state.redemptions.filter(r => r.kidId === kidId);
    const spent = reds.reduce((s, r) => s + r.cost, 0); // pending redemptions are "on hold"

    const xp = earned + clearPoints + adjPositive;         // lifetime — never goes down
    const coins = earned + clearPoints + adjTotal - spent; // spendable

    // streak: consecutive days where every assigned chore got checked off.
    // Today counts if it's already cleared; otherwise today is "still in play".
    let streak = 0;
    let d = isFullClear(state, kidId, today, false) ? today : addDays(today, -1);
    const stopAt = kid && kid.createdOn ? kid.createdOn : addDays(today, -400);
    for (let i = 0; i < 400 && d >= stopAt; i++, d = addDays(d, -1)) {
      if (!kidTasks(state, kidId, d).length) continue; // nothing scheduled → doesn't break the streak
      if (isFullClear(state, kidId, d, false)) streak++;
      else break;
    }

    // this week
    const ws = weekStart(today);
    const we = addDays(ws, 6);
    const inWeek = e => e.date >= ws && e.date <= we;
    const weekPoints = approved.filter(inWeek).reduce((s, e) => s + e.points, 0)
      + clearDates.filter(x => x >= ws && x <= we).length * bonus;
    let weekAssigned = 0, weekDone = 0;
    for (let x = ws; x <= today; x = addDays(x, 1)) {
      for (const t of kidTasks(state, kidId, x)) {
        weekAssigned++;
        if (findEntry(state, t, x, kidId)) weekDone++;
      }
    }
    const questsDone = approved.filter(e => {
      const c = state.chores.find(ch => ch.id === e.choreId);
      return c && c.type === 'bonus';
    }).length;
    const weekQuests = approved.filter(e => inWeek(e) && (state.chores.find(ch => ch.id === e.choreId) || {}).type === 'bonus').length;

    const badges = [];
    if (approved.length >= 1) badges.push({ icon: 'sprout', name: 'First Step', desc: 'Finished a first chore' });
    if (streak >= 3) badges.push({ icon: 'flame', name: 'On Fire', desc: '3-day streak' });
    if (streak >= 7) badges.push({ icon: 'rocket', name: 'Unstoppable', desc: '7-day streak' });
    if (streak >= 30) badges.push({ icon: 'medal', name: 'Marathon', desc: '30-day streak' });
    if (questsDone >= 5) badges.push({ icon: 'zap', name: 'Quest Seeker', desc: '5 bonus quests' });
    if (questsDone >= 25) badges.push({ icon: 'crown', name: 'Quest Master', desc: '25 bonus quests' });
    if (clearDates.length >= 10) badges.push({ icon: 'sparkles', name: 'Clean Sweep', desc: '10 full-clear days' });
    if (xp >= 1000) badges.push({ icon: 'trophy', name: 'Thousand Club', desc: '1,000 lifetime XP' });

    return {
      xp, coins, level: levelInfo(xp), streak, weekPoints, weekAssigned, weekDone,
      weekPct: weekAssigned ? weekDone / weekAssigned : 0,
      questsDone, weekQuests, badges, fullClears: clearDates.length,
      pendingCount: mine.filter(e => e.status === 'pending').length,
    };
  }

  function familyWeek(state, today) {
    const total = state.kids.reduce((s, k) => s + kidStats(state, k.id, today).weekPoints, 0);
    const goal = state.settings.familyGoal || { target: 0 };
    return { total, target: goal.target, progress: goal.target ? Math.min(1, total / goal.target) : 0 };
  }

  // ---------- actions (the only way state changes) ----------
  class GameError extends Error {}
  const fail = msg => { throw new GameError(msg); };
  const byId = (list, id, what) => list.find(x => x.id === id) || fail(`That ${what} doesn't exist anymore.`);

  /**
   * Apply an action to state IN PLACE. Returns a small result object.
   * Throws GameError with a friendly message if the action isn't allowed.
   */
  function applyAction(state, action) {
    const p = action.payload || {};
    const now = Date.now();
    const S = state.settings;
    let result = { ok: true };

    switch (action.type) {
      case 'complete': {
        const chore = byId(state.chores, p.choreId, 'chore');
        const kid = byId(state.kids, p.kidId, 'kid');
        const date = p.date;
        if (!isScheduled(chore, date)) fail('That chore isn\'t on the schedule for that day.');
        if (!isShared(chore) && !chore.assignees.includes(kid.id)) fail(`${chore.title} isn't one of ${kid.name}'s chores.`);
        const existing = findEntry(state, chore, date, kid.id);
        if (existing) {
          const who = state.kids.find(k => k.id === existing.kidId);
          fail(isShared(chore) && who && who.id !== kid.id ? `${who.name} already grabbed that quest!` : 'Already checked off!');
        }
        const entry = {
          id: uid('e'), choreId: chore.id, kidId: kid.id, date,
          status: S.requireApproval && !p.asParent ? 'pending' : 'approved',
          points: chore.points, ts: now,
        };
        state.log.push(entry);
        result = { ok: true, entry, fullClear: isFullClear(state, kid.id, date, false) };
        break;
      }
      case 'undo': {
        const i = state.log.findIndex(e => e.id === p.entryId);
        if (i < 0) fail('Nothing to undo.');
        if (state.log[i].status === 'approved' && !p.asParent) fail('A parent already approved this one — ask a parent to undo it.');
        state.log.splice(i, 1);
        break;
      }
      case 'approve': {
        const e = byId(state.log, p.entryId, 'check-off');
        e.status = 'approved';
        break;
      }
      case 'approveAll': {
        state.log.forEach(e => { if (e.status === 'pending') e.status = 'approved'; });
        state.redemptions.forEach(r => { if (r.status === 'pending') r.status = 'approved'; });
        break;
      }
      case 'reject': {
        state.log = state.log.filter(e => e.id !== p.entryId);
        break;
      }
      case 'redeem': {
        const reward = byId(state.rewards, p.rewardId, 'reward');
        const kid = byId(state.kids, p.kidId, 'kid');
        const { coins } = kidStats(state, kid.id, p.today);
        if (coins < reward.cost) fail(`${kid.name} needs ${reward.cost - coins} more points for that.`);
        const red = {
          id: uid('rd'), rewardId: reward.id, kidId: kid.id, title: reward.title, icon: reward.icon,
          cost: reward.cost, status: S.requireApproval ? 'pending' : 'approved', ts: now,
        };
        state.redemptions.push(red);
        result = { ok: true, redemption: red };
        break;
      }
      case 'approveRedemption': {
        byId(state.redemptions, p.id, 'reward request').status = 'approved';
        break;
      }
      case 'fulfillRedemption': {
        const r = byId(state.redemptions, p.id, 'reward request');
        r.status = 'approved';
        r.fulfilled = true;
        break;
      }
      case 'rejectRedemption': {
        state.redemptions = state.redemptions.filter(r => r.id !== p.id); // points go back
        break;
      }
      case 'adjust': {
        byId(state.kids, p.kidId, 'kid');
        const amount = Math.round(Number(p.amount));
        if (!amount) fail('Enter a number of points.');
        state.adjustments.push({ id: uid('adj'), kidId: p.kidId, amount, reason: String(p.reason || '').slice(0, 80), ts: now });
        break;
      }
      case 'upsertKid': {
        const k = p.kid || {};
        if (!String(k.name || '').trim()) fail('Every hero needs a name!');
        const clean = { name: String(k.name).trim().slice(0, 20), color: k.color || '#007AFF' };
        const existing = state.kids.find(x => x.id === k.id);
        if (existing) Object.assign(existing, clean);
        else {
          const kid = Object.assign({ id: uid('kid'), createdOn: p.today || ymd(new Date()) }, clean);
          state.kids.push(kid);
          result = { ok: true, kid };
        }
        break;
      }
      case 'deleteKid': {
        state.kids = state.kids.filter(k => k.id !== p.kidId);
        state.chores.forEach(c => { if (c.assignees) c.assignees = c.assignees.filter(id => id !== p.kidId); });
        // routine chores left with nobody assigned get archived so they don't become "shared" by accident
        state.chores.forEach(c => { if (c.type === 'routine' && c.assignees.length === 0 && !c.sharedOnPurpose) c.archived = true; });
        break;
      }
      case 'upsertChore': {
        const c = p.chore || {};
        if (!String(c.title || '').trim()) fail('Give the chore a name.');
        const points = Math.max(0, Math.min(1000, Math.round(Number(c.points) || 0)));
        const repeat = ['daily', 'weekly', 'once'].includes(c.repeat) ? c.repeat : 'daily';
        if (repeat === 'weekly' && !(c.days || []).length) fail('Pick at least one day of the week.');
        if (repeat === 'once' && !c.date) fail('Pick a date for this one-time chore.');
        const clean = {
          title: String(c.title).trim().slice(0, 40), icon: c.icon || 'star', points,
          type: c.type === 'bonus' ? 'bonus' : 'routine', repeat,
          days: repeat === 'weekly' ? c.days.map(Number) : [], date: repeat === 'once' ? c.date : null,
          assignees: Array.isArray(c.assignees) ? c.assignees : [],
          sharedOnPurpose: Array.isArray(c.assignees) && c.assignees.length === 0,
        };
        const existing = state.chores.find(x => x.id === c.id);
        if (existing) Object.assign(existing, clean);
        else state.chores.push(Object.assign({ id: uid('ch'), createdOn: p.today || ymd(new Date()), archived: false }, clean));
        break;
      }
      case 'deleteChore': {
        // archive instead of delete so past points/history stay correct
        byId(state.chores, p.choreId, 'chore').archived = true;
        break;
      }
      case 'upsertReward': {
        const r = p.reward || {};
        if (!String(r.title || '').trim()) fail('Give the reward a name.');
        const clean = { title: String(r.title).trim().slice(0, 40), icon: r.icon || 'gift', cost: Math.max(1, Math.round(Number(r.cost) || 1)) };
        const existing = state.rewards.find(x => x.id === r.id);
        if (existing) Object.assign(existing, clean);
        else state.rewards.push(Object.assign({ id: uid('rw') }, clean));
        break;
      }
      case 'deleteReward': {
        state.rewards = state.rewards.filter(r => r.id !== p.rewardId);
        break;
      }
      case 'updateSettings': {
        const s = p.settings || {};
        if (s.parentPin !== undefined && !/^\d{4,8}$/.test(String(s.parentPin))) fail('PIN must be 4–8 digits.');
        if (s.familyGoal) s.familyGoal = Object.assign({}, S.familyGoal, s.familyGoal, { target: Math.max(1, Math.round(Number(s.familyGoal.target || S.familyGoal.target))) });
        Object.assign(S, s);
        break;
      }
      case 'replaceState': {
        const n = p.state;
        if (!n || !Array.isArray(n.kids) || !Array.isArray(n.chores) || !n.settings) fail('That file doesn\'t look like a Chore Quest backup.');
        Object.keys(state).forEach(k => delete state[k]);
        Object.assign(state, n);
        break;
      }
      default:
        fail('Unknown action: ' + action.type);
    }
    state.version = (state.version || 0) + 1;
    return result;
  }

  return {
    DAY_NAMES, ymd, parseYmd, addDays, weekStart, dayOfWeek, uid,
    levelInfo, xpForLevel, defaultState, isScheduled, isShared,
    kidTasks, sharedTasks, quests, findEntry, isFullClear, kidStats, familyWeek,
    applyAction, GameError,
  };
});
