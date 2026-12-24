// 카페24 업로드 + DB 저장: node publish.mjs
// 1) server/*.php, 설정(_config.php), 페이지 틀(tpl/*.html)을 FTP로 live/ 에 올림
// 2) 분석 데이터·추천 기록·경기 결과를 api.php 로 보내 MySQL에 저장
// 3) 휴대폰 페이지(live/index.php)는 비밀번호 확인 후 DB에서 읽어서 보여줌
// 접속 정보: livescore/.env (CAFE24_HOST/USER/PASS, VIEW_PASS, DB_NAME/USER/PASS, API_TOKEN)
// 주식(jusik/) 폴더는 건드리지 않음
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, mkdirSync, unlinkSync } from "node:fs";
import { randomBytes, pbkdf2Sync, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REMOTE = "live";

// ---------- .env ----------
// 노트북: .env 파일 / GitHub Actions: 저장소 Secrets(환경변수)
const env = existsSync(".env") ? Object.fromEntries(readFileSync(".env", "utf8").split(/\r?\n/)
  .map(l => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map(m => [m[1], m[2].replace(/^["']|["']$/g, "")])) : { ...process.env };
const need = ["CAFE24_HOST", "CAFE24_USER", "CAFE24_PASS", "VIEW_PASS", "DB_NAME", "DB_USER", "DB_PASS", "API_TOKEN"];
const missing = need.filter(k => !env[k]);
if (missing.length) { console.log(`[카페24] .env에 ${missing.join(", ")} 값이 비어 있어서 건너뜁니다.`); process.exit(0); }
const host = env.CAFE24_HOST, base = `https://${host}/${REMOTE}/`;

// ---------- 서버 설정 파일 (_config.php) ----------
// DB_NAME에 서버 주소(localhost 등)를 넣은 경우: 카페24는 DB 이름 = DB 아이디
const looksHost = /^(localhost|127\.0\.0\.1)$|\./.test(env.DB_NAME);
const dbHost = looksHost ? env.DB_NAME : "localhost", dbName = looksHost ? env.DB_USER : env.DB_NAME;
if (looksHost) console.log(`[DB] DB_NAME이 서버 주소처럼 보여서, DB 이름은 DB_USER 값으로 씁니다.`);
const php = s => "'" + String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
const salt = createHash("sha256").update("lv-salt|" + env.API_TOKEN).digest("hex").slice(0, 32), iter = 200000; // 고정: 업로드해도 로그인 유지 (비밀번호 바뀌면 자동 로그아웃)
const viewKey = pbkdf2Sync(env.VIEW_PASS, salt, iter, 32, "sha512").toString("hex"); // PHP hash_pbkdf2('sha512',...,64) 와 같은 값
const config = `<?php
// 자동 생성 파일 (publish.mjs). 직접 고치지 마세요.
define('DB_HOST', ${php(dbHost)});
define('DB_NAME', ${php(dbName)});
define('DB_USER', ${php(env.DB_USER)});
define('DB_PASS', ${php(env.DB_PASS)});
define('API_TOKEN', ${php(env.API_TOKEN)});
define('VIEW_SALT', ${php(salt)});
define('VIEW_ITER', ${iter});
define('VIEW_KEY', ${php(viewKey)});
`;

// ---------- 페이지 틀 + 스냅샷 (생성된 html에서 데이터 줄을 떼어냄) ----------
const take = (file, re, ph) => {
  const html = readFileSync(file, "utf8"), m = html.match(re);
  if (!m) throw new Error(`${file}: 데이터 줄을 못 찾음`);
  return [m, html];
};
const [ms, soccerHtml] = take("index.html", /^const ALL=(.*);let D;$/m);
const mt = soccerHtml.match(/^const TD=(.*);$/m);
const soccerTpl = soccerHtml.replace(ms[0], "const ALL=__ALL__;let D;").replace(mt[0], "const TD=__TD__;");
const [mn, nbaHtml] = take("nba.html", /^const D=(.*);$/m);
const [md, drawHtml] = take("draw.html", /^const D=(.*);$/m);
const snapshots = {
  soccer_all: JSON.parse(ms[1]),
  soccer_today: (({ hist, ...r }) => r)(JSON.parse(mt[1])),
  nba: (({ hist, ...r }) => r)(JSON.parse(mn[1])),
  draw: (({ hist, ...r }) => r)(JSON.parse(md[1])),
};
const tpl = {
  "index.html": soccerTpl,
  "nba.html": nbaHtml.replace(mn[0], "const D=__D__;"),
  "draw.html": drawHtml.replace(md[0], "const D=__D__;"),
};

// ---------- 추천 기록 + 경기 결과 ----------
const J = f => existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : [];
const picks = [
  ...J("data/soccer_picks_history.json").map(h => ({ sport: "soccer", kind: h.kind, slate: h.slate, league: h.league, home: h.home, away: h.away, side: h.side, odd: h.odd, model: h.model, win: h.win, body: h })),
  ...J("data/nba_picks_history.json").map(h => ({ sport: "nba", kind: h.kind || "pick", slate: h.slate, league: "NBA", home: h.home, away: h.away, side: h.side, odd: h.odd, model: h.model, win: h.win, body: h })),
  ...J("data/combo_history.json").map(h => ({ sport: "combo", kind: h.kind, slate: h.slate, league: "", home: "조합", away: h.kind + (h.ses ? "-" + h.ses : ""), side: h.label, odd: h.odd, model: h.prob, win: h.win, body: h })),
  ...J("data/mid_picks_history.json").map(h => ({ sport: "mid", kind: "mid", slate: h.slate, league: h.league, home: h.home, away: h.away, side: h.side, odd: h.odd, model: h.model, win: h.win, body: h })),
  ...J("data/draw_picks_history.json").map(h => ({ sport: "draw", kind: "draw", slate: h.slate, league: h.league, home: h.home, away: h.away, side: "무승부", odd: h.odd, model: h.pD, win: h.win, body: h })),
];
const matches = [
  ...Object.values(snapshots.soccer_all).flatMap(L => L.results.map(r => ({ sport: "soccer", league: L.league, kdate: r.date, ktime: r.time, home: r.home, away: r.away, hs: r.hg, as: r.ag, ftr: r.ftr, pred: r.pred }))),
  ...snapshots.nba.results.map(r => ({ sport: "nba", league: "NBA", kdate: r.kdate, ktime: r.ktime, home: r.home, away: r.away, hs: r.hs, as: r.as, ftr: r.hs > r.as ? "H" : "A", pred: r.pred })),
];

// ---------- FTP (비밀번호는 임시 설정파일로 전달해 명령줄에 남기지 않음) ----------
const work = mkdtempSync(join(tmpdir(), "lvpub"));
const cfg = join(work, "c.cfg");
const q = s => '"' + String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
writeFileSync(cfg, `user = ${q(env.CAFE24_USER + ":" + env.CAFE24_PASS)}\n`);
const ftpPut = (name, content) => {
  const f = join(work, name.replace(/\//g, "_"));
  writeFileSync(f, content);
  execFileSync("curl", ["-sS", "--ftp-create-dirs", "--connect-timeout", "30", "-K", cfg, "-T", f, `ftp://${host}/${REMOTE}/${name}`], { stdio: ["ignore", "inherit", "inherit"] });
};
try {
  ftpPut("_config.php", config);
  ftpPut("api.php", readFileSync("server/api.php", "utf8"));
  ftpPut("index.php", readFileSync("server/index.php", "utf8"));
  ftpPut("my.php", readFileSync("server/my.php", "utf8")); // 📝 내 추천
  for (const [n, c] of Object.entries(tpl)) ftpPut("tpl/" + n, c);
  if (existsSync("betman.html")) ftpPut("tpl/betman.html", readFileSync("betman.html", "utf8")); // 🎰 베트맨
  if (existsSync("backtest.html")) ftpPut("tpl/backtest.html", readFileSync("backtest.html", "utf8")); // 📊 과거 검증
  for (const n of [".htaccess", "manifest.webmanifest", "sw.js", "icon-192.png", "icon-512.png", "apple-touch-icon.png"]) ftpPut(n, readFileSync("server/pwa/" + n)); // 홈 화면 앱
  // 예전 방식(암호화 html) 파일 정리: index.html 이 있으면 index.php 보다 먼저 열리므로 지움
  execFileSync("curl", ["-sS", "-K", cfg, "-o", process.platform === "win32" ? "NUL" : "/dev/null", `ftp://${host}/`,
    "-Q", `*DELE ${REMOTE}/index.html`, "-Q", `*DELE ${REMOTE}/nba.html`, "-Q", `*DELE ${REMOTE}/draw.html`], { stdio: "ignore" });
  console.log(`[카페24] 파일 올림: _config.php, api.php, index.php, tpl/ ${Object.keys(tpl).length}개`);
} finally {
  rmSync(work, { recursive: true, force: true });
}

// ---------- DB 저장 ----------
// 카페24가 한 번에 받는 크기가 작아서 gzip 후 40KB 조각으로 나눠 보냄
const keyOf = x => [x.sport, x.kind, x.slate, x.home, x.away].join("|"), liveKeys = new Set(picks.map(keyOf));
const remove = (existsSync("data/pick_removals.json") ? JSON.parse(readFileSync("data/pick_removals.json", "utf8")) : []).filter(r => !liveKeys.has(keyOf(r))); // 다시 추천된 경기는 지우지 않음
const gz = gzipSync(JSON.stringify({ snapshots, picks, matches, remove }), { level: 9 });
const CH = 40 * 1024, total = Math.ceil(gz.length / CH), uid = randomBytes(16).toString("hex");
let r, out, res;
for (let i = 0; i < total; i++) {
  r = await fetch(base + "api.php", {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream", "X-Token": env.API_TOKEN, "X-Upload-Id": uid, "X-Chunk": String(i), "X-Chunks": String(total) },
    body: gz.subarray(i * CH, (i + 1) * CH),
  });
  out = await r.text();
  try { res = JSON.parse(out); } catch { res = { ok: false, err: out.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 200) }; }
  if (!res.ok) break;
}
console.log(`[DB] 전송: ${(gz.length / 1024).toFixed(0)}KB(압축) · ${total}조각`);
if (!res.ok) { console.log(`[DB] 저장 실패 (${r.status}): ${res.err ?? ""}`); process.exitCode = 1; }
else {
  if (remove.length) console.log(`[DB] 교체된 추천 ${res.saved.removed ?? 0}건 삭제`);
  if (existsSync("data/pick_removals.json")) unlinkSync("data/pick_removals.json");
  console.log(`[DB] 저장 완료: 스냅샷 ${res.saved.snapshots} · 추천 ${res.saved.picks} · 경기 ${res.saved.matches} | DB 전체: 추천 ${res.total.lv_picks}건, 경기 ${res.total.lv_matches}건`);
}

// ---------- 확인 ----------
const page = await fetch(base).then(x => x.text()).catch(e => "ERR " + e.message);
console.log(`[카페24] 페이지 확인: ${page.includes('name="pw"') ? "로그인 화면 정상 ✅" : "이상함 ⚠️ " + page.slice(0, 120)} → ${base}`);
