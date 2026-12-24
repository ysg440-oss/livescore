// NBA 부상자 반영: ESPN 부상자 명단 + 선수 시즌 기록(평균 출전시간·득점)
// 팀별로 "빠지는 전력(점수)"을 계산해 예상 득점에서 뺌. 주전급 결장/불투명이면 star=true (역배 후보에서 제외)
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const UA = { headers: { "User-Agent": "Mozilla/5.0" } };
const CACHE = "data/nba_players.json";
// 상태별 결장 확률
const P_OUT = { "out": 1, "doubtful": 0.75, "questionable": 0.4, "day-to-day": 0.3 };
const KO_STATUS = { "out": "결장", "doubtful": "출전 어려움", "questionable": "출전 불투명", "day-to-day": "매일 확인" };

// 선수 가치(점수차 기준): 득점이 높을수록 급격히 커짐. 28점 → 약 9.4점, 14점 → 2.4점, 8점 → 0.8점
const value = ppg => 0.012 * ppg * ppg;

async function player(id, cache) {
  const c = cache[id];
  if (c && Date.now() - c.t < 2 * 864e5) return c;              // 이틀 안에 받은 기록은 다시 안 받음
  try {
    const r = await fetch(`https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${id}/overview`, UA);
    if (!r.ok) return c ?? null;
    const st = (await r.json()).statistics, row = st?.splits?.find(s => s.displayName === "Regular Season")?.stats;
    if (!row) return (cache[id] = { t: Date.now(), gp: 0, min: 0, pts: 0 });
    const g = k => +row[st.names.indexOf(k)] || 0;
    return (cache[id] = { t: Date.now(), gp: g("gamesPlayed"), min: g("avgMinutes"), pts: g("avgPoints") });
  } catch { return c ?? null; }
}

// teams: 한국어 팀이름 Set (오늘 경기 팀만), ko: 약어 → 한국어, teamGP: 한국어 팀이름 → 이번 시즌 경기 수
export async function nbaInjuries(teams, ko, teamGP) {
  const out = {};
  let j;
  try { j = await (await fetch("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries", UA)).json(); }
  catch { console.log("  NBA 부상자 명단 못 받음 → 부상 반영 없이 진행"); return out; }
  const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
  for (const t of j.injuries ?? []) for (const i of t.injuries ?? []) {
    const team = ko({ abbreviation: i.athlete?.team?.abbreviation, displayName: t.displayName });
    if (!teams.has(team)) continue;
    const st = String(i.status || "").toLowerCase(), p = P_OUT[st];
    if (!p) continue;
    const id = (i.athlete.links || []).map(l => l.href?.match(/\/id\/(\d+)/)?.[1]).find(Boolean);
    if (!id) continue;
    const s = await player(id, cache);
    if (!s || !s.gp) continue;
    const share = Math.min(1, s.gp / Math.max(1, teamGP[team] || s.gp)); // 그동안 팀 경기 중 뛴 비율 (오래 빠진 선수는 이미 팀 레이팅에 반영됨)
    const pts = value(s.pts) * p * share;
    const star = (s.pts >= 18 || s.min >= 32) && share >= 0.5 && p >= 0.4; // 주전급: 평균 18점 이상 또는 32분 이상, 결장·불투명일 때
    const T = (out[team] ??= { pts: 0, star: false, unsure: false, list: [] });
    T.pts += pts;
    if (star) T.star = true;
    if (star && p < 1) T.unsure = true; // 주전급인데 출전 여부가 불확실
    T.list.push({ name: i.athlete.displayName, status: KO_STATUS[st], ppg: +s.pts.toFixed(1), min: +s.min.toFixed(1), pts: +pts.toFixed(1), star });
  }
  for (const T of Object.values(out)) { T.pts = +Math.min(T.pts, 12).toFixed(1); T.list.sort((a, b) => b.pts - a.pts); }
  writeFileSync(CACHE, JSON.stringify(cache));
  return out;
}
