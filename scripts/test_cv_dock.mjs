// media/cv-dock.js の右下の枠：記事の名前で決まるラボの枠の確かめ。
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

// ページを決めて cv-dock.js を走らせ、出た枠を返す
function dock(pathname) {
  const body = new El('body');
  const window = { matchMedia: () => ({ matches: false }) };
  vm.runInNewContext(SRC, {
    window, URL, setTimeout() {}, addEventListener() {}, sessionStorage: {},
    location: { pathname, origin: 'https://techworker.co.jp' },
    document: {
      readyState: 'complete', head: new El('head'), body, documentElement: {},
      createElement: (t) => new El(t), createTextNode: (s) => ({ textContent: s }),
      querySelector: () => null, querySelectorAll: () => [],
    },
  });
  const link = body.querySelector('.twd-b');
  return { offer: link.attrs['data-cta-offer'], href: link.href };
}

test('Copilot の記事と一覧ページは、稟議の追加分シートを出す', () => {
  for (const p of ['/media/kenshu/gpt-6-2-copilot', '/media/kenshu/gpt-6-2-copilot.html', '/media/kenshu/copilot-mcp-connector', '/media/kenshu/ignite-2026-copilot', '/media/copilot/', '/media/copilot/index.html']) {
    const d = dock(p);
    assert.equal(d.offer, 'sheet_copilot_ignite', p);
    assert.match(d.href, /^\/library\/\?doc=copilotsheet/, p);
  }
});

test('Copilot 以外の記事と研修の一覧ページは、研修の相談を出す', () => {
  assert.equal(dock('/media/kenshu/claude-code-cost').offer, 'training_consult');
  assert.equal(dock('/media/kenshu/').offer, 'training_consult');
});

// 2026-11-23：記事が /media/kenshu/ にあるため、フォルダの研修の枠が出ていた（147c65d7）
test('Codex の記事は、置き場が kenshu でも稟議パックを出す', () => {
  const lab = dock('/media/codex/').offer;
  assert.notEqual(lab, 'training_consult');
  for (const p of ['/media/kenshu/codex-houjin-keiyaku-ryokin', '/media/kenshu/codex-shanai-donyu-settei.html']) assert.equal(dock(p).offer, lab, p);
});
