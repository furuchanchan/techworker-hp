// AI の答えが途中で止まったとき（stop_reason が end_turn 以外）の確かめ。Anthropic への送信は偽の fetch で受け、KV は手元の Map で代える。
// 実行: node --test scripts/test_ai_stop_reason.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ask from '../functions/api/ask.js';
import * as sokutou from '../functions/api/sokutou.js';
import * as hinbanTry from '../functions/api/hinban-try.js';
import * as assess from '../functions/assess.js';

const SECRET = '秘密の質問';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const LEDGER = readFileSync(new URL('../sokutou/ledger/demo.json', import.meta.url), 'utf8');
const KNOWLEDGE = JSON.stringify({ service: '見本', items: [{ id: 'a', url: 'https://techworker.co.jp/a', title: '題', page: '頁', text: '本文' }] });
const ASSETS = { fetch: async (u) => new Response(String(u.url || u).includes('ledger') ? LEDGER : KNOWLEDGE) };

// answer は形の整った答え。途中で止まった返事は、形が整っていても使わないことを確かめる
const TARGETS = {
  ask: { mod: ask, path: '/api/ask', field: 'reason', status: 502, body: { messages: [{ role: 'user', text: SECRET }] }, answer: { answer: '答え', sources: ['a'], unknown: false } },
  sokutou: { mod: sokutou, path: '/api/sokutou', field: 'reason', status: 502, body: { messages: [{ role: 'user', text: SECRET }] }, answer: { answer: '答え', products: [], specs: [], fit: [], conditions: '', unknown: false } },
  assess: { mod: assess, path: '/assess', field: 'reason', status: 200, body: { industry: SECRET, levelName: '認知', pct: 20, dims: [{ theme: '戦略', pct: 20 }] }, answer: { summary: '状況', useCases: [{ title: '題', detail: '中身' }] } },
  'hinban-try': { mod: hinbanTry, path: '/api/hinban-try', field: 'error', status: 502, origin: 'https://hinban.techworker.co.jp', body: { imageBase64: PNG, mediaType: 'image/png', industry: '電材卸' }, answer: { title: '題', autoLines: [], pickLines: [] } },
};

async function run(t, stop, text) {
  const m = new Map(), logs = [];
  const kv = { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } };
  const saved = { fetch: globalThis.fetch, error: console.error, log: console.log };
  globalThis.fetch = async (url) => {
    assert.equal(String(url), 'https://api.anthropic.com/v1/messages');
    return new Response(JSON.stringify({ stop_reason: stop, content: text === null ? [] : [{ type: 'text', text }], usage: {} }));
  };
  console.error = console.log = (...a) => logs.push(a.join(' '));
  try {
    const request = new Request('https://techworker.co.jp' + t.path, {
      method: 'POST', headers: { Origin: t.origin || 'https://techworker.co.jp', 'Content-Type': 'application/json' }, body: JSON.stringify(t.body),
    });
    const res = await t.mod.onRequestPost({ request, env: { ANTHROPIC_API_KEY: 'k', ASSESS_LIMIT: kv, ASSETS } });
    return { status: res.status, got: await res.json(), logs: logs.join('\n'), m };
  } finally {
    globalThis.fetch = saved.fetch; console.error = saved.error; console.log = saved.log;
  }
}

for (const [name, t] of Object.entries(TARGETS)) {
  const full = JSON.stringify(t.answer);

  test(`${name}：最後まで書けた答えは返し、停止の回数は数えない`, async () => {
    const r = await run(t, 'end_turn', full);
    assert.equal(r.got.ok, true, JSON.stringify(r.got));
    assert.equal([...r.m.keys()].some((k) => k.startsWith('stop:')), false);
  });

  for (const stop of ['max_tokens', 'schema_enforcement_failed', 'refusal', 'model_context_window_exceeded']) {
    test(`${name}：${stop} で止まった答えは見せず、理由だけを残す`, async () => {
      const reason = name === 'hinban-try' && stop === 'max_tokens' ? 'too_many_lines' : stop;
      for (const text of [full, full.slice(0, -5), null]) {
        const r = await run(t, stop, text);
        assert.equal(r.status, t.status);
        assert.deepEqual(r.got, { ok: false, ...(name === 'assess' ? { fallback: true } : {}), [t.field]: reason });
        const key = `stop:${name}:${stop}:${new Date().toISOString().slice(0, 10)}`;
        assert.equal(r.m.get(key), '1');
        assert.ok(r.logs.includes(stop));
        assert.equal(r.logs.includes(SECRET) || r.logs.includes('答え'), false);
      }
    });
  }
}
