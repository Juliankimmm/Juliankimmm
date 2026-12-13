/* Chore Quest — UI. Vanilla JS so it runs on anything, including the Fire TV browser. */
(function () {
  'use strict';
  const L = window.ChoreLogic;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = o => JSON.parse(JSON.stringify(o));
  const today = () => L.ymd(new Date());
  const LOCAL_KEY = 'chorequest-state-v1';

  let state = null;
  let mode = 'local';           // 'server' = shared family board, 'local' = this device only
  let view = 'today';
  let calOffset = 0;            // weeks from this week
  let parentUntil = 0;          // parent mode unlocked until (ms)
  let pinEntry = '';
  let modalActions = {};
  let lastRenderedDay = today();
  let lastInput = Date.now();

  const kidById = id => state.kids.find(k => k.id === id);
  const choreById = id => state.chores.find(c => c.id === id);
  const isParent = () => Date.now() < parentUntil;
  const fmtDay = (s, opts) => L.parseYmd(s).toLocaleDateString(undefined, opts || { weekday: 'short', month: 'short', day: 'numeric' });
  const kc = kid => `--kc:${esc(kid ? kid.color : '#7c5cff')}`;

  // =====================================================================
  // Data: shared server if there is one, otherwise this device's storage
  // =====================================================================
  async function boot() {
    if (new URLSearchParams(location.search).get('tv') === '1') document.body.classList.add('tv');
    try {
      const r = await fetch('api/state', { cache: 'no-store' });
      if (r.ok) { state = (await r.json()).state; mode = 'server'; }
    } catch (_) { /* no server — fine */ }
    if (!state) {
      mode = 'local';
      try { state = JSON.parse(localStorage.getItem(LOCAL_KEY)); } catch (_) { state = null; }
      if (!state) { state = L.defaultState(today()); saveLocal(); }
    }
    const hashView = location.hash.slice(1);
    if (VIEWS[hashView]) view = hashView;
    history.replaceState({ view }, '', '#' + view);
    render();
    setInterval(tick, 3000);
  }
  function saveLocal() { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(state)); } catch (_) { /* private mode */ } }

  async function tick() {
    if (mode === 'server') {
      try {
        const r = await fetch('api/state?v=' + state.version, { cache: 'no-store' });
        if (r.status === 200) { state = (await r.json()).state; render(); }
      } catch (_) { /* offline for a moment */ }
    }
    if (today() !== lastRenderedDay) render(); // midnight rollover
    // Idle for 3 minutes → lock parent mode and go back to the Today board (great for a wall/TV).
    if (Date.now() - lastInput > 180000 && (view !== 'today' || isParent()) && $('#modal').hidden) {
      parentUntil = 0; go('today');
    }
  }

  async function dispatch(type, payload) {
    payload = Object.assign({ today: today() }, payload || {});
    if (mode === 'server') {
      try {
        const r = await fetch('api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, payload }) });
        const data = await r.json();
        if (data.state) state = data.state;
        render();
        if (!r.ok) { toast(data.error || 'Oops, that didn\'t work.', 'bad'); return null; }
        return data.result;
      } catch (e) {
        toast('Can\'t reach the chore server. Is it turned on?', 'bad');
        return null;
      }
    }
    const draft = clone(state);
    try {
      const res = L.applyAction(draft, { type, payload });
      state = draft; saveLocal(); render();
      return res;
    } catch (e) {
      toast(e.message, 'bad');
      return null;
    }
  }

  // =====================================================================
  // Rendering
  // =====================================================================
  const NAV = [
    ['today', '📋', 'Today'],
    ['calendar', '📅', 'Calendar'],
    ['leaders', '🏅', 'Leaderboard'],
    ['shop', '🎁', 'Rewards'],
    ['parent', '🔒', 'Parents'],
  ];

  function render() {
    lastRenderedDay = today();
    const active = document.activeElement;
    const focusKey = active && active.dataset ? active.dataset.fk : null;
    const scrollY = window.scrollY;

    $('#today-label').textContent = greeting() + ' · ' + new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
    const pending = state.log.filter(e => e.status === 'pending').length + state.redemptions.filter(r => r.status === 'pending').length;
    $('#nav').innerHTML = NAV.map(([id, icon, label]) => {
      const ic = id === 'parent' && isParent() ? '🔓' : icon;
      const dot = id === 'parent' && pending ? `<span class="badge-dot">${pending}</span>` : '';
      return `<button data-act="nav" data-view="${id}" data-fk="nav-${id}" class="${view === id ? 'active' : ''}" aria-current="${view === id ? 'page' : 'false'}">${ic}<span class="nl">${label}</span>${dot}</button>`;
    }).join('');
    $('#view').innerHTML = VIEWS[view]();

    if (focusKey) {
      const el = $(`[data-fk="${CSS.escape(focusKey)}"]`);
      if (el) el.focus({ preventScroll: true });
    }
    window.scrollTo(0, scrollY);
  }

  function greeting() {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  }

  function go(v) {
    if (!VIEWS[v]) return;
    if (v !== view) history.pushState({ view: v }, '', '#' + v);
    view = v; pinEntry = '';
    render();
    window.scrollTo(0, 0);
  }

  // ---------- TODAY ----------
  function familyGoalHtml(d) {
    const g = state.settings.familyGoal;
    const fw = L.familyWeek(state, d);
    const reached = fw.total >= fw.target;
    return `<section class="card goal ${reached ? 'reached' : ''}">
      <div class="goal-icon">${esc(g.icon)}</div>
      <div class="goal-body">
        <div class="goal-top"><span>Team Goal: ${esc(g.title)}</span><span>${fw.total} / ${fw.target} pts</span></div>
        <div class="bar"><span style="width:${Math.round(fw.progress * 100)}%"></span></div>
        <div class="muted" style="font-size:.8rem;margin-top:.35rem">${reached ? '🎉 You did it as a team! Ask a parent to plan it!' : 'Everybody\'s points this week count toward it — help each other out!'}</div>
      </div>
    </section>`;
  }

  function taskButton(chore, kid, date) {
    const e = L.findEntry(state, chore, date, kid.id);
    const cls = !e ? 'todo' : e.status === 'approved' ? 'done' : 'pending';
    const check = !e ? '' : e.status === 'approved' ? '✓' : '⏳';
    const sub = e && e.status === 'pending' ? '<span class="t-sub">Waiting for a parent thumbs-up</span>' : '';
    return `<li><button class="task ${cls}" data-act="task" data-chore="${chore.id}" data-kid="${kid.id}" data-date="${date}" data-fk="t-${kid.id}-${chore.id}">
      <span class="t-icon">${esc(chore.icon)}</span>
      <span class="t-title">${esc(chore.title)}${sub}</span>
      <span class="t-pts">+${chore.points}</span>
      <span class="t-check">${check}</span>
    </button></li>`;
  }

  function viewToday() {
    const d = today();
    if (!state.kids.length) {
      return `${familyGoalHtml(d)}<div class="card empty" style="margin-top:1rem">No kids yet! Open <b>Parents</b> to add your heroes.</div>`;
    }
    const kids = state.kids.map(kid => {
      const s = L.kidStats(state, kid.id, d);
      const tasks = L.kidTasks(state, kid.id, d);
      const done = tasks.filter(t => L.findEntry(state, t, d, kid.id)).length;
      const clear = tasks.length && done === tasks.length;
      return `<article class="card kid" style="${kc(kid)}">
        <div class="kid-head">
          <span class="avatar">${esc(kid.avatar)}</span>
          <div style="flex:1;min-width:0">
            <div class="kid-name">${esc(kid.name)}</div>
            <div class="kid-level">Level ${s.level.level} · ${esc(s.level.title)}</div>
            <div class="bar" title="${s.level.xpIntoLevel}/${s.level.xpForNext} XP to next level"><span style="width:${Math.round(s.level.progress * 100)}%"></span></div>
          </div>
        </div>
        <div class="kid-stats">
          <span class="pill coins">🪙 ${s.coins}</span>
          <span class="pill streak">🔥 ${s.streak} day${s.streak === 1 ? '' : 's'}</span>
          <span class="pill">${done}/${tasks.length} today</span>
        </div>
        ${tasks.length ? `<ul class="tasks">${tasks.map(t => taskButton(t, kid, d)).join('')}</ul>` : '<div class="noday">🌴 No chores today — enjoy! Maybe grab a bonus quest?</div>'}
        ${clear ? `<div class="allclear">🎉 ALL CLEAR! +${state.settings.fullClearBonus} bonus</div>` : ''}
        ${s.badges.length ? `<div class="badges">${s.badges.map(b => `<span title="${esc(b.name)}: ${esc(b.desc)}">${b.icon}</span>`).join('')}</div>` : ''}
      </article>`;
    }).join('');

    const qs = L.quests(state, d).concat(L.sharedTasks(state, d));
    const questCards = qs.map(q => {
      const e = L.findEntry(state, q, d, null);
      const who = e ? kidById(e.kidId) : null;
      const allowed = L.isShared(q) ? 'Anyone' : q.assignees.map(id => (kidById(id) || {}).name).filter(Boolean).join(' or ');
      let status = `🙋 Open · ${esc(allowed)}`;
      let cls = q.type === 'routine' ? 'shared-routine' : '';
      if (e) {
        cls = e.status === 'approved' ? 'claimed' : 'mine-pending';
        status = `${who ? `<span class="avatar sm" style="${kc(who)}">${esc(who.avatar)}</span> ${esc(who.name)}` : 'Someone'} ${e.status === 'approved' ? 'did it! ✅' : 'is on it ⏳'}`;
      }
      return `<button class="quest ${cls}" data-act="quest" data-chore="${q.id}" data-date="${d}" data-fk="q-${q.id}">
        <span class="q-pts">+${q.points}</span>
        <span class="q-icon">${esc(q.icon)}</span>
        <span class="q-title">${esc(q.title)}</span>
        <span class="q-status">${status}</span>
      </button>`;
    }).join('');

    return `${familyGoalHtml(d)}
      <div class="kids">${kids}</div>
      <h2 class="section-title">⚡ Bonus Quests <small>Extra jobs = extra points. First one to finish gets them!</small></h2>
      ${qs.length ? `<div class="quests">${questCards}</div>` : '<div class="card empty">No bonus quests today. Parents can add some!</div>'}`;
  }

  // ---------- CALENDAR ----------
  function viewCalendar() {
    const d = today();
    const ws = L.addDays(L.weekStart(d), calOffset * 7);
    const days = Array.from({ length: 7 }, (_, i) => L.addDays(ws, i));
    const label = calOffset === 0 ? 'This Week' : calOffset === 1 ? 'Next Week' : calOffset === -1 ? 'Last Week' : `Week of ${fmtDay(ws, { month: 'short', day: 'numeric' })}`;

    const chip = (chore, kid, date) => {
      const e = L.findEntry(state, chore, date, kid ? kid.id : null);
      let cls = '', mark = '';
      if (e) { cls = e.status === 'approved' ? 'done' : 'pending'; mark = e.status === 'approved' ? '✅' : '⏳'; }
      else if (date < d) { cls = 'missed'; mark = '✖'; }
      if (chore.type === 'bonus' || !kid) {
        cls += ' cq';
        const who = e ? kidById(e.kidId) : null;
        if (who) mark = who.avatar + mark;
      }
      return `<button class="chip ${cls}" data-act="calchip" data-chore="${chore.id}" data-kid="${kid ? kid.id : ''}" data-date="${date}" data-fk="c-${chore.id}-${kid ? kid.id : 'q'}-${date}" title="${esc(chore.title)} (+${chore.points})">
        <span class="ci">${esc(chore.icon)}</span><span>${esc(chore.title)}</span><span class="cs">${mark}</span></button>`;
    };

    const head = days.map(x => `<th class="${x === d ? 'today' : ''}">${L.DAY_NAMES[L.dayOfWeek(x)]}<span class="dnum">${L.parseYmd(x).getDate()}</span></th>`).join('');
    const rows = state.kids.map(kid => `<tr>
        <td class="rowhead"><span class="avatar" style="${kc(kid)}">${esc(kid.avatar)}</span>${esc(kid.name)}</td>
        ${days.map(x => `<td class="${x === d ? 'today' : x < d ? 'past' : ''}">${L.kidTasks(state, kid.id, x).map(c => chip(c, kid, x)).join('') || '<span class="muted" style="font-size:.8rem">🌴 free</span>'}</td>`).join('')}
      </tr>`).join('');
    const questRow = `<tr>
        <td class="rowhead"><span class="avatar" style="--kc:#ffc83d">⚡</span>Quests</td>
        ${days.map(x => `<td class="${x === d ? 'today' : x < d ? 'past' : ''}">${L.quests(state, x).concat(L.sharedTasks(state, x)).map(c => chip(c, null, x)).join('') || ''}</td>`).join('')}
      </tr>`;

    return `<div class="cal-head">
        <button class="btn" data-act="cal" data-dir="-1" data-fk="cal-prev">◀</button>
        <h2>📅 ${label} <small style="font-size:.8rem;font-weight:500">${fmtDay(days[0], { month: 'short', day: 'numeric' })} – ${fmtDay(days[6], { month: 'short', day: 'numeric' })}</small></h2>
        ${calOffset !== 0 ? '<button class="btn" data-act="cal" data-dir="0" data-fk="cal-now">Today</button>' : ''}
        <button class="btn" data-act="cal" data-dir="1" data-fk="cal-next">▶</button>
      </div>
      <div class="cal-wrap"><table class="cal"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}${questRow}</tbody></table></div>
      <div class="cal-legend">
        <span class="chip done">✅ done</span><span class="chip pending">⏳ waiting for parent</span><span class="chip missed">✖ missed</span><span class="chip cq">⚡ bonus quest</span>
        ${isParent() ? '<span>🔓 Parent mode: tap any chip to mark it done or undo it.</span>' : ''}
      </div>`;
  }

  // ---------- LEADERBOARD ----------
  function viewLeaders() {
    const d = today();
    const stats = state.kids.map(k => ({ kid: k, s: L.kidStats(state, k.id, d) }));
    const medal = i => ['🥇', '🥈', '🥉'][i] || '🎖️';
    const board = (title, sub, sorted, valFn, barFn) => `<section class="card board"><h3>${title}</h3><p class="muted">${sub}</p>
      ${sorted.map((x, i) => `<div class="rank ${i === 0 && sorted.length > 1 ? 'first' : ''}" style="${kc(x.kid)}">
        <span class="medal">${medal(i)}</span><span class="avatar sm">${esc(x.kid.avatar)}</span>
        <div style="flex:1"><div style="display:flex;justify-content:space-between;gap:.5rem"><span class="r-name">${esc(x.kid.name)}</span><span class="r-val">${valFn(x)}</span></div>
        ${barFn ? `<div class="bar"><span style="width:${Math.round(barFn(x) * 100)}%"></span></div>` : ''}</div>
      </div>`).join('') || '<div class="empty">Add kids to start the race!</div>'}</section>`;

    const byPts = stats.slice().sort((a, b) => b.s.weekPoints - a.s.weekPoints);
    const maxPts = Math.max(1, ...stats.map(x => x.s.weekPoints));
    const byPct = stats.slice().sort((a, b) => b.s.weekPct - a.s.weekPct || b.s.weekDone - a.s.weekDone);
    const byQuests = stats.slice().sort((a, b) => b.s.weekQuests - a.s.weekQuests);
    const byLevel = stats.slice().sort((a, b) => b.s.xp - a.s.xp);

    // last week's champ
    const lastSat = L.addDays(L.weekStart(d), -1);
    const last = state.kids.map(k => ({ kid: k, pts: L.kidStats(state, k.id, lastSat).weekPoints })).sort((a, b) => b.pts - a.pts);
    const champ = last.length && last[0].pts > 0
      ? `<section class="card champ"><span class="big">🏆</span><div><b>Last week's champion: ${esc(last[0].kid.avatar)} ${esc(last[0].kid.name)}</b> with ${last[0].pts} points!<div class="muted" style="font-size:.85rem">A new race starts every Sunday — anyone can win!</div></div></section>` : '';

    return `${champ}${familyGoalHtml(d)}
      <h2 class="section-title">🏁 This Week's Race <small>Resets every Sunday</small></h2>
      <div class="boards">
        ${board('⭐ Most Points', 'Chores + bonus quests this week', byPts, x => `${x.s.weekPoints}`, x => x.s.weekPoints / maxPts)}
        ${board('🎯 Most Reliable', 'Did the chores on your list (fair for every age!)', byPct, x => `${Math.round(x.s.weekPct * 100)}%`, x => x.s.weekPct)}
        ${board('⚡ Quest Hunter', 'Bonus quests finished this week', byQuests, x => `${x.s.weekQuests}`, null)}
        ${board('🚀 Hero Level', 'Lifetime XP — never goes down', byLevel, x => `Lv ${x.s.level.level}`, x => x.s.level.progress)}
      </div>`;
  }

  // ---------- SHOP ----------
  function viewShop() {
    const d = today();
    const wallets = state.kids.map(k => `<div class="wallet" style="${kc(k)}"><span class="avatar sm">${esc(k.avatar)}</span>${esc(k.name)} <span class="coins">🪙 ${L.kidStats(state, k.id, d).coins}</span></div>`).join('');
    const rewards = state.rewards.slice().sort((a, b) => a.cost - b.cost).map(r => `<button class="card reward" data-act="reward" data-reward="${r.id}" data-fk="r-${r.id}">
      <span class="r-icon">${esc(r.icon)}</span><span class="r-title">${esc(r.title)}</span><span class="r-cost">🪙 ${r.cost}</span></button>`).join('');
    const open = state.redemptions.filter(r => !r.fulfilled).slice().reverse().map(r => {
      const k = kidById(r.kidId);
      return `<div class="mini"><span class="avatar sm" style="${kc(k)}">${esc(k ? k.avatar : '?')}</span><span style="font-size:1.6rem">${esc(r.icon)}</span>
        <span class="grow">${esc(k ? k.name : '?')}: ${esc(r.title)}</span>
        ${r.status === 'pending' ? '<span class="pill wait">⏳ asking a parent</span>' : '<span class="pill" style="background:var(--good-soft)">✅ approved — enjoy!</span>'}</div>`;
    }).join('');
    return `<h2 class="section-title">🪙 Points Wallets</h2><div class="wallets">${wallets}</div>
      <h2 class="section-title">🎁 Rewards Shop <small>Save up and pick something awesome</small></h2>
      ${rewards ? `<div class="rewards">${rewards}</div>` : '<div class="card empty">No rewards yet — parents can add some!</div>'}
      ${open ? `<h2 class="section-title">🎟️ Reward Tickets</h2><div class="mini-list">${open}</div>` : ''}`;
  }

  // ---------- PARENT ----------
  function viewParent() {
    if (!isParent()) {
      const hint = state.settings.parentPin === '1234' ? '<p class="muted" style="font-size:.8rem">First time? The PIN is <b>1234</b> — change it in Settings.</p>' : '';
      return `<section class="card pinpad" id="pinpad">
        <h2>🔒 Parents Only</h2><p class="muted">Enter your PIN</p>
        <div class="pin-dots">${[0, 1, 2, 3].map(i => `<span class="${i < pinEntry.length ? 'on' : ''}"></span>`).join('')}</div>
        <div class="pin-keys">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-act="pin" data-n="${n}" data-fk="pin-${n}">${n}</button>`).join('')}
          <button data-act="pin" data-n="clear" data-fk="pin-c">⌫</button>
          <button data-act="pin" data-n="0" data-fk="pin-0">0</button>
          <button data-act="pin" data-n="ok" data-fk="pin-ok" style="background:var(--good);color:#fff">✓</button>
        </div>${hint}</section>`;
    }
    const d = today();
    const S = state.settings;
    const pendingTasks = state.log.filter(e => e.status === 'pending').sort((a, b) => a.ts - b.ts);
    const pendingReds = state.redemptions.filter(r => r.status === 'pending');
    const toGive = state.redemptions.filter(r => r.status === 'approved' && !r.fulfilled);
    const kidAv = id => { const k = kidById(id); return `<span class="avatar sm" style="${kc(k)}">${esc(k ? k.avatar : '?')}</span>`; };

    const approvals = pendingTasks.map(e => {
      const c = choreById(e.choreId) || { icon: '❔', title: 'Deleted chore' };
      const k = kidById(e.kidId);
      return `<div class="prow">${kidAv(e.kidId)}<span class="icon">${esc(c.icon)}</span>
        <span class="grow">${esc(k ? k.name : '?')}: ${esc(c.title)}<small>${e.date === d ? 'Today' : fmtDay(e.date)} · +${e.points} pts</small></span>
        <button class="btn small good" data-act="approve" data-id="${e.id}" data-fk="ap-${e.id}">👍 Approve</button>
        <button class="btn small" data-act="reject" data-id="${e.id}" data-fk="rj-${e.id}">↩ Not yet</button></div>`;
    }).join('') + pendingReds.map(r => `<div class="prow">${kidAv(r.kidId)}<span class="icon">${esc(r.icon)}</span>
        <span class="grow">Wants: ${esc(r.title)}<small>Reward · 🪙 ${r.cost}</small></span>
        <button class="btn small good" data-act="approveRed" data-id="${r.id}" data-fk="ar-${r.id}">🎁 Approve</button>
        <button class="btn small" data-act="rejectRed" data-id="${r.id}" data-fk="rr-${r.id}">Refund</button></div>`).join('');

    const giveList = toGive.map(r => `<div class="prow">${kidAv(r.kidId)}<span class="icon">${esc(r.icon)}</span>
        <span class="grow">${esc(r.title)}<small>Approved — mark it once they've had it</small></span>
        <button class="btn small" data-act="fulfill" data-id="${r.id}" data-fk="fu-${r.id}">✔ Given</button></div>`).join('');

    const kidsList = state.kids.map(k => {
      const s = L.kidStats(state, k.id, d);
      return `<div class="prow">${kidAv(k.id)}<span class="grow"><b>${esc(k.name)}</b><small>Lv ${s.level.level} · ${s.xp} XP · 🪙 ${s.coins} · 🔥 ${s.streak}</small></span>
        <button class="btn small" data-act="points" data-kid="${k.id}" data-fk="pt-${k.id}">± Points</button>
        <button class="btn small" data-act="editKid" data-kid="${k.id}" data-fk="ek-${k.id}">✏️</button></div>`;
    }).join('');

    const choreRow = c => `<div class="prow"><span class="icon">${esc(c.icon)}</span>
        <span class="grow"><b>${esc(c.title)}</b><small>${scheduleText(c)} · ${assigneeText(c)}</small></span>
        <span class="pill coins">+${c.points}</span>
        <button class="btn small" data-act="editChore" data-chore="${c.id}" data-fk="ec-${c.id}">✏️</button></div>`;
    const live = state.chores.filter(c => !c.archived);
    const routines = live.filter(c => c.type === 'routine').map(choreRow).join('');
    const questsList = live.filter(c => c.type === 'bonus').map(choreRow).join('');
    const rewardsList = state.rewards.slice().sort((a, b) => a.cost - b.cost).map(r => `<div class="prow"><span class="icon">${esc(r.icon)}</span>
        <span class="grow"><b>${esc(r.title)}</b></span><span class="pill coins">🪙 ${r.cost}</span>
        <button class="btn small" data-act="editReward" data-reward="${r.id}" data-fk="er-${r.id}">✏️</button></div>`).join('');

    return `<p class="mode-note">${mode === 'server'
        ? '🟢 Connected to the family chore server — every screen in the house sees the same board.'
        : '🟡 Running on this device only (no server found). Data is saved in this browser. See the README to share one board across the TV and tablets.'}
        &nbsp;<button class="btn small" data-act="lock" data-fk="lock">🔒 Lock</button></p>
      <div class="pgrid">
        <div>
          <section class="card psection"><h3>👍 Waiting for You ${pendingTasks.length + pendingReds.length ? `<button class="btn small good" data-act="approveAll" data-fk="apall">Approve all</button>` : ''}</h3>
            ${approvals || '<div class="muted">All caught up! 🎉</div>'}</section>
          ${giveList ? `<section class="card psection"><h3>🎁 Rewards to Hand Out</h3>${giveList}</section>` : ''}
          <section class="card psection"><h3>🦸 Kids <button class="btn small primary" data-act="editKid" data-kid="" data-fk="addkid">+ Add kid</button></h3>${kidsList || '<div class="muted">No kids yet.</div>'}</section>
          <section class="card psection"><h3>🎁 Rewards <button class="btn small primary" data-act="editReward" data-reward="" data-fk="addrw">+ Add</button></h3>${rewardsList || '<div class="muted">No rewards yet.</div>'}</section>
        </div>
        <div>
          <section class="card psection"><h3>📋 Everyday Chores <button class="btn small primary" data-act="editChore" data-chore="" data-type="routine" data-fk="addch">+ Add</button></h3>${routines || '<div class="muted">No chores yet.</div>'}</section>
          <section class="card psection"><h3>⚡ Bonus Quests <button class="btn small primary" data-act="editChore" data-chore="" data-type="bonus" data-fk="addq">+ Add</button></h3>
            <p class="muted" style="margin-top:0;font-size:.85rem">Jobs beyond the normal list. Worth more, and the first kid to finish gets the points.</p>${questsList || '<div class="muted">No quests yet.</div>'}</section>
          <section class="card psection"><h3>⚙️ Settings</h3>
            <div class="prow"><span class="grow"><b>Kids need a parent thumbs-up</b><small>Points count after you approve each check-off</small></span>
              <button class="toggle ${S.requireApproval ? 'on' : ''}" data-act="setting" data-key="requireApproval" data-fk="s-appr">${S.requireApproval ? 'On' : 'Off'}</button></div>
            <div class="prow"><span class="grow"><b>Sounds</b><small>Happy chime when a chore is checked off</small></span>
              <button class="toggle ${S.sound ? 'on' : ''}" data-act="setting" data-key="sound" data-fk="s-snd">${S.sound ? 'On' : 'Off'}</button></div>
            <div class="prow"><span class="grow"><b>Team goal & bonuses</b><small>${esc(S.familyGoal.icon)} ${esc(S.familyGoal.title)} at ${S.familyGoal.target} pts/week · All-clear bonus +${S.fullClearBonus}</small></span>
              <button class="btn small" data-act="editSettings" data-fk="s-edit">✏️ Edit</button></div>
            <div class="prow"><span class="grow"><b>Parent PIN</b><small>${S.parentPin === '1234' ? '⚠️ Still the default (1234)' : 'Set'}</small></span>
              <button class="btn small" data-act="editPin" data-fk="s-pin">Change</button></div>
            <div class="prow"><span class="grow"><b>Backup</b><small>Save or restore everything as a file</small></span>
              <button class="btn small" data-act="export" data-fk="s-exp">⬇ Export</button>
              <button class="btn small" data-act="import" data-fk="s-imp">⬆ Import</button></div>
          </section>
        </div>
      </div>`;
  }

  function scheduleText(c) {
    if (c.repeat === 'daily') return 'Every day';
    if (c.repeat === 'once') return 'Once on ' + fmtDay(c.date);
    const days = (c.days || []).slice().sort();
    if (days.join() === '1,2,3,4,5') return 'Weekdays';
    if (days.join() === '0,6') return 'Weekends';
    return days.map(x => L.DAY_NAMES[x]).join(', ');
  }
  function assigneeText(c) {
    if (L.isShared(c)) return '🙋 Anyone (first come)';
    return c.assignees.map(id => { const k = kidById(id); return k ? `${k.avatar} ${k.name}` : ''; }).filter(Boolean).join(', ') || 'Nobody';
  }

  const VIEWS = { today: viewToday, calendar: viewCalendar, leaders: viewLeaders, shop: viewShop, parent: viewParent };

  // =====================================================================
  // Modals
  // =====================================================================
  function openModal(html, actions) {
    const m = $('#modal');
    modalActions = actions || {};
    m.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true">${html}</div>`;
    m.hidden = false;
    // one history entry while a popup is open, so the TV remote's Back button closes it
    if (!(history.state && history.state.modal)) history.pushState({ view, modal: true }, '', '#' + view);
    const first = $('[autofocus]', m) || $('input, button', m);
    if (first) setTimeout(() => first.focus(), 30);
  }
  function closeModal() {
    const m = $('#modal');
    if (m.hidden) return;
    m.hidden = true; m.innerHTML = ''; modalActions = {};
    if (history.state && history.state.modal) history.replaceState({ view }, '', '#' + view);
  }
  function confirmModal(title, body, okLabel, onOk) {
    openModal(`<h2>${title}</h2><p>${body}</p><div class="modal-actions">
      <button class="btn" data-act="m" data-m="cancel">Cancel</button>
      <button class="btn primary" data-act="m" data-m="ok" autofocus>${okLabel}</button></div>`,
    { ok: () => { closeModal(); onOk(); }, cancel: () => closeModal() });
  }

  function pickKid(title, kids, onPick, extraFn) {
    if (kids.length === 1 && !extraFn) return onPick(kids[0]);
    openModal(`<h2>${title}</h2><div class="kid-pick">${kids.map((k, i) => {
      const extra = extraFn ? extraFn(k) : { html: '', disabled: false };
      return `<button style="${kc(k)}" data-act="m" data-m="pick" data-kid="${k.id}" ${extra.disabled ? 'disabled' : ''} ${i === 0 ? 'autofocus' : ''}>
        <span class="avatar">${esc(k.avatar)}</span>${esc(k.name)}${extra.html}</button>`;
    }).join('')}</div>
      <div class="modal-actions"><button class="btn" data-act="m" data-m="cancel">Cancel</button></div>`,
    { pick: ds => { closeModal(); onPick(kidById(ds.kid)); }, cancel: () => closeModal() });
  }

  const EMOJI = {
    chore: ['🛏️', '🪥', '🧸', '🍽️', '🐶', '🐱', '📚', '🧺', '👕', '🧹', '🧽', '🗑️', '♻️', '🌱', '🚗', '🍂', '❄️', '🛒', '🧦', '🚿', '🎒', '🎹', '⚽', '🥕', '🍳', '🪴', '🐟', '📦', '🪟', '⭐'],
    reward: ['🎬', '🎮', '🌙', '🍕', '🍦', '🎁', '📱', '🧁', '🎨', '🏊', '🎳', '🛝', '🍿', '🧸', '📖', '🎟️', '💵', '🍩', '🏕️', '🎤'],
    kid: ['🦄', '🦖', '🐯', '🐼', '🦊', '🐸', '🐙', '🦁', '🐵', '🐨', '🐰', '🦋', '🐲', '🦈', '🚀', '⚽', '🌈', '👑', '🤖', '👾'],
  };
  const COLORS = ['#ff6fb5', '#3cb4ff', '#19c37d', '#ff8a3d', '#9b5cff', '#ff5a6a', '#00b8a9', '#f5a700'];
  const emojiField = (value, set) => `<div class="field"><label>Icon</label>
    <input type="text" class="emoji-input" id="f-icon" value="${esc(value)}" maxlength="4">
    <div class="emoji-picks">${EMOJI[set].map(e => `<button type="button" data-act="emoji" data-e="${e}">${e}</button>`).join('')}</div></div>`;

  function editKid(id) {
    const k = kidById(id) || { name: '', avatar: '🦊', color: COLORS[state.kids.length % COLORS.length] };
    openModal(`<h2>${id ? 'Edit' : 'Add'} Hero</h2>
      <div class="field"><label for="f-name">Name</label><input type="text" id="f-name" value="${esc(k.name)}" maxlength="20" autofocus></div>
      ${emojiField(k.avatar, 'kid')}
      <div class="field"><span class="label">Color</span><div class="colors">${COLORS.map(c => `<button type="button" style="background:${c}" class="${c === k.color ? 'on' : ''}" data-act="color" data-c="${c}" aria-label="color ${c}"></button>`).join('')}</div></div>
      <div class="modal-actions">
        ${id ? '<button class="btn bad" data-act="m" data-m="del" style="margin-right:auto">Remove</button>' : ''}
        <button class="btn" data-act="m" data-m="cancel">Cancel</button>
        <button class="btn primary" data-act="m" data-m="save">Save</button></div>`, {
      save: async () => {
        const color = ($('.colors .on') || {}).dataset ? $('.colors .on').dataset.c : k.color;
        const r = await dispatch('upsertKid', { kid: { id, name: $('#f-name').value, avatar: $('#f-icon').value.trim(), color } });
        if (r) closeModal();
      },
      del: () => { closeModal(); confirmModal('Remove ' + esc(k.name) + '?', 'Their history stays in backups, but they\'ll disappear from the board.', 'Remove', () => dispatch('deleteKid', { kidId: id })); },
      cancel: () => closeModal(),
    });
  }

  function editChore(id, type) {
    const d = today();
    const c = choreById(id) || {
      title: '', icon: type === 'bonus' ? '🧽' : '⭐', points: type === 'bonus' ? 20 : 5, type, repeat: type === 'bonus' ? 'once' : 'daily',
      days: [], date: d, assignees: type === 'bonus' ? [] : state.kids.map(k => k.id),
    };
    const isBonus = c.type === 'bonus';
    const rep = r => `<button type="button" class="toggle ${c.repeat === r[0] ? 'on' : ''}" data-act="radio" data-group="repeat" data-v="${r[0]}">${r[1]}</button>`;
    openModal(`<h2>${id ? 'Edit' : 'New'} ${isBonus ? 'Bonus Quest ⚡' : 'Chore 📋'}</h2>
      <div class="field"><label for="f-title">What needs doing?</label><input type="text" id="f-title" value="${esc(c.title)}" maxlength="40" autofocus placeholder="${isBonus ? 'e.g. Wash the car' : 'e.g. Make your bed'}"></div>
      ${emojiField(c.icon, 'chore')}
      <div class="row2">
        <div class="field"><label for="f-points">Points</label><input type="number" id="f-points" value="${c.points}" min="0" max="1000"></div>
        <div class="field"><span class="label">Kind</span><div class="toggles" data-group-wrap="type">
          <button type="button" class="toggle ${!isBonus ? 'on' : ''}" data-act="radio" data-group="type" data-v="routine">📋 Everyday</button>
          <button type="button" class="toggle ${isBonus ? 'on' : ''}" data-act="radio" data-group="type" data-v="bonus">⚡ Bonus</button></div></div>
      </div>
      <div class="field"><span class="label">When?</span><div class="toggles" data-group-wrap="repeat">${[['daily', 'Every day'], ['weekly', 'Certain days'], ['once', 'One time']].map(rep).join('')}</div></div>
      <div class="field" id="f-days-wrap"><span class="label">Which days?</span><div class="toggles" id="f-days">${L.DAY_NAMES.map((n, i) => `<button type="button" class="toggle ${(c.days || []).includes(i) ? 'on' : ''}" data-act="toggle" data-v="${i}">${n}</button>`).join('')}</div></div>
      <div class="field" id="f-date-wrap"><label for="f-date">Date</label><input type="date" id="f-date" value="${esc(c.date || d)}"></div>
      <div class="field"><span class="label">Who?</span><div class="toggles" id="f-who">
        <button type="button" class="toggle ${L.isShared(c) ? 'on' : ''}" data-act="whoAny">🙋 Anyone (first come)</button>
        ${state.kids.map(k => `<button type="button" class="toggle ${(c.assignees || []).includes(k.id) ? 'on' : ''}" data-act="whoKid" data-v="${k.id}">${esc(k.avatar)} ${esc(k.name)}</button>`).join('')}
      </div><p class="muted" style="font-size:.8rem;margin:.4rem 0 0">Pick kids to give each their own copy, or "Anyone" so the first one to do it gets the points.</p></div>
      <div class="modal-actions">
        ${id ? '<button class="btn bad" data-act="m" data-m="del" style="margin-right:auto">Delete</button>' : ''}
        <button class="btn" data-act="m" data-m="cancel">Cancel</button>
        <button class="btn primary" data-act="m" data-m="save">Save</button></div>`, {
      save: async () => {
        const val = g => { const b = $(`[data-group="${g}"].on`); return b ? b.dataset.v : null; };
        const anyone = $('[data-act="whoAny"]').classList.contains('on');
        const chore = {
          id, title: $('#f-title').value, icon: $('#f-icon').value.trim(), points: $('#f-points').value,
          type: val('type'), repeat: val('repeat'),
          days: $$('#f-days .on').map(b => Number(b.dataset.v)), date: $('#f-date').value,
          assignees: anyone ? [] : $$('[data-act="whoKid"].on').map(b => b.dataset.v),
        };
        if (!anyone && !chore.assignees.length) return toast('Pick who does it (or "Anyone").', 'bad');
        const r = await dispatch('upsertChore', { chore });
        if (r) closeModal();
      },
      del: () => { closeModal(); confirmModal('Delete this chore?', 'Points already earned stay put.', 'Delete', () => dispatch('deleteChore', { choreId: id })); },
      cancel: () => closeModal(),
    });
    syncRepeatFields();
  }
  function syncRepeatFields() {
    const r = $('[data-group="repeat"].on');
    const v = r ? r.dataset.v : 'daily';
    if ($('#f-days-wrap')) $('#f-days-wrap').hidden = v !== 'weekly';
    if ($('#f-date-wrap')) $('#f-date-wrap').hidden = v !== 'once';
  }

  function editReward(id) {
    const r = state.rewards.find(x => x.id === id) || { title: '', icon: '🎁', cost: 50 };
    openModal(`<h2>${id ? 'Edit' : 'New'} Reward</h2>
      <div class="field"><label for="f-title">Reward</label><input type="text" id="f-title" value="${esc(r.title)}" maxlength="40" autofocus placeholder="e.g. Pick the family movie"></div>
      ${emojiField(r.icon, 'reward')}
      <div class="field"><label for="f-cost">Cost (points)</label><input type="number" id="f-cost" value="${r.cost}" min="1"></div>
      <p class="muted" style="font-size:.85rem">Tip: experiences and privileges (pick dinner, a date with a parent) tend to motivate longer than stuff.</p>
      <div class="modal-actions">
        ${id ? '<button class="btn bad" data-act="m" data-m="del" style="margin-right:auto">Delete</button>' : ''}
        <button class="btn" data-act="m" data-m="cancel">Cancel</button>
        <button class="btn primary" data-act="m" data-m="save">Save</button></div>`, {
      save: async () => {
        const res = await dispatch('upsertReward', { reward: { id, title: $('#f-title').value, icon: $('#f-icon').value.trim(), cost: $('#f-cost').value } });
        if (res) closeModal();
      },
      del: () => { closeModal(); dispatch('deleteReward', { rewardId: id }); },
      cancel: () => closeModal(),
    });
  }

  function editPoints(kidId) {
    const k = kidById(kidId);
    openModal(`<h2>± Points for ${esc(k.avatar)} ${esc(k.name)}</h2>
      <div class="field"><label for="f-amt">Points (use a minus sign to take away)</label><input type="number" id="f-amt" value="10" autofocus></div>
      <div class="field"><label for="f-why">Why?</label><input type="text" id="f-why" maxlength="80" placeholder="e.g. Helped grandma without being asked!"></div>
      <div class="toggles">${[5, 10, 25, 50].map(n => `<button type="button" class="toggle" data-act="amt" data-v="${n}">+${n}</button>`).join('')}</div>
      <div class="modal-actions"><button class="btn" data-act="m" data-m="cancel">Cancel</button><button class="btn primary" data-act="m" data-m="save">Give</button></div>`, {
      save: async () => {
        const amount = Number($('#f-amt').value);
        const r = await dispatch('adjust', { kidId, amount, reason: $('#f-why').value });
        if (r) { closeModal(); if (amount > 0) celebrate(`+${amount}`, k.name + '!', false); }
      },
      cancel: () => closeModal(),
    });
  }

  function editSettings() {
    const S = state.settings;
    openModal(`<h2>⚙️ Team Goal & Bonuses</h2>
      <div class="field"><label for="f-title">Team goal (everyone's weekly points add up toward it)</label><input type="text" id="f-title" value="${esc(S.familyGoal.title)}" maxlength="40"></div>
      ${emojiField(S.familyGoal.icon, 'reward')}
      <div class="row2">
        <div class="field"><label for="f-target">Goal points per week</label><input type="number" id="f-target" value="${S.familyGoal.target}" min="1"></div>
        <div class="field"><label for="f-bonus">"All clear" daily bonus</label><input type="number" id="f-bonus" value="${S.fullClearBonus}" min="0"></div>
      </div>
      <div class="field"><label for="f-fam">Family name</label><input type="text" id="f-fam" value="${esc(S.familyName)}" maxlength="30"></div>
      <div class="modal-actions"><button class="btn" data-act="m" data-m="cancel">Cancel</button><button class="btn primary" data-act="m" data-m="save">Save</button></div>`, {
      save: async () => {
        const r = await dispatch('updateSettings', { settings: {
          familyName: $('#f-fam').value.slice(0, 30),
          fullClearBonus: Math.max(0, Math.round(Number($('#f-bonus').value) || 0)),
          familyGoal: { title: $('#f-title').value.slice(0, 40) || 'Family treat', icon: $('#f-icon').value.trim() || '🎉', target: $('#f-target').value },
        } });
        if (r) closeModal();
      },
      cancel: () => closeModal(),
    });
  }

  function editPin() {
    openModal(`<h2>🔑 New Parent PIN</h2>
      <div class="field"><label for="f-pin">4–8 digits</label><input type="password" inputmode="numeric" id="f-pin" maxlength="8" autofocus></div>
      <p class="muted" style="font-size:.85rem">This keeps little fingers out of the parent screen. It's a lock on the toy box, not a bank vault — don't reuse an important PIN.</p>
      <div class="modal-actions"><button class="btn" data-act="m" data-m="cancel">Cancel</button><button class="btn primary" data-act="m" data-m="save">Save</button></div>`, {
      save: async () => { const r = await dispatch('updateSettings', { settings: { parentPin: $('#f-pin').value } }); if (r) { closeModal(); toast('PIN changed 🔑', 'good'); } },
      cancel: () => closeModal(),
    });
  }

  // =====================================================================
  // Celebrations
  // =====================================================================
  const PRAISE = [
    'Nice work, {name}! 🙌', '{name} is a real helper! 💪', 'Boom! Done! 💥', 'The family team thanks you, {name}! ❤️',
    'Way to go, {name}! ⭐', 'You did it, {name}! 🚀', 'Helper power, {name}! ⚡', 'Look at you go, {name}! 🌟',
  ];
  function praise(name) { return PRAISE[Math.floor(Math.random() * PRAISE.length)].replace(/\{name\}/g, name); }

  let audioCtx = null;
  function chime(big) {
    if (!state.settings.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const notes = big ? [523, 659, 784, 1047, 1319, 1568] : [659, 880, 1175];
      notes.forEach((f, i) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        const t = audioCtx.currentTime + i * 0.09;
        o.type = 'triangle'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.22, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(t); o.stop(t + 0.4);
      });
    } catch (_) { /* no audio — fine */ }
  }

  function celebrate(big, small, huge) {
    const fx = $('#fx');
    const colors = ['#ffc83d', '#ff6fb5', '#3cb4ff', '#19c37d', '#9b5cff', '#ff8a3d'];
    const emojis = huge ? ['⭐', '🎉', '🏆', '✨', '🌟'] : ['⭐', '✨'];
    const n = huge ? 70 : 32;
    for (let i = 0; i < n; i++) {
      const p = document.createElement('span');
      const isEmoji = Math.random() < (huge ? 0.35 : 0.2);
      p.className = 'confetti' + (isEmoji ? ' emoji' : '');
      if (isEmoji) p.textContent = emojis[i % emojis.length];
      p.style.left = Math.random() * 100 + 'vw';
      p.style.background = colors[i % colors.length];
      p.style.animationDuration = (1.4 + Math.random() * 1.4) + 's';
      p.style.animationDelay = (Math.random() * 0.3) + 's';
      fx.appendChild(p);
      setTimeout(() => p.remove(), 3300);
    }
    const b = document.createElement('div');
    b.className = 'burst';
    b.innerHTML = `${esc(big)}<small>${esc(small)}</small>`;
    fx.appendChild(b);
    setTimeout(() => b.remove(), 1500);
    chime(huge);
  }

  function toast(msg, kind) {
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  // =====================================================================
  // Actions
  // =====================================================================
  async function completeChore(chore, kid, date, asParent) {
    const res = await dispatch('complete', { choreId: chore.id, kidId: kid.id, date, asParent: !!asParent });
    if (!res) return;
    if (res.fullClear && chore.type === 'routine' && !L.isShared(chore)) {
      celebrate('ALL CLEAR!', `${kid.name} finished every chore! +${state.settings.fullClearBonus} bonus`, true);
    } else {
      celebrate(`+${chore.points}`, praise(kid.name), chore.type === 'bonus');
    }
    if (res.entry.status === 'pending') setTimeout(() => toast('⏳ A parent will give it a thumbs-up soon!'), 900);
  }

  function onEntryTap(entry, chore) {
    const kid = kidById(entry.kidId);
    if (entry.status === 'approved' && !isParent()) return toast(`Already done by ${kid ? kid.name : 'someone'} — awesome! ⭐`);
    confirmModal('Undo this?', `Un-check <b>${esc(chore.title)}</b>${kid ? ' for ' + esc(kid.name) : ''}?`, 'Yes, undo',
      () => dispatch('undo', { entryId: entry.id, asParent: isParent() }));
  }

  function onTask(ds) {
    const chore = choreById(ds.chore), kid = kidById(ds.kid);
    if (!chore || !kid) return;
    const e = L.findEntry(state, chore, ds.date, kid.id);
    if (e) return onEntryTap(e, chore);
    completeChore(chore, kid, ds.date, false);
  }

  function onQuest(ds, asParent) {
    const chore = choreById(ds.chore);
    if (!chore) return;
    const e = L.findEntry(state, chore, ds.date, null);
    if (e) return onEntryTap(e, chore);
    const kids = L.isShared(chore) ? state.kids : state.kids.filter(k => chore.assignees.includes(k.id));
    if (!kids.length) return toast('Add a kid first!', 'bad');
    pickKid(`${esc(chore.icon)} Who did "${esc(chore.title)}"?`, kids, k => completeChore(chore, k, ds.date, asParent));
  }

  function onCalChip(ds) {
    const d = today();
    const parent = isParent();
    if (ds.date > d) return toast(`That's on ${fmtDay(ds.date, { weekday: 'long' })} — not yet! 📅`);
    if (ds.date !== d && !parent) return toast('Only today can be checked off. Ask a parent to fix other days.');
    const chore = choreById(ds.chore);
    if (!chore) return;
    if (ds.kid) {
      const kid = kidById(ds.kid);
      const e = L.findEntry(state, chore, ds.date, kid.id);
      if (e) return onEntryTap(e, chore);
      return completeChore(chore, kid, ds.date, parent);
    }
    onQuest(ds, parent);
  }

  function onReward(ds) {
    const r = state.rewards.find(x => x.id === ds.reward);
    if (!r || !state.kids.length) return;
    const d = today();
    pickKid(`${esc(r.icon)} Who wants "${esc(r.title)}"?`, state.kids, kid => {
      confirmModal(`${esc(r.icon)} ${esc(r.title)}`, `Spend <b>🪙 ${r.cost}</b> of ${esc(kid.name)}'s points?`, 'Yes!', async () => {
        const res = await dispatch('redeem', { rewardId: r.id, kidId: kid.id });
        if (res) {
          celebrate(r.icon, `${kid.name} got ${r.title}!`, true);
          if (res.redemption.status === 'pending') setTimeout(() => toast('🎟️ Ticket sent to a parent!'), 900);
        }
      });
    }, kid => {
      const coins = L.kidStats(state, kid.id, d).coins;
      return { html: `<span class="pill coins">🪙 ${coins}</span>${coins < r.cost ? `<small class="muted">${r.cost - coins} to go</small>` : ''}`, disabled: coins < r.cost };
    });
  }

  function onPin(n) {
    if (n === 'clear') pinEntry = pinEntry.slice(0, -1);
    else if (n === 'ok') return checkPin();
    else if (pinEntry.length < 8) pinEntry += n;
    render();
    if (pinEntry.length >= 4 && pinEntry === String(state.settings.parentPin)) checkPin();
  }
  function checkPin() {
    if (pinEntry === String(state.settings.parentPin)) {
      parentUntil = Date.now() + 10 * 60 * 1000;
      pinEntry = '';
      render();
      toast('Welcome, boss 😎', 'good');
    } else {
      pinEntry = '';
      render();
      const p = $('#pinpad');
      if (p) { p.classList.add('shake'); setTimeout(() => p.classList.remove('shake'), 400); }
    }
  }

  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `chore-quest-backup-${today()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function importData() {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'application/json,.json';
    input.onchange = () => {
      const f = input.files[0]; if (!f) return;
      f.text().then(txt => {
        let data; try { data = JSON.parse(txt); } catch (_) { return toast('That file isn\'t valid JSON.', 'bad'); }
        confirmModal('Replace everything?', 'This swaps the whole board for the backup file.', 'Replace', async () => {
          if (await dispatch('replaceState', { state: data })) toast('Backup restored ✅', 'good');
        });
      });
    };
    input.click();
  }

  const ACTS = {
    nav: ds => go(ds.view),
    task: ds => onTask(ds),
    quest: ds => onQuest(ds, false),
    calchip: ds => onCalChip(ds),
    cal: ds => { calOffset = ds.dir === '0' ? 0 : calOffset + Number(ds.dir); render(); },
    reward: ds => onReward(ds),
    pin: ds => onPin(ds.n),
    lock: () => { parentUntil = 0; render(); },
    approve: ds => dispatch('approve', { entryId: ds.id }),
    reject: ds => dispatch('reject', { entryId: ds.id }),
    approveAll: () => dispatch('approveAll'),
    approveRed: ds => dispatch('approveRedemption', { id: ds.id }),
    rejectRed: ds => dispatch('rejectRedemption', { id: ds.id }),
    fulfill: ds => dispatch('fulfillRedemption', { id: ds.id }),
    points: ds => editPoints(ds.kid),
    editKid: ds => editKid(ds.kid),
    editChore: ds => editChore(ds.chore, ds.type),
    editReward: ds => editReward(ds.reward),
    editSettings: () => editSettings(),
    editPin: () => editPin(),
    setting: ds => dispatch('updateSettings', { settings: { [ds.key]: !state.settings[ds.key] } }),
    export: () => exportData(),
    import: () => importData(),
    // modal widgets
    m: ds => { const fn = modalActions[ds.m]; if (fn) fn(ds); },
    emoji: ds => { $('#f-icon').value = ds.e; },
    color: (ds, el) => { $$('.colors button').forEach(b => b.classList.remove('on')); el.classList.add('on'); },
    toggle: (ds, el) => el.classList.toggle('on'),
    radio: (ds, el) => { $$(`[data-group="${ds.group}"]`).forEach(b => b.classList.toggle('on', b === el)); syncRepeatFields(); },
    whoAny: (ds, el) => { el.classList.add('on'); $$('[data-act="whoKid"]').forEach(b => b.classList.remove('on')); },
    whoKid: (ds, el) => { el.classList.toggle('on'); $('[data-act="whoAny"]').classList.toggle('on', !$$('[data-act="whoKid"].on').length); },
    amt: ds => { $('#f-amt').value = ds.v; },
  };

  document.addEventListener('click', e => {
    lastInput = Date.now();
    const m = $('#modal');
    if (e.target === m) return closeModal();
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = ACTS[el.dataset.act];
    if (fn) { e.preventDefault(); fn(el.dataset, el); }
  });

  // =====================================================================
  // TV remote / keyboard: arrow keys move between buttons (spatial navigation)
  // =====================================================================
  function focusables() {
    const root = $('#modal').hidden ? document : $('#modal');
    return $$('button:not([disabled]), input, [tabindex="0"]', root).filter(el => el.offsetParent !== null && !el.closest('[hidden]'));
  }
  function moveFocus(dir) {
    const items = focusables();
    const cur = document.activeElement;
    if (!cur || !items.includes(cur)) { if (items[0]) items[0].focus(); return; }
    const a = cur.getBoundingClientRect();
    const ac = { x: a.left + a.width / 2, y: a.top + a.height / 2 };
    let best = null, bestScore = Infinity;
    for (const el of items) {
      if (el === cur) continue;
      const b = el.getBoundingClientRect();
      const bc = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      const dx = bc.x - ac.x, dy = bc.y - ac.y;
      let main, cross;
      if (dir === 'ArrowRight') { if (b.left < a.right - 4 && dx <= 4) continue; main = dx; cross = dy; }
      else if (dir === 'ArrowLeft') { if (b.right > a.left + 4 && dx >= -4) continue; main = -dx; cross = dy; }
      else if (dir === 'ArrowDown') { if (b.top < a.bottom - 4 && dy <= 4) continue; main = dy; cross = dx; }
      else { if (b.bottom > a.top + 4 && dy >= -4) continue; main = -dy; cross = dx; }
      if (main <= 0) continue;
      const score = main + Math.abs(cross) * 2.5;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) {
      best.focus({ preventScroll: true });
      best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }
  }
  document.addEventListener('keydown', e => {
    lastInput = Date.now();
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
    if (e.key && e.key.startsWith('Arrow')) {
      if (typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
      document.body.classList.add('kbd-nav');
      e.preventDefault();
      moveFocus(e.key);
      return;
    }
    if (e.key === 'Escape' || (e.key === 'Backspace' && !typing)) {
      if (!$('#modal').hidden) { e.preventDefault(); closeModal(); }
      return;
    }
    if (view === 'parent' && !isParent() && /^[0-9]$/.test(e.key)) onPin(e.key);
  });
  document.addEventListener('pointerdown', () => { lastInput = Date.now(); document.body.classList.remove('kbd-nav'); });
  // The TV remote's Back button = browser back: close a popup, or go to the previous screen.
  window.addEventListener('popstate', e => {
    if (!$('#modal').hidden) { closeModal(); return; }
    const v = (e.state && e.state.view) || 'today';
    view = VIEWS[v] ? v : 'today';
    render();
  });

  window.addEventListener('hashchange', () => {
    const v = location.hash.slice(1);
    if (VIEWS[v] && v !== view) { view = v; render(); }
  });

  boot();
})();
