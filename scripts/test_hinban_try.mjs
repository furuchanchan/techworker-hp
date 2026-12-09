// functions/api/hinban-try.js の確かめ。Anthropic への送信は偽の fetch で受け、KV は手元の Map で代える（本物の API も KV も使わない）。
// 実行: node --test scripts/test_hinban_try.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost, onRequestOptions, RATE_LIMIT_MESSAGE } from '../functions/api/hinban-try.js';

const ORIGIN = 'https://hinban.techworker.co.jp';
// 1×1 の PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');

const AI_OUT = {
  title: '電材の見積依頼FAX・3行',
  autoLines: [{ raw: 'VVF2.0-3C 100m 5巻', code: 'VVF2.0-3C', qty: '5巻', note: '100m巻' }],
  pickLines: [{ raw: 'コンセント 白', reason: '型番の指定が無い', cands: ['WN1512SW', 'WN1302', 'WTF13314W', 'WN0000'] }],
};

class FakeKV {
  constructor() { this.m = new Map(); this.puts = []; }
  async get(k) { return this.m.has(k) ? this.m.get(k) : null; }
  async put(k, v, o) { this.m.set(k, v); this.puts.push({ k, v, o }); }
}

function fakeFetch(reply = { body: { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(AI_OUT) }], usage: { input_tokens: 1, output_tokens: 1 } } }) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, body: JSON.parse(init.body), headers: init.headers });
    if (reply instanceof Error) throw reply;
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200 });
  };
  return calls;
}

function post(body, { kv = new FakeKV(), ip = '203.0.113.5', origin = ORIGIN, env = {} } = {}) {
  const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip };
  if (origin) headers.Origin = origin;
  const request = new Request('https://techworker.co.jp/api/hinban-try', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return onRequestPost({ request, env: { ANTHROPIC_API_KEY: 'k', ASSESS_LIMIT: kv, ...env } });
}

test('画像を読み、autoLines と pickLines を返す。候補は3件までにそろえる', async () => {
  const calls = fakeFetch();
  const res = await post({ imageBase64: PNG, mediaType: 'image/png', industry: '電材卸' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  const got = await res.json();
  assert.equal(got.ok, true);
  assert.equal(got.title, '電材の見積依頼FAX・3行');
  assert.deepEqual(got.autoLines, AI_OUT.autoLines);
  assert.deepEqual(got.pickLines[0].cands, ['WN1512SW', 'WN1302', 'WTF13314W']);
  const api = calls[0].body;
  assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(api.messages[0].content[0].type, 'image');
  assert.equal(api.messages[0].content[0].source.media_type, 'image/png');
  assert.equal(api.messages[0].content[0].source.data, PNG);
  assert.equal(api.output_config.format.type, 'json_schema');
  assert.match(api.system, /「電材卸」の/);
});

test('PDF は document として渡し、data: の頭は外す', async () => {
  const calls = fakeFetch();
  const res = await post({ imageBase64: `data:application/pdf;base64,${PDF}`, mediaType: 'application/pdf' });
  assert.equal(res.status, 200);
  const block = calls[0].body.messages[0].content[0];
  assert.equal(block.type, 'document');
  assert.equal(block.source.data, PDF);
});

test('1つの IP あたり1日3回まで。4回目は 429 で決まった文を返し、AI を呼ばない', async () => {
  const kv = new FakeKV();
  const calls = fakeFetch();
  for (let i = 0; i < 3; i++) assert.equal((await post({ imageBase64: PNG, mediaType: 'image/png' }, { kv })).status, 200);
  const res = await post({ imageBase64: PNG, mediaType: 'image/png' }, { kv });
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { ok: false, error: 'rate_limited', message: RATE_LIMIT_MESSAGE });
  assert.equal(RATE_LIMIT_MESSAGE, '本日のお試し上限（3枚）に達しました。御社の帳票は無料の事前デモでまとめて確認できます。');
  assert.equal(calls.length, 3);
  // 別の IP は数えが別
  assert.equal((await post({ imageBase64: PNG, mediaType: 'image/png' }, { kv, ip: '198.51.100.7' })).status, 200);
});

test('KV のキーは ht:lim:<日付>:<IP のハッシュ>、TTL は 86400 秒。IP も画像も KV に残さない', async () => {
  const kv = new FakeKV();
  fakeFetch();
  await post({ imageBase64: PNG, mediaType: 'image/png' }, { kv });
  const day = new Date().toISOString().slice(0, 10);
  const lim = kv.puts.find((p) => p.k.startsWith('ht:lim:'));
  assert.match(lim.k, new RegExp(`^ht:lim:${day}:[0-9a-f]{24}$`));
  assert.equal(lim.o.expirationTtl, 86400);
  for (const p of kv.puts) {
    assert.ok(!p.k.includes('203.0.113.5') && !String(p.v).includes('203.0.113.5'));
    assert.ok(!String(p.v).includes(PNG.slice(0, 20)));
    assert.match(String(p.v), /^\d+$/);
  }
});

test('全体の1日の上限を超えたら、どの IP でも 429', async () => {
  const kv = new FakeKV();
  kv.m.set(`ht:all:${new Date().toISOString().slice(0, 10)}`, '200');
  const calls = fakeFetch();
  const res = await post({ imageBase64: PNG, mediaType: 'image/png' }, { kv });
  assert.equal(res.status, 429);
  assert.equal(calls.length, 0);
});

test('不正な入力は 400 で、回数を数えず AI も呼ばない', async () => {
  const kv = new FakeKV();
  const calls = fakeFetch();
  const big = Buffer.alloc(4 * 1024 * 1024 + 1).toString('base64');
  const cases = [
    ['not json', 'invalid_json'],
    [{ imageBase64: PNG, mediaType: 'image/gif' }, 'unsupported_type'],
    [{ imageBase64: PNG }, 'unsupported_type'],
    [{ mediaType: 'image/png' }, 'invalid_file'],
    [{ imageBase64: '###', mediaType: 'image/png' }, 'invalid_file'],
    [{ imageBase64: big, mediaType: 'image/jpeg' }, 'too_large'],
  ];
  for (const [body, error] of cases) {
    const res = await post(body, { kv });
    assert.equal(res.status, 400, error);
    assert.deepEqual(await res.json(), { ok: false, error }, error);
  }
  assert.equal(calls.length, 0);
  assert.equal(kv.puts.length, 0);
});

test('4MB ちょうどは受け付ける', async () => {
  fakeFetch();
  const res = await post({ imageBase64: Buffer.alloc(4 * 1024 * 1024).toString('base64'), mediaType: 'image/webp' });
  assert.equal(res.status, 200);
});

test('ほかのサイトからの呼び出しは 403。Origin が無ければ Referer で見る', async () => {
  const calls = fakeFetch();
  assert.equal((await post({ imageBase64: PNG, mediaType: 'image/png' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post({ imageBase64: PNG, mediaType: 'image/png' }, { origin: 'https://techworker.co.jp' })).status, 403);
  assert.equal((await post({ imageBase64: PNG, mediaType: 'image/png' }, { origin: null })).status, 403);
  assert.equal(calls.length, 0);
});

test('CORS の OPTIONS：ヒンバンAI のサイトにだけ許す', async () => {
  const opt = (origin) => onRequestOptions({ request: new Request('https://techworker.co.jp/api/hinban-try', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' } }) });
  const ok = await opt(ORIGIN);
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.match(ok.headers.get('Access-Control-Allow-Methods'), /POST/);
  assert.equal(ok.headers.get('Access-Control-Allow-Headers'), 'Content-Type');
  const ng = await opt('https://evil.example');
  assert.equal(ng.headers.get('Access-Control-Allow-Origin'), null);
});

test('鍵か KV が無ければ AI を呼ばずに 503', async () => {
  const calls = fakeFetch();
  assert.equal((await post({ imageBase64: PNG, mediaType: 'image/png' }, { env: { ANTHROPIC_API_KEY: undefined } })).status, 503);
  assert.equal((await post({ imageBase64: PNG, mediaType: 'image/png' }, { env: { ASSESS_LIMIT: undefined } })).status, 503);
  assert.equal(calls.length, 0);
});

test('AI の失敗・断り・JSON でない返事は 502', async () => {
  fakeFetch({ status: 529, body: { error: { type: 'overloaded_error' } } });
  assert.deepEqual(await (await post({ imageBase64: PNG, mediaType: 'image/png' })).json(), { ok: false, error: 'api_529' });
  fakeFetch({ body: { stop_reason: 'refusal', content: [] } });
  assert.deepEqual(await (await post({ imageBase64: PNG, mediaType: 'image/png' })).json(), { ok: false, error: 'refusal' });
  fakeFetch({ body: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'not json' }] } });
  assert.deepEqual(await (await post({ imageBase64: PNG, mediaType: 'image/png' })).json(), { ok: false, error: 'parse_failed' });
  fakeFetch(new TypeError('network'));
  const res = await post({ imageBase64: PNG, mediaType: 'image/png' });
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { ok: false, error: 'upstream_error' });
});
