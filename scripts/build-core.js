// Shared ESPN -> league.json builder.
// Used by scripts/update.mjs (GitHub Actions, weekly) and can run in any JS runtime
// that provides `get(url, headers)` returning parsed JSON.

const POS = { 1: 'QB', 2: 'RB', 3: 'WR', 4: 'TE', 5: 'K', 16: 'D/ST' };
const NON_STARTER_SLOTS = new Set([20, 21]); // 20 = bench, 21 = IR
const PRO = {0:'FA',1:'ATL',2:'BUF',3:'CHI',4:'CIN',5:'CLE',6:'DAL',7:'DEN',8:'DET',9:'GB',10:'TEN',11:'IND',12:'KC',13:'LV',14:'LAR',15:'MIA',16:'MIN',17:'NE',18:'NO',19:'NYG',20:'NYJ',21:'PHI',22:'ARI',23:'PIT',24:'LAC',25:'SF',26:'SEA',27:'TB',28:'WSH',29:'CAR',30:'JAX',33:'BAL',34:'HOU'};
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

async function buildLeague({ leagueId, season, get, log = () => {}, archive = null }) {
  const base = (yr) => `https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/${yr}/segments/0/leagues/${leagueId}`;
  const mainViews = '?view=mTeam&view=mSettings&view=mStatus&view=mMatchupScore&view=mDraftDetail&view=mRoster';

  const cur = await get(base(season) + mainViews);
  const years = [...new Set([...(cur.status?.previousSeasons || []), season])]
    .filter((y) => y >= 2018 && y <= season).sort((a, b) => a - b);

  const out = {
    league: {
      id: leagueId,
      name: (cur.settings?.name || 'League').trim(),
      season,
      seasons: years,
      updated: new Date().toISOString(),
    },
    managers: {}, // ownerId -> { name }
    players: {}, // playerId -> [name, pos, proTeam]
    seasons: {},
  };

  for (const yr of years) {
    // Finished seasons are saved in archive.json (ESPN keeps past seasons private).
    if (archive && archive.seasons && archive.seasons[yr]) {
      log(`Season ${yr}: from archive`);
      out.seasons[yr] = archive.seasons[yr];
      Object.assign(out.managers, archive.managers || {});
      for (const [id, p] of Object.entries(archive.players || {})) if (!out.players[id]) out.players[id] = p;
      continue;
    }
    log(`Season ${yr}…`);
    const d = yr === season ? cur : await get(base(yr) + mainViews);
    for (const m of d.members || []) {
      const nm = `${m.firstName || ''} ${m.lastName || ''}`.trim().replace(/\b\w/g, (c) => c.toUpperCase());
      out.managers[m.id] = { name: nm || m.displayName || 'Unknown' };
    }
    out.seasons[yr] = await buildSeason({ d, yr, base, get, out, log });
  }
  return out;
}

function addPlayer(out, p) {
  if (!p || p.id == null) return;
  if (!out.players[p.id]) out.players[p.id] = [p.fullName || `Player ${p.id}`, POS[p.defaultPositionId] || 'FLEX', PRO[p.proTeamId] || ''];
}

async function buildSeason({ d, yr, base, get, out, log }) {
  const s = d.settings || {};
  const st = d.status || {};
  const sched = s.scheduleSettings || {};
  const finalWeek = st.finalScoringPeriod || 17;
  const latest = Math.min(st.latestScoringPeriod || finalWeek, finalWeek);

  const teams = (d.teams || []).map((t) => {
    const o = t.record?.overall || {};
    return {
      id: t.id,
      name: (t.name || `${t.location || ''} ${t.nickname || ''}`).trim(),
      abbrev: (t.abbrev || '').trim(),
      logo: t.logo || '',
      owner: t.primaryOwner || (t.owners || [])[0] || '',
      w: o.wins || 0, l: o.losses || 0, t: o.ties || 0,
      pf: r2(o.pointsFor), pa: r2(o.pointsAgainst),
      streak: o.streakLength ? `${o.streakType === 'WIN' ? 'W' : o.streakType === 'LOSS' ? 'L' : 'T'}${o.streakLength}` : '',
      seed: t.playoffSeed || null,
      finalRank: t.rankCalculatedFinal || null,
      moves: t.transactionCounter ? { acq: t.transactionCounter.acquisitions || 0, trades: t.transactionCounter.trades || 0 } : null,
    };
  });

  // Current rosters (for roster lookup)
  const rosters = {};
  for (const t of d.teams || []) {
    rosters[t.id] = (t.roster?.entries || []).map((e) => {
      const p = e.playerPoolEntry?.player; addPlayer(out, p); return p?.id;
    }).filter((x) => x != null);
  }

  const matchups = (d.schedule || []).map((m) => {
    const live = m.winner === 'UNDECIDED';
    const pts = (side) => side ? r2(live && side.totalPointsLive != null ? side.totalPointsLive : side.totalPoints) : null;
    return {
      w: m.matchupPeriodId,
      h: m.home?.teamId ?? null, a: m.away?.teamId ?? null,
      hs: pts(m.home), as: pts(m.away),
      win: m.winner, // HOME | AWAY | TIE | UNDECIDED
      tier: m.playoffTierType || 'NONE', // NONE | WINNERS_BRACKET | LOSERS_CONSOLATION_LADDER | ...
    };
  });

  // Weekly box scores + transactions
  const lineups = {}; // week -> teamId -> [[pid, pts, started(1/0)], ...]
  const trades = [];
  const seenTx = new Set();
  for (let w = 1; w <= latest; w++) {
    log(`  week ${w}`);
    let wd;
    try {
      wd = await get(base(yr) + `?scoringPeriodId=${w}&view=mMatchupScore&view=mBoxscore&view=mTransactions2`);
    } catch (e) { log(`  week ${w} failed: ${e.message}`); continue; }
    const wk = (lineups[w] = {});
    for (const m of wd.schedule || []) {
      if (m.matchupPeriodId !== w) continue;
      for (const side of [m.home, m.away]) {
        const ents = side?.rosterForCurrentScoringPeriod?.entries;
        if (!ents) continue;
        wk[side.teamId] = ents.map((e) => {
          const pe = e.playerPoolEntry || {};
          addPlayer(out, pe.player);
          return [pe.player?.id, r2(pe.appliedStatTotal), NON_STARTER_SLOTS.has(e.lineupSlotId) ? 0 : 1];
        }).filter((x) => x[0] != null);
      }
    }
    for (const tx of wd.transactions || []) {
      if (seenTx.has(tx.id)) continue;
      // ESPN omits the status of accepted trades for logged-out readers; declines/vetoes also say TRADE
      if (!['TRADE_ACCEPT', 'TRADE_UPHOLD'].includes(tx.type) || ['CANCELED', 'FAILED', 'PENDING'].includes(tx.status)) continue;
      const items = (tx.items || []).filter((i) => i.type === 'TRADE').map((i) => [i.playerId, i.fromTeamId, i.toTeamId]);
      if (!items.length) continue;
      seenTx.add(tx.id);
      trades.push({ date: tx.processDate || tx.proposedDate || null, w, items });
    }
  }

  const draft = (d.draftDetail?.picks || []).map((p) => [p.overallPickNumber, p.roundId, p.teamId, p.playerId, p.keeper ? 1 : 0]);

  // Fill in names for drafted / traded players we haven't seen in box scores
  const missing = new Set();
  for (const p of draft) if (!out.players[p[3]]) missing.add(p[3]);
  for (const t of trades) for (const i of t.items) if (!out.players[i[0]]) missing.add(i[0]);
  if (missing.size) {
    try {
      const list = await get(
        `https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/${yr}/players?scoringPeriodId=0&view=players_wl`,
        { 'x-fantasy-filter': JSON.stringify({ filterActive: null, filterIds: { value: [...missing] } }) }
      );
      for (const p of list || []) addPlayer(out, p);
    } catch (e) { log(`  player lookup failed: ${e.message}`); }
  }

  return {
    regWeeks: sched.matchupPeriodCount || 14,
    playoffTeams: sched.playoffTeamCount || 4,
    finalWeek,
    currentWeek: st.currentMatchupPeriod || latest,
    latestWeek: latest,
    active: !!st.isActive,
    tradeDeadline: s.tradeSettings?.deadlineDate || null,
    draftDate: s.draftSettings?.date || null,
    teams, matchups, lineups, trades, draft, rosters,
  };
}

if (typeof module !== 'undefined') module.exports = { buildLeague };
