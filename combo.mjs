// 조합 (🎯 5배 이하 / ⚡ 5~10배 / 🚀 10배 이상): node combo.mjs  (build, nba, draw, mid 다음에 실행)
// 그날 묶음에서 이미 저장된 추천(⭐·🔥·💰·🤝)만 재료로 씀. 같은 경기는 한 조합에 하나만.
// 모두 맞을 확률 = 각 경기 확률의 곱(서로 독립 가정). 경기 확률 = (모델 + 시장) / 2 → 모델만 튀는 경기의 과대평가를 줄임
// 기록: data/combo_history.json (한 번 저장하면 바꾸지 않고 결과만 채움)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { SES } from "./session.mjs";
import { betmanPick, betmanNo } from "./betman.mjs";

const RULES = [
  // 재료(use): 12/22 두 시즌 과거 검증 결과 — 5배·10배 이하는 ⭐일반+💰, 10배 이상은 ⭐일반+🔥역배가 가장 꾸준했음
  // 12/23: ⚡ 5~10배 + 🚀 10배 이상 2개 (베트맨 수수료 수준 검증: 5배 이하 92%, 5~10배 114%, 10배 이상 110%)
  { kind: "low", label: "🎯 5배 이하", min: 2.5, max: 5, use: t => !t.includes("🔥") && t !== "🤝" }, // 12/23 사용자 요청으로 다시 추가
  { kind: "mid", label: "⚡ 5~10배", min: 5.0001, max: 9.9999, use: t => !t.includes("🔥") && t !== "🤝" },
  { kind: "high", label: "🚀 10배 이상", min: 10, max: Infinity, use: t => t !== "💰" && t !== "🤝" },
];
const MAX_LEGS = 5;
const kstDate = ms => { const k = new Date(ms + 9 * 3600e3); return `${k.getUTCFullYear()}-${String(k.getUTCMonth() + 1).padStart(2, "0")}-${String(k.getUTCDate()).padStart(2, "0")}`; };
const curSlate = kstDate(Date.now() + 2 * 3600e3);
const J = f => existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : [];

// 그날 추천을 하나의 형식(경기 다리 leg)으로 모음
const SRC = [
  ["data/soccer_picks_history.json", h => ({ tag: h.kind === "upset" ? "⚽🔥" : "⚽", league: h.lname, when: `${h.date.slice(5)} ${h.time.replace(" (한국시간)", "")}`, pick: `${h.side} 승` })],
  ["data/nba_picks_history.json", h => ({ tag: h.kind === "upset" ? "🏀🔥" : "🏀", league: "NBA", when: `${h.kdate.slice(5)} ${h.ktime}`, pick: `${h.side} 승` })],
  ["data/mid_picks_history.json", h => ({ tag: "💰", league: h.lname, when: h.when, pick: `${h.side} 승` })],
  ["data/draw_picks_history.json", h => ({ tag: "🤝", league: h.lname, when: `${h.date.slice(5)} ${h.time}`, pick: "무승부", model: h.pD, market: h.mkt })],
];
const legsOf = slate => {
  const out = [];
  for (const [file, f] of SRC) J(file).filter(h => h.slate === slate).forEach(h => {
    const x = f(h);
    const tsOf = h.ts ?? Date.parse(`${(h.kdate ?? h.date).slice(0, 10)}T${(h.ktime ?? h.time).slice(0, 5)}:00+09:00`);
    out.push({ ts: tsOf, ses: h.ses, file, key: `${h.home}|${h.away}|${h.kind ?? ""}`, match: `${h.home}|${h.away}`, home: h.home, away: h.away,
      tag: x.tag, league: x.league, when: x.when, pick: x.pick, odd: h.odd, model: x.model ?? h.model, market: x.market ?? h.market, win: h.win, score: h.hs != null ? `${h.hs}:${h.as}` : h.hg != null ? `${h.hg}:${h.ag}` : null });
  });
  // 같은 경기·같은 선택이 여러 구분에 있으면 하나로 (예: 몬차 역배 = 몬차 1.7+)
  const seen = new Map();
  for (const l of out) { const k = l.match + "|" + l.pick; if (!seen.has(k)) seen.set(k, l); }
  return [...seen.values()];
};

const PICK_OK = !!SES; // 조합: 아침·저녁 각각 그 시간대 추천(아직 시작 전)으로 만듦
const hist = J("data/combo_history.json");
const legs = legsOf(curSlate).filter(l => l.ses === SES && l.ts > Date.now() + 10 * 60e3);
if (PICK_OK && !hist.some(h => h.slate === curSlate && (!h.ses || h.ses === SES)) && legs.length >= 2) {
  // 모든 조합 탐색 (재료가 많지 않아 충분히 빠름)
  const all = [];
  const n = legs.length;
  for (let mask = 1; mask < 1 << n; mask++) {
    const pick = legs.filter((_, i) => mask & (1 << i));
    if (pick.length < 2 || pick.length > MAX_LEGS) continue;
    if (new Set(pick.map(l => l.match)).size !== pick.length) continue; // 같은 경기 중복 금지
    const odd = pick.reduce((a, l) => a * l.odd, 1), prob = pick.reduce((a, l) => a * ((l.model + (l.market ?? l.model)) / 2), 1);
    all.push({ pick, odd, prob });
  }
  for (const r of RULES) {
    const best = all.filter(c => c.odd >= r.min && c.odd <= r.max && c.pick.every(l => r.use(l.tag))).sort((a, b) => b.prob - a.prob || a.pick.length - b.pick.length)[0];
    if (!best) continue; // 그 배당 구간을 만들 경기가 없으면 그 조합은 추천 안 함
    hist.push({ slate: curSlate, ses: SES, kind: r.kind, label: r.label + (SES === "am" ? " · 아침" : " · 저녁"), odd: +best.odd.toFixed(2), prob: best.prob, ev: best.prob * best.odd - 1,
      legs: best.pick.map(({ file, key, home, away, tag, league, when, pick, odd, model, market }) => ({ file, key, home, away, tag, league, when, pick, odd, model, market, bodd: betmanPick(home, away, pick), bno: betmanNo(home, away), win: null, score: null })), win: null });
  }
}
// 결과 채우기: 각 다리의 원래 추천 기록에서 결과를 가져옴
for (const c of hist) {
  if (c.legs.every(l => l.win !== null)) continue; // 실패가 정해져도 나머지 경기 점수는 계속 채움
  for (const l of c.legs) {
    if (l.bno === undefined) l.bno = betmanNo(l.home, l.away); // 베트맨 번호(표시용)
    if (l.win !== null) continue;
    const src = legsOf(c.slate).find(x => x.file === l.file && x.key === l.key) ?? J(l.file).map(h => ({ key: `${h.home}|${h.away}|${h.kind ?? ""}`, slate: h.slate, win: h.win, score: h.hs != null ? `${h.hs}:${h.as}` : h.hg != null ? `${h.hg}:${h.ag}` : null })).find(x => x.key === l.key && x.slate === c.slate);
    if (src && src.win !== null && src.win !== undefined) { l.win = src.win; l.score = src.score; }
  }
  if (c.legs.some(l => l.win === false)) c.win = false;           // 하나라도 틀리면 실패
  else if (c.legs.every(l => l.win === true)) c.win = true;        // 모두 맞으면 적중
}
writeFileSync("data/combo_history.json", JSON.stringify(hist, null, 1));
for (const c of hist.filter(h => h.slate === curSlate))
  console.log(`${c.label} 조합 ${c.odd}배 · 모두 맞을 확률 ${(c.prob * 100).toFixed(1)}%\n` + c.legs.map(l => `  ${l.tag} ${l.when} ${l.home} vs ${l.away} → ${l.pick} (${l.odd.toFixed(2)})`).join("\n"));
