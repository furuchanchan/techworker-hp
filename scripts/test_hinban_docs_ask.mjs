// functions/api/hinban-docs-ask.js の確かめ。資料と Anthropic への送信は偽の fetch で受け、KV は手元の Map で代える（本物の API も KV も使わない）。
// 実行: node --test scripts/test_hinban_docs_ask.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequestPost, onRequestOptions, UNKNOWN, costMicroUsd } from '../functions/api/hinban-docs-ask.js';

const ORIGIN = 'https://hinban.techworker.co.jp';
let seq = 0;
// 試験ごとに別の合言葉にする（関数は資料を5分覚えておくため）
const token = () => (0xa000000000000000n + BigInt(++seq)).toString(16);
// Docs の頁の URL は合言葉の道筋に入るので、資料は合言葉ごとに作る
const CORPUS = (t) => ({
  version: 1,
  deck: { title: 'ヒンバンAI サービス概要資料', pages: 3, sha256: 'abc', date: '2026年12月11日版' },
  pages: [
    { n: 1, title: '表紙', text: 'ヒンバンAI', img: 'deck/p01.webp' },
    { n: 22, title: '実際の操作画面 ② 原本とAI候補の照合', text: '原本の行とAIの候補を並べて確かめる', img: 'deck/p22.webp' },
    { n: 34, title: '進め方と料金', text: '事前デモは無料・60分', img: 'deck/p34.webp' },
  ],
  docs: [
    { id: 'D01', title: '商談で伺った現場の声', url: `/docs/${t}/voices/`, text: '社名と人名は伏せています。「特定の商社がいいんです」' },
    { id: 'D02', title: '流通の地図', url: `/docs/${t}/insights/map/`, text: '卸売業の電子の受発注は40.3%' },
  ],
});
const GROUNDED = { grounded: true, statements: [
  { sourceIds: ['P22'], text: '原本の行とAIの候補を並べて確かめます。' },
  { sourceIds: ['P34', 'P22'], text: '事前デモは無料で60分です。' },
  { sourceIds: ['D02'], text: '卸売業の電子の受発注は40.3%です。' },
] };

// 回数を数える D1（手元の SQLite）は、KV と1組で作る
const COUNTS = readFileSync(new URL('./ask_counts.sql', import.meta.url), 'utf8');
class FakeKV {
  constructor() {
    this.m = new Map(); this.puts = [];
    const db = this.db = new DatabaseSync(':memory:'); db.exec(COUNTS);
    this.d1 = { prepare: (sql) => ({ bind: (...v) => ({ first: async (c) => db.prepare(sql).get(...v)?.[c] ?? null, run: async () => db.prepare(sql).run(...v) }) }) };
  }
  async get(k) { return this.m.has(k) ? this.m.get(k) : null; }
  async put(k, v, o) { this.m.set(k, v); this.puts.push({ k, v, o }); }
}

function fakeFetch({ answer = GROUNDED, corpus = CORPUS, corpusStatus = 200, status = 200, stop = 'end_turn' } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null, headers: init.headers });
    const m = /\/docs\/([0-9a-f]{16})\/ask\/corpus\.json$/.exec(String(url));
    if (m) return new Response(JSON.stringify(typeof corpus === 'function' ? corpus(m[1]) : corpus), { status: corpusStatus });
    return new Response(JSON.stringify({ stop_reason: stop, content: [{ type: 'text', text: JSON.stringify(answer) }],
      usage: { input_tokens: 1000, cache_read_input_tokens: 20000, output_tokens: 300 } }), { status });
  };
  return calls;
}

const body = (t, extra = {}) => ({ conversationId: crypto.randomUUID(), question: '照合の画面は？', history: [], page: `/docs/${t}/ask/`, ...extra });

async function post(b, { kv = new FakeKV(), ip = '203.0.113.5', origin = ORIGIN, env = {} } = {}) {
  const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip };
  if (origin) headers.Origin = origin;
  const request = new Request('https://techworker.co.jp/api/hinban-docs-ask', { method: 'POST', headers, body: typeof b === 'string' ? b : JSON.stringify(b) });
  const pending = [];
  const res = await onRequestPost({ request, env: { ANTHROPIC_API_KEY: 'k', ASSESS_LIMIT: kv, INQUIRIES: kv?.d1, ...env }, waitUntil: (p) => pending.push(p) });
  await Promise.all(pending);
  return res;
}

test('資料の頁と Docs の頁だけを根拠に答え、参照した頁を種類と番号つきで返す', async () => {
  const t = token(), kv = new FakeKV();
  const calls = fakeFetch();
  const res = await post(body(t), { kv });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  const got = await res.json();
  assert.equal(got.grounded, true);
  assert.equal(got.answer, '原本の行とAIの候補を並べて確かめます。［1］\n\n事前デモは無料で60分です。［2］［1］\n\n卸売業の電子の受発注は40.3%です。［3］');
  assert.deepEqual(got.sources, [
    { kind: 'deck', page: 22, title: '実際の操作画面 ② 原本とAI候補の照合', img: 'deck/p22.webp' },
    { kind: 'deck', page: 34, title: '進め方と料金', img: 'deck/p34.webp' },
    { kind: 'docs', title: '流通の地図', url: `/docs/${t}/insights/map/` },
  ]);
  assert.equal(calls[0].url, `${ORIGIN}/docs/${t}/ask/corpus.json`);
  const api = calls[1].body;
  assert.equal(calls[1].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(api.model, 'claude-sonnet-5-5');
  assert.equal(api.output_config.format.type, 'json_schema');
  assert.equal(api.system[1].cache_control.type, 'ephemeral');
  assert.match(api.system[1].text, /"id":"P22"/);
  assert.match(api.system[1].text, /"id":"D01"/);
  assert.match(api.system[0].text, /社名と名前は伏せています/);
  // 合言葉・IP は AI にも記録にも渡さない（Docs の頁の URL も AI には渡さない）
  assert.doesNotMatch(JSON.stringify(api), new RegExp(t));
  const log = kv.puts.find((p) => p.k.startsWith('hd:q:'));
  assert.ok(log);
  assert.doesNotMatch(log.v, new RegExp(`${t}|203\\.0\\.113\\.5`));
  assert.deepEqual(JSON.parse(log.v).pages, [22, 34, 'insights/map/']);
  // 使った額を月の欄に足す
  const month = new Date().toISOString().slice(0, 7);
  assert.equal(kv.m.get(`hd:usd:${month}`), String(costMicroUsd({ input_tokens: 1000, cache_read_input_tokens: 20000, output_tokens: 300 })));
});

test('資料に根拠が無ければ「資料にありません」と返す', async () => {
  fakeFetch({ answer: { grounded: false, statements: [] } });
  const got = await (await post(body(token(), { question: '御社の売上は？' }))).json();
  assert.equal(got.grounded, false);
  assert.equal(got.answer, UNKNOWN);
  assert.ok(got.answer.startsWith('資料にありません'));
  assert.deepEqual(got.sources, []);
});

test('資料に無い頁を出典にした答えは捨てる', async () => {
  fakeFetch({ answer: { grounded: true, statements: [{ sourceIds: ['P99'], text: '作り話です。' }] } });
  const res = await post(body(token()));
  assert.equal(res.status, 502);
  assert.equal((await res.json()).code, 'ANSWER_UNAVAILABLE');
});

test('URL や出典番号を本文に書いた答えは捨てる', async () => {
  fakeFetch({ answer: { grounded: true, statements: [{ sourceIds: ['P22'], text: 'くわしくは https://example.com を見てください。' }] } });
  assert.equal((await post(body(token()))).status, 502);
});

test('Docs の画面以外から来た質問は断る', async () => {
  fakeFetch();
  const res = await post(body(token()), { origin: 'https://evil.example' });
  assert.equal(res.status, 403);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
});

test('page が Docs の質問の頁でなければ断り、資料も読まない', async () => {
  const calls = fakeFetch();
  for (const page of ['/docs/xyz/ask/', '/docs/bd758d9eb982ce3b/', 'https://evil.example/docs/bd758d9eb982ce3b/ask/', '/docs/bd758d9eb982ce3b/ask/../../x']) {
    const res = await post(body(token(), { page }));
    assert.equal(res.status, 400, page);
  }
  assert.equal(calls.length, 0);
});

test('長すぎる質問・崩れた会話の履歴は断る', async () => {
  fakeFetch();
  assert.equal((await post(body(token(), { question: 'あ'.repeat(501) }))).status, 400);
  assert.equal((await post(body(token(), { history: [{ question: 'a' }] }))).status, 400);
  assert.equal((await post(body(token(), { conversationId: 'x' }))).status, 400);
});

test('資料が見つからない合言葉では AI を呼ばず、回数も数えない', async () => {
  const kv = new FakeKV();
  const calls = fakeFetch({ corpusStatus: 404 });
  const res = await post(body(token()), { kv });
  assert.equal(res.status, 502);
  assert.equal(calls.length, 1);
  assert.equal(kv.puts.length, 0);
});

test('1つの IP で1日20回を超えると断る', async () => {
  const kv = new FakeKV(), t = token();
  const calls = fakeFetch();
  for (let i = 0; i < 20; i++) assert.equal((await post(body(t), { kv })).status, 200);
  const res = await post(body(t), { kv });
  assert.equal(res.status, 429);
  assert.equal((await res.json()).code, 'RATE_LIMITED');
  assert.equal(calls.filter((c) => c.url.includes('anthropic')).length, 20);
  // 別の IP なら通る
  assert.equal((await post(body(t), { kv, ip: '198.51.100.7' })).status, 200);
});

test('全体で1日200回を超えると断る', async () => {
  const kv = new FakeKV();
  kv.db.prepare('INSERT INTO ask_counts VALUES (?, ?, 200)').run(new Date().toISOString().slice(0, 10), 'hinban-docs-ask:all');
  fakeFetch();
  assert.equal((await post(body(token()), { kv })).status, 429);
});

test('月の利用額が $20 に届いたら AI を呼ばない', async () => {
  const kv = new FakeKV();
  kv.m.set(`hd:usd:${new Date().toISOString().slice(0, 7)}`, String(20e6));
  const calls = fakeFetch();
  const res = await post(body(token()), { kv });
  assert.equal(res.status, 429);
  assert.equal((await res.json()).code, 'MONTH_CAP');
  assert.equal(calls.filter((c) => c.url.includes('anthropic')).length, 0);
});

test('AI が途中で切れた・エラーのときは 502 で、使った額は数える', async () => {
  const kv = new FakeKV();
  fakeFetch({ stop: 'max_tokens' });
  assert.equal((await post(body(token()), { kv })).status, 502);
  assert.ok(Number(kv.m.get(`hd:usd:${new Date().toISOString().slice(0, 7)}`)) > 0);
  fakeFetch({ status: 529 });
  assert.equal((await post(body(token()))).status, 502);
});

test('鍵か KV が無いときは受け付けない', async () => {
  fakeFetch();
  assert.equal((await post(body(token()), { env: { ANTHROPIC_API_KEY: '' } })).status, 503);
});

test('崩れた資料は使わない', async () => {
  fakeFetch({ corpus: (t) => ({ ...CORPUS(t), pages: [{ n: 1, title: 'x', text: 'y', img: '../secret' }] }) });
  assert.equal((await post(body(token()))).status, 502);
});

test('Docs の頁が無い・別の合言葉や外の URL を指す資料は使わない', async () => {
  const bad = [
    (t) => { const c = CORPUS(t); delete c.docs; return c; },
    (t) => ({ ...CORPUS(t), docs: [{ id: 'D01', title: 'x', text: 'y', url: '/docs/bd758d9eb982ce3b/voices/' }] }),
    (t) => ({ ...CORPUS(t), docs: [{ id: 'D01', title: 'x', text: 'y', url: `https://evil.example/docs/${t}/` }] }),
    (t) => ({ ...CORPUS(t), docs: [{ id: 'D01', title: 'x', text: 'y', url: `/docs/${t}/"><script>` }] }),
    (t) => ({ ...CORPUS(t), docs: [{ id: 'X1', title: 'x', text: 'y', url: `/docs/${t}/voices/` }] }),
    (t) => ({ ...CORPUS(t), docs: [{ id: 'D01', title: 'x', text: 'y'.repeat(8001), url: `/docs/${t}/voices/` }] }),
  ];
  for (const corpus of bad) {
    fakeFetch({ corpus });
    assert.equal((await post(body(token()))).status, 502);
  }
});

test('Docs に無い頁を出典にした答えは捨てる', async () => {
  fakeFetch({ answer: { grounded: true, statements: [{ sourceIds: ['D99'], text: '作り話です。' }] } });
  assert.equal((await post(body(token()))).status, 502);
});

test('OPTIONS は Docs の画面にだけ許す', async () => {
  const ok = await onRequestOptions({ request: new Request('https://techworker.co.jp/api/hinban-docs-ask', { method: 'OPTIONS', headers: { Origin: ORIGIN } }) });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  const ng = await onRequestOptions({ request: new Request('https://techworker.co.jp/api/hinban-docs-ask', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }) });
  assert.equal(ng.headers.get('Access-Control-Allow-Origin'), null);
});
