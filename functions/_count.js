// 上限より少ない時だけ1を足し、足せたら新しい数を、上限なら null を返す。1つの文なので、同時に来ても上限を超えない（KV の読んでから書く数え方は、同時の分を数え落とす）。
// 表は D1「techworker-inquiries」の ask_counts（scripts/ask_counts.sql）。前の日までの行は、質問の窓（api/ask.js）がその日の最初の質問の時に消す
const COUNT_UP = 'INSERT INTO ask_counts (day, who, n) VALUES (?1, ?2, 1) ON CONFLICT (day, who) DO UPDATE SET n = n + 1 WHERE n < ?3 RETURNING n';
export const countUp = (db, day, who, cap) => db.prepare(COUNT_UP).bind(day, who, cap).first('n');
