// 추천 시간대 나누기 (한국시간)
//  - 아침(08~18시 실행): 그날 묶음 중 19:30 전에 시작하는 경기 (NBA 오전 경기, J1 등)
//  - 저녁(19~21시 실행): 19:30 ~ 다음날 08:59 경기 (유럽 축구, 새벽 NBA)
//  - 22시 이후 ~ 08시 전: 추천 안 만듦 (결과만 채움)
const H = new Date(Date.now() + 9 * 3600e3).getUTCHours();
export const SES = H >= 8 && H < 19 ? "am" : H >= 19 && H < 22 ? "pm" : null;
const kstDate = ms => { const k = new Date(ms + 9 * 3600e3); return `${k.getUTCFullYear()}-${String(k.getUTCMonth() + 1).padStart(2, "0")}-${String(k.getUTCDate()).padStart(2, "0")}`; };
const slate = kstDate(Date.now() + 2 * 3600e3);
const CUT = Date.parse(slate + "T19:30:00+09:00");
export const inSes = ts => SES === "am" ? ts < CUT : SES === "pm" ? ts >= CUT : false;
// 이 시간대 추천이 이미 저장됐나 (시간대 표시 없는 예전 기록은 하루 전체로 봄)
export const done = (h, s) => h.slate === s && (!h.ses || h.ses === SES);
export const SES_LABEL = { am: "아침", pm: "저녁" };
