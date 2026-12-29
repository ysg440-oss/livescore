// 베트맨 토토 (축구 승무패 G011 · 농구 승5패 G027): 14경기 투표율 vs 우리 모델 확률
// 사용자 요청(12/25). 데이터: data/toto_G011.txt, data/toto_G027.txt (fetch_betman.mjs가 화면 글자를 저장)
// 첫 줄 "ROUND <번호>", 나머지는 게임 목록 행 글자
import { readFileSync, existsSync } from "node:fs";

const Phi = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
const ALIAS = [["로케", "로키"], ["너게", "너기"], ["브라이턴", "브라이튼"], ["왓포드", "왓퍼드"], ["노팅엄", "노팅엄"]];
const clean = s => ALIAS.reduce((t, [a, b]) => t.replace(a, b), String(s)).replace(/\s/g, "");
// 약칭(카디프C, 맨체스U)의 글자가 순서대로 전체 이름에 들어 있는지
function sub(a, f) { let i = 0; for (const ch of f) if (ch === a[i]) i++; return i === a.length; }
function abbrOk(ab, full) {
  let a = clean(ab), f = clean(full);
  const tail = a.match(/([가-힣])([A-Z])$/); // 카디프C, 맨체스U → 끝 영문 한 글자 떼고, 맨체스터처럼 둘 다 있으면 U=유나이티드 C=시티로 구분
  if (tail) { a = a.slice(0, -1); if (/맨체스/.test(a)) { const T = { U: "유나이티드", C: "시티" }[tail[2]]; if (T && !f.includes(T)) return false; } }
  return sub(a, f) || sub(f, a); // 더비카운 ↔ 더비 처럼 우리 이름이 더 짧은 경우도
}

export function parseToto(raw) {
  const lines = raw.split(/\r?\n/);
  const round = (lines[0].match(/ROUND (\d+)/) || [])[1] || "";
  const games = [];
  for (const L of lines) {
    const m = L.match(/^(\d+)경기(\d{2})\.(\d{2})\.(\d{2}) \((.)\) (\d{2}:\d{2}) 경기장.*?투표율([\d.]+)%\(([\d,]+)\)투표율([\d.]+)%\(([\d,]+)\)투표율([\d.]+)%\(([\d,]+)\).*?\1경기 (.+?) : (.+?) 상세정보/);
    if (!m) continue;
    games.push({ no: +m[1], date: `20${m[2]}-${m[3]}-${m[4]}`, dow: m[5], time: m[6], vote: [+m[7], +m[9], +m[11]].map(x => x / 100), home: m[13].trim(), away: m[14].trim() });
  }
  return { round, games };
}

function load(g) {
  const f = `data/toto_${g}.txt`;
  return existsSync(f) ? parseToto(readFileSync(f, "utf8")) : null;
}

export function totoHtml() {
  const S = load("G011"), N = load("G027"), SP = load("G011_prev"), NP = load("G027_prev"); // _prev = 바로 이전 회차 (결과 확인용)
  if (!S && !N) return "";
  const A = existsSync("data/analysis.json") ? JSON.parse(readFileSync("data/analysis.json", "utf8")) : {};
  const soc = Object.values(A).flatMap(L => [...(L.upcoming || []).filter(m => m.p), ...(L.results || []).filter(r => r.pred?.p).slice(0, 80).map(r => ({ home: r.home, away: r.away, p: r.pred.p, fin: `${r.hg}:${r.ag}` }))]); // 경기 시작 후에도 예측 유지
  const NJ = existsSync("data/nba_analysis.json") ? JSON.parse(readFileSync("data/nba_analysis.json", "utf8")) : {};
  const NB = [...(NJ.upcoming || []), ...(NJ.results || []).filter(r => r.pred?.margin != null).sort((a, b) => b.ts - a.ts).slice(0, 150).map(r => ({ home: r.home, away: r.away, margin: r.pred.margin, fin: `${r.hs}:${r.as}` }))];
  const find = (L, g) => L.find(m => abbrOk(g.home, m.home) && abbrOk(g.away, m.away));
  const pct = x => Math.round(x * 100) + "%";

  const block = (T, kind) => {
    if (!T || !T.games.length) return "";
    const names = kind === "s" ? ["승", "무", "패"] : ["승", "5", "패"];
    let ticket = [], dbl = 0;
    // 축구: 무승부 확률 높은 3경기는 무 포함 (실제로 14경기 중 3~4경기가 무승부인데 1위만 고르면 무가 거의 안 나옴)
    const pOf = g => { const m = kind === "s" ? find(soc, g) : null; return m ? m.p : null; };
    const drawSet = new Set(kind === "s" ? T.games.filter(g => pOf(g) && pOf(g)[1] >= 0.25).sort((a, b) => pOf(b)[1] - pOf(a)[1]).slice(0, 3).map(g => g.no) : []);
    const hits = [];
    const cards = T.games.map(g => {
      const m = find(kind === "s" ? soc : NB, g);
      let p = null, full = "";
      if (m && kind === "s") { p = m.p; full = `${m.home} vs ${m.away}` + (m.fin ? ` · 결과 ${m.fin}` : ""); }
      if (m && kind === "n") { const mg = m.margin, w = 1 - Phi((5.5 - mg) / 12.5), l = Phi((-5.5 - mg) / 12.5); p = [w, 1 - w - l, l]; full = `${m.home} vs ${m.away}` + (m.fin ? ` · 결과 ${m.fin}` : ""); }
      const base = p || g.vote;
      const ord = [0, 1, 2].sort((a, b) => base[b] - base[a]);
      const dr = drawSet.has(g.no);
      const two = dr || (p && base[ord[0]] - base[ord[1]] < 0.12); // 1·2위 확률이 비슷하면 복수 표기
      const pick = dr ? (ord[0] === 1 ? [1, ord[1]] : [ord[0], 1]) : two ? [ord[0], ord[1]] : [ord[0]];
      if (two) dbl++;
      hits.push(null);
      ticket.push(`${g.no}:${pick.map(i => names[i]).join("")}`);
      // 결과: 축구 승/무/패, 승5패는 5점 차 이내 = 5
      let res = null;
      if (m?.fin && !m.fin.includes("null")) { const [h, a] = m.fin.split(":").map(Number), df = h - a; res = kind === "s" ? (df > 0 ? 0 : df === 0 ? 1 : 2) : (df > 5 ? 0 : df < -5 ? 2 : 1); }
      const cells = names.map((n, i) => {
        const d = p ? p[i] - g.vote[i] : null, val = d != null && d >= 0.08 && p[i] >= 0.25;
        return `<div class="c${pick.includes(i) ? " sel" : ""}${val ? " hot" : ""}" style="cursor:default"><div class="nm">${n}${res === i ? ' <span style="background:#111827;color:#fff;border-radius:5px;padding:0 5px;font-size:10.5px">결과</span>' : ""}</div><div style="font-size:12px;color:#6b7280">투표 <b style="color:#111827">${pct(g.vote[i])}</b></div>${p ? `<div style="font-size:12px">모델 <b>${pct(p[i])}</b> <span class="${d > 0 ? "pos" : "neg"}">${d > 0 ? "+" : ""}${Math.round(d * 100)}</span></div>` : ""}${val ? `<div style="font-size:10.5px;color:#059669;font-weight:700">💎 가치</div>` : ""}</div>`;
      }).join("");
      return `<div class="g"><div class="gh"><b style="color:#b91c1c">${g.no}경기</b>${(hits[hits.length - 1] = res == null ? null : pick.includes(res), "")}${res == null ? "" : pick.includes(res) ? ' <b style="color:#059669">✅ 적중</b>' : ' <b style="color:#dc2626">❌ 실패</b>'} · ${g.date.slice(5).replace("-", "/")}(${g.dow}) ${g.time}</div><div class="vs">${g.home} <i>vs</i> ${g.away}</div><div class="md${p ? "" : " no"}">${p ? full + (dr ? " · 🤝 무 포함 추천" : two ? " · ⚖ 복수 추천" : "") : "우리 모델 없음 · 투표율만 표시"}</div><div class="cs">${cells}</div></div>`;
    }).join("");
    const cnt = 2 ** dbl, done = T.games.filter((g, i) => hits[i] != null), hit = done.filter(g => hits[T.games.indexOf(g)]).length;
    return `<h2 style="font-size:17px;margin:18px 0 6px">${kind === "s" ? "⚽ 축구토토 승무패" : "🏀 농구토토 승5패"} ${T.round}회차${done.length ? ` <span style="font-size:13px;color:#6b7280">· 결과 ${done.length}경기 중 <b style="color:#059669">${hit}적중</b></span>` : ""}</h2>
<div class="note" style="margin-bottom:8px"><b>추천 표기</b> (파란 칸): ${ticket.join(" · ")}<br>복수 ${dbl}경기 → ${cnt}조합 · ${(cnt * 1000).toLocaleString()}원 (1조합 1,000원)</div>${cards}`;
  };
  return `<div class="note">• 토토는 <b>배당이 미리 정해지지 않고</b>, 맞힌 사람끼리 상금을 나눠요. 그래서 <b>남들이 덜 고른(투표율 낮은) 결과를 맞히면 상금이 커져요.</b><br>
• 칸마다 <b>투표율</b>(다른 사람들이 고른 비율)과 <b>우리 모델 확률</b>, 그 차이(%p)를 보여줘요. 모델이 투표보다 8%p 이상 높으면 💎 가치.<br>
• 파란 칸 = 모델 1위. 1·2위 차이가 12%p 안쪽이면 두 개(복수) 추천. 축구는 무승부 확률이 높은 3경기에 🤝 무를 같이 추천해요 (실제로 14경기 중 3~4경기가 무승부). 모델 없는 경기(KBL 등)는 투표 1위.<br>
• 농구 "5" = 5점 차 이내. 승5패 확률은 아직 과거 검증 전이에요. 토토는 환급률이 낮아(발매액의 약 50%) 장기적으로는 손해 게임이에요. 참고용으로 보세요.</div>${block(S, "s")}${block(N, "n")}${[[SP, "s"], [NP, "n"]].filter(([T]) => T && T.games.length).map(([T, k]) => `<details style="margin-top:14px"><summary style="cursor:pointer;font-weight:700;padding:10px;background:#fff;border-radius:10px">📂 이전 회차 · ${k === "s" ? "축구 승무패" : "농구 승5패"} ${T.round}회차 결과 보기</summary>${block(T, k)}</details>`).join("")}`;
}
