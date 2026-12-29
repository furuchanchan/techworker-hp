// media/lead.js の資料請求の枠：記事に置いてある資料と位置の組み合わせを全部描き、入力の欄と送信のボタンが出ることの確かめ。
// 2026-12-02〜12-03、未定義の変数で render() が止まり、フォームが出ない・末尾の枠が空のままになっていた（73e68274）。
// 実行: node --test scripts/test_media_lead.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const MEDIA = new URL('../media/', import.meta.url);
const SRC = readFileSync(new URL('lead.js', MEDIA), 'utf8');

class El {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.dataset = {}; this.on = {}; this.value = ''; this.text = ''; this.hidden = false; }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k.startsWith('data-')) this.dataset[k.slice(5)] = String(v);
    if (k === 'hidden') this.hidden = true;
    if (k === 'value') this.value = String(v);
    if (k === 'id') this.id = v;
  }
  set className(v) { this.attrs.class = v; }
  set textContent(v) { this.text = String(v); this.children = []; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { this.textContent = v; }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  addEventListener(type, fn) { (this.on[type] ||= []).push(fn); }
  fire(type) { for (const fn of this.on[type] || []) fn({ preventDefault() {} }); }
  focus() {}
  all() { return this.children.flatMap((c) => [c, ...(c.all?.() || [])]); }
  tags(tag) { return this.all().filter((c) => c.tag === tag); }
  field(name) { return this.tags('input').find((c) => c.attrs.name === name); }
  // lead.js が枠の中で引くのは input だけ。:checked の印はこの試験では付けない
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    if (sel === 'input') return this.tags('input');
    if (sel.endsWith(':checked')) return [];
    throw new Error(`試験の DOM が知らない指定: ${sel}`);
  }
}

// 見張り始めたらすぐ、見えた合図を返す
class IntersectionObserver {
  constructor(fn) { this.fn = fn; }
  observe() { this.fn([{ isIntersecting: true }]); }
  disconnect() {}
}

// 枠を置いた記事を開き、描いた後の枠を返す
function open(boxes, fetch, { lab = 'kenshu', events = [] } = {}) {
  const article = new El('article');
  for (const [offer, pos] of boxes) {
    const b = new El('div');
    b.className = 'tw-lead';
    b.setAttribute('data-offer', offer); b.setAttribute('data-pos', pos); b.setAttribute('data-campaign', 'test');
    article.appendChild(b);
  }
  const document = {
    readyState: 'complete', head: new El('head'),
    createElement: (t) => new El(t), createTextNode: (s) => ({ textContent: s }),
    // 記事の頭の対象読者のリンク（どのラボの記事か）
    querySelector(sel) {
      const m = sel.match(/^\.article-audience a\[href\^="([^"]+)"\]$/);
      if (!m) throw new Error(`試験の DOM が知らない指定: ${sel}`);
      return `/media/${lab}/?audience=it#articles`.startsWith(m[1]) ? new El('a') : null;
    },
    querySelectorAll(sel) {
      const offer = sel.match(/^\.tw-lead(?:\[data-offer="([^"]+)"\])?$/);
      if (!offer) throw new Error(`試験の DOM が知らない指定: ${sel}`);
      return article.children.filter((b) => !offer[1] || b.dataset.offer === offer[1]);
    },
  };
  vm.runInNewContext(SRC, {
    window: { IntersectionObserver }, IntersectionObserver, gtag: (_, name, p) => events.push([name, p]), document, fetch, console: { error() {} }, location: { pathname: '/media/kenshu/test' },
    localStorage: { getItem: () => null, setItem() {} },
  });
  return article.children;
}

const submitButton = (box) => box.tags('button').find((b) => b.attrs.type === 'submit');

// 記事と一覧に実際に置いてある組み合わせ
const PLACED = new Set();
for (const f of readdirSync(MEDIA, { recursive: true })) {
  if (!f.endsWith('.html')) continue;
  for (const [tag] of readFileSync(new URL(f, MEDIA), 'utf8').matchAll(/<div class="tw-lead"[^>]*>/g)) {
    PLACED.add([tag.match(/data-offer="([^"]*)"/)[1], tag.match(/data-pos="([^"]*)"/)[1]].join(' '));
  }
}

test('記事に置いてある資料の枠は、どれも入力の6項目と送信のボタンまで描かれる', () => {
  assert.ok(PLACED.size >= 10, `記事から拾えた組み合わせが少なすぎる: ${PLACED.size}`);
  for (const key of PLACED) {
    const [offer, pos] = key.split(' ');
    const boxes = open([[offer, pos]]);
    const box = boxes.at(-1); // 途中の枠しか無い稟議パックは、足された後ろの枠を見る
    for (const n of ['company', 'department', 'position', 'name', 'email', 'phone']) assert.ok(box.field(n), `${key}: ${n}`);
    assert.ok(submitButton(box)?.textContent, `${key}: 送信のボタン`);
  }
});

test('稟議パックは、途中が安全度チェックの案内、後ろが入力の枠になる', () => {
  const [mid, end] = open([['ai-contract-pack', 'mid'], ['ai-contract-pack', 'end']]);
  assert.match(mid.tags('a')[0].attrs.href, /^https:\/\/kenshu\.techworker\.co\.jp\/check\//);
  assert.equal(mid.tags('form').length, 0);
  assert.ok(submitButton(end));
});

test('Copilot の記事の途中は、安全度チェックの代わりに質問の窓を開くボタンを出す', () => {
  const events = [];
  const [mid, end] = open([['ai-contract-pack', 'mid']], null, { lab: 'copilot', events });
  assert.match(mid.textContent, /この記事で分からない所を、そのまま聞けます/);
  assert.doesNotMatch(mid.textContent, /安全度チェック/);
  const btn = mid.tags('button')[0];
  assert.equal(btn.textContent, '質問する');
  assert.equal(btn.attrs['data-ask-open'], 'article_mid');
  btn.fire('click');
  const mine = events.filter(([n]) => n.startsWith('media_ask_'));
  assert.deepEqual(mine.map(([n]) => n), ['media_ask_view', 'media_ask_click']);
  for (const [, p] of mine) assert.equal(p.cta_placement, 'article_mid');
  assert.ok(!events.some(([n]) => n.startsWith('media_check_')));
  assert.ok(submitButton(end), '資料の枠は記事の後ろに残る');
});

test('Copilot 以外の記事の途中は、安全度チェックのまま', () => {
  for (const lab of ['kenshu', 'claude', 'gemini', 'security']) {
    const events = [];
    const [mid] = open([['ai-contract-pack', 'mid']], null, { lab, events });
    assert.match(mid.textContent, /生成AI利用の安全度チェック/, lab);
    assert.equal(mid.tags('button').length, 0, lab);
    const a = mid.tags('a').find((x) => x.attrs['data-cta-offer'] === 'training_check');
    assert.match(a.attrs.href, /^https:\/\/kenshu\.techworker\.co\.jp\/check\//);
    assert.deepEqual(events.filter(([n]) => /check|ask/.test(n)).map(([n]) => n), ['media_check_view'], lab);
  }
});

test('Copilot の記事は、途中がどの資料の枠でも案内に替え、資料の枠は後ろに1つ残す', () => {
  for (const placed of [[['copilot-ignite-sheet', 'mid'], ['copilot-ignite-sheet', 'end']], [['copilot-ignite-sheet', 'mid']]]) {
    const boxes = open(placed, null, { lab: 'copilot' });
    assert.equal(boxes.length, 2);
    assert.equal(boxes[0].tags('button')[0].attrs['data-ask-open'], 'article_mid');
    assert.equal(submitButton(boxes[0]), undefined);
    assert.match(boxes[0].textContent, /Copilot 稟議の追加分シート（Ignite 2026 対応）は、この記事の後ろの枠で受け取れます/);
    assert.ok(submitButton(boxes[1]));
  }
});

test('Copilot 以外の記事の途中の資料の枠は変えない', () => {
  for (const offer of ['copilot-ignite-sheet', 'claude-cost-sheet', 'gyomuzu-templates', 'hinban-demo']) {
    const boxes = open([[offer, 'mid']], null, { lab: 'claude' });
    assert.equal(boxes.length, 1, offer);
    assert.ok(submitButton(boxes[0]), offer);
  }
});

test('送信に失敗したら、ボタンの文言が元に戻り、もう一度押せる', async () => {
  for (const offer of ['hinban-demo', 'gyomuzu-templates']) {
    let sent;
    const [box] = open([[offer, 'end']], async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return { ok: false, status: 500 }; });
    const btn = submitButton(box);
    const label = btn.textContent;
    Object.entries({ company: '見本商事', department: '営業', position: '課長', name: '見本 太郎', email: 'a@example.com', phone: '03-1234-5678' })
      .forEach(([k, v]) => { box.field(k).value = v; });
    box.tags('form')[0].fire('submit');
    assert.equal(btn.disabled, true);
    await new Promise((r) => setImmediate(r));
    assert.equal(sent.url, '/contact');
    assert.equal(sent.body.inquiry_type, 'media_document');
    assert.equal(btn.disabled, false, offer);
    assert.equal(btn.textContent, label, offer);
  }
});
