// AI を呼ぶ3つの窓口（資料の質問・ソクトウ・診断）の1日の上限：同時に大量に来ても、上限を超えて AI を呼ばない。
// 2026-12-30 まで KV を読んでから書いて数えていて、同時の分を数え落としていた。質問の窓（api/ask.js）は test_ask_limit.mjs で確かめる。
// D1 は手元の SQLite、KV は本物と同じく読むのに時間がかかる偽物、Anthropic への送信は偽の fetch で受ける。
// 実行: node --test scripts/test_ai_day_limit.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as docs from '../functions/api/hinban-docs-ask.js';
import * as sokutou from '../functions/api/sokutou.js';
import * as assess from '../functions/assess.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const LEDGER = read('../sokutou/ledger/demo.json');
const TOKEN = 'abcdef0123456789';
const CORPUS = JSON.stringify({ version: 1, deck: { title: '見本', pages: 1, sha256: 'a', date: '見本' }, pages: [{ n: 1, title: '題', text: '本文', img: 'deck/p01.webp' }], docs: [] });
const HP = 'https://techworker.co.jp', HINBAN = 'https://hinban.techworker.co.jp';

function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(read('./ask_counts.sql'));
  return { db, prepare: (sql) => ({ bind: (...v) => ({ first: async (c) => db.prepare(sql).get(...v)?.[c] ?? null, run: async () => db.prepare(sql).run(...v) }) }) };
}
function slowKV() {
  const m = new Map();
  return { m, get: async (k) => { const v = m.get(k) ?? null; await new Promise((r) => setTimeout(r, 20)); return v; }, put: async (k, v) => { m.set(k, v); } };
}

const TARGETS = {
  'hinban-docs-ask': { mod: docs, origin: HINBAN, perIp: 20, all: 200, body: { conversationId: '11111111-1111-4111-8111-111111111111', question: '質問', history: [], page: `/docs/${TOKEN}/ask/` } },
  sokutou: { mod: sokutou, origin: HP, perIp: 40, all: 2000, body: { messages: [{ role: 'user', text: '質問' }] } },
  assess: { mod: assess, origin: HP, perIp: 5, all: 300, body: { industry: '製造', levelName: '認知', pct: 20, dims: [{ theme: '戦略', pct: 20 }] } },
};

// ips の数だけ同時に送り、AI まで届いた数を返す
async function flood(t, ips, env) {
  const saved = { fetch: globalThis.fetch, error: console.error, log: console.log };
  let ai = 0;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/corpus.json')) return new Response(CORPUS);
    assert.equal(String(url), 'https://api.anthropic.com/v1/messages');
    ai++;
    return new Response('{}', { status: 500 });
  };
  console.error = console.log = () => {};
  try {
    const e = { ANTHROPIC_API_KEY: 'k', ASSESS_LIMIT: slowKV(), ASSETS: { fetch: async () => new Response(LEDGER) }, ...env };
    await Promise.all(ips.map((ip) => t.mod.onRequestPost({
      request: new Request(HP + '/x', { method: 'POST', headers: { Origin: t.origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify(t.body) }), env: e, waitUntil() {},
    })));
    return ai;
  } finally { globalThis.fetch = saved.fetch; console.error = saved.error; console.log = saved.log; }
}
const ips = (n) => Array.from({ length: n }, (_, i) => `10.0.${i >> 8}.${i & 255}`);

for (const [name, t] of Object.entries(TARGETS)) {
  test(`${name}：1つの IP から同時に来ても、AI を呼ぶのは${t.perIp}回まで。IP はそのまま残さない`, async () => {
    const db = d1();
    assert.equal(await flood(t, Array(t.perIp + 15).fill('10.0.0.1'), { INQUIRIES: db }), t.perIp);
    const who = db.db.prepare('SELECT who FROM ask_counts').all().map((r) => r.who);
    assert.ok(who.length === 2 && who.every((w) => !w.includes('10.0.0.1')));
  });

  test(`${name}：全体の残りが3回の時に20件が同時に来ても、AI を呼ぶのは3回`, async () => {
    const db = d1();
    db.db.prepare('INSERT INTO ask_counts (day, who, n) VALUES (?, ?, ?)').run(new Date().toISOString().slice(0, 10), `${name}:all`, t.all - 3);
    assert.equal(await flood(t, ips(20), { INQUIRIES: db }), 3);
  });

  test(`${name}：数えられない時（D1 が無い・落ちた）は AI を呼ばない`, async () => {
    const down = { prepare: () => { throw new Error('D1_ERROR: overloaded'); } };
    for (const INQUIRIES of [undefined, down]) assert.equal(await flood(t, ips(1), { INQUIRIES }), 0);
  });
}
