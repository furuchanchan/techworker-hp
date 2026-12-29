// scripts/agents_vault/vault.py covers：保管庫の表紙の元HTMLを、載せている全件ぶん書き出せることの確かめ。
// 2026-11-03・11-04、書体の定数が消えて表紙の書き出しだけが NameError で止まり、平日の自動公開が2日続けて落ちた（43b0855c）。
// check と build では表紙を作らないため、ここで流す。
// 実行: node --test scripts/test_agents_vault_covers.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');

test('保管庫の全件の表紙の元HTMLが書き出される', () => {
  const out = mkdtempSync(join(tmpdir(), 'vault-covers-'));
  execFileSync('python3', [join(REPO, 'scripts/agents_vault/vault.py'), 'covers', out], { encoding: 'utf8', stdio: 'pipe' });
  const names = (dir, ext) => readdirSync(join(REPO, dir)).filter((f) => f.endsWith(ext)).map((f) => f.slice(0, -ext.length)).sort();
  const slugs = names('media/agents/data', '.json');
  assert.ok(slugs.length > 0);
  assert.deepEqual(readdirSync(out).map((f) => f.replace(/\.html$/, '')).sort(), slugs);
  for (const s of slugs) {
    const t = readFileSync(join(out, `${s}.html`), 'utf8');
    assert.match(t, /<div class="av-cover" id="cover">[\s\S]*<h1>[^<]+<\/h1>[\s\S]*<\/html>$/, s); // cover.cjs は #cover を撮る
  }
});
