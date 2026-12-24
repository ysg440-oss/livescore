// EPL 분석 페이지 생성기: node build.mjs  → index.html
// 데이터: football-data.co.uk (무료 CSV)
import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { espnResults, matchName } from "./espn_soccer.mjs";
import { espnLeague } from "./espn_league.mjs";
import { SES, inSes, done } from "./session.mjs";
import { betmanSoccer, BM_JS } from "./betman.mjs";

const SEASONS = ["2526", "2627"]; // 지난 시즌, 이번 시즌
const LEAGUES = [
  ["E0", "프리미어리그"], ["E1", "챔피언십 (EPL 2부)"], ["SP1", "라리가"], ["D1", "분데스리가"], ["I1", "세리에A"], ["N1", "에레디비시 (네덜란드)"], ["F1", "리그앙 (프랑스)"], ["JPN", "J1리그 (일본)"], ["AUS", "A리그 (호주)"], ["USA", "MLS (미국)"],
];
const HALF_LIFE_DAYS = 180; // 오래된 경기일수록 가중치 감소
const PRIOR = 4;            // 데이터 적은 팀(승격팀)을 리그 평균 쪽으로 당기는 가상 경기 수
const GOAL_W = 0.5;         // 팀 레이팅에 골 50% + 유효슈팅(골로 환산) 50% (12/23 두 시즌 검증: 1X2·2.5골 예측 모두 개선). 슈팅 기록 없는 리그는 골 100%
const VALUE_EDGE = 0.05;    // 모델확률×배당 ≥ 1.05 이면 '밸류'

// 팀 이름 한국어 표기
const KO = {
  // MLS
  "St. Louis City": "세인트루이스", "FC Cincinnati": "신시내티", "DC United": "DC 유나이티드", "Orlando City": "올랜도 시티", "Vancouver Whitecaps": "밴쿠버",
  "Austin FC": "오스틴", "FC Dallas": "댈러스", "Houston Dynamo": "휴스턴", "Nashville SC": "내슈빌", "Los Angeles FC": "LAFC", "Portland Timbers": "포틀랜드",
  "San Diego FC": "샌디에이고", "San Jose Earthquakes": "새너제이", "Los Angeles Galaxy": "LA 갤럭시", "Seattle Sounders": "시애틀", "Chicago Fire": "시카고",
  "New York Red Bulls": "뉴욕 레드불스", "Colorado Rapids": "콜로라도", "Minnesota United": "미네소타", "Real Salt Lake": "레알 솔트레이크", "Sporting Kansas City": "캔자스시티",
  "Philadelphia Union": "필라델피아", "New York City": "뉴욕 시티", "Atlanta Utd": "애틀랜타", "Charlotte": "샬럿", "Columbus Crew": "콜럼버스", "Toronto FC": "토론토",
  "New England Revolution": "뉴잉글랜드", "Inter Miami": "인터 마이애미", "CF Montreal": "몬트리올",
  // 호주 A리그 (ESPN 이름)
  "Western Sydney Wanderers": "웨스턴 시드니", "Brisbane Roar": "브리즈번 로어", "Melbourne Victory": "멜버른 빅토리", "Melbourne City": "멜버른 시티",
  "Newcastle Jets": "뉴캐슬 제츠", "Adelaide United": "애들레이드", "Central Coast Mariners": "센트럴코스트", "Macarthur": "맥아더",
  "Sydney": "시드니 FC", "Wellington Phoenix": "웰링턴", "Perth Glory": "퍼스 글로리", "Western United": "웨스턴 유나이티드", "Auckland": "오클랜드 FC",
  "Arsenal": "아스널", "Aston Villa": "애스턴 빌라", "Bournemouth": "본머스", "Brentford": "브렌트퍼드",
  "Brighton": "브라이튼", "Burnley": "번리", "Chelsea": "첼시", "Coventry": "코번트리", "Crystal Palace": "크리스털 팰리스",
  "Everton": "에버턴", "Fulham": "풀럼", "Hull": "헐 시티", "Ipswich": "입스위치", "Leeds": "리즈",
  "Leicester": "레스터", "Liverpool": "리버풀", "Man City": "맨체스터 시티", "Man United": "맨체스터 유나이티드",
  "Newcastle": "뉴캐슬", "Nottm Forest": "노팅엄 포레스트", "Southampton": "사우샘프턴", "Sunderland": "선덜랜드",
  "Tottenham": "토트넘", "West Ham": "웨스트햄", "Wolves": "울버햄튼",
};
Object.assign(KO, {
  // 챔피언십
  "Birmingham": "버밍엄", "Blackburn": "블랙번", "Bolton": "볼턴", "Bristol City": "브리스톨 시티", "Cardiff": "카디프",
  "Charlton": "찰턴", "Derby": "더비", "Lincoln": "링컨", "Middlesbrough": "미들즈브러", "Millwall": "밀월",
  "Norwich": "노리치", "Oxford": "옥스퍼드", "Portsmouth": "포츠머스", "Preston": "프레스턴", "QPR": "QPR",
  "Sheffield United": "셰필드 유나이티드", "Sheffield Weds": "셰필드 웬즈데이", "Stoke": "스토크", "Swansea": "스완지",
  "Watford": "왓퍼드", "West Brom": "웨스트브롬", "Wrexham": "렉섬", "Luton": "루턴", "Plymouth": "플리머스",
  // 라리가
  "Alaves": "알라베스", "Ath Bilbao": "아틀레틱 빌바오", "Ath Madrid": "아틀레티코 마드리드", "Barcelona": "바르셀로나",
  "Betis": "레알 베티스", "Celta": "셀타 비고", "Elche": "엘체", "Espanol": "에스파뇰", "Getafe": "헤타페", "Girona": "지로나",
  "La Coruna": "데포르티보", "Levante": "레반테", "Malaga": "말라가", "Mallorca": "마요르카", "Osasuna": "오사수나",
  "Oviedo": "오비에도", "Real Madrid": "레알 마드리드", "Santander": "라싱 산탄데르", "Sevilla": "세비야",
  "Sociedad": "레알 소시에다드", "Valencia": "발렌시아", "Vallecano": "라요 바예카노", "Villarreal": "비야레알",
  "Las Palmas": "라스팔마스", "Leganes": "레가네스", "Valladolid": "바야돌리드",
  // 분데스리가
  "Augsburg": "아우크스부르크", "Bayern Munich": "바이에른 뮌헨", "Dortmund": "도르트문트", "Ein Frankfurt": "프랑크푸르트",
  "Elversberg": "엘버스베르크", "FC Koln": "쾰른", "Freiburg": "프라이부르크", "Hamburg": "함부르크", "Heidenheim": "하이덴하임",
  "Hoffenheim": "호펜하임", "Leverkusen": "레버쿠젠", "Mgladbach": "묀헨글라트바흐", "Mainz": "마인츠", "Paderborn": "파더보른",
  "RB Leipzig": "라이프치히", "Schalke 04": "샬케", "St Pauli": "장크트파울리", "Stuttgart": "슈투트가르트",
  "Union Berlin": "우니온 베를린", "Werder Bremen": "베르더 브레멘", "Wolfsburg": "볼프스부르크",
  "Bochum": "보훔", "Holstein Kiel": "홀슈타인 킬",
  // 세리에A
  "Atalanta": "아탈란타", "Bologna": "볼로냐", "Cagliari": "칼리아리", "Como": "코모", "Cremonese": "크레모네세",
  "Fiorentina": "피오렌티나", "Frosinone": "프로시노네", "Genoa": "제노아", "Inter": "인테르", "Juventus": "유벤투스",
  "Lazio": "라치오", "Lecce": "레체", "Milan": "AC 밀란", "Monza": "몬차", "Napoli": "나폴리", "Parma": "파르마",
  "Pisa": "피사", "Roma": "AS 로마", "Sassuolo": "사수올로", "Torino": "토리노", "Udinese": "우디네세",
  "Venezia": "베네치아", "Verona": "엘라스 베로나", "Empoli": "엠폴리",
  // 에레디비시
  "AZ Alkmaar": "AZ 알크마르", "Ajax": "아약스", "Cambuur": "캄뷔르", "Den Haag": "덴하흐", "Excelsior": "엑셀시오르",
  "Feyenoord": "페예노르트", "For Sittard": "포르튀나 시타르트", "Go Ahead Eagles": "고어헤드 이글스", "Groningen": "흐로닝언",
  "Heerenveen": "헤이렌베인", "Heracles": "헤라클레스", "NAC Breda": "NAC 브레다", "Nijmegen": "NEC 네이메헌", "PSV Eindhoven": "PSV",
  "Sparta Rotterdam": "스파르타 로테르담", "Telstar": "텔스타", "Twente": "트벤테", "Utrecht": "위트레흐트", "Volendam": "폴렌담",
  "Willem II": "빌럼 II", "Zwolle": "PEC 즈볼레", "Almere City": "알메러 시티", "Waalwijk": "RKC 발베이크",
  // 리그앙
  "Angers": "앙제", "Auxerre": "오세르", "Brest": "브레스트", "Le Havre": "르아브르", "Le Mans": "르망", "Lens": "랑스",
  "Lille": "릴", "Lorient": "로리앙", "Lyon": "리옹", "Marseille": "마르세유", "Metz": "메스", "Monaco": "모나코",
  "Nantes": "낭트", "Nice": "니스", "Paris FC": "파리 FC", "Paris SG": "파리 생제르맹", "Rennes": "렌", "Strasbourg": "스트라스부르",
  "Toulouse": "툴루즈", "Troyes": "트루아", "Montpellier": "몽펠리에", "St Etienne": "생테티엔", "Reims": "랭스",
  // J1리그
  "Albirex Niigata": "알비렉스 니가타", "Avispa Fukuoka": "아비스파 후쿠오카", "Cerezo Osaka": "세레소 오사카", "Chiba": "제프 지바",
  "FC Tokyo": "FC 도쿄", "Gamba Osaka": "감바 오사카", "Kashima Antlers": "가시마 앤틀러스", "Kashiwa Reysol": "가시와 레이솔",
  "Kawasaki Frontale": "가와사키 프론탈레", "Kyoto": "교토 상가", "Machida": "마치다 젤비아", "Mito": "미토 홀리호크",
  "Nagoya Grampus": "나고야 그램퍼스", "Okayama": "파지아노 오카야마", "Sanfrecce Hiroshima": "산프레체 히로시마",
  "Shimizu S-Pulse": "시미즈 에스펄스", "Shonan Bellmare": "쇼난 벨마레", "Urawa Reds": "우라와 레즈",
  "V-Varen Nagasaki": "V-바렌 나가사키", "Verdy": "도쿄 베르디", "Vissel Kobe": "비셀 고베",
  "Yokohama F. Marinos": "요코하마 F. 마리노스", "Yokohama FC": "요코하마 FC",
});
const ko = t => KO[t] ?? t;
// 영국 현지 시간(서머타임 포함) → 한국 시간
function ukToKst(dmy, hm) {
  const [d, m, y] = dmy.split("/").map(Number), [hh, mm] = (hm || "15:00").split(":").map(Number);
  const yy = y < 100 ? 2000 + y : y;
  let utc = Date.UTC(yy, m - 1, d, hh, mm);
  const lon = new Date(new Date(utc).toLocaleString("en-US", { timeZone: "Europe/London" }));
  const asUtc = new Date(new Date(utc).toLocaleString("en-US", { timeZone: "UTC" }));
  utc -= lon - asUtc; // 런던 오프셋 보정
  const k = new Date(utc + 9 * 3600e3), p = n => String(n).padStart(2, "0");
  const wd = "일월화수목금토"[k.getUTCDay()];
  return { ts: utc, kdate: `${k.getUTCFullYear()}-${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())} (${wd})`, ktime: `${p(k.getUTCHours())}:${p(k.getUTCMinutes())}` };
}
const UA = { headers: { "User-Agent": "Mozilla/5.0" } };
async function getCsv(url) {
  const r = await fetch(url, UA);
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  const text = (await r.text()).replace(/^\uFEFF/, "");
  const [head, ...lines] = text.trim().split(/\r?\n/);
  const cols = head.split(",");
  return lines.map(l => {
    const v = l.split(","); const o = {};
    cols.forEach((c, i) => (o[c] = (v[i] ?? "").replace(/[<>&"'`$\\]/g, ""))); // 페이지에 넣을 값 정리
    return o;
  });
}
const parseDate = s => { const [d, m, y] = s.split("/"); return new Date(+(y.length === 2 ? "20" + y : y), m - 1, +d); };
const num = x => (x === undefined || x === "" ? NaN : +x);
const odds = (r, p) => {
  for (const k of ["Avg", "B365", "Max"]) {
    const h = num(r[k + "H"]), d = num(r[k + "D"]), a = num(r[k + "A"]);
    if (h > 1 && d > 1 && a > 1) return [h, d, a];
  }
  return null;
};

// ---------- 모델: 가중 공격/수비 레이팅 + 푸아송 ----------
function fit(matches, asOf) {
  const teams = [...new Set(matches.flatMap(m => [m.home, m.away]))];
  const w = matches.map(m => Math.pow(0.5, (asOf - m.date) / 864e5 / HALF_LIFE_DAYS));
  let W = 0, hg = 0, ag = 0;
  matches.forEach((m, i) => { W += w[i]; hg += w[i] * m.hg; ag += w[i] * m.ag; });
  const muH = hg / W, muA = ag / W;
  // 유효슈팅 → 골 환산 계수 (슈팅 기록 있는 경기로 계산)
  let sw = 0, sg = [0, 0], ss = [0, 0];
  matches.forEach((m, i) => { if (m.hst != null && m.ast != null) { sw += w[i]; sg[0] += w[i] * m.hg; sg[1] += w[i] * m.ag; ss[0] += w[i] * m.hst; ss[1] += w[i] * m.ast; } });
  const kH = ss[0] ? sg[0] / ss[0] : 0, kA = ss[1] ? sg[1] / ss[1] : 0;
  const G = matches.map(m => m.hst != null && m.ast != null && kH && kA ? [GOAL_W * m.hg + (1 - GOAL_W) * kH * m.hst, GOAL_W * m.ag + (1 - GOAL_W) * kA * m.ast] : [m.hg, m.ag]);
  const att = {}, def = {};
  teams.forEach(t => (att[t] = def[t] = 1));
  for (let it = 0; it < 30; it++) {
    const aN = {}, aD = {}, dN = {}, dD = {};
    teams.forEach(t => { aN[t] = dN[t] = aD[t] = dD[t] = PRIOR; });
    matches.forEach((m, i) => {
      const wi = w[i];
      const [gh, ga] = G[i];
      aN[m.home] += wi * gh; aD[m.home] += wi * muH * def[m.away];
      aN[m.away] += wi * ga; aD[m.away] += wi * muA * def[m.home];
      dN[m.away] += wi * gh; dD[m.away] += wi * muH * att[m.home];
      dN[m.home] += wi * ga; dD[m.home] += wi * muA * att[m.away];
    });
    teams.forEach(t => { att[t] = aN[t] / aD[t]; def[t] = dN[t] / dD[t]; });
  }
  return { muH, muA, att, def };
}
const pois = (k, l) => { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; };
function predict(model, home, away) {
  const a = t => model.att[t] ?? 1, d = t => model.def[t] ?? 1;
  const lh = model.muH * a(home) * d(away), la = model.muA * a(away) * d(home);
  let H = 0, D = 0, A = 0, over = 0, best = [0, 0, 0];
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
    const p = pois(i, lh) * pois(j, la);
    if (i > j) H += p; else if (i === j) D += p; else A += p;
    if (i + j > 2) over += p;
    if (p > best[2]) best = [i, j, p];
  }
  return { lh, la, p: [H, D, A], over, score: `${best[0]}-${best[1]}` };
}
const implied = o => { const r = o.map(x => 1 / x), s = r[0] + r[1] + r[2]; return r.map(x => x / s); };

// ---------- 데이터 ----------
// 추가 리그(football-data.co.uk/new): 한 파일에 전 시즌, 열 이름이 다름
const NEW = { JPN: { country: "Japan", seasons: ["2025", "2026/2027"] }, AUS: { espn: "aus.1", start: "2025-10-01", seasons: ["2025/2026", "2026/2027"] }, USA: { country: "USA", seasons: "auto" } };
const fromNew = (r, div) => ({ ...r, Div: div, HomeTeam: r.Home, AwayTeam: r.Away, FTHG: r.HG, FTAG: r.AG, FTR: r.Res,
  AvgH: r.AvgH || r.AvgCH, AvgD: r.AvgD || r.AvgCD, AvgA: r.AvgA || r.AvgCA, B365H: r.B365H || r.B365CH, B365D: r.B365D || r.B365CD, B365A: r.B365A || r.B365CA });
const newFix = await getCsv("https://www.football-data.co.uk/new_league_fixtures.csv");
const fixRows = [...await getCsv("https://www.football-data.co.uk/fixtures.csv"),
  ...Object.entries(NEW).flatMap(([div, n]) => newFix.filter(r => r.Country === n.country).map(r => fromNew(r, div)))];
// ESPN에서 받는 리그(CSV 없음): 끝난 경기 + 예정 경기(배당 포함)
const ESPNDATA = {};
for (const [div, n] of Object.entries(NEW).filter(([, n]) => n.espn)) {
  const r = await espnLeague(n.espn, div, n.start);
  ESPNDATA[div] = r.done; fixRows.push(...r.fixtures);
  console.log(`${div}: ESPN 경기 ${r.done.length}개, 예정 ${r.fixtures.length}개`);
}
const ALL = {}, RAW = {}, BTM = [];
async function analyze(LEAGUE, NAME) {
  const results = [], RAWN = new Set(), CURN = new Set(), CUPRES = [];
  const allNew = NEW[LEAGUE]?.espn ? ESPNDATA[LEAGUE] : NEW[LEAGUE] ? (await getCsv(`https://www.football-data.co.uk/new/${LEAGUE}.csv`)).map(r => fromNew(r, LEAGUE)) : null;
  // "auto": 파일에 있는 최근 두 시즌 (봄-가을 리그는 해가 바뀌면 자동으로 새 시즌)
  const SEAS = NEW[LEAGUE]?.seasons === "auto" ? [...new Set(allNew.map(r => r.Season))].sort().slice(-2) : NEW[LEAGUE]?.seasons ?? SEASONS;
  for (const s of SEAS) {
    const rows = allNew ? allNew.filter(r => r.Season === s) : await getCsv(`https://www.football-data.co.uk/mmz4281/${s}/${LEAGUE}.csv`);
    rows.forEach(r => { RAWN.add(r.HomeTeam); RAWN.add(r.AwayTeam); if (s === SEAS.at(-1)) { CURN.add(r.HomeTeam); CURN.add(r.AwayTeam); } });
    rows.filter(r => r.FTR).forEach(r => results.push({
      season: s, date: parseDate(r.Date), home: ko(r.HomeTeam), away: ko(r.AwayTeam),
      ...ukToKst(r.Date, r.Time), hg: +r.FTHG, ag: +r.FTAG, ftr: r.FTR, odds: odds(r), hst: r.HST !== undefined && r.HST !== "" ? +r.HST : null, ast: r.AST !== undefined && r.AST !== "" ? +r.AST : null,
      ah: r.AHCh !== undefined && r.AHCh !== "" && +r.AvgCAHH ? { line: +r.AHCh, h: +r.AvgCAHH, a: +r.AvgCAHA } : r.AHh !== undefined && r.AHh !== "" && +r.AvgAHH ? { line: +r.AHh, h: +r.AvgAHH, a: +r.AvgAHA } : null, // 아시안 핸디캡 (과거 검증용)
      ou: +r["AvgC>2.5"] && +r["AvgC<2.5"] ? { o: +r["AvgC>2.5"], u: +r["AvgC<2.5"] } : +r["Avg>2.5"] && +r["Avg<2.5"] ? { o: +r["Avg>2.5"], u: +r["Avg<2.5"] } : null, // 언더/오버 2.5골
    }));
  }
  // 데이터 사이트에 아직 없는 최신 결과 (data/manual_results.csv, 직접 입력)
  if (existsSync("data/manual_results.csv")) {
    const t = readFileSync("data/manual_results.csv", "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
    const c = t[0].split(",");
    for (const l of t.slice(1)) {
      const v = l.split(","), r = {}; c.forEach((k, i) => (r[k] = (v[i] ?? "").replace(/[<>&"'`$\\]/g, "")));
      if ((r.Div || "E0") !== LEAGUE) continue;
    const home = ko(r.HomeTeam), away = ko(r.AwayTeam), date = parseDate(r.Date);
      if (results.some(m => m.home === home && m.away === away && m.season === SEAS.at(-1))) continue; // 공식 데이터 있으면 그걸 사용
      const hg = +r.FTHG, ag = +r.FTAG, fx = fixRows.find(f => f.Div === LEAGUE && f.HomeTeam === r.HomeTeam && f.AwayTeam === r.AwayTeam);
      results.push({ season: SEAS.at(-1), date, home, away, ...ukToKst(r.Date, r.Time), hg, ag, ftr: hg > ag ? "H" : hg < ag ? "A" : "D", odds: fx ? odds(fx) : null });
    }
  }
  // ESPN 점수: 데이터 사이트보다 빨리 결과 채우기 (공식 데이터가 들어오면 그걸 사용)
  {
    const raw = RAWN;
    fixRows.filter(r => r.Div === LEAGUE).forEach(r => { raw.add(r.HomeTeam); raw.add(r.AwayTeam); });
    const cands = [...raw].filter(Boolean);
    let n = 0;
    for (const r of await espnResults(LEAGUE, cands)) {
      const home = ko(r.HomeTeam), away = ko(r.AwayTeam);
      if (results.some(m => m.home === home && m.away === away && m.season === SEAS.at(-1))) continue;
      const fx = fixRows.find(f => f.Div === LEAGUE && f.HomeTeam === r.HomeTeam && f.AwayTeam === r.AwayTeam);
      const hg = r.FTHG, ag = r.FTAG;
      results.push({ season: SEAS.at(-1), date: parseDate(r.Date), home, away, ...ukToKst(r.Date, r.Time), hg, ag, ftr: hg > ag ? "H" : hg < ag ? "A" : "D", odds: fx ? odds(fx) : null, src: "espn" });
      n++;
    }
    if (n) console.log(`  ${LEAGUE}: ESPN 결과 ${n}경기 추가`);
  }
  results.sort((a, b) => a.date - b.date);
  const fixtures = fixRows
    .filter(r => r.Div === LEAGUE && !results.some(m => m.home === ko(r.HomeTeam) && m.away === ko(r.AwayTeam) && m.season === SEAS.at(-1)))
    .map(r => ({ date: parseDate(r.Date), ...ukToKst(r.Date, r.Time), home: ko(r.HomeTeam), away: ko(r.AwayTeam), odds: odds(r) }));
  
  RAW[LEAGUE] = { name: NAME, cur: SEAS.at(-1), results, fixtures }; // 무승부 분석(draw.mjs)용 원자료
  const cur = SEAS.at(-1);
  const curRes = results.filter(m => m.season === cur);
  const now = new Date();
  const model = fit(results, now);
  
  // 순위표 + 최근 폼
  const table = {};
  const T = t => (table[t] ??= { team: t, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, form: [] });
  curRes.forEach(m => {
    const h = T(m.home), a = T(m.away);
    h.p++; a.p++; h.gf += m.hg; h.ga += m.ag; a.gf += m.ag; a.ga += m.hg;
    const rh = m.ftr === "H" ? "W" : m.ftr === "D" ? "D" : "L";
    const ra = rh === "W" ? "L" : rh === "L" ? "W" : "D";
    [[h, rh], [a, ra]].forEach(([x, r]) => { x[r.toLowerCase()]++; x.pts += r === "W" ? 3 : r === "D" ? 1 : 0; x.form.push(r); });
  });
  const standings = Object.values(table)
    .map(x => ({ ...x, form: x.form.slice(-5), att: model.att[x.team], def: model.def[x.team] }))
    .sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
  
  // 다음 경기 분석
  const upcoming = fixtures.map(f => {
    const pr = predict(model, f.home, f.away);
    const mk = f.odds ? implied(f.odds) : null;
    const ev = f.odds ? pr.p.map((p, i) => p * f.odds[i] - 1) : null;
    return { ...f, date: f.kdate, time: f.ktime + " (한국시간)", ...pr, market: mk, ev };
  });
  // 유럽 컵 대회(ESPN): 같은 리그 팀끼리 경기만, 그 리그 모델로 승률만 (배당·추천 없음)
  const ECUPS = { E0: [["eng.fa", "🏆 FA컵"], ["eng.league_cup", "🏆 리그컵"]], E1: [["eng.fa", "🏆 FA컵"], ["eng.league_cup", "🏆 리그컵"]],
    SP1: [["esp.copa_del_rey", "🏆 국왕컵"], ["esp.super_cup", "🏆 슈퍼컵"]], D1: [["ger.dfb_pokal", "🏆 포칼"], ["ger.super_cup", "🏆 슈퍼컵"]],
    I1: [["ita.coppa_italia", "🏆 이탈리아컵"], ["ita.super_cup", "🏆 슈퍼컵"]], F1: [["fra.coupe_de_france", "🏆 프랑스컵"], ["fra.super_cup", "🏆 슈퍼컵"]],
    N1: [["ned.cup", "🏆 KNVB컵"], ["ned.supercup", "🏆 슈퍼컵"]] };
  const UCL = [["uefa.champions", "⭐ 챔스"], ["uefa.europa", "⭐ 유로파"], ["uefa.europa.conf", "⭐ 컨퍼런스"]];
  if (ECUPS[LEAGUE]) {
    const curRaw = [...CURN];
    const half = { muH: (model.muH * 3 + model.muA) / 4, muA: (model.muH + model.muA * 3) / 4, att: model.att, def: model.def };
    let n = 0;
    const amer = x => { const v = parseFloat(String(x ?? "").replace("+", "")); return !v ? null : v > 0 ? 1 + v / 100 : 1 + 100 / -v; };
    for (const [code, cupName] of [...ECUPS[LEAGUE], ...UCL]) for (let dd = -4; dd < 5; dd++) {
      const day = new Date(Date.now() + 9 * 3600e3 + dd * 864e5).toISOString().slice(0, 10).replace(/-/g, "");
      let j;
      try { const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${code}/scoreboard?dates=${day}`, UA); if (!r.ok) continue; j = await r.json(); } catch { continue; }
      for (const e of j.events ?? []) {
        const c = e.competitions?.[0], state = c?.status?.type?.state; if (!c || (state !== "pre" && state !== "post")) continue;
        const H = c.competitors.find(t => t.homeAway === "home"), A = c.competitors.find(t => t.homeAway === "away");
        const h = H && matchName(H.team.displayName, curRaw), a = A && matchName(A.team.displayName, curRaw);
        if (!h || !a || h === a) continue; // 같은 리그(이번 시즌) 팀끼리만
        const home = ko(h), away = ko(a), ts = Date.parse(e.date);
        if (state === "post") { // 끝난 컵 경기 → 결과 목록에 (추천 결과 채우기용, 모델 학습에는 안 씀)
          if (!c.status.type.completed) continue;
          const k2 = new Date(ts + 9 * 3600e3), q2 = x => String(x).padStart(2, "0"), hg = parseInt(H.score), ag = parseInt(A.score);
          if (Number.isFinite(hg) && Number.isFinite(ag) && !CUPRES.some(r => r.home === home && r.away === away && r.ts === ts))
            CUPRES.push({ ts, kdate: `${k2.getUTCFullYear()}-${q2(k2.getUTCMonth() + 1)}-${q2(k2.getUTCDate())} (${"일월화수목금토"[k2.getUTCDay()]})`, ktime: `${q2(k2.getUTCHours())}:${q2(k2.getUTCMinutes())}`, home, away, hg, ag, ftr: hg > ag ? "H" : hg < ag ? "A" : "D", cup: cupName });
          continue;
        }
        if (dd < 0) continue;
        if (upcoming.some(m => m.home === home && m.away === away && Math.abs((m.ts || 0) - ts) < 864e5)) continue;
        const k = new Date(ts + 9 * 3600e3), p2 = x => String(x).padStart(2, "0");
        const kdate = `${k.getUTCFullYear()}-${p2(k.getUTCMonth() + 1)}-${p2(k.getUTCDate())} (${"일월화수목금토"[k.getUTCDay()]})`, ktime = `${p2(k.getUTCHours())}:${p2(k.getUTCMinutes())}`;
        const o = c.odds?.[0], ml = o?.moneyline;
        const odds = [amer(ml?.home?.close?.odds ?? ml?.home?.open?.odds), amer(o?.drawOdds?.moneyLine), amer(ml?.away?.close?.odds ?? ml?.away?.open?.odds)];
        const okOdds = odds.every(x => x > 1) ? odds : null; // 배당(DraftKings) 있으면 추천 후보가 됨
        const pr = predict(cupName.startsWith("⭐") ? model : half, home, away);
        upcoming.push({ ts, kdate, ktime, date: kdate, time: ktime + " (한국시간)", home, away, odds: okOdds, cup: cupName, ...pr,
          market: okOdds ? implied(okOdds) : null, ev: okOdds ? pr.p.map((p, i) => p * okOdds[i] - 1) : null });
        n++;
      }
    }
    upcoming.sort((x, y) => (x.ts || 0) - (y.ts || 0));
    if (n) console.log(`  ${LEAGUE}: 컵 대회 같은 리그 팀끼리 경기 ${n}개 추가`);
  }
  // 일본 컵 대회(천황배·르방컵): J1 팀끼리 경기만, 리그 모델로 승률만 계산 (배당 없음 → 추천·EV 없음). 데이터: TheSportsDB
  if (LEAGUE === "JPN") {
    try {
      const curRaw = [...new Set(allNew.filter(r => r.Season === cur).flatMap(r => [r.HomeTeam, r.AwayTeam]))];
      const half = { muH: (model.muH * 3 + model.muA) / 4, muA: (model.muH + model.muA * 3) / 4, att: model.att, def: model.def }; // 컵: 홈 이점 절반
      let n = 0;
      const CUPS = [[5637, "🏆 천황배"], [5188, "🏆 르방컵"]]; // TheSportsDB 리그 번호
      for (const [cupId, cupName] of CUPS) {
      let j = { events: [] };
      // 무료 키는 '다음 경기'를 1개만 줘서, 앞으로 5일을 날짜별로 받음
      for (let dd = 0; dd < 5; dd++) {
        const day = new Date(Date.now() + 9 * 3600e3 + dd * 864e5).toISOString().slice(0, 10);
        try { const r = await (await fetch(`https://www.thesportsdb.com/api/v1/json/123/eventsday.php?d=${day}&l=${cupId}`, UA)).json(); j.events.push(...(r.events ?? [])); }
        catch { console.log(`  ${cupName} ${day} 일정 못 받음`); }
        await new Promise(r => setTimeout(r, 2200)); // 무료 API 속도 제한
      }
      for (const ev of j.events ?? []) {
        const h = matchName(ev.strHomeTeam || "", curRaw), a = matchName(ev.strAwayTeam || "", curRaw);
        if (!h || !a || h === a) continue; // J1 팀끼리만
        const ts = Date.parse((ev.strTimestamp || ev.dateEvent + "T00:00:00") + "Z");
        if (!(ts > Date.now() - 2 * 3600e3)) continue;
        const k = new Date(ts + 9 * 3600e3), p2 = x => String(x).padStart(2, "0");
        const kdate = `${k.getUTCFullYear()}-${p2(k.getUTCMonth() + 1)}-${p2(k.getUTCDate())} (${"일월화수목금토"[k.getUTCDay()]})`, ktime = `${p2(k.getUTCHours())}:${p2(k.getUTCMinutes())}`;
        const home = ko(h), away = ko(a);
        upcoming.push({ ts, kdate, ktime, date: kdate, time: ktime + " (한국시간)", home, away, odds: null, cup: cupName, ...predict(half, home, away), market: null, ev: null });
        n++;
      }
      }
      upcoming.sort((x, y) => (x.ts || 0) - (y.ts || 0));
      if (n) console.log(`  JPN: 컵 대회(천황배·르방컵) J1끼리 경기 ${n}개 추가`);
    } catch (err) { console.log("  천황배 일정 못 받음: " + err.message); }
  }
  
  // 백테스트: 이번 시즌 각 경기를 '그 전까지의 데이터'로만 예측
  const bt = { n: 0, bets: 0, wins: 0, staked: 0, ret: 0, brierM: 0, brierK: 0, log: [] };
  let lastFitDay = null, m2 = null;
  for (const m of curRes) {
    if (!m.odds) continue;
    const past = results.filter(x => x.date < m.date);
    if (past.length < 100) continue;
    const day = m.date.getTime();
    if (day !== lastFitDay) { m2 = fit(past, m.date); lastFitDay = day; }
    const pr = predict(m2, m.home, m.away), mk = implied(m.odds);
    const actual = ["H", "D", "A"].indexOf(m.ftr);
    const oh = [0, 1, 2].map(i => (i === actual ? 1 : 0));
    BTM.push({ lg: LEAGUE, lname: NAME, ts: m.ts, home: m.home, away: m.away, p: pr.p, lh: pr.lh, la: pr.la, ah: m.ah, ou: m.ou, odds: m.odds, ftr: m.ftr, hg: m.hg, ag: m.ag });
    m.pred = { p: pr.p, pick: pr.p.indexOf(Math.max(...pr.p)), ok: pr.p.indexOf(Math.max(...pr.p)) === actual };
    bt.n++;
    bt.brierM += pr.p.reduce((s, p, i) => s + (p - oh[i]) ** 2, 0);
    bt.brierK += mk.reduce((s, p, i) => s + (p - oh[i]) ** 2, 0);
    const evs = pr.p.map((p, i) => p * m.odds[i] - 1);
    const pick = evs.indexOf(Math.max(...evs));
    if (evs[pick] >= VALUE_EDGE) {
      const win = pick === actual;
      bt.bets++; bt.staked++; if (win) { bt.wins++; bt.ret += m.odds[pick]; }
      bt.log.push({ date: m.date.toISOString().slice(0, 10), match: `${m.home} ${m.hg}-${m.ag} ${m.away}`, pick: "홈무원"[pick], odd: m.odds[pick], ev: evs[pick], win, bank: +(bt.ret - bt.staked).toFixed(2) });
    }
  }
  // 과거 검증용: 지난 시즌 경기도 '그 전 데이터'로만 예측해서 저장 (화면 백테스트 숫자에는 안 섞음)
  { let lf = null, m3 = null;
    for (const m of results) {
      if (m.season === cur || !m.odds) continue;
      const past = results.filter(x => x.date < m.date);
      if (past.length < 100) continue;
      if (+m.date !== lf) { m3 = fit(past, m.date); lf = +m.date; }
      BTM.push({ lg: LEAGUE, lname: NAME, ts: m.ts, home: m.home, away: m.away, ...(q => ({ p: q.p, lh: q.lh, la: q.la }))(predict(m3, m.home, m.away)), ah: m.ah, ou: m.ou, odds: m.odds, ftr: m.ftr, hg: m.hg, ag: m.ag, prev: 1 });
    } }
  bt.brierM /= bt.n; bt.brierK /= bt.n;
  bt.roi = bt.staked ? (bt.ret - bt.staked) / bt.staked : 0;
  // 역배 전략 백테스트: 승/패 역배, 무승부 역배, 둘 다 (경기당 EV 가장 큰 1개)
  const UP_RULE = { win: { sides: [0, 2], minOdd: 2.5, minP: 0.30 }, draw: { sides: [1], minOdd: 2.5, minP: 0.25 }, both: { sides: [0, 1, 2], minOdd: 2.5, minP: 0.25 } };
  const ups = {};
  for (const [k, r] of Object.entries(UP_RULE)) {
    const o = { bets: 0, wins: 0, profit: 0, avgOdd: 0 };
    for (const m of curRes) {
      if (!m.pred || !m.odds) continue;
      const mk = implied(m.odds), actual = ["H", "D", "A"].indexOf(m.ftr);
      const c = r.sides.filter(i => (r.minP === 0.30 || i === 1 ? true : true) && m.odds[i] >= r.minOdd && m.pred.p[i] >= (i === 1 ? 0.25 : 0.30) && m.pred.p[i] - mk[i] >= VALUE_EDGE)
        .sort((a, b) => m.pred.p[b] * m.odds[b] - m.pred.p[a] * m.odds[a]);
      if (!c.length) continue;
      const i = c[0]; o.bets++; o.avgOdd += m.odds[i];
      if (i === actual) { o.wins++; o.profit += m.odds[i] - 1; } else o.profit -= 1;
    }
    o.avgOdd = o.bets ? o.avgOdd / o.bets : 0; o.roi = o.bets ? o.profit / o.bets : 0; ups[k] = o;
  }
  bt.ups = ups;
  
  const resultsOut = [...curRes, ...CUPRES].sort((x, y) => (x.ts || 0) - (y.ts || 0)).reverse().map(m => ({ date: m.kdate, time: m.ktime, home: m.home, away: m.away, hg: m.hg, ag: m.ag, ftr: m.ftr, pred: m.pred ?? null, cup: m.cup }));
  const DATA = { slabel: cur.includes("/") ? cur : `${cur.slice(0, 2)}/${cur.slice(2)}`, league: LEAGUE, name: NAME, results: resultsOut,  updated: now.toISOString().slice(0, 16).replace("T", " "), season: cur, edge: VALUE_EDGE, standings, upcoming, bt };
  console.log(`  역배 승/패 ${ups.win.bets}건 ROI ${(ups.win.roi*100).toFixed(1)}% | 무승부 ${ups.draw.bets}건 적중 ${ups.draw.wins} ROI ${(ups.draw.roi*100).toFixed(1)}% | 둘다 ${ups.both.bets}건 ROI ${(ups.both.roi*100).toFixed(1)}%`);
  console.log(`${NAME}: 결과 ${results.length}경기, 다음 경기 ${upcoming.length}개, 백테스트 ${bt.n}경기 / 베팅 ${bt.bets} / ROI ${(bt.roi * 100).toFixed(1)}% / Brier 모델 ${bt.brierM.toFixed(3)} vs 시장 ${bt.brierK.toFixed(3)}`);
  return DATA;
}
for (const [code, name] of LEAGUES) ALL[code] = await analyze(code, name);
mkdirSync("data", { recursive: true });
for (const L of Object.values(ALL)) for (const m of L.upcoming) { const b = betmanSoccer(m); if (b) m.bm = b; } // 🎰 베트맨 배당 (읽어 온 회차가 있으면)
writeFileSync("data/analysis.json", JSON.stringify(ALL, null, 1));
writeFileSync("data/soccer_raw.json", JSON.stringify(RAW));
writeFileSync("data/bt_soccer.json", JSON.stringify(BTM)); // 과거 검증용: 경기 전 예측

// ---------- 오늘의 추천 (전 리그, 앞으로 24시간) ----------
const NOWMS = Date.now(), SIDE = ["홈", "무", "원정"];
// 구매 규칙: D일 묶음 = D일 09:00 ~ D+1일 08:59 경기, D일에 추천·구매 (22시 이후는 구매 불가)
// → 매일 아침(09시 전)에 그날 묶음을 추천.
const kstDate = ms => { const k = new Date(ms + 9 * 3600e3); return `${k.getUTCFullYear()}-${String(k.getUTCMonth() + 1).padStart(2, "0")}-${String(k.getUTCDate()).padStart(2, "0")}`; };
const slateOf = ts => kstDate(ts - 9 * 3600e3);         // 경기 시각 → 묶음 날짜
const curSlate = kstDate(Date.now() + 2 * 3600e3);       // 22시 전이면 오늘 묶음, 22시 이후(구매 마감)면 내일 묶음
const slateLabel = d => { const n = kstDate(Date.parse(d + "T00:00:00Z") + 15 * 3600e3 + 24 * 3600e3 - 9 * 3600e3); return `${d.slice(5)} 09:00 ~ ${n.slice(5)} 08:59 경기 (${d.slice(5)} 구매)`; };
const kstToday = curSlate;
const savedToday = new Set((existsSync("data/soccer_picks_history.json") ? JSON.parse(readFileSync("data/soccer_picks_history.json", "utf8")) : []).filter(h => h.slate === curSlate).map(h => h.home + "|" + h.away));
const pool = Object.values(ALL).flatMap(L => L.upcoming.map(m => ({ ...m, league: L.league, lname: m.cup ? L.name.replace(/ \(.*\)/, "") + " " + m.cup.replace(/^\S+ /, "") : L.name })))
  .filter(m => m.ts > NOWMS && slateOf(m.ts) === curSlate && inSes(m.ts) && !savedToday.has(m.home + "|" + m.away) && m.market && m.odds);
const argmax = a => a.indexOf(Math.max(...a));
const softPicks = pool
  .filter(m => argmax(m.p) === argmax(m.market) && argmax(m.p) !== 1)
  .map(m => { const i = argmax(m.p); return { ...m, i, conf: Math.min(m.p[i], m.market[i]) }; })
  .sort((a, b) => b.conf - a.conf)
  .filter((p, n) => n < 2 || p.conf >= 0.60).slice(0, 3);
// 일반 추천(그날 저장분 + 이번 후보)에 들어간 경기는 역배에서 제외 → 같은 경기 양쪽 추천 방지
const pickedMatch = new Set([...softPicks.map(m => m.home + "|" + m.away),
  ...(existsSync("data/soccer_picks_history.json") ? JSON.parse(readFileSync("data/soccer_picks_history.json", "utf8")) : [])
    .filter(h => h.slate === kstToday && h.kind === "pick").map(h => h.home + "|" + h.away)]);
const softUpsets = pool.filter(m => !pickedMatch.has(m.home + "|" + m.away)).flatMap(m => [0, 2].map(i => ({ ...m, i, ev1: m.p[i] * m.odds[i] - 1, edge: m.p[i] - m.market[i] })))
  .filter(u => u.odds[u.i] >= 3.0 && u.odds[u.i] < 5.0 && u.p[u.i] >= 0.30 && u.edge >= 0.10) // 12/22 두 시즌 과거 검증: 배당 3~5, 차이 10%p+, 2개 (두 시즌 모두 +)
  .sort((a, b) => b.ev1 - a.ev1).slice(0, 2);
const rec = (m, kind) => ({ kind, slate: kstToday, ses: SES, league: m.league, lname: m.lname, date: m.date, time: m.time, home: m.home, away: m.away,
  i: m.i, side: m.i === 0 ? m.home : m.away, model: m.p[m.i], market: m.market[m.i], odd: m.odds[m.i], pred: m.score, xg: [+m.lh.toFixed(2), +m.la.toFixed(2)], hg: null, ag: null, win: null });
const PICK_OK = !!SES; // 아침(08~18시)·저녁(19~21시) 실행에서만 그 시간대 추천을 새로 만듦 (session.mjs)
const SHIST = "data/soccer_picks_history.json";
const shist = existsSync(SHIST) ? JSON.parse(readFileSync(SHIST, "utf8")) : [];
if (PICK_OK && softPicks.length && !shist.some(h => done(h, kstToday) && h.kind === "pick")) softPicks.forEach(m => shist.push(rec(m, "pick")));
if (PICK_OK && softUpsets.length && !shist.some(h => done(h, kstToday) && h.kind === "upset")) softUpsets.forEach(m => shist.push(rec(m, "upset")));
// 예상 점수가 없는 기록(예전 추천)은 아직 시작 전인 경기만 채움
for (const h of shist) {
  if (h.pred || h.win !== null) continue;
  const u = ALL[h.league]?.upcoming.find(x => x.home === h.home && x.away === h.away);
  if (u && u.ts > NOWMS) { h.pred = u.score; h.xg = [+u.lh.toFixed(2), +u.la.toFixed(2)]; }
}
for (const h of shist) {
  if (h.win !== null) continue;
  const r = ALL[h.league]?.results.find(x => x.home === h.home && x.away === h.away && (!h.date || !x.date || x.date.slice(0, 10) === h.date.slice(0, 10))); // 같은 날 경기만 (리그·컵 구분)
  if (r) { h.hg = r.hg; h.ag = r.ag; h.win = ["H", "D", "A"].indexOf(r.ftr) === h.i; }
}
writeFileSync(SHIST, JSON.stringify(shist, null, 1));
// 화면에는 그날 저장된(고정) 추천을 보여줌
const saved = k => shist.filter(h => h.slate === kstToday && h.kind === k);
const TODAY = { label: slateLabel(curSlate), slate: kstToday, picks: saved("pick"), upsets: saved("upset").map(h => ({ ...h, ev: h.model * h.odd - 1 })), hist: shist };
console.log(`[축구 오늘의 추천] ${kstToday}\n` + TODAY.picks.map((p, n) => `${n + 1}. ${p.date} ${p.time} [${p.lname}] ${p.home} vs ${p.away} → ${p.side} 승 (모델 ${(p.model * 100).toFixed(0)}%, 시장 ${(p.market * 100).toFixed(0)}%, 배당 ${p.odd.toFixed(2)})`).join("\n")
  + "\n[역배]\n" + (TODAY.upsets.map(u => `- ${u.date} ${u.time} [${u.lname}] ${u.home} vs ${u.away} → ${u.side} 승 (모델 ${(u.model * 100).toFixed(0)}%, 시장 ${(u.market * 100).toFixed(0)}%, 배당 ${u.odd.toFixed(2)}, EV +${(u.ev * 100).toFixed(0)}%)`).join("\n") || "없음"));

// ---------- 페이지 ----------
const html = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>유럽 축구 경기 분석</title>
<style>
:root{--bg:#f6f7f9;--card:#fff;--ink:#1a1d23;--mut:#6b7280;--line:#e5e7eb;--h:#2563eb;--d:#9ca3af;--a:#dc2626;--good:#059669;--bad:#dc2626}
@media(prefers-color-scheme:dark){:root{--bg:#0f1115;--card:#171a21;--ink:#e8eaed;--mut:#9aa1ab;--line:#2a2f38;--h:#60a5fa;--d:#6b7280;--a:#f87171;--good:#34d399;--bad:#f87171}}
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,-apple-system,"Malgun Gothic",sans-serif;background:var(--bg);color:var(--ink)}
header{padding:20px 24px 8px;max-width:1200px;margin:auto}h1{margin:0;font-size:22px}.sub{color:var(--mut);font-size:13px}
nav{display:flex;gap:4px;max-width:1200px;margin:8px auto 0;padding:0 24px}nav button{border:0;background:none;color:var(--mut);padding:8px 14px;border-radius:8px;cursor:pointer;font:inherit}
#lg button{border:1px solid var(--line)}#lg button.on{background:var(--h);color:#fff;border-color:var(--h)}nav button.on{background:var(--card);color:var(--ink);font-weight:600;box-shadow:0 1px 2px #0002}
main{max-width:1200px;margin:auto;padding:16px 24px 40px}section{display:none}section.on{display:block}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:12px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:12px}
.teams{display:flex;justify-content:space-between;font-weight:600;font-size:15px}.meta{color:var(--mut);font-size:12px;margin-bottom:8px}
.bar{display:flex;height:22px;border-radius:6px;overflow:hidden;font-size:11px;color:#fff;margin:6px 0}.bar div{display:flex;align-items:center;justify-content:center;min-width:0}
.lbl{font-size:11px;color:var(--mut);width:34px;display:inline-block}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{padding:6px 8px;text-align:right;border-bottom:1px solid var(--line)}th{color:var(--mut);font-weight:500;font-size:12px}td:first-child,th:first-child,td.l{text-align:left}
.ev{display:inline-block;padding:1px 6px;border-radius:4px;font-size:12px}.pos{background:color-mix(in srgb,var(--good) 18%,transparent);color:var(--good);font-weight:600}.neg{color:var(--mut)}
.f{display:inline-block;width:18px;height:18px;line-height:18px;text-align:center;border-radius:4px;font-size:11px;color:#fff;margin-right:2px}.fW{background:var(--good)}.fD{background:var(--d)}.fL{background:var(--bad)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px}.kpi .v{font-size:24px;font-weight:700}.kpi .k{color:var(--mut);font-size:12px}
.note{color:var(--mut);font-size:12px}svg{width:100%;height:220px}
</style></head><body>
<header><h1 id="h1">경기 분석</h1><div class="sub" id="sub"></div><div class="sub"><a href="nba.html" style="color:var(--h)">🏀 NBA 분석 →</a> · <a href="draw.html" style="color:var(--h)">🤝 무승부 분석 →</a></div></header>
<nav id="lg" style="flex-wrap:wrap"></nav>
<nav id="tabs"><button class="on" data-t="pk">⭐ 오늘의 추천</button><button data-t="up">다음 경기</button><button data-t="rs">경기 결과</button><button data-t="tb">순위·팀 레이팅</button><button data-t="bt">백테스트</button><button data-t="how">설명</button></nav>
<main>
<section id="pk" class="on"><div class="card" id="tPick" style="border:2px solid var(--h)"></div><div class="card" id="tUp" style="border:2px solid var(--a)"></div>
<h3 style="margin:20px 0 8px">추천 기록</h3><div class="kpis" id="hK"></div><div id="hList"></div>
<p class="note">전체 리그 기준, 그날 09:00 ~ 다음날 08:59 경기에서 고릅니다(그날 구매분). 매일 아침 8시에 추천. 매일 처음 낸 추천을 그대로 기록하고, 경기 결과는 데이터가 올라오면 채워집니다(보통 1~3일 걸림). 손익 = 추천마다 1단위씩 걸었다고 가정.</p></section>
<section id="up"><div class="grid" id="upGrid"></div></section>
<section id="rs"><div class="kpis" id="rsK"></div><div id="rsList"></div><p class="note">예측 = 경기 전 데이터만으로 모델이 가장 높게 본 결과. 시간은 한국시간.</p></section>
<section id="tb"><div class="card"><table id="tbl"></table></div><p class="note">공격 레이팅 1.20 = 리그 평균보다 20% 더 득점. 수비 레이팅 0.80 = 평균보다 20% 덜 실점(낮을수록 좋음).</p></section>
<section id="bt"><div class="kpis" id="kpis"></div><div class="card"><b>🔥 역배 전략 비교 (이번 시즌)</b><table id="upsT"></table><p class="note">조건: 배당 2.5 이상, 시장보다 모델 확률 5%p 이상 높음, 모델 확률 승/패 30%·무승부 25% 이상. 한 경기에 하나만 선택(EV 가장 큰 쪽).</p></div><div class="card"><b>누적 손익 (1단위 정액 베팅)</b><svg id="chart"></svg></div><div class="card"><table id="btl"></table></div></section>
<section id="how"><div class="card">
<p><b>모델</b>: 최근 두 시즌 결과로 팀별 공격·수비 레이팅을 계산합니다(최근 경기일수록 가중치 큼, 반감기 ${HALF_LIFE_DAYS}일). 두 팀의 예상 득점으로 푸아송 분포를 만들어 승/무/패, 2.5골 오버, 최빈 스코어를 계산합니다.</p>
<p><b>시장 확률</b>: 북메이커 평균 배당에서 마진을 제거한 확률입니다. 국내 베트맨 배당과는 다릅니다. 베트맨 배당은 보통 더 낮습니다.</p>
<p><b>기대값(EV)</b> = 모델확률 × 배당 − 1. ${Math.round(VALUE_EDGE * 100)}% 이상이면 초록색으로 표시합니다.</p>
<p><b>백테스트</b>: 이번 시즌 각 경기를 그 경기 이전 데이터로만 예측해서, EV가 기준 이상인 결과에 1단위씩 걸었다고 가정합니다. Brier 점수는 낮을수록 정확합니다. 시장보다 낮아야 모델이 시장을 이긴 것입니다.</p>
<p class="note">이 모델은 부상, 로테이션, 감독 교체를 반영하지 않습니다. 시장 배당은 대부분 단순 모델보다 정확합니다. 참고용으로만 쓰고, 수익을 기대하지 마세요. 도박 문제 상담: 1336</p>
<p class="note">데이터: football-data.co.uk · 갱신: <code>node build.mjs</code></p></div></section>
</main>
<script>
${BM_JS}
const ALL=${JSON.stringify(ALL)};let D;
const TD=${JSON.stringify(TODAY)};
const lg=document.getElementById("lg");lg.innerHTML='<button data-l="ALL">🌐 전체</button>'+Object.values(ALL).map(x=>\`<button data-l="\${x.league}">\${x.name}</button>\`).join("");
lg.onclick=e=>{const l=e.target.dataset.l;if(l){location.hash=l;render(l)}};
const pct=x=>(x*100).toFixed(0)+"%",f2=x=>x.toFixed(2);
function merged(){const L=Object.values(ALL),tag=(x,m)=>({...m,lg:x.name.replace(/ \(.*\)/,"")});return {...L[0],league:"ALL",name:"전체 리그",slabel:L[0].slabel,upcoming:L.flatMap(x=>x.upcoming.map(m=>tag(x,m))).sort((a,b)=>(a.ts||0)-(b.ts||0)),results:L.flatMap(x=>x.results.map(m=>tag(x,m))).sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time))}}
function render(code){D=code==="ALL"||!ALL[code]?merged():ALL[code];document.querySelectorAll('#tabs [data-t="tb"],#tabs [data-t="bt"]').forEach(b=>b.style.display=D.league==="ALL"?"none":"");if(D.league==="ALL"&&document.querySelector("#tabs .on")?.style.display==="none")document.querySelector('#tabs [data-t="up"]')?.click();lg.querySelectorAll("button").forEach(b=>b.classList.toggle("on",b.dataset.l===D.league));document.getElementById("h1").textContent=D.name+" 경기 분석";document.title=D.name+" 경기 분석";
document.getElementById("sub").textContent=\`\${D.slabel} 시즌 · 갱신 \${D.updated}\`;
document.querySelectorAll("#tabs button").forEach(b=>b.onclick=()=>{document.querySelectorAll("#tabs button,section").forEach(e=>e.classList.remove("on"));b.classList.add("on");document.getElementById(b.dataset.t).classList.add("on")});
const bar=p=>\`<div class="bar"><div style="width:\${p[0]*100}%;background:var(--h)">\${pct(p[0])}</div><div style="width:\${p[1]*100}%;background:var(--d)">\${pct(p[1])}</div><div style="width:\${p[2]*100}%;background:var(--a)">\${pct(p[2])}</div></div>\`;
const NOW=Date.now(),UP=D.upcoming.filter(m=>!m.ts||m.ts+2*3600e3>NOW);
document.getElementById("upGrid").innerHTML=UP.length?UP.map(m=>\`<div class="card">
<div class="meta">\${m.cup?'<b style="color:#d97706">'+m.cup+'</b> · ':""}\${m.lg?'<b style="color:var(--h)">'+m.lg+'</b> · ':""}\${m.date} \${m.time||""}\${m.ts&&m.ts<=NOW?' · <b style="color:var(--a)">진행 중</b>':""}</div><div class="teams"><span>\${m.home}</span><span>\${m.away}</span></div>
<div><span class="lbl">모델</span></div>\${bar(m.p)}\${m.market?'<div><span class="lbl">시장</span></div>'+bar(m.market):""}
<table><tr><th></th><th>홈</th><th>무</th><th>원정</th></tr>
\${m.odds?\`<tr><td class="l">배당</td>\${m.odds.map(o=>"<td>"+f2(o)+"</td>").join("")}</tr><tr><td class="l">EV</td>\${m.ev.map(e=>\`<td><span class="ev \${e>=D.edge?"pos":"neg"}">\${e>0?"+":""}\${(e*100).toFixed(1)}%</span></td>\`).join("")}</tr>\`:""}
</table><div class="meta" style="margin:8px 0 0">예상 득점 \${f2(m.lh)} : \${f2(m.la)} · 최빈 스코어 \${m.score} · 2.5골 오버 \${pct(m.over)}</div>\${bmHtml(m.bm)}</div>\`).join(""):'<div class="card">남은 경기가 없습니다. <code>node build.mjs</code>로 새 일정을 받아오세요.</div>';
document.getElementById("tbl").innerHTML="<tr><th>#</th><th class='l'>팀</th><th>경기</th><th>승</th><th>무</th><th>패</th><th>득실</th><th>승점</th><th class='l'>최근 5</th><th>공격</th><th>수비</th></tr>"+D.standings.map((t,i)=>\`<tr><td>\${i+1}</td><td class="l">\${t.team}</td><td>\${t.p}</td><td>\${t.w}</td><td>\${t.d}</td><td>\${t.l}</td><td>\${t.gf}:\${t.ga}</td><td><b>\${t.pts}</b></td><td class="l">\${t.form.map(r=>\`<span class="f f\${r}">\${{W:"승",D:"무",L:"패"}[r]}</span>\`).join("")}</td><td>\${f2(t.att)}</td><td>\${f2(t.def)}</td></tr>\`).join("");
(()=>{const R=D.results,P=R.filter(r=>r.pred),ok=P.filter(r=>r.pred.ok).length;
document.getElementById("rsK").innerHTML=[["경기 수",R.length],["모델 예측 적중",P.length?ok+" / "+P.length:"-"],["적중률",P.length?pct(ok/P.length):"-"],["가장 최근 경기",R[0]?R[0].date:"-"]].map(([k,v])=>\`<div class="card kpi"><div class="k">\${k}</div><div class="v" style="font-size:20px">\${v}</div></div>\`).join("");
const g={};R.forEach(r=>(g[r.date]??=[]).push(r));
document.getElementById("rsList").innerHTML=Object.entries(g).map(([d,ms])=>\`<div class="card"><b>\${d}</b><table>\${ms.map(r=>\`<tr><td class="l" style="width:60px;color:var(--mut)">\${r.time}\${r.lg||r.cup?'<br><small style="font-size:10px">'+(r.cup?r.cup.replace(/^\\S+ /,"")+' ':'')+(r.lg||'')+'</small>':""}</td><td style="width:38%;\${r.ftr==="H"?"font-weight:700":""}">\${r.home}</td><td style="width:70px;text-align:center"><b>\${r.hg} : \${r.ag}</b></td><td class="l" style="\${r.ftr==="A"?"font-weight:700":""}">\${r.away}</td><td>\${r.pred?\`<span class="ev \${r.pred.ok?"pos":"neg"}">예측 \${"홈무원"[r.pred.pick]} \${pct(r.pred.p[r.pred.pick])} \${r.pred.ok?"✓":"✗"}</span>\`:""}</td></tr>\`).join("")}</table></div>\`).join("");})();
const B=D.bt;
document.getElementById("upsT").innerHTML="<tr><th class='l'>전략</th><th>베팅</th><th>적중</th><th>적중률</th><th>평균 배당</th><th>손익</th><th>ROI</th></tr>"+[["승/패 역배","win"],["무승부 역배","draw"],["둘 다","both"]].map(([n,k])=>{const o=B.ups[k];return \`<tr><td class="l">\${n}</td><td>\${o.bets}</td><td>\${o.wins}</td><td>\${o.bets?pct(o.wins/o.bets):"-"}</td><td>\${f2(o.avgOdd)}</td><td>\${(o.profit>0?"+":"")+o.profit.toFixed(1)}</td><td style="color:var(--\${o.roi>=0?"good":"bad"})"><b>\${(o.roi>0?"+":"")+(o.roi*100).toFixed(1)}%</b></td></tr>\`}).join("");
document.getElementById("kpis").innerHTML=[["검증 경기",B.n],["베팅 수",B.bets],["적중률",B.bets?pct(B.wins/B.bets):"-"],["ROI",(B.roi>0?"+":"")+(B.roi*100).toFixed(1)+"%"],["Brier 모델",B.n?B.brierM.toFixed(3):"-"],["Brier 시장",B.n?B.brierK.toFixed(3):"-"]].map(([k,v])=>\`<div class="card kpi"><div class="k">\${k}</div><div class="v">\${v}</div></div>\`).join("");
(()=>{const s=document.getElementById("chart"),L=B.log;if(!L.length)return;const W=s.clientWidth||800,H=220,p=30;const ys=[0,...L.map(x=>x.bank)],mn=Math.min(...ys),mx=Math.max(...ys,mn+1);
const X=i=>p+i*(W-2*p)/Math.max(1,L.length),Y=v=>H-p-(v-mn)*(H-2*p)/(mx-mn);s.setAttribute("viewBox",\`0 0 \${W} \${H}\`);
const pts=ys.map((v,i)=>X(i)+","+Y(v)).join(" ");const last=ys.at(-1);
s.innerHTML=\`<line x1="\${p}" x2="\${W-p}" y1="\${Y(0)}" y2="\${Y(0)}" stroke="var(--line)"/><polyline fill="none" stroke="\${last>=0?"var(--good)":"var(--bad)"}" stroke-width="2" points="\${pts}"/><text x="\${p}" y="\${Y(0)-4}" font-size="11" fill="var(--mut)">0</text><text x="\${W-p}" y="\${Y(last)-6}" font-size="12" text-anchor="end" fill="var(--ink)">\${last>0?"+":""}\${last}</text>\`})();
document.getElementById("btl").innerHTML="<tr><th class='l'>날짜</th><th class='l'>경기</th><th>선택</th><th>배당</th><th>EV</th><th>결과</th><th>누적</th></tr>"+B.log.slice().reverse().map(x=>\`<tr><td class="l">\${x.date}</td><td class="l">\${x.match}</td><td>\${x.pick}</td><td>\${f2(x.odd)}</td><td>+\${(x.ev*100).toFixed(1)}%</td><td style="color:var(--\${x.win?"good":"bad"})">\${x.win?"적중":"실패"}</td><td>\${x.bank}</td></tr>\`).join("");
}
render(location.hash.slice(1));
(()=>{const row=(p,ev)=>\`<tr><td class="l">\${p.date.slice(5)} \${(p.time||"").replace(" (한국시간)","")}</td><td class="l"><span class="lbl" style="width:auto">\${p.lname}</span><br>\${p.home} vs \${p.away}</td><td class="l"><b>\${p.side}</b> 승</td><td>\${pct(p.model)}</td><td>\${pct(p.market)}</td><td><b>\${f2(p.odd)}</b></td>\${ev!=null?\`<td><span class="ev pos">+\${(ev*100).toFixed(0)}%</span></td>\`:""}</tr>\`;
const head=ev=>\`<tr><th class="l">한국시간</th><th class="l">경기</th><th class="l">추천</th><th>모델</th><th>시장</th><th>배당</th>\${ev?"<th>EV</th>":""}</tr>\`;
document.getElementById("tPick").innerHTML=\`<b style="font-size:16px">⭐ 오늘의 추천</b> <span class="meta">\${TD.label}</span>\`+(TD.picks.length?\`<table>\${head(0)}\${TD.picks.map(p=>row(p)).join("")}</table>\`:'<p class="meta">이 시간대에 조건에 맞는 경기가 없습니다.</p>')+'<p class="note" style="margin:8px 0 0">기준: 모델과 시장이 같은 팀의 승리를 고른 경기 중 둘 다 확률이 높은 순. 기본 2경기, 3번째는 둘 다 60% 이상일 때만.</p>';
document.getElementById("tUp").innerHTML=\`<b style="font-size:16px">🔥 역배당 후보</b>\`+(TD.upsets.length?\`<table>\${head(1)}\${TD.upsets.map(u=>row(u,u.ev)).join("")}</table>\`:'<p class="meta">조건에 맞는 역배 후보가 없습니다.</p>')+'<p class="note" style="margin:8px 0 0">기준: 배당 2.5 이상, 모델 30% 이상, 시장보다 5%p 이상 높게 본 경기(EV 순 최대 2경기). 지는 날이 더 많습니다. 결장 소식을 꼭 확인하세요.</p>';
const H=TD.hist,stat=(A,l)=>{const F=A.filter(h=>h.win!==null),W=F.filter(h=>h.win).length,pr=F.reduce((s,h)=>s+(h.win?h.odd-1:-1),0);return [[l+" 추천",A.length],[l+" 적중",W+" / "+F.length+(F.length?" ("+pct(W/F.length)+")":"")],[l+" 손익",(pr>0?"+":"")+pr.toFixed(2)+"단위"+(F.length?" ("+(pr>0?"+":"")+(pr/F.length*100).toFixed(0)+"%)":"")]]};
document.getElementById("hK").innerHTML=[...stat(H.filter(h=>h.kind==="pick"),"⭐ 일반"),...stat(H.filter(h=>h.kind==="upset"),"🔥 역배")].map(([k,v])=>\`<div class="card kpi"><div class="k">\${k}</div><div class="v" style="font-size:18px">\${v}</div></div>\`).join("");
const g={};H.slice().reverse().forEach(h=>(g[h.slate]??=[]).push(h));
document.getElementById("hList").innerHTML=Object.keys(g).length?Object.entries(g).map(([d,hs])=>{const f=hs.filter(h=>h.win!==null),w=f.filter(h=>h.win).length;return \`<div class="card"><b>\${d}</b> <span class="meta">\${f.length?w+"/"+f.length+" 적중":"결과 대기"}</span><table>\${hs.map(h=>\`<tr><td class="l">\${h.kind==="upset"?"🔥":"⭐"} <span class="lbl" style="width:auto">\${h.lname}</span> \${h.home} vs \${h.away}</td><td class="l"><b>\${h.side}</b> 승</td><td>\${pct(h.model)}</td><td>\${f2(h.odd)}</td><td>\${h.win===null?'<span class="lbl">대기</span>':\`\${h.hg}:\${h.ag} <b style="color:var(--\${h.win?"good":"bad"})">\${h.win?"적중":"실패"}</b>\`}</td></tr>\`).join("")}</table></div>\`}).join(""):'<div class="card">아직 기록이 없습니다.</div>';})();
</script></body></html>`;
writeFileSync("index.html", html);
