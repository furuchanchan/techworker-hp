// launch-simulation の申込フォーム（日英）：入力の段で Enter を押しても送信せず、必須と同意がそろった時だけ確認画面へ進む。
// 2026-12-30 まで、電話欄の Enter で、同意も確認画面も無しに送信できた。送っていない確認メールと、残らない受付番号も画面に出していた。
// 実行: node --test scripts/test_launch_form.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const PAGES = ['../launch-simulation/index.html', '../en/launch-simulation/index.html'];
const REQUIRED = ['cf-company', 'cf-dept', 'cf-name', 'cf-title-input', 'cf-email', 'cf-phone', 'cf-industry', 'cf-concept'];

class El {
  constructor(id = '') {
    this.id = id; this.value = ''; this.checked = false; this.style = {}; this.dataset = {}; this.on = {}; this.validity = { patternMismatch: false };
    const set = new Set();
    this.classList = { add: (c) => set.add(c), remove: (...cs) => cs.forEach((c) => set.delete(c)), contains: (c) => set.has(c), toggle: (c, on) => (on ? set.add(c) : set.delete(c)) };
  }
  get parentElement() { return this.parent ||= new El(); }
  setAttribute() {} focus() {} reset() {} scrollIntoView() {}
  addEventListener(type, fn) { (this.on[type] ||= []).push(fn); }
  fire(type) { return Promise.all((this.on[type] || []).map((fn) => fn({ preventDefault() {}, target: this }))); }
  click() { return this.fire('click'); }
  querySelector() { return null; }
  querySelectorAll() { return []; }
}

// ページの中の申込フォームの台本だけを取り出して動かす。送信（fetch）は数えるだけ
function open(page) {
  const html = readFileSync(new URL(page, import.meta.url), 'utf8');
  const src = html.match(/\(function\(\)\{\n  const overlay = document\.getElementById\('cf-overlay'\);[\s\S]*?\n\}\)\(\);/)[0];
  const els = {}, posts = [];
  const get = (id) => (els[id] ||= new El(id));
  const steps = ['1', '2', '3'].map((n) => { const s = new El(); s.dataset.step = n; return s; });
  steps[0].classList.add('active');
  const form = get('cf-form');
  form.querySelector = (sel) => { const m = sel.match(/data-step="(\d)"/); return m ? steps[m[1] - 1] : null; };
  form.querySelectorAll = (sel) => (sel === '.cf-step-content' ? steps : []);
  get('cf-overlay').querySelector = () => new El();
  vm.runInNewContext(src, {
    window: {}, console, setTimeout() {}, alert() {},
    document: { getElementById: get, querySelectorAll: () => [], addEventListener() {}, body: new El() },
    FormData: class { get() { return 'x'; } getAll() { return []; } },
    fetch: async (url, init) => { posts.push([url, init.body]); return new Response('{"success":true}'); },
  });
  return { html, get, posts, form, step: () => steps.findIndex((s) => s.classList.contains('active')) + 1 };
}

for (const page of PAGES) {
  test(`${page}：入力の段の Enter では送信しない。そろっていれば確認画面へ、確認画面からだけ送る`, async () => {
    const p = open(page);
    for (const id of REQUIRED) p.get(id).value = id === 'cf-email' ? 'test@example.com' : 'x';
    await p.form.fire('submit');                       // 同意なし
    assert.deepEqual([p.posts.length, p.step()], [0, 1]);
    p.get('cf-agree').checked = true;
    p.get('cf-industry').value = '';                   // 業種なし
    await p.form.fire('submit');
    assert.deepEqual([p.posts.length, p.step()], [0, 1]);
    p.get('cf-industry').value = 'x';
    await p.form.fire('submit');                       // そろった
    assert.deepEqual([p.posts.length, p.step()], [0, 2]);
    await p.form.fire('submit');                       // 確認画面の送信
    assert.deepEqual([p.posts.length, p.step()], [1, 3]);
  });

  test(`${page}：送っていない確認メールと、残らない受付番号を画面に出さない`, () => {
    const { html } = open(page);
    assert.doesNotMatch(html, /確認メールを|confirmation email|will be sent to the email|REFERENCE|generateRef/);
  });
}
