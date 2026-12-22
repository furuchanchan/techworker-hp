// scripts/media_reskilling.py（Copilot 系の記事に3月開講の公開講座の案内を差し込む）の確かめ。
// 本物の記事を一時フォルダに写して走らせ、入る記事・入らない記事・文面の決まりを見る。
// 実行: node --test scripts/test_media_reskilling.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(REPO, 'scripts', 'media_reskilling.py');

function site() {
  const root = mkdtempSync(join(tmpdir(), 'reskilling-'));
  cpSync(join(REPO, 'media', 'kenshu'), join(root, 'media', 'kenshu'), { recursive: true, filter: (s) => !/\/(figs|covers|avatars|sources|resources|wall)(\/|$)/.test(s) });
  cpSync(join(REPO, 'media', 'audiences.json'), join(root, 'media', 'audiences.json'));
  return root;
}
const run = (root) => execFileSync('python3', [SCRIPT, root], { encoding: 'utf8' });
const read = (root, slug) => readFileSync(join(root, 'media', 'kenshu', `${slug}.html`), 'utf8');
const block = (t) => (t.match(/<!-- reskilling:start -->[\s\S]*?<!-- reskilling:end -->/g) || []);

const root = site();
run(root);

test('GA4 の上位の Copilot 記事と Power Automate の記事に1つずつ入る', () => {
  for (const slug of ['gpt-6-2-copilot', 'copilot-scheduled-prompts-shuryo', 'copilot-office-in-copilot', 'copilot-mcp-connector', 'copilot-grok-kitei-yuko', 'power-automate-kenshu-houjin']) {
    const t = read(root, slug);
    assert.equal(block(t).length, 1, slug);
    assert.ok(t.indexOf('<!-- reskilling:end -->') < t.indexOf('<h2 id="faq">'), `${slug}: よくある質問の前に置く`);
    assert.ok(t.includes(`https://kenshu.techworker.co.jp/reskilling/?utm_source=media&amp;utm_medium=article&amp;utm_campaign=reskilling_202703&amp;utm_content=${slug}"`), slug);
    assert.ok(t.includes(`https://kenshu.techworker.co.jp/contact/?q=subsidy&amp;utm_source=media&amp;utm_medium=article&amp;utm_campaign=reskilling_202703&amp;utm_content=${slug}#apply"`), slug);
  }
});

test('GitHub Copilot の記事と、手書きの案内がある記事には入れない', () => {
  assert.equal(block(read(root, 'github-copilot-houjin-keiyaku')).length, 0);
  const cost = read(root, 'copilot-training-cost');
  assert.equal(block(cost).length, 0);
  assert.ok(cost.includes('kenshu.techworker.co.jp/reskilling/'));
  assert.equal(block(read(root, 'claude-code-cost')).length, 0);
});

test('何度走らせても同じ結果になる', () => {
  const before = readdirSync(join(root, 'media', 'kenshu')).filter((f) => f.endsWith('.html')).map((f) => readFileSync(join(root, 'media', 'kenshu', f), 'utf8'));
  run(root);
  const after = readdirSync(join(root, 'media', 'kenshu')).filter((f) => f.endsWith('.html')).map((f) => readFileSync(join(root, 'media', 'kenshu', f), 'utf8'));
  assert.deepEqual(after, before);
});

test('文面の決まり：定価の書き方と、助成金・電話番号の禁止の表現', () => {
  const b = block(read(root, 'gpt-6-2-copilot'))[0];
  assert.ok(b.includes('1名280,000円（税別）／税込308,000円'));
  assert.ok(b.includes('要件を満たす場合の参考試算'));
  assert.ok(b.includes('申請と受給の可否は管轄の労働局の審査で決まります'));
  for (const ng of [/申請代行/, /申請サポート/, /実質[^。]{0,12}[0-9０-９]/, /必ず(もらえ|受給|支給)/, /受給(でき|を保証)/, /090-?9258-?5636/, /[「」]/]) {
    assert.doesNotMatch(b, ng);
  }
});

test('よくある質問の見出しが無い対象の記事は、黙って飛ばさずに止める', () => {
  const r = site();
  const f = join(r, 'media', 'kenshu', 'copilot-zzz-test.html');
  writeFileSync(f, '<html><body><article class="art-body"><h2 id="x">x</h2></article></body></html>');
  assert.throws(() => execFileSync('python3', [SCRIPT, r], { stdio: 'pipe' }));
});
