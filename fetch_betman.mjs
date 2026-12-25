// 베트맨 프로토 승부식 최신 회차 배당 읽기 (노트북의 Aside 브라우저 · 읽기 전용 · 로그인/구매 안 함)
// 사용자 요청(12/25): 매일 오후 5시에 베트맨 배당 불러오기 → 작업 스케줄러 "livescore 베트맨 17시"
// 흐름: Aside REPL로 게임 목록 화면 글자 읽기(에이전트 크레딧 안 씀) → data/betman_<회차>.csv → 사이트 갱신 → GitHub에 올림(19:00 자동 실행에 반영)
import { execFileSync, spawnSync } from "node:child_process";
import { writeFileSync, appendFileSync } from "node:fs";
import { parseBetman } from "./betman_parse.mjs";

const log = s => { console.log(s); appendFileSync("data/betman_fetch.log", `[${new Date().toLocaleString("ko-KR")}] ${s}\n`); };
const URL0 = "https://www.betman.co.kr/main/mainPage/gamebuy/gameSlip.do?gmId=G101";
const code = (url, withRows) => `await openOrAttachTab('${url}'); await sleep(8000);
const sn = await snapshot(page, { interactive: true });
console.log('@@SEL@@ ' + ((sn.tree.match(/프로토 승부식 \\d+회차/) || [''])[0]));
${withRows ? `const rs = page.getByRole('row'); const n = await rs.count(); const a = [];
for (let i = 0; i < n; i++) a.push((await rs.nth(i).textContent() || '').replace(/\\s+/g, ' ').trim());
console.log('@@ROWS@@'); console.log(a.join('\\n'));` : ""}`;
const repl = js => { const r = spawnSync("aside", ["repl", "--agent", "claude-code", "--title", "베트맨 배당 읽기 (매일 17시)", js], { encoding: "utf8", maxBuffer: 64 << 20, timeout: 5 * 60e3, windowsHide: true }); if (r.error) throw r.error; return (r.stdout || "") + "\n" + (r.stderr || ""); };

let round, out;
try {
  // 1) 지금 판매 중인 회차 번호
  const o1 = repl(code(URL0, false));
  round = (o1.match(/@@SEL@@ 프로토 승부식 (\d+)회차/) || [])[1];
  if (!round) { writeFileSync("data/betman_fetch_last.txt", o1); throw new Error("회차 번호를 못 찾음"); }
  // 2) 그 회차 게임 목록
  out = repl(code(`${URL0}&gmTs=26${String(round).padStart(4, "0")}`, true));
} catch (e) { log("Aside 읽기 실패: " + String(e.message || e).slice(0, 300)); process.exit(1); }

const raw = out.split("@@ROWS@@")[1] || "";
const rows = parseBetman(raw);
if (rows.length < 5) { log(`결과를 못 읽음 (${round}회차, ${rows.length}개)`); writeFileSync("data/betman_fetch_last.txt", out.slice(-20000)); process.exit(1); }
writeFileSync(`data/betman_${round}.csv`, ["no,sport,league,date,time,home,away,type,line,odd1,odd2,odd3,name1,name2,name3", ...rows.map(r => r.join(","))].join("\n") + "\n");
log(`${round}회차 ${rows.length}개 항목 저장`);

// 사이트 갱신 + GitHub 반영
const run = (cmd, args) => { try { execFileSync(cmd, args, { stdio: "inherit" }); return true; } catch { log(`${cmd} ${args[0]} 실패`); return false; } };
for (const s of ["build.mjs", "nba.mjs", "betman.mjs", "publish.mjs"]) run(process.execPath, [s]);
if (!process.env.NOGIT) {
  run("git", ["add", "-A"]);
  run("git", ["commit", "-qm", `베트맨 ${round}회차 배당`]);
  if (run("git", ["pull", "-q", "--rebase"])) run("git", ["push", "-q"]);
}
