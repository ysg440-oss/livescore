// 베트맨 프로토 승부식 최신 회차 배당 읽기 (노트북의 Aside 브라우저 · 읽기 전용 · 로그인/구매 안 함)
// 사용자 요청(12/25): 매일 오후 5시에 베트맨 배당 불러오기 → 작업 스케줄러 "livescore 베트맨 17시"
// 토토(축구 승무패·농구 승5패) 투표율도 함께 읽음 → data/toto_G011.txt, data/toto_G027.txt
// 흐름: Aside REPL로 게임 목록 화면 글자 읽기(에이전트 크레딧 안 씀) → data/betman_<회차>.csv → 사이트 갱신 → GitHub에 올림(19:00 자동 실행에 반영)
import { execFileSync, spawnSync, spawn } from "node:child_process";
import { writeFileSync, appendFileSync, existsSync, readFileSync } from "node:fs";
import { parseBetman } from "./betman_parse.mjs";
import { parseToto } from "./toto.mjs";

const log = s => { console.log(s); appendFileSync("data/betman_fetch.log", `[${new Date().toLocaleString("ko-KR")}] ${s}\n`); };
const URL0 = "https://www.betman.co.kr/main/mainPage/gamebuy/gameSlip.do?gmId=G101";
const YY = String(new Date().getFullYear()).slice(2);
const code = (url, withRows) => `await openOrAttachTab('${url}'); await sleep(8000);
const sn = await snapshot(page, { interactive: true });
console.log('@@SEL@@ ' + ((sn.tree.match(/프로토 승부식 \\d+회차/) || [''])[0]));
console.log('@@TOTO@@ ' + ((sn.tree.match(/축구 승무패 \\d+회차/) || [''])[0]) + ' / ' + ((sn.tree.match(/농구 승5패 \\d+회차/) || [''])[0]));
${withRows ? `const rs = page.getByRole('row'); const n = await rs.count(); const a = [];
for (let i = 0; i < n; i++) a.push((await rs.nth(i).textContent() || '').replace(/\\s+/g, ' ').trim());
console.log('@@ROWS@@'); console.log(a.join('\\n'));` : ""}`;
const repl = js => { const r = spawnSync("aside", ["repl", "--agent", "claude-code", "--title", "베트맨 배당 읽기 (매일 17시)", js], { encoding: "utf8", maxBuffer: 64 << 20, timeout: 5 * 60e3, windowsHide: true }); if (r.error) throw r.error; return (r.stdout || "") + "\n" + (r.stderr || ""); };

let round, out;
try {
  // 1) 지금 판매 중인 회차 번호
  const U1 = "https://www.betman.co.kr/main/mainPage/gamebuy/gameSlip.do?frameType=typeA&gmId=G011";
  let o1 = repl(code(U1, false));
  if (/no normal browser window|not running|ECONNREFUSED|could not connect/i.test(o1)) { // Aside 창이 닫혀 있으면 직접 열고 다시 시도
    log("Aside 창이 없어서 새로 엶");
    spawn("C:\\Program Files\\Aside\\Application\\Aside.exe", ["--profile-directory=Profile 0"], { detached: true, stdio: "ignore" }).unref();
    await new Promise(r => setTimeout(r, 25000));
    o1 = repl(code(U1, false));
  } // 이 화면 위쪽에 판매 중 회차(승부식·승무패·승5패) 링크가 다 있음
  round = (o1.match(/@@SEL@@ 프로토 승부식 (\d+)회차/) || [])[1];
  if (!round) { writeFileSync("data/betman_fetch_last.txt", o1); throw new Error("회차 번호를 못 찾음"); }
  // 토토(축구 승무패 G011 · 농구 승5패 G027): 실패해도 승부식은 계속
  for (const [g, re] of [["G011", /축구 승무패 (\d+)회차/], ["G027", /농구 승5패 (\d+)회차/]]) {
    const tr = (o1.match(re) || [])[1];
    if (!tr) { log(`${g} 토토 회차 없음`); continue; }
    try {
      const ot = repl(code(`https://www.betman.co.kr/main/mainPage/gamebuy/gameSlip.do?frameType=typeA&gmId=${g}&gmTs=${YY}${String(tr).padStart(4, "0")}`, true));
      const body = ot.split("@@ROWS@@")[1] || "";
      const n = parseToto("ROUND " + tr + "\n" + body).games.length;
      if (n >= 5) { const cur = `data/toto_${g}.txt`; if (existsSync(cur)) { const old = readFileSync(cur, "utf8"); if (!old.startsWith("ROUND " + tr + "\n")) writeFileSync(`data/toto_${g}_prev.txt`, old); } writeFileSync(`data/toto_${g}.txt`, "ROUND " + tr + "\n" + body.trim() + "\n"); log(`${g} 토토 ${tr}회차 ${n}경기 저장`); } else log(`${g} 토토 ${tr}회차 읽기 실패`);
    } catch (e) { log(`${g} 토토 실패: ` + String(e.message || e).slice(0, 200)); }
  }
  // 2) 그 회차 게임 목록
  out = repl(code(`${URL0}&gmTs=${YY}${String(round).padStart(4, "0")}`, true));
} catch (e) { log("Aside 읽기 실패: " + String(e.message || e).slice(0, 300)); process.exit(1); }

const raw = out.split("@@ROWS@@")[1] || "";
const rows = parseBetman(raw);
if (rows.length < 5) { log(`결과를 못 읽음 (${round}회차, ${rows.length}개)`); writeFileSync("data/betman_fetch_last.txt", out.slice(-20000)); process.exit(1); }
writeFileSync(`data/betman_${round}.csv`, ["no,sport,league,date,time,home,away,type,line,odd1,odd2,odd3,name1,name2,name3", ...rows.map(r => r.join(","))].join("\n") + "\n");
log(`${round}회차 ${rows.length}개 항목 저장`);

// GitHub 반영 + 사이트 갱신: 읽어 온 파일만 커밋 → 생성 파일은 버리고 최신 받기 → 최신 데이터로 다시 만들어 올림
const run = (cmd, args) => { try { execFileSync(cmd, args, { stdio: "inherit" }); return true; } catch { log(`${cmd} ${args[0]} 실패`); return false; } };
if (!process.env.NOGIT) {
  const mine = [`data/betman_${round}.csv`, "data/toto_G011.txt", "data/toto_G027.txt", "data/toto_G011_prev.txt", "data/toto_G027_prev.txt"].filter(f => existsSync(f));
  run("git", ["add", ...mine]);
  run("git", ["commit", "-qm", `베트맨 ${round}회차 배당`]);
  run("git", ["checkout", "--", "data", "index.html", "nba.html", "betman.html"]); // 자동 생성 파일 (GitHub 쪽이 최신)
  if (run("git", ["pull", "-q", "--rebase", "--autostash"])) run("git", ["push", "-q"]);
  else run("git", ["rebase", "--abort"]); // 꼬인 상태로 두지 않음
}
for (const s of ["build.mjs", "nba.mjs", "betman.mjs", "publish.mjs"]) run(process.execPath, [s]);
if (!process.env.NOGIT) run("git", ["checkout", "--", "data", "index.html", "nba.html", "betman.html"]);
