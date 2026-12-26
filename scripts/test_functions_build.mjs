// functions/ を本番の反映と同じ版の wrangler で1つの Worker に組み立て、その Worker に実際に送って確かめる。
// 関数のファイルを直に import する試験では、組み立てだけで起きる不具合（下の2つ）が見えないため。
// 実行: node --test scripts/test_functions_build.mjs（wrangler は npx が取ってくる）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
// deploy.yml の cloudflare/wrangler-action@v3 が入れる版。反映の版を変えたら、ここも同じにする
const WRANGLER = 'wrangler@3.90.0';

let built;
function build() {
  if (built) return built;
  const out = mkdtempSync(join(tmpdir(), 'functions-build-'));
  writeFileSync(join(out, 'package.json'), '{"type":"module"}');
  execFileSync('npx', ['--yes', WRANGLER, 'pages', 'functions', 'build', 'functions', '--outdir', out], {
    cwd: REPO, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' },
  });
  built = import(pathToFileURL(join(out, 'index.js'))).then((m) => m.default);
  return built;
}

// 関数が拾わなかった送信は静的ファイルの側へ流れ、本番では POST に 405 が返る
const env = { ASSETS: { fetch: async () => new Response(null, { status: 405 }) } };
const send = async (path, init) => (await build()).fetch(
  new Request(`https://techworker.co.jp${path}`, init), env, { waitUntil() {}, passThroughOnException() {} },
);

// 2026-11-29：import … with { type: 'json' } を wrangler 3.90 が読めず、本番の反映が止まった（049b46c5）
test('functions/ が、本番の反映と同じ版の wrangler で組み立てられる', async () => {
  assert.equal(typeof (await build()).fetch, 'function');
});

// 2026-11-30：export * で書いた入口を Pages Functions が拾わず、405 になった（477973e3）
test('質問の窓の入口は、前からの URL（hinban-ask）でも ask と同じ関数に届く', async () => {
  const ask = (path) => send(path, { method: 'POST', headers: { Origin: 'https://hinban.techworker.co.jp', 'Content-Type': 'application/json' }, body: '{' });
  const [now, before] = [await ask('/api/ask'), await ask('/api/hinban-ask')];
  assert.notEqual(now.status, 405);
  assert.equal(before.status, now.status);
  assert.equal(await before.text(), await now.text());

  const pre = await send('/api/hinban-ask', { method: 'OPTIONS', headers: { Origin: 'https://hinban.techworker.co.jp' } });
  assert.notEqual(pre.status, 405);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), 'https://hinban.techworker.co.jp');
});
