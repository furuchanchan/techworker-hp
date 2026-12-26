// media/cv-dock.js の右下の枠：Copilot の記事だけ、公開講座の案内を申込締切（日本時間 2027-01-15 いっぱい）まで出すことと、記事の名前で決まるラボの枠の確かめ。
// 実行: node --test scripts/test_cv_dock.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../media/cv-dock.js', import.meta.url), 'utf8');

class El {
  constructor(tag) {
    this.tag = tag; this.className = ''; this.textContent = ''; this.children = []; this.attrs = {}; this.style = {};
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener() {}
  appendChild(c) { this.children = this.children.filter((x) => x !== c); this.children.push(c); return c; }
  insertBefore(c, ref) { this.children = this.children.filter((x) => x !== c); this.children.splice(this.children.indexOf(ref), 0, c); return c; }
  querySelector(sel) {
    for (const c of this.children) {
      if (c.className?.split(' ').includes(sel.slice(1))) return c;
      const hit = c.querySelector?.(sel);
      if (hit) return hit;
    }
    return null;
  }
}

// ページと時刻を決めて cv-dock.js を走らせ、出た枠を返す
function dock(pathname, now) {
  const body = new El('body');
  const at = Date.parse(now);
  const window = { matchMedia: () => ({ matches: false }) };
  vm.runInNewContext(SRC, {
    window, URL, setTimeout() {}, addEventListener() {}, sessionStorage: {},
    Date: class extends Date { static now() { return at; } },
    location: { pathname, origin: 'https://techworker.co.jp' },
    document: {
      readyState: 'complete', head: new El('head'), body, documentElement: {},
      createElement: (t) => new El(t), createTextNode: (s) => ({ textContent: s }),
      querySelector: () => null, querySelectorAll: () => [],
    },
  });
  const link = body.querySelector('.twd-b');
  const text = ['.twd-k', '.twd-t', '.twd-n', '.twd-lg'].map((s) => body.querySelector(s).textContent).join('\n');
  return { offer: link.attrs['data-cta-offer'], href: link.href, text };
}

const ARTICLE = '/media/kenshu/gpt-6-2-copilot';
const BEFORE = '2027-01-15T23:59:59+09:00';
const AFTER = '2027-01-16T00:00:00+09:00';

test('締切の日の終わりまで、Copilot の記事に公開講座を出す', () => {
  for (const p of [ARTICLE, `${ARTICLE}.html`, '/media/kenshu/copilot-mcp-connector', '/media/kenshu/ignite-2026-copilot']) {
    const d = dock(p, BEFORE);
    assert.equal(d.offer, 'reskilling_course', p);
    const u = new URL(d.href);
    assert.equal(u.origin + u.pathname, 'https://kenshu.techworker.co.jp/reskilling/');
    assert.equal(u.searchParams.get('utm_medium'), 'dock');
  }
});

test('締切を過ぎたら、追加分シートに戻る', () => {
  const d = dock(ARTICLE, AFTER);
  assert.equal(d.offer, 'sheet_copilot_ignite');
  assert.match(d.href, /^\/library\/\?doc=copilotsheet/);
});

test('Copilot 以外の記事と一覧ページは、締切の前でも変えない', () => {
  assert.equal(dock('/media/kenshu/claude-code-cost', BEFORE).offer, 'training_consult');
  assert.equal(dock('/media/copilot/', BEFORE).offer, 'sheet_copilot_ignite');
  assert.equal(dock('/media/copilot/index.html', BEFORE).offer, 'sheet_copilot_ignite');
  assert.equal(dock('/media/kenshu/', BEFORE).offer, 'training_consult');
});

// 2026-11-23：記事が /media/kenshu/ にあるため、フォルダの研修の枠が出ていた（147c65d7）
test('Codex の記事は、置き場が kenshu でも稟議パックを出す', () => {
  const lab = dock('/media/codex/', BEFORE).offer;
  assert.notEqual(lab, 'training_consult');
  for (const p of ['/media/kenshu/codex-houjin-keiyaku-ryokin', '/media/kenshu/codex-shanai-donyu-settei.html']) assert.equal(dock(p, BEFORE).offer, lab, p);
});

test('文面の決まり：講座の条件を書き、助成金とかぎ括弧は書かない', () => {
  const { text } = dock(ARTICLE, BEFORE);
  for (const s of ['全4回', '10時間40分', 'オンライン', '3月開講', '1名 280,000円（税別）', '定員12名', '3名から開講', '申込締切 2027年1月15日', '講座の詳細を見る']) assert.ok(text.includes(s), s);
  assert.doesNotMatch(text, /助成|実質|無料|申請|[「」]/);
});
