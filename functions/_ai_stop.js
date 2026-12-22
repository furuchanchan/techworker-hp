// AI の答えが最後まで書けずに止まったときの記録。答えを使ってよいのは stop_reason が end_turn のときだけで、
// max_tokens（長さの上限）・refusal（断り）・schema_enforcement_failed（決めた形にならない）などの返事は、読めても途中なので使わない。
// Pages のログは後から数えられないので、回数を KV ASSESS_LIMIT にも残す（キー stop:<窓口>:<理由>:<UTC の日付>、90日）。質問や答えの中身は残さない。
export async function recordStop(env, where, reason) {
  console.error('ai stop', where, reason);
  if (!env.ASSESS_LIMIT) return;
  const key = `stop:${where}:${reason}:${new Date().toISOString().slice(0, 10)}`;
  try {
    const n = parseInt(await env.ASSESS_LIMIT.get(key), 10) || 0;
    await env.ASSESS_LIMIT.put(key, String(n + 1), { expirationTtl: 90 * 86400 });
  } catch (e) {
    console.error('ai stop count', where, e.name);
  }
}
