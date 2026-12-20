// functions/dl/copilot/TechWorker_Copilot_Guide.pdf.js の確かめ。KV・R2 は偽物。
// 実行: node --test scripts/test_copilot_guide.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/dl/copilot/TechWorker_Copilot_Guide.pdf.js';

const KEY = 'sales/copilot/e82a8bfcea82d49c.pdf';
const index = (items) => ({ get: async (k) => (k === 'sales' ? JSON.stringify({ items }) : null) });
const files = (m) => ({ get: async (k) => (m[k] ? { body: m[k], httpEtag: '"x"', size: m[k].length } : null) });
const call = (env, method = 'GET') => onRequest({ request: new Request('https://techworker.co.jp/dl/copilot/TechWorker_Copilot_Guide.pdf', { method }), env });

test('正本の copilot の実体をそのまま返す', async () => {
  const r = await call({ SALES_INDEX: index([{ id: 'kenshu', key: 'sales/kenshu/0000000000000000.pdf' }, { id: 'copilot', key: KEY }]), SALES_FILES: files({ [KEY]: 'PDFBYTES' }) });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/pdf');
  assert.equal(await r.text(), 'PDFBYTES');
});
test('一覧に copilot が無ければ 503', async () => {
  const r = await call({ SALES_INDEX: index([]), SALES_FILES: files({}) });
  assert.equal(r.status, 503);
});
test('sales/copilot/ の外の key は読まない（503）', async () => {
  const bad = 'send/other/e82a8bfcea82d49c.pdf';
  const r = await call({ SALES_INDEX: index([{ id: 'copilot', key: bad }]), SALES_FILES: files({ [bad]: 'X' }) });
  assert.equal(r.status, 503);
});
test('R2 に実体が無ければ 503', async () => {
  const r = await call({ SALES_INDEX: index([{ id: 'copilot', key: KEY }]), SALES_FILES: files({}) });
  assert.equal(r.status, 503);
});
test('binding が無ければ 503', async () => {
  assert.equal((await call({})).status, 503);
});
test('POST は 405', async () => {
  assert.equal((await call({}, 'POST')).status, 405);
});
