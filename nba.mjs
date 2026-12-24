// NBA 분석 페이지 생성기: node nba.mjs → nba.html
// 데이터: ESPN 공개 scoreboard (키 불필요). 끝난 날짜는 data/nba/ 에 저장해 다시 받지 않음.
import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { nbaOddsHist } from "./nba_odds_hist.mjs";
import { betmanNba, BM_JS } from "./betman.mjs";
import { SES, inSes, done as sesDone } from "./session.mjs";
import { nbaInjuries } from "./nba_injury.mjs";

const SEASON_START = "2026-10-15";
const HALF_LIFE_DAYS = 60;  // 농구는 시즌 중 전력 변화가 커서 짧게
const RIDGE = 3;            // 경기 수 적은 초반에 레이팅을 0 쪽으로 당김
const SD = 12.5;            // 점수차 표준편차(NBA 경험치)
const VALUE_EDGE = 0.05;
const FUTURE_DAYS = 3;

const KO = {
  ATL: "애틀랜타 호크스", BOS: "보스턴 셀틱스", BKN: "브루클린 네츠", CHA: "샬럿 호네츠", CHI: "시카고 불스",
  CLE: "클리블랜드 캐벌리어스", DAL: "댈러스 매버릭스", DEN: "덴버 너기츠", DET: "디트로이트 피스톤스",
  GS: "골든스테이트 워리어스", HOU: "휴스턴 로키츠", IND: "인디애나 페이서스", LAC: "LA 클리퍼스", LAL: "LA 레이커스",
  MEM: "멤피스 그리즐리스", MIA: "마이애미 히트", MIL: "밀워키 벅스", MIN: "미네소타 팀버울브스",
  NO: "뉴올리언스 펠리컨스", NY: "뉴욕 닉스", OKC: "오클라호마시티 썬더", ORL: "올랜도 매직",
  PHI: "필라델피아 76ers", PHX: "피닉스 선즈", POR: "포틀랜드 트레일블레이저스", SAC: "새크라멘토 킹스",
  SA: "샌안토니오 스퍼스", TOR: "토론토 랩터스", UTAH: "유타 재즈", WSH: "워싱턴 위저즈",
};
const clean = s => String(s ?? "").replace(/[<>&"'`$\\]/g, "");
const ko = t => KO[t.abbreviation] ?? clean(t.displayName);
const p2 = n => String(n).padStart(2, "0");
const kst = iso => {
  const k = new Date(Date.parse(iso) + 9 * 3600e3);
  return { ts: Date.parse(iso), kdate: `${k.getUTCFullYear()}-${p2(k.getUTCMonth() + 1)}-${p2(k.getUTCDate())} (${"일월화수목금토"[k.getUTCDay()]})`, ktime: `${p2(k.getUTCHours())}:${p2(k.getUTCMinutes())}` };
};
const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, "");
const american = s => { const x = parseFloat(String(s).replace("+", "")); return !x ? null : x > 0 ? 1 + x / 100 : 1 + 100 / -x; };

// ---------- 데이터 ----------
mkdirSync("data/nba", { recursive: true });
async function day(d) {
  const key = ymd(d), f = `data/nba/${key}.json`;
  if (existsSync(f)) return JSON.parse(readFileSync(f, "utf8"));
  const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${key}`, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!r.ok) throw new Error(`ESPN ${key} → ${r.status}`);
  const j = await r.json();
  const evs = (j.events || []).map(e => {
    const c = e.competitions[0], H = c.competitors.find(t => t.homeAway === "home"), A = c.competitors.find(t => t.homeAway === "away");
    const o = c.odds?.[0], ml = o?.moneyline;
    return {
      id: e.id, iso: e.date, state: c.status.type.state, // pre | in | post
      home: ko(H.team), away: ko(A.team), hs: +H.score || 0, as: +A.score || 0, type: e.season?.type,
      odds: o ? { book: clean(o.provider?.name), spread: clean(o.details), ou: o.overUnder ?? null,
        h: american(ml?.home?.close?.odds ?? ml?.home?.open?.odds), a: american(ml?.away?.close?.odds ?? ml?.away?.open?.odds) } : null,
    };
  });
  // 모든 경기가 끝난 날짜만 저장
  if (evs.length && evs.every(e => e.state === "post")) writeFileSync(f, JSON.stringify(evs));
  if (!evs.length && d < Date.now() - 864e5) writeFileSync(f, "[]");
  return evs;
}
const games = [];
const end = new Date(Date.now() + FUTURE_DAYS * 864e5);
for (let d = new Date(SEASON_START + "T12:00:00Z"); d <= end; d = new Date(+d + 864e5)) games.push(...await day(d));
const seen = new Set(), all = games.filter(g => !seen.has(g.id) && seen.add(g.id) && g.type !== 1); // 프리시즌 제외
const done = all.filter(g => g.state === "post").sort((a, b) => Date.parse(a.iso) - Date.parse(b.iso));
const todo = all.filter(g => g.state !== "post").sort((a, b) => Date.parse(a.iso) - Date.parse(b.iso));

// ---------- 모델: 공격/수비 점수 레이팅 (가중 릿지, 홈 어드밴티지 포함) ----------
function fit(ms, asOf) {
  const teams = [...new Set(ms.flatMap(m => [m.home, m.away]))];
  const w = ms.map(m => Math.pow(0.5, (asOf - Date.parse(m.iso)) / 864e5 / HALF_LIFE_DAYS));
  let W = 0, S = 0; ms.forEach((m, i) => { W += 2 * w[i]; S += w[i] * (m.hs + m.as); });
  const mu = S / W; let hca = 0;
  const off = {}, def = {}; teams.forEach(t => (off[t] = def[t] = 0));
  for (let it = 0; it < 40; it++) {
    const oN = {}, dN = {}, n = {}; teams.forEach(t => (oN[t] = dN[t] = 0, n[t] = RIDGE));
    let hN = 0, hD = 1;
    ms.forEach((m, i) => {
      const wi = w[i];
      // 홈 득점 = mu + hca/2 + off[home] - def[away], 원정 득점 = mu - hca/2 + off[away] - def[home]
      oN[m.home] += wi * (m.hs - mu - hca / 2 + def[m.away]); oN[m.away] += wi * (m.as - mu + hca / 2 + def[m.home]);
      dN[m.away] += wi * (mu + hca / 2 + off[m.home] - m.hs); dN[m.home] += wi * (mu - hca / 2 + off[m.away] - m.as);
      n[m.home] += wi; n[m.away] += wi;
      hN += wi * ((m.hs - m.as) - (off[m.home] - def[m.away]) + (off[m.away] - def[m.home])); hD += wi;
    });
    teams.forEach(t => { off[t] = oN[t] / n[t]; def[t] = dN[t] / n[t]; });
    hca = hN / hD;
  }
  return { mu, hca, off, def };
}
const Phi = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
function predict(M, h, a) {
  const o = t => M.off[t] ?? 0, d = t => M.def[t] ?? 0;
  const ph = M.mu + M.hca / 2 + o(h) - d(a), pa = M.mu - M.hca / 2 + o(a) - d(h);
  const margin = ph - pa;
  return { ph, pa, margin, total: ph + pa, pH: Phi(margin / SD) };
}

const now = Date.now();
const M = fit(done, now);

// 순위
const tb = {};
const T = t => (tb[t] ??= { team: t, w: 0, l: 0, pf: 0, pa: 0, home: [0, 0], away: [0, 0], form: [] });
done.forEach(g => {
  const h = T(g.home), a = T(g.away), hw = g.hs > g.as;
  h.pf += g.hs; h.pa += g.as; a.pf += g.as; a.pa += g.hs;
  if (hw) { h.w++; a.l++; h.home[0]++; a.away[1]++; } else { a.w++; h.l++; a.away[0]++; h.home[1]++; }
  h.form.push(hw ? "W" : "L"); a.form.push(hw ? "L" : "W");
});
const standings = Object.values(tb).map(t => {
  const g = t.w + t.l;
  return { ...t, g, pct: t.w / g, ppg: t.pf / g, oppg: t.pa / g, form: t.form.slice(-10), off: M.off[t.team], def: M.def[t.team], net: M.off[t.team] + M.def[t.team] };
}).sort((a, b) => b.pct - a.pct || b.net - a.net);

// 다음 경기
// 부상자: 앞으로 이틀 안 경기 팀만 (결장 선수 몫만큼 그 팀 예상 득점을 뺌)
const soonTeams = new Set(todo.filter(g => Date.parse(g.iso) < Date.now() + 2 * 864e5).flatMap(g => [g.home, g.away]));
const INJ = await nbaInjuries(soonTeams, ko, Object.fromEntries(standings.map(t => [t.team, t.g])));
console.log("NBA 부상 반영: " + (Object.entries(INJ).filter(([, v]) => v.pts >= 0.5).map(([t, v]) => `${t} -${v.pts}${v.star ? "⭐" : ""}`).join(", ") || "없음"));
const upcoming = todo.map(g => {
  const base = predict(M, g.home, g.away), o = g.odds;
  const iH = INJ[g.home] ?? { pts: 0, star: false, list: [] }, iA = INJ[g.away] ?? { pts: 0, star: false, list: [] };
  const ph = base.ph - iH.pts, pa = base.pa - iA.pts;
  const pr = { ph, pa, margin: ph - pa, total: ph + pa, pH: Phi((ph - pa) / SD), pHnoInj: base.pH, inj: (iH.pts || iA.pts || iH.list.length || iA.list.length) ? { h: iH, a: iA } : null };
  let market = null, ev = null;
  if (o?.h && o?.a) { const ih = 1 / o.h, ia = 1 / o.a; market = ih / (ih + ia); ev = [pr.pH * o.h - 1, (1 - pr.pH) * o.a - 1]; }
  return { ...g, ...kst(g.iso), ...pr, market, ev };
});

// 오늘의 추천 2경기: 아직 시작 안 한 가장 가까운 날(한국시간)에서
// 모델과 시장이 같은 팀을 고른 경기 중, 둘 중 낮은 확률이 가장 높은 2경기
// 구매 규칙: D일 묶음 = D일 09:00 ~ D+1일 08:59 경기, D일에 추천·구매 (22시 이후는 구매 불가)
// → 매일 아침(09시 전)에 그날 묶음을 추천.
const kstDate = ms => { const k = new Date(ms + 9 * 3600e3); return `${k.getUTCFullYear()}-${String(k.getUTCMonth() + 1).padStart(2, "0")}-${String(k.getUTCDate()).padStart(2, "0")}`; };
const slateOf = ts => kstDate(ts - 9 * 3600e3);         // 경기 시각 → 묶음 날짜
const curSlate = kstDate(Date.now() + 2 * 3600e3);       // 22시 전이면 오늘 묶음, 22시 이후(구매 마감)면 내일 묶음
const slateLabel = d => { const n = kstDate(Date.parse(d + "T00:00:00Z") + 15 * 3600e3 + 24 * 3600e3 - 9 * 3600e3); return `${d.slice(5)} 09:00 ~ ${n.slice(5)} 08:59 경기 (${d.slice(5)} 구매)`; };
const nextDay = curSlate;
const savedIds = new Set((existsSync("data/nba_picks_history.json") ? JSON.parse(readFileSync("data/nba_picks_history.json", "utf8")) : []).filter(h => h.slate === nextDay).map(h => h.id));
const picks = upcoming
  .filter(m => m.ts > now && slateOf(m.ts) === nextDay && inSes(m.ts) && !savedIds.has(m.id) && m.market != null && (m.pH >= 0.5) === (m.market >= 0.5))
  .map(m => { const home = m.pH >= 0.5; return { ...m, side: home ? m.home : m.away, sideHome: home,
    conf: Math.min(home ? m.pH : 1 - m.pH, home ? m.market : 1 - m.market), odd: home ? m.odds.h : m.odds.a }; })
  .sort((a, b) => b.conf - a.conf)
  .filter((p, i) => i < 2 || p.conf >= 0.70).slice(0, 3); // 기본 2경기, 3번째는 둘 다 70% 이상일 때만

// 역배당 후보: 배당 2.0 이상 언더독 중 모델확률 35% 이상이고 시장보다 5%p 이상 높게 본 경기, EV 순 최대 2경기
const upsets = upcoming
  .filter(m => m.ts > now && slateOf(m.ts) === nextDay && inSes(m.ts) && !savedIds.has(m.id) && m.market != null && m.odds?.h && m.odds?.a)
  .flatMap(m => [true, false].map(home => {
    const odd = home ? m.odds.h : m.odds.a, model = home ? m.pH : 1 - m.pH, market = home ? m.market : 1 - m.market;
    const model0 = home ? (m.pHnoInj ?? m.pH) : 1 - (m.pHnoInj ?? m.pH); // 부상 반영 전
    return { ...m, side: home ? m.home : m.away, sideHome: home, odd, model, mkt: market, edge: model - market, edge0: model0 - market, evU: model * odd - 1 };
  }))
  .filter(u => u.odd >= 2.0 && u.model >= 0.35 && u.edge >= 0.05 && u.edge0 >= 0.05) // 부상 반영 전에도 조건을 만족해야 함 (부상 감점이 과해서 생긴 역배는 제외)
  .filter(u => !picks.some(p => p.id === u.id)) // 일반 추천 경기는 역배에서 제외
  .filter(u => !(u.inj && ((u.sideHome ? u.inj.h : u.inj.a).star || u.inj.h.unsure || u.inj.a.unsure))) // 역배 팀 주전이 빠지거나, 주전 출전이 불확실한 경기는 제외
  .sort((a, b) => b.evU - a.evU).slice(0, 2);

// 추천 기록: 그날 처음 낸 추천을 고정 저장하고, 경기가 끝나면 결과를 채움
const PICK_OK = !!SES; // 아침(08~18시)·저녁(19~21시) 실행에서만 그 시간대 추천을 새로 만듦 (session.mjs)
const HIST = "data/nba_picks_history.json";
const hist = existsSync(HIST) ? JSON.parse(readFileSync(HIST, "utf8")) : [];
for (const h of hist) h.slate ??= slateOf(Date.parse(h.kdate.slice(0, 10) + "T" + h.ktime + ":00+09:00")); // 예전 기록 변환
if (PICK_OK && nextDay && picks.length && !hist.some(h => sesDone(h, nextDay) && h.kind !== "upset")) {
  for (const p of picks) hist.push({ slate: nextDay, ses: SES, id: p.id, kdate: p.kdate, ktime: p.ktime, home: p.home, away: p.away, side: p.side, sideHome: p.sideHome,
    model: p.sideHome ? p.pH : 1 - p.pH, market: p.sideHome ? p.market : 1 - p.market, odd: p.odd, pred: `${Math.round(p.ph)}-${Math.round(p.pa)}`, hs: null, as: null, win: null });
}
if (PICK_OK && nextDay && upsets.length && !hist.some(h => sesDone(h, nextDay) && h.kind === "upset")) {
  for (const u of upsets) hist.push({ kind: "upset", slate: nextDay, ses: SES, id: u.id, kdate: u.kdate, ktime: u.ktime, home: u.home, away: u.away, side: u.side, sideHome: u.sideHome,
    model: u.model, market: u.mkt, odd: u.odd, pred: `${Math.round(u.ph)}-${Math.round(u.pa)}`, hs: null, as: null, win: null });
}
for (const h of hist) {
  if (!h.pred && h.win === null) { const u = upcoming.find(x => x.id === h.id && x.ts > now); if (u) h.pred = `${Math.round(u.ph)}-${Math.round(u.pa)}`; }
  if (h.win !== null) continue;
  const g = done.find(x => x.id === h.id);
  if (g) { h.hs = g.hs; h.as = g.as; h.win = (g.hs > g.as) === h.sideHome; }
}
writeFileSync(HIST, JSON.stringify(hist, null, 1));

// 백테스트: 각 경기 전날까지 데이터로 예측 (ESPN은 지난 경기 배당을 주지 않아 정확도만 검증)
const bt = { n: 0, hit: 0, brier: 0, brierHome: 0, mae: 0, maeTotal: 0, byConf: [[0, 0], [0, 0], [0, 0]] };
const BTN = [];
let lastDay = null, M2 = null;
for (const g of done) {
  const dayKey = g.iso.slice(0, 10);
  const past = done.filter(x => x.iso.slice(0, 10) < dayKey);
  if (past.length < 100) continue;
  if (dayKey !== lastDay) { M2 = fit(past, Date.parse(dayKey)); lastDay = dayKey; }
  const pr = predict(M2, g.home, g.away), y = g.hs > g.as ? 1 : 0;
  const homeRate = past.filter(x => x.hs > x.as).length / past.length;
  const pick = pr.pH >= 0.5 ? 1 : 0, ok = pick === y, conf = Math.max(pr.pH, 1 - pr.pH);
  g.pred = { pH: pr.pH, margin: pr.margin, ok };
  BTN.push({ id: g.id, ts: Date.parse(g.iso), home: g.home, away: g.away, pH: pr.pH, margin: pr.margin, total: pr.total, hs: g.hs, as: g.as });
  bt.n++; if (ok) bt.hit++;
  bt.brier += (pr.pH - y) ** 2; bt.brierHome += (homeRate - y) ** 2;
  bt.mae += Math.abs(pr.margin - (g.hs - g.as)); bt.maeTotal += Math.abs(pr.total - (g.hs + g.as));
  const b = conf < 0.6 ? 0 : conf < 0.75 ? 1 : 2; bt.byConf[b][0]++; if (ok) bt.byConf[b][1]++;
}
{ const OH = await nbaOddsHist(BTN.map(b => b.id)); BTN.forEach(b => (b.odds = OH[b.id] ?? null)); }
writeFileSync("data/bt_nba.json", JSON.stringify(BTN)); // 과거 검증용 (지난 배당 포함)
["brier", "brierHome", "mae", "maeTotal"].forEach(k => (bt[k] /= bt.n || 1));

const results = done.slice().reverse().map(g => ({ ...kst(g.iso), home: g.home, away: g.away, hs: g.hs, as: g.as, pred: g.pred ?? null }));
const live = id => upcoming.find(m => m.id === id) ?? {};
const showPicks = hist.filter(h => h.slate === nextDay && h.kind !== "upset").map(h => ({ ...live(h.id), ...h, pH: h.sideHome ? h.model : 1 - h.model, market: h.sideHome ? h.market : 1 - h.market, margin: live(h.id).margin ?? 0 }));
const showUpsets = hist.filter(h => h.slate === nextDay && h.kind === "upset").map(h => ({ ...h, mkt: h.market, evU: h.model * h.odd - 1 }));
for (const m of upcoming) { const b = betmanNba(m); if (b) m.bm = b; } // 🎰 베트맨 배당
const DATA = { label: slateLabel(nextDay), upsets: showUpsets, hist, picks: showPicks, nextDay, updated: new Date().toISOString().slice(0, 16).replace("T", " "), hca: M.hca, edge: VALUE_EDGE, standings, upcoming, results, bt };
writeFileSync("data/nba_analysis.json", JSON.stringify(DATA, null, 1));

// ---------- 페이지 ----------
const html = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>NBA 경기 분석</title>
<style>
:root{--bg:#f6f7f9;--card:#fff;--ink:#1a1d23;--mut:#6b7280;--line:#e5e7eb;--h:#2563eb;--a:#ea580c;--good:#059669;--bad:#dc2626}
@media(prefers-color-scheme:dark){:root{--bg:#0f1115;--card:#171a21;--ink:#e8eaed;--mut:#9aa1ab;--line:#2a2f38;--h:#60a5fa;--a:#fb923c;--good:#34d399;--bad:#f87171}}
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,-apple-system,"Malgun Gothic",sans-serif;background:var(--bg);color:var(--ink)}
a{color:var(--h)}header{padding:20px 24px 8px;max-width:1200px;margin:auto}h1{margin:0;font-size:22px}.sub{color:var(--mut);font-size:13px}
nav{display:flex;gap:4px;max-width:1200px;margin:8px auto 0;padding:0 24px;flex-wrap:wrap}nav button{border:0;background:none;color:var(--mut);padding:8px 14px;border-radius:8px;cursor:pointer;font:inherit}
nav button.on{background:var(--card);color:var(--ink);font-weight:600;box-shadow:0 1px 2px #0002}
main{max-width:1200px;margin:auto;padding:16px 24px 40px}section{display:none}section.on{display:block}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:12px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:12px}
.teams{display:flex;justify-content:space-between;font-weight:600;font-size:15px}.meta{color:var(--mut);font-size:12px;margin-bottom:8px}
.bar{display:flex;height:22px;border-radius:6px;overflow:hidden;font-size:11px;color:#fff;margin:6px 0}.bar div{display:flex;align-items:center;justify-content:center}
.lbl{font-size:11px;color:var(--mut)}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{padding:6px 8px;text-align:right;border-bottom:1px solid var(--line)}th{color:var(--mut);font-weight:500;font-size:12px}td:first-child,th:first-child,td.l,th.l{text-align:left}
.ev{display:inline-block;padding:1px 6px;border-radius:4px;font-size:12px}.pos{background:color-mix(in srgb,var(--good) 18%,transparent);color:var(--good);font-weight:600}.neg{color:var(--mut)}
.f{display:inline-block;width:16px;height:16px;line-height:16px;text-align:center;border-radius:3px;font-size:10px;color:#fff;margin-right:1px}.fW{background:var(--good)}.fL{background:var(--bad)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px}.kpi .v{font-size:22px;font-weight:700}.kpi .k{color:var(--mut);font-size:12px}
.note{color:var(--mut);font-size:12px}
</style></head><body>
<header><h1>NBA 경기 분석</h1><div class="sub" id="sub"></div><div class="sub"><a href="index.html">← 축구 분석</a></div></header>
<nav id="tabs"><button class="on" data-t="up">다음 경기</button><button data-t="pk">⭐ 추천 기록</button><button data-t="rs">경기 결과</button><button data-t="tb">순위·팀 레이팅</button><button data-t="bt">백테스트</button><button data-t="how">설명</button></nav>
<main>
<section id="up" class="on"><div class="card" id="picks" style="border:2px solid var(--h)"></div><div class="card" id="upsets" style="border:2px solid var(--a)"></div><div class="grid" id="upGrid"></div></section>
<section id="pk"><div class="kpis" id="pkK"></div><div id="pkList"></div><p class="note">매일 처음 낸 추천을 그대로 기록합니다(나중에 바꾸지 않음). 수익 = 추천마다 1단위씩 걸었다고 가정한 손익.</p></section>
<section id="rs"><div class="kpis" id="rsK"></div><div id="rsList"></div></section>
<section id="tb"><div class="card"><table id="tbl"></table></div><p class="note">공격 = 평균보다 경기당 몇 점 더 넣는지, 수비 = 평균보다 몇 점 덜 주는지(높을수록 좋음), 넷 = 공격+수비. 상대 전력과 홈/원정을 보정한 값.</p></section>
<section id="bt"><div class="kpis" id="kpis"></div><div class="card"><table id="conf"></table></div>
<p class="note">ESPN은 지난 경기 배당을 주지 않아 수익률 대신 정확도만 검증합니다. 기준선 = 매 경기 "홈팀 승률"을 그대로 예측했을 때.</p></section>
<section id="how"><div class="card">
<p><b>모델</b>: 이번 시즌 결과로 팀별 공격·수비 점수 레이팅과 홈 어드밴티지를 계산합니다(최근 경기일수록 가중치 큼, 반감기 ${HALF_LIFE_DAYS}일). 예상 점수차를 정규분포(표준편차 ${SD}점)로 바꿔 승리 확률을 냅니다.</p>
<p><b>시장 확률</b>: ESPN에 표시된 DraftKings 머니라인에서 마진을 뺀 확률. <b>EV</b> = 모델확률 × 배당 − 1, ${Math.round(VALUE_EDGE * 100)}% 이상이면 초록색.</p>
<p><b>핸디캡·언더오버</b>: 배당 회사 기준선과 모델 예상치를 나란히 보여줍니다.</p>
<p class="note">부상·결장(로드 매니지먼트 포함), 백투백 일정, 트레이드를 반영하지 않습니다. NBA는 결장 선수 영향이 커서 경기 당일 정보가 중요합니다. 참고용으로만 쓰세요. 도박 문제 상담: 1336</p>
<p class="note">데이터: ESPN · 갱신: <code>node nba.mjs</code></p></div></section>
</main>
<script>
${BM_JS}
const D=${JSON.stringify(DATA)};
const pct=x=>(x*100).toFixed(0)+"%",f1=x=>(x>0?"+":"")+x.toFixed(1),f2=x=>x.toFixed(2);
document.getElementById("sub").textContent="2026/27 시즌 · 홈 어드밴티지 "+D.hca.toFixed(1)+"점 · 갱신 "+D.updated+" (UTC)";
document.querySelectorAll("#tabs button").forEach(b=>b.onclick=()=>{document.querySelectorAll("#tabs button,section").forEach(e=>e.classList.remove("on"));b.classList.add("on");document.getElementById(b.dataset.t).classList.add("on")});
const bar=p=>\`<div class="bar"><div style="width:\${p*100}%;background:var(--h)">\${pct(p)}</div><div style="width:\${(1-p)*100}%;background:var(--a)">\${pct(1-p)}</div></div>\`;
document.getElementById("picks").innerHTML=\`<b style="font-size:16px">⭐ 오늘의 추천</b> <span class="meta">\${D.label}</span>\`+(D.picks.length?\`<table><tr><th class="l">경기 (한국시간)</th><th class="l">추천</th><th>모델</th><th>시장</th><th>배당</th><th>모델 점수차</th></tr>\${D.picks.map(p=>\`<tr><td class="l">\${p.ktime} · \${p.home} vs \${p.away}</td><td class="l"><b>\${p.side}</b> 승 <span class="lbl">(\${p.sideHome?"홈":"원정"})</span></td><td>\${pct(p.sideHome?p.pH:1-p.pH)}</td><td>\${pct(p.sideHome?p.market:1-p.market)}</td><td>\${f2(p.odd)}</td><td>\${f1(p.sideHome?p.margin:-p.margin)}</td></tr>\`).join("")}</table>\`:'<p class="meta">모델과 시장이 같은 팀을 고른 경기가 없습니다.</p>')+'<p class="note" style="margin:8px 0 0">기준: 모델과 시장이 같은 팀을 고르고, 둘 다 확률이 가장 높은 경기. 지난 경기 기준 모델 확신도 75% 이상 적중률 약 79%. 확신이 높은 경기는 배당이 낮습니다. 경기 전 부상·결장 뉴스를 꼭 확인하세요.</p>';
const NOW=Date.now(),UP=D.upcoming.filter(m=>m.ts+3*3600e3>NOW);
document.getElementById("upGrid").innerHTML=UP.length?UP.map(m=>{const o=m.odds;return \`<div class="card">
<div class="meta">\${m.kdate} \${m.ktime} (한국시간)\${m.state==="in"||m.ts<=NOW?' · <b style="color:var(--bad)">진행 중</b>':""}</div>
<div class="teams"><span>\${m.home} <span class="lbl">홈</span></span><span>\${m.away}</span></div>
<div class="lbl">모델</div>\${bar(m.pH)}\${m.market!=null?'<div class="lbl">시장</div>'+bar(m.market):""}
<table><tr><th></th><th>홈</th><th>원정</th></tr>
\${o&&o.h?\`<tr><td class="l">배당</td><td>\${f2(o.h)}</td><td>\${f2(o.a)}</td></tr><tr><td class="l">EV</td>\${m.ev.map(e=>\`<td><span class="ev \${e>=D.edge?"pos":"neg"}">\${(e*100).toFixed(1)}%</span></td>\`).join("")}</tr>\`:""}
<tr><td class="l">예상 점수</td><td>\${m.ph.toFixed(0)}</td><td>\${m.pa.toFixed(0)}</td></tr></table>\${bmHtml(m.bm)}
\${m.inj?'<div class="meta" style="margin:8px 0 0;color:var(--ink)">🩹 '+[[m.home,m.inj.h],[m.away,m.inj.a]].filter(([,t])=>t.list.some(x=>x.pts>=0.3)).map(([n,t])=>'<b>'+n+'</b> -'+t.pts+'점: '+t.list.filter(x=>x.pts>=0.3).slice(0,3).map(x=>(x.star?'⭐':'')+x.name+'('+x.status+', '+x.ppg+'점)').join(', ')).join('<br>🩹 ')+'</div>':''}<div class="meta" style="margin:8px 0 0">모델 점수차 홈 \${f1(m.margin)} · 합계 \${m.total.toFixed(1)}\${o?\` <br>\${o.book||"배당사"} 기준선: \${o.spread||"-"} · 언더/오버 \${o.ou??"-"}\`:" · 배당 미공개"}</div></div>\`}).join(""):'<div class="card">예정된 경기가 없습니다. <code>node nba.mjs</code>로 갱신하세요.</div>';
document.getElementById("tbl").innerHTML="<tr><th>#</th><th class='l'>팀</th><th>승</th><th>패</th><th>승률</th><th>득점</th><th>실점</th><th>홈</th><th>원정</th><th class='l'>최근 10</th><th>공격</th><th>수비</th><th>넷</th></tr>"+D.standings.map((t,i)=>\`<tr><td>\${i+1}</td><td class="l">\${t.team}</td><td>\${t.w}</td><td>\${t.l}</td><td>\${t.pct.toFixed(3).slice(1)}</td><td>\${t.ppg.toFixed(1)}</td><td>\${t.oppg.toFixed(1)}</td><td>\${t.home.join("-")}</td><td>\${t.away.join("-")}</td><td class="l">\${t.form.map(r=>\`<span class="f f\${r}">\${r==="W"?"승":"패"}</span>\`).join("")}</td><td>\${f1(t.off)}</td><td>\${f1(t.def)}</td><td><b>\${f1(t.net)}</b></td></tr>\`).join("");
(()=>{const R=D.results,P=R.filter(r=>r.pred),ok=P.filter(r=>r.pred.ok).length;
document.getElementById("rsK").innerHTML=[["경기 수",R.length],["모델 예측 적중",P.length?ok+" / "+P.length:"-"],["적중률",P.length?pct(ok/P.length):"-"]].map(([k,v])=>\`<div class="card kpi"><div class="k">\${k}</div><div class="v">\${v}</div></div>\`).join("");
const g={};R.slice(0,150).forEach(r=>(g[r.kdate]??=[]).push(r));
document.getElementById("rsList").innerHTML=Object.entries(g).map(([d,ms])=>\`<div class="card"><b>\${d}</b><table>\${ms.map(r=>\`<tr><td class="l" style="width:56px;color:var(--mut)">\${r.ktime}</td><td style="width:34%;\${r.hs>r.as?"font-weight:700":""}">\${r.home}</td><td style="width:90px;text-align:center"><b>\${r.hs} : \${r.as}</b></td><td class="l" style="\${r.as>r.hs?"font-weight:700":""}">\${r.away}</td><td>\${r.pred?\`<span class="ev \${r.pred.ok?"pos":"neg"}">예측 \${r.pred.pH>=.5?"홈":"원정"} \${pct(Math.max(r.pred.pH,1-r.pred.pH))} \${r.pred.ok?"✓":"✗"}</span>\`:""}</td></tr>\`).join("")}</table></div>\`).join("")+'<p class="note">최근 150경기까지 표시. 시간은 한국시간.</p>';})();
document.getElementById("upsets").innerHTML=\`<b style="font-size:16px">🔥 역배당 후보</b> <span class="meta">\${D.label}</span>\`+(D.upsets.length?\`<table><tr><th class="l">경기 (한국시간)</th><th class="l">역배 선택</th><th>모델</th><th>시장</th><th>배당</th><th>EV</th></tr>\${D.upsets.map(u=>\`<tr><td class="l">\${u.ktime} · \${u.home} vs \${u.away}</td><td class="l"><b>\${u.side}</b> 승 <span class="lbl">(\${u.sideHome?"홈":"원정"})</span></td><td>\${pct(u.model)}</td><td>\${pct(u.mkt)}</td><td><b>\${f2(u.odd)}</b></td><td><span class="ev pos">+\${(u.evU*100).toFixed(0)}%</span></td></tr>\`).join("")}</table>\`:'<p class="meta">조건에 맞는 역배 후보가 없습니다.</p>')+'<p class="note" style="margin:8px 0 0">기준: 배당 2.0 이상 언더독 중 모델 확률 35% 이상, 시장보다 5%p 이상 높게 본 경기(EV 순 최대 2경기). 이기는 경우보다 지는 경우가 더 많습니다. 모델과 시장 차이가 큰 경기는 모델이 모르는 결장 소식 때문일 수 있으니 꼭 확인하세요.</p>';
(()=>{const stat=(H,label)=>{const F=H.filter(h=>h.win!==null),W=F.filter(h=>h.win).length,profit=F.reduce((s,h)=>s+(h.win?h.odd-1:-1),0);return [[label+" 추천",H.length],[label+" 적중",W+" / "+F.length+(F.length?" ("+pct(W/F.length)+")":"")],[label+" 손익",(profit>0?"+":"")+profit.toFixed(2)+"단위"+(F.length?" ("+(profit>0?"+":"")+(profit/F.length*100).toFixed(0)+"%)":"")]]};
const H=D.hist;
document.getElementById("pkK").innerHTML=[...stat(H.filter(h=>h.kind!=="upset"),"⭐ 일반"),...stat(H.filter(h=>h.kind==="upset"),"🔥 역배")].map(([k,v])=>\`<div class="card kpi"><div class="k">\${k}</div><div class="v" style="font-size:18px">\${v}</div></div>\`).join("");
const g={};H.slice().reverse().forEach(h=>(g[h.kdate]??=[]).push(h));
document.getElementById("pkList").innerHTML=Object.keys(g).length?Object.entries(g).map(([d,hs])=>{const f=hs.filter(h=>h.win!==null),w=f.filter(h=>h.win).length;return \`<div class="card"><b>\${d}</b> <span class="meta">\${f.length?w+"/"+f.length+" 적중":"경기 전"}</span><table><tr><th class="l">경기</th><th class="l">추천</th><th>모델</th><th>시장</th><th>배당</th><th>결과</th></tr>\${hs.map(h=>\`<tr><td class="l">\${h.ktime} · \${h.home} vs \${h.away}</td><td class="l">\${h.kind==="upset"?"🔥 ":"⭐ "}<b>\${h.side}</b> 승</td><td>\${pct(h.model)}</td><td>\${pct(h.market)}</td><td>\${f2(h.odd)}</td><td>\${h.win===null?'<span class="lbl">대기</span>':\`\${h.hs}:\${h.as} <b style="color:var(--\${h.win?"good":"bad"})">\${h.win?"적중":"실패"}</b>\`}</td></tr>\`).join("")}</table></div>\`}).join(""):'<div class="card">아직 기록이 없습니다.</div>';})();
const B=D.bt;
document.getElementById("kpis").innerHTML=[["검증 경기",B.n],["승패 적중률",B.n?pct(B.hit/B.n):"-"],["Brier 모델",B.brier.toFixed(3)],["Brier 기준선",B.brierHome.toFixed(3)],["점수차 평균오차",B.mae.toFixed(1)+"점"],["합계 평균오차",B.maeTotal.toFixed(1)+"점"]].map(([k,v])=>\`<div class="card kpi"><div class="k">\${k}</div><div class="v">\${v}</div></div>\`).join("");
document.getElementById("conf").innerHTML="<tr><th class='l'>모델 확신도</th><th>경기</th><th>적중</th><th>적중률</th></tr>"+[["50~60%",0],["60~75%",1],["75% 이상",2]].map(([k,i])=>{const [n,h]=B.byConf[i];return \`<tr><td class="l">\${k}</td><td>\${n}</td><td>\${h}</td><td>\${n?pct(h/n):"-"}</td></tr>\`}).join("");
</script></body></html>`;
writeFileSync("nba.html", html);
const pickTxt = `[NBA 오늘의 추천] ${nextDay ?? "-"} (갱신 ${DATA.updated} UTC)\n` + (picks.map((p, i) => `${i + 1}. ${p.ktime} ${p.home} vs ${p.away} → ${p.side} 승 (모델 ${((p.sideHome ? p.pH : 1 - p.pH) * 100).toFixed(0)}%, 시장 ${((p.sideHome ? p.market : 1 - p.market) * 100).toFixed(0)}%, 배당 ${p.odd.toFixed(2)})`).join("\n") || "추천 없음");
writeFileSync("data/nba_picks.txt", pickTxt + "\n");
console.log(pickTxt);
console.log(`NBA: 끝난 경기 ${done.length}, 예정 ${todo.length}, 홈어드밴티지 ${M.hca.toFixed(1)}점 / 백테스트 ${bt.n}경기 적중 ${(bt.hit / bt.n * 100).toFixed(1)}% Brier ${bt.brier.toFixed(3)} (기준선 ${bt.brierHome.toFixed(3)}) 점수차오차 ${bt.mae.toFixed(1)}`);
