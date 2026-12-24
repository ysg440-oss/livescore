// 💰 배당 1.7+ 추천: node mid.mjs  (build.mjs, nba.mjs 다음에 실행)
// 축구(6개 리그)+NBA 중 그날 묶음(D일 09:00 ~ D+1일 08:59) 경기에서
// 배당 1.7 이상, 모델확률 ≥ 시장확률, 모델확률 45% 이상인 쪽을 골라 이길 확률 높은 순 2경기.
// 기록: data/mid_picks_history.json (한 번 저장하면 바꾸지 않고 결과만 채움)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { SES, inSes, done } from "./session.mjs";

const MIN_ODD = 1.8, MAX_ODD = 2.2, MIN_P = 0.50, N = 2; // 12/22 과거 검증으로 조정 (1.7+/45% → 1.8~2.2/50%)
const kstDate = ms => { const k = new Date(ms + 9 * 3600e3); return `${k.getUTCFullYear()}-${String(k.getUTCMonth() + 1).padStart(2, "0")}-${String(k.getUTCDate()).padStart(2, "0")}`; };
const slateOf = ts => kstDate(ts - 9 * 3600e3);
const curSlate = kstDate(Date.now() + 2 * 3600e3), NOW = Date.now();

const S = JSON.parse(readFileSync("data/analysis.json", "utf8"));      // 축구
const B = JSON.parse(readFileSync("data/nba_analysis.json", "utf8"));  // NBA

const cands = [];
for (const L of Object.values(S)) for (const m of L.upcoming) {
  if (!m.market || !m.odds || !(m.ts > NOW) || slateOf(m.ts) !== curSlate || !inSes(m.ts)) continue;
  for (const i of [0, 2]) cands.push({ src: "soccer", cup: m.cup, league: L.league, lname: m.cup ? L.name.replace(/ \(.*\)/, "") + " " + m.cup.replace(/^\S+ /, "") : L.name, ts: m.ts, when: `${m.date.slice(5)} ${m.time.replace(" (한국시간)", "")}`,
    home: m.home, away: m.away, side: i === 0 ? m.home : m.away, model: m.p[i], market: m.market[i], odd: m.odds[i], pred: m.score });
}
for (const m of B.upcoming) {
  if (m.market == null || !m.odds?.h || !(m.ts > NOW) || slateOf(m.ts) !== curSlate || !inSes(m.ts)) continue;
  const pred = `${Math.round(m.ph)}-${Math.round(m.pa)}`;
  cands.push({ src: "nba", league: "NBA", lname: "NBA", id: m.id, ts: m.ts, when: `${m.kdate.slice(5)} ${m.ktime}`, home: m.home, away: m.away, side: m.home, model: m.pH, market: m.market, odd: m.odds.h, pred });
  cands.push({ src: "nba", league: "NBA", lname: "NBA", id: m.id, ts: m.ts, when: `${m.kdate.slice(5)} ${m.ktime}`, home: m.home, away: m.away, side: m.away, model: 1 - m.pH, market: 1 - m.market, odd: m.odds.a, pred });
}
const savedM = new Set((existsSync("data/mid_picks_history.json") ? JSON.parse(readFileSync("data/mid_picks_history.json", "utf8")) : []).filter(h => h.slate === curSlate).map(h => h.home + "|" + h.away));
const picks = cands.filter(c => !savedM.has(c.home + "|" + c.away)).filter(c => c.odd >= MIN_ODD && c.odd <= MAX_ODD && c.model >= MIN_P && c.model >= c.market)
  .sort((a, b) => b.model - a.model || (b.model * b.odd) - (a.model * a.odd)).slice(0, N);

const PICK_OK = !!SES; // 아침(08~18시)·저녁(19~21시) 실행에서만 그 시간대 추천을 새로 만듦 (session.mjs)
const HIST = "data/mid_picks_history.json";
const hist = existsSync(HIST) ? JSON.parse(readFileSync(HIST, "utf8")) : [];
if (PICK_OK && picks.length && !hist.some(h => done(h, curSlate)))
  picks.forEach(p => hist.push({ slate: curSlate, ses: SES, ...p, hs: null, as: null, win: null }));
// 결과 채우기
for (const h of hist) {
  if (h.win !== null) continue;
  let r = null;
  if (h.src === "soccer") { const x = S[h.league]?.results.find(x => x.home === h.home && x.away === h.away && (!x.date || x.date.slice(5, 10) === h.when.slice(0, 5))); if (x) r = [x.hg, x.ag]; }
  else { const x = B.results.find(x => x.home === h.home && x.away === h.away && Math.abs(x.ts - h.ts) < 6 * 3600e3); if (x) r = [x.hs, x.as]; }
  if (r) { h.hs = r[0]; h.as = r[1]; h.win = h.side === h.home ? r[0] > r[1] : r[1] > r[0]; }
}
writeFileSync(HIST, JSON.stringify(hist, null, 1));
const today = hist.filter(h => h.slate === curSlate);
console.log(`[💰 배당 1.7+] ${curSlate}\n` + (today.map(h => `- ${h.when} [${h.lname}] ${h.home} vs ${h.away} → ${h.side} 승 (모델 ${(h.model * 100).toFixed(0)}%, 시장 ${(h.market * 100).toFixed(0)}%, 배당 ${h.odd.toFixed(2)}, 예상 ${h.pred})`).join("\n") || "조건에 맞는 경기 없음"));
