// ESPN 축구 점수 → football-data.co.uk 팀 이름에 맞춰 반환 (결과 빨리 채우기용)
const CODE = { E0: "eng.1", E1: "eng.2", SP1: "esp.1", D1: "ger.1", I1: "ita.1", N1: "ned.1", F1: "fra.1", JPN: "jpn.1", USA: "usa.1", AUS: "aus.1" };
// 자동 비교로 안 맞는 이름 (ESPN 이름 → CSV 이름)
const ALIAS = {
  "manchester united": "Man United", "man utd": "Man United", "manchester city": "Man City", "man city": "Man City",
  "nottingham forest": "Nott'm Forest", "wolverhampton wanderers": "Wolves", "queens park rangers": "QPR",
  "sheffield wednesday": "Sheffield Weds", "west bromwich albion": "West Brom", "brighton & hove albion": "Brighton",
  "athletic club": "Ath Bilbao", "atletico madrid": "Ath Madrid", "atlético madrid": "Ath Madrid",
  "real betis": "Betis", "real sociedad": "Sociedad", "rayo vallecano": "Vallecano", "espanyol": "Espanol", "celta vigo": "Celta",
  "deportivo alaves": "Alaves", "deportivo": "La Coruna", "deportivo la coruna": "La Coruna", "deportivo la coruña": "La Coruna", "racing santander": "Santander", "racing": "Santander", "deportivo alavés": "Alaves",
  "bayern munich": "Bayern Munich", "borussia dortmund": "Dortmund", "borussia monchengladbach": "M'gladbach", "borussia mönchengladbach": "M'gladbach",
  "eintracht frankfurt": "Ein Frankfurt", "bayer leverkusen": "Leverkusen", "fc cologne": "FC Koln", "1. fc köln": "FC Koln",
  "internazionale": "Inter", "ac milan": "Milan", "as roma": "Roma", "paris saint-germain": "Paris SG",
  "psv eindhoven": "PSV Eindhoven", "fortuna sittard": "For Sittard", "nec nijmegen": "Nijmegen", "nec": "Nijmegen", "tokyo verdy 1969": "Verdy", "tokyo verdy": "Verdy", "fc tokyo": "FC Tokyo",
};
const STOP = new Set(["fc", "cf", "afc", "sc", "ac", "ssc", "as", "ss", "us", "rc", "cd", "ud", "sd", "vfb", "vfl", "tsg", "sv", "fsv", "1", "de", "club", "calcio", "1899", "04", "05"]);
const norm = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]/g, " ");
const toks = s => norm(s).split(/\s+/).filter(t => t && !STOP.has(t));
function score(espn, csv) {
  const a = toks(espn), b = toks(csv);
  if (!a.length || !b.length) return 0;
  if (a.join(" ") === b.join(" ")) return 1;
  if (b.every(x => a.includes(x))) return 0.85 - 0.01 * (a.length - b.length); // 예: "Mito Hollyhock" ⊃ "Mito"
  let hit = 0;
  for (const x of b) if (a.some(y => y === x || (x.length >= 4 && y.startsWith(x)) || (y.length >= 4 && x.startsWith(y)))) hit++;
  return hit / Math.max(a.length, b.length) * 0.9;
}
function best(team, cands) {
  for (const n of [team.displayName, team.shortDisplayName, team.name].filter(Boolean)) {
    const al = ALIAS[n.normalize("NFC").toLowerCase()] ?? ALIAS[norm(n).replace(/\s+/g, " ").trim()];
    const hit = al && cands.find(c => c.replace(/'/g, "") === al.replace(/'/g, "")); // CSV 쪽은 따옴표가 지워져 있음
    if (hit) return [hit, 1];
  }
  let top = [null, 0];
  for (const c of cands) for (const n of [team.displayName, team.shortDisplayName].filter(Boolean)) {
    const s = score(n, c);
    if (s > top[1]) top = [c, s, false]; else if (s === top[1] && s > 0 && c !== top[0]) top[2] = true;
  }
  return top[2] ? [null, 0] : top; // 동점이면 확실하지 않으니 버림
}
const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, "");
const lonParts = ts => {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date(ts)).map(x => [x.type, x.value]));
  return { Date: `${p.day}/${p.month}/${p.year}`, Time: `${p.hour}:${p.minute}` };
};

// 최근 days일 동안 끝난 경기: [{Date, Time, HomeTeam, AwayTeam, FTHG, FTAG}] (CSV 이름)
export async function espnResults(league, cands, days = 4) {
  const code = CODE[league];
  if (!code) return [];
  const out = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.now() - i * 864e5);
    let j;
    try {
      const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${code}/scoreboard?dates=${ymd(d)}`, { headers: { "User-Agent": "Mozilla/5.0" } });
      if (!r.ok) continue;
      j = await r.json();
    } catch { continue; }
    for (const e of j.events ?? []) {
      const c = e.competitions?.[0];
      if (!c?.status?.type?.completed || c.status.type.state !== "post") continue;
      const H = c.competitors.find(t => t.homeAway === "home"), A = c.competitors.find(t => t.homeAway === "away");
      if (!H || !A) continue;
      const [h, hs] = best(H.team, cands), [a, as] = best(A.team, cands);
      if (!h || !a || h === a || hs < 0.6 || as < 0.6) { console.log(`  ESPN 이름 못 맞춤 (${league}): ${H.team.displayName} vs ${A.team.displayName}`); continue; }
      if (out.some(m => m.HomeTeam === h && m.AwayTeam === a)) continue;
      const hg = parseInt(H.score), ag = parseInt(A.score);
      if (!Number.isFinite(hg) || !Number.isFinite(ag)) continue;
      out.push({ ...lonParts(e.date), HomeTeam: h, AwayTeam: a, FTHG: hg, FTAG: ag });
    }
  }
  return out;
}

// 이름 하나를 CSV 팀 이름 후보에 맞춤 (다른 데이터 소스용). 못 맞추면 null
export function matchName(name, cands) {
  const [c, s] = best({ displayName: name, shortDisplayName: name }, cands);
  return s >= 0.6 ? c : null;
}
