// 質問の窓の1日の上限の確かめ。1問が約$0.19 なので、上限を超えた質問は、同時に大量に来ても AI に送らない（2026-12-27）。
// functions/api/ask.js を、wrangler に入っている手元の workerd（本番と同じ実行環境）で動かし、その中の D1 で数える。Anthropic への送信だけ偽の fetch で受ける。
// 実行: node --test scripts/test_ask_limit.mjs（wrangler は npx が取ってくる）
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync, realpathSync } from 'node:fs';

const WRANGLER = 'wrangler@3.90.0'; // test_functions_build.mjs と同じ版
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const SCHEMA = read('ask_counts.sql').replace(/--.*$/gm, '').replace(/\s+/g, ' ').trim();

// workerd の中で、渡された IP の数だけ同時に onRequestPost を呼ぶ。now は今の時刻、d1 は D1 の状態（ok・down・none）
const DRIVER = `
import { onRequestPost } from './functions/api/ask.js';
const RealDate = Date;
const KNOWLEDGE = JSON.stringify({ service: '見本', items: [{ id: 'a', url: 'https://techworker.co.jp/a', title: '題', page: '頁', text: '本文' }] });
const OUT = JSON.stringify({ points: [], answer: '答え', title: '題', sources: ['a'], unknown: false, cta: 'none', next: [] });
let ai = 0;
globalThis.fetch = async (url) => {
  if (String(url) !== 'https://api.anthropic.com/v1/messages') throw new Error('知らない送り先 ' + url);
  ai++;
  return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: OUT }] }));
};
const down = { prepare: () => ({ bind: () => ({ first: async () => { throw new Error('D1_ERROR: overloaded'); } }) }) };
export default { async fetch(req, env, ctx) {
  if (req.method === 'GET') { const n = ai; ai = 0; return Response.json(n); }
  const { ips, now, d1 } = await req.json();
  globalThis.Date = now ? class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(now); } } : RealDate;
  const e = {
    ANTHROPIC_API_KEY: 'k', ASSESS_LIMIT: { get: async () => null, put: async () => {} },
    INQUIRIES: { ok: env.INQUIRIES, down }[d1], ASSETS: { fetch: async () => new Response(KNOWLEDGE) },
  };
  return Response.json(await Promise.all(ips.map(async (ip) => {
    const request = new Request('https://techworker.co.jp/api/ask', {
      method: 'POST', headers: { Origin: 'https://techworker.co.jp', 'CF-Connecting-IP': ip }, body: JSON.stringify({ messages: [{ role: 'user', text: '質問' }] }),
    });
    const res = await onRequestPost({ request, env: e, waitUntil: (p) => ctx.waitUntil(p) });
    return res.status + ' ' + ((await res.json()).reason || 'ok');
  })));
} };`;

let mf, db;
before(async () => {
  const bin = execFileSync('npx', ['--yes', '-p', WRANGLER, 'which', 'wrangler'], { encoding: 'utf8' }).trim();
  const { Miniflare } = createRequire(realpathSync(bin))('miniflare');
  mf = new Miniflare({
    compatibilityDate: '2024-11-01', d1Databases: ['INQUIRIES'], modulesRoot: '/',
    modules: [
      { type: 'ESModule', path: '/driver.mjs', contents: DRIVER },
      { type: 'ESModule', path: '/functions/api/ask.js', contents: read('../functions/api/ask.js') },
      { type: 'ESModule', path: '/functions/_ai_stop.js', contents: read('../functions/_ai_stop.js') },
      { type: 'ESModule', path: '/functions/_count.js', contents: read('../functions/_count.js') },
    ],
  });
  db = await mf.getD1Database('INQUIRIES');
});
after(() => mf?.dispose());
beforeEach(async () => { await db.exec('DROP TABLE IF EXISTS ask_counts'); await db.exec(SCHEMA); });

// ips の数だけ、25本ずつに分けて同時に送る。ai は AI まで届いた数、got は返った番号と理由の数
async function flood(ips, { now, d1 = 'ok' } = {}) {
  const parts = [];
  for (let i = 0; i < ips.length; i += 25) parts.push(ips.slice(i, i + 25));
  const all = (await Promise.all(parts.map(async (p) => (await mf.dispatchFetch('http://t/', { method: 'POST', body: JSON.stringify({ ips: p, now, d1 }) })).json()))).flat();
  const got = {};
  for (const k of all) got[k] = (got[k] || 0) + 1;
  return { ai: await (await mf.dispatchFetch('http://t/')).json(), got };
}
const rows = async () => (await db.prepare('SELECT day, who, n FROM ask_counts ORDER BY day, who').all()).results;
const total = async () => (await rows()).find((r) => r.who === 'ask:all')?.n;
const many = (n, from = 0) => Array.from({ length: n }, (_, i) => `10.0.${Math.floor((from + i) / 250)}.${(from + i) % 250}`);

test('200本を同時に送っても、AI まで届くのは75回ちょうど', async () => {
  const r = await flood(many(200));
  assert.equal(r.ai, 75);
  assert.deepEqual(r.got, { '200 ok': 75, '429 rate_limited': 125 });
  assert.equal(await total(), 75);
});

test('1つの IP から50本を同時に送ると20回ちょうど。断った分は全体の数を減らさない', async () => {
  const r = await flood(Array(50).fill('10.0.0.1'));
  assert.equal(r.ai, 20);
  assert.equal(await total(), 20);
  assert.equal((await flood(many(60, 10))).ai, 55);
});

test('IP は、そのままでも、鍵の無いハッシュでも残さない。日が違えば別の値になる', async () => {
  const who = async () => (await rows()).find((r) => r.who !== 'ask:all').who;
  await flood(['10.0.0.1'], { now: Date.parse('2027-01-05T12:00:00Z') });
  const a = await who();
  assert.match(a, /^ask:[0-9a-f]{64}$/);
  assert.notEqual(a, 'ask:' + createHash('sha256').update('ask:2027-01-05:10.0.0.1').digest('hex'));
  await flood(['10.0.0.1'], { now: Date.parse('2027-01-06T12:00:00Z') });
  assert.notEqual(await who(), a);
});

test('日付（UTC）が変わると数え直し、前の日の行は消える', async () => {
  assert.equal((await flood(many(80), { now: Date.parse('2027-01-05T23:59:59Z') })).ai, 75);
  assert.equal((await flood(['10.0.0.1'], { now: Date.parse('2027-01-06T00:00:00Z') })).ai, 1);
  assert.deepEqual((await rows()).map((r) => [r.day, r.n]), [['2027-01-06', 1], ['2027-01-06', 1]]);
});

test('D1 の表が無い・D1 が落ちた・D1 がつながっていない時は、AI を呼ばない', async () => {
  await db.exec('DROP TABLE ask_counts');
  for (const d1 of ['ok', 'down', 'none']) assert.deepEqual(await flood(['10.0.0.1'], { d1 }), { ai: 0, got: { '503 limit_unavailable': 1 } }, d1);
});
