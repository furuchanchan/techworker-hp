// functions/api/ask.js の要点（スライドの箇条書き）の確かめ。要点は、AI に渡した本文に実在する一文だけを、本文の字のまま出す。
// 2026-12-27：本文は「Copilotの席の料金に含まれず」なのに、要点に「席の料金に含まれるかは、記載がありません」が出た。
// 実行: node --test scripts/test_ask_points.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, finalize, quoteOf, UNKNOWN_ANSWER } from '../functions/api/ask.js';

const ARTICLE = { id: 'media-kenshu-gpt-6-2-copilot', page: 'TechWorker Media', url: '/media/kenshu/gpt-6-2-copilot', head: 'GPT-6.3 Astra・GPT-6.2をCopilotで使うには', text: 'GPT-6.3 Astraの提供先と料金をまとめます。', full: '/ask/p/x.txt' };
const COMPANY = { id: 'company-1', page: '会社概要', url: '/company', head: '所在地', text: '本社は東京都新宿区西早稲田にあります。\n設立は2023年です。\n東京メトロ東西線 早稲田駅 徒歩5分\nはい。オンラインでも、訪問でも実施します。' };
const K = { service: 'TechWorker', ctas: { contact: '無料相談' }, always: [], items: [ARTICLE, COMPANY] };
const BODY = '料金は変わりますか?\nGPT-6.3 Astraは、どの場面でも従量課金です(12月17日の発表)。\n一方で、Copilotの席の料金に含まれず、使った分の課金になる点が大きな違いです。単価とクレジットの数え方は、12月21日の時点でMicrosoft Learnの従量課金のページに載っていません。';

const ANSWER = 'はい、かかります。GPT-6.3 Astraは従量課金です。';
function result(list, { unknown = false, open = { item: ARTICLE, text: BODY }, sources = [ARTICLE.id], answer = ANSWER } = {}) {
  const req = buildRequest({ messages: [{ role: 'user', text: 'GPT-6.3 Astraを使うと、追加の料金はかかりますか？' }], page: ARTICLE.url }, K, open);
  return finalize(req, { answer, title: 'Astraは従量課金です', points: list, sources: unknown ? [] : sources, unknown, cta: 'contact', next: [] });
}
const points = (list, opt) => result(list, opt).points;

test('本文と食い違う「記載がありません」の要点は出さない（2026-12-27 に本番で出た物）', () => {
  assert.deepEqual(points(['Astraは、どの場面でも従量課金です', '席の料金に含まれるかは、記載がありません', '単価はMicrosoft Learnに未掲載です(12月21日時点)']), ['GPT-6.3 Astraは、どの場面でも従量課金です(12月17日の発表)。']);
});

test('本文の一文は、空白・全角半角・句点の差があっても、本文の字のまま出す', () => {
  assert.deepEqual(points([
    'GPT‑6.3 Astraは、どの場面でも従量課金です（12月17日の発表）'.replace('‑', '-'),
    '一方で、 Copilotの席の料金に含まれず、使った分の課金になる点が大きな違いです。',
  ]), ['GPT-6.3 Astraは、どの場面でも従量課金です(12月17日の発表)。', '一方で、Copilotの席の料金に含まれず、使った分の課金になる点が大きな違いです。']);
});

test('文の一部だけを抜いた物は、意味が変わらないように一文の全体に戻す', () => {
  assert.deepEqual(points(['使った分の課金になる点が大きな違いです']), ['一方で、Copilotの席の料金に含まれず、使った分の課金になる点が大きな違いです。']);
});

test('1字でも変えた文・見出し・短い切れ端・重なりは出さない', () => {
  assert.deepEqual(points(['一方で、Copilotの席の料金に含まれ、使った分の課金になる点が大きな違いです。', '料金は変わりますか?', '従量課金', '本社は東京都新宿区西早稲田にあります。', '本社は東京都新宿区西早稲田にあります']), ['本社は東京都新宿区西早稲田にあります。']);
});

test('記事の本文を渡していない時は、本文の文でも出さない。サイトに無い問いでは要点を出さない', () => {
  assert.deepEqual(points(['GPT-6.3 Astraは、どの場面でも従量課金です(12月17日の発表)。'], { open: null }), []);
  assert.deepEqual(points(['設立は2023年です。'], { unknown: true }), []);
});

// 2026-12-27：答えは正しいのに、AI が根拠の id を書き違え、「サイトに記載がありません」に差し替わっていた
test('根拠の id が実在しなくても、書き写した一文が本文にあれば、答えと根拠を出す', () => {
  const r = result(['GPT-6.3 Astraは、どの場面でも従量課金です(12月17日の発表)。'], { sources: ['media-kenshu-copilot-gpt-6-2-copilot'] });
  assert.equal(r.unknown, false);
  assert.equal(r.answer, ANSWER);
  assert.deepEqual(r.sources.map((s) => s.id), [ARTICLE.id]);
  const none = result(['本文に無い文を、AI が書いた物です。'], { sources: ['nai-id'] });
  assert.equal(none.unknown, true, '一文も id も本文に無ければ、今までどおり答えを出さない');
});

test('サイトに無いと答える文の数字は、開いている記事か質問にある物だけ通す', () => {
  const ok = '単価は、12月21日の時点で公式に載っていません。';
  assert.equal(result([], { unknown: true, answer: ok }).answer, ok);
  assert.equal(result([], { unknown: true, answer: ok, open: null }).answer, UNKNOWN_ANSWER);
  assert.equal(result([], { unknown: true, answer: '単価は99ドルのはずです。' }).answer, UNKNOWN_ANSWER);
  assert.equal(result([], { unknown: true, answer: '月額は5万円です。' }).answer, UNKNOWN_ANSWER);
});

test('答えは2文まで出し、3文目からの付け足しは捨てる', () => {
  const two = 'はい。GPT-6.3 Astraは従量課金です。Copilotの席の料金には含まれません。';
  assert.equal(result([], { answer: two + '単価は管理センターで確かめてください。' }).answer, two);
  assert.equal(result([], { answer: '従量課金です' }).answer, '従量課金です');
});

test('句点の無い行と、「はい。」から続く文も、本文のままなら出す', () => {
  assert.deepEqual(points(['東京メトロ東西線 早稲田駅 徒歩5分', 'はい。オンラインでも、訪問でも実施します。']), ['東京メトロ東西線 早稲田駅 徒歩5分', 'はい。オンラインでも、訪問でも実施します。']);
});

test('訳文に付く「日本語訳」の見出しは、要点に出さない', () => {
  assert.equal(quoteOf('従来の予定は、自動では移りません。', [{ id: 'a', text: '日本語訳(TechWorker訳) 従来の予定は、自動では移りません。' }]).text, '従来の予定は、自動では移りません。');
});
