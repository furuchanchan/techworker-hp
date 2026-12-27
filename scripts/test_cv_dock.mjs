// media/cv-dock.js の右下の枠：Copilot の記事だけに無料トライアルを出すことと、記事の名前で決まるラボの枠の確かめ。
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

// ページを決めて cv-dock.js を走らせ、出た枠と、質問の窓に渡すリンクの作り手を返す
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
  const text = ['.twd-k', '.twd-t', '.twd-n', '.twd-lg'].map((s) => body.querySelector(s).textContent).join('\n');
  return { offer: link.attrs['data-cta-offer'], href: link.href, text, img: body.querySelector('.twd-img'), trial: window.twCopilotTrial };
}

const ARTICLE = '/media/kenshu/gpt-6-2-copilot';
const TRIAL_URL = SRC.match(/var COPILOT_TRIAL_URL = "([^"]+)"/)[1];

test('Copilot の記事に無料トライアルを出し、リンクに置き場所と記事の名前の印を付ける', () => {
  for (const p of [ARTICLE, `${ARTICLE}.html`, '/media/kenshu/copilot-mcp-connector', '/media/kenshu/github-copilot-houjin-keiyaku', '/media/kenshu/ignite-2026-copilot']) {
    const d = dock(p);
    const slug = p.split('/').pop().replace('.html', '');
    assert.equal(d.offer, 'copilot_trial', p);
    for (const [place, href] of [['dock', d.href], ['ask', d.trial('ask')]]) {
      const u = new URL(href);
      assert.equal(u.origin + u.pathname, TRIAL_URL);
      assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: 'media', utm_medium: place, utm_campaign: 'copilot_trial', utm_content: `${place}-${slug}` });
    }
  }
});

test('行き先の URL は、サイトの中で1か所にだけ書く', () => {
  for (const f of ['../media/lead.js', '../assets/ask/ask.js', '../media/article-tracker.js']) assert.ok(!readFileSync(new URL(f, import.meta.url), 'utf8').includes(TRIAL_URL), f);
  assert.equal(SRC.split(TRIAL_URL).length, 2);
});

test('Copilot 以外の記事と一覧ページは変えず、質問の窓にも案内を渡さない', () => {
  for (const [p, offer] of [
    ['/media/kenshu/claude-code-cost', 'training_consult'], ['/media/kenshu/power-automate-kenshu-houjin', 'training_consult'], ['/media/kenshu/gemini-vs-copilot', 'training_consult'],
    ['/media/copilot/', 'sheet_copilot_ignite'], ['/media/copilot/index.html', 'sheet_copilot_ignite'], ['/media/kenshu/', 'training_consult'],
  ]) {
    const d = dock(p);
    assert.equal(d.offer, offer, p);
    assert.equal(new URL(d.href, 'https://techworker.co.jp').searchParams.get('utm_source'), 'techworker_media', p);
    assert.ok(d.img, p);
    assert.equal(d.trial, undefined, p);
  }
});

// 2026-11-23：記事が /media/kenshu/ にあるため、フォルダの研修の枠が出ていた（147c65d7）
test('Codex の記事は、置き場が kenshu でも稟議パックを出す', () => {
  const lab = dock('/media/codex/').offer;
  assert.notEqual(lab, 'training_consult');
  for (const p of ['/media/kenshu/codex-houjin-keiyaku-ryokin', '/media/kenshu/codex-shanai-donyu-settei.html']) assert.equal(dock(p).offer, lab, p);
});

test('文面の決まり：無料トライアルの条件を書き、講座の値段・助成金・かぎ括弧は書かない', () => {
  const { text } = dock(ARTICLE);
  for (const s of ['その場で聞けます', '7日間無料', 'カードの登録は要りません', '無料で試す']) assert.ok(text.includes(s), s);
  assert.doesNotMatch(text, /助成|実質|円|申請|[「」]/);
});
