// assets/ask/ask.js（質問の窓）の確かめ。記事の途中のボタンから開けることと、ほかの入口・別のサイトの窓が今までどおり動くこと。
// /api/ask は偽の fetch で受ける。実行: node --test scripts/test_ask_window.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../assets/ask/ask.js', import.meta.url), 'utf8');
const ANSWER = { ok: true, answer: '答えです。', title: '題', points: [], sources: [], next: ['次の質問'], cta: 'contact' };

// innerHTML は文字のまま持つ。中の部品は、引かれた時に指定ごとに1つ作って返す
class El {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.on = {}; this.parts = {}; this.style = {}; this.className = ''; this.value = ''; this.classList = { toggle() {}, remove() {}, add() {} }; }
  setAttribute(k, v) { this.attrs[k] = v; }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(t, fn) { (this.on[t] ||= []).push(fn); }
  fire(t, e = {}) { for (const fn of this.on[t] || []) fn({ preventDefault() {}, target: this, currentTarget: this, ...e }); }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  remove() { this.parentNode.children = this.parentNode.children.filter((c) => c !== this); }
  querySelector(sel) { return (this.parts[sel] ||= new El(sel)); }
  querySelectorAll(sel) { const cls = sel.split(',').map((s) => s.trim().slice(1)); return this.children.filter((c) => cls.includes(c.className)); }
  closest(sel) { return sel === '[data-ask-open]' && this.attrs['data-ask-open'] ? this : null; }
  contains() { return false; }
  showModal() { this.open = true; }
  focus() {}
}

function page({ url, conf, reply = ANSWER }) {
  const at = new URL(url);
  const events = [], asked = [];
  const body = new El('body'), document = new El('document');
  Object.assign(document, {
    body, head: new El('head'), readyState: 'complete', documentElement: new El('html'),
    currentScript: { src: 'https://techworker.co.jp/assets/ask/ask.js' },
    createElement: (t) => new El(t), querySelector: () => null, elementsFromPoint: () => [],
  });
  const window = { HTMLDialogElement: El, fetch: true, TW_ASK: conf, gtag: (_, name, p) => events.push([name, p]) };
  vm.runInNewContext(SRC, {
    window, document, location: at, URL, sessionStorage: { getItem: () => null }, scrollY: 0, innerHeight: 900, innerWidth: 1440,
    matchMedia: () => ({ matches: true }), addEventListener() {}, setInterval() {}, setTimeout() {}, requestAnimationFrame() {},
    fetch: async (to) => { asked.push(to); return { status: reply.ok ? 200 : reply.status || 502, json: async () => ({ ...reply }) }; },
  });
  const launch = body.children.find((c) => c.className === 'aq-launch');
  const dialog = () => body.children.find((c) => c.tag === 'dialog');
  return {
    events, asked, document, dialog,
    openByLaunch: () => launch.querySelector('.aq-pill').fire('click'),
    log: () => dialog().querySelector('.aq-log').children,
    async ask(q) {
      dialog().querySelector('.aq-form input').value = q;
      dialog().querySelector('.aq-form').fire('submit');
      await new Promise((r) => setTimeout(r, 5));
    },
  };
}

const COPILOT = 'https://techworker.co.jp/media/kenshu/copilot-adoption';

test('右下の入口は、ほかの記事と別のサイトでも今までどおり開き、答えを出す', async () => {
  for (const [url, conf] of [
    ['https://techworker.co.jp/media/kenshu/claude-code-cost'], ['https://techworker.co.jp/services'],
    ['https://hinban.techworker.co.jp/', { name: 'ヒンバンAI' }], ['https://kenshu.techworker.co.jp/', { name: '生成AI研修' }],
  ]) {
    const w = page({ url, conf });
    w.openByLaunch();
    await w.ask('質問');
    assert.equal(w.asked.length, 1, url);
    assert.ok(w.log().some((c) => c.className === 'aq-next'), url);
    assert.equal(JSON.stringify(w.events.find(([n]) => n === 'ask_open')[1]), JSON.stringify({ page: new URL(url).pathname }), url);
  }
});

test('記事の途中のボタンから開け、どこから開いたかを数える', () => {
  const w = page({ url: COPILOT });
  w.document.fire('click', { target: new El('p') });
  assert.equal(w.dialog(), undefined);
  const b = new El('button');
  b.setAttribute('data-ask-open', 'article_mid');
  w.document.fire('click', { target: b });
  assert.equal(w.dialog().open, true);
  assert.equal(w.events.find(([n]) => n === 'ask_open')[1].cta_placement, 'article_mid');
});

test('1日の上限に当たったら、その旨とお問い合わせへのボタンを出し、続けて入力できる', async () => {
  for (const [conf, to] of [[undefined, '/contact'], [{ name: 'ヒンバンAI', contact: '/#contact' }, '/#contact']]) {
    const w = page({ url: COPILOT, conf, reply: { ok: false, status: 429, reason: 'rate_limited' } });
    w.openByLaunch();
    await w.ask('質問');
    assert.match(w.log().findLast((c) => c.className === 'aq-b ai').textContent, /上限に達しました.*お問い合わせのページから/);
    assert.ok(w.log().at(-1).innerHTML.includes(`href="${to}">お問い合わせへ</a>`));
    assert.equal(w.dialog().querySelector('.aq-form button').disabled, false);
  }
});

test('回数を数えられない時も、お問い合わせへのボタンを出す', async () => {
  const w = page({ url: COPILOT, reply: { ok: false, status: 503, reason: 'limit_unavailable' } });
  w.openByLaunch();
  await w.ask('質問');
  assert.match(w.log().findLast((c) => c.className === 'aq-b ai').textContent, /お問い合わせのページから/);
  assert.ok(w.log().at(-1).innerHTML.includes('href="/contact">お問い合わせへ</a>'));
});
