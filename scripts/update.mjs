// Weekly job: pull the league from ESPN and write site/data/league.json.
// Needs env: LEAGUE_ID, and for private leagues ESPN_S2 + ESPN_SWID.
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { buildLeague } = require('./build-core.js');

const leagueId = Number(process.env.LEAGUE_ID || 792131649);
const s2 = (process.env.ESPN_S2 || '').trim();
let swid = (process.env.ESPN_SWID || '').trim();
if (swid && !swid.startsWith('{')) swid = `{${swid}}`;
const cookie = s2 && swid ? `espn_s2=${s2}; SWID=${swid}` : '';

// ESPN's season rolls over in late summer; before August use last year's season.
const now = new Date();
const season = Number(process.env.SEASON || (now.getUTCMonth() < 7 ? now.getUTCFullYear() - 1 : now.getUTCFullYear()));

async function get(url, headers = {}) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await fetch(url, { headers: { Accept: 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers } });
    if (r.ok) return r.json();
    if (r.status === 401 || r.status === 403) {
      throw new Error(`ESPN refused the request (${r.status}). The league is private: check the ESPN_S2 and ESPN_SWID secrets (they expire about once a year).`);
    }
    if (attempt === 3) throw new Error(`ESPN request failed: ${r.status} ${url}`);
    await new Promise((res) => setTimeout(res, 2000 * attempt));
  }
}

const archiveUrl = new URL('../site/data/archive.json', import.meta.url);
const archive = existsSync(archiveUrl) ? JSON.parse(readFileSync(archiveUrl, 'utf8')) : { managers: {}, players: {}, seasons: {} };
const data = await buildLeague({ leagueId, season, get, log: (m) => console.log(m), archive });
// Save every finished season so it never has to be fetched again
let archived = false;
for (const [yr, s] of Object.entries(data.seasons)) {
  const lastGames = (s.matchups || []).filter((m) => m.w === s.finalWeek && m.a != null);
  const done = Number(yr) < season || (!s.active && s.latestWeek >= s.finalWeek) || (lastGames.length > 0 && lastGames.every((m) => m.win !== 'UNDECIDED'));
  if (done && !archive.seasons[yr]) { archive.seasons[yr] = s; archived = true; console.log(`Archived season ${yr}`); }
}
if (archived) {
  Object.assign(archive.managers, data.managers);
  for (const [id, p] of Object.entries(data.players)) archive.players[id] = p;
}
mkdirSync(new URL('../site/data/', import.meta.url), { recursive: true });
writeFileSync(new URL('../site/data/league.json', import.meta.url), JSON.stringify(data));
if (archived) writeFileSync(archiveUrl, JSON.stringify(archive));
const s = data.seasons[season];
console.log(`Done: ${data.league.name} — seasons ${data.league.seasons.join(', ')}; ${season} through week ${s.latestWeek}.`);
