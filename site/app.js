/* The Ranchers — league site. Reads data/league.json (rebuilt weekly from ESPN)
   and data/extras.json (hand-edited: rules, bios, rivalries, bets). */
(async function () {
  'use strict';

  // ---------------------------------------------------------------- helpers
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f2 = (n) => (n == null || isNaN(n) ? '–' : Number(n).toFixed(2));
  const f1 = (n) => (n == null || isNaN(n) ? '–' : Number(n).toFixed(1));
  const pct = (w, l, t = 0) => (w + l + t ? ((w + t / 2) / (w + l + t)).toFixed(3).replace(/^0/, '') : '.000');
  const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const by = (k, dir = -1) => (a, b) => (typeof k === 'function' ? (k(a) - k(b)) : (a[k] - b[k])) * dir;
  const initials = (n) => n.split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();
  const dateStr = (ms) => (ms ? new Date(ms).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '');
  const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
  const cleanTeam = (s) => (s && s.replace(/^[.\s]+$/, '').trim()) || 'Unnamed Team';

  // ---------------------------------------------------------------- data
  async function load(path, fallback) {
    try { const r = await fetch(path, { cache: 'no-store' }); if (r.ok) return await r.json(); } catch (e) { /* ignore */ }
    return fallback;
  }
  const L = window.LEAGUE_DATA || (await load('data/league.json', null));
  const X = window.LEAGUE_EXTRAS || (await load('data/extras.json', {})) || {};
  if (!L) { $('#app').innerHTML = '<div class="note" style="margin-top:40px">No league data yet. Run the “Update league site” action on GitHub.</div>'; return; }

  // ---------------------------------------------------------------- model
  // Managers are keyed by their name so one person with two ESPN accounts counts once.
  const aliases = X.managerAliases || {}; // { "Old Name": "Canonical Name" }
  const mgrName = (ownerId) => { const n = L.managers[ownerId]?.name || 'Unknown'; return aliases[n] || n; };
  const M = {}; // key -> manager
  const years = [...L.league.seasons].sort((a, b) => a - b);
  const curYear = L.league.season;
  const S = {}; // year -> season model

  for (const yr of years) {
    const s = L.seasons[yr];
    const tById = {};
    for (const t of s.teams) {
      const name = mgrName(t.owner);
      const key = slug(name);
      M[key] ||= { key, name, seasons: {} };
      const team = { ...t, name: cleanTeam(t.name), mgr: key, yr };
      M[key].seasons[yr] = team;
      tById[t.id] = team;
    }
    const games = [];
    const byes = [];
    for (const m of s.matchups) {
      if (m.h == null) continue;
      const playoff = m.w > s.regWeeks;
      if (m.a == null) { byes.push({ ...m, yr, playoff }); continue; }
      const g = { yr, w: m.w, playoff, tier: m.tier, h: m.h, a: m.a, hs: m.hs ?? 0, as: m.as ?? 0, win: m.win, final: m.win !== 'UNDECIDED' };
      g.hm = tById[m.h]?.mgr; g.am = tById[m.a]?.mgr;
      games.push(g);
    }
    // last completed week
    let lastDone = 0;
    for (let w = 1; w <= s.finalWeek; w++) {
      const wg = games.filter((g) => g.w === w);
      if (wg.length && wg.every((g) => g.final)) lastDone = w; else if (wg.length) break;
    }
    const complete = lastDone >= s.finalWeek || (!s.active && lastDone > 0);
    const lw = s.lineups || {};
    const lineupWeeks = Object.keys(lw).map(Number);
    const lineupsFull = lastDone > 0 && Array.from({ length: Math.min(lastDone, s.finalWeek) }, (_, i) => i + 1).every((w) => lw[w] && Object.keys(lw[w]).length);
    S[yr] = { ...s, yr, tById, games, byes, lastDone, complete, lineupsFull, lineupWeeks };
  }
  const C = S[curYear];
  // Managers who left the league: hidden everywhere; their old games still count for opponents
  const GONE = new Set((X.removedManagers || []).map((n) => slug(aliases[n] || n)));
  const gone = (k) => GONE.has(k);
  const mgrs = Object.values(M).filter((m) => !gone(m.key));
  const mName = (k) => (gone(k) ? 'Former member' : M[k]?.name || '—');
  const oName = (k) => (gone(k) ? 'a former member' : mName(k));
  const av = (k, cls = '') => { if (!k || gone(k) || !M[k]) return `<span class="av ph ${cls}"></span>`; const full = ((X.managers || {})[M[k].name] || {}).photo || ''; const faceKey = full.replace(/\.jpe?g$/i, '-face.jpg'); const src = PHOTOS[faceKey] || (full && !window.LEAGUE_PHOTOS ? faceKey : '') || photoOf(M[k]); const fb = photoOf(M[k]); return src ? `<img class="av ${cls}" src="${esc(src)}" alt="" loading="lazy" onerror="this.onerror=null;this.src='${esc(fb)}'">` : `<span class="av ph ${cls}">${esc(initials(M[k].name))}</span>`; };
  const mLink = (k) => (gone(k) ? '<span class="muted mchip"><span class="av ph"></span>Former member</span>' : `<a class="mgr mchip" href="#manager--${k}">${av(k)}<span>${esc(mName(k))}</span></a>`);
  const mCell = (k, sub) => (gone(k) ? `<div class="mcell">${av(k, 'md')}<div><span class="muted">Former member</span></div></div>` : `<div class="mcell">${av(k, 'md')}<div><a class="mgr" href="#manager--${k}">${esc(mName(k))}</a>${sub ? `<div class="team">${sub}</div>` : ''}</div></div>`);
  const tName = (yr, id) => S[yr]?.tById[id]?.name || '—';
  const tMgr = (yr, id) => S[yr]?.tById[id]?.mgr;
  const P = (id) => L.players[id] || [`Player ${id}`, '', ''];

  // Team-week score lookup
  function sides(g) { return [{ t: g.h, m: g.hm, s: g.hs, o: g.a, om: g.am, os: g.as, won: g.win === 'HOME', tie: g.win === 'TIE' }, { t: g.a, m: g.am, s: g.as, o: g.h, om: g.hm, os: g.hs, won: g.win === 'AWAY', tie: g.win === 'TIE' }]; }
  const allFinal = [];
  for (const yr of years) for (const g of S[yr].games) if (g.final) for (const sd of sides(g)) allFinal.push({ ...sd, yr, w: g.w, playoff: g.playoff, tier: g.tier, g });
  const shownFinal = allFinal.filter((x) => !gone(x.m));

  // Regular-season standings after week N (wins, then PF)
  function standingsThrough(yr, wk) {
    const s = S[yr]; const rec = {};
    for (const t of s.teams) rec[t.id] = { id: t.id, mgr: s.tById[t.id].mgr, w: 0, l: 0, t: 0, pf: 0, pa: 0 };
    for (const g of s.games) {
      if (!g.final || g.playoff || g.w > wk) continue;
      for (const sd of sides(g)) { const r = rec[sd.t]; if (!r) continue; r.pf += sd.s; r.pa += sd.os; sd.tie ? r.t++ : sd.won ? r.w++ : r.l++; }
    }
    return Object.values(rec).sort((a, b) => (b.w + b.t / 2) - (a.w + a.t / 2) || b.pf - a.pf);
  }
  // All-play record
  function allPlay(yr, uptoWeek) {
    const s = S[yr]; const out = {};
    for (const t of s.teams) out[t.id] = { w: 0, l: 0, t: 0 };
    for (let w = 1; w <= Math.min(uptoWeek, s.regWeeks); w++) {
      const sc = [];
      for (const g of s.games) if (g.w === w && g.final) { sc.push([g.h, g.hs], [g.a, g.as]); }
      for (const [id, v] of sc) for (const [id2, v2] of sc) if (id !== id2) { v > v2 ? out[id].w++ : v < v2 ? out[id].l++ : out[id].t++; }
    }
    return out;
  }
  // Power rating (Oberon Mt.): ((avg*6) + ((high+low)*2) + ((win%*200)*2)) / 10, over completed games this season
  function powerRankings(yr) {
    const s = S[yr];
    const rows = s.teams.map((t) => {
      const mine = allFinal.filter((x) => x.yr === yr && x.t === t.id);
      const sc = mine.map((x) => x.s);
      if (!sc.length) return { id: t.id, mgr: s.tById[t.id].mgr, rating: 0, avg: 0, hi: 0, lo: 0, wp: 0, last3: 0 };
      const w = mine.filter((x) => x.won).length + mine.filter((x) => x.tie).length / 2;
      const wp = w / mine.length;
      const avg = sum(sc) / sc.length; const hi = Math.max(...sc); const lo = Math.min(...sc);
      const last = mine.sort((a, b) => b.w - a.w).slice(0, 3).map((x) => x.s);
      return { id: t.id, mgr: s.tById[t.id].mgr, rating: (avg * 6 + (hi + lo) * 2 + wp * 200 * 2) / 10, avg, hi, lo, wp, last3: sum(last) / last.length };
    });
    rows.sort(by('rating'));
    return rows;
  }
  // Playoff bracket rounds
  function bracket(yr) {
    const s = S[yr]; const rounds = [];
    for (let w = s.regWeeks + 1; w <= s.finalWeek; w++) {
      const gs = s.games.filter((g) => g.w === w && g.tier === 'WINNERS_BRACKET');
      const bys = s.byes.filter((b) => b.w === w && b.tier === 'WINNERS_BRACKET');
      if (gs.length || bys.length) rounds.push({ w, games: gs, byes: bys });
      else if (rounds.length) { const prev = rounds[rounds.length - 1]; const adv = prev.games.length + prev.byes.length; if (adv >= 2) rounds.push({ w, games: [], byes: [], tbd: Math.floor(adv / 2) }); }
    }
    return rounds;
  }
  function champion(yr) {
    const s = S[yr];
    const finals = s.games.filter((g) => g.tier === 'WINNERS_BRACKET').sort((a, b) => b.w - a.w);
    const f = finals[0];
    if (f && f.final && f.w === s.finalWeek && finals.filter((g) => g.w === f.w).length === 1) {
      const champ = f.win === 'HOME' ? f.h : f.a; const ru = f.win === 'HOME' ? f.a : f.h;
      return { champ: s.tById[champ]?.mgr, runner: s.tById[ru]?.mgr, g: f };
    }
    const r1 = s.teams.find((t) => t.finalRank === 1); const r2 = s.teams.find((t) => t.finalRank === 2);
    if (r1 && s.complete) return { champ: s.tById[r1.id].mgr, runner: r2 && s.tById[r2.id].mgr };
    return null;
  }
  const champs = {};
  for (const yr of years) { const c = champion(yr); if (c) champs[yr] = c; }

  // Players from lineups
  function lineupRows(yr) {
    const s = S[yr]; const out = [];
    for (const [w, teams] of Object.entries(s.lineups || {})) for (const [tid, ents] of Object.entries(teams)) for (const [pid, pts, st] of ents) {
      const p = P(pid); out.push({ yr, w: +w, tid: +tid, mgr: tMgr(yr, +tid), pid, name: p[0], pos: p[1], pro: p[2], pts, started: !!st });
    }
    return out;
  }
  const LU = {}; for (const yr of years) LU[yr] = lineupRows(yr);
  const allLU = years.flatMap((y) => LU[y]);

  // Career stats per manager
  function career(k) {
    const g = allFinal.filter((x) => x.m === k);
    const reg = g.filter((x) => !x.playoff);
    const po = g.filter((x) => x.playoff && x.tier === 'WINNERS_BRACKET');
    const c = (arr) => ({ w: arr.filter((x) => x.won).length, l: arr.filter((x) => !x.won && !x.tie).length, t: arr.filter((x) => x.tie).length, pf: sum(arr.map((x) => x.s)), pa: sum(arr.map((x) => x.os)), n: arr.length });
    const seasons = Object.keys(M[k].seasons).map(Number);
    const playoffApps = seasons.filter((y) => { const t = M[k].seasons[y]; return t.seed && t.seed <= S[y].playoffTeams && (S[y].lastDone >= S[y].regWeeks); }).length;
    const titles = years.filter((y) => champs[y]?.champ === k);
    const finals = years.filter((y) => champs[y] && (champs[y].champ === k || champs[y].runner === k));
    const best = reg.concat(po).sort(by('s'))[0];
    return { reg: c(reg), po: c(po), all: c(g), seasons, playoffApps, titles, finals, best };
  }

  // Manager portrait: their framed photo, or a matching placeholder with initials
  const PHOTOS = window.LEAGUE_PHOTOS || {};
  const photoOf = (m) => { const src = ((X.managers || {})[m.name] || {}).photo; return src ? (PHOTOS[src] || src) : ''; };
  const portrait = (m, cls = '') => { const src = photoOf(m); return src ? `<img class="portrait ${cls}" src="${esc(src)}" alt="${esc(m.name)}" loading="lazy">` : `<div class="portrait ph ${cls}" role="img" aria-label="${esc(m.name)}"><span>${esc(initials(m.name))}</span></div>`; };

  // ---------------------------------------------------------------- crest
  const crest = (small) => `<svg class="${small ? '' : 'crest'}" viewBox="0 0 240 250" aria-hidden="true">
    <defs><linearGradient id="gg${small ? 's' : ''}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6d27c"/><stop offset="1" stop-color="#b8862c"/></linearGradient></defs>
    <path d="M120 18 L212 48 V128 C212 182 172 220 120 238 C68 220 28 182 28 128 V48 Z" fill="#121926" stroke="url(#gg${small ? 's' : ''})" stroke-width="7"/>
    <path d="M120 34 L198 59 V128 C198 172 166 205 120 221 C74 205 42 172 42 128 V59 Z" fill="none" stroke="#2a3446" stroke-width="2"/>
    <path d="M58 70 C70 92 92 96 108 92 M182 70 C170 92 148 96 132 92" fill="none" stroke="url(#gg${small ? 's' : ''})" stroke-width="8" stroke-linecap="round"/>
    <rect x="78" y="104" width="84" height="9" rx="3" fill="url(#gg${small ? 's' : ''})"/>
    <text x="120" y="190" text-anchor="middle" font-family="Oswald, Impact, sans-serif" font-weight="700" font-size="${small ? 92 : 84}" fill="url(#gg${small ? 's' : ''})">R</text>
  </svg>`;

  // ---------------------------------------------------------------- nav
  const NAV = [
    ['Home', '#home'],
    ['League', [['Standings', '#standings', 'Tables, movement & bracket'], ['Power Rankings', '#power', 'Who is actually good'], ['Managers', '#managers', 'Franchise profiles'], ['Rivalries', '#rivalries', 'Head-to-head records'], ['Trades', '#trades', 'Every deal on record']]],
    ['Stats & History', [['Hall of Fame', '#records', 'The record book'], ['Draft History', '#draft', 'Every pick'], ['Medal Count', '#medals', 'Top QB, RB, WR, TE owners'], ['Player Search', '#players', 'Anyone ever rostered']]],
    ['More', [['The Ranchers Report', '#report', 'The weekly newsletter'], ['Side Action', '#bets', 'League bets'], ['Rules', '#rules', 'Constitution & format']]],
  ];
  function renderNav(route) {
    const html = NAV.map(([label, target]) => {
      if (typeof target === 'string') return `<a href="${target}" class="${route === target ? 'on' : ''}">${label}</a>`;
      const on = target.some((t) => route === t[1] || (t[1] === '#managers' && route === '#manager'));
      return `<div class="dd ${on ? 'on' : ''}"><button type="button" aria-haspopup="true">${label}</button><div class="dd-list">${target.map((t) => `<a href="${t[1]}">${t[0]}<small>${t[2]}</small></a>`).join('')}</div></div>`;
    }).join('');
    $('#menu').innerHTML = html;
  }
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.dd > button');
    document.querySelectorAll('.dd.open').forEach((d) => { if (!btn || d !== btn.parentElement) d.classList.remove('open'); });
    if (btn) btn.parentElement.classList.toggle('open');
    if (e.target.closest('#burger')) $('#menu').classList.toggle('open');
    else if (e.target.closest('.dd-list a, #menu > a')) $('#menu').classList.remove('open');
  });

  // ---------------------------------------------------------------- shared bits
  const head = (eyebrow, title, sub) => `<div class="page-head"><div class="eyebrow">${eyebrow}</div><h1>${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div>`;
  const seasonTabs = (sel, id) => `<div class="tabs" data-tabs="${id}">${[...years].reverse().map((y) => `<button type="button" data-v="${y}" class="${y === sel ? 'on' : ''}">${y}</button>`).join('')}</div>`;
  function bindTabs(id, fn) {
    const el = document.querySelector(`[data-tabs="${id}"]`); if (!el) return;
    el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; el.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); fn(b.dataset.v); });
  }
  const partialNote = (yr) => S[yr].lineupsFull ? '' : `<div class="note">Player-level stats for ${yr} fill in after the site's first weekly update from ESPN. This preview only has week-by-week lineups for week${S[yr].lineupWeeks.length === 1 ? '' : 's'} ${S[yr].lineupWeeks.join(', ') || '—'}.</div>`;

  function matchupCard(g, label) {
    const hw = g.final && g.win === 'HOME', aw = g.final && g.win === 'AWAY';
    const live = !g.final && (g.hs || g.as);
    const tag = g.final ? '<span class="pill">Final</span>' : live ? '<span class="pill y">Live</span>' : '<span class="pill">Upcoming</span>';
    return `<div class="card"><div class="row-flex" style="justify-content:space-between;margin-bottom:10px"><span class="card-k">${label || ''}</span>${tag}</div>
      <div class="mu"><div class="side ${hw ? 'win' : ''}">${mLink(g.hm)}<div class="tname">${esc(tName(g.yr, g.h))}</div><div class="sc">${g.final || live ? f2(g.hs) : '–'}</div></div>
      <div class="vs">VS</div>
      <div class="side r ${aw ? 'win' : ''}">${mLink(g.am)}<div class="tname">${esc(tName(g.yr, g.a))}</div><div class="sc">${g.final || live ? f2(g.as) : '–'}</div></div></div></div>`;
  }
  function tierLabel(g) {
    if (!g.playoff) return `Week ${g.w}`;
    if (g.tier === 'WINNERS_BRACKET') { const s = S[g.yr]; const left = s.finalWeek - g.w; return left === 0 ? 'Championship' : left === 1 ? 'Semifinal' : 'Quarterfinal'; }
    return 'Consolation';
  }

  // Simple SVG bar chart (single series) with hover
  function barChart(el, data, { yLabel = 'Points', fmt = f2 } = {}) {
    const W = 760, H = 260, m = { t: 14, r: 8, b: 30, l: 44 };
    const max = Math.max(...data.map((d) => d.v)) * 1.08 || 1;
    const bw = (W - m.l - m.r) / data.length;
    const y = (v) => H - m.b - (v / max) * (H - m.t - m.b);
    const ticks = [0, max * 0.25, max * 0.5, max * 0.75].map((v) => Math.round(v / 10) * 10);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(yLabel)} by week">`;
    s += ticks.map((t) => `<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/><g class="axis"><text x="${m.l - 8}" y="${y(t) + 4}" text-anchor="end">${t}</text></g>`).join('');
    data.forEach((d, i) => {
      const x = m.l + i * bw + 2, w = Math.max(2, bw - 4), top = y(d.v);
      s += `<path d="M${x},${H - m.b} V${top + 4} q0,-4 4,-4 h${w - 8} q4,0 4,4 V${H - m.b} Z" fill="${d.hi ? 'var(--gold)' : '#5b6b82'}"/>`;
      s += `<rect x="${m.l + i * bw}" y="${m.t}" width="${bw}" height="${H - m.t - m.b}" fill="transparent" data-i="${i}"/>`;
      s += `<g class="axis"><text x="${x + w / 2}" y="${H - 10}" text-anchor="middle">${esc(d.x)}</text></g>`;
    });
    s += '</svg><div class="tip"></div>';
    el.classList.add('chart'); el.innerHTML = s;
    const tip = el.querySelector('.tip');
    el.querySelectorAll('rect[data-i]').forEach((r) => {
      r.addEventListener('mouseenter', () => { const d = data[+r.dataset.i]; tip.innerHTML = d.tip || `${esc(d.x)}: <b>${fmt(d.v)}</b>`; tip.classList.add('on'); });
      r.addEventListener('mousemove', (e) => { const b = el.getBoundingClientRect(); tip.style.left = Math.min(e.clientX - b.left + 12, b.width - tip.offsetWidth - 4) + 'px'; tip.style.top = (e.clientY - b.top - 40) + 'px'; });
      r.addEventListener('mouseleave', () => tip.classList.remove('on'));
    });
  }

  // Bump chart of standings rank by week; one manager highlighted
  function bumpChart(el, yr, hiKey) {
    const s = S[yr]; const weeks = Math.min(s.lastDone, s.regWeeks);
    if (weeks < 2) { el.innerHTML = '<div class="note">Standings movement appears after week 2.</div>'; return; }
    const ranks = {}; // tid -> [rank per week]
    for (let w = 1; w <= weeks; w++) standingsThrough(yr, w).forEach((r, i) => { (ranks[r.id] ||= []).push(i + 1); });
    const n = s.teams.length; const W = 760, H = 34 * n + 40, m = { t: 16, r: 150, b: 26, l: 34 };
    const x = (w) => m.l + ((w - 1) / (weeks - 1)) * (W - m.l - m.r);
    const y = (r) => m.t + ((r - 1) / (n - 1)) * (H - m.t - m.b);
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Standings rank by week, ${yr}">`;
    for (let r = 1; r <= n; r++) svg += `<g class="axis"><text x="${m.l - 10}" y="${y(r) + 4}" text-anchor="end">${r}</text></g>`;
    for (let w = 1; w <= weeks; w++) svg += `<line class="gridline" x1="${x(w)}" x2="${x(w)}" y1="${m.t - 6}" y2="${H - m.b + 4}" opacity=".5"/><g class="axis"><text x="${x(w)}" y="${H - 6}" text-anchor="middle">W${w}</text></g>`;
    const order = Object.keys(ranks).filter((t) => !gone(s.tById[t].mgr)).sort((a, b) => (s.tById[a].mgr === hiKey) - (s.tById[b].mgr === hiKey));
    for (const tid of order) {
      const hi = s.tById[tid].mgr === hiKey; const rs = ranks[tid];
      const d = rs.map((r, i) => `${i ? 'L' : 'M'}${x(i + 1)},${y(r)}`).join(' ');
      svg += `<path d="${d}" fill="none" stroke="${hi ? 'var(--gold)' : '#4a5568'}" stroke-width="${hi ? 3 : 2}" stroke-linejoin="round" data-t="${tid}" class="bl" style="cursor:pointer"/>`;
      rs.forEach((r, i) => { svg += `<circle cx="${x(i + 1)}" cy="${y(r)}" r="${hi ? 5 : 3.5}" fill="${hi ? 'var(--gold)' : '#4a5568'}" stroke="var(--card)" stroke-width="2" data-t="${tid}" data-w="${i + 1}" class="bd"/>`; });
      svg += `<text x="${x(weeks) + 12}" y="${y(rs[rs.length - 1]) + 4}" fill="${hi ? 'var(--gold)' : 'var(--ink2)'}" font-size="12" font-weight="${hi ? 700 : 500}" font-family="Inter, sans-serif">${esc(mName(s.tById[tid].mgr))}</text>`;
    }
    svg += '</svg><div class="tip"></div>';
    el.classList.add('chart'); el.innerHTML = svg;
    const tip = el.querySelector('.tip');
    el.querySelectorAll('.bd').forEach((c) => {
      c.addEventListener('mouseenter', () => { const t = c.dataset.t, w = +c.dataset.w; const st = standingsThrough(yr, w).find((r) => r.id == t); tip.innerHTML = `<b>${esc(mName(s.tById[t].mgr))}</b><br>After week ${w}: ${ordinal(ranks[t][w - 1])} · ${st.w}-${st.l}${st.t ? '-' + st.t : ''}`; tip.classList.add('on'); const b = el.getBoundingClientRect(), cb = c.getBoundingClientRect(); tip.style.left = Math.min(cb.left - b.left + 10, b.width - 200) + 'px'; tip.style.top = (cb.top - b.top - 48) + 'px'; });
      c.addEventListener('mouseleave', () => tip.classList.remove('on'));
    });
    el.querySelectorAll('.bl, .bd').forEach((p) => p.addEventListener('click', () => bumpChart(el, yr, s.tById[p.dataset.t].mgr)));
  }


  function bracketHtml(yr) {
    const s = S[yr];
    const rounds = bracket(yr);
    const champ = champs[yr];
    const seedOf = (id) => s.tById[id]?.seed || '';
    const br = rounds.length ? `<div class="bracket">${rounds.map((r) => `<div class="round"><h4>Week ${r.w} · ${s.finalWeek - r.w === 0 ? 'Championship' : s.finalWeek - r.w === 1 ? 'Semifinals' : 'Quarterfinals'}</h4>
        ${r.games.map((g) => `<div class="bgame">${[[g.h, g.hs, g.win === 'HOME'], [g.a, g.as, g.win === 'AWAY']].map(([id, sc, won]) => `<div class="bt ${won ? 'win' : ''}"><span><span class="seed">${seedOf(id)}</span><span class="mchip">${av(tMgr(yr, id), 'xs')}${esc(mName(tMgr(yr, id)))}</span></span><span class="n mono">${g.final || sc ? f2(sc) : '–'}</span></div>`).join('')}</div>`).join('')}
        ${Array.from({ length: r.tbd || 0 }, () => '<div class="bgame"><div class="bt"><span class="muted">TBD</span><span></span></div><div class="bt"><span class="muted">TBD</span><span></span></div></div>').join('')}
        ${r.byes.map((b) => `<div class="bgame"><div class="bt"><span><span class="seed">${seedOf(b.h)}</span><span class="mchip">${av(tMgr(yr, b.h), 'xs')}${esc(mName(tMgr(yr, b.h)))}</span></span><span class="pill">Bye</span></div></div>`).join('')}</div>`).join('')}
        ${champ ? `<div class="round"><h4>Champion</h4><div class="card gold" style="text-align:center">${portrait(M[champ.champ], 'champ-pic')}<div class="big" style="margin-top:10px">🏆 ${esc(mName(champ.champ))}</div><div class="muted">${yr} champion</div></div></div>` : ''}</div>` : '<div class="note">The bracket appears once the playoffs start.</div>';
    return br;
  }

  // ---------------------------------------------------------------- matchup of the week
  function pickMotw(yr, w, games) {
    const ov = ((X.matchupOfTheWeek || {})[yr] || {})[w];
    if (ov) { const [a, b] = ov.map(slug); const g = games.find((x) => (x.hm === a && x.am === b) || (x.hm === b && x.am === a)); if (g) return g; }
    const pr = Object.fromEntries(powerRankings(yr).map((r) => [r.id, r.rating]));
    const pool = games.filter((g) => !gone(g.hm) && !gone(g.am));
    const main = pool.filter((g) => !g.playoff || g.tier === 'WINNERS_BRACKET');
    return (main.length ? main : pool).sort((a, b) => (pr[b.h] + pr[b.a] - Math.abs(pr[b.h] - pr[b.a]) * 0.5) - (pr[a.h] + pr[a.a] - Math.abs(pr[a.h] - pr[a.a]) * 0.5))[0];
  }
  function motwStory(yr, g) {
    const s = S[yr]; const A = g.hm, B = g.am; const ta = s.tById[g.h], tb = s.tById[g.a];
    const meet = allFinal.filter((x) => x.m === A && x.om === B && !(x.yr === yr && x.w === g.w));
    const aw = meet.filter((x) => x.won).length, bw = meet.filter((x) => !x.won && !x.tie).length;
    const avgA = meet.length ? sum(meet.map((x) => x.s)) / meet.length : 0, avgB = meet.length ? sum(meet.map((x) => x.os)) / meet.length : 0;
    const last = [...meet].sort((x, y) => y.yr - x.yr || y.w - x.w)[0];
    const fn = (k) => esc(mName(k).split(' ')[0]);
    const rec = (t) => `${t.w}-${t.l}${t.t ? '-' + t.t : ''}`;
    const out = [];
    if (g.playoff && g.tier === 'WINNERS_BRACKET') {
      const left = s.finalWeek - g.w; const round = left === 0 ? 'the championship' : left === 1 ? 'a semifinal' : 'a quarterfinal';
      out.push(`${esc(mName(A))} (${ta.seed}-seed, ${rec(ta)}) and ${esc(mName(B))} (${tb.seed}-seed, ${rec(tb)}) meet in ${round}${left === 0 ? ' with the title on the line' : ', and the loser goes home'}.`);
    } else {
      const pf = (t) => `${f2(t.pf)} points`;
      out.push(`${esc(mName(A))} (${rec(ta)}, ${pf(ta)}) takes on ${esc(mName(B))} (${rec(tb)}, ${pf(tb)}), the week's best matchup on paper.`);
    }
    if (meet.length) {
      const lead = aw === bw ? `The all-time series is tied ${aw}-${bw}` : `All-time, ${aw > bw ? fn(A) : fn(B)} leads the series ${Math.max(aw, bw)}-${Math.min(aw, bw)}`;
      out.push(`${lead} across ${meet.length} meeting${meet.length > 1 ? 's' : ''}, averaging ${f1(aw >= bw ? avgA : avgB)} points per game to ${aw >= bw ? fn(B) : fn(A)}'s ${f1(aw >= bw ? avgB : avgA)}.`);
      const lw = last.won ? A : B, lws = last.won ? last.s : last.os, lls = last.won ? last.os : last.s;
      out.push(`Most recently, they met in ${last.yr} ${tierLabel(last.g)}, where ${fn(lw)} won ${f1(lws)}-${f1(lls)}.`);
    } else out.push(`These two have never met before.`);
    const cA = career(A), cB = career(B);
    const tt = (c) => `${c.titles.length} title${c.titles.length === 1 ? '' : 's'}`;
    out.push(`${fn(A)} carries a career record of ${cA.all.w}-${cA.all.l} and ${tt(cA)}, while ${fn(B)} sits at ${cB.all.w}-${cB.all.l} with ${tt(cB)}.`);
    const note = ((X.matchupNotes || {})[yr] || {})[g.w];
    if (note) out.push(esc(note));
    return out.join(' ');
  }
  function matchupOfWeek(yr, w, games, byes) {
    if (!games.length) return '<div class="note">No matchups scheduled this week.</div>';
    const g = pickMotw(yr, w, games);
    const others = games.filter((x) => x !== g && !(gone(x.hm) && gone(x.am)));
    const live = (x) => x.final || x.hs || x.as;
    const face = (k, score, won) => { return `<div class="motw-side ${won ? 'won' : ''}">${av(k, 'motw')}<div class="motw-name"><a class="mgr" href="#manager--${k}">${esc(mName(k))}</a></div>${live(g) ? `<div class="motw-sc">${f2(score)}</div>` : ''}</div>`; };
    const row = (x) => `<div class="mo-row"><span class="mo-l">${x.playoff ? `<span class="mo-tag">${tierLabel(x)}</span>` : ''}</span><span class="${x.final && x.win === 'HOME' ? 'w' : ''}">${mLink(x.hm)}</span>${live(x) ? `<span class="mono mo-s">${f2(x.hs)} – ${f2(x.as)}</span>` : '<span class="mo-v">vs</span>'}<span class="${x.final && x.win === 'AWAY' ? 'w' : ''}">${mLink(x.am)}</span></div>`;
    return `<div class="motw">
        <div class="motw-k">★ Matchup of the Week${g.playoff ? ` · ${tierLabel(g)}` : ''}</div>
        <div class="motw-faces">${face(g.hm, g.hs, g.final && g.win === 'HOME')}<div class="motw-vs">${g.final ? 'FINAL' : live(g) ? 'LIVE' : 'VS'}</div>${face(g.am, g.as, g.final && g.win === 'AWAY')}</div>
        <p class="motw-story">${motwStory(yr, g)}</p></div>
      ${others.length ? `<div class="mo-list">${others.map(row).join('')}</div>` : ''}
      ${byes.length ? `<p class="mo-bye">First-round bye: ${byes.map((b) => mLink(tMgr(yr, b.h))).join(' · ')}</p>` : ''}`;
  }

  // ---------------------------------------------------------------- explore the league
  function exploreLeague() {
    const tiles = [['Standings', '#standings'], ['Manager Profiles', '#managers'], ['Rivalries', '#rivalries'], ['Power Rankings', '#power'], ['Draft History', '#draft'], ['Trades', '#trades'],
      ['Ranchers Report', '#report'], ['Side Action', '#bets'], ['Hall of Fame', '#records'], ['Medal Count', '#medals'], ['Rules', '#rules'], ['Player Search', '#players']];
    const cards = mgrs.map((m) => ({ m, cur: m.seasons[curYear] })).sort((a, b) => a.m.name.localeCompare(b.m.name));
    return `<h2 class="explore-h">Explore the League</h2>
      <div class="explore">${tiles.map(([t, h]) => `<a href="${h}">${t}</a>`).join('')}</div>
      <h2>Manager Profiles</h2>
      <div class="mgrid four">${cards.map(({ m, cur }) => `<a class="mcard2" href="#manager--${m.key}">${portrait(m)}<div class="mc-body"><div class="mc-name">${esc(m.name.split(' ')[0])}</div><div class="mc-team">${esc(cur ? cur.name : 'Former member')}</div></div></a>`).join('')}</div>`;
  }
  // ---------------------------------------------------------------- pages
  const pages = {};

  pages.home = () => {
    const s = C;
    const lw = s.lastDone;
    const upd = new Date(L.league.updated);
    // Positional leaders for the latest completed week
    const plWeeks = [...new Set(LU[curYear].filter((r) => r.w <= lw).map((r) => r.w))].sort((x, y) => x - y);
    const posHtml = plWeeks.length ? `<h2>Week <span id="plwk">${plWeeks[plWeeks.length - 1]}</span> Positional Leaders</h2><p class="sub">Top scorer at each position wins the week. Starting lineups only. Pick a position to see its top 5.</p>
      <div class="plx-bar"><div class="plx-wk"><button type="button" id="plprev" aria-label="Previous week">‹</button><span id="plwklabel"></span><button type="button" id="plnext" aria-label="Next week">›</button></div>
      <div class="plx-tabs">${['Leaders', 'QB', 'RB', 'WR', 'TE'].map((t, i) => `<button type="button" data-t="${t}" class="${i ? '' : 'on'}">${t}</button>`).join('')}</div></div>
      <div class="plx" id="plx"></div>` : '';
    // Standings by power ranking
    const pr = powerRankings(curYear);
    const tm = Object.fromEntries(s.teams.map((t) => [t.id, t]));
    const games = (id) => allFinal.filter((x) => x.yr === curYear && x.t === id && !x.playoff).length || 1;
    const stand = `<h2>Current Standings</h2><p class="sub">Through week ${Math.min(lw, s.regWeeks)} of the ${curYear} regular season, ordered by power ranking.</p>
      <div class="tbl-wrap"><table><thead><tr><th>#</th><th>Manager</th><th class="n">Record</th><th class="n">Avg PF / Wk</th><th class="n">Power</th><th class="n">Seed</th><th class="n">Streak</th></tr></thead><tbody>
      ${pr.map((r, i) => { const t = tm[r.id]; return `<tr><td class="rk ${i < 3 ? 'top' : ''}">${i + 1}</td><td>${mCell(r.mgr, `${esc(cleanTeam(t.name))}`)}</td><td class="n">${t.w}-${t.l}${t.t ? '-' + t.t : ''}</td><td class="n">${f2(t.pf / games(r.id))}</td><td class="n">${f1(r.rating)}</td><td class="n">${t.seed && t.seed <= s.playoffTeams ? `<span class="pill y">${t.seed}</span>` : (t.seed || '–')}</td><td class="n ${t.streak?.[0] === 'W' ? 'w' : 'l'}">${esc(t.streak || '–')}</td></tr>`; }).join('')}
      </tbody></table></div>`;
    // This week
    const nowW = s.games.some((g) => g.w === lw + 1) ? lw + 1 : lw;
    const nowGames = s.games.filter((g) => g.w === nowW).sort((a, b) => (a.tier === 'WINNERS_BRACKET' ? -1 : 1) - (b.tier === 'WINNERS_BRACKET' ? -1 : 1));
    const nowByes = s.byes.filter((b) => b.w === nowW && b.tier === 'WINNERS_BRACKET');
    const thisWeek = `<h2>This Week's Matchups</h2><p class="sub">Week ${nowW} · ${nowW > s.regWeeks ? 'Playoffs' : 'Regular season'}</p>` + matchupOfWeek(curYear, nowW, nowGames, nowByes);
    // Trades
    const trades = [...s.trades].sort((a, b) => (b.date || 0) - (a.date || 0)).slice(0, 3);
    const report = latestReport();
    const homeSpecial = specials().find((x) => x.yr === curYear);
    const hsRows = Array.from({ length: Math.min(lw, s.finalWeek) }, (_, i) => i + 1).map((w) => { const wk = shownFinal.filter((x) => x.yr === curYear && x.w === w).sort(by('s')); if (!wk.length) return ''; const t = wk[0]; return `<tr><td class="rk">${w}</td><td>${mCell(t.m, esc(tName(curYear, t.t)))}</td><td class="n hs-v">${f2(t.s)}</td></tr>`; }).join('');
    return `
      <section class="hero">${crest(false)}<div style="font:600 clamp(40px,7vw,72px)/1 var(--display);text-transform:uppercase;letter-spacing:.04em;margin-top:10px">${esc(L.league.name)}</div>
        <div class="eyebrow" style="margin-top:8px">${esc(X.tagline || 'Constitution & Record Book')}</div>
        <div class="hero-meta"><span>Est. ${esc(X.established || years[0])}</span><span>Updated ${upd.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</span></div></section>
      ${homeSpecial ? `<a href="#report--sp-${homeSpecial.id}" class="rr-home">${specialHtml(homeSpecial, false)}<div class="rr-more">Read the year-end special →</div></a><div style="text-align:center;margin-top:8px"><a href="#report" class="mono" style="font-size:11px;letter-spacing:.1em">VIEW ARCHIVE →</a></div>` : ''}
      ${report && !homeSpecial ? `<a href="#report--${report.yr}-${report.w}" class="rr-home">${issueHtml(report, false)}<div class="rr-more">Read the full issue →</div></a><div style="text-align:center;margin-top:8px"><a href="#report" class="mono" style="font-size:11px;letter-spacing:.1em">VIEW ARCHIVE →</a></div>` : ''}
      ${C.games.some((g) => g.playoff && g.tier === 'WINNERS_BRACKET') ? `<h2>The ${curYear} Playoff Bracket</h2><p class="sub">${C.playoffTeams} teams. Seeds 1 and 2 earn a first-round bye.</p>${bracketHtml(curYear)}` : ''}
      ${posHtml}
      ${stand}
      ${thisWeek}
      ${exploreLeague()}
      <h2>Highest Score Each Week</h2><div class="tbl-wrap"><table><thead><tr><th>Week</th><th>Manager</th><th class="n">Score</th></tr></thead><tbody>${hsRows}</tbody></table></div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><div class="card-k">Trade deadline</div><div class="big" style="margin-top:6px">${s.tradeDeadline ? dateStr(s.tradeDeadline) : '—'}</div><div class="muted">${s.tradeDeadline && s.tradeDeadline < Date.now() ? 'Deadline has passed.' : 'Get your deals in.'}</div></div>
        <div class="card"><div class="card-k">Latest trades</div>${trades.length ? trades.map((t) => tradeLine(curYear, t)).join('') : '<p class="muted">No trades yet this season.</p>'}<a href="#trades" class="mono" style="font-size:11px">ALL TRADES →</a></div>
      </div>`;
  };
  pages.home.after = () => {
    const box = $('#plx'); if (!box) return;
    const weeks = [...new Set(LU[curYear].filter((r) => r.w <= C.lastDone).map((r) => r.w))].sort((x, y) => x - y);
    let wi = weeks.length - 1, tab = 'Leaders';
    const POSC = { QB: 'qb', RB: 'rb', WR: 'wr', TE: 'te' };
    const row = (r, rank) => `<div class="plx-row">${rank ? `<span class="plx-rk">${rank}</span>` : ''}<span class="plx-pos ${POSC[r.pos]}">${r.pos}</span><span class="plx-name">${esc(r.name)}</span>
        <a class="plx-mgr" href="#manager--${r.mgr}">${av(r.mgr, 'sm')}<span>${esc(mName(r.mgr))}</span></a><span class="plx-pts">${f2(r.pts)}</span></div>`;
    const draw = () => {
      const w = weeks[wi]; const st = LU[curYear].filter((r) => r.w === w && r.started && !gone(r.mgr));
      $('#plwklabel').textContent = `Week ${w}`; $('#plwk').textContent = w;
      $('#plprev').disabled = wi <= 0; $('#plnext').disabled = wi >= weeks.length - 1;
      box.innerHTML = tab === 'Leaders'
        ? ['QB', 'RB', 'WR', 'TE'].map((p) => st.filter((r) => r.pos === p).sort(by('pts'))[0]).filter(Boolean).map((r) => row(r)).join('')
        : st.filter((r) => r.pos === tab).sort(by('pts')).slice(0, 5).map((r, i) => row(r, i + 1)).join('') || '<div class="plx-row muted">No starters at this position.</div>';
    };
    $('#plprev').addEventListener('click', () => { if (wi > 0) { wi--; draw(); } });
    $('#plnext').addEventListener('click', () => { if (wi < weeks.length - 1) { wi++; draw(); } });
    document.querySelector('.plx-tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; tab = b.dataset.t; document.querySelectorAll('.plx-tabs button').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
    draw();
  };

  function tradeLine(yr, t) {
    const teams = [...new Set(t.items.flatMap((i) => [i[1], i[2]]))];
    const parts = teams.map((tid) => { const got = t.items.filter((i) => i[2] === tid).map((i) => P(i[0])[0]); return `<div style="margin-top:4px">${mLink(tMgr(yr, tid))} <span class="muted">receives</span> ${got.map(esc).join(', ') || '—'}</div>`; });
    return `<div style="padding:10px 0;border-bottom:1px solid var(--line)"><div class="card-k">${t.date ? dateStr(t.date) : ''} · Week ${t.w}</div>${parts.join('')}</div>`;
  }

  pages.standings = (yr = curYear) => {
    yr = +yr; const s = S[yr];
    const ap = allPlay(yr, s.lastDone);
    const rows = [...s.teams].filter((t) => !gone(s.tById[t.id].mgr)).sort((a, b) => (a.seed || 99) - (b.seed || 99));
    const reg = Math.min(s.lastDone, s.regWeeks);
    const tbl = `<div class="tbl-wrap"><table><thead><tr><th>Seed</th><th>Manager</th><th class="n">W-L</th><th class="n">PF</th><th class="n">PA</th><th class="n">Diff</th><th class="n">All-play</th><th class="n" title="Actual wins minus expected wins from all-play">Luck</th>${s.complete ? '<th class="n">Final</th>' : ''}</tr></thead><tbody>
      ${rows.map((t) => { const a = ap[t.id]; const g = t.w + t.l + t.t; const exp = a.w + a.l ? (a.w / (a.w + a.l + a.t)) * g : 0; const luck = t.w - exp; return `<tr class="${t.seed === s.playoffTeams ? 'cut' : ''}"><td class="rk ${t.seed && t.seed <= s.playoffTeams ? 'top' : ''}">${t.seed || '–'}</td><td>${mCell(s.tById[t.id].mgr, `${esc(cleanTeam(t.name))}`)}</td><td class="n">${t.w}-${t.l}${t.t ? '-' + t.t : ''}</td><td class="n">${f2(t.pf)}</td><td class="n">${f2(t.pa)}</td><td class="n ${t.pf - t.pa >= 0 ? 'w' : 'l'}">${(t.pf - t.pa >= 0 ? '+' : '') + f2(t.pf - t.pa)}</td><td class="n">${a.w}-${a.l}</td><td class="n ${luck >= 0 ? 'w' : 'l'}">${(luck >= 0 ? '+' : '') + f1(luck)}</td>${s.complete ? `<td class="n">${t.finalRank ? ordinal(t.finalRank) : '–'}</td>` : ''}</tr>`; }).join('')}
      </tbody></table></div><p class="muted" style="font-size:13px">Gold line = playoff cut (top ${s.playoffTeams}). All-play = record if you played every team every week. Luck = actual wins minus all-play expected wins.</p>`;
    const br = bracketHtml(yr);
    const seedOf = (id) => s.tById[id]?.seed || '';
    return head(`Season ${yr}`, 'Standings', `Regular season through week ${reg}. ${s.playoffTeams}-team playoff${s.playoffTeams === 6 ? '; seeds 1 and 2 earn a first-round bye' : ''}.`) +
      seasonTabs(yr, 'st') + tbl + `<h2>Standings Movement</h2><p class="sub">League rank after each week. Click any line to highlight that manager.</p><div class="card"><div id="bump"></div></div>` + `<h2>Playoff Bracket</h2><p class="sub">Winners bracket, ${s.playoffTeams} teams.</p>` + br;
  };
  pages.standings.after = (yr = curYear) => {
    bumpChart($('#bump'), +yr, M[slug(X.siteOwner || '')] ? slug(X.siteOwner) : (champs[+yr]?.champ || S[+yr].tById[S[+yr].teams.find((t) => t.seed === 1)?.id]?.mgr));
    bindTabs('st', (v) => go('#standings--' + v));
  };

  pages.power = () => {
    const pr = powerRankings(curYear);
    const tm = Object.fromEntries(C.teams.map((t) => [t.id, t]));
    return head(`Season ${curYear}`, 'Power Rankings', 'Built on the Oberon Mt. power rating, which rewards winning, average scoring, and range: ((avg × 6) + ((high + low) × 2) + ((win% × 200) × 2)) ÷ 10.') +
      `<div class="tbl-wrap"><table><thead><tr><th>#</th><th>Manager</th><th class="n">Rating</th><th class="n">Record</th><th class="n">Avg</th><th class="n">High</th><th class="n">Low</th><th class="n">Last 3 avg</th></tr></thead><tbody>
      ${pr.map((r, i) => `<tr><td class="rk ${i < 3 ? 'top' : ''}">${i + 1}</td><td>${mCell(r.mgr, `${esc(cleanTeam(tm[r.id].name))}`)}</td><td class="n"><b>${f1(r.rating)}</b></td><td class="n">${tm[r.id].w}-${tm[r.id].l}</td><td class="n">${f2(r.avg)}</td><td class="n">${f2(r.hi)}</td><td class="n">${f2(r.lo)}</td><td class="n">${f2(r.last3)}</td></tr>`).join('')}
      </tbody></table></div>`;
  };

  pages.managers = () => {
    const list = mgrs.map((m) => ({ m })).sort((a, b) => a.m.name.split(' ')[0].localeCompare(b.m.name.split(' ')[0]));
    return head('The League', 'Every Franchise, Every Season', `${mgrs.length} managers. Click a franchise for career record, year-by-year finishes, and franchise notes.`) +
      `<div class="mgrid four">${list.map(({ m }) => { const cur = m.seasons[curYear]; return `<a class="mcard2" href="#manager--${m.key}">${portrait(m)}<div class="mc-body"><div class="mc-name">${esc(m.name.split(' ')[0])}</div><div class="mc-team">${esc(cur ? cur.name : 'Former member')}</div></div></a>`; }).join('')}</div>`;
  };

  // ---------------------------------------------------------------- manager profile (Gridiron layout)
  function medalsFor(yr) {
    const S_ = S[yr]; if (!S_.lineupsFull || S_.lastDone < S_.regWeeks) return {};
    const st = LU[yr].filter((r) => r.started && r.w <= S_.regWeeks && !gone(r.mgr)); const out = {};
    for (const p of ['QB', 'RB', 'WR', 'TE']) { const agg = {}; for (const r of st.filter((r) => r.pos === p)) agg[r.mgr] = (agg[r.mgr] || 0) + r.pts; const b = Object.entries(agg).sort((x, y) => y[1] - x[1])[0]; if (b) out[p] = b[0]; }
    return out;
  }
  function finishOf(k, y) {
    const t = M[k].seasons[y]; const ch = champs[y];
    if (ch?.champ === k) return 1;
    if (S[y].complete || !S[y].active || S[y].lastDone >= S[y].finalWeek) return t.finalRank || null;
    return null;
  }
  // league-wide profile stats, so every number can show its rank
  const PROF = {};
  function profStats() {
    if (PROF.ready) return PROF;
    const keys = mgrs.map((m) => m.key);
    const weekTops = {}; const weeksFirst = {};
    for (const y of years) {
      const s_ = S[y];
      for (let w = 1; w <= s_.lastDone; w++) {
        const wk = allFinal.filter((x) => x.yr === y && x.w === w); if (!wk.length) continue;
        const top = wk.sort(by('s'))[0]; weekTops[top.m] = (weekTops[top.m] || 0) + 1;
        if (w <= s_.regWeeks) { const st = standingsThrough(y, w); if (st[0]) weeksFirst[st[0].mgr] = (weeksFirst[st[0].mgr] || 0) + 1; }
      }
    }
    for (const k of keys) {
      const c = career(k); const g = allFinal.filter((x) => x.m === k);
      const po = g.filter((x) => x.playoff && x.tier === 'WINNERS_BRACKET');
      const fin = years.filter((y) => M[k].seasons[y]).map((y) => finishOf(k, y));
      PROF[k] = { c, rec: `${c.all.w}-${c.all.l}${c.all.t ? '-' + c.all.t : ''}`, wp: c.all.n ? (c.all.w + c.all.t / 2) / c.all.n : 0,
        weekTops: weekTops[k] || 0, weeksFirst: weeksFirst[k] || 0,
        avgPF: c.all.n ? c.all.pf / c.all.n : 0, avgPA: c.all.n ? c.all.pa / c.all.n : 0,
        hi: g.length ? Math.max(...g.map((x) => x.s)) : 0, lo: g.length ? Math.min(...g.map((x) => x.s)) : 0,
        poApps: c.playoffApps, poRec: `${c.po.w}-${c.po.l}`, poAvg: po.length ? sum(po.map((x) => x.s)) / po.length : null,
        poHi: po.length ? Math.max(...po.map((x) => x.s)) : null, poLo: po.length ? Math.min(...po.map((x) => x.s)) : null,
        titles: c.titles.length, seconds: fin.filter((f) => f === 2).length, thirds: fin.filter((f) => f === 3).length };
    }
    PROF.keys = keys; PROF.ready = true; return PROF;
  }
  function rankOf(k, field, higherBetter = true) {
    const P_ = profStats(); const vals = P_.keys.map((x) => P_[x][field]).filter((v) => v != null);
    const v = P_[k][field]; if (v == null) return '';
    const better = vals.filter((x) => (higherBetter ? x > v : x < v)).length; const tie = vals.filter((x) => x === v).length > 1;
    return `Rank: #${tie ? 'T-' : ''}${better + 1}`;
  }
  function rivalOf(k) {
    const named = ((X.managers || {})[M[k].name] || {}).rival;
    if (named && M[slug(named)] && !gone(slug(named))) return slug(named);
    const cnt = {}; for (const g of allFinal.filter((x) => x.m === k && !gone(x.om))) { const o = (cnt[g.om] ||= { n: 0, w: 0 }); o.n++; if (g.won) o.w++; }
    return Object.entries(cnt).sort((a, b) => b[1].n - a[1].n || Math.abs(a[1].w * 2 - a[1].n) - Math.abs(b[1].w * 2 - b[1].n))[0]?.[0];
  }
  function h2h(k, o) { const g = allFinal.filter((x) => x.m === k && x.om === o); return { w: g.filter((x) => x.won).length, l: g.filter((x) => !x.won && !x.tie).length, t: g.filter((x) => x.tie).length, n: g.length, pf: g.length ? sum(g.map((x) => x.s)) / g.length : 0, pa: g.length ? sum(g.map((x) => x.os)) / g.length : 0, games: g }; }
  const tile = (v, label, rank) => `<div class="ptile"><div class="pv">${v}</div><div class="pl">${label}</div>${rank ? `<div class="pr">${rank}</div>` : ''}</div>`;
  const trophySvg = (kind) => {
    const col = { gold: ['#f6d27c', '#b8862c'], silver: ['#eef1f5', '#8f98a6'], bronze: ['#e7a76c', '#9a5a2a'] }[kind];
    return `<svg viewBox="0 0 60 90" class="tsvg"><defs><linearGradient id="t${kind}" x1="0" x2="1"><stop offset="0" stop-color="${col[1]}"/><stop offset=".45" stop-color="${col[0]}"/><stop offset="1" stop-color="${col[1]}"/></linearGradient></defs>
      <ellipse cx="30" cy="16" rx="13" ry="7.5" transform="rotate(-35 30 16)" fill="url(#t${kind})" stroke="#2a1d08" stroke-width="1.2"/><path d="M26 24 C26 42 20 55 18 66 H42 C40 55 34 42 34 24 Z" fill="url(#t${kind})" stroke="#2a1d08" stroke-width="1.2"/>
      <rect x="15" y="66" width="30" height="16" rx="2" fill="url(#t${kind})" stroke="#2a1d08" stroke-width="1.2"/><rect x="15" y="71" width="30" height="4" fill="rgba(0,0,0,.25)"/></svg>`;
  };
  const medalSvg = (pos) => `<svg viewBox="0 0 60 80" class="tsvg"><path d="M18 0 H30 L36 26 H24 Z" fill="#2f8a52"/><path d="M42 0 H30 L24 26 H36 Z" fill="#3fa766"/>
      <circle cx="30" cy="50" r="20" fill="url(#mg)" stroke="#6b4513" stroke-width="2"/><defs><radialGradient id="mg" cx=".35" cy=".35"><stop offset="0" stop-color="#ffe3a3"/><stop offset="1" stop-color="#c08a2e"/></radialGradient></defs>
      <circle cx="30" cy="50" r="14" fill="none" stroke="#7a5216" stroke-width="1.2"/><text x="30" y="55" text-anchor="middle" font-family="Anton, Impact, sans-serif" font-size="13" fill="#4a300a">${pos}</text></svg>`;

  pages.manager = (key, sub) => {
    const m = M[key]; if (!m || gone(key)) return head('Not found', 'No such manager');
    const P_ = profStats(); const st = P_[key]; const c = st.c; const bio = (X.managers || {})[m.name] || {};
    const cur = m.seasons[curYear];
    const allRank = [...P_.keys].sort((a, b) => P_[b].wp - P_[a].wp || P_[b].avgPF - P_[a].avgPF).indexOf(key) + 1;
    const rv = rivalOf(key); const rvRec = rv ? h2h(key, rv) : null;
    const notSet = '<span class="notset">Not set yet</span>';
    const firstSeason = Math.min(...c.seasons);
    const info = [
      ['Current team name', cur ? esc(cur.name) : 'Former member'],
      ['Member since', String(firstSeason)],
      ['Rival', rv ? `<a href="#manager--${rv}" class="rival">${esc(mName(rv))}</a> <span class="muted">(${rvRec.w}-${rvRec.l}${rvRec.t ? '-' + rvRec.t : ''})</span>` : notSet],
      ['Motto', bio.motto ? `“${esc(bio.motto)}”` : notSet],
      ['Favorite NFL team', bio.favoriteTeam ? esc(bio.favoriteTeam) : notSet],
      ['Hype song', bio.hypeSong ? esc(bio.hypeSong) : notSet]];
    // trophy shelf
    const shelf = [];
    for (const y of years) { if (!M[key].seasons[y]) continue; const f = finishOf(key, y); if (f === 1) shelf.push([trophySvg('gold'), 'Champion', y]); else if (f === 2) shelf.push([trophySvg('silver'), 'Second Place', y]); else if (f === 3) shelf.push([trophySvg('bronze'), 'Third Place', y]);
      const md = medalsFor(y); for (const [p, k] of Object.entries(md)) if (k === key) shelf.push([medalSvg(p), `${p} Medal`, y]);
      for (const [aw, who] of Object.entries((X.awards || {})[y] || {})) if (slug(who) === key) shelf.push([medalSvg('★'), aw, y]); }
    const tabs = [['career', 'Career Stats'], ['draft', 'Draft & Rosters'], ['schedule', 'Schedule'], ['rivalry', 'Rivalry'], ['hof', 'Hall of Fame']];
    const active = tabs.some((t) => t[0] === sub) ? sub : 'career';
    return `<div class="page-head" style="padding-bottom:6px"><div class="eyebrow">The League</div><h1>Every Franchise, Every Season</h1><p class="sub">${mgrs.length} managers. Click a franchise for career record, year-by-year finishes, and franchise notes.</p></div>
      <a href="#managers" class="backlink">← Back to all franchises</a>
      <div class="phead">${portrait(m, 'phead-pic')}
        <div class="phead-main"><div class="phead-name"><h2>${esc(m.name)}</h2><span class="rbadge">${st.rec} <b>#${allRank}</b></span></div>
          <div class="pinfo">${info.map(([k, v]) => `<div><div class="pk">${k}</div><div class="pvv">${v}</div></div>`).join('')}</div></div></div>
      ${bio.bio ? `<div class="pcard"><div class="plabel muted">Manager Bio</div><p class="pbio">${esc(bio.bio)}</p></div>` : ''}
      ${(bio.notes || []).length ? `<div class="pcard"><div class="plabel">Franchise Notes</div><ul class="pnotes">${bio.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}
      <div class="shelf"><div class="plabel muted">Trophy Shelf</div><div class="shelf-row">${shelf.length ? shelf.map(([svg, t, y]) => `<div class="tro">${svg}<div class="tt">${esc(t)}</div><div class="ty">${y}</div></div>`).join('') : '<div class="muted" style="font-size:13px;padding:10px 0">Empty, for now.</div>'}</div></div>
      <div class="ptabs">${tabs.map(([id, t]) => `<a href="#manager--${key}--${id}" class="${id === active ? 'on' : ''}">${t}</a>`).join('')}</div>
      <div class="ppanel">${profilePanel(key, active)}</div>`;
  };
  pages.manager.after = (arg) => {
    const sel = document.getElementById('h2hsel'); if (!sel) return;
    const key = location.hash.slice(1).split('--')[1];
    const draw = () => { const o = sel.value; const r = h2h(key, o); document.getElementById('rvtag').style.display = o === rivalOf(key) ? '' : 'none';
      document.getElementById('h2hbox').innerHTML = tile(`${r.w}-${r.l}${r.t ? '-' + r.t : ''}`, 'All-time record') + tile(r.n, 'Games played') + tile(r.n ? f1(r.pf) : '–', 'Avg points for') + tile(r.n ? f1(r.pa) : '–', 'Avg points against'); };
    sel.addEventListener('change', draw); draw();
  };
  function profilePanel(key, tab) {
    const P_ = profStats(); const st = P_[key]; const m = M[key];
    if (tab === 'career') {
      const rows = [...st.c.seasons].sort((a, b) => b - a).map((y) => { const t = m.seasons[y]; const s_ = S[y]; const reg = standingsThrough(y, Math.min(s_.lastDone, s_.regWeeks)).findIndex((r) => r.mgr === key) + 1; const regDone = s_.lastDone >= s_.regWeeks; const made = t.seed && t.seed <= s_.playoffTeams;
        const games = allFinal.filter((x) => x.yr === y && x.m === key); const f = finishOf(key, y);
        return `<tr><td>${y}</td><td>${t.w}-${t.l}${t.t ? '-' + t.t : ''}</td><td>${t.w}-${t.l}, ${ordinal(t.seed || reg)}</td><td>${!regDone ? '<span class="muted">—</span>' : made ? '<span class="w">✓</span>' : '<span class="l">✗</span>'}</td><td>${games.length ? f1(sum(games.map((x) => x.s)) / games.length) : '–'}</td><td>${f ? (f === 1 ? '🏆 Champion' : ordinal(f)) : 'In Progress'}</td></tr>`; }).join('');
      const opps = mgrs.filter((x) => x.key !== key).map((x) => x.key).sort((a, b) => mName(a).localeCompare(mName(b)));
      const rv = rivalOf(key);
      return `<div class="pgrid4">${tile(st.rec, 'All-time record')}${tile(pct(st.c.all.w, st.c.all.l, st.c.all.t), 'Win %', rankOf(key, 'wp'))}${tile(st.weekTops, 'Week high scores', rankOf(key, 'weekTops'))}${tile(st.weeksFirst, 'Weeks #1', rankOf(key, 'weeksFirst'))}
          ${tile(f1(st.avgPF), 'Avg PF', rankOf(key, 'avgPF'))}${tile(f1(st.avgPA), 'Avg PA', rankOf(key, 'avgPA'))}${tile(f2(st.hi), 'Highest score ever', rankOf(key, 'hi'))}${tile(f2(st.lo), 'Lowest score ever', rankOf(key, 'lo', false))}</div>
        <div class="pcard"><div class="plabel">Season History</div><div style="overflow-x:auto"><table class="ptable"><thead><tr><th>Year</th><th>W-L</th><th>Reg. season finish</th><th>Playoffs</th><th>Avg PF</th><th>Final finish</th></tr></thead><tbody>${rows}</tbody></table></div></div>
        <div class="pcard"><div class="plabel">Playoff Stats</div><div class="pgrid4 inner">${tile(st.poApps, 'Playoff appearances', rankOf(key, 'poApps'))}${tile(st.poRec, 'Playoff record')}${tile(st.poAvg == null ? '—' : f1(st.poAvg), 'Avg PF', rankOf(key, 'poAvg'))}${tile(st.poHi == null ? '—' : f2(st.poHi), 'Highest score', rankOf(key, 'poHi'))}
          ${tile(st.poLo == null ? '—' : f2(st.poLo), 'Lowest score', rankOf(key, 'poLo'))}${tile(st.titles, 'Championships', rankOf(key, 'titles'))}${tile(st.seconds, '2nd place finishes', rankOf(key, 'seconds'))}${tile(st.thirds, '3rd place finishes', rankOf(key, 'thirds'))}</div></div>
        <div class="pcard"><div class="plabel">Head-to-Head</div><div class="h2h-head"><h3>All-time record vs. opponent</h3><span class="rvtag" id="rvtag">Rival</span></div>
          <select id="h2hsel" class="psel">${opps.map((o) => `<option value="${o}" ${o === rv ? 'selected' : ''}>${esc(mName(o))}</option>`).join('')}</select>
          <div class="pgrid4 inner" id="h2hbox"></div></div>`;
    }
    if (tab === 'draft') {
      const draft = years.flatMap((y) => S[y].draft.filter((p) => S[y].tById[p[2]]?.mgr === key).map((p) => ({ y, p }))).sort((a, b) => b.y - a.y || a.p[0] - b.p[0]);
      const cur = m.seasons[curYear]; const roster = cur ? (S[curYear].rosters?.[cur.id] || []) : [];
      const myLU = allLU.filter((r) => r.mgr === key && r.started); const agg = {};
      for (const r of myLU) { const k = r.yr + ':' + r.pid; (agg[k] ||= { ...r, tot: 0, gp: 0 }); agg[k].tot += r.pts; agg[k].gp++; }
      const top = Object.values(agg).sort(by('tot')).slice(0, 10);
      const weeksOn = {}; for (const r of allLU.filter((r) => r.mgr === key)) weeksOn[r.pid] = (weeksOn[r.pid] || 0) + 1;
      const loyal = Object.entries(weeksOn).sort((a, b) => b[1] - a[1])[0];
      return `${loyal ? `<div class="pcard"><div class="plabel">Longest-tenured player</div><p style="margin:0">${esc(P(loyal[0])[0])} has spent ${loyal[1]} weeks on this roster.</p></div>` : ''}
        ${roster.length ? `<div class="pcard"><div class="plabel">Current Roster</div><div class="rgrid">${roster.map((id) => { const p = P(id); return `<div class="rpl"><span class="plx-pos sm ${(p[1] || '').toLowerCase().replace('/', '')}">${esc(p[1] || '—')}</span><div><b>${esc(p[0])}</b><div class="muted mono" style="font-size:11px">${esc(p[2])}</div></div></div>`; }).join('')}</div></div>` : ''}
        <div class="pcard"><div class="plabel">Draft History</div>${draft.length ? `<div style="overflow-x:auto"><table class="ptable"><thead><tr><th>Season</th><th>Round</th><th>Pick</th><th>Player</th><th>Pos</th></tr></thead><tbody>${draft.map(({ y, p }) => { const pl = P(p[3]); return `<tr><td>${y}</td><td>${p[1]}</td><td>${p[0]}</td><td><b>${esc(pl[0])}</b>${p[4] ? ' <span class="pill y">Keeper</span>' : ''}</td><td>${esc(pl[1])}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="muted">No draft data.</p>'}</div>
        <div class="pcard"><div class="plabel">Top Players</div>${top.length ? `<table class="ptable"><thead><tr><th>Player</th><th>Season</th><th>Starts</th><th>Points</th></tr></thead><tbody>${top.map((r) => `<tr><td><b>${esc(r.name)}</b> <span class="muted">${r.pos} · ${r.pro}</span></td><td>${r.yr}</td><td>${r.gp}</td><td>${f2(r.tot)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Fills in after the first weekly update.</p>'}</div>`;
    }
    if (tab === 'schedule') {
      return [...M[key] ? Object.keys(m.seasons).map(Number) : []].sort((a, b) => b - a).map((y) => {
        const g = S[y].games.filter((x) => x.hm === key || x.am === key).sort((a, b) => a.w - b.w);
        return `<div class="pcard"><div class="plabel">${y} Schedule</div><table class="ptable"><thead><tr><th>Week</th><th>Opponent</th><th>Result</th><th>Score</th></tr></thead><tbody>${g.map((x) => { const home = x.hm === key; const me = home ? x.hs : x.as, op = home ? x.as : x.hs; const res = !x.final ? '<span class="muted">—</span>' : (home ? x.win === 'HOME' : x.win === 'AWAY') ? '<span class="w">W</span>' : x.win === 'TIE' ? 'T' : '<span class="l">L</span>';
          return `<tr><td>${tierLabel(x)}</td><td>${mLink(home ? x.am : x.hm)}</td><td>${res}</td><td class="mono">${x.final ? `${f2(me)} – ${f2(op)}` : '—'}</td></tr>`; }).join('')}</tbody></table></div>`; }).join('');
    }
    if (tab === 'rivalry') {
      const rv = rivalOf(key); const r = rv ? h2h(key, rv) : null;
      const all = mgrs.filter((x) => x.key !== key).map((x) => ({ k: x.key, ...h2h(key, x.key) })).sort((a, b) => (b.w - b.l) - (a.w - a.l) || b.n - a.n);
      return `${rv ? `<div class="pcard rv"><div class="plabel" style="text-align:center">Rival${((X.managers || {})[m.name] || {}).rival ? '' : ' (most-played opponent)'}</div>
          <div class="rv-row"><a class="rv-side ${r.w > r.l ? 'lead' : ''}" href="#manager--${key}">${av(key, 'rv')}<span>${esc(mName(key).split(' ')[0])}</span></a><div class="rv-score"><span class="${r.w > r.l ? 'gold' : ''}">${r.w}</span>–<span class="${r.l > r.w ? 'gold' : ''}">${r.l}</span></div><a class="rv-side ${r.l > r.w ? 'lead' : ''}" href="#manager--${rv}">${av(rv, 'rv')}<span>${esc(mName(rv).split(' ')[0])}</span></a></div>
          <table class="ptable" style="margin-top:14px"><thead><tr><th>Season</th><th>Week</th><th>Result</th><th>Score</th></tr></thead><tbody>${[...r.games].sort((a, b) => b.yr - a.yr || b.w - a.w).map((g) => `<tr><td>${g.yr}</td><td>${tierLabel(g.g)}</td><td>${g.won ? '<span class="w">W</span>' : g.tie ? 'T' : '<span class="l">L</span>'}</td><td class="mono">${f2(g.s)} – ${f2(g.os)}</td></tr>`).join('')}</tbody></table></div>` : ''}
        <div class="pcard"><div class="plabel">Record vs. Every Manager</div><table class="ptable"><thead><tr><th>Opponent</th><th>Record</th><th>Games</th><th>Avg PF</th><th>Avg PA</th></tr></thead><tbody>${all.map((o) => `<tr><td>${mLink(o.k)}${o.k === rv ? ' <span class="rvtag">Rival</span>' : ''}</td><td class="${o.w > o.l ? 'w' : o.w < o.l ? 'l' : ''}">${o.w}-${o.l}${o.t ? '-' + o.t : ''}</td><td>${o.n}</td><td>${o.n ? f1(o.pf) : '–'}</td><td>${o.n ? f1(o.pa) : '–'}</td></tr>`).join('')}</tbody></table></div>`;
    }
    // Hall of Fame tab: this manager's place in the record book
    const g = allFinal.filter((x) => x.m === key);
    const allG = shownFinal; const rankScore = (v, hi = true) => 1 + allG.filter((x) => (hi ? x.s > v : x.s < v)).length;
    const best = [...g].sort(by('s')).slice(0, 5), worst = [...g].sort(by('s', 1)).slice(0, 3);
    const wins = g.filter((x) => x.won).map((x) => ({ ...x, mar: x.s - x.os })).sort(by('mar'));
    const pbest = ['QB', 'RB', 'WR', 'TE', 'K', 'D/ST'].map((p) => [p, allLU.filter((r) => r.mgr === key && r.started && r.pos === p).sort(by('pts'))[0]]).filter((x) => x[1]);
    const row = (x, val, note) => `<tr><td>${x.yr} ${tierLabel(x.g)}</td><td>vs ${mLink(x.om)}</td><td class="mono"><b>${val}</b></td><td class="muted">${note}</td></tr>`;
    return `<div class="pgrid4">${tile(st.titles ? '🏆'.repeat(st.titles) : '0', 'Championships')}${tile(st.weekTops, 'Week high scores')}${tile(f2(st.hi), 'Best score', `#${rankScore(st.hi)} all-time`)}${tile(wins[0] ? '+' + f1(wins[0].mar) : '—', 'Biggest win')}</div>
      <div class="pcard"><div class="plabel">Best Games</div><table class="ptable"><tbody>${best.map((x) => row(x, f2(x.s), `#${rankScore(x.s)} in league history`)).join('')}</tbody></table></div>
      <div class="pcard"><div class="plabel">Worst Games</div><table class="ptable"><tbody>${worst.map((x) => row(x, f2(x.s), `#${rankScore(x.s, false)} lowest in league history`)).join('')}</tbody></table></div>
      <div class="pcard"><div class="plabel">Best Single Weeks by Position</div>${pbest.length ? `<table class="ptable"><tbody>${pbest.map(([p, r]) => `<tr><td><span class="plx-pos sm ${p.toLowerCase().replace('/', '')}">${p}</span></td><td><b>${esc(r.name)}</b></td><td>${r.yr} week ${r.w}</td><td class="mono"><b>${f2(r.pts)}</b></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Fills in after the first weekly update.</p>'}</div>
      <p style="text-align:center;margin-top:16px"><a href="#records" class="mono" style="font-size:12px;letter-spacing:.1em">OPEN THE FULL RECORD BOOK →</a></p>`;
  }

  pages.rivalries = () => {
    const keys = mgrs.filter((m) => m.seasons[curYear]).map((m) => m.key).concat(mgrs.filter((m) => !m.seasons[curYear]).map((m) => m.key));
    const rec = {}; for (const g of allFinal) { const k = g.m + '|' + g.om; const r = (rec[k] ||= { w: 0, l: 0, t: 0, last: null }); g.tie ? r.t++ : g.won ? r.w++ : r.l++; if (!r.last || g.yr > r.last.yr || (g.yr === r.last.yr && g.w > r.last.w)) r.last = g; }
    const series = []; for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) { const r = rec[keys[i] + '|' + keys[j]]; if (r) series.push({ a: keys[i], b: keys[j], ...r, n: r.w + r.l + r.t }); }
    const defined = (X.rivalries || []).map((rv) => { const a = slug(rv.a), b = slug(rv.b); const r = rec[a + '|' + b] || { w: 0, l: 0, t: 0 }; return { ...rv, ak: a, bk: b, r }; });
    const side = (k, won) => `<a class="rv-side ${won ? 'lead' : ''}" href="#manager--${k}">${av(k, 'rv')}<span>${esc(mName(k).split(' ')[0])}</span></a>`;
    const card = (a, b, r, title, sub) => `<div class="card rv"><div class="card-k" style="text-align:center">${esc(title)}</div><div class="rv-row">${side(a, r.w > r.l)}<div class="rv-score"><span class="${r.w > r.l ? 'gold' : ''}">${r.w}</span>–<span class="${r.l > r.w ? 'gold' : ''}">${r.l}</span>${r.t ? '–' + r.t : ''}</div>${side(b, r.l > r.w)}</div>${sub ? `<div class="muted" style="font-size:12.5px;margin-top:10px;text-align:center">${sub}</div>` : ''}</div>`;
    const lastLine = (r) => r.last ? `Last meeting: ${r.last.yr} ${tierLabel(r.last.g)} · ${f2(r.last.s)}–${f2(r.last.os)}` : '';
    const closest = [...series].filter((s) => s.n >= 2).sort((a, b) => Math.abs(a.w - a.l) - Math.abs(b.w - b.l) || b.n - a.n).slice(0, 3);
    const lopsided = [...series].filter((s) => s.n >= 2).sort((a, b) => Math.abs(b.w - b.l) - Math.abs(a.w - a.l)).slice(0, 3);
    return head('The League', 'Rivalries', 'Every head-to-head series in league history, regular season and playoffs.') +
      (defined.length ? `<h2>Official Rivalries</h2><div class="grid g2">${defined.map((d) => card(d.ak, d.bk, d.r, d.name || 'Rivalry', [d.trophy && `Trophy: ${esc(d.trophy)}`, d.stakes && `Stakes: ${esc(d.stakes)}`].filter(Boolean).join(' · '))).join('')}</div>` : `<div class="note">Name your league's official rivalries (with trophies and stakes) in data/extras.json and they'll show up here.</div>`) +
      `<h2>Closest Series</h2><div class="grid g3">${closest.map((s) => card(s.a, s.b, s, `${s.n} meetings`, lastLine(s))).join('')}</div>
       <h2>Most Lopsided</h2><div class="grid g3">${lopsided.map((s) => card(s.a, s.b, s, `${s.n} meetings`, lastLine(s))).join('')}</div>
       <h2>Head-to-Head Matrix</h2><p class="sub">Row manager's record against each column manager.</p>
       <div class="tbl-wrap"><table class="matrix"><thead><tr><th></th>${keys.map((k) => `<th title="${esc(mName(k))}">${av(k, 'sm')}</th>`).join('')}</tr></thead><tbody>
       ${keys.map((a) => `<tr><th class="rowh">${mLink(a)}</th>${keys.map((b) => { if (a === b) return '<td class="self"></td>'; const r = rec[a + '|' + b]; if (!r) return '<td class="muted">–</td>'; return `<td class="${r.w > r.l ? 'pos' : r.w < r.l ? 'neg' : ''}">${r.w}-${r.l}${r.t ? '-' + r.t : ''}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
  };

  pages.trades = () => {
    const all = years.flatMap((y) => S[y].trades.map((t) => ({ y, t }))).sort((a, b) => (b.t.date || 0) - (a.t.date || 0));
    return head('The League', 'Trades', `${all.length} trade${all.length === 1 ? '' : 's'} on record.`) +
      (all.length ? `<div class="grid g2">${all.map(({ y, t }) => `<div class="card">${tradeLine(y, t)}</div>`).join('')}</div>` : '<div class="note">No trades yet.</div>');
  };

  pages.records = () => {
    const reg = allFinal;
    const top = (arr, k, n = 5, dir = -1) => [...arr].sort(by(k, dir)).slice(0, n);
    const gameRow = (x, val) => `<tr><td>${mLink(x.m)}</td><td class="muted">vs ${esc(mName(x.om))}</td><td>${x.yr} ${tierLabel(x.g)}</td><td class="n"><b>${val}</b></td></tr>`;
    const tblBlock = (title, rows) => `<div class="card"><h3>${title}</h3><div style="overflow-x:auto"><table><tbody>${rows}</tbody></table></div></div>`;
    const withMargin = reg.filter((x) => !gone(x.m)).map((x) => ({ ...x, margin: x.s - x.os, comb: x.s + x.os }));
    const winners = withMargin.filter((x) => x.won); const losers = withMargin.filter((x) => !x.won && !x.tie);
    // All-time standings
    const at = mgrs.map((m) => ({ m, c: career(m.key) })).sort((a, b) => (b.c.reg.w / (b.c.reg.n || 1)) - (a.c.reg.w / (a.c.reg.n || 1)));
    // Seasons
    const seasonTeams = years.flatMap((y) => S[y].teams.map((t) => ({ ...t, yr: y, mgr: S[y].tById[t.id].mgr, games: t.w + t.l + t.t })).filter((t) => t.games > 0 && !gone(t.mgr)));
    const seasRow = (t, val) => `<tr><td>${mLink(t.mgr)}</td><td class="muted">${t.yr}</td><td class="n"><b>${val}</b></td></tr>`;
    // Player single-week records (starters)
    const starters = allLU.filter((r) => r.started && !gone(r.mgr));
    const posBest = ['QB', 'RB', 'WR', 'TE', 'K', 'D/ST'].map((p) => [p, starters.filter((r) => r.pos === p).sort(by('pts'))[0]]).filter((x) => x[1]);
    const awards = X.awards || {};
    return head('Stats & History', 'Hall of Fame', 'The Record Book: champions, all-time standings, and the best and worst performances in league history.') +
      `<h2>Champions</h2><div class="grid g4" style="align-items:start">${[...years].reverse().map((y) => { const c = champs[y]; return `<div class="card ${c ? 'gold' : ''}"><div class="card-k">${y}</div>${c ? `${portrait(M[c.champ], 'champ-pic')}<div class="big" style="margin-top:10px">🏆 ${esc(mName(c.champ))}</div><div class="muted">${esc(M[c.champ].seasons[y]?.name || '')}</div>${c.runner && !gone(c.runner) ? `<div style="margin-top:8px;font-size:13px" class="muted">Runner-up: ${esc(mName(c.runner))}</div>` : ''}` : `<div class="big" style="margin-top:6px">TBD</div><div class="muted">Season in progress</div>`}${awards[y] ? Object.entries(awards[y]).map(([k, v]) => `<div style="font-size:13px;margin-top:4px"><span class="muted">${esc(k)}:</span> ${esc(v)}</div>`).join('') : ''}</div>`; }).join('')}</div>
      <h2>All-Time Standings</h2><div class="tbl-wrap"><table><thead><tr><th>#</th><th>Manager</th><th class="n">Seasons</th><th class="n">Record</th><th class="n">Win %</th><th class="n">Playoffs</th><th class="n">Titles</th><th class="n">PF</th><th class="n">Avg</th></tr></thead><tbody>
      ${at.map(({ m, c }, i) => `<tr><td class="rk ${i < 3 ? 'top' : ''}">${i + 1}</td><td>${mLink(m.key)}</td><td class="n">${c.seasons.length}</td><td class="n">${c.reg.w}-${c.reg.l}${c.reg.t ? '-' + c.reg.t : ''}</td><td class="n">${pct(c.reg.w, c.reg.l, c.reg.t)}</td><td class="n">${c.po.w}-${c.po.l}</td><td class="n">${c.titles.length ? '🏆'.repeat(c.titles.length) : '0'}</td><td class="n">${f2(c.all.pf)}</td><td class="n">${f2(c.all.n ? c.all.pf / c.all.n : 0)}</td></tr>`).join('')}</tbody></table></div>
      <h2>Game Records</h2><div class="grid g2">
        ${tblBlock('Highest score', top(withMargin, 's').map((x) => gameRow(x, f2(x.s))).join(''))}
        ${tblBlock('Lowest score', top(withMargin, 's', 5, 1).map((x) => gameRow(x, f2(x.s))).join(''))}
        ${tblBlock('Biggest blowout', top(winners, 'margin').map((x) => gameRow(x, '+' + f2(x.margin))).join(''))}
        ${tblBlock('Closest game', top(winners, 'margin', 5, 1).map((x) => gameRow(x, '+' + f2(x.margin))).join(''))}
        ${tblBlock('Highest score in a loss', top(losers, 's').map((x) => gameRow(x, f2(x.s))).join(''))}
        ${tblBlock('Lowest score in a win', top(winners, 's', 5, 1).map((x) => gameRow(x, f2(x.s))).join(''))}
      </div>
      <h2>Season Records</h2><p class="sub">Regular season.</p><div class="grid g2">
        ${tblBlock('Most points for', top(seasonTeams, 'pf').map((t) => seasRow(t, f2(t.pf))).join(''))}
        ${tblBlock('Fewest points for', top(seasonTeams, 'pf', 5, 1).map((t) => seasRow(t, f2(t.pf))).join(''))}
        ${tblBlock('Best record', top(seasonTeams, (t) => t.w / t.games + t.pf / 1e6).map((t) => seasRow(t, `${t.w}-${t.l}`)).join(''))}
        ${tblBlock('Most points against', top(seasonTeams, 'pa').map((t) => seasRow(t, f2(t.pa))).join(''))}
      </div>
      <h2>Playoff Records</h2><div class="grid g2">
        ${tblBlock('Highest playoff score', top(withMargin.filter((x) => x.playoff && x.tier === 'WINNERS_BRACKET'), 's').map((x) => gameRow(x, f2(x.s))).join('') || '<tr><td class="muted">No playoff games yet.</td></tr>')}
        ${tblBlock('Playoff wins', at.filter((a) => a.c.po.n).sort((a, b) => b.c.po.w - a.c.po.w).slice(0, 5).map(({ m, c }) => `<tr><td>${mLink(m.key)}</td><td class="n"><b>${c.po.w}-${c.po.l}</b></td></tr>`).join('') || '<tr><td class="muted">No playoff games yet.</td></tr>')}
      </div>
      <h2>Individual Bests by Position</h2><p class="sub">Best single-week starter performance at each position.</p>
      ${years.every((y) => S[y].lineupsFull) ? '' : partialNote(curYear)}
      <div class="grid g3" style="margin-top:12px">${posBest.map(([p, r]) => `<div class="card"><div class="card-k"><span class="pos-c-${p.replace('/', '')}">${p}</span></div><div class="big" style="margin-top:6px;font-size:24px">${esc(r.name)}</div><div class="pts mono" style="font-size:20px">${f2(r.pts)} pts</div><div style="margin-top:6px"><span class="owner">${esc(mName(r.mgr))}</span> <span class="muted">· ${r.yr} week ${r.w}</span></div></div>`).join('')}</div>`;
  };

  pages.draft = (yr = curYear) => {
    yr = +yr; const s = S[yr];
    const picks = s.draft; if (!picks.length) return head('Stats & History', 'Draft History') + seasonTabs(yr, 'dr') + '<div class="note">No draft data for this season.</div>';
    const rounds = Math.max(...picks.map((p) => p[1]));
    const order = picks.filter((p) => p[1] === 1).sort((a, b) => a[0] - b[0]).map((p) => p[2]);
    const ptsWhile = {}; for (const r of LU[yr]) if (r.started) ptsWhile[r.pid] = (ptsWhile[r.pid] || 0) + r.pts;
    const cols = order.length;
    let board = `<div class="board" style="grid-template-columns:40px repeat(${cols}, minmax(92px,1fr))"><div></div>${order.map((tid) => `<div class="hd" title="${esc(mName(tMgr(yr, tid)))}">${av(tMgr(yr, tid), 'sm')}<div>${esc(mName(tMgr(yr, tid)).split(' ')[0])}</div></div>`).join('')}`;
    for (let r = 1; r <= rounds; r++) {
      board += `<div class="hd">R${r}</div>`;
      for (const tid of order) { const p = picks.find((x) => x[1] === r && x[2] === tid); if (!p) { board += '<div></div>'; continue; } const pl = P(p[3]); board += `<div class="cell ${pl[1]}" title="${esc(pl[0])} · pick ${p[0]}"><div class="p">${esc(pl[0])}</div><div class="meta">${pl[1]} · #${p[0]}${p[4] ? ' · K' : ''}</div></div>`; }
    }
    board += '</div>';
    const firsts = years.map((y) => { const p = S[y].draft.find((x) => x[0] === 1); if (!p) return ''; const pl = P(p[3]); const tot = LU[y].filter((r) => r.pid === p[3] && r.started).reduce((a, r) => a + r.pts, 0); return `<div class="card"><div class="card-k">${y} · #1 overall</div><div class="big" style="margin-top:6px;font-size:24px">${esc(pl[0])}</div><div class="muted">${pl[1]} · ${pl[2]}</div><div style="margin-top:8px"><span class="owner">${esc(mName(tMgr(y, p[2])))}</span></div>${S[y].lineupsFull ? `<div class="mono" style="margin-top:8px">${f2(tot)} pts as a starter</div>` : ''}</div>`; }).join('');
    const partial = picks.length < rounds * cols;
    return head(`Season ${yr}`, 'Draft History', `${L.partial ? 'Snake' : rounds + '-round snake'} draft${s.draftDate ? ` held ${dateStr(s.draftDate)}` : ''}.`) + seasonTabs(yr, 'dr') +
      (partial || L.partial ? '<div class="note" style="margin-bottom:12px">This preview shows the first two rounds. The full board loads after the first weekly update.</div>' : '') +
      `<div class="tbl-wrap" style="padding:10px">${board}</div><h2>The #1 Overall Pick</h2><div class="grid g3">${firsts}</div>`;
  };
  pages.draft.after = () => bindTabs('dr', (v) => go('#draft--' + v));

  pages.medals = () => {
    const POS4 = ['QB', 'RB', 'WR', 'TE'];
    const tally = {}; const cards = [];
    for (const y of [...years].reverse()) {
      if (!S[y].lineupsFull) { cards.push(`<div class="card"><div class="card-k">${y}</div><p class="muted">Medals for ${y} are awarded once full weekly lineups load.</p></div>`); continue; }
      const st = LU[y].filter((r) => r.started && r.w <= S[y].regWeeks);
      const row = POS4.map((p) => { const agg = {}; for (const r of st.filter((r) => r.pos === p && !gone(r.mgr))) agg[r.mgr] = (agg[r.mgr] || 0) + r.pts; const best = Object.entries(agg).sort((a, b) => b[1] - a[1])[0]; if (best && S[y].lastDone >= S[y].regWeeks) tally[best[0]] = (tally[best[0]] || 0) + 1; return [p, best]; });
      cards.push(`<div class="card"><div class="card-k">${y}${S[y].lastDone >= S[y].regWeeks ? '' : ' · so far'}</div><table><tbody>${row.map(([p, b]) => `<tr><td class="pos-c-${p}"><b>${p}</b></td><td>${b ? mLink(b[0]) : '—'}</td><td class="n">${b ? f2(b[1]) : ''}</td></tr>`).join('')}</tbody></table></div>`);
    }
    const tl = Object.entries(tally).filter(([k]) => !gone(k)).sort((a, b) => b[1] - a[1]);
    return head('Stats & History', 'Medal Count', 'Each season, a medal goes to the manager whose starters scored the most at QB, RB, WR, and TE during the regular season.') +
      (tl.length ? `<h2>Running Total</h2><div class="tbl-wrap"><table><tbody>${tl.map(([k, n], i) => `<tr><td class="rk ${i < 3 ? 'top' : ''}">${i + 1}</td><td>${mLink(k)}</td><td class="n">${'🏅'.repeat(n)} ${n}</td></tr>`).join('')}</tbody></table></div>` : '') +
      `<h2>By Season</h2><div class="grid g2">${cards.join('')}</div>`;
  };

  pages.players = () => head('Stats & History', 'Player Search', 'Any NFL player who has been on a league roster: who drafted him, who started him, and his weekly scores.') +
    `<input class="search" id="ps" placeholder="Search a player, e.g. Justin Jefferson" autocomplete="off"><div id="pr" style="margin-top:18px"></div>${S[curYear].lineupsFull ? '' : '<div class="note" style="margin-top:16px">Weekly score history fills in after the first update. Drafted and rostered players are searchable now.</div>'}`;
  pages.players.after = () => {
    const known = new Set([...allLU.map((r) => String(r.pid)), ...years.flatMap((y) => S[y].draft.map((p) => String(p[3])))]);
    const list = [...known].map((id) => ({ id, p: P(id) })).sort((a, b) => a.p[0].localeCompare(b.p[0]));
    const show = (q) => {
      q = q.trim().toLowerCase();
      if (q.length < 2) { $('#pr').innerHTML = ''; return; }
      const hits = list.filter((x) => x.p[0].toLowerCase().includes(q)).slice(0, 12);
      $('#pr').innerHTML = hits.map(({ id, p }) => {
        const drafted = years.flatMap((y) => S[y].draft.filter((d) => String(d[3]) === id).map((d) => `${y}: round ${d[1]}, pick ${d[0]} by ${mLink(tMgr(y, d[2]))}`));
        const weeks = allLU.filter((r) => String(r.pid) === id).sort((a, b) => b.yr - a.yr || b.w - a.w);
        return `<div class="card" style="margin-bottom:12px"><div class="big" style="font-size:24px">${esc(p[0])}</div><div class="muted">${p[1]} · ${p[2]}</div>
          ${drafted.length ? `<div style="margin-top:8px;font-size:14px">Drafted ${drafted.join('; ')}</div>` : '<div class="muted" style="margin-top:8px;font-size:14px">Undrafted / waiver pickup</div>'}
          ${weeks.length ? `<div class="tbl-wrap" style="margin-top:10px"><table><thead><tr><th>Season</th><th>Week</th><th>Manager</th><th></th><th class="n">Pts</th></tr></thead><tbody>${weeks.map((r) => `<tr><td>${r.yr}</td><td>${r.w}</td><td>${mLink(r.mgr)}</td><td><span class="pill ${r.started ? 'g' : 'r'}">${r.started ? 'Started' : 'Bench'}</span></td><td class="n">${f2(r.pts)}</td></tr>`).join('')}</tbody></table></div>` : ''}</div>`;
      }).join('') || '<p class="muted">No players found.</p>';
    };
    $('#ps').addEventListener('input', (e) => show(e.target.value));
  };

  // ---------------------------------------------------------------- The Ranchers Report (weekly newsletter)
  function ratingsThrough(yr, uptoW) {
    const s = S[yr]; const out = {};
    for (const t of s.teams) {
      const mine = allFinal.filter((x) => x.yr === yr && x.t === t.id && x.w <= uptoW);
      if (!mine.length) { out[t.id] = 0; continue; }
      const sc = mine.map((x) => x.s); const wp = (mine.filter((x) => x.won).length + mine.filter((x) => x.tie).length / 2) / mine.length;
      out[t.id] = ((sum(sc) / sc.length) * 6 + (Math.max(...sc) + Math.min(...sc)) * 2 + wp * 400) / 10;
    }
    return out;
  }
  const winProb = (ra, rb) => 1 / (1 + Math.exp(-(ra - rb) / 16));
  function predictWeek(yr, w) {
    const rt = ratingsThrough(yr, w - 1);
    return S[yr].games.filter((g) => g.w === w && !gone(g.hm) && !gone(g.am)).map((g) => {
      const p = winProb(rt[g.h], rt[g.a]); const pickHome = p >= 0.5;
      return { g, pick: pickHome ? g.hm : g.am, prob: pickHome ? p : 1 - p, right: g.final ? (pickHome === (g.win === 'HOME')) : null };
    });
  }
  function predictionRecord(yr, uptoW) {
    let r = 0, n = 0;
    for (let w = 2; w <= uptoW; w++) for (const p of predictWeek(yr, w)) if (p.right !== null) { n++; if (p.right) r++; }
    return { r, n };
  }
  function streakAfter(yr, tid, w) {
    const mine = allFinal.filter((x) => x.yr === yr && x.t === tid && x.w <= w && !x.playoff).sort((a, b) => b.w - a.w);
    if (!mine.length) return { t: '', n: 0 };
    const t = mine[0].won ? 'W' : 'L'; let n = 0; for (const x of mine) { if ((x.won ? 'W' : 'L') === t) n++; else break; }
    return { t, n };
  }
  function reportFor(yr, w) {
    const s = S[yr]; const games = s.games.filter((g) => g.w === w && g.final);
    if (!games.length) return null;
    const issueNo = years.indexOf(yr) * 20 + w; const seasonNo = years.indexOf(yr) + 1;
    const nm = (k) => esc(mName(k)); const fn = (k) => esc(mName(k).split(' ')[0]);
    const sd = games.flatMap((g) => sides(g).map((x) => ({ ...x, g }))).filter((x) => !gone(x.m));
    const wins = sd.filter((x) => x.won).map((x) => ({ ...x, mar: x.s - x.os }));
    const hi = [...sd].sort(by('s'))[0], lo = [...sd].sort(by('s', 1))[0];
    const close = [...wins].sort(by('mar', 1))[0], blow = [...wins].sort(by('mar'))[0];
    const preds = predictWeek(yr, w);
    const upsets = preds.filter((p) => p.right === false && w > 1).sort((a, b) => b.prob - a.prob);
    const motwG = pickMotw(yr, w, s.games.filter((g) => g.w === w));
    const lu = LU[yr].filter((r) => r.w === w && !gone(r.mgr));
    const star = lu.filter((r) => r.started).sort(by('pts'))[0];
    const bench = lu.filter((r) => !r.started).sort(by('pts'))[0];
    const priorAll = allFinal.filter((x) => (x.yr < yr || (x.yr === yr && x.w < w)));
    const allHigh = priorAll.length ? Math.max(...priorAll.map((x) => x.s)) : 0, allLow = priorAll.length ? Math.min(...priorAll.map((x) => x.s)) : 1e9;
    const seasonPrior = priorAll.filter((x) => x.yr === yr);
    const seasonHigh = seasonPrior.length ? Math.max(...seasonPrior.map((x) => x.s)) : 0;
    const isPO = w > s.regWeeks;
    // --- headline
    let headline, deck;
    const champG = isPO && w === s.finalWeek ? games.find((g) => g.tier === 'WINNERS_BRACKET') : null;
    if (champG) { const c = champG.win === 'HOME' ? champG.hm : champG.am; const r = champG.win === 'HOME' ? champG.am : champG.hm; headline = `${nm(c)} wins the ${yr} championship`; deck = `${fn(c)} beats ${fn(r)} ${f2(Math.max(champG.hs, champG.as))}-${f2(Math.min(champG.hs, champG.as))} for the title`; }
    else if (w === s.regWeeks) { const st = standingsThrough(yr, w); headline = `The regular season is over: ${nm(st[0].mgr)} takes the 1-seed`; deck = `The bracket is set, and ${s.playoffTeams} teams are still alive`; }
    else if (hi.s > allHigh && allHigh) { headline = `${nm(hi.m)} sets a league record with ${f2(hi.s)}`; deck = `The highest score in league history`; }
    else if (upsets.length && upsets[0].prob >= 0.65) { const u = upsets[0]; const wnr = u.g.win === 'HOME' ? u.g.hm : u.g.am; const lsr = u.g.win === 'HOME' ? u.g.am : u.g.hm; headline = `Upset alert: ${nm(wnr)} takes down ${nm(lsr)}`; deck = `The Report gave ${fn(lsr)} a ${Math.round(u.prob * 100)}% chance and it didn't matter`; }
    else { headline = `${nm(hi.m)} drops ${f2(hi.s)} to lead Week ${w}`; deck = isPO ? 'Playoff football in The Ranchers' : 'Another week in The Ranchers'; }
    // --- lede
    const lede = [];
    lede.push(`Week ${w} belonged to ${nm(hi.m)}, whose ${f2(hi.s)} was the top score of the week${hi.s > seasonHigh && seasonHigh ? ` and a new ${yr} high` : ''}.`);
    if (close) lede.push(`The tightest finish was ${nm(close.m)} over ${esc(oName(close.om))} by ${f2(close.mar)}${close.mar < 2 ? ', which is about as close as it gets' : ''}.`);
    if (blow && blow !== close && blow.mar >= 30) lede.push(`On the other end, ${nm(blow.m)} ran ${esc(oName(blow.om))} off the field by ${f1(blow.mar)}.`);
    if (lo) lede.push(`${nm(lo.m)} had the rough week, scoring just ${f2(lo.s)}${lo.s < allLow ? ', the lowest score in league history' : ''}.`);
    const note = ((X.wire || {})[yr] || {})[w];
    // --- sections
    const sec = [];
    const res = games.filter((g) => !(gone(g.hm) && gone(g.am))).map((g) => {
      const W = g.win === 'HOME' ? g.hm : g.am, Lr = g.win === 'HOME' ? g.am : g.hm, ws = Math.max(g.hs, g.as), ls = Math.min(g.hs, g.as), mar = ws - ls;
      const p = preds.find((x) => x.g === g); const tags = [];
      if (g === motwG) tags.push('Matchup of the Week'); if (mar >= 40) tags.push('Blowout'); if (mar < 5) tags.push('Nail-biter'); if (p && p.right === false && w > 1) tags.push('Upset');
      return `<li><b>${nm(W)}</b> ${f2(ws)}, ${esc(oName(Lr))} ${f2(ls)}${g.playoff ? ` <span class="muted">(${tierLabel(g)})</span>` : ''}${tags.map((t) => ` <span class="rr-tag">${t}</span>`).join('')}</li>`;
    });
    sec.push([`Week ${w} Results`, `<ul class="rr-list">${res.join('')}</ul>`]);
    if (motwG && motwG.final) {
      const W = motwG.win === 'HOME' ? motwG.hm : motwG.am; const Lr = motwG.win === 'HOME' ? motwG.am : motwG.hm;
      const ser = allFinal.filter((x) => x.m === W && x.om === Lr && (x.yr < yr || (x.yr === yr && x.w <= w)));
      const sw = ser.filter((x) => x.won).length, sl = ser.filter((x) => !x.won && !x.tie).length;
      const serTxt = sw === sl ? `That evens the all-time series at ${sw}-${sl}.` : sw > sl ? `${fn(W)} now leads the all-time series ${sw}-${sl}.` : `${esc(oName(Lr).split(' ')[0])} still leads the all-time series ${sl}-${sw}.`;
      sec.push(['Matchup of the Week', `<p>${nm(W)} won the week's marquee game over ${esc(oName(Lr))}, ${f2(Math.max(motwG.hs, motwG.as))}-${f2(Math.min(motwG.hs, motwG.as))}. ${serTxt}</p>`]);
    }
    if (star || bench) sec.push(['Stars and Blunders', `<ul class="rr-list">${star ? `<li><b>Player of the week:</b> ${esc(star.name)} (${star.pos}) scored ${f2(star.pts)} for ${nm(star.mgr)}.</li>` : ''}${bench && bench.pts >= 12 ? `<li><b>Left on the bench:</b> ${nm(bench.mgr)} sat ${esc(bench.name)} and his ${f2(bench.pts)} points.</li>` : ''}</ul>`]);
    const notes = [];
    if (hi.s > allHigh && allHigh) notes.push(`${nm(hi.m)}'s ${f2(hi.s)} is a new all-time league record (previous best ${f2(allHigh)}).`);
    else if (hi.s > seasonHigh && seasonHigh) notes.push(`${nm(hi.m)}'s ${f2(hi.s)} is the new ${yr} season high.`);
    if (lo.s < allLow) notes.push(`${nm(lo.m)}'s ${f2(lo.s)} is the lowest score in league history.`);
    if (!isPO) {
      const streaks = s.teams.filter((t) => !gone(s.tById[t.id].mgr)).map((t) => ({ m: s.tById[t.id].mgr, ...streakAfter(yr, t.id, w) })).filter((x) => x.n >= 3).sort((a, b) => b.n - a.n);
      for (const x of streaks.slice(0, 3)) notes.push(`${nm(x.m)} has ${x.t === 'W' ? 'won' : 'lost'} ${x.n} straight.`);
    }
    const allPts = sd.map((x) => x.s); notes.push(`League average this week: ${f2(sum(allPts) / allPts.length)} points.`);
    sec.push(['Records and Notes', `<ul class="rr-list">${notes.map((n) => `<li>${n}</li>`).join('')}</ul>`]);
    const tr = s.trades.filter((t) => t.w === w);
    sec.push(['Trade Market', tr.length ? tr.map((t) => tradeLine(yr, t)).join('') : '<p class="muted">No trades this week.</p>']);
    if (!isPO) {
      const st = standingsThrough(yr, w).filter((r) => !gone(r.mgr));
      sec.push([w === s.regWeeks ? 'Final Standings' : 'Playoff Picture', `<ol class="rr-list rr-ol">${st.map((r, i) => `<li class="${i === s.playoffTeams - 1 ? 'cutline' : ''}">${nm(r.mgr)} <span class="muted">${r.w}-${r.l}${r.t ? '-' + r.t : ''} · ${f2(r.pf)} PF</span></li>`).join('')}</ol><p class="muted" style="font-size:12.5px">Top ${s.playoffTeams} make the playoffs. Tiebreaker shown: points for.</p>`]);
    }
    const nextG = s.games.filter((g) => g.w === w + 1);
    if (nextG.length) {
      const np = predictWeek(yr, w + 1);
      sec.push([`Week ${w + 1}: Matchups and Predictions`, `<ul class="rr-list">${np.map((p) => `<li>${nm(p.g.hm)} vs ${nm(p.g.am)}${p.g.playoff ? ` <span class="muted">(${tierLabel(p.g)})</span>` : ''}: <b>${fn(p.pick)}</b> <span class="muted">(${Math.round(p.prob * 100)}%)</span>${p.right === true ? ' <span class="rr-ok">✓</span>' : p.right === false ? ' <span class="rr-x">✗</span>' : ''}</li>`).join('')}</ul>`]);
    }
    const pr = predictionRecord(yr, w);
    return { yr, w, issueNo, seasonNo, title: `The Ranchers Report: Season ${seasonNo}, No. ${w} (Week ${w} Recap${nextG.length ? ` / Week ${w + 1} Preview` : ''})`, headline, deck, lede: lede.join(' '), note, sec, pr };
  }
  function issueHtml(r, full) {
    return `<article class="rr ${full ? 'full' : ''}">
      <div class="rr-mast"><span>Season ${r.yr} · Week ${r.w}</span><span>The Ranchers Report</span></div>
      <div class="rr-title">${esc(r.title)}</div>
      <div class="rr-deck">${esc(r.deck)}</div>
      <h3 class="rr-head">${r.headline}</h3>
      ${r.note ? `<p class="rr-note"><b>From the commissioner:</b> ${esc(r.note)}</p>` : ''}
      <p class="rr-lede">${r.lede}</p>
      ${r.pr.n ? `<div class="rr-pred">Season prediction record: ${r.pr.r}-${r.pr.n - r.pr.r} (${Math.round((r.pr.r / r.pr.n) * 100)}%)</div>` : ''}
      ${full ? r.sec.map(([h, b]) => `<section><h4>${h}</h4>${b}</section>`).join('') : ''}
    </article>`;
  }
  // ---------------------------------------------------------------- Year-end trade special
  function seasonAwards(yr) {
    const s = S[yr]; const fin = allFinal.filter((x) => x.yr === yr && !gone(x.m)); const reg = fin.filter((x) => !x.playoff);
    const A = []; const add = (id, title, m, val, sub = '') => m && A.push({ id, title, m, val, sub });
    const tm = (m) => s.teams.find((t) => s.tById[t.id].mgr === m);
    const live = s.teams.filter((t) => !gone(s.tById[t.id].mgr)).map((t) => ({ t, m: s.tById[t.id].mgr }));
    const ch = champs[yr]; if (ch) add('champ', 'League Champion', ch.champ, '🏆', `Beat ${mName(ch.runner)} in the final`);
    const rs = [...live].sort((a, b) => (a.t.seed || 99) - (b.t.seed || 99))[0]; add('regseason', 'Regular Season Champion', rs.m, `${rs.t.w}-${rs.t.l}`, 'The 1 seed');
    const md = medalsFor(yr); for (const p of ['QB', 'RB', 'WR', 'TE']) if (md[p]) { const pts = sum(LU[yr].filter((r) => r.started && r.w <= s.regWeeks && r.mgr === md[p] && r.pos === p).map((r) => r.pts)); add('medal' + p, `${p} Medal`, md[p], f1(pts), `Most regular-season ${p} points`); }
    const pk = [...live].sort((a, b) => b.t.pf - a.t.pf)[0]; add('pointsking', 'Points King', pk.m, f1(pk.t.pf), 'Most regular-season points');
    const ap = {}; for (let w = 1; w <= s.regWeeks; w++) { const wk = reg.filter((x) => x.w === w); for (const x of wk) { ap[x.m] = ap[x.m] || [0, 0]; for (const y of wk) if (y !== x) ap[x.m][x.s > y.s ? 0 : 1]++; } }
    const luck = live.map(({ t, m }) => { const a = ap[m] || [0, 1]; return { m, t, d: t.w / (t.w + t.l || 1) - a[0] / (a[0] + a[1] || 1), a }; });
    const lk = [...luck].sort((a, b) => b.d - a.d)[0], ul = [...luck].sort((a, b) => a.d - b.d)[0];
    add('lucky', 'Luckiest Manager', lk.m, `${lk.t.w}-${lk.t.l}`, `Would have been ${lk.a[0]}-${lk.a[1]} playing everyone every week`);
    add('unlucky', 'Unluckiest Manager', ul.m, `${ul.t.w}-${ul.t.l}`, `Would have been ${ul.a[0]}-${ul.a[1]} playing everyone every week`);
    const hi = [...fin].sort(by('s'))[0]; add('high', 'Highest Score', hi.m, f2(hi.s), `Week ${hi.w} vs ${mName(hi.om)}`);
    const lo = [...fin].sort(by('s', 1))[0]; add('low', 'Lowest Score', lo.m, f2(lo.s), `Week ${lo.w} vs ${mName(lo.om)}`);
    const wins = fin.filter((x) => x.won).map((x) => ({ ...x, mar: x.s - x.os }));
    const bl = [...wins].sort(by('mar'))[0]; add('blowout', 'Biggest Blowout', bl.m, '+' + f1(bl.mar), `${f2(bl.s)}-${f2(bl.os)} over ${mName(bl.om)}, Week ${bl.w}`);
    const cl = [...wins].sort(by('mar', 1))[0]; add('closest', 'Closest Win', cl.m, '+' + f2(cl.mar), `${f2(cl.s)}-${f2(cl.os)} over ${mName(cl.om)}, Week ${cl.w}`);
    const hb = fin.filter((x) => !x.won && !x.tie).sort(by('s'))[0]; add('heartbreak', 'Heartbreaker', hb.m, f2(hb.s), `Highest score in a loss: lost to ${mName(hb.om)}, Week ${hb.w}`);
    const crowns = {}; for (let w = 1; w <= s.regWeeks; w++) { const b = reg.filter((x) => x.w === w).sort(by('s'))[0]; if (b) crowns[b.m] = (crowns[b.m] || 0) + 1; }
    const cr = Object.entries(crowns).sort((a, b) => b[1] - a[1])[0]; if (cr) add('crowns', 'Weekly High Score Crowns', cr[0], cr[1], `Top score in ${cr[1]} of ${s.regWeeks} regular-season weeks`);
    const lows = {}; for (let w = 1; w <= s.regWeeks; w++) { const b = reg.filter((x) => x.w === w).sort(by('s', 1))[0]; if (b) lows[b.m] = (lows[b.m] || 0) + 1; }
    const lw = Object.entries(lows).sort((a, b) => b[1] - a[1])[0]; if (lw) add('basement', 'Basement Dweller', lw[0], lw[1], `Lowest score of the week ${lw[1]} times`);
    const st = LU[yr].filter((r) => r.started && !gone(r.mgr)); const ptot = {}; for (const r of st) { const k = r.pid + '|' + r.mgr; ptot[k] = (ptot[k] || 0) + r.pts; }
    const mvp = Object.entries(ptot).sort((a, b) => b[1] - a[1])[0]; if (mvp) { const [pid, m] = mvp[0].split('|'); add('mvp', 'League MVP', m, f1(mvp[1]), `${P(pid)[0]} (${P(pid)[1]}), most starter points for one team`); }
    const bw = [...st].sort(by('pts'))[0]; if (bw) add('bestweek', 'Performance of the Year', bw.mgr, f2(bw.pts), `${bw.name} (${bw.pos}), Week ${bw.w}`);
    const bb = LU[yr].filter((r) => !r.started && !gone(r.mgr) && r.pos !== 'K').sort(by('pts'))[0]; if (bb) add('bench', 'Bench Blunder of the Year', bb.mgr, f2(bb.pts), `Sat ${bb.name} (${bb.pos}) in Week ${bb.w}`);
    const ptsOn = (pid, tid) => sum(LU[yr].filter((r) => r.pid === pid && r.tid === tid && r.started).map((r) => r.pts));
    const picks = s.draft.map((d) => ({ d, m: tMgr(yr, d[2]), v: ptsOn(d[3], d[2]) })).filter((x) => !gone(x.m));
    const steal = picks.filter((x) => x.d[1] >= 6).sort(by('v'))[0]; if (steal) add('steal', 'Draft Steal', steal.m, f1(steal.v), `${P(steal.d[3])[0]}, round ${steal.d[1]} (pick ${steal.d[0]})`);
    const bust = picks.filter((x) => x.d[1] <= 2).sort(by('v', 1))[0]; if (bust) add('bust', 'Draft Bust', bust.m, f1(bust.v), `${P(bust.d[3])[0]}, round ${bust.d[1]} (pick ${bust.d[0]}), starter points for him`);
    const own = new Set([...s.draft.map((d) => d[3] + '_' + d[2]), ...s.trades.flatMap((t) => t.items.map((i) => i[0] + '_' + i[2]))]); const wv = {};
    for (const r of st) { const k = r.pid + '_' + r.tid; if (!own.has(k)) wv[k] = (wv[k] || 0) + r.pts; }
    const wg = Object.entries(wv).sort((a, b) => b[1] - a[1])[0]; if (wg) { const [pid, tid] = wg[0].split('_'); add('waiver', 'Waiver Wire Gem', tMgr(yr, +tid), f1(wg[1]), `${P(pid)[0]} (${P(pid)[1]}), off the wire`); }
    const wk = [...live].sort((a, b) => (b.t.moves?.acq || 0) - (a.t.moves?.acq || 0))[0]; if (wk.t.moves) add('waiverking', 'Waiver Wire Addict', wk.m, wk.t.moves.acq, 'Most pickups');
    return A;
  }
  function tradeLedger(yr) {
    const s = S[yr]; const rows = LU[yr];
    const ptsFor = (pid, tid, w) => { let pts = 0, gp = 0; for (const r of rows) if (r.pid === pid && r.tid === tid && r.w >= w && r.started) { pts += r.pts; gp++; } return { pts, gp }; };
    const out = s.trades.map((t, i) => {
      const tids = [...new Set(t.items.flatMap((x) => [x[1], x[2]]))];
      const side = {}; for (const tid of tids) { const got = t.items.filter((x) => x[2] === tid).map((x) => ({ pid: x[0], name: P(x[0])[0], pos: P(x[0])[1], ...ptsFor(x[0], tid, t.w) })); side[tid] = { got, tot: sum(got.map((g) => g.pts)) }; }
      for (const tid of tids) side[tid].net = side[tid].tot - sum(tids.filter((o) => o !== tid).map((o) => side[o].tot));
      return { i, t, tids, side };
    });
    const byMgr = {}; for (const d of out) for (const tid of d.tids) { const m = tMgr(yr, tid); (byMgr[m] = byMgr[m] || []).push({ d, tid, net: d.side[tid].net }); }
    return { list: out, byMgr };
  }
  function tradeCard(yr, d, tid, kind) {
    const other = d.tids.find((o) => o !== tid); const me = d.side[tid], them = d.side[other];
    const pl = (g) => g.length ? g.map((x) => `${esc(x.name)} <span class="muted">${x.pos} · ${f1(x.pts)}</span>`).join('<br>') : '<span class="muted">Nothing</span>';
    return `<div class="yt-deal ${kind}"><div class="yt-k">${kind === 'best' ? 'Best trade' : 'Worst trade'} · Week ${d.t.w}<span class="yt-net ${me.net >= 0 ? 'pos' : 'neg'}">${me.net >= 0 ? '+' : ''}${f1(me.net)}</span></div>
      <div class="yt-sides"><div><div class="yt-lab">Got</div>${pl(me.got)}</div><div><div class="yt-lab">Sent to ${esc(mName(tMgr(yr, other)).split(' ')[0])}</div>${pl(them.got)}</div></div></div>`;
  }
  const specials = () => Object.entries(X.specialIssues || {}).map(([id, v]) => ({ id, ...v })).filter((v) => S[v.yr]).sort((a, b) => b.yr - a.yr);
  function specialHtml(sp, full) {
    const yr = sp.yr, s = S[yr]; const led = tradeLedger(yr);
    const order = [...s.teams].sort((a, b) => (a.finalRank || 99) - (b.finalRank || 99)).map((t) => s.tById[t.id].mgr).filter((m) => m && !gone(m));
    const blocks = order.map((m) => {
      const txt = (sp.managers || {})[mName(m)] || {}; const mine = (led.byMgr[m] || []).slice().sort((a, b) => b.net - a.net);
      const t = s.teams.find((x) => s.tById[x.id].mgr === m); const tot = sum(mine.map((x) => x.net));
      const meta = `${t.finalRank === 1 ? '🏆 Champion' : 'Finished ' + ordinal(t.finalRank)} · ${t.w}-${t.l} · ${mine.length} trade${mine.length === 1 ? '' : 's'}${mine.length ? ` · net ${tot >= 0 ? '+' : ''}${f1(tot)}` : ''}`;
      let body = '';
      if (!mine.length) body = `<p>${esc(txt.none || 'No trades this season.')}</p>`;
      else {
        const best = mine[0], worst = mine[mine.length - 1];
        body = `<div class="yt-pair">${tradeCard(yr, best.d, best.tid, 'best')}${mine.length > 1 ? tradeCard(yr, worst.d, worst.tid, 'worst') : ''}</div>${txt.best ? `<p><b>The good:</b> ${esc(txt.best)}</p>` : ''}${txt.worst ? `<p><b>The bad:</b> ${esc(txt.worst)}</p>` : ''}`;
      }
      return `<section class="yt-mgr"><div class="yt-top">${av(m, 'md')}<div><h4><a href="#manager--${m}">${esc(mName(m))}</a></h4><div class="yt-meta">${esc(M[m].seasons[yr]?.name || '')} · ${meta}</div></div></div>${body}${txt.verdict ? `<p class="yt-verdict"><b>Verdict:</b> ${esc(txt.verdict)}</p>` : ''}</section>`;
    });
    const ch = champs[yr];
    return `<article class="rr ${full ? 'full' : ''}">
      <div class="rr-mast"><span>Season ${yr} · Year-End Special</span><span>The Ranchers Report</span></div>
      <div class="rr-title">${esc(sp.title)}</div><div class="rr-deck">${esc(sp.deck)}</div>
      <h3 class="rr-head">${esc(sp.headline)}</h3>
      ${ch && full ? `<div class="yt-champ">${portrait(M[ch.champ], 'champ-pic')}<div><div class="card-k">${yr} Champion</div><div class="big">🏆 ${esc(mName(ch.champ))}</div><div class="muted">${esc(M[ch.champ].seasons[yr]?.name || '')}${ch.runner ? ` · beat ${esc(mName(ch.runner))} in the final` : ''}</div></div></div>` : ''}
      <p class="rr-lede">${esc(sp.lede)}</p>
      ${full ? `${(sp.sections || []).map(([h, b]) => `<section><h4>${esc(h)}</h4><p class="rr-lede">${esc(b)}</p></section>`).join('')}
      <section><h4>Final Standings</h4><ol class="rr-list rr-ol">${order.map((m) => { const t = s.teams.find((x) => s.tById[x.id].mgr === m); return `<li>${esc(mName(m))} <span class="muted">${esc(M[m].seasons[yr]?.name || '')} · ${t.w}-${t.l} · ${f2(t.pf)} PF</span>${t.finalRank === 1 ? ' 🏆' : t.finalRank === 2 ? ' 🥈' : t.finalRank === 3 ? ' 🥉' : ''}</li>`; }).join('')}</ol></section>
      <section><h4>The ${yr} Ranchers Awards</h4><div class="aw-grid">${seasonAwards(yr).map((a) => `<div class="aw"><div class="aw-k">${esc(a.title)}</div><div class="aw-who">${av(a.m, 'sm')}<a href="#manager--${a.m}">${esc(mName(a.m))}</a><span class="aw-v">${esc(String(a.val))}</span></div><div class="aw-sub">${esc(a.sub)}</div>${(sp.quips || {})[a.id] ? `<div class="aw-q">${esc(sp.quips[a.id])}</div>` : ''}</div>`).join('')}</div></section>
      <section><h4>The Trade Autopsy</h4><p class="muted" style="font-size:13px">${esc(sp.method || '')}</p></section>${blocks.join('')}
      <section><h4>Every Trade of ${yr}</h4>${led.list.map((d) => `<div class="yt-row"><span class="card-k">Wk ${d.t.w}</span>${d.tids.map((tid) => `<span>${esc(mName(tMgr(yr, tid)).split(' ')[0])} <b class="${d.side[tid].net >= 0 ? 'pos' : 'neg'}">${d.side[tid].net >= 0 ? '+' : ''}${f1(d.side[tid].net)}</b> <span class="muted">(${d.side[tid].got.map((g) => esc(g.name)).join(', ') || 'nothing'})</span></span>`).join('<span class="muted"> · </span>')}</div>`).join('')}</section>
      ${sp.closing ? `<section><p class="rr-lede">${esc(sp.closing)}</p></section>` : ''}` : ''}
    </article>`;
  }
  function latestReport() { for (const y of [...years].reverse()) for (let w = S[y].finalWeek; w >= 1; w--) { const r = reportFor(y, w); if (r) return r; } return null; }
  pages.report = (arg) => {
    if (arg && arg.startsWith('sp-')) { const sp = specials().find((x) => x.id === arg.slice(3)); if (sp) return head('The Ranchers Report', `${sp.yr} Year-End Special`, '') + `<p><a href="#report" class="mono" style="font-size:12px">← ALL ISSUES</a></p>` + specialHtml(sp, true); }
    if (arg) { const [y, w] = arg.split('-').map(Number); const r = S[y] && reportFor(y, w); if (r) return head('The Ranchers Report', `Week ${w}, ${y}`, '') + `<p><a href="#report" class="mono" style="font-size:12px">← ALL ISSUES</a></p>` + issueHtml(r, true); }
    const items = specials().map((sp) => `<a class="rr-item special" href="#report--sp-${sp.id}"><div class="rr-mast"><span>Season ${sp.yr} · Year-End Special</span><span>Special</span></div><div class="rr-head sm">${esc(sp.headline)}</div><div class="muted" style="font-size:13px">${esc(sp.deck)}</div></a>`);
    for (const y of [...years].reverse()) for (let w = S[y].finalWeek; w >= 1; w--) { const r = reportFor(y, w); if (r) items.push(`<a class="rr-item" href="#report--${y}-${w}"><div class="rr-mast"><span>Season ${y} · Week ${w}</span><span>No. ${w}</span></div><div class="rr-head sm">${r.headline}</div><div class="muted" style="font-size:13px">${esc(r.deck)}</div></a>`); }
    return head('More', 'The Ranchers Report', 'The league newsletter: a new issue every week, written from that week’s results. Add a commissioner’s note to any issue in data/extras.json.') + `<div class="rr-archive">${items.join('')}</div>`;
  };
  pages.wire = pages.report;

  pages.bets = () => {
    const bets = X.bets || [];
    return head('More', 'Side Action', 'Every league bet on record.') + (bets.length ? `<div class="tbl-wrap"><table><thead><tr><th>Season</th><th>Bet</th><th>Between</th><th class="n">Amount</th><th>Winner</th></tr></thead><tbody>${bets.map((b) => `<tr><td>${esc(b.season || '')}</td><td>${esc(b.bet)}</td><td>${esc((b.between || []).join(' vs '))}</td><td class="n">${esc(b.amount || '')}</td><td>${b.winner ? `<b>${esc(b.winner)}</b>` : '<span class="pill y">Open</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="note">No bets logged yet. Add them to the "bets" list in data/extras.json.</div>');
  };

  pages.rules = () => {
    const s = C;
    const auto = `<h3>Format (from ESPN)</h3><ul><li>${s.teams.length} teams, one division.</li><li>${s.regWeeks}-week regular season; playoffs in weeks ${s.regWeeks + 1}–${s.finalWeek}.</li><li>${s.playoffTeams} teams make the playoffs.${s.playoffTeams === 6 ? ' Seeds 1 and 2 get a first-round bye.' : ''}</li>${s.tradeDeadline ? `<li>Trade deadline: ${dateStr(s.tradeDeadline)}.</li>` : ''}</ul>`;
    const sections = (X.rules || []).filter((r) => (r.items || []).length || r.text).map((r) => `<h3>${esc(r.title)}</h3>${(r.items || []).length ? `<ul>${r.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}${r.text ? `<p>${esc(r.text)}</p>` : ''}`).join('');
    return head('More', 'Rules & Constitution', 'The league rulebook.') + `<div class="card rules">${auto}${sections || '<p class="muted">Add buy-in, payouts, draft order, waivers, trades and keeper rules in data/extras.json.</p>'}</div>`;
  };

  // ---------------------------------------------------------------- router
  function go(h) { if (location.hash !== h) location.hash = h; else route(); }
  function route() {
    const h = (location.hash || '#home').slice(1).replace(/^\//, '').replace(/\//g, '--');
    const [name = '', arg, sub] = h.split('--');
    const key = pages[name] ? name : 'home';
    const fn = pages[key];
    renderNav('#' + key);
    $('#app').innerHTML = fn(arg ? decodeURIComponent(arg) : undefined, sub);
    if (fn.after) fn.after(arg);
    if (!(key === 'manager' && sub)) window.scrollTo(0, 0); else document.querySelector('.ptabs')?.scrollIntoView({ block: 'start' });
    document.title = `${L.league.name} — ${key === 'home' ? 'League Home' : key[0].toUpperCase() + key.slice(1)}`;
  }
  $('#brand').innerHTML = crest(true) + `<span>${esc(L.league.name)}</span>`;
  $('#foot').innerHTML = `${esc(L.league.name)} · Generated from ESPN league data, ${years[0]}–${years[years.length - 1]} · Last updated ${new Date(L.league.updated).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}`;
  window.addEventListener('hashchange', route);
  route();
})();
