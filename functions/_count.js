// 上限より少ない時だけ1を足し、足せたら新しい数を、上限なら null を返す。1つの文なので、同時に来ても上限を超えない（KV の読んでから書く数え方は、同時の分を数え落とす）。
// 表は D1「techworker-inquiries」の ask_counts（scripts/ask_counts.sql）。前の日までの行は、下の overDayLimit がその日の最初の1回で消す
const COUNT_UP = 'INSERT INTO ask_counts (day, who, n) VALUES (?1, ?2, 1) ON CONFLICT (day, who) DO UPDATE SET n = n + 1 WHERE n < ?3 RETURNING n';
export const countUp = (db, day, who, cap) => db.prepare(COUNT_UP).bind(day, who, cap).first('n');

// IP はそのまま残さない。日付と合わせ、秘密の鍵つきのハッシュにする（鍵が無いと、IP を総当たりして元に戻せるため）
async function hashIp(env, name, day, ip) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(env.ANTHROPIC_API_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`${name}:${day}:${ip}`));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// AI を呼ぶ窓口（name）の1日（UTC）の上限。Origin は偽れるので、これが課金の歯止め。数えられない時は投げるので、呼ぶ側は AI を呼ばない。
// IP の上限を先に見る。断った分が全体の数を減らさないようにするため
export async function overDayLimit(env, name, ip, perIp, all, waitUntil) {
  const db = env.INQUIRIES, day = new Date().toISOString().slice(0, 10);
  if (await countUp(db, day, `${name}:${await hashIp(env, name, day, ip || 'unknown')}`, perIp) === null) return true;
  const n = await countUp(db, day, `${name}:all`, all);
  if (n === 1) {
    const sweep = db.prepare('DELETE FROM ask_counts WHERE day < ?1').bind(day).run().catch((e) => console.error('count sweep', String(e)));
    if (waitUntil) waitUntil(sweep); else await sweep;
  }
  return n === null;
}
