// 무승부 전용 분석: node draw.mjs → draw.html  (먼저 node build.mjs 로 data/soccer_raw.json 생성)
// 모델: 가중 공격/수비 푸아송 + 딕슨-콜스 보정(저득점 0:0, 1:1 등 무승부 확률 보정)
// 기존 추천(build.mjs)과 완전히 별개로 기록함: data/draw_picks_history.json
import { writeFileSync, existsSync, readFileSync } from "node:fs";
import { SES, inSes, done } from "./session.mjs";

const HALF_LIFE_DAYS = 180, PRIOR = 4;
const MIN_ODD = 2.5, MAX_ODD = 4.2; // 무승부 배당 범위 (12/22 과거 검증: 4.2 이상은 손해)
const EDGES = [0.02, 0.03, 0.05]; // 백테스트로 비교할 기준(모델 무승부확률 − 시장)
const PICK_EDGE = 0.02;         // 실제 추천 기준
const MAX_PICKS = 1;            // 시간대별 1경기

const RAW = JSON.parse(readFileSync("data/soccer_raw.json", "utf8"));
for (const L of Object.values(RAW)) {
  L.results.forEach(m => (m.date = new Date(m.date)));
  L.fixtures.forEach(m => (m.date = new Date(m.date)));
}

// ---------- 모델 ----------
function fitRatings(ms, asOf) {
  const teams = [...new Set(ms.flatMap(m => [m.home, m.away]))];
  const w = ms.map(m => Math.pow(0.5, (asOf - m.date) / 864e5 / HALF_LIFE_DAYS));
  let W = 0, hg = 0, ag = 0;
  ms.forEach((m, i) => { W += w[i]; hg += w[i] * m.hg; ag += w[i] * m.ag; });
  const muH = hg / W, muA = ag / W, att = {}, def = {};
  teams.forEach(t => (att[t] = def[t] = 1));
  for (let it = 0; it < 30; it++) {
    const aN = {}, aD = {}, dN = {}, dD = {};
    teams.forEach(t => { aN[t] = dN[t] = aD[t] = dD[t] = PRIOR; });
    ms.forEach((m, i) => {
      const wi = w[i];
      aN[m.home] += wi * m.hg; aD[m.home] += wi * muH * def[m.away];
      aN[m.away] += wi * m.ag; aD[m.away] += wi * muA * def[m.home];
      dN[m.away] += wi * m.hg; dD[m.away] += wi * muH * att[m.home];
      dN[m.home] += wi * m.ag; dD[m.home] += wi * muA * att[m.away];
    });
    teams.forEach(t => { att[t] = aN[t] / aD[t]; def[t] = dN[t] / dD[t]; });
  }
  return { muH, muA, att, def, w };
}
const pois = (k, l) => { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; };
const lambdas = (M, h, a) => [M.muH * (M.att[h] ?? 1) * (M.def[a] ?? 1), M.muA * (M.att[a] ?? 1) * (M.def[h] ?? 1)];
const tau = (i, j, lh, la, r) => i === 0 && j === 0 ? 1 - lh * la * r : i === 0 && j === 1 ? 1 + lh * r : i === 1 && j === 0 ? 1 + la * r : i === 1 && j === 1 ? 1 - r : 1;
// 딕슨-콜스 rho: 가중 로그우도를 최대화하는 값을 격자 탐색
function fitRho(M, ms) {
  let best = 0, bestLL = -Infinity;
  for (let r = -0.25; r <= 0.1001; r += 0.01) {
    let ll = 0;
    ms.forEach((m, i) => {
      if (m.hg > 1 || m.ag > 1) return; // tau는 0~1골 조합에만 영향
      const [lh, la] = lambdas(M, m.home, m.away), t = tau(m.hg, m.ag, lh, la, r);
      if (t <= 0) { ll = -Infinity; return; }
      ll += M.w[i] * Math.log(t);
    });
    if (ll > bestLL) { bestLL = ll; best = r; }
  }
  return +best.toFixed(2);
}
function fit(ms, asOf) { const M = fitRatings(ms, asOf); M.rho = fitRho(M, ms); return M; }
function probs(M, h, a, rho) {
  const [lh, la] = lambdas(M, h, a);
  let H = 0, D = 0, A = 0, s00 = 0, s11 = 0;
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
    const p = pois(i, lh) * pois(j, la) * tau(i, j, lh, la, rho);
    if (i > j) H += p; else if (i === j) { D += p; if (i === 0) s00 = p; if (i === 1) s11 = p; } else A += p;
  }
  const S = H + D + A;
  return { p: [H / S, D / S, A / S], s00: s00 / S, s11: s11 / S, lh, la };
}
const implied = o => { const r = o.map(x => 1 / x), s = r[0] + r[1] + r[2]; return r.map(x => x / s); };

// ---------- 묶음 규칙 (build.mjs와 동일: D일 09:00 ~ D+1일 08:59) ----------
const kstDate = ms => { const k = new Date(ms + 9 * 3600e3); return `${k.getUTCFullYear()}-${String(k.getUTCMonth() + 1).padStart(2, "0")}-${String(k.getUTCDate()).padStart(2, "0")}`; };
const slateOf = ts => kstDate(ts - 9 * 3600e3);
const curSlate = kstDate(Date.now() + 2 * 3600e3);
const nextD = kstDate(Date.parse(curSlate + "T00:00:00Z") + 15 * 3600e3);
const label = `${curSlate.slice(5)} 09:00 ~ ${nextD.slice(5)} 08:59 경기 (${curSlate.slice(5)} 구매)`;

// ---------- 리그별 분석 ----------
const NOW = Date.now(), OUT = {}, pool = [], BTD = [];
for (const [code, L] of Object.entries(RAW)) {
  const all = L.results.slice().sort((a, b) => a.date - b.date), curRes = all.filter(m => m.season === L.cur);
  const M = fit(all, new Date());
  // 백테스트: 경기 전날까지 데이터로만 예측
  const bt = { n: 0, drawsActual: 0, sumBase: 0, sumDC: 0, sumMkt: 0, brierBase: 0, brierDC: 0, rhos: [],
    rules: Object.fromEntries(EDGES.flatMap(e => [[`base_${e}`, { bets: 0, wins: 0, profit: 0 }], [`dc_${e}`, { bets: 0, wins: 0, profit: 0 }]])) };
  let lastDay = null, M2 = null;
  { let lf = null, M3 = null; // 과거 검증용: 지난 시즌도 저장
    for (const m of all) {
      if (m.season === L.cur || !m.odds) continue;
      const past = all.filter(x => x.date < m.date);
      if (past.length < 100) continue;
      if (+m.date !== lf) { M3 = fit(past, m.date); lf = +m.date; }
      BTD.push({ lg: code, lname: L.name, ts: m.ts, home: m.home, away: m.away, pD: probs(M3, m.home, m.away, M3.rho).p[1], mk: implied(m.odds)[1], odd: m.odds[1], isD: m.ftr === "D" ? 1 : 0, hg: m.hg, ag: m.ag, prev: 1 });
    } }
  for (const m of curRes) {
    if (!m.odds) continue;
    const past = all.filter(x => x.date < m.date);
    if (past.length < 100) continue;
    const day = +m.date;
    if (day !== lastDay) { M2 = fit(past, m.date); lastDay = day; bt.rhos.push(M2.rho); }
    const b = probs(M2, m.home, m.away, 0).p[1], d = probs(M2, m.home, m.away, M2.rho).p[1], mk = implied(m.odds)[1];
    const isD = m.ftr === "D" ? 1 : 0;
    BTD.push({ lg: code, lname: L.name, ts: m.ts, home: m.home, away: m.away, pD: d, mk, odd: m.odds[1], isD, hg: m.hg, ag: m.ag });
    bt.n++; bt.drawsActual += isD; bt.sumBase += b; bt.sumDC += d; bt.sumMkt += mk;
    bt.brierBase += (b - isD) ** 2; bt.brierDC += (d - isD) ** 2;
    for (const e of EDGES) for (const [k, p] of [["base", b], ["dc", d]]) {
      if (m.odds[1] >= MIN_ODD && p - mk >= e) { const r = bt.rules[`${k}_${e}`]; r.bets++; if (isD) { r.wins++; r.profit += m.odds[1] - 1; } else r.profit -= 1; }
    }
  }
  bt.rho = M.rho;
  // 다음 경기
  const upcoming = L.fixtures.map(f => {
    const pr = probs(M, f.home, f.away, M.rho), base = probs(M, f.home, f.away, 0).p[1];
    const mk = f.odds ? implied(f.odds)[1] : null;
    return { league: code, lname: L.name, ts: f.ts, date: f.kdate, time: f.ktime, home: f.home, away: f.away, pD: pr.p[1], pBase: base,
      s00: pr.s00, s11: pr.s11, mkt: mk, odd: f.odds?.[1] ?? null, edge: mk != null ? pr.p[1] - mk : null, ev: f.odds ? pr.p[1] * f.odds[1] - 1 : null };
  });
  upcoming.filter(u => u.ts > NOW && slateOf(u.ts) === curSlate && inSes(u.ts) && u.odd).forEach(u => pool.push(u));
  OUT[code] = { name: L.name, bt, upcoming: upcoming.filter(u => u.ts + 2 * 3600e3 > NOW) };
  const r = bt.rules[`dc_${PICK_EDGE}`];
  console.log(`${L.name}: rho ${M.rho} | 실제 무승부 ${(bt.drawsActual / bt.n * 100).toFixed(1)}% · 기존모델 ${(bt.sumBase / bt.n * 100).toFixed(1)}% · DC ${(bt.sumDC / bt.n * 100).toFixed(1)}% · 시장 ${(bt.sumMkt / bt.n * 100).toFixed(1)}% | DC 무승부(${PICK_EDGE}) ${r.bets}건 적중 ${r.wins} ROI ${r.bets ? (r.profit / r.bets * 100).toFixed(1) : "-"}%`);
}

// ---------- 오늘의 무승부 후보 + 기록 ----------
const savedD = new Set((existsSync("data/draw_picks_history.json") ? JSON.parse(readFileSync("data/draw_picks_history.json", "utf8")) : []).filter(h => h.slate === curSlate).map(h => h.home + "|" + h.away));
const picks = pool.filter(u => !savedD.has(u.home + "|" + u.away)).filter(u => u.odd >= MIN_ODD && u.odd < MAX_ODD && u.edge >= PICK_EDGE).sort((a, b) => b.ev - a.ev).slice(0, MAX_PICKS);
const PICK_OK = !!SES; // 아침(08~18시)·저녁(19~21시) 실행에서만 그 시간대 추천을 새로 만듦 (session.mjs)
const HIST = "data/draw_picks_history.json";
const hist = existsSync(HIST) ? JSON.parse(readFileSync(HIST, "utf8")) : [];
if (PICK_OK && picks.length && !hist.some(h => done(h, curSlate)))
  picks.forEach(p => hist.push({ slate: curSlate, ses: SES, league: p.league, lname: p.lname, date: p.date, time: p.time, home: p.home, away: p.away, pD: p.pD, mkt: p.mkt, odd: p.odd, pred: p.s11 >= p.s00 ? "1-1" : "0-0", hg: null, ag: null, win: null }));
for (const h of hist) {
  if (!h.pred && h.win === null) { const u = OUT[h.league]?.upcoming.find(x => x.home === h.home && x.away === h.away && x.ts > NOW); if (u) h.pred = u.s11 >= u.s00 ? "1-1" : "0-0"; }
  if (h.win !== null) continue;
  const r = RAW[h.league]?.results.find(x => x.home === h.home && x.away === h.away && x.season === RAW[h.league].cur);
  if (r) { h.hg = r.hg; h.ag = r.ag; h.win = r.ftr === "D"; }
}
writeFileSync(HIST, JSON.stringify(hist, null, 1));
const today = hist.filter(h => h.slate === curSlate);
console.log(`[무승부 후보] ${label}\n` + (today.map(h => `- ${h.date} ${h.time} [${h.lname}] ${h.home} vs ${h.away} → 무승부 (모델 ${(h.pD * 100).toFixed(0)}%, 시장 ${(h.mkt * 100).toFixed(0)}%, 배당 ${h.odd.toFixed(2)})`).join("\n") || "없음"));

writeFileSync("data/bt_draw.json", JSON.stringify(BTD)); // 과거 검증용
const DATA = { label, edges: EDGES, pickEdge: PICK_EDGE, minOdd: MIN_ODD, today, hist, leagues: OUT, updated: new Date().toISOString().slice(0, 16).replace("T", " ") };

// ---------- 페이지 ----------
const html = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>무승부 분석</title>
<style>
:root{--bg:#f6f7f9;--card:#fff;--ink:#1a1d23;--mut:#6b7280;--line:#e5e7eb;--h:#2563eb;--d:#7c3aed;--good:#059669;--bad:#dc2626}
@media(prefers-color-scheme:dark){:root{--bg:#0f1115;--card:#171a21;--ink:#e8eaed;--mut:#9aa1ab;--line:#2a2f38;--h:#60a5fa;--d:#a78bfa;--good:#34d399;--bad:#f87171}}
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,-apple-system,"Malgun Gothic",sans-serif;background:var(--bg);color:var(--ink)}
a{color:var(--h)}header{padding:20px 24px 8px;max-width:1200px;margin:auto}h1{margin:0;font-size:22px}.sub{color:var(--mut);font-size:13px}
nav{display:flex;gap:4px;max-width:1200px;margin:8px auto 0;padding:0 24px;flex-wrap:wrap}nav button{border:0;background:none;color:var(--mut);padding:8px 14px;border-radius:8px;cursor:pointer;font:inherit}
nav button.on{background:var(--card);color:var(--ink);font-weight:600;box-shadow:0 1px 2px #0002}
main{max-width:1200px;margin:auto;padding:16px 24px 40px}section{display:none}section.on{display:block}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:12px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{padding:6px 8px;text-align:right;border-bottom:1px solid var(--line)}th{color:var(--mut);font-weight:500;font-size:12px}td:first-child,th:first-child,td.l,th.l{text-align:left}
.lbl{font-size:11px;color:var(--mut)}.meta{color:var(--mut);font-size:12px}.note{color:var(--mut);font-size:12px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}.kpi .v{font-size:18px;font-weight:700}.kpi .k{color:var(--mut);font-size:12px}
.ev{display:inline-block;padding:1px 6px;border-radius:4px;font-size:12px}.pos{background:color-mix(in srgb,var(--good) 18%,transparent);color:var(--good);font-weight:600}.neg{color:var(--mut)}
</style></head><body>
<header><h1>🤝 무승부 분석</h1><div class="sub">딕슨-콜스 보정 모델 · 기존 추천과 별도 기록 · 갱신 ${DATA.updated} (UTC)</div><div class="sub"><a href="index.html">← 축구 분석</a> · <a href="nba.html">NBA 분석</a></div></header>
<nav id="tabs"><button class="on" data-t="pk">오늘의 무승부 후보</button><button data-t="up">다음 경기 무승부 확률</button><button data-t="bt">백테스트</button><button data-t="how">설명</button></nav>
<main>
<section id="pk" class="on"><div class="card" id="today" style="border:2px solid var(--d)"></div><h3 style="margin:20px 0 8px">무승부 추천 기록</h3><div class="kpis" id="hK"></div><div id="hList"></div></section>
<section id="up"><div class="card"><table id="upT"></table></div><p class="note">초록색 = 모델 무승부 확률이 시장보다 ${Math.round(PICK_EDGE * 100)}%p 이상 높고 배당 ${MIN_ODD} 이상. 시간은 한국시간.</p></section>
<section id="bt"><div class="card"><b>무승부 확률 보정 (평균 예측 vs 실제)</b><table id="calT"></table><p class="note">기존 모델이 무승부를 얼마나 낮게 보는지, 딕슨-콜스 보정이 실제에 얼마나 가까워지는지. Brier는 낮을수록 정확.</p></div>
<div class="card"><b>무승부 베팅 백테스트 (이번 시즌, 배당 ${MIN_ODD} 이상)</b><table id="ruleT"></table><p class="note">기준 = 모델 무승부 확률 − 시장 확률. 각 경기 전날까지의 데이터로만 예측.</p></div></section>
<section id="how"><div class="card">
<p><b>왜 따로 만들었나</b>: 기본 푸아송 모델은 두 팀 득점을 서로 독립으로 봐서 0:0, 1:1 같은 저득점 무승부를 실제보다 적게 예측합니다. 딕슨-콜스 보정은 0~1골 조합의 확률을 rho 값으로 조정합니다. rho가 음수면 0:0과 1:1이 늘어납니다.</p>
<p><b>rho</b>: 리그마다 지난 경기 결과로 가장 잘 맞는 값을 찾습니다.</p>
<p><b>추천 기준</b>: 그날 묶음(09:00 ~ 다음날 08:59) 경기 중 무승부 배당 ${MIN_ODD} 이상, 모델이 시장보다 ${Math.round(PICK_EDGE * 100)}%p 이상 높게 본 경기, EV 순 최대 ${MAX_PICKS}경기.</p>
<p class="note">무승부는 원래 적중률이 낮습니다(보통 25% 안팎). 몇 달 이상 기록을 봐야 판단할 수 있습니다. 참고용으로만 쓰세요. 도박 문제 상담: 1336</p>
<p class="note">갱신: <code>node build.mjs</code> 다음 <code>node draw.mjs</code> (매일 오전 8시 자동)</p></div></section>
</main>
<script>
const D=${JSON.stringify(DATA)};
const pct=x=>(x*100).toFixed(0)+"%",p1=x=>(x*100).toFixed(1)+"%",f2=x=>x.toFixed(2);
document.querySelectorAll("#tabs button").forEach(b=>b.onclick=()=>{document.querySelectorAll("#tabs button,section").forEach(e=>e.classList.remove("on"));b.classList.add("on");document.getElementById(b.dataset.t).classList.add("on")});
document.getElementById("today").innerHTML=\`<b style="font-size:16px">🤝 오늘의 무승부 후보</b> <span class="meta">\${D.label}</span>\`+(D.today.length?\`<table><tr><th class="l">한국시간</th><th class="l">경기</th><th>모델</th><th>시장</th><th>배당</th><th>EV</th></tr>\${D.today.map(h=>\`<tr><td class="l">\${h.date.slice(5)} \${h.time}</td><td class="l"><span class="lbl">\${h.lname}</span><br>\${h.home} vs \${h.away}</td><td>\${pct(h.pD)}</td><td>\${pct(h.mkt)}</td><td><b>\${f2(h.odd)}</b></td><td><span class="ev pos">+\${((h.pD*h.odd-1)*100).toFixed(0)}%</span></td></tr>\`).join("")}</table>\`:'<p class="meta">조건에 맞는 무승부 후보가 없습니다.</p>')+'<p class="note" style="margin:8px 0 0">무승부는 4번 중 3번 정도는 빗나갑니다. 소액·참고용으로만.</p>';
(()=>{const H=D.hist,F=H.filter(h=>h.win!==null),W=F.filter(h=>h.win).length,pr=F.reduce((s,h)=>s+(h.win?h.odd-1:-1),0);
document.getElementById("hK").innerHTML=[["추천",H.length],["적중",W+" / "+F.length+(F.length?" ("+pct(W/F.length)+")":"")],["손익",(pr>0?"+":"")+pr.toFixed(2)+"단위"],["수익률",F.length?(pr>0?"+":"")+(pr/F.length*100).toFixed(0)+"%":"-"]].map(([k,v])=>\`<div class="card kpi"><div class="k">\${k}</div><div class="v">\${v}</div></div>\`).join("");
const g={};H.slice().reverse().forEach(h=>(g[h.slate]??=[]).push(h));
document.getElementById("hList").innerHTML=Object.keys(g).length?Object.entries(g).map(([d,hs])=>\`<div class="card"><b>\${d}</b><table>\${hs.map(h=>\`<tr><td class="l"><span class="lbl">\${h.lname}</span> \${h.home} vs \${h.away}</td><td>\${pct(h.pD)}</td><td>\${f2(h.odd)}</td><td>\${h.win===null?'<span class="lbl">대기</span>':\`\${h.hg}:\${h.ag} <b style="color:var(--\${h.win?"good":"bad"})">\${h.win?"적중":"실패"}</b>\`}</td></tr>\`).join("")}</table></div>\`).join(""):'<div class="card">아직 기록이 없습니다.</div>';})();
const Ls=Object.entries(D.leagues),now=Date.now();
document.getElementById("upT").innerHTML="<tr><th class='l'>한국시간</th><th class='l'>리그</th><th class='l'>경기</th><th>기존 모델</th><th>DC 모델</th><th>0:0</th><th>1:1</th><th>시장</th><th>배당</th><th>차이</th></tr>"+Ls.flatMap(([c,L])=>L.upcoming).sort((a,b)=>a.ts-b.ts).map(u=>\`<tr><td class="l">\${u.date.slice(5)} \${u.time}</td><td class="l lbl">\${u.lname}</td><td class="l">\${u.home} vs \${u.away}</td><td>\${p1(u.pBase)}</td><td><b>\${p1(u.pD)}</b></td><td>\${p1(u.s00)}</td><td>\${p1(u.s11)}</td><td>\${u.mkt!=null?p1(u.mkt):"-"}</td><td>\${u.odd?f2(u.odd):"-"}</td><td>\${u.edge!=null?\`<span class="ev \${u.edge>=D.pickEdge&&u.odd>=D.minOdd?"pos":"neg"}">\${u.edge>0?"+":""}\${(u.edge*100).toFixed(1)}%p</span>\`:"-"}</td></tr>\`).join("");
document.getElementById("calT").innerHTML="<tr><th class='l'>리그</th><th>경기</th><th>rho</th><th>실제 무승부</th><th>기존 모델</th><th>DC 모델</th><th>시장</th><th>Brier 기존</th><th>Brier DC</th></tr>"+Ls.map(([c,L])=>{const b=L.bt;return \`<tr><td class="l">\${L.name}</td><td>\${b.n}</td><td>\${b.rho}</td><td><b>\${p1(b.drawsActual/b.n)}</b></td><td>\${p1(b.sumBase/b.n)}</td><td>\${p1(b.sumDC/b.n)}</td><td>\${p1(b.sumMkt/b.n)}</td><td>\${(b.brierBase/b.n).toFixed(4)}</td><td>\${(b.brierDC/b.n).toFixed(4)}</td></tr>\`}).join("");
const tot=k=>Ls.reduce((a,[c,L])=>{const r=L.bt.rules[k];a.bets+=r.bets;a.wins+=r.wins;a.profit+=r.profit;return a},{bets:0,wins:0,profit:0});
const cell=r=>\`<td>\${r.bets}</td><td>\${r.wins}\${r.bets?" ("+pct(r.wins/r.bets)+")":""}</td><td style="color:var(--\${r.profit>=0?"good":"bad"})"><b>\${r.bets?(r.profit>0?"+":"")+(r.profit/r.bets*100).toFixed(1)+"%":"-"}</b></td>\`;
document.getElementById("ruleT").innerHTML="<tr><th class='l'>리그</th><th class='l'>기준</th><th>기존 베팅</th><th>적중</th><th>ROI</th><th>DC 베팅</th><th>적중</th><th>ROI</th></tr>"+[...Ls.map(([c,L])=>[L.name,k=>L.bt.rules[k]]),["<b>전체</b>",tot]].flatMap(([n,get])=>D.edges.map((e,i)=>\`<tr><td class="l">\${i?"":n}</td><td class="l">+\${e*100}%p</td>\${cell(get("base_"+e))}\${cell(get("dc_"+e))}</tr>\`)).join("");
</script></body></html>`;
writeFileSync("draw.html", html);
