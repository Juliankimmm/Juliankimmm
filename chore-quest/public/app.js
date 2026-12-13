/* Chore Quest — UI. Vanilla JS so it runs anywhere, including the Fire TV browser. */
(function () {
  'use strict';
  const L = window.ChoreLogic;
  const Icons = window.Icons || {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = o => JSON.parse(JSON.stringify(o));
  const today = () => L.ymd(new Date());
  const LOCAL_KEY = 'chorequest-state-v1';
  const TOKEN_KEY = 'chorequest-parent-token';
  const params = new URLSearchParams(location.search);
  const isTV = params.get('tv') === '1';           // big-screen display (Fire TV / monitor)
  const rotate = params.get('rotate') === '1';     // display cycles Today → Calendar → Standings when idle
  const clientId = Math.random().toString(36).slice(2, 10);
  const isPhone = /iPhone|Android.+Mobile/i.test(navigator.userAgent);

  let state = null;
  let mode = 'local';           // 'server' = shared family board, 'local' = this device only
  let view = 'today';
  let calOffset = 0;            // weeks from this week
  let parentUntil = 0;          // parent mode unlocked until (ms)
  let pinEntry = '';
  let modalActions = {};
  let lastRenderedDay = today();
  let lastInput = Date.now();
  let justDone = null;          // focus key of a row that was just checked (for a little pop)
  // Parent sign-in (server mode). A remembered phone keeps its token; shared screens keep it in memory only.
  let token = localStorage.getItem(TOKEN_KEY) || '';
  let remembered = !!token;
  let serverParent = false;
  let rememberChoice = isPhone && !isTV;
  let sessions = null, sessionsLoading = false, pinBusy = false;
  let es = null, lastPoll = 0, lastRotate = Date.now();

  const kidById = id => state.kids.find(k => k.id === id);
  const choreById = id => state.chores.find(c => c.id === id);
  const isParent = () => mode === 'server' ? serverParent && (remembered || Date.now() < parentUntil) : Date.now() < parentUntil;
  const pinLen = () => mode === 'server' ? (state.settings.pinLength || 4) : String(state.settings.parentPin || '1234').length;
  const pinIsDefault = () => mode === 'server' ? !!state.settings.pinIsDefault : String(state.settings.parentPin || '1234') === '1234';
  const fmtDay = (s, opts) => L.parseYmd(s).toLocaleDateString(undefined, opts || { weekday: 'short', month: 'short', day: 'numeric' });
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // ---------- visual helpers ----------
  const QUEST = 'var(--orange)', REWARD = 'var(--purple)', GOAL = 'var(--green)';
  function I(name, cls) {
    const body = Icons[name];
    if (!body) return `<span class="i emoji ${cls || ''}">${esc(name)}</span>`; // older data may still hold emoji
    return `<svg class="i ${cls || ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }
  const tile = (icon, color, cls) => `<span class="tile ${cls || ''}" style="--c:${color}">${I(icon)}</span>`;
  const mono = (kid, cls) => kid
    ? `<span class="mono ${cls || ''}" style="--c:${esc(kid.color)}" aria-hidden="true">${esc((kid.name || '?').trim().charAt(0).toUpperCase())}</span>`
    : `<span class="mono ${cls || ''}" style="--c:var(--label-3)">?</span>`;
  function ring(p, inner) {
    const C = 2 * Math.PI * 18;
    return `<span class="ring-wrap"><svg class="ring" viewBox="0 0 44 44" aria-hidden="true"><circle class="track" cx="22" cy="22" r="18"/>
      <circle class="val" cx="22" cy="22" r="18" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${(C * (1 - Math.max(0, Math.min(1, p)))).toFixed(2)}"/></svg>
      <span class="ring-label">${inner}</span></span>`;
  }
  const pageHead = (title, sub, right) => `<div class="page-head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${right || ''}</div>`;

  // =====================================================================
  // Data: shared server if there is one, otherwise this device's storage
  // =====================================================================
  async function boot() {
    if (isTV) document.documentElement.classList.add('tv');
    try {
      const r = await api('api/state');
      if (r.ok) { const d = await r.json(); state = d.state; mode = 'server'; setParent(d.parent); }
    } catch (_) { /* no server — fine */ }
    if (!state) {
      mode = 'local';
      try { state = L.migrate(JSON.parse(localStorage.getItem(LOCAL_KEY))); } catch (_) { state = null; }
      if (!state) { state = L.defaultState(today()); saveLocal(); }
    }
    const hashView = location.hash.slice(1);
    if (VIEWS[hashView]) view = hashView;
    history.replaceState({ view }, '', '#' + view);
    render();
    if (mode === 'server') connectEvents();
    setInterval(tick, 3000);
    // Browsers only allow sound after the first tap/keypress on a page.
    const unlockAudio = () => { try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch (_) { /* ignore */ } };
    ['pointerdown', 'keydown'].forEach(t => document.addEventListener(t, unlockAudio, { once: true }));
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (mq.addEventListener) mq.addEventListener('change', applyTheme); else if (mq.addListener) mq.addListener(applyTheme);
    }
  }
  function saveLocal() { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(state)); } catch (_) { /* private mode */ } }

  function applyTheme() {
    const t = state.settings.theme || 'auto';
    const sysDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const dark = t === 'dark' || (t === 'auto' && (isTV || sysDark));
    document.documentElement.classList.toggle('dark', dark);
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.content = dark ? '#161617' : '#f5f5f7';
  }

  function api(path, opts) {
    opts = opts || {};
    const headers = { 'X-Client-Id': clientId };
    if (opts.body) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    return fetch(path, Object.assign({ cache: 'no-store' }, opts, { headers }));
  }
  function setParent(flag) {
    serverParent = !!flag;
    if (!flag && token) { token = ''; remembered = false; localStorage.removeItem(TOKEN_KEY); sessions = null; }
  }
  async function refresh() {
    lastPoll = Date.now();
    try {
      const r = await api('api/state?v=' + state.version);
      if (r.status === 200) { const d = await r.json(); state = d.state; setParent(d.parent); render(); }
    } catch (_) { /* offline for a moment */ }
  }
  // Live updates: the server pushes a note whenever anything changes, so a tap on a phone shows on the TV right away.
  function connectEvents() {
    if (!window.EventSource) return;
    es = new EventSource('api/events');
    es.onmessage = async e => {
      let d; try { d = JSON.parse(e.data); } catch (_) { return; }
      if (d.version !== state.version) await refresh();
      if (d.origin && d.origin !== clientId) remoteEvent(d);
    };
  }
  function remoteEvent(d) {
    if (d.type === 'complete' && d.entry && d.entry.date === today()) {
      const chore = choreById(d.entry.choreId), kid = kidById(d.entry.kidId);
      if (!chore || !kid) return;
      if (isTV) celebrate(chore, kid, d.fullClear);
      else toast(`${kid.name} completed ${chore.title}`, 'good');
    } else if (d.type === 'redeem' && d.redemption && isTV) {
      const kid = kidById(d.redemption.kidId);
      if (kid) hud(d.redemption.title, `${kid.name} redeemed a reward`, 'gift', 'var(--purple)', true);
    }
  }

  async function tick() {
    // With live updates connected, poll only as a slow safety net.
    if (mode === 'server' && !(es && es.readyState === 1 && Date.now() - lastPoll < 15000)) await refresh();
    if (today() !== lastRenderedDay) render(); // midnight rollover
    const idle = Date.now() - lastInput;
    if (!$('#modal').hidden) return;
    if (rotate && idle > 60000) {
      // Hands-free display: cycle the main screens every 30 seconds.
      if (Date.now() - lastRotate > 30000) {
        const order = ['today', 'calendar', 'leaders'];
        view = order[(order.indexOf(view) + 1) % order.length];
        lastRotate = Date.now(); calOffset = 0;
        render(); window.scrollTo(0, 0);
      }
      return;
    }
    // Idle for 3 minutes → sign out of parent mode (unless this is a parent's own phone) and return to Today.
    if (idle > 180000 && !remembered && (view !== 'today' || isParent())) {
      if (isParent()) lockParent();
      go('today');
    }
  }

  async function dispatch(type, payload) {
    payload = Object.assign({ today: today() }, payload || {});
    if (mode === 'server') {
      try {
        const r = await api('api/action', { method: 'POST', body: JSON.stringify({ type, payload }) });
        const data = await r.json();
        if (data.state) state = data.state;
        if ('parent' in data) setParent(data.parent);
        render();
        if (!r.ok) { toast(data.error || 'That didn\'t work.', 'bad'); return null; }
        return data.result;
      } catch (e) {
        toast('Can\'t reach the Chore Quest server.', 'bad');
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
    ['today', 'list-checks', 'Today'],
    ['calendar', 'calendar', 'Calendar'],
    ['leaders', 'chart-no-axes-column', 'Standings'],
    ['shop', 'gift', 'Rewards'],
    ['parent', 'lock', 'Parents'],
  ];

  function render() {
    lastRenderedDay = today();
    applyTheme();
    const active = document.activeElement;
    const focusKey = active && active.dataset ? active.dataset.fk : null;
    const scrollY = window.scrollY;

    const pending = state.log.filter(e => e.status === 'pending').length + state.redemptions.filter(r => r.status === 'pending').length;
    $('#nav').innerHTML = NAV.map(([id, icon, label]) => {
      const ic = id === 'parent' && isParent() ? 'lock-open' : icon;
      const dot = id === 'parent' && pending ? `<span class="count">${pending}</span>` : '';
      return `<button data-act="nav" data-view="${id}" data-fk="nav-${id}" class="${view === id ? 'active' : ''}" aria-current="${view === id ? 'page' : 'false'}" aria-label="${label}">${I(ic)}<span class="nl">${label}</span>${dot}</button>`;
    }).join('');
    $('#view').innerHTML = VIEWS[view]();

    if (justDone) {
      const el = $(`[data-fk="${CSS.escape(justDone)}"]`);
      if (el) el.classList.add('just-done');
      justDone = null;
    }
    if (focusKey) {
      const el = $(`[data-fk="${CSS.escape(focusKey)}"]`);
      if (el) el.focus({ preventScroll: true });
    }
    window.scrollTo(0, scrollY);
  }

  function go(v) {
    if (!VIEWS[v]) return;
    if (v !== view) history.pushState({ view: v }, '', '#' + v);
    view = v; pinEntry = '';
    render();
    window.scrollTo(0, 0);
  }

  function greeting() {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  }

  // ---------- TODAY ----------
  function goalWho(g) {
    const kid = g.kidId && kidById(g.kidId);
    const who = kid ? kid.name : 'Team goal';
    return g.period === 'week' ? `${who} · this week` : `${who} · since ${fmtDay(g.createdOn, { month: 'short', day: 'numeric' })}`;
  }
  function goalCards(d) {
    const goals = L.activeGoals(state);
    if (!goals.length) return '';
    return `<div class="goals">${goals.map(g => {
      const p = L.goalProgress(state, g, d);
      const kid = g.kidId && kidById(g.kidId);
      const color = kid ? esc(kid.color) : GOAL;
      const sub = p.reached ? (kid ? `Goal reached. Well done, ${esc(kid.name)}.` : 'Goal reached. Nice teamwork.') : esc(goalWho(g));
      return `<section class="card goal ${p.reached ? 'is-reached' : ''}" style="--c:${color}">
      ${tile(p.reached ? 'check' : g.icon, color, 'lg')}
      <div class="goal-main">
        <div class="goal-top">
          <div><div class="goal-title">${esc(g.title)}</div><div class="goal-sub">${sub}</div></div>
          <div class="tnum"><b>${Math.min(p.total, p.target)}</b> <span class="goal-sub">of ${p.target}</span></div>
        </div>
        <div class="bar"><span style="width:${Math.round(p.progress * 100)}%"></span></div>
      </div>
    </section>`;
    }).join('')}</div>`;
  }

  function taskRow(chore, kid, date) {
    const e = L.findEntry(state, chore, date, kid.id);
    const cls = !e ? 'todo' : e.status === 'approved' ? 'done' : 'pending';
    const mark = !e ? '' : e.status === 'approved' ? I('check') : I('clock');
    const fk = `t-${kid.id}-${chore.id}`;
    const label = !e ? 'Mark done' : e.status === 'approved' ? 'Done' : 'Awaiting approval';
    return `<li><button class="row task ${cls}" data-act="task" data-chore="${chore.id}" data-kid="${kid.id}" data-date="${date}" data-fk="${fk}" aria-label="${esc(chore.title)}: ${label}">
      <span class="check">${mark}</span>
      ${tile(chore.icon, esc(kid.color), 'sm')}
      <span class="row-text"><span class="row-title">${esc(chore.title)}</span>${e && e.status === 'pending' ? '<span class="row-sub warn">Awaiting approval</span>' : ''}</span>
      <span class="row-trail">+${chore.points}</span>
    </button></li>`;
  }

  function viewToday() {
    const d = today();
    const head = pageHead('Today', `${greeting()}. ${fmtDay(d, { weekday: 'long', month: 'long', day: 'numeric' })}`,
      isParent() ? `<span class="status-note" title="Chores you check off are approved right away">${I('lock-open')} Parent mode · your check-offs count right away</span>` : '');
    if (!state.kids.length) {
      return head + goalCards(d) + `<div class="card empty" style="margin-top:1rem"><b>No family members yet</b>Open Parents to add your kids.</div>`;
    }
    const members = state.kids.map(kid => {
      const s = L.kidStats(state, kid.id, d);
      const tasks = L.kidTasks(state, kid.id, d);
      const done = tasks.filter(t => L.findEntry(state, t, d, kid.id)).length;
      const clear = tasks.length > 0 && done === tasks.length;
      const ringInner = clear ? I('check') : `${done}/${tasks.length}`;
      return `<article class="card member" style="--c:${esc(kid.color)}">
        <header class="member-head">
          ${mono(kid, 'lg')}
          <div class="member-id"><h2>${esc(kid.name)}</h2><p>Level ${s.level.level} · ${esc(s.level.title)}</p></div>
          ${tasks.length ? ring(done / tasks.length, ringInner) : ''}
        </header>
        <div class="stats">
          <div class="stat"><span class="stat-label">Points</span><span class="stat-val">${s.coins}</span></div>
          <div class="stat"><span class="stat-label">Streak</span><span class="stat-val">${s.streak}<small>${s.streak === 1 ? 'day' : 'days'}</small></span></div>
          <div class="stat"><span class="stat-label">Next level</span><span class="stat-val">${s.level.xpForNext - s.level.xpIntoLevel}<small>XP</small></span></div>
        </div>
        ${tasks.length ? `<ul class="list">${tasks.map(t => taskRow(t, kid, d)).join('')}</ul>` : '<div class="rest">Nothing scheduled today. Try a bonus quest.</div>'}
        ${clear ? `<div class="allclear">${I('circle-check')} All done for today · +${state.settings.fullClearBonus} bonus</div>` : ''}
        ${s.badges.length ? `<div class="achievements">${s.badges.map(b => `<span title="${esc(b.name)}: ${esc(b.desc)}">${tile(b.icon, 'var(--gold)', 'sm')}</span>`).join('')}</div>` : ''}
      </article>`;
    }).join('');

    const qs = L.quests(state, d).concat(L.sharedTasks(state, d));
    const cards = qs.map(q => {
      const e = L.findEntry(state, q, d, null);
      const who = e ? kidById(e.kidId) : null;
      const allowed = L.isShared(q) ? 'Open to everyone' : 'For ' + q.assignees.map(id => (kidById(id) || {}).name).filter(Boolean).join(' or ');
      let status = `<span class="dot"></span>${esc(allowed)}`;
      let cls = '';
      if (e) {
        cls = e.status === 'approved' ? 'is-done' : 'is-pending';
        status = `${mono(who, 'xs')} ${esc(who ? who.name : 'Someone')} · ${e.status === 'approved' ? 'completed' : 'awaiting approval'}`;
      }
      return `<button class="card quest ${cls}" data-act="quest" data-chore="${q.id}" data-date="${d}" data-fk="q-${q.id}">
        <div class="quest-top">${tile(e && e.status === 'approved' ? 'check' : q.icon, e && e.status === 'approved' ? 'var(--green)' : QUEST)}<span class="quest-pts">+${q.points}</span></div>
        <span class="quest-title">${esc(q.title)}</span>
        <span class="quest-status">${status}</span>
      </button>`;
    }).join('');

    return `${head}${goalCards(d)}
      <div class="members">${members}</div>
      <div class="section-head"><h2>Bonus Quests</h2><p>Extra jobs for extra points. The first to finish earns them.</p></div>
      ${qs.length ? `<div class="quests">${cards}</div>` : '<div class="card empty">No bonus quests today.</div>'}`;
  }

  // ---------- CALENDAR ----------
  function viewCalendar() {
    const d = today();
    const ws = L.addDays(L.weekStart(d), calOffset * 7);
    const days = Array.from({ length: 7 }, (_, i) => L.addDays(ws, i));
    const range = `${fmtDay(days[0], { month: 'long', day: 'numeric' })} – ${fmtDay(days[6], { month: 'long', day: 'numeric', year: 'numeric' })}`;
    const title = calOffset === 0 ? 'This Week' : calOffset === 1 ? 'Next Week' : calOffset === -1 ? 'Last Week' : 'Calendar';

    const ev = (chore, kid, date) => {
      const e = L.findEntry(state, chore, date, kid ? kid.id : null);
      let cls = '', mark = '';
      if (e) { cls = e.status === 'approved' ? 'done' : 'pending'; mark = I(e.status === 'approved' ? 'check' : 'clock'); }
      else if (date < d) { cls = 'missed'; }
      const quest = chore.type === 'bonus' || !kid;
      if (quest) {
        cls += ' ev-q';
        if (e) mark = mono(kidById(e.kidId), 'xs') + mark;
      }
      const color = quest ? QUEST : esc(kid.color);
      return `<button class="ev ${cls}" style="--c:${color}" data-act="calchip" data-chore="${chore.id}" data-kid="${kid ? kid.id : ''}" data-date="${date}" data-fk="c-${chore.id}-${kid ? kid.id : 'q'}-${date}" title="${esc(chore.title)} · +${chore.points}">
        <span class="ev-title">${esc(chore.title)}</span>${mark}</button>`;
    };

    const head = days.map(x => `<th class="${x === d ? 'is-today' : ''}"><span class="dow">${L.DAY_NAMES[L.dayOfWeek(x)]}</span><span class="dnum">${L.parseYmd(x).getDate()}</span></th>`).join('');
    const cell = (x, inner) => `<td class="${x === d ? 'is-today' : ''}">${inner}</td>`;
    const rows = state.kids.map(kid => `<tr>
        <td><div class="cal-who">${mono(kid, 'sm')}${esc(kid.name)}</div></td>
        ${days.map(x => cell(x, L.kidTasks(state, kid.id, x).map(c => ev(c, kid, x)).join('') || '<span class="free">Free</span>')).join('')}
      </tr>`).join('');
    const questRow = `<tr><td><div class="cal-who">${tile('zap', QUEST, 'sm')}Quests</div></td>
        ${days.map(x => cell(x, L.quests(state, x).concat(L.sharedTasks(state, x)).map(c => ev(c, null, x)).join(''))).join('')}</tr>`;

    const toolbar = `<div class="toolbar">
        <button class="btn icon" data-act="cal" data-dir="-1" data-fk="cal-prev" aria-label="Previous week">${I('chevron-left')}</button>
        <button class="btn" data-act="cal" data-dir="0" data-fk="cal-now">Today</button>
        <button class="btn icon" data-act="cal" data-dir="1" data-fk="cal-next" aria-label="Next week">${I('chevron-right')}</button>
      </div>`;
    return `${pageHead(title, range, toolbar)}
      <div class="card cal-card"><div class="cal-scroll"><table class="cal"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}${questRow}</tbody></table></div></div>
      <div class="legend">
        <span style="color:var(--green)">${I('check')}<span style="color:var(--label-2)">Done</span></span>
        <span style="color:var(--orange)">${I('clock')}<span style="color:var(--label-2)">Awaiting approval</span></span>
        <span><s>Missed</s></span><span>${tile('zap', QUEST, 'sm')} Bonus quest</span>
        ${isParent() ? `<span>${I('lock-open')} Parent mode: select any item to mark it done or undo it.</span>` : ''}
      </div>`;
  }

  // ---------- STANDINGS ----------
  function viewLeaders() {
    const d = today();
    const stats = state.kids.map(k => ({ kid: k, s: L.kidStats(state, k.id, d) }));
    const board = (icon, color, title, sub, sorted, valFn, barFn) => `<section class="card board">
      <div class="board-head">${tile(icon, color)}<div><h3>${title}</h3><p>${sub}</p></div></div>
      ${sorted.map((x, i) => `<div class="rank" style="--c:${esc(x.kid.color)}">
        <span class="rank-n ${i === 0 && sorted.length > 1 ? 'first' : ''}">${i + 1}</span>${mono(x.kid, 'sm')}
        <div class="rank-main"><div class="rank-top"><span class="rank-name">${esc(x.kid.name)}</span><span class="rank-val">${valFn(x)}</span></div>
        ${barFn ? `<div class="bar"><span style="width:${Math.round(Math.min(1, barFn(x)) * 100)}%"></span></div>` : ''}</div>
      </div>`).join('') || '<div class="empty">Add family members to start.</div>'}</section>`;

    const byPts = stats.slice().sort((a, b) => b.s.weekPoints - a.s.weekPoints);
    const maxPts = Math.max(1, ...stats.map(x => x.s.weekPoints));
    const byPct = stats.slice().sort((a, b) => b.s.weekPct - a.s.weekPct || b.s.weekDone - a.s.weekDone);
    const byQuests = stats.slice().sort((a, b) => b.s.weekQuests - a.s.weekQuests);
    const maxQ = Math.max(1, ...stats.map(x => x.s.weekQuests));
    const byLevel = stats.slice().sort((a, b) => b.s.xp - a.s.xp);

    const lastSat = L.addDays(L.weekStart(d), -1);
    const last = state.kids.map(k => ({ kid: k, pts: L.kidStats(state, k.id, lastSat).weekPoints })).sort((a, b) => b.pts - a.pts);
    const champ = last.length && last[0].pts > 0
      ? `<section class="card banner">${tile('trophy', 'var(--gold)', 'lg')}<div><b>${esc(last[0].kid.name)} won last week</b> with ${last[0].pts} points.
          <p>A new week started Sunday. Anyone can take it.</p></div></section>` : '';

    return `${pageHead('Standings', 'This week · resets every Sunday')}${champ}${goalCards(d)}
      <div class="boards" style="margin-top:1.1rem">
        ${board('star', 'var(--accent)', 'Points', 'Chores and quests this week', byPts, x => x.s.weekPoints, x => x.s.weekPoints / maxPts)}
        ${board('target', 'var(--green)', 'Reliability', 'Share of your own chores done. Fair at every age.', byPct, x => `${Math.round(x.s.weekPct * 100)}%`, x => x.s.weekPct)}
        ${board('zap', QUEST, 'Quests', 'Bonus quests finished this week', byQuests, x => x.s.weekQuests, x => x.s.weekQuests / maxQ)}
        ${board('award', 'var(--purple)', 'Level', 'Lifetime XP. It never goes down.', byLevel, x => `Level ${x.s.level.level}`, x => x.s.level.progress)}
      </div>`;
  }

  // ---------- REWARDS ----------
  function viewShop() {
    const d = today();
    const balances = state.kids.map(k => `<div class="card balance">${mono(k, 'lg')}<div><div class="lbl">${esc(k.name)}</div>
      <div class="big">${L.kidStats(state, k.id, d).coins}</div><div class="lbl">points available</div></div></div>`).join('');
    const rewards = state.rewards.slice().sort((a, b) => a.cost - b.cost).map(r => `<div class="card reward">
      ${tile(r.icon, REWARD, 'lg')}
      <span class="reward-title">${esc(r.title)}</span>
      <span class="reward-cost">${r.cost} points</span>
      <button class="btn" data-act="reward" data-reward="${r.id}" data-fk="r-${r.id}">Redeem</button></div>`).join('');
    const open = state.redemptions.filter(r => !r.fulfilled).slice().reverse().map(r => {
      const k = kidById(r.kidId);
      return `<div class="row has-lead">${tile(r.icon, REWARD, 'sm')}
        <span class="row-text"><span class="row-title">${esc(r.title)}</span><span class="row-sub">${esc(k ? k.name : 'Someone')} · ${r.cost} points</span></span>
        <span class="row-trail" style="color:${r.status === 'pending' ? 'var(--orange)' : 'var(--green)'}">${I(r.status === 'pending' ? 'clock' : 'circle-check')}${r.status === 'pending' ? 'Awaiting approval' : 'Approved'}</span></div>`;
    }).join('');
    return `${pageHead('Rewards', 'Save up points and spend them on something you choose')}
      <div class="balances">${balances}</div>
      <div class="section-head"><h2>Shop</h2></div>
      ${rewards ? `<div class="rewards">${rewards}</div>` : '<div class="card empty">No rewards yet. Parents can add them.</div>'}
      ${open ? `<div class="section-head"><h2>Requests</h2></div><div class="card list-card">${open}</div>` : ''}`;
  }

  // ---------- PARENTS ----------
  function viewParent() {
    if (!isParent()) {
      const len = Math.max(4, pinLen());
      return `<section class="passcode" id="pinpad">
        ${tile('lock', 'var(--accent)', 'lg solid')}
        <h2>Enter Passcode</h2><p>Parents only</p>
        <div class="pin-dots">${Array.from({ length: len }, (_, i) => `<span class="${i < pinEntry.length ? 'on' : ''}"></span>`).join('')}</div>
        <div class="pin-keys">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-act="pin" data-n="${n}" data-fk="pin-${n}">${n}</button>`).join('')}
          <button class="ghost" data-act="pin" data-n="ok" data-fk="pin-ok" aria-label="Enter">${I('check')}</button>
          <button data-act="pin" data-n="0" data-fk="pin-0">0</button>
          <button class="ghost" data-act="pin" data-n="clear" data-fk="pin-c" aria-label="Delete">${I('chevron-left')}</button>
        </div>
        ${mode === 'server' ? `<button class="remember" role="switch" aria-checked="${rememberChoice}" data-act="rememberToggle" data-fk="remember">
          <span class="switch ${rememberChoice ? 'on' : ''}"></span><span>Keep me signed in on this device</span></button>
          <p class="pin-hint" style="margin-top:.5rem">Turn this on for your own phone, not for the TV or a shared tablet.</p>` : ''}
        ${pinIsDefault() ? '<p class="pin-hint">The default passcode is 1234. Change it in Settings.</p>' : ''}
      </section>`;
    }
    const d = today();
    const S = state.settings;
    const pendingTasks = state.log.filter(e => e.status === 'pending').sort((a, b) => a.ts - b.ts);
    const pendingReds = state.redemptions.filter(r => r.status === 'pending');
    const toGive = state.redemptions.filter(r => r.status === 'approved' && !r.fulfilled);
    const chev = `<span class="row-trail">${I('chevron-right', 'chev')}</span>`;
    const group = (title, inner, foot, right) => `<section class="group">
      <div class="group-head"><h3>${title}</h3>${right || ''}</div>
      <div class="card list-card">${inner}</div>${foot ? `<p class="group-foot">${foot}</p>` : ''}</section>`;

    const approvals = pendingTasks.map(e => {
      const c = choreById(e.choreId) || { icon: 'star', title: 'Deleted chore' };
      const k = kidById(e.kidId);
      return `<div class="row has-lead">${mono(k)}
        <span class="row-text"><span class="row-title">${esc(c.title)}</span><span class="row-sub">${esc(k ? k.name : '?')} · ${e.date === d ? 'Today' : fmtDay(e.date)} · +${e.points}</span></span>
        <span class="actions"><button class="btn green" data-act="approve" data-id="${e.id}" data-fk="ap-${e.id}">Approve</button>
        <button class="btn" data-act="reject" data-id="${e.id}" data-fk="rj-${e.id}">Decline</button></span></div>`;
    }).join('') + pendingReds.map(r => {
      const k = kidById(r.kidId);
      return `<div class="row has-lead">${tile(r.icon, REWARD)}
        <span class="row-text"><span class="row-title">${esc(r.title)}</span><span class="row-sub">${esc(k ? k.name : '?')} · reward · ${r.cost} points</span></span>
        <span class="actions"><button class="btn green" data-act="approveRed" data-id="${r.id}" data-fk="ar-${r.id}">Approve</button>
        <button class="btn" data-act="rejectRed" data-id="${r.id}" data-fk="rr-${r.id}">Refund</button></span></div>`;
    }).join('');

    const giveList = toGive.map(r => {
      const k = kidById(r.kidId);
      return `<div class="row has-lead">${tile(r.icon, REWARD)}
        <span class="row-text"><span class="row-title">${esc(r.title)}</span><span class="row-sub">${esc(k ? k.name : '?')}</span></span>
        <span class="actions"><button class="btn" data-act="fulfill" data-id="${r.id}" data-fk="fu-${r.id}">Mark as Given</button></span></div>`;
    }).join('');

    const members = state.kids.map(k => {
      const s = L.kidStats(state, k.id, d);
      return `<div class="row has-lead">${mono(k)}
        <span class="row-text"><span class="row-title">${esc(k.name)}</span><span class="row-sub">Level ${s.level.level} · ${s.coins} points · ${plural(s.streak, 'day')} streak</span></span>
        <span class="actions"><button class="btn" data-act="points" data-kid="${k.id}" data-fk="pt-${k.id}">Adjust Points</button>
        <button class="btn" data-act="editKid" data-kid="${k.id}" data-fk="ek-${k.id}">Edit</button></span></div>`;
    }).join('') + `<button class="row add-row" data-act="editKid" data-kid="" data-fk="addkid">${I('plus')} Add Family Member</button>`;

    const choreRow = c => `<button class="row has-lead" data-act="editChore" data-chore="${c.id}" data-fk="ec-${c.id}">
        ${tile(c.icon, c.type === 'bonus' ? QUEST : 'var(--accent)')}
        <span class="row-text"><span class="row-title">${esc(c.title)}</span><span class="row-sub">${scheduleText(c)} · ${esc(assigneeText(c))}</span></span>
        <span class="row-trail">+${c.points}${I('chevron-right', 'chev')}</span></button>`;
    const goalRows = L.activeGoals(state).map(g => {
      const p = L.goalProgress(state, g, d);
      const kid = g.kidId && kidById(g.kidId);
      return `<button class="row has-lead" data-act="editGoal" data-goal="${g.id}" data-fk="eg-${g.id}">
        ${tile(g.icon, kid ? esc(kid.color) : GOAL)}
        <span class="row-text"><span class="row-title">${esc(g.title)}</span>
          <span class="row-sub ${p.reached ? 'ok' : ''}">${esc(goalWho(g))} · ${p.reached ? 'Reached' : `${p.total} of ${p.target}`}</span></span>
        <span class="row-trail">${p.target} pts${I('chevron-right', 'chev')}</span></button>`;
    }).join('') + `<button class="row add-row" data-act="editGoal" data-goal="" data-fk="addgoal">${I('plus')} Add Goal</button>`;
    const live = state.chores.filter(c => !c.archived);
    const routines = live.filter(c => c.type === 'routine').map(choreRow).join('') +
      `<button class="row add-row" data-act="editChore" data-chore="" data-type="routine" data-fk="addch">${I('plus')} Add Chore</button>`;
    const quests = live.filter(c => c.type === 'bonus').map(choreRow).join('') +
      `<button class="row add-row" data-act="editChore" data-chore="" data-type="bonus" data-fk="addq">${I('plus')} Add Bonus Quest</button>`;
    const rewards = state.rewards.slice().sort((a, b) => a.cost - b.cost).map(r => `<button class="row has-lead" data-act="editReward" data-reward="${r.id}" data-fk="er-${r.id}">
        ${tile(r.icon, REWARD)}<span class="row-text"><span class="row-title">${esc(r.title)}</span></span>
        <span class="row-trail">${r.cost} pts${I('chevron-right', 'chev')}</span></button>`).join('') +
      `<button class="row add-row" data-act="editReward" data-reward="" data-fk="addrw">${I('plus')} Add Reward</button>`;

    const sw = (key, title, sub) => `<button class="row" role="switch" aria-checked="${!!S[key]}" data-act="setting" data-key="${key}" data-fk="s-${key}">
        <span class="row-text"><span class="row-title">${title}</span><span class="row-sub">${sub}</span></span><span class="switch ${S[key] ? 'on' : ''}"></span></button>`;
    const theme = S.theme || 'auto';
    const settings = sw('requireApproval', 'Require Approval', 'Points count once a parent approves each check-off') +
      sw('sound', 'Sounds', 'Play a soft chime when a chore is completed') +
      `<div class="row"><span class="row-text"><span class="row-title">Appearance</span><span class="row-sub">${isTV ? 'TV mode uses Dark when set to Auto' : 'Auto follows this device'}</span></span>
        <span class="seg" style="width:13rem">${['auto', 'light', 'dark'].map(t => `<button class="${theme === t ? 'on' : ''}" data-act="theme" data-v="${t}" data-fk="th-${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</span></div>` +
      `<button class="row" data-act="editSettings" data-fk="s-edit"><span class="row-text"><span class="row-title">Family Name and Bonus</span>
        <span class="row-sub">${esc(S.familyName)} · all-done bonus +${S.fullClearBonus}</span></span>${chev}</button>` +
      `<button class="row" data-act="editPin" data-fk="s-pin"><span class="row-text"><span class="row-title">Change Passcode</span>
        <span class="row-sub">${pinIsDefault() ? 'Still set to the default, 1234' : 'Shared by both parents · changing it keeps phones signed in'}</span></span>${chev}</button>`;
    const data = `<button class="row" data-act="export" data-fk="s-exp"><span class="row-text"><span class="row-title">Export Backup</span><span class="row-sub">Download everything as a file</span></span>${I('download', 'chev')}</button>
      <button class="row" data-act="import" data-fk="s-imp"><span class="row-text"><span class="row-title">Restore from Backup</span><span class="row-sub">Replace everything with a backup file</span></span>${I('upload', 'chev')}</button>`;

    const status = `<span class="status-note"><span class="status-dot ${mode === 'server' ? '' : 'local'}"></span>${mode === 'server' ? 'Synced across devices' : 'This device only'}
      <button class="btn" data-act="lock" data-fk="lock">${I('lock')} ${remembered ? 'Sign Out' : 'Lock'}</button></span>`;
    if (mode === 'server' && sessions === null) loadSessions();
    const devices = mode !== 'server' ? '' : (sessions || []).slice().sort((a, b) => b.current - a.current || b.lastSeen - a.lastSeen).map(x => `<div class="row has-lead">
        ${tile(/tv/i.test(x.name) ? 'tv' : 'smartphone', 'var(--accent)')}
        <span class="row-text"><span class="row-title">${esc(x.name)}${x.current ? ' (this device)' : ''}</span>
          <span class="row-sub">${x.remember ? 'Stays signed in' : 'Signs out after 15 idle minutes'} · since ${fmtDay(L.ymd(new Date(x.created)))}</span></span>
        ${x.current ? '' : `<span class="actions"><button class="btn" data-act="revoke" data-id="${x.id}" data-fk="rv-${x.id}">Sign Out</button></span>`}</div>`).join('');
    return `${pageHead('Parents', 'Approvals, family members, chores and rewards', status)}
      <div class="columns">
        <div>
          ${group('Waiting for Approval', approvals || '<div class="row"><span class="row-text row-sub">You\'re all caught up.</span></div>', '',
            pendingTasks.length + pendingReds.length > 1 ? '<button class="btn green" data-act="approveAll" data-fk="apall">Approve All</button>' : '')}
          ${giveList ? group('Rewards to Hand Out', giveList) : ''}
          ${group('Family', members)}
          ${group('Goals', goalRows, 'Goals are extra milestones. Points still count toward rewards, too. Team goals add up everyone\'s points.')}
          ${group('Rewards', rewards, 'Experiences and privileges tend to motivate longer than things.')}
        </div>
        <div>
          ${group('Everyday Chores', routines)}
          ${group('Bonus Quests', quests, 'Jobs beyond the usual list. They\'re worth more, and the first to finish earns the points.')}
          ${mode === 'server' ? group('Signed-In Devices', devices || '<div class="row"><span class="row-text row-sub">Loading…</span></div>',
            'Share the passcode with the other parent. Each phone signs in once with "Keep me signed in" turned on.') : ''}
          ${group('Settings', settings)}
          ${group('Data', data, mode === 'server' ? 'The server also keeps 14 days of automatic backups.' : 'Data is saved in this browser only. See the README to sync the TV, tablets and phones.')}
        </div>
      </div>`;
  }

  function scheduleText(c) {
    if (c.repeat === 'daily') return 'Every day';
    if (c.repeat === 'once') return 'Once, ' + fmtDay(c.date);
    const days = (c.days || []).slice().sort();
    if (days.join() === '1,2,3,4,5') return 'Weekdays';
    if (days.join() === '0,6') return 'Weekends';
    return days.map(x => L.DAY_NAMES[x]).join(', ');
  }
  function assigneeText(c) {
    if (L.isShared(c)) return 'Anyone';
    return c.assignees.map(id => (kidById(id) || {}).name).filter(Boolean).join(', ') || 'Nobody';
  }

  const VIEWS = { today: viewToday, calendar: viewCalendar, leaders: viewLeaders, shop: viewShop, parent: viewParent };

  // =====================================================================
  // Sheets and alerts
  // =====================================================================
  function openModal(html, actions) {
    const m = $('#modal');
    modalActions = actions || {};
    m.innerHTML = html;
    m.hidden = false;
    // one history entry while a popup is open, so the TV remote's Back button closes it
    if (!(history.state && history.state.modal)) history.pushState({ view, modal: true }, '', '#' + view);
    const first = $('[autofocus]', m) || $('input:not([type=hidden]), button', m);
    if (first) setTimeout(() => first.focus(), 30);
  }
  function closeModal() {
    const m = $('#modal');
    if (m.hidden) return;
    m.hidden = true; m.innerHTML = ''; modalActions = {};
    if (history.state && history.state.modal) history.replaceState({ view }, '', '#' + view);
  }
  function sheet(title, body, opts) {
    opts = opts || {};
    const del = opts.onDelete ? `<button class="danger-row" data-act="m" data-m="del">${opts.deleteLabel || 'Delete'}</button>` : '';
    openModal(`<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <header class="sheet-head"><button class="link" data-act="m" data-m="cancel">Cancel</button><h2>${title}</h2>
        ${opts.onSave ? `<button class="link" data-act="m" data-m="save">${opts.saveLabel || 'Save'}</button>` : '<span></span>'}</header>
      <div class="sheet-body">${body}${del}</div></div>`,
    Object.assign({ cancel: () => closeModal() }, opts.onSave ? { save: opts.onSave } : {}, opts.onDelete ? { del: opts.onDelete } : {}, opts.extra || {}));
  }
  function alertBox(title, body, okLabel, onOk, destructive) {
    openModal(`<div class="alert" role="alertdialog" aria-modal="true"><div class="alert-body"><h2>${title}</h2>${body ? `<p>${body}</p>` : ''}</div>
      <div class="alert-actions"><button data-act="m" data-m="cancel">Cancel</button>
      <button class="${destructive ? 'destructive' : ''}" data-act="m" data-m="ok" autofocus>${okLabel}</button></div></div>`,
    { ok: () => { closeModal(); onOk(); }, cancel: () => closeModal() });
  }

  function actionSheet(title, body, buttons) {
    const acts = { cancel: () => closeModal() };
    buttons.forEach((b, i) => { acts['b' + i] = () => { closeModal(); b.fn(); }; });
    openModal(`<div class="alert" role="alertdialog" aria-modal="true"><div class="alert-body"><h2>${title}</h2>${body ? `<p>${body}</p>` : ''}</div>
      <div class="alert-stack">${buttons.map((b, i) => `<button class="${b.bold ? 'bold' : ''} ${b.destructive ? 'destructive' : ''}" data-act="m" data-m="b${i}" ${i === 0 ? 'autofocus' : ''}>${b.label}</button>`).join('')}
      <button data-act="m" data-m="cancel">Cancel</button></div></div>`, acts);
  }

  function pickKid(title, kids, onPick, extraFn) {
    if (kids.length === 1 && !extraFn) return onPick(kids[0]);
    sheet(title, `<div class="pick-list">${kids.map((k, i) => {
      const extra = extraFn ? extraFn(k) : { html: '', disabled: false };
      return `<button class="row" data-act="m" data-m="pick" data-kid="${k.id}" ${extra.disabled ? 'disabled' : ''} ${i === 0 && !extra.disabled ? 'autofocus' : ''}>
        ${mono(k)}<span class="row-text"><span class="row-title">${esc(k.name)}</span></span><span class="row-trail">${extra.html || I('chevron-right', 'chev')}</span></button>`;
    }).join('')}</div>`, { extra: { pick: ds => { closeModal(); onPick(kidById(ds.kid)); } } });
  }

  const ICON_SETS = {
    chore: ['bed-double', 'toothbrush', 'sparkles', 'brush-cleaning', 'spray-can', 'utensils', 'cooking-pot', 'dog', 'cat', 'fish', 'book-open', 'graduation-cap',
      'pencil', 'backpack', 'shirt', 'washing-machine', 'trash-2', 'recycle', 'shopping-cart', 'package', 'car', 'bike', 'leaf', 'sprout', 'flower-2', 'shovel',
      'snowflake', 'bath', 'droplets', 'sofa', 'house', 'hammer', 'music', 'dumbbell', 'baby', 'apple', 'star'],
    reward: ['film', 'gamepad-2', 'moon', 'pizza', 'ice-cream-cone', 'gift', 'ticket', 'tent', 'palette', 'popcorn', 'piggy-bank', 'smartphone', 'cake-slice', 'tv',
      'baseball', 'coffee', 'party-popper', 'rocket', 'heart', 'star', 'trophy', 'bike', 'music', 'book-open'],
  };
  const COLORS = ['#007AFF', '#FF2D55', '#34C759', '#FF9500', '#AF52DE', '#5856D6', '#30B0C7', '#FF3B30'];
  const iconPicker = (value, set) => `<div class="form-group"><span class="form-label">Icon</span>
    <input type="hidden" id="f-icon" value="${esc(value)}">
    <div class="icon-grid">${ICON_SETS[set].map(n => `<button type="button" class="${n === value ? 'on' : ''}" data-act="pickIcon" data-v="${n}" aria-label="${n}">${I(n)}</button>`).join('')}</div></div>`;
  const field = (label, html) => `<div class="form-group"><label class="form-label">${label}</label>${html}</div>`;

  function editKid(id) {
    const k = kidById(id) || { name: '', color: COLORS[state.kids.length % COLORS.length] };
    sheet(id ? 'Edit Family Member' : 'New Family Member', `
      ${field('Name', `<input class="input" type="text" id="f-name" value="${esc(k.name)}" maxlength="20" autofocus placeholder="Name">`)}
      <div class="form-group"><span class="form-label">Color</span><div class="colors">${COLORS.map(c => `<button type="button" style="--c:${c}" class="${c.toLowerCase() === String(k.color).toLowerCase() ? 'on' : ''}" data-act="color" data-c="${c}" aria-label="Color ${c}"></button>`).join('')}</div></div>`, {
      saveLabel: id ? 'Save' : 'Add',
      onSave: async () => {
        const on = $('.colors .on');
        const r = await dispatch('upsertKid', { kid: { id, name: $('#f-name').value, color: on ? on.dataset.c : k.color } });
        if (r) closeModal();
      },
      onDelete: id ? () => { closeModal(); alertBox(`Remove ${esc(k.name)}?`, 'They\'ll be removed from the board. Their history stays in backups.', 'Remove', () => dispatch('deleteKid', { kidId: id }), true); } : null,
      deleteLabel: 'Remove Family Member',
    });
  }

  function editChore(id, type) {
    const d = today();
    const c = choreById(id) || {
      title: '', icon: type === 'bonus' ? 'spray-can' : 'star', points: type === 'bonus' ? 20 : 5, type, repeat: type === 'bonus' ? 'once' : 'daily',
      days: [], date: d, assignees: type === 'bonus' ? [] : state.kids.map(k => k.id),
    };
    const isBonus = c.type === 'bonus';
    const seg = (group, opts, cur) => `<div class="seg">${opts.map(([v, l]) => `<button type="button" class="${cur === v ? 'on' : ''}" data-act="radio" data-group="${group}" data-v="${v}">${l}</button>`).join('')}</div>`;
    sheet(id ? 'Edit' : (isBonus ? 'New Bonus Quest' : 'New Chore'), `
      ${field('Title', `<input class="input" type="text" id="f-title" value="${esc(c.title)}" maxlength="40" autofocus placeholder="${isBonus ? 'Wash the car' : 'Make your bed'}">`)}
      <div class="row2">
        ${field('Points', `<input class="input" type="number" id="f-points" value="${c.points}" min="0" max="1000">`)}
        <div class="form-group"><span class="form-label">Type</span>${seg('type', [['routine', 'Everyday'], ['bonus', 'Bonus Quest']], c.type)}</div>
      </div>
      <div class="form-group"><span class="form-label">Repeat</span>${seg('repeat', [['daily', 'Every Day'], ['weekly', 'Certain Days'], ['once', 'Once']], c.repeat)}</div>
      <div class="form-group" id="f-days-wrap"><span class="form-label">Days</span><div class="seg" id="f-days">${L.DAY_NAMES.map((n, i) => `<button type="button" class="${(c.days || []).includes(i) ? 'on' : ''}" data-act="toggle" data-v="${i}">${n}</button>`).join('')}</div></div>
      <div class="form-group" id="f-date-wrap"><label class="form-label" for="f-date">Date</label><input class="input" type="date" id="f-date" value="${esc(c.date || d)}"></div>
      <div class="form-group"><span class="form-label">Assigned To</span><div class="chips" id="f-who">
        <button type="button" class="chip plain ${L.isShared(c) ? 'on' : ''}" data-act="whoAny">Anyone</button>
        ${state.kids.map(k => `<button type="button" class="chip ${(c.assignees || []).includes(k.id) ? 'on' : ''}" data-act="whoKid" data-v="${k.id}">${mono(k, 'xs')}${esc(k.name)}</button>`).join('')}
      </div><p class="hint">Choose people to give each their own copy, or Anyone so whoever finishes first earns the points.</p></div>
      ${iconPicker(c.icon, 'chore')}`, {
      onSave: async () => {
        const val = g => { const b = $(`[data-group="${g}"].on`); return b ? b.dataset.v : null; };
        const anyone = $('[data-act="whoAny"]').classList.contains('on');
        const chore = {
          id, title: $('#f-title').value, icon: $('#f-icon').value, points: $('#f-points').value,
          type: val('type'), repeat: val('repeat'),
          days: $$('#f-days .on').map(b => Number(b.dataset.v)), date: $('#f-date').value,
          assignees: anyone ? [] : $$('[data-act="whoKid"].on').map(b => b.dataset.v),
        };
        if (!anyone && !chore.assignees.length) return toast('Choose who it\'s assigned to.', 'bad');
        const r = await dispatch('upsertChore', { chore });
        if (r) closeModal();
      },
      onDelete: id ? () => { closeModal(); alertBox('Delete this chore?', 'Points already earned are kept.', 'Delete', () => dispatch('deleteChore', { choreId: id }), true); } : null,
      deleteLabel: isBonus ? 'Delete Bonus Quest' : 'Delete Chore',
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
    const r = state.rewards.find(x => x.id === id) || { title: '', icon: 'gift', cost: 50 };
    sheet(id ? 'Edit Reward' : 'New Reward', `
      ${field('Reward', `<input class="input" type="text" id="f-title" value="${esc(r.title)}" maxlength="40" autofocus placeholder="Pick the family movie">`)}
      ${field('Cost in Points', `<input class="input" type="number" id="f-cost" value="${r.cost}" min="1">`)}
      ${iconPicker(r.icon, 'reward')}`, {
      onSave: async () => {
        const res = await dispatch('upsertReward', { reward: { id, title: $('#f-title').value, icon: $('#f-icon').value, cost: $('#f-cost').value } });
        if (res) closeModal();
      },
      onDelete: id ? () => { closeModal(); dispatch('deleteReward', { rewardId: id }); } : null,
      deleteLabel: 'Delete Reward',
    });
  }

  function editPoints(kidId) {
    const k = kidById(kidId);
    sheet('Adjust Points', `
      <div class="form-group" style="display:flex;align-items:center;gap:.7rem">${mono(k, 'lg')}<div><b>${esc(k.name)}</b><div class="hint" style="margin:0">${L.kidStats(state, k.id, today()).coins} points available</div></div></div>
      ${field('Points', `<input class="input" type="number" id="f-amt" value="10" autofocus>`)}
      <div class="chips" style="margin:-.4rem 0 1.1rem">${[5, 10, 25, 50, -10].map(n => `<button type="button" class="chip plain" data-act="amt" data-v="${n}">${n > 0 ? '+' : ''}${n}</button>`).join('')}</div>
      ${field('Note', `<input class="input" type="text" id="f-why" maxlength="80" placeholder="Helped a neighbor without being asked">`)}
      <p class="hint">Use a minus sign to remove points. Surprise bonuses for good behavior work better than taking points away.</p>`, {
      saveLabel: 'Apply',
      onSave: async () => {
        const amount = Number($('#f-amt').value);
        const r = await dispatch('adjust', { kidId, amount, reason: $('#f-why').value });
        if (r) { closeModal(); if (amount > 0) hud(`+${amount}`, `Bonus for ${k.name}`, 'star', 'var(--gold)'); }
      },
    });
  }

  function editSettings() {
    const S = state.settings;
    sheet('Family Name and Bonus', `
      ${field('Family Name', `<input class="input" type="text" id="f-fam" value="${esc(S.familyName)}" maxlength="30">`)}
      ${field('All-Done Bonus', `<input class="input" type="number" inputmode="numeric" id="f-bonus" value="${S.fullClearBonus}" min="0">`)}
      <p class="hint">Extra points for finishing every chore on the day's list.</p>`, {
      onSave: async () => {
        const r = await dispatch('updateSettings', { settings: {
          familyName: $('#f-fam').value.slice(0, 30),
          fullClearBonus: Math.max(0, Math.round(Number($('#f-bonus').value) || 0)),
        } });
        if (r) closeModal();
      },
    });
  }

  function editGoal(id) {
    const g = (state.goals || []).find(x => x.id === id) || { title: '', icon: 'trophy', target: 200, kidId: '', period: 'week' };
    const who = [{ id: '', name: 'Everyone' }].concat(state.kids);
    sheet(id ? 'Edit Goal' : 'New Goal', `
      ${field('Goal', `<input class="input" type="text" id="f-title" value="${esc(g.title)}" maxlength="40" placeholder="e.g. Family pizza night" ${id ? '' : 'autofocus'}>`)}
      <div class="form-group"><span class="form-label">For</span><div class="chips">
        ${who.map(k => `<button type="button" class="chip ${k.id ? '' : 'plain'} ${g.kidId === k.id ? 'on' : ''}" data-act="radio" data-group="gwho" data-v="${k.id}">${k.id ? mono(k, 'xs') : ''}${esc(k.name)}</button>`).join('')}
      </div></div>
      <div class="form-group"><span class="form-label">Counts</span><div class="seg">
        <button type="button" class="${g.period === 'week' ? 'on' : ''}" data-act="radio" data-group="gper" data-v="week">Every Week</button>
        <button type="button" class="${g.period === 'once' ? 'on' : ''}" data-act="radio" data-group="gper" data-v="once">One Time</button>
      </div></div>
      ${field('Target Points', `<input class="input" type="number" inputmode="numeric" id="f-target" value="${g.target}" min="1">`)}
      <p class="hint" style="margin:-.4rem .2rem 1.2rem">Every Week counts points earned Sunday to Saturday, then starts over. One Time counts from today until it's reached. Everyone adds up all the kids' points as a team.</p>
      ${iconPicker(Icons[g.icon] ? g.icon : 'trophy', 'reward')}`, {
      onSave: async () => {
        const on = $('[data-group="gwho"].on');
        const per = $('[data-group="gper"].on');
        const r = await dispatch('upsertGoal', { goal: { id: id || undefined, title: $('#f-title').value, icon: $('#f-icon').value,
          target: $('#f-target').value, kidId: on ? on.dataset.v : '', period: per ? per.dataset.v : 'week' } });
        if (r) closeModal();
      },
      onDelete: id ? () => { closeModal(); alertBox('Delete this goal?', 'Points already earned are kept.', 'Delete', () => dispatch('deleteGoal', { goalId: id }), true); } : null,
      deleteLabel: 'Delete Goal',
    });
  }

  function editPin() {
    sheet('Change Passcode', `
      ${field('New Passcode', `<input class="input" type="password" inputmode="numeric" id="f-pin" maxlength="8" autofocus placeholder="4 to 8 digits">`)}
      <p class="hint">This keeps kids out of the parent screen. It isn't strong security, so don't reuse an important PIN.</p>`, {
      onSave: async () => { const r = await dispatch('updateSettings', { settings: { parentPin: $('#f-pin').value } }); if (r) { closeModal(); toast('Passcode changed', 'good'); } },
    });
  }

  // =====================================================================
  // Feedback: HUD, toast, sound
  // =====================================================================
  const PRAISE = ['Nice work, {name}.', 'Great job, {name}.', 'Thanks for helping, {name}.', 'Well done, {name}.', '{name}, you\'re a real helper.', 'Way to go, {name}.'];
  const praise = name => PRAISE[Math.floor(Math.random() * PRAISE.length)].replace(/\{name\}/g, name);

  let audioCtx = null;
  function chime(big) {
    if (!state.settings.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const notes = big ? [784, 988, 1175, 1568] : [1047, 1568];
      notes.forEach((f, i) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        const t = audioCtx.currentTime + i * 0.085;
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.12, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(t); o.stop(t + 0.65);
      });
    } catch (_) { /* no audio — fine */ }
  }

  function hud(title, sub, icon, color, big) {
    const fx = $('#fx');
    fx.innerHTML = `<div class="hud ${big ? 'big' : ''}"><div class="hud-icon" style="--c:${color || 'var(--green)'}">${I(icon || 'check')}</div>
      <div class="hud-title">${esc(title)}</div>${sub ? `<div class="hud-sub">${esc(sub)}</div>` : ''}</div>`;
    clearTimeout(hud.t);
    hud.t = setTimeout(() => { fx.innerHTML = ''; }, big ? 2500 : 1800);
    chime(big);
  }

  function toast(msg, kind) {
    const icon = kind === 'good' ? 'circle-check' : kind === 'bad' ? 'x' : 'clock';
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || 'info');
    t.innerHTML = `${I(icon)}<span>${esc(msg)}</span>`;
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  // =====================================================================
  // Actions
  // =====================================================================
  async function completeChore(chore, kid, date, asParent) {
    justDone = `t-${kid.id}-${chore.id}`;
    const res = await dispatch('complete', { choreId: chore.id, kidId: kid.id, date, asParent: !!asParent });
    if (!res) return;
    celebrate(chore, kid, res.fullClear);
    if (res.entry.status === 'pending') setTimeout(() => toast('Sent to a parent for approval'), 1000);
  }
  function celebrate(chore, kid, fullClear) {
    if (fullClear && chore.type === 'routine' && !L.isShared(chore)) {
      hud('All Done', `${kid.name} finished everything today. +${state.settings.fullClearBonus} bonus`, 'trophy', 'var(--gold)', true);
    } else if (chore.type === 'bonus') {
      hud(`+${chore.points}`, `Quest complete. ${praise(kid.name)}`, 'zap', 'var(--orange)', true);
    } else {
      hud(`+${chore.points}`, praise(kid.name), 'check', kid.color);
    }
  }

  function onEntryTap(entry, chore) {
    const kid = kidById(entry.kidId);
    if (entry.status === 'pending' && isParent()) {
      return actionSheet(esc(chore.title), `${esc(kid ? kid.name : 'Someone')} marked this done · +${entry.points}`, [
        { label: 'Approve', bold: true, fn: () => dispatch('approve', { entryId: entry.id }) },
        { label: 'Decline', destructive: true, fn: () => dispatch('reject', { entryId: entry.id }) },
      ]);
    }
    if (entry.status === 'approved' && !isParent()) return toast(`Already completed${kid ? ' by ' + kid.name : ''}`, 'good');
    alertBox('Undo this?', `Mark "${esc(chore.title)}" as not done${kid ? ' for ' + esc(kid.name) : ''}.`, 'Undo',
      () => dispatch('undo', { entryId: entry.id, asParent: isParent() }), true);
  }

  function onTask(ds) {
    const chore = choreById(ds.chore), kid = kidById(ds.kid);
    if (!chore || !kid) return;
    const e = L.findEntry(state, chore, ds.date, kid.id);
    if (e) return onEntryTap(e, chore);
    completeChore(chore, kid, ds.date, isParent()); // a parent's check-off counts right away
  }

  function onQuest(ds, asParent) {
    const chore = choreById(ds.chore);
    if (!chore) return;
    const e = L.findEntry(state, chore, ds.date, null);
    if (e) return onEntryTap(e, chore);
    const kids = L.isShared(chore) ? state.kids : state.kids.filter(k => chore.assignees.includes(k.id));
    if (!kids.length) return toast('Add a family member first.', 'bad');
    pickKid('Who did it?', kids, k => completeChore(chore, k, ds.date, asParent));
  }

  function onCalChip(ds) {
    const d = today();
    const parent = isParent();
    if (ds.date > d) return toast(`That's scheduled for ${fmtDay(ds.date, { weekday: 'long' })}.`);
    if (ds.date !== d && !parent) return toast('Only today can be checked off. A parent can change other days.');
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
    pickKid(esc(r.title), state.kids, kid => {
      alertBox(`Redeem ${esc(r.title)}?`, `This uses ${r.cost} of ${esc(kid.name)}'s points.`, 'Redeem', async () => {
        const res = await dispatch('redeem', { rewardId: r.id, kidId: kid.id });
        if (res) {
          hud(r.title, res.redemption.status === 'pending' ? 'Sent to a parent for approval' : `Enjoy it, ${kid.name}.`, 'gift', 'var(--purple)', true);
        }
      });
    }, kid => {
      const coins = L.kidStats(state, kid.id, d).coins;
      return { html: coins < r.cost ? `${r.cost - coins} more needed` : `${coins} points`, disabled: coins < r.cost };
    });
  }

  function onPin(n) {
    if (pinBusy) return;
    if (n === 'clear') pinEntry = pinEntry.slice(0, -1);
    else if (n === 'ok') return checkPin();
    else if (pinEntry.length < 8) pinEntry += n;
    render();
    if (pinEntry.length >= pinLen()) setTimeout(checkPin, 120);
  }
  function wrongPin(msg) {
    pinEntry = '';
    render();
    const p = $('#pinpad');
    if (p) { p.classList.add('shake'); setTimeout(() => p.classList.remove('shake'), 450); }
    if (msg) toast(msg, 'bad');
  }
  async function checkPin() {
    if (!pinEntry || pinBusy) return;
    const entered = pinEntry;
    if (mode !== 'server') {
      if (entered === String(state.settings.parentPin || '1234')) { parentUntil = Date.now() + 10 * 60 * 1000; pinEntry = ''; render(); }
      else wrongPin();
      return;
    }
    pinBusy = true;
    try {
      const r = await api('api/login', { method: 'POST', body: JSON.stringify({ pin: entered, remember: rememberChoice, device: deviceName() }) });
      const d = await r.json();
      if (!r.ok) return wrongPin(r.status === 429 ? d.error : '');
      token = d.token; remembered = !!d.remember; serverParent = true;
      if (remembered) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY);
      parentUntil = Date.now() + 10 * 60 * 1000;
      pinEntry = ''; sessions = null;
      render();
      if (remembered) toast('Signed in. This device stays signed in.', 'good');
    } catch (_) {
      wrongPin('Can\'t reach the Chore Quest server.');
    } finally { pinBusy = false; }
  }
  async function lockParent() {
    parentUntil = 0;
    if (mode === 'server' && token) { try { await api('api/logout', { method: 'POST' }); } catch (_) { /* ignore */ } }
    setParent(false);
    render();
  }
  async function loadSessions() {
    if (sessionsLoading) return;
    sessionsLoading = true;
    try {
      const r = await api('api/sessions');
      if (r.ok) sessions = (await r.json()).sessions;
      else { sessions = []; if (r.status === 401) setParent(false); }
    } catch (_) { sessions = []; } finally { sessionsLoading = false; }
    if (view === 'parent') render();
  }
  function deviceName() {
    const u = navigator.userAgent;
    if (isTV || /AFT[A-Z]|Fire TV|SmartTV|Android TV/i.test(u)) return 'TV';
    if (/iPhone/.test(u)) return 'iPhone';
    if (/iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1)) return 'iPad';
    if (/Android/.test(u)) return /Mobile/.test(u) ? 'Android phone' : 'Android tablet';
    if (/Macintosh/.test(u)) return 'Mac';
    if (/Windows/.test(u)) return 'Windows PC';
    return 'Browser';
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
        let data; try { data = JSON.parse(txt); } catch (_) { return toast('That file isn\'t a valid backup.', 'bad'); }
        alertBox('Replace everything?', 'This replaces all data with the backup file.', 'Replace', async () => {
          if (await dispatch('replaceState', { state: data })) toast('Backup restored', 'good');
        }, true);
      });
    };
    input.click();
  }

  const ACTS = {
    nav: ds => go(ds.view),
    task: ds => onTask(ds),
    quest: ds => onQuest(ds, isParent()),
    calchip: ds => onCalChip(ds),
    cal: ds => { calOffset = ds.dir === '0' ? 0 : calOffset + Number(ds.dir); render(); },
    reward: ds => onReward(ds),
    pin: ds => onPin(ds.n),
    lock: () => lockParent(),
    rememberToggle: () => { rememberChoice = !rememberChoice; render(); },
    revoke: async ds => { await api('api/sessions/revoke', { method: 'POST', body: JSON.stringify({ id: ds.id }) }); sessions = null; loadSessions(); },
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
    editGoal: ds => editGoal(ds.goal),
    setting: ds => dispatch('updateSettings', { settings: { [ds.key]: !state.settings[ds.key] } }),
    theme: ds => dispatch('updateSettings', { settings: { theme: ds.v } }),
    export: () => exportData(),
    import: () => importData(),
    // sheet widgets
    m: ds => { const fn = modalActions[ds.m]; if (fn) fn(ds); },
    pickIcon: (ds, el) => { $('#f-icon').value = ds.v; $$('.icon-grid button').forEach(b => b.classList.toggle('on', b === el)); },
    color: (ds, el) => { $$('.colors button').forEach(b => b.classList.toggle('on', b === el)); },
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
  // TV remote / keyboard: arrow keys move between controls (spatial navigation)
  // =====================================================================
  function focusables() {
    const root = $('#modal').hidden ? document : $('#modal');
    return $$('button:not([disabled]), input:not([type=hidden])', root).filter(el => el.offsetParent !== null && !el.closest('[hidden]'));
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
      document.documentElement.classList.add('kbd');
      e.preventDefault();
      moveFocus(e.key);
      return;
    }
    if (e.key === 'Escape' || (e.key === 'Backspace' && !typing)) {
      if (!$('#modal').hidden) { e.preventDefault(); closeModal(); }
      return;
    }
    if (view === 'parent' && !isParent() && $('#modal').hidden && /^[0-9]$/.test(e.key)) onPin(e.key);
  });
  document.addEventListener('pointerdown', () => { lastInput = Date.now(); document.documentElement.classList.remove('kbd'); });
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
