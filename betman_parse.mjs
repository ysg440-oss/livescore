// 베트맨 게임 목록 화면 글자(행마다 한 줄) → data/betman_<회차>.csv 형식으로 변환
// 사용: node betman_parse.mjs <raw.txt> <회차>
import { readFileSync, writeFileSync } from "node:fs";

export function parseBetman(raw, now = new Date()) {
  const lines = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const out = [];
  let head = null;
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const L0 of lines) {
    const hm = L0.match(/^(\d{1,2})\.(\d{1,2}) \(.\)(\d{2}:\d{2})(축구|농구|배구|야구)(.*?)vs(.*?) 연관게임/);
    if (hm) { head = { mo: +hm[1], d: +hm[2], time: hm[3], sport: hm[4], away: hm[6].trim() }; continue; }
    if (!head || !/\d+조합/.test(L0)) continue;
    const L = L0.replace(/배당률 (상승|하락|변동)|긴급 공지닫기|사전조건 변경|VS 상세보기 새창 열림|발매 ?전|발매중지|결과|적중/g, " ").replace(/\s+/g, " ");
    const away = head.away, A = esc(away);
    // 홈팀: 두 번째 선택지 앞 (배당 숫자 뒤 ~ " vs 원정")
    const hm2 = L.match(new RegExp(`(?:승|무|패|5|언더|오버|홀|짝) ?\\d+\\.\\d\\d ?(.+?) vs ${A}`));
    const home = hm2 ? hm2[1].trim() : null;
    if (!home) continue;
    const lm = L.match(new RegExp(`^(.*?) ${esc(home)} vs ${A}`));
    const league = lm ? lm[1].trim() : "";
    const y = head.mo < now.getMonth() + 1 - 6 ? now.getFullYear() + 1 : now.getFullYear();
    const date = `${y}-${String(head.mo).padStart(2, "0")}-${String(head.d).padStart(2, "0")}`;
    const segs = L.split(/(?=\b\d{1,3}조합)/).slice(1);
    for (const s of segs) {
      const m = s.match(/^(\d{1,3})조합(?: · 한경기)?\s*(축구|농구|배구|야구)\s*(승무패|승5패|승패|소수핸디캡|세트핸디캡|핸디캡|언더오버|SUM)\s*((?:H|U\/O)\s*[+-]?\d+(?:\.\d+)?)?/);
      if (!m) continue;
      const P = new RegExp(`${esc(home)} vs ${A} ?(승|무|패|5|언더|오버|홀|짝) ?(\\d+\\.\\d\\d)`, "g");
      const os = [...s.matchAll(P)].map(x => [x[1], x[2]]);
      const o = [0, 1, 2].map(i => os[i] ? os[i][1] : ""), n = [0, 1, 2].map(i => os[i] ? os[i][0] : "");
      out.push([m[1], head.sport, league, date, head.time, home, away, m[3], (m[4] || "").replace(/\s+/g, " "), ...o, ...n]);
    }
  }
  return out;
}

if (process.argv[1] && process.argv[1].endsWith("betman_parse.mjs")) {
  const [raw, round] = process.argv.slice(2);
  const rows = parseBetman(readFileSync(raw, "utf8"));
  writeFileSync(`data/betman_${round}.csv`, ["no,sport,league,date,time,home,away,type,line,odd1,odd2,odd3,name1,name2,name3", ...rows.map(r => r.join(","))].join("\n") + "\n");
  console.log(`${round}회차 ${rows.length}개 항목`);
}
