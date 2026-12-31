// 🎰 베트맨 배당: data/betman_<회차>.csv = 베트맨 화면을 사용자가 요청할 때 한 번 읽어 온 배당 (자동 수집 아님)
// 1) build.mjs·nba.mjs: 다음 경기 카드에 베트맨 칸 붙이기 (betmanSoccer / betmanNba)
// 2) node betman.mjs → betman.html : 🎰 베트맨 메뉴 (회차 전체 경기, 종목·게임유형별)
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { totoHtml } from "./toto.mjs";

const pois = (k, l) => { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; };
const Phi = x => { const t = 1 / (1 + .2316419 * Math.abs(x)), d = .3989423 * Math.exp(-x * x / 2), p = d * t * (.3193815 + t * (-.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
const ALIAS = [["76s", "76ers"], ["로케츠", "로키츠"], ["너게츠", "너기츠"], ["브라이턴&호브 앨비언", "브라이튼"], ["포리스트", "포레스트"], ["웨스트브로미치 앨비언", "웨스트브롬"], ["왓포드", "왓퍼드"], ["퀸즈파크 레인저스", "QPR"], ["브리스틀", "브리스톨"], ["맥아서", "맥아더"]]; // 베트맨 표기 차이
const norm = s => ALIAS.reduce((t, [a, b]) => t.replace(a, b), String(s)).replace(/FC|F\.|\.|\s/g, "");
const same = (a, b) => { const x = norm(a), y = norm(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };
const num = x => x === "" || x == null ? null : +x;

// 회차 파일 읽기: 새 형식(odd1~3, name1~3)과 예전 형식(odd_win/draw/lose) 모두
function load() {
  if (!existsSync("data")) return null;
  const f = readdirSync("data").filter(f => /^betman_\d+\.csv$/.test(f)).map(f => [f, (readFileSync("data/" + f, "utf8").match(/\d{4}-\d\d-\d\d/g) || [""]).sort().pop()]).sort((a, b) => b[1].localeCompare(a[1]) || +b[0].match(/\d+/)[0] - +a[0].match(/\d+/)[0])[0]?.[0]; // 회차 번호는 해마다 1부터 → 경기 날짜가 가장 늦은 파일
  if (!f) return null;
  const t = readFileSync("data/" + f, "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/), h = t[0].split(",");
  const rows = t.slice(1).map(l => { const v = l.split(","), r = {}; h.forEach((k, i) => (r[k] = (v[i] ?? "").trim())); r.line = (r.line || "").replace(/^[^\d+-]*/, ""); return r; }).map(r => {
    let names, o;
    if ("odd1" in r) { names = [r.name1, r.name2, r.name3]; o = [num(r.odd1), num(r.odd2), num(r.odd3)]; }
    else if (r.type.includes("언더")) { names = ["언더", "오버"]; o = [num(r.odd_lose), num(r.odd_win)]; }
    else { names = r.odd_draw ? ["승", "무", "패"] : ["승", "패"]; o = r.odd_draw ? [num(r.odd_win), num(r.odd_draw), num(r.odd_lose)] : [num(r.odd_win), num(r.odd_lose)]; }
    const keep = o.map((x, i) => x ? i : -1).filter(i => i >= 0);
    return { ...r, names: keep.map(i => names[i] || ""), o: keep.map(i => o[i]) };
  });
  return { round: f.match(/\d+/)[0], rows };
}
const B = load();
const tname = r => r.type.includes("핸디") ? `핸디캡 ${/^[+-]/.test(r.line) ? r.line : "+" + r.line}` : r.type.includes("언더") ? `언더오버 ${r.line}` : r.type;
const label = r => (r.no ? r.no + "번 · " : "") + tname(r);

// 모델 확률: 버튼 이름별
function probsSoccer(m, r) {
  const G = []; for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) G.push([i, j, pois(i, m.lh) * pois(j, m.la)]);
  const T = G.reduce((s, x) => s + x[2], 0), P = f => G.filter(([i, j]) => f(i, j)).reduce((s, x) => s + x[2], 0) / T, line = num(r.line) ?? 0;
  return r.names.map(n => {
    if (r.type.includes("언더")) return n.includes("오버") ? P((i, j) => i + j > line) : n.includes("언더") ? P((i, j) => i + j < line) : null;
    if (/홀|짝/.test(n)) return P((i, j) => (i + j) % 2 === (n.includes("홀") ? 1 : 0));
    const hc = r.type.includes("핸디") ? line : 0;
    return n.startsWith("승") ? P((i, j) => i + hc > j) : n.startsWith("무") ? P((i, j) => i + hc === j) : n.startsWith("패") ? P((i, j) => i + hc < j) : null;
  });
}
function probsNba(m, r) {
  const SD = 12.5, line = num(r.line) ?? 0, inj = (m.inj?.h?.pts ?? 0) + (m.inj?.a?.pts ?? 0), mg = m.margin;
  return r.names.map(n => {
    if (r.type.includes("언더")) { if (m.ph == null) return null; const q = 1 - Phi((line - (m.ph + m.pa + inj)) / 17); return n.includes("오버") ? q : n.includes("언더") ? 1 - q : null; } // 부상 전 합계 (검증 전)
    if (/홀|짝/.test(n)) return 0.5;
    if (r.type.includes("승5패")) { const w = 1 - Phi((5.5 - mg) / SD), l = Phi((-5.5 - mg) / SD); return n.startsWith("승") ? w : n.startsWith("패") ? l : 1 - w - l; } // 5 = 5점 차 이내
    const hc = r.type.includes("핸디") ? line : 0, q = Phi((mg + hc) / SD);
    return n.startsWith("승") ? q : n.startsWith("패") ? 1 - q : null;
  });
}

// 우리 추천(⭐ 일반·🔥 역배·💰·🤝 무승부, 결과 전 + 최근 4일)과 같은 경기·같은 선택만 초록색
const PICKS = [["soccer_picks", 0], ["nba_picks", 0], ["mid_picks", "💰"], ["draw_picks", "🤝"]].flatMap(([f, t]) => {
  try { return JSON.parse(readFileSync(`data/${f}_history.json`, "utf8")).filter(h => h.win === null || (h.slate && h.slate >= new Date(Date.now() - 4 * 864e5).toISOString().slice(0, 10))).map(h => ({ home: h.home, away: h.away, side: t === "🤝" ? "무" : h.side, tag: t || (h.kind === "upset" ? "🔥" : "⭐") })); } catch { return []; }
});
export function pickTag(home, away, type, name) {
  if (type !== "승무패" && type !== "승패") return null;
  const h = PICKS.find(p => same(p.home, home) && same(p.away, away) && (p.side === "무" ? name === "무" : name === (same(p.side, home) ? "승" : same(p.side, away) ? "패" : "")));
  return h ? h.tag : null;
}
const rough = r => r.type.includes("언더") || r.type.includes("승5패") || /SUM|홀|짝/.test(r.type);

// 조합용: 그 경기·그 선택의 실제 베트맨 승무패/승패 배당 (없으면 null)
export function betmanPick(home, away, pick) {
  if (!B) return null;
  const r = B.rows.find(r => (r.type === "승무패" || r.type === "승패") && same(r.home, home) && same(r.away, away));
  if (!r) return null;
  const p = String(pick).replace(/ 승$/, ""), n = p === "무승부" ? "무" : same(p, home) ? "승" : same(p, away) ? "패" : null;
  const i = r.names.indexOf(n);
  return i >= 0 ? r.o[i] : null;
}
export function betmanNo(home, away) {
  if (!B) return null;
  const r = B.rows.find(r => (r.type === "승무패" || r.type === "승패") && same(r.home, home) && same(r.away, away));
  return r ? r.no : null;
}
export function betmanSoccer(m) {
  if (!B || !m.lh) return null;
  const rows = B.rows.filter(r => r.sport === "축구" && same(r.home, m.home) && same(r.away, m.away));
  return rows.length ? { round: B.round, bets: rows.map(r => ({ t: label(r), names: r.names, o: r.o, p: probsSoccer(m, r), pk: r.names.map(n => pickTag(m.home, m.away, r.type, n)) })) } : null;
}
export function betmanNba(m) {
  if (!B || m.pH == null) return null;
  const rows = B.rows.filter(r => r.league === "NBA" && same(r.home, m.home) && same(r.away, m.away));
  return rows.length ? { round: B.round, bets: rows.map(r => ({ t: label(r), names: r.names, o: r.o, p: probsNba(m, r), pk: r.names.map(n => pickTag(m.home, m.away, r.type, n)), rough: r.league === "NBA" && rough(r) })) } : null;
}
// 카드용 HTML 함수 (페이지 스크립트에 문자열로 넣음)
export const BM_JS = `function bmHtml(b){if(!b)return"";const sg=x=>(x>0?"+":"")+Math.round(x*100)+"%";return '<div style="margin-top:8px;border-top:1px dashed #e5e7eb;padding-top:8px"><div style="font-size:12px;font-weight:700;color:#b91c1c;margin-bottom:4px">🎰 베트맨 '+b.round+'회차 배당 <span style="font-weight:400;color:#9ca3af">(진한 초록 = 우리 추천 · 연한 점선 = EV +5% 이상)</span></div>'+b.bets.map(x=>'<div style="font-size:12px;color:#374151;margin:6px 0 3px">'+x.t+(x.rough?' <span style="background:#e5e7eb;color:#6b7280;border-radius:5px;padding:0 4px;font-size:10.5px">검증 전</span>':'')+'</div><div style="display:flex;gap:5px">'+x.o.map((o,k)=>{const p=x.p&&x.p[k],e=p!=null?p*o-1:null,pk=x.pk&&x.pk[k];return '<div style="flex:1;text-align:center;border:1px solid '+(pk?'#10b981;background:#ecfdf5':e>0.05?'#a7f3d0;border-style:dashed':'#e5e7eb')+';border-radius:9px;padding:4px 2px"><div style="font-size:11.5px;font-weight:700">'+x.names[k]+'</div><div style="font-size:15px;font-weight:800">'+o.toFixed(2)+'</div>'+(p!=null?'<div style="font-size:10.5px;color:#6b7280">'+Math.round(p*100)+'% · <span style="color:'+(e>0?'#059669':'#dc2626')+'">EV '+sg(e)+'</span></div>':'')+'</div>'}).join("")+'</div>').join("")+'</div>'}`;

// ---------- 🎰 베트맨 메뉴 페이지 ----------
function page() {
  if (!B) return null;
  const A = existsSync("data/analysis.json") ? JSON.parse(readFileSync("data/analysis.json", "utf8")) : {};
  const N = existsSync("data/nba_analysis.json") ? JSON.parse(readFileSync("data/nba_analysis.json", "utf8")) : { upcoming: [] };
  const soc = Object.values(A).flatMap(L => L.upcoming || []);
  const socR = Object.values(A).flatMap(L => (L.results || []).slice(0, 60)).filter(r => r.pred?.p); // 시작·종료 경기 예측
  const nbaR = (N.results || []).filter(r => r.pred?.margin != null).sort((a, b) => b.ts - a.ts).slice(0, 60);
  const games = [];
  for (const r of B.rows) {
    let g = games.find(x => x.home === r.home && x.away === r.away && x.date === r.date);
    if (!g) {
      let m = r.sport === "축구" ? soc.find(x => x.lh && same(x.home, r.home) && same(x.away, r.away)) : r.league === "NBA" ? N.upcoming.find(x => same(x.home, r.home) && same(x.away, r.away)) : null;
      if (!m && r.sport === "축구") { const x = socR.find(x => same(x.home, r.home) && same(x.away, r.away)); if (x) m = { past: 1, p: x.pred.p, fin: `${x.hg}:${x.ag}` }; }
      if (!m && r.league === "NBA") { const x = nbaR.find(x => same(x.home, r.home) && same(x.away, r.away)); if (x) m = { past: 1, margin: x.pred.margin, pH: x.pred.pH, fin: `${x.hs}:${x.as}` }; }
      games.push(g = { ts: Date.parse(`${r.date}T${r.time}:00+09:00`), sport: r.sport, league: r.league, date: r.date, time: r.time, home: r.home, away: r.away, m, rows: [] });
      g.info = !m ? "" : m.past ? (r.sport === "축구" ? `모델 승 ${Math.round(m.p[0] * 100)}% 무 ${Math.round(m.p[1] * 100)}% 패 ${Math.round(m.p[2] * 100)}%` : `모델 홈승 ${Math.round(m.pH * 100)}%`) + (m.fin && !m.fin.includes("null") ? ` · 결과 ${m.fin}` : " · 경기 중") : r.sport === "축구" ? `모델 예상 ${m.score.replace("-", ":")} · 승 ${Math.round(m.p[0] * 100)}% 무 ${Math.round(m.p[1] * 100)}% 패 ${Math.round(m.p[2] * 100)}%`
        : `모델 예상 ${Math.round(m.ph)}:${Math.round(m.pa)} · 홈승 ${Math.round(m.pH * 100)}%` + (m.inj && (m.inj.h.pts + m.inj.a.pts) >= 3 ? ` · 🩹 부상 감점 홈 -${m.inj.h.pts} 원정 -${m.inj.a.pts}` : "");
    }
    g.rows.push({ ...r, p: !g.m ? null : g.m.past && r.sport === "축구" ? (r.type === "승무패" ? r.names.map(n => n.startsWith("승") ? g.m.p[0] : n.startsWith("무") ? g.m.p[1] : n.startsWith("패") ? g.m.p[2] : null) : null) : r.sport === "축구" ? probsSoccer(g.m, r) : probsNba(g.m, r) });
  }
  games.sort((a, b) => a.ts - b.ts); // 시간순 (시작한 경기는 화면에서 아래로)
  const sg = x => (x > 0 ? "+" : "") + Math.round(x * 100) + "%";
  const esc = x => String(x).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const cell = (n, o, p, g, r) => { const e = p != null ? p * o - 1 : null;
    const j = g ? esc(JSON.stringify({ round: B.round, no: r.no, sport: g.sport, league: g.league, date: g.date, time: g.time, home: g.home, away: g.away, type: r.type, line: r.line, pick: n, odd: o })) : "";
    const pk = g ? pickTag(g.home, g.away, r.type, n) : null;
    return `<div class="c${pk ? " hot" : e != null && e > 0.05 ? " ev5" : ""}" data-j="${j}"><b>${pk ? pk + " " : ""}${n}</b><span class="od">${o.toFixed(2)}</span>${p != null ? `<small>${Math.round(p * 100)}% · <em class="${e > 0 ? "pos" : "neg"}">EV ${sg(e)}</em></small>` : ""}</div>`; };
  const card = g => `<div class="g" data-s="${g.sport}" data-t="${g.ts}"><div class="hd"><span>${g.sport === "축구" ? "⚽" : "🏀"} ${g.league}</span><span>${g.date.slice(5).replace("-", "/")} ${g.time}</span></div>
<div class="vs">${g.home} <i>vs</i> ${g.away}</div><div class="md${g.m ? "" : " no"}">${g.m ? g.info : g.ts < Date.now() ? "경기 시작됨 · 모델 예측은 시작 전까지만 표시" : "우리 모델 없음 · 배당만 표시"}</div>`
    + g.rows.map(r => `<div class="bt"><div class="bn">${r.no}번 · ${tname(r)}${g.m && rough(r) ? ' <span class="rough">검증 전</span>' : ""}</div><div class="cs">${r.o.map((o, k) => cell(r.names[k], o, r.p?.[k], g, r)).join("")}</div></div>`).join("") + "</div>";
  const cnt = s => games.filter(g => g.sport === s).length;
  const cat = r => r.type.includes("승5패") ? "w5" : r.type.includes("핸디") ? "hc" : r.type.includes("언더") ? "ou" : /SUM|홀|짝/.test(r.type) ? "sum" : "wl";
  const CATS = [["wl", "승무패·승패"], ["w5", "승5패"], ["hc", "핸디캡"], ["ou", "언더오버"], ["sum", "SUM 홀짝"]];
  const all = games.flatMap(g => g.rows.map(r => ({ g, r }))).sort((a, b) => +a.r.no - +b.r.no);
  const line = ({ g, r }) => `<div class="ln" data-c="${cat(r)}" data-t="${g.ts}"><div class="lh"><span class="no">${r.no}</span> <b>${g.home}</b> <i>vs</i> <b>${g.away}</b><span class="lt">${g.sport === "축구" ? "⚽" : "🏀"} ${g.league} · ${g.date.slice(5).replace("-", "/")} ${g.time} · ${tname(r)}${g.m && rough(r) ? ' <span class="rough">검증 전</span>' : ""}</span></div><div class="cs">${r.o.map((o, k) => cell(r.names[k], o, r.p?.[k], g, r)).join("")}</div></div>`;
  const TOTO = totoHtml();
  const byNo = `<div class="tabs ct">${[["", "전체 " + all.length], ...CATS.map(([k, n]) => [k, n + " " + all.filter(x => cat(x.r) === k).length])].filter(([k, n]) => !k || !n.endsWith(" 0")).map(([k, n], i) => `<button class="${i ? "" : "on"}" data-c="${k}">${n}</button>`).join("")}</div><div id="N">${all.map(line).join("")}</div>`;
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>🎰 베트맨</title>
<style>body{margin:0;background:#f3f4f6;font:14px -apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;color:#111827}.w0{max-width:760px;margin:auto;padding:14px}h1{font-size:20px;margin:6px 0 8px}
.note{background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:10px 12px;font-size:12.5px;color:#92400e;line-height:1.55}
.tabs{display:flex;gap:6px;margin:12px 0 4px}.tabs button{border:1px solid #e5e7eb;background:#fff;border-radius:999px;padding:8px 14px;font-weight:700;font-size:13.5px}.tabs button.on{background:#111827;color:#fff;border-color:#111827}
.g{background:#fff;border-radius:14px;padding:12px;margin:10px 0;box-shadow:0 1px 3px #0001}.hd{display:flex;justify-content:space-between;font-size:12px;color:#6b7280}.vs{font-weight:800;font-size:17px;margin:6px 0 2px}.bn{font-weight:400}.vs i{font-style:normal;color:#9ca3af;font-weight:400;font-size:13px;margin:0 4px}
.md{font-size:12px;color:#2563eb;margin-bottom:4px}.md.no{color:#9ca3af}.bt{border-top:1px solid #f1f5f9;padding:8px 0 2px}.bn{font-size:12.5px;color:#374151;margin-bottom:5px}.no{display:inline-block;min-width:22px;text-align:center;background:#b91c1c;color:#fff;border-radius:6px;font-weight:800;font-size:11.5px;padding:1px 4px;margin-right:2px}
.cs{display:flex;gap:6px}.gh{font-size:12.5px;color:#6b7280}.nm{font-weight:800}.c{flex:1;border:1px solid #e5e7eb;border-radius:10px;padding:6px 3px;text-align:center;display:flex;flex-direction:column;gap:1px}.c b{font-size:12px}.c .od{font-size:16px;font-weight:800}.c small{font-size:10.5px;color:#6b7280}.c em{font-style:normal}
.tabs{flex-wrap:wrap}.vw button{flex:1}.ln{background:#fff;border-radius:12px;padding:10px;margin:8px 0;box-shadow:0 1px 3px #0001}.lh{font-size:14px;margin-bottom:6px;line-height:1.4}.lh i{font-style:normal;color:#9ca3af;font-size:12px}.lt{display:block;font-size:11.5px;color:#6b7280}.c[data-j]{cursor:pointer}.c.sel{outline:3px solid #2563eb;outline-offset:-1px;background:#eff6ff!important}#slip{position:fixed;left:8px;right:8px;bottom:calc(74px + env(safe-area-inset-bottom));z-index:45;background:#111827;color:#fff;border-radius:14px;padding:10px 12px;box-shadow:0 6px 20px #0005}.si{font-size:13px;margin-bottom:8px}.si select{border-radius:6px;padding:2px}.sbt{display:flex;gap:6px}.sbt button{flex:1;border:0;border-radius:10px;padding:10px 4px;font-weight:700;background:#10b981;color:#fff}.sbt button:nth-child(2){background:#2563eb}.sbt button:nth-child(2):disabled{opacity:.4}.sbt button:last-child{flex:none;width:42px;background:#374151}.c.hot{border-color:#10b981;background:#ecfdf5}.past{opacity:.5}.past .vs::after,.past .lh b:last-of-type::after{content:" · 시작됨";font-size:11px;color:#9ca3af;font-weight:400}.c.ev5{border:1px dashed #6ee7b7}.pos{color:#059669;font-weight:700}.neg{color:#dc2626}.rough{background:#e5e7eb;color:#6b7280;border-radius:6px;padding:0 5px;font-size:10.5px}</style></head><body><div class="w0">
<h1>🎰 베트맨 프로토 승부식 ${B.round}회차</h1><a href="?p=my" style="display:block;text-align:center;margin:0 0 10px;padding:11px;border-radius:12px;background:#111827;color:#fff;font-weight:700;text-decoration:none">📝 내 추천 보기</a>
<div class="note">베트맨 화면에서 <b>한 번 읽어 온</b> 배당이에요 (자동 갱신 아님). 빨간 숫자는 베트맨 경기 번호예요.<br>
• <b>칸을 누르면 선택</b> → 아래 바에서 단일 또는 조합으로 <b>내 추천</b>에 저장해요.<br>• 칸마다 베트맨 배당 · 우리 모델 확률 · EV(확률×배당−1). 진한 초록 = 우리 추천(⭐·🔥·💰·🤝)과 같은 선택, 연한 점선 테두리 = EV +5% 이상(참고만, 검증상 손해 구간 많음).<br>
• 과거 검증에서 핸디캡·언더오버는 베트맨 기준 손해였어요. 승5패·홀짝은 검증 전이에요. 참고용으로 보세요.</div>
<div class="tabs vw"><button class="on" data-v="G">🏟 경기별</button><button data-v="N">🔢 번호순·유형별</button>${TOTO ? '<button data-v="T">🎫 토토 승무패·승5패</button>' : ""}</div>
<div id="VN" style="display:none">${byNo}</div><div id="VT" style="display:none">${TOTO}</div><div id="VG"><div class="tabs sp"><button class="on" data-f="">전체 ${games.length}</button><button data-f="축구">⚽ 축구 ${cnt("축구")}</button><button data-f="농구">🏀 농구 ${cnt("농구")}</button></div>
<div id="L">${games.map(card).join("")}</div></div><div style="height:20px"></div></div>
<div id="slip" style="display:none"><div class="si">선택 <b id="sn">0</b>개 · 배당곱 <b id="so">1.00</b> · <select id="stk"><option value="5000">5천원</option><option value="10000" selected>1만원</option><option value="50000">5만원</option><option value="100000">10만원</option></select></div><div class="sbt"><button onclick="save('single')">📝 단일로 저장</button><button id="bc" onclick="save('combo')">🎯 조합으로 저장</button><button onclick="SEL.clear();upd()">✕</button></div></div><script>const on=(sel,b)=>document.querySelectorAll(sel+" button").forEach(x=>x.classList.toggle("on",x===b));
document.querySelectorAll(".vw button").forEach(b=>b.onclick=()=>{on(".vw",b);VN.style.display=b.dataset.v==="N"?"":"none";VG.style.display=b.dataset.v==="G"?"":"none";if(window.VT)VT.style.display=b.dataset.v==="T"?"":"none"});
document.querySelectorAll(".ct button").forEach(b=>b.onclick=()=>{on(".ct",b);document.querySelectorAll(".ln").forEach(l=>l.style.display=!b.dataset.c||l.dataset.c===b.dataset.c?"":"none")});
document.querySelectorAll(".sp button").forEach(b=>b.onclick=()=>{on(".sp",b);document.querySelectorAll(".g").forEach(g=>g.style.display=!b.dataset.f||g.dataset.s===b.dataset.f?"":"none")});
const SEL=new Map(),bar=document.getElementById("slip");
function upd(){const L=[...SEL.values()];bar.style.display=L.length?"":"none";document.getElementById("sn").textContent=L.length;document.getElementById("so").textContent=L.reduce((a,l)=>a*l.odd,1).toFixed(2);document.getElementById("bc").disabled=L.length<2||new Set(L.map(l=>l.home+l.away)).size<L.length;
document.querySelectorAll(".c[data-j]").forEach(c=>c.classList.toggle("sel",SEL.has(c.dataset.k)))}
document.querySelectorAll(".c[data-j]").forEach(c=>{const l=JSON.parse(c.dataset.j);c.dataset.k=l.no+"|"+l.pick;c.onclick=()=>{const k=c.dataset.k;if(SEL.has(k))SEL.delete(k);else{for(const [kk,v] of SEL)if(v.no===l.no)SEL.delete(kk);SEL.set(k,l)}upd()}});
function save(mode){const st=+document.getElementById("stk").value||10000;fetch("?p=my&a=add",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode,stake:st,legs:[...SEL.values()]})}).then(r=>r.json()).then(j=>{if(j.ok){alert((mode==="combo"?"내 조합":"단일 "+j.n+"개")+" 저장했어요");SEL.clear();upd()}else alert("저장 실패: "+(j.err||""))}).catch(()=>alert("저장 실패"))}
// 시작한 경기: 아래로 내리고 흐리게 (회차 안에서만, 새 회차가 오면 이전 회차는 안 보임)
(function(){const now=Date.now(),P=new Set();document.querySelectorAll("[data-t]").forEach(e=>P.add(e.parentNode));P.forEach(p=>{const k=[...p.children].filter(e=>e.dataset.t);const past=k.filter(e=>+e.dataset.t<now);past.forEach(e=>{e.classList.add("past");p.appendChild(e)})})})();
</script></body></html>`;
}
if (process.argv[1] && process.argv[1].endsWith("betman.mjs")) {
  const h = page();
  if (h) { writeFileSync("betman.html", h); console.log(`베트맨 ${B.round}회차 페이지: ${B.rows.length}개 항목`); } else console.log("베트맨 회차 파일 없음");
}
