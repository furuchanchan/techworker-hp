// 質問の窓の1日の上限の確かめ。1問が約$0.19 なので、上限を超えた質問は AI に送らない（2026-12-27）。
// Anthropic への送信は偽の fetch で受け、KV は手元の Map で代える。実行: node --test scripts/test_ask_limit.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost } from '../functions/api/ask.js';

const KNOWLEDGE = JSON.stringify({ service: '見本', items: [{ id: 'a', url: 'https://techworker.co.jp/a', title: '題', page: '頁', text: '本文' }] });
const OUT = JSON.stringify({ points: [], answer: '答え', title: '題', sources: ['a'], unknown: false, cta: 'none', next: [] });

async function send(ips, kv) {
  const saved = globalThis.fetch;
  let ai = 0;
  globalThis.fetch = async () => { ai++; return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: OUT }] })); };
  try {
    const got = [];
    for (const ip of ips) {
      const request = new Request('https://techworker.co.jp/api/ask', {
        method: 'POST', headers: { Origin: 'https://techworker.co.jp', 'CF-Connecting-IP': ip }, body: JSON.stringify({ messages: [{ role: 'user', text: '質問' }] }),
      });
      const res = await onRequestPost({ request, env: { ANTHROPIC_API_KEY: 'k', ASSESS_LIMIT: kv, ASSETS: { fetch: async () => new Response(KNOWLEDGE) } } });
      got.push([res.status, (await res.json()).reason]);
    }
    return { got, ai };
  } finally { globalThis.fetch = saved; }
}
const store = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };

test('全体で1日75回まで。76回目からは AI に送らず 429 を返す', async () => {
  const r = await send(Array.from({ length: 78 }, (_, i) => `10.0.0.${i}`), store());
  assert.equal(r.ai, 75);
  assert.ok(r.got.slice(0, 75).every(([s]) => s === 200));
  assert.deepEqual(r.got.slice(75), Array(3).fill([429, 'rate_limited']));
});

test('1つの IP からは1日20回まで。ほかの IP は続けて聞ける', async () => {
  const r = await send([...Array(21).fill('10.0.0.1'), '10.0.0.2'], store());
  assert.equal(r.ai, 21);
  assert.deepEqual(r.got[20], [429, 'rate_limited']);
  assert.equal(r.got[21][0], 200);
});

test('数を覚える KV が無ければ、AI に送らない', async () => {
  const r = await send(['10.0.0.1'], undefined);
  assert.equal(r.ai, 0);
  assert.equal(r.got[0][0], 429);
});
