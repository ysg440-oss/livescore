// ESPN 리그 데이터 → football-data CSV와 같은 모양의 행으로 (호주 A리그 등 CSV가 없는 리그용)
// 끝난 날짜는 data/espn_<코드>/YYYYMMDD.json 에 저장해서 다시 받지 않음
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";

const UA = { headers: { "User-Agent": "Mozilla/5.0" } };
const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, "");
const amer = x => { const v = parseFloat(String(x ?? "").replace("+", "")); return !v ? null : v > 0 ? 1 + v / 100 : 1 + 100 / -v; };
const clean = s => String(s ?? "").replace(/\s+FC$/, "").replace(/[<>&"'`$\\,]/g, "").trim();
const lon = ts => {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date(ts)).map(x => [x.type, x.value]));
  return { Date: `${p.day}/${p.month}/${p.year}`, Time: `${p.hour}:${p.minute}` };
};
// 시즌 이름: 7월 이후 시작하는 가을-봄 시즌 (예: 2026/2027)
const seasonOf = ts => { const d = new Date(ts), y = d.getUTCFullYear(); return d.getUTCMonth() >= 6 ? `${y}/${y + 1}` : `${y - 1}/${y}`; };

async function day(code, d, dir) {
  const key = ymd(d), f = `${dir}/${key}.json`;
  if (existsSync(f)) return JSON.parse(readFileSync(f, "utf8"));
  let j;
  try { const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${code}/scoreboard?dates=${key}`, UA); if (!r.ok) return []; j = await r.json(); }
  catch { return []; }
  const evs = (j.events || []).map(e => {
    const c = e.competitions[0], H = c.competitors.find(t => t.homeAway === "home"), A = c.competitors.find(t => t.homeAway === "away");
    const o = c.odds?.[0], ml = o?.moneyline;
    return { ts: Date.parse(e.date), state: c.status.type.state, done: !!c.status.type.completed, home: clean(H.team.displayName), away: clean(A.team.displayName),
      hs: parseInt(H.score), as: parseInt(A.score),
      odds: [amer(ml?.home?.close?.odds ?? ml?.home?.open?.odds), amer(o?.drawOdds?.moneyLine), amer(ml?.away?.close?.odds ?? ml?.away?.open?.odds)] };
  });
  if (evs.every(e => e.state === "post") && d < Date.now() - 864e5) writeFileSync(f, JSON.stringify(evs)); // 다 끝난 날만 저장
  return evs;
}

// 반환: { done: 끝난 경기 행[], fixtures: 예정 경기 행[] }
export async function espnLeague(code, div, start, futureDays = 5) {
  const dir = `data/espn_${code.replace(/\./g, "_")}`;
  mkdirSync(dir, { recursive: true });
  // ESPN은 경기가 끝나면 배당을 지움 → 경기 전에 본 배당을 저장해 두고 끝난 경기에 붙임 (백테스트용)
  const OF = `${dir}_odds.json`, ODDS = existsSync(OF) ? JSON.parse(readFileSync(OF, "utf8")) : {};
  const out = { done: [], fixtures: [] }, seen = new Set();
  const end = Date.now() + futureDays * 864e5;
  for (let d = new Date(start + "T12:00:00Z"); +d <= end; d = new Date(+d + 864e5)) {
    for (const e of await day(code, d, dir)) {
      const k = e.home + "|" + e.away + "|" + e.ts;
      if (seen.has(k)) continue; seen.add(k);
      if (e.state === "pre" && e.odds.every(x => x > 1)) ODDS[e.home + "|" + e.away + "|" + e.ts] = e.odds; // 마지막으로 본 경기 전 배당
      const o = e.odds.every(x => x > 1) ? e.odds : ODDS[e.home + "|" + e.away + "|" + e.ts] ?? null;
      const row = { Div: div, Season: seasonOf(e.ts), ...lon(e.ts), HomeTeam: e.home, AwayTeam: e.away,
        AvgH: o ? o[0].toFixed(2) : "", AvgD: o ? o[1].toFixed(2) : "", AvgA: o ? o[2].toFixed(2) : "" };
      if (e.state === "post" && e.done && Number.isFinite(e.hs) && Number.isFinite(e.as))
        out.done.push({ ...row, FTHG: String(e.hs), FTAG: String(e.as), FTR: e.hs > e.as ? "H" : e.hs < e.as ? "A" : "D" });
      else if (e.state === "pre") out.fixtures.push({ ...row, FTR: "" });
    }
  }
  writeFileSync(OF, JSON.stringify(ODDS));
  return out;
}
