// 📊 과거 검증: node backtest.mjs  (build, nba, draw 다음에 실행) → backtest.html
// 지난 4개월 각 묶음(D 09:00 ~ D+1 08:59)·시간대(아침/저녁)마다, 그 경기 전 데이터로만 만든 예측에
// 지금 추천 규칙을 그대로 적용해서 "그때 추천했을 것"을 다시 뽑고 실제 결과와 비교.
// 실제 추천 기록(lv_picks)과는 섞지 않음.
import { readFileSync, writeFileSync } from "node:fs";

const FROM = "2026-08-22";
const J = f => JSON.parse(readFileSync(f, "utf8"));
const S = J("data/bt_soccer.json"), DR = J("data/bt_draw.json"), NB = J("data/bt_nba.json");
const kstDate = ms => { const k = new Date(ms + 9 * 3600e3); return k.toISOString().slice(0, 10); };
const slateOf = ts => kstDate(ts - 9 * 3600e3);
const sesOf = ts => { const s = slateOf(ts); return ts < Date.parse(s + "T19:30:00+09:00") ? "am" : "pm"; };
const TO = slateOf(Date.now()) ; // 오늘 묶음은 제외 (아직 안 끝남)
const inWin = ts => { const s = slateOf(ts); return s >= FROM && s < TO; };
const imp = o => { const r = o.map(x => 1 / x), t = r.reduce((a, b) => a + b, 0); return r.map(x => x / t); };
const argmax = a => a.indexOf(Math.max(...a));
const when = ts => { const k = new Date(ts + 9 * 3600e3).toISOString(); return k.slice(5, 10) + " " + k.slice(11, 16); };
const SIDE = ["H", "D", "A"];

const groups = {};
const G = (slate, ses) => (groups[slate + "|" + ses] ??= { slate, ses, picks: [] });
const sc = m => `${m.hg}-${m.ag}`;

// ⚽ 축구 (일반 / 역배 / 1.7+)
const soc = S.filter(m => m.odds && inWin(m.ts)).map(m => ({ ...m, mk: imp(m.odds) }));
const bySes = {};
soc.forEach(m => (bySes[slateOf(m.ts) + "|" + sesOf(m.ts)] ??= []).push(m));
for (const [k, pool] of Object.entries(bySes)) {
  const [slate, ses] = k.split("|"), g = G(slate, ses);
  const picks = pool.filter(m => argmax(m.p) === argmax(m.mk) && argmax(m.p) !== 1)
    .map(m => { const i = argmax(m.p); return { m, i, conf: Math.min(m.p[i], m.mk[i]) }; })
    .sort((a, b) => b.conf - a.conf).filter((p, n) => n < 2 || p.conf >= 0.60).slice(0, 3);
  const used = new Set(picks.map(p => p.m.home + p.m.away));
  const ups = pool.filter(m => !used.has(m.home + m.away)).flatMap(m => [0, 2].map(i => ({ m, i, ev: m.p[i] * m.odds[i] - 1, edge: m.p[i] - m.mk[i] })))
    .filter(u => u.m.odds[u.i] >= 3.0 && u.m.odds[u.i] < 5.0 && u.m.p[u.i] >= 0.30 && u.edge >= 0.10).sort((a, b) => b.ev - a.ev).slice(0, 2);
  const mids = pool.flatMap(m => [0, 2].map(i => ({ m, i })))
    .filter(c => c.m.odds[c.i] >= 1.8 && c.m.odds[c.i] <= 2.2 && c.m.p[c.i] >= 0.50 && c.m.p[c.i] >= c.m.mk[c.i])
    .sort((a, b) => b.m.p[b.i] - a.m.p[a.i]).slice(0, 2);
  const add = (kind, { m, i }) => g.picks.push({ kind, ts: m.ts, lg: m.lname, home: m.home, away: m.away, pick: i === 1 ? "무승부" : (i === 0 ? m.home : m.away) + " 승",
    odd: m.odds[i], fair: m.mk[i], p: (m.p[i] + m.mk[i]) / 2, win: SIDE[i] === m.ftr, score: sc(m) });
  picks.forEach(x => add("pick", x)); ups.forEach(x => add("upset", x)); mids.forEach(x => add("mid", x));
}
// 🤝 무승부 (Dixon-Coles)
const dBy = {};
DR.filter(m => m.odd && inWin(m.ts)).forEach(m => (dBy[slateOf(m.ts) + "|" + sesOf(m.ts)] ??= []).push(m));
for (const [k, pool] of Object.entries(dBy)) {
  const [slate, ses] = k.split("|");
  pool.filter(m => m.odd >= 2.5 && m.odd < 4.2 && m.pD - m.mk >= 0.02).sort((a, b) => (b.pD * b.odd) - (a.pD * a.odd)).slice(0, 1)
    .forEach(m => G(slate, ses).picks.push({ kind: "draw", ts: m.ts, lg: m.lname, home: m.home, away: m.away, pick: "무승부", odd: m.odd, fair: m.mk, p: (m.pD + m.mk) / 2, win: !!m.isD, score: sc(m) }));
}
// 🏀 NBA (ESPN core API의 DraftKings 마감 배당. 과거 부상 정보는 없어서 부상 반영 없이)
const NUP = { minOdd: +(process.env.NUP_ODD || 2.0), minP: +(process.env.NUP_P || 0.35), edge: +(process.env.NUP_E || 0.05), n: +(process.env.NUP_N || 2) };
const nBy = {};
NB.filter(m => m.odds && inWin(m.ts)).forEach(m => { const h = 1 / m.odds.h, a = 1 / m.odds.a; m.mkt = h / (h + a); (nBy[slateOf(m.ts) + "|" + sesOf(m.ts)] ??= []).push(m); });
for (const [k, pool] of Object.entries(nBy)) {
  const [slate, ses] = k.split("|");
  const P = pool.filter(m => (m.pH >= 0.5) === (m.mkt >= 0.5)).map(m => ({ m, home: m.pH >= 0.5, conf: Math.max(m.pH, 1 - m.pH) })).sort((a, b) => b.conf - a.conf)
    .filter((p, n) => n < 2 || p.conf >= 0.70).slice(0, 3);
  P.forEach(({ m, home }) => G(slate, ses).picks.push({ kind: "nba", ts: m.ts, lg: "NBA", home: m.home, away: m.away, pick: (home ? m.home : m.away) + " 승",
    odd: home ? m.odds.h : m.odds.a, fair: home ? m.mkt : 1 - m.mkt, p: ((home ? m.pH : 1 - m.pH) + (home ? m.mkt : 1 - m.mkt)) / 2, win: home === (m.hs > m.as), score: `${m.hs}-${m.as}` }));
  pool.flatMap(m => [true, false].map(home => ({ m, home, odd: home ? m.odds.h : m.odds.a, model: home ? m.pH : 1 - m.pH, mk: home ? m.mkt : 1 - m.mkt })))
    .filter(u => u.odd >= NUP.minOdd && u.model >= NUP.minP && u.model - u.mk >= NUP.edge).sort((a, b) => b.model * b.odd - a.model * a.odd).slice(0, NUP.n)
    .forEach(u => G(slate, ses).picks.push({ kind: "nbaup", ts: u.m.ts, lg: "NBA", home: u.m.home, away: u.m.away, pick: (u.home ? u.m.home : u.m.away) + " 승",
      odd: u.odd, fair: u.mk, p: (u.model + u.mk) / 2, win: u.home === (u.m.hs > u.m.as), score: `${u.m.hs}-${u.m.as}` }));
}
// 💸 베트맨 수준 배당: 해외 배당에서 수수료를 뺀 공정 확률에 베트맨 수수료를 다시 얹음
// (12/23 베트맨 152회차 실측: 축구 승무패 배당 역수 합 약 1.135, 농구 승패·핸디 약 1.124)
const BM = { soccer: 1.135, nba: 1.124 };
for (const g of Object.values(groups)) for (const p of g.picks) if (p.odd && p.fair) p.bodd = Math.max(1.01, +(1 / (p.fair * (p.lg === "NBA" ? BM.nba : BM.soccer))).toFixed(2));
// 🎯 조합: 시간대별 축구 추천(배당 있는 것)에서 경기당 하나, 2~5경기. 구간마다 다 맞을 확률이 가장 높은 조합 1개
const RULES = [["low", "🎯 5배 이하", 2.5, 5, "pick,mid,nba"], ["mid", "⚡ 5~10배", 5.0001, 9.9999, "pick,mid,nba"], ["high", "🚀 10배 이상", 10, Infinity, "pick,upset,nba,nbaup"]]; // 구간별 재료 (combo.mjs와 같게)
for (const g of Object.values(groups)) {
  g.combos = RULES.map(([kind, label, lo, hi, use]) => { const K = use.split(",");
  const seen = new Set(), legs = g.picks.filter(p => p.odd && K.includes(p.kind) && !seen.has(p.home + p.away) && seen.add(p.home + p.away)).slice(0, 10);
  const subs = [];
  for (let mask = 1; mask < 1 << legs.length; mask++) {
    const L = legs.filter((_, i) => mask >> i & 1); if (L.length < 2 || L.length > 5) continue;
    subs.push({ L, odd: L.reduce((a, l) => a * l.odd, 1), bodd: L.reduce((a, l) => a * (l.bodd ?? l.odd), 1), p: L.reduce((a, l) => a * l.p, 1) });
  }
  const c = subs.filter(s => s.odd >= lo && s.odd <= hi).sort((a, b) => b.p - a.p)[0];
    return c && { kind, label, odd: c.odd, bodd: c.bodd, win: c.L.every(l => l.win), legs: c.L.map(l => `${l.home}-${l.away} ${l.pick}`) }; }).filter(Boolean);
}

// 집계
const GS = Object.values(groups).sort((a, b) => (b.slate + b.ses).localeCompare(a.slate + a.ses));
const all = GS.flatMap(g => g.picks.map(p => ({ ...p, slate: g.slate })));
const stat = A => { const W = A.filter(p => p.win).length, O = A.filter(p => p.odd), pr = O.reduce((s, p) => s + (p.win ? p.odd - 1 : -1), 0), bp = O.reduce((s, p) => s + (p.win ? (p.bodd ?? p.odd) - 1 : -1), 0);
  return { broi: O.length ? bp / O.length : null, bavg: O.length ? O.reduce((s, p) => s + (p.bodd ?? p.odd), 0) / O.length : null, n: A.length, w: W, hit: A.length ? W / A.length : 0, profit: pr, roi: O.length ? pr / O.length : null, avg: O.length ? O.reduce((s, p) => s + p.odd, 0) / O.length : null }; };
const KINDS = [["pick", "⭐ 축구 일반"], ["upset", "🔥 축구 역배"], ["mid", "💰 1.8~2.2"], ["draw", "🤝 무승부"], ["nba", "🏀 NBA 일반"], ["nbaup", "🔥 NBA 역배"]];
const months = [...new Set(all.map(p => p.slate.slice(0, 7)))].sort();
const combos = GS.flatMap(g => g.combos.map(c => ({ ...c, slate: g.slate })));
const cstat = k => { const C = combos.filter(c => c.kind === k), W = C.filter(c => c.win), ret = W.reduce((s, c) => s + c.odd * 100000, 0), bret = W.reduce((s, c) => s + c.bodd * 100000, 0);
  return { brate: C.length ? bret / (C.length * 100000) : 0, n: C.length, w: W.length, stake: C.length * 100000, ret, rate: C.length ? ret / (C.length * 100000) : 0 }; };

const won = x => Math.round(x).toLocaleString("ko-KR") + "원";
const pc = x => (x * 100).toFixed(1) + "%", sg = x => (x > 0 ? "+" : "") + (x * 100).toFixed(1) + "%";
const color = x => x == null ? "" : x >= 0 ? "pos" : "neg";
const TAG = { pick: "⭐", upset: "🔥", mid: "💰", draw: "🤝", nba: "🏀", nbaup: "🏀🔥" };
const rowsK = KINDS.map(([k, n]) => { const s = stat(all.filter(p => p.kind === k));
  return `<tr><td class="l">${n}</td><td>${s.n}</td><td>${s.w} (${pc(s.hit)})</td><td>${s.avg ? s.avg.toFixed(2) : "-"}</td><td class="${color(s.roi)}">${s.roi == null ? "-" : sg(s.roi)}</td><td>${s.bavg ? s.bavg.toFixed(2) : "-"}</td><td class="${color(s.broi)}"><b>${s.broi == null ? "-" : sg(s.broi)}</b></td></tr>`; }).join("");
const rowsM = months.map(mo => `<tr><td class="l">${+mo.slice(5)}월</td>` + KINDS.map(([k]) => { const s = stat(all.filter(p => p.kind === k && p.slate.startsWith(mo)));
  return `<td>${s.n ? `${s.w}/${s.n}` + (s.roi != null ? `<br><span class="${color(s.roi)}">${sg(s.roi)}</span>` : "") : "-"}</td>`; }).join("") + "</tr>").join("");
const rowsC = RULES.map(([k, l]) => { const s = cstat(k);
  return `<tr><td class="l">${l}</td><td>${s.n}</td><td>${s.w}</td><td>${won(s.stake)}</td><td>${won(s.ret)}</td><td class="${s.rate >= 1 ? "pos" : "neg"}">${pc(s.rate)}</td><td class="${s.brate >= 1 ? "pos" : "neg"}"><b>${pc(s.brate)}</b></td></tr>`; }).join("");
const days = GS.map(g => `<details><summary><b>${g.slate.slice(5)}</b> ${g.ses === "am" ? "☀️ 아침" : "🌙 저녁"} · ${g.picks.filter(p => p.win).length}/${g.picks.length} 적중</summary>`
  + g.picks.sort((a, b) => a.ts - b.ts).map(p => `<div class="it ${p.win ? "w" : "x"}"><span>${TAG[p.kind]} ${when(p.ts)} <small>${p.lg}</small><br>${p.home} vs ${p.away} → <b>${p.pick}</b>${p.odd ? " @" + p.odd.toFixed(2) : ""}</span><span class="r">${p.score}<br>${p.win ? "✅" : "❌"}</span></div>`).join("")
  + g.combos.map(c => `<div class="it ${c.win ? "w" : "x"}"><span>${c.label} ${c.odd.toFixed(2)}배<br><small>${c.legs.join(" · ")}</small></span><span class="r">${c.win ? "✅" : "❌"}</span></div>`).join("") + "</details>").join("");

const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>📊 과거 검증</title>
<style>body{margin:0;background:#f3f4f6;font:14px -apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;color:#111827}.w0{max-width:760px;margin:auto;padding:14px}
h1{font-size:20px;margin:6px 0}h2{font-size:16px;margin:18px 0 8px}.note{background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:10px 12px;font-size:12.5px;color:#92400e;line-height:1.55}
.card{background:#fff;border-radius:14px;padding:10px;box-shadow:0 1px 3px #0001;overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:12.5px}th,td{padding:7px 4px;text-align:center;border-bottom:1px solid #f1f5f9;white-space:nowrap}th{color:#6b7280;font-weight:600}td.l,th.l{text-align:left}
.pos{color:#059669;font-weight:700}.neg{color:#dc2626;font-weight:700}details{background:#fff;border-radius:12px;margin:6px 0;box-shadow:0 1px 3px #0001}summary{padding:11px 12px;cursor:pointer}
.it{display:flex;justify-content:space-between;gap:8px;padding:8px 12px;border-top:1px solid #f1f5f9;font-size:13px;line-height:1.45}.it small{color:#6b7280}.it .r{text-align:right;flex:none}.it.w{background:#ecfdf5}.it.x{background:#fff}</style></head><body><div class="w0">
<h1>📊 과거 검증 (${FROM.slice(5)} ~ ${slateOf(Date.now() - 864e5).slice(5)})</h1>
<div class="note">지금 쓰는 추천 규칙을 지난 4개월에 그대로 적용했어요. 각 경기는 <b>그 경기 전 데이터로만</b> 예측했어요.<br>
• <b>해외</b> = 마감 배당(여러 업체 평균·DraftKings). <b>베트맨</b> = 같은 경기를 베트맨 수수료 수준(축구 약 13.5%, 농구 약 12.4%, 152회차 실측)으로 낮춘 배당이에요. 실제로 살 때는 베트맨 쪽 숫자를 보세요.<br>• 🏀 NBA 배당은 ESPN(DraftKings) 마감 배당이에요. 과거 부상 정보는 없어서 부상 반영 없이 계산했어요 (11월부터).<br>• <b>12/22 규칙 변경 후 기준</b>: 역배 배당 3~5·차이 10%p+·2개 / 1.7+ → 배당 1.8~2.2·확률 50%+ / 무승부 배당 4.2 미만·1개 / 조합 재료: 5배·10배 이하는 일반+1.8~2.2, 10배 이상은 일반+역배.<br>• 실제 추천 기록과는 섞지 않았어요. 과거 검증은 실제보다 조금 좋게 나오는 편이에요.</div>
<h2>종류별 성적</h2><div class="card"><table><tr><th class="l">종류</th><th>추천</th><th>적중</th><th>해외<br>배당</th><th>해외<br>수익률</th><th>베트맨<br>배당</th><th>베트맨<br>수익률</th></tr>${rowsK}</table></div>
<h2>🎯 조합 환수율 (조합마다 10만원)</h2><div class="card"><table><tr><th class="l">구간</th><th>조합</th><th>적중</th><th>구매</th><th>환수<br>(해외)</th><th>해외<br>환수율</th><th>베트맨<br>환수율</th></tr>${rowsC}</table></div>
<h2>월별</h2><div class="card"><table><tr><th class="l">월</th>${KINDS.map(([, n]) => `<th>${n.split(" ")[0]}</th>`).join("")}</tr>${rowsM}</table></div>
<h2>날짜별 기록</h2>${days}<div style="height:20px"></div></div></body></html>`;
writeFileSync("backtest.html", html);
for (const [k, n] of KINDS) { const s = stat(all.filter(p => p.kind === k)); console.log(`${n}: ${s.n}건 적중 ${s.w} (${pc(s.hit)})` + (s.roi != null ? ` 평균배당 ${s.avg.toFixed(2)} 수익률 ${sg(s.roi)} | 베트맨 배당 ${s.bavg.toFixed(2)} 수익률 ${sg(s.broi)}` : "")); }
for (const [k, l] of RULES) { const s = cstat(k); console.log(`${l}: ${s.n}개 적중 ${s.w} 환수율 ${pc(s.rate)} | 베트맨 ${pc(s.brate)}`); }
