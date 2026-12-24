// NBA 지난 경기 배당 (ESPN core API에 DraftKings 마감 배당이 남아 있음) → data/nba_odds_hist.json
// 과거 검증(backtest.mjs)에서 NBA 수익률·역배 검증용. 받은 경기는 다시 안 받음.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const F = "data/nba_odds_hist.json";
export async function nbaOddsHist(ids) {
  const C = existsSync(F) ? JSON.parse(readFileSync(F, "utf8")) : {};
  let n = 0;
  for (const id of ids) {
    if (id in C && (C[id] === null || "sp" in C[id])) continue; // 핸디캡(sp) 없는 예전 기록은 다시 받음
    try {
      const j = await (await fetch(`https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/${id}/competitions/${id}/odds`)).json();
      const i = j.items?.[0], h = i?.homeTeamOdds?.close?.moneyLine?.decimal ?? i?.homeTeamOdds?.current?.moneyLine?.decimal, a = i?.awayTeamOdds?.close?.moneyLine?.decimal ?? i?.awayTeamOdds?.current?.moneyLine?.decimal;
      const H = i?.homeTeamOdds, A = i?.awayTeamOdds, num = x => x == null || x === "" ? null : +String(x).replace("+", "");
      const sp = num(H?.close?.pointSpread?.american ?? H?.current?.pointSpread?.american); // 홈 기준 핸디 (예: -5.5 = 홈이 5.5점 이상 이겨야)
      const sh = H?.close?.spread?.decimal ?? H?.current?.spread?.decimal, sa = A?.close?.spread?.decimal ?? A?.current?.spread?.decimal;
      C[id] = h && a ? { h, a, sp, sh: sh ?? null, sa: sa ?? null, ou: i?.overUnder ?? null } : null; n++;
    } catch { /* 다음 실행 때 다시 */ }
    await new Promise(r => setTimeout(r, 150));
  }
  writeFileSync(F, JSON.stringify(C));
  if (n) console.log(`NBA 지난 배당 ${n}경기 받음`);
  return C;
}
