// functions/contact.js の確かめ。Notion・Slack・Anthropic への送信はすべて偽の fetch で受けるので、本物の行も通知もできない。
// 実行: node --test scripts/test_contact.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost, onRequestOptions } from '../functions/contact.js';

const FORM = {
  name: '試験 太郎', company: '試験株式会社', email: 'test@example.com', phone: '03-1234-5678',
  department: '情報システム部', position: '部長', inquiry_type: 'consultation', message: 'AI研修の相談です',
};

// url の頭で返事を決める偽の fetch。呼ばれた url と body を calls に残す
function fakeFetch(routes) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
    const key = Object.keys(routes).find((k) => url.startsWith(k));
    if (!key) throw new Error(`unexpected fetch: ${url}`);
    const r = routes[key];
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
  };
  return calls;
}

// 送信の歯止めが数える KV（ASSESS_LIMIT）の偽物。呼ぶたびに空の物を作る（試験どうしで数が混ざらない）
function memKV(init = {}) {
  const m = new Map(Object.entries(init));
  return { get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, map: m };
}

const SALES_VERDICT = { body: { content: [{ type: 'tool_use', input: { sales: true, reason: '広告の売り込み' } }] } };

function post(env) {
  const request = new Request('https://techworker.co.jp/contact', {
    method: 'POST',
    headers: { Origin: 'https://techworker.co.jp', 'Content-Type': 'application/json' },
    body: JSON.stringify(FORM),
  });
  return onRequestPost({ request, env: { NOTION_API_KEY: 'n', SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x', ASSESS_LIMIT: memKV(), ...env } });
}

const notionSlack = (calls) => calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties['Slack通知'].select.name;

test('Slack に届いたら Notion の「Slack通知」は「届いた」で、成功を返す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
  const res = await post();
  assert.equal(res.status, 200);
  assert.equal(notionSlack(calls), '届いた');
});

test('Slack が失敗しても受付は成功を返し、Notion に「届かず」を残す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': { status: 500 }, 'https://api.notion.com': {} });
  const res = await post();
  assert.equal(res.status, 200);
  assert.equal(notionSlack(calls), '届かず');
});

test('Slack の住所が未登録でも「届かず」を残す', async () => {
  const calls = fakeFetch({ 'https://api.notion.com': {} });
  const res = await post({ SLACK_WEBHOOK_URL: undefined });
  assert.equal(res.status, 200);
  assert.equal(notionSlack(calls), '届かず');
});

test('Slack への通信が落ちても「届かず」を残す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': new TypeError('network'), 'https://api.notion.com': {} });
  const res = await post();
  assert.equal(res.status, 200);
  assert.equal(notionSlack(calls), '届かず');
});

test('営業と判定したら Slack に送らず「流さず（営業）」を残す', async () => {
  const calls = fakeFetch({ 'https://api.anthropic.com': SALES_VERDICT, 'https://api.notion.com': {} });
  const res = await post({ ANTHROPIC_API_KEY: 'a' });
  assert.equal(res.status, 200);
  assert.ok(!calls.some((c) => c.url.startsWith('https://hooks.slack.test')));
  assert.equal(notionSlack(calls), '流さず（営業）');
});

test('Notion への保存が失敗したら、Slack に届いていても失敗を返す', async () => {
  fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': { status: 400, body: { message: 'bad' } } });
  const res = await post();
  assert.equal(res.status, 500);
});

test('ホリダシAIの資料の受け取り（部署・役職の欄が無いフォーム）を受け付ける', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
  const body = { company: '試験株式会社', name: '試験 太郎', email: 'test@example.com', phone: '03-1234-5678', inquiry_type: 'horidashi_download', source: 'ホリダシAI（資料の受け取り）', website: '' };
  const request = new Request('https://techworker.co.jp/contact', {
    method: 'POST',
    headers: { Origin: 'https://horidashi.techworker.co.jp', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const res = await onRequestPost({ request, env: { NOTION_API_KEY: 'n', SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x' } });
  assert.equal(res.status, 200);
  assert.equal(calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties['問い合わせ種別'].select.name, 'ホリダシAIの資料ダウンロード');
});

// 本体以外のサイトの申込を送り、Notion の「問い合わせ種別」と Slack の件名の【種別】・「種別」の欄を返す
async function siteLabels(inquiry_type, source, origin) {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
  const request = new Request('https://techworker.co.jp/contact', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...FORM, message: '', inquiry_type, source }),
  });
  const res = await onRequestPost({ request, env: { NOTION_API_KEY: 'n', SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x' } });
  assert.equal(res.status, 200);
  const slack = calls.find((c) => c.url.startsWith('https://hooks.slack.test')).body;
  const field = slack.blocks.find((b) => b.fields).fields.find((f) => f.text.startsWith('*種別*')).text.replace('*種別*\n', '');
  return {
    notion: calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties['問い合わせ種別'].select.name,
    header: slack.blocks[0].text.text,
    field,
  };
}

test('ヒンバンAI のサービス概要資料の申込は、Notion と Slack に資料の名前で出る', async () => {
  const got = await siteLabels('hinban_deck', 'ヒンバンAI（資料の受け取り）', 'https://hinban.techworker.co.jp');
  assert.equal(got.notion, 'ヒンバンAI サービス概要資料');
  assert.equal(got.field, 'ヒンバンAI サービス概要資料');
  assert.match(got.header, /^【ヒンバンAI サービス概要資料】問い合わせ: /);
});

test('ほかの種別の札は変わらない', async () => {
  const cases = [
    ['sokumitsu_report', 'ヒンバンAI', 'https://hinban.techworker.co.jp', '卸・商社のAI活用レポート', true],
    ['sokumitsu_demo', 'ヒンバンAI（事前デモ申込）', 'https://hinban.techworker.co.jp', '卸・商社の見積の実演', true],
    ['sokumitsu_webinar', 'ヒンバンAI', 'https://hinban.techworker.co.jp', '卸・商社の見積AIのウェビナー', true],
    ['denzai_demo', 'デンミツAI', 'https://denzai.techworker.co.jp', '電材卸の見積の実演', true],
    ['kenshu_consult', '研修サイト', 'https://kenshu.techworker.co.jp', '研修の相談', true],
    ['kenshu_document', '研修サイト', 'https://kenshu.techworker.co.jp', '研修の資料ダウンロード', true],
    ['document', 'HP本体', 'https://techworker.co.jp', '資料請求', false],
    ['consultation', 'HP本体', 'https://techworker.co.jp', '無料相談', false],
  ];
  for (const [type, source, origin, label, tagged] of cases) {
    const got = await siteLabels(type, source, origin);
    assert.equal(got.notion, label, type);
    assert.equal(got.field, label, type);
    assert.equal(got.header.startsWith(`【${label}】`), tagged, type);
  }
});

// ヒンバンAIのセミナーの申込（2026-12-08 から）：電話なし・部署は任意。業種と申込理由はサイトが相談内容の本文に入れて送る
const WEBINAR = {
  name: '試験 太郎', company: '試験商事株式会社', email: 'test@example.com', position: '課長', industry: '卸売・商社',
  inquiry_type: 'sokumitsu_webinar', source: 'ヒンバンAI',
  message: 'ウェビナーの申込：見積の暗黙知を、AIで引き継ぐ（2027年1月20日（水）15:00〜16:00）／会社名：試験商事株式会社／役職：課長／業種：卸売・商社',
};
function postForm(form, env = {}) {
  const request = new Request('https://techworker.co.jp/contact', {
    method: 'POST',
    headers: { Origin: 'https://hinban.techworker.co.jp', 'Content-Type': 'application/json' },
    body: JSON.stringify(form),
  });
  return onRequestPost({ request, env: { NOTION_API_KEY: 'n', SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x', ASSESS_LIMIT: memKV(), ...env } });
}

test('営業の判定が途中で止まったら使わず、本物のお客さんとして Slack に流し、理由の回数だけを残す', async () => {
  for (const stop of ['max_tokens', 'refusal', 'schema_enforcement_failed']) {
    const kv = memKV();
    const calls = fakeFetch({ 'https://api.anthropic.com': { body: { ...SALES_VERDICT.body, stop_reason: stop } }, 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
    assert.equal((await post({ ANTHROPIC_API_KEY: 'a', ASSESS_LIMIT: kv })).status, 200);
    assert.equal(notionSlack(calls), '届いた', stop);
    assert.equal(kv.map.get(`stop:contact:${stop}:${new Date().toISOString().slice(0, 10)}`), '1');
  }
  const calls = fakeFetch({ 'https://api.anthropic.com': { body: { ...SALES_VERDICT.body, stop_reason: 'tool_use' } }, 'https://api.notion.com': {} });
  await post({ ANTHROPIC_API_KEY: 'a' });
  assert.equal(notionSlack(calls), '流さず（営業）');
});

test('セミナーの申込は電話と部署が無くても受け付け、業種は Notion の相談内容に残る', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.anthropic.com': SALES_VERDICT });
  const res = await postForm(WEBINAR, { ANTHROPIC_API_KEY: 'a' });
  assert.equal(res.status, 200);
  const p = calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties;
  assert.equal(p['役職'].rich_text[0].text.content, '課長');
  assert.equal(p['部署'], undefined);
  assert.equal(p['電話番号'], undefined);
  assert.match(p['相談内容'].rich_text[0].text.content, /業種：卸売・商社/);
  // 頭の定型の1行だけなら、営業の自動判定にかけない（Slack に流れる）
  assert.equal(calls.some((c) => c.url.startsWith('https://api.anthropic.com')), false);
  assert.equal(p['Slack通知'].select.name, '届いた');
});

test('セミナーの申込でも、役職が無ければ受け付けない', async () => {
  fakeFetch({});
  const res = await postForm({ ...WEBINAR, position: '' });
  assert.equal(res.status, 400);
  assert.deepEqual((await res.json()).fields, ['position']);
});

test('セミナーの申込で電話を書いた場合は、今まで通り桁数を確かめる', async () => {
  fakeFetch({});
  const res = await postForm({ ...WEBINAR, phone: '123' });
  assert.equal(res.status, 400);
  assert.deepEqual((await res.json()).fields, ['phone']);
});

test('ほかの種別は、今まで通り電話と部署が無ければ受け付けない', async () => {
  fakeFetch({});
  for (const inquiry_type of ['sokumitsu_demo', 'sokumitsu_report', 'consultation']) {
    const res = await postForm({ ...WEBINAR, inquiry_type });
    assert.equal(res.status, 400, inquiry_type);
    assert.deepEqual((await res.json()).fields, ['phone', 'department'], inquiry_type);
  }
});

// 研修サイトの Copilot 早見表の受け取り（2026-12-09 から）：会社のメール・お名前・会社名の3つだけで受け付け、個人のメールは断る
const HAYAMIHYO = {
  email: 'taro@shiken.co.jp', name: '試験 太郎', company: '試験株式会社',
  inquiry_type: 'copilot_hayamihyo', source: '研修サイト', website: '',
  message: '資料の請求：会社の Copilot 早見表（PDF 2枚）',
  intent_referrer: 'https://www.youtube.com/', intent_landing: '/copilot/hayamihyo/', intent_landing_title: '会社の Copilot 早見表｜TechWorker 法人向け生成AI研修',
  intent_utm: 'youtube|video|shanai-ai-entry-long', intent_pages: '/copilot/hayamihyo/', intent_visits: '1',
};
function postKenshu(form, env = {}) {
  const request = new Request('https://techworker.co.jp/contact', {
    method: 'POST',
    headers: { Origin: 'https://kenshu.techworker.co.jp', 'Content-Type': 'application/json' },
    body: JSON.stringify(form),
  });
  return onRequestPost({ request, env: { NOTION_API_KEY: 'n', SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x', ASSESS_LIMIT: memKV(), ...env } });
}

test('Copilot 早見表は電話・部署・役職が無くても受け付け、種別と UTM が Notion に残る', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.anthropic.com': SALES_VERDICT, 'https://api.resend.com': { body: { id: 'em_1' } } });
  const res = await postKenshu(HAYAMIHYO, { ANTHROPIC_API_KEY: 'a', RESEND_API_KEY: 'r' });
  assert.equal(res.status, 200);
  const p = calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties;
  assert.equal(p['問い合わせ種別'].select.name, 'Copilot 早見表の受け取り');
  assert.equal(p['メール'].email, 'taro@shiken.co.jp');
  assert.equal(p['UTM'].rich_text[0].text.content, 'utm_source=youtube / utm_medium=video / utm_campaign=shanai-ai-entry-long');
  assert.equal(p['電話番号'], undefined);
  // 本文は定型の1行だけなので、営業の自動判定にかけない
  assert.equal(calls.some((c) => c.url.startsWith('https://api.anthropic.com')), false);
  const slack = calls.find((c) => c.url.startsWith('https://hooks.slack.test')).body;
  assert.match(slack.blocks[0].text.text, /^【Copilot 早見表の受け取り】問い合わせ: /);
});

test('Copilot 早見表は個人のメールを断り、Notion にも Slack にも送らない', async () => {
  const calls = fakeFetch({});
  for (const email of ['a@gmail.com', 'a@Yahoo.CO.JP', 'a@yahoo.com', 'a@outlook.jp', 'a@hotmail.co.jp', 'a@live.com', 'a@msn.com', 'a@icloud.com', 'a@me.com', 'a@mac.com', 'a@docomo.ne.jp', 'a@ezweb.ne.jp', 'a@au.com', 'a@softbank.ne.jp', 'a@i.softbank.jp']) {
    const res = await postKenshu({ ...HAYAMIHYO, email });
    assert.equal(res.status, 400, email);
    assert.deepEqual(await res.json(), { error: 'free_email', fields: ['email'] }, email);
  }
  assert.equal(calls.length, 0);
});

test('Copilot 早見表は、プロバイダのメールと会社のメールの似た名前は通す', async () => {
  for (const email of ['a@nifty.com', 'a@biglobe.ne.jp', 'a@ocn.ne.jp', 'a@gmail-labo.co.jp', 'a@mail.au.com.example.jp']) {
    fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
    const res = await postKenshu({ ...HAYAMIHYO, email });
    assert.equal(res.status, 200, email);
  }
});

test('Copilot 早見表でも、会社名が無ければ受け付けない', async () => {
  fakeFetch({});
  const res = await postKenshu({ ...HAYAMIHYO, company: '' });
  assert.equal(res.status, 400);
  assert.deepEqual((await res.json()).fields, ['company']);
});

test('個人のメールを断るのは Copilot 早見表だけで、研修の資料の申込は今まで通り通す', async () => {
  fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
  const res = await postKenshu({ ...FORM, email: 'a@gmail.com', inquiry_type: 'kenshu_document', source: '研修サイト', message: '' });
  assert.equal(res.status, 200);
});

// 早見表は入れたアドレスに PDF のリンクをメールで送り（2026-12-09 から）、送れなかったときだけ画面で PDF を渡す
const PDF = 'https://kenshu.techworker.co.jp/dl/copilot-hayamihyo-2026-12.pdf';
const notionMessage = (calls) => calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties['相談内容'].rich_text[0].text.content;

test('Copilot 早見表は入れたアドレスにリンクをメールで送り、画面には PDF を返さない', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_1' } } });
  const res = await postKenshu(HAYAMIHYO, { RESEND_API_KEY: 'r' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: true });
  const mail = calls.find((c) => c.url === 'https://api.resend.com/emails').body;
  assert.deepEqual(mail.to, ['taro@shiken.co.jp']);
  assert.equal(mail.subject, '会社の Copilot 早見表（PDF）');
  assert.equal(mail.from, '株式会社TechWorker <media@news.techworker.co.jp>');
  assert.equal(mail.reply_to, 'info@techworker.co.jp');
  assert.ok(mail.text.startsWith('試験株式会社\n試験 太郎 様\n'));
  assert.ok(mail.text.includes(PDF) && mail.html.includes(PDF));
  assert.ok(mail.text.includes('https://kenshu.techworker.co.jp/contact/?utm_source=copilot-hayamihyo&utm_medium=email#apply'));
  assert.match(notionMessage(calls), /\n早見表のメール：送った（em_1）$/);
  // メールを送ってから Slack・Notion に送る（どちらにも送れたかの1行が載る）
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.match(calls.find((c) => c.url.startsWith('https://hooks.slack.test')).body.blocks.find((b) => b.text?.text?.startsWith('*相談内容*')).text.text, /早見表のメール：送った/);
});

test('Copilot 早見表は Resend が送信の枠を超えて断ったら、画面で PDF を渡し、送れなかったことを Notion に残す', async () => {
  for (const name of ['daily_quota_exceeded', 'monthly_quota_exceeded']) {
    const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { status: 429, body: { statusCode: 429, name, message: 'quota' } } });
    const res = await postKenshu(HAYAMIHYO, { RESEND_API_KEY: 'r' });
    assert.equal(res.status, 200, name);
    assert.deepEqual(await res.json(), { success: true, lead: true, mailed: false, pdf: PDF }, name);
    assert.match(notionMessage(calls), new RegExp(`早見表のメール：送れず（Resend 429 ${name}）。画面で PDF を渡した$`), name);
  }
});

test('Copilot 早見表は Resend への通信が落ちても、鍵が無くても、画面で PDF を渡す', async () => {
  let calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': new TypeError('network') });
  let res = await postKenshu(HAYAMIHYO, { RESEND_API_KEY: 'r' });
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: false, pdf: PDF });
  assert.match(notionMessage(calls), /送れず（Resend TypeError）/);

  calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
  res = await postKenshu(HAYAMIHYO);
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: false, pdf: PDF });
  assert.match(notionMessage(calls), /送れず（RESEND_API_KEY が無い）/);
});

test('Copilot 早見表のメールの HTML は、入れた名前と会社名をそのまま組み込まない', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_2' } } });
  await postKenshu({ ...HAYAMIHYO, name: '<b>太郎</b>', company: 'A&B "商事"' }, { RESEND_API_KEY: 'r' });
  const mail = calls.find((c) => c.url === 'https://api.resend.com/emails').body;
  assert.ok(mail.html.includes('A&amp;B &quot;商事&quot;<br>&lt;b&gt;太郎&lt;/b&gt; 様'));
  assert.ok(!mail.html.includes('<b>太郎</b>'));
});

// 研修サイトの Power Automate 入門の早見表（automation_ep01_hayamihyo、2026-12-10 から）：Copilot 早見表と同じ受け口・同じ判定で、PDF と件名だけが違う
const EP01 = {
  email: 'taro@shiken.co.jp', name: '試験 太郎', company: '試験株式会社',
  inquiry_type: 'automation_ep01_hayamihyo', source: '研修サイト', website: '',
  message: '資料の請求：Power Automate 入門の早見表（PDF 1枚）',
  intent_referrer: 'https://www.youtube.com/', intent_landing: '/automation/template/ep01/', intent_landing_title: 'Power Automate 入門の Excel テンプレートと3つの式｜TechWorker 法人向け生成AI研修',
  intent_utm: 'youtube|video|shanai-ai-ep01', intent_pages: '/automation/template/ep01/', intent_visits: '1',
};
const EP01_PDF = 'https://kenshu.techworker.co.jp/dl/automation-ep01-hayamihyo-2026-12.pdf';

test('Power Automate 入門の早見表は、電話・部署・役職なしで受け付け、入れたアドレスにリンクを送り、種別と UTM を Notion と Slack に残す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_e1' } } });
  const res = await postKenshu(EP01, { RESEND_API_KEY: 'r' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: true });
  const mail = calls.find((c) => c.url === 'https://api.resend.com/emails').body;
  assert.deepEqual(mail.to, ['taro@shiken.co.jp']);
  assert.equal(mail.subject, 'Power Automate 入門の早見表（PDF）');
  assert.equal(mail.from, '株式会社TechWorker <media@news.techworker.co.jp>');
  assert.equal(mail.reply_to, 'info@techworker.co.jp');
  assert.ok(mail.text.startsWith('試験株式会社\n試験 太郎 様\n\nPower Automate 入門の早見表（PDF 1枚）のリンクをお送りします。\n'));
  assert.ok(mail.text.includes(EP01_PDF) && mail.html.includes(EP01_PDF));
  assert.ok(!/Copilot/.test(mail.text + mail.html));
  assert.ok(mail.text.includes('https://kenshu.techworker.co.jp/contact/?utm_source=automation-ep01-hayamihyo&utm_medium=email&utm_campaign=shanai-ai-ep01#apply'));
  const p = calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties;
  assert.equal(p['問い合わせ種別'].select.name, 'Power Automate 入門の早見表の受け取り');
  assert.equal(p['UTM'].rich_text[0].text.content, 'utm_source=youtube / utm_medium=video / utm_campaign=shanai-ai-ep01');
  assert.equal(p['電話番号'], undefined);
  assert.match(notionMessage(calls), /^資料の請求：Power Automate 入門の早見表（PDF 1枚）\n早見表のメール：送った（em_e1）$/);
  const slack = calls.find((c) => c.url.startsWith('https://hooks.slack.test')).body;
  assert.match(slack.blocks[0].text.text, /^【Power Automate 入門の早見表の受け取り】問い合わせ: /);
});

test('Power Automate 入門の早見表も個人のメールを断り、どこにも送らない', async () => {
  const calls = fakeFetch({});
  for (const email of ['a@gmail.com', 'a@yahoo.co.jp', 'a@outlook.com', 'a@icloud.com', 'a@docomo.ne.jp']) {
    const res = await postKenshu({ ...EP01, email });
    assert.equal(res.status, 400, email);
    assert.deepEqual(await res.json(), { error: 'free_email', fields: ['email'] }, email);
  }
  assert.equal(calls.length, 0);
});

test('Power Automate 入門の早見表は、メールを送れなかったときだけ画面にこの回の PDF を返す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { status: 429, body: { statusCode: 429, name: 'daily_quota_exceeded', message: 'quota' } } });
  const res = await postKenshu(EP01, { RESEND_API_KEY: 'r' });
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: false, pdf: EP01_PDF });
  assert.match(notionMessage(calls), /早見表のメール：送れず（Resend 429 daily_quota_exceeded）。画面で PDF を渡した$/);
});

// 研修サイトの Copilot Studio 入門の早見表（automation_ep02_hayamihyo、2026-12-14 から）：第1回と同じ受け口・同じ判定で、PDF と件名だけが違う
const EP02 = {
  email: 'taro@shiken.co.jp', name: '試験 太郎', company: '試験株式会社',
  inquiry_type: 'automation_ep02_hayamihyo', source: '研修サイト', website: '',
  message: '資料の請求：Copilot Studio 入門の早見表（PDF 1枚）',
  intent_referrer: 'https://www.youtube.com/', intent_landing: '/automation/template/ep02/', intent_landing_title: 'Copilot Studio 入門の指示のひな形と規程の見本｜TechWorker 法人向け生成AI研修',
  intent_utm: 'youtube|video|shanai-ai-ep02', intent_pages: '/automation/template/ep02/', intent_visits: '1',
};
const EP02_PDF = 'https://kenshu.techworker.co.jp/dl/automation-ep02-hayamihyo-2026-12.pdf';

test('Copilot Studio 入門の早見表は、電話・部署・役職なしで受け付け、入れたアドレスにリンクを送り、種別と UTM を Notion と Slack に残す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_e2' } } });
  const res = await postKenshu(EP02, { RESEND_API_KEY: 'r' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: true });
  const mail = calls.find((c) => c.url === 'https://api.resend.com/emails').body;
  assert.deepEqual(mail.to, ['taro@shiken.co.jp']);
  assert.equal(mail.subject, 'Copilot Studio 入門の早見表（PDF）');
  assert.equal(mail.from, '株式会社TechWorker <media@news.techworker.co.jp>');
  assert.equal(mail.reply_to, 'info@techworker.co.jp');
  assert.ok(mail.text.startsWith('試験株式会社\n試験 太郎 様\n\nCopilot Studio 入門の早見表（PDF 1枚）のリンクをお送りします。\n'));
  assert.ok(mail.text.includes(EP02_PDF) && mail.html.includes(EP02_PDF));
  assert.ok(!/Power Automate|ep01/.test(mail.text + mail.html));
  assert.ok(mail.text.includes('https://kenshu.techworker.co.jp/contact/?utm_source=automation-ep02-hayamihyo&utm_medium=email&utm_campaign=shanai-ai-ep02#apply'));
  const p = calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties;
  assert.equal(p['問い合わせ種別'].select.name, 'Copilot Studio 入門の早見表の受け取り');
  assert.equal(p['UTM'].rich_text[0].text.content, 'utm_source=youtube / utm_medium=video / utm_campaign=shanai-ai-ep02');
  assert.equal(p['電話番号'], undefined);
  assert.match(notionMessage(calls), /^資料の請求：Copilot Studio 入門の早見表（PDF 1枚）\n早見表のメール：送った（em_e2）$/);
  const slack = calls.find((c) => c.url.startsWith('https://hooks.slack.test')).body;
  assert.match(slack.blocks[0].text.text, /^【Copilot Studio 入門の早見表の受け取り】問い合わせ: /);
});

test('Copilot Studio 入門の早見表も個人のメールを断り、どこにも送らない', async () => {
  const calls = fakeFetch({});
  for (const email of ['a@gmail.com', 'a@yahoo.co.jp', 'a@outlook.com', 'a@icloud.com', 'a@docomo.ne.jp']) {
    const res = await postKenshu({ ...EP02, email });
    assert.equal(res.status, 400, email);
    assert.deepEqual(await res.json(), { error: 'free_email', fields: ['email'] }, email);
  }
  assert.equal(calls.length, 0);
});

test('Copilot Studio 入門の早見表は、メールを送れなかったときだけ画面にこの回の PDF を返す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { status: 429, body: { statusCode: 429, name: 'daily_quota_exceeded', message: 'quota' } } });
  const res = await postKenshu(EP02, { RESEND_API_KEY: 'r' });
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: false, pdf: EP02_PDF });
  assert.match(notionMessage(calls), /早見表のメール：送れず（Resend 429 daily_quota_exceeded）。画面で PDF を渡した$/);
});

// 研修サイトの Copilot Studio のワークフロー入門の早見表（automation_ep03_hayamihyo、2026-12-15 から）：第2回と同じ受け口・同じ判定で、PDF と件名だけが違う
const EP03 = {
  email: 'taro@shiken.co.jp', name: '試験 太郎', company: '試験株式会社',
  inquiry_type: 'automation_ep03_hayamihyo', source: '研修サイト', website: '',
  message: '資料の請求：Copilot Studio のワークフロー入門の早見表（PDF 1枚）',
  intent_referrer: 'https://www.youtube.com/', intent_landing: '/automation/template/ep03/', intent_landing_title: 'Copilot Studio のワークフロー入門のひな形と見本｜TechWorker 法人向け生成AI研修',
  intent_utm: 'youtube|video|shanai-ai-ep03', intent_pages: '/automation/template/ep03/', intent_visits: '1',
};
const EP03_PDF = 'https://kenshu.techworker.co.jp/dl/automation-ep03-hayamihyo-2026-12.pdf';

test('Copilot Studio のワークフロー入門の早見表は、電話・部署・役職なしで受け付け、入れたアドレスにリンクを送り、種別と UTM を Notion と Slack に残す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_e3' } } });
  const res = await postKenshu(EP03, { RESEND_API_KEY: 'r' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: true });
  const mail = calls.find((c) => c.url === 'https://api.resend.com/emails').body;
  assert.deepEqual(mail.to, ['taro@shiken.co.jp']);
  assert.equal(mail.subject, 'Copilot Studio のワークフロー入門の早見表（PDF）');
  assert.equal(mail.reply_to, 'info@techworker.co.jp');
  assert.ok(mail.text.startsWith('試験株式会社\n試験 太郎 様\n\nCopilot Studio のワークフロー入門の早見表（PDF 1枚）のリンクをお送りします。\n'));
  assert.ok(mail.text.includes(EP03_PDF) && mail.html.includes(EP03_PDF));
  assert.ok(!/Power Automate|ep01|ep02/.test(mail.text + mail.html));
  assert.ok(mail.text.includes('https://kenshu.techworker.co.jp/contact/?utm_source=automation-ep03-hayamihyo&utm_medium=email&utm_campaign=shanai-ai-ep03#apply'));
  const p = calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties;
  assert.equal(p['問い合わせ種別'].select.name, 'Copilot Studio のワークフロー入門の早見表の受け取り');
  assert.equal(p['UTM'].rich_text[0].text.content, 'utm_source=youtube / utm_medium=video / utm_campaign=shanai-ai-ep03');
  assert.equal(p['電話番号'], undefined);
  assert.match(notionMessage(calls), /^資料の請求：Copilot Studio のワークフロー入門の早見表（PDF 1枚）\n早見表のメール：送った（em_e3）$/);
  const slack = calls.find((c) => c.url.startsWith('https://hooks.slack.test')).body;
  assert.match(slack.blocks[0].text.text, /^【Copilot Studio のワークフロー入門の早見表の受け取り】問い合わせ: /);
});

test('Copilot Studio のワークフロー入門の早見表も個人のメールを断り、どこにも送らない', async () => {
  const calls = fakeFetch({});
  for (const email of ['a@gmail.com', 'a@yahoo.co.jp', 'a@outlook.com', 'a@icloud.com', 'a@docomo.ne.jp']) {
    const res = await postKenshu({ ...EP03, email });
    assert.equal(res.status, 400, email);
    assert.deepEqual(await res.json(), { error: 'free_email', fields: ['email'] }, email);
  }
  assert.equal(calls.length, 0);
});

test('Copilot Studio のワークフロー入門の早見表は、メールを送れなかったときだけ画面にこの回の PDF を返す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { status: 429, body: { statusCode: 429, name: 'daily_quota_exceeded', message: 'quota' } } });
  const res = await postKenshu(EP03, { RESEND_API_KEY: 'r' });
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: false, pdf: EP03_PDF });
  assert.match(notionMessage(calls), /早見表のメール：送れず（Resend 429 daily_quota_exceeded）。画面で PDF を渡した$/);
});

// ヒンバンAI のサービス概要資料（2026-12-09 から）：申込のあとすぐ、入れたアドレスに PDF のリンクをメールで送る。営業と判定した送信には送らない
const DECK = {
  company: '試験商事株式会社', department: '営業部', position: '課長', name: '試験 花子', email: 'hanako@shiken-shoji.co.jp', phone: '03-1234-5678',
  inquiry_type: 'hinban_deck', source: 'ヒンバンAI（資料の受け取り）', website: '',
};
const DECK_PDF = 'https://hinban.techworker.co.jp/dl/94645831a0/HinbanAI_ServiceOverview_TechWorker.pdf';

test('ヒンバンAI の資料の申込は、入れたアドレスに資料のリンクをメールで送り、Notion と Slack に送れたことを残す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_h1' } } });
  const res = await postForm(DECK, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: true });
  const mail = calls.find((c) => c.url === 'https://api.resend.com/emails').body;
  assert.deepEqual(mail.to, ['hanako@shiken-shoji.co.jp']);
  assert.equal(mail.subject, '【株式会社TechWorker】ヒンバンAI サービス概要資料のお届け');
  assert.equal(mail.from, '株式会社TechWorker <media@news.techworker.co.jp>');
  assert.equal(mail.reply_to, 'info@techworker.co.jp');
  assert.ok(mail.text.startsWith('試験商事株式会社\n試験 花子 様\n'));
  // PDF は sokumitsu-site で差し替わるので、本文に枚数を書かない
  assert.ok(!/\d+枚/.test(mail.text + mail.html));
  for (const s of [DECK_PDF, '資料（PDF）', 'https://calendar.app.google/Brhn6QYFKuccQ97v8', 'https://hinban.techworker.co.jp/contact.html', '090-9258-5636', '平日 9:00〜18:00']) {
    assert.ok(mail.text.includes(s), s);
    assert.ok(mail.html.includes(s), s);
  }
  // 署名の Web の行は URL だけ。本文にかぎ括弧を使わない
  assert.match(mail.text, /\n株式会社TechWorker\n電話 090-9258-5636\nhttps:\/\/hinban\.techworker\.co\.jp\/\n/);
  assert.ok(!/[「」]/.test(mail.text));
  // 本文が定型だけなので営業の判定にかけず、メールを送ってから Slack・Notion に送る
  assert.equal(calls.some((c) => c.url.startsWith('https://api.anthropic.com')), false);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.match(notionMessage(calls), /^資料のメール：送った（em_h1）$/);
  const p = calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties;
  assert.equal(p['問い合わせ種別'].select.name, 'ヒンバンAI サービス概要資料');
  assert.equal(p['Slack通知'].select.name, '届いた');
  const slack = calls.find((c) => c.url.startsWith('https://hooks.slack.test')).body;
  assert.match(slack.blocks[0].text.text, /^【ヒンバンAI サービス概要資料】問い合わせ: /);
  assert.match(slack.blocks.find((b) => b.text?.text?.startsWith('*相談内容*')).text.text, /資料のメール：送った/);
});

test('ヒンバンAI の資料の申込でも、営業と判定したらメールを送らない', async () => {
  const calls = fakeFetch({ 'https://api.anthropic.com': SALES_VERDICT, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'x' } } });
  const res = await postForm({ ...DECK, message: '貴社のお役に立てると思い、広告枠のご提案です' }, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, lead: false });
  assert.ok(!calls.some((c) => c.url.startsWith('https://api.resend.com')));
  assert.ok(!calls.some((c) => c.url.startsWith('https://hooks.slack.test')));
});

test('ヒンバンAI の資料は、Resend が断っても受付は成功にし、送れなかったことを Notion に残す（画面で PDF は渡さない）', async () => {
  let calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { status: 429, body: { statusCode: 429, name: 'daily_quota_exceeded' } } });
  let res = await postForm(DECK, { RESEND_API_KEY: 'r' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: false });
  assert.match(notionMessage(calls), /^資料のメール：送れず（Resend 429 daily_quota_exceeded）。手で送る$/);

  calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
  res = await postForm(DECK);
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: false });
  assert.match(notionMessage(calls), /送れず（RESEND_API_KEY が無い）/);
});

test('ヒンバンAI の資料のメールの HTML は、入れた名前と会社名をそのまま組み込まない', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_h2' } } });
  await postForm({ ...DECK, name: '<img src=x>', company: 'A&B' }, { RESEND_API_KEY: 'r' });
  const mail = calls.find((c) => c.url === 'https://api.resend.com/emails').body;
  assert.ok(mail.html.includes('A&amp;B<br>&lt;img src=x&gt; 様'));
  assert.ok(!mail.html.includes('<img src=x>'));
});

// 営業資料 v26：秘密保持契約の前は弊社の見本の帳票で実演し、御社の帳票は契約の後。前の文（帳票をお持ちいただければその場で実演）が戻ったら落とす
test('ヒンバンAI の資料のメール2種は、見本の帳票の実演と、秘密保持契約の後の帳票のお試しを書く', async () => {
  for (const body of [DECK, TRY]) {
    const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_v26' } } });
    await postForm(body, { RESEND_API_KEY: 'r' });
    const mail = calls.find((c) => c.url === 'https://api.resend.com/emails').body;
    for (const part of [mail.text, mail.html]) {
      assert.ok(part.includes('弊社の見本の帳票で品番の照合と下書きを実演します'), body.inquiry_type);
      assert.ok(part.includes('秘密保持契約の後に、御社の帳票1〜3件でお試しいただけます'), body.inquiry_type);
      assert.ok(!/お持ちいただければ|2週間の無料検証/.test(part), body.inquiry_type);
    }
  }
});

test('ヒンバンAI のほかの申込（事前デモ・レポート）ではメールを送らない', async () => {
  for (const inquiry_type of ['sokumitsu_demo', 'sokumitsu_report']) {
    const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
    const res = await postForm({ ...DECK, inquiry_type }, { RESEND_API_KEY: 'r' });
    assert.deepEqual(await res.json(), { success: true, lead: true }, inquiry_type);
    assert.ok(!calls.some((c) => c.url.startsWith('https://api.resend.com')), inquiry_type);
  }
});

test('早見表のほかの申込ではメールを送らず、返事も今まで通り', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
  const res = await postKenshu({ ...FORM, inquiry_type: 'kenshu_document', source: '研修サイト', message: '' }, { RESEND_API_KEY: 'r' });
  assert.deepEqual(await res.json(), { success: true, lead: true });
  assert.ok(!calls.some((c) => c.url.startsWith('https://api.resend.com')));
});

// ヒンバンAI のお試しの直後の受け口（hinban_try_deck、2026-12-15 から）：結果と資料を受け取る。必須は6項目。FAX DM の UTM を残す
const FAX_UTM = { utm_source: 'faxdm', utm_medium: 'offline', utm_campaign: '202612', utm_content: 'fax_a1_kairan' };
const FAX_UTM_LINE = 'utm_source=faxdm / utm_medium=offline / utm_campaign=202612 / utm_content=fax_a1_kairan';
// 営業に要る6項目（会社名・部署・役職・お名前・メール・電話）
const SIX_FIELDS = ['company', 'department', 'position', 'name', 'email', 'phone'];
const SIX = { company: '試験商事株式会社', department: '業務部', position: '課長', name: '試験 花子', email: 'jimu@shiken-shoji.co.jp', phone: '03-1234-5678' };
const TRY = {
  ...SIX, inquiry_type: 'hinban_try_deck', website: '',
  try_industry: '電材の見積依頼FAX', try_summary: '12行のうち9行はそのまま通せる、3行は候補から選ぶ',
  page_url: 'https://hinban.techworker.co.jp/?utm_source=faxdm&utm_medium=offline&utm_campaign=202612&utm_content=fax_a1_kairan#try-window',
  ...FAX_UTM,
};
const notionProps = (calls) => calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties;
const slackBody = (calls) => calls.find((c) => c.url.startsWith('https://hooks.slack.test')).body;
const slackText = (calls) => JSON.stringify(slackBody(calls));

test('お試し直後の受け口は、6項目そろえば受け付け、資料のメールを送り、6項目・UTM・お試しの結果を Notion と Slack に残す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_t1' } } });
  const res = await postForm(TRY, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: true });
  // 本文は定型だけなので営業の判定にかけず、メールを先に送る
  assert.equal(calls.some((c) => c.url.startsWith('https://api.anthropic.com')), false);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  const mail = calls[0].body;
  assert.deepEqual(mail.to, ['jimu@shiken-shoji.co.jp']);
  assert.equal(mail.subject, '【株式会社TechWorker】ヒンバンAI お試しの結果とサービス概要資料のお届け');
  assert.ok(mail.text.startsWith('試験商事株式会社\n試験 花子 様\n'));
  for (const s of [DECK_PDF, '先ほどお試しいただいた結果', '見本：電材の見積依頼FAX', '12行のうち9行はそのまま通せる', 'https://hinban.techworker.co.jp/contact.html', '090-9258-5636']) {
    assert.ok(mail.text.includes(s), s);
    assert.ok(mail.html.includes(s), s);
  }
  assert.ok(!/[「」]/.test(mail.text));
  const p = notionProps(calls);
  assert.equal(p['問い合わせ種別'].select.name, 'ヒンバンAI お試し直後の資料');
  assert.equal(p['ソース'].select.name, 'ヒンバンAI（お試し直後）');
  assert.equal(p['UTM'].rich_text[0].text.content, FAX_UTM_LINE);
  assert.equal(p['お名前'].title[0].text.content, '試験 花子');
  assert.equal(p['部署'].rich_text[0].text.content, '業務部');
  assert.equal(p['役職'].rich_text[0].text.content, '課長');
  assert.equal(p['電話番号'].phone_number, '03-1234-5678');
  const msg = notionMessage(calls);
  for (const s of ['お試し直後のフォームから', '試した見本：電材の見積依頼FAX', 'お試しの結果：12行のうち9行', '送ったページ：https://hinban.techworker.co.jp/?utm_source=faxdm', '資料のメール：送った（em_t1）']) assert.ok(msg.includes(s), s);
  const slack = slackBody(calls);
  assert.match(slack.blocks[0].text.text, /^【ヒンバンAI お試し直後の資料】問い合わせ: 試験 花子$/);
  assert.ok(slack.blocks.find((b) => b.fields).fields.some((f) => f.text === `*UTM（今回）*\n${FAX_UTM_LINE}`));
  assert.ok(slackText(calls).includes(`UTM: ${FAX_UTM_LINE}`));
  for (const v of Object.values(SIX)) assert.ok(slackText(calls).includes(v), v);
});

test('お試し直後の受け口は、電話の桁が違えば 400、個人のメールは通す', async () => {
  fakeFetch({});
  const bad = await postForm({ ...TRY, phone: '123' }, { RESEND_API_KEY: 'r' });
  assert.equal(bad.status, 400);
  assert.deepEqual((await bad.json()).fields, ['phone']);
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'x' } } });
  const ok = await postForm({ ...TRY, email: 'jimu@gmail.com' }, { RESEND_API_KEY: 'r' });
  assert.equal(ok.status, 200);
  assert.deepEqual(calls.find((c) => c.url === 'https://api.resend.com/emails').body.to, ['jimu@gmail.com']);
});

test('お試し直後の受け口で、結果が無ければ資料のメールは hinban_deck と同じ件名、UTM の欄が無ければ page_url から取る', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'x' } } });
  const { try_industry, try_summary, utm_source, utm_medium, utm_campaign, utm_content, ...rest } = TRY;
  const res = await postForm(rest, { RESEND_API_KEY: 'r' });
  assert.equal(res.status, 200);
  const mail = calls.find((c) => c.url === 'https://api.resend.com/emails').body;
  assert.equal(mail.subject, '【株式会社TechWorker】ヒンバンAI サービス概要資料のお届け');
  assert.ok(!mail.text.includes('先ほどお試しいただいた結果'));
  assert.equal(notionProps(calls)['UTM'].rich_text[0].text.content, FAX_UTM_LINE);
});

test('お試しの結果をメールに載せるときは、URL を除き、短く切り、HTML をそのまま組み込まない', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'x' } } });
  await postForm({ ...TRY, try_summary: `<b>安い</b> https://spam.example/x ${'あ'.repeat(500)}` }, { RESEND_API_KEY: 'r' });
  const mail = calls.find((c) => c.url === 'https://api.resend.com/emails').body;
  assert.ok(!mail.text.includes('spam.example') && !mail.html.includes('spam.example'));
  assert.ok(!mail.html.includes('<b>安い</b>'));
  assert.ok(!mail.text.includes('あ'.repeat(300)));
});

test('既存の hinban_deck と事前デモでも、UTM の欄を送れば Notion と Slack に utm_content まで残る', async () => {
  for (const inquiry_type of ['hinban_deck', 'sokumitsu_demo']) {
    const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'x' } } });
    const res = await postForm({ ...DECK, inquiry_type, ...FAX_UTM }, { RESEND_API_KEY: 'r' });
    assert.equal(res.status, 200, inquiry_type);
    assert.equal(notionProps(calls)['UTM'].rich_text[0].text.content, FAX_UTM_LINE, inquiry_type);
    assert.ok(JSON.stringify(slackBody(calls)).includes(FAX_UTM_LINE), inquiry_type);
  }
});

test('UTM の欄が無い事前デモでも、今回の訪問の記録から UTM を残し、初回の訪問と違えば両方を残す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
  await postForm({ ...DECK, inquiry_type: 'sokumitsu_demo', intent_referrer: '(direct)', intent_landing: '/', intent_utm: 'faxdm|offline|202612',
    intent_first_referrer: 'https://www.google.com/', intent_first_landing: '/', intent_first_utm: '||', intent_first_at: '2026-11-01' });
  assert.equal(notionProps(calls)['UTM'].rich_text[0].text.content, 'utm_source=faxdm / utm_medium=offline / utm_campaign=202612');
  const calls2 = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
  await postForm({ ...DECK, inquiry_type: 'sokumitsu_demo', intent_referrer: '(direct)', intent_landing: '/', intent_utm: 'faxdm|offline|202612',
    intent_first_referrer: 'https://www.google.com/', intent_first_landing: '/', intent_first_utm: 'google|cpc|brand', intent_first_at: '2026-11-01' });
  assert.equal(notionProps(calls2)['UTM'].rich_text[0].text.content, 'utm_source=faxdm / utm_medium=offline / utm_campaign=202612｜初回の訪問 google|cpc|brand');
});

// FAX DM の資料請求（QR の着地 hinban.techworker.co.jp/?utm_source=faxdm…#contact）。必須は6項目のまま、件名と相談内容で FAX DM と分かるようにする
const FAX_DECK = {
  ...SIX, inquiry_type: 'hinban_deck', source: 'ヒンバンAI（資料の受け取り）', website: '',
  page_url: 'https://hinban.techworker.co.jp/?utm_source=faxdm&utm_medium=offline&utm_campaign=202612&utm_content=fax_a1_kairan#contact',
  ...FAX_UTM,
};

test('FAX DM の資料請求（hinban_deck・utm_source=faxdm）は、6項目そろえば受け付け、資料のメールを送り、6項目・UTM と FAX DM の印を Notion と Slack に残す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_f1' } } });
  const res = await postForm(FAX_DECK, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: true });
  assert.equal(calls.some((c) => c.url.startsWith('https://api.anthropic.com')), false);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  const mail = calls[0].body;
  assert.deepEqual(mail.to, ['jimu@shiken-shoji.co.jp']);
  assert.equal(mail.subject, '【株式会社TechWorker】ヒンバンAI サービス概要資料のお届け');
  assert.ok(mail.text.startsWith('試験商事株式会社\n試験 花子 様\n'));
  assert.ok(mail.text.includes(DECK_PDF) && mail.html.includes(DECK_PDF));
  const p = notionProps(calls);
  assert.equal(p['問い合わせ種別'].select.name, 'ヒンバンAI サービス概要資料');
  assert.equal(p['UTM'].rich_text[0].text.content, FAX_UTM_LINE);
  assert.equal(p['お名前'].title[0].text.content, '試験 花子');
  assert.equal(p['電話番号'].phone_number, '03-1234-5678');
  assert.equal(p['Slack通知'].select.name, '届いた');
  const msg = notionMessage(calls);
  for (const s of ['FAX DM の資料請求から', '資料のメール：送った（em_f1）']) assert.ok(msg.includes(s), s);
  const slack = slackBody(calls);
  assert.match(slack.blocks[0].text.text, /^【ヒンバンAI サービス概要資料｜FAX DM 資料請求】問い合わせ: 試験 花子$/);
  assert.ok(slack.blocks.find((b) => b.fields).fields.some((f) => f.text === `*UTM（今回）*\n${FAX_UTM_LINE}`));
  for (const v of Object.values(SIX)) assert.ok(slackText(calls).includes(v), v);
});

test('FAX DM の資料請求は、UTM の欄が無くても page_url か今回の訪問の記録（intent_utm）から faxdm を UTM の列に残す', async () => {
  const { utm_source, utm_medium, utm_campaign, utm_content, ...noFields } = FAX_DECK;
  for (const form of [noFields, { ...noFields, page_url: '', intent_utm: 'faxdm|offline|202612', intent_landing: '/' }]) {
    const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'x' } } });
    const res = await postForm(form, { RESEND_API_KEY: 'r' });
    assert.equal(res.status, 200);
    assert.match(notionProps(calls)['UTM'].rich_text[0].text.content, /^utm_source=faxdm \/ utm_medium=offline \/ utm_campaign=202612/);
    assert.match(slackBody(calls).blocks[0].text.text, /｜FAX DM 資料請求】/);
  }
});

// 値上げのページ（hinban.techworker.co.jp/neage/、2026-12-25）の品番の申込：ページの約束と同じ文のメールを送り、営業の判定で止めず、品番を全部残す。見分けは送ったページだけ（utm は見ない）
const NEAGE = { ...DECK, page_url: 'https://hinban.techworker.co.jp/neage/', message: 'WTP50011WP\nWN1001SW' };
const NEAGE_SUBJECT = '【株式会社TechWorker】品番のお申し込みを受け付けました';
const NEAGE_TEXT = `試験商事株式会社
試験 花子 様

お申し込みいただき、ありがとうございます。パナソニックの品番に定価を入れるお申し込みを受け付けました。

申込欄に品番をお書きいただいた場合は、定価を入れてメールでお返しします。
まだお書きでない場合は、このメールにそのまま返信して、品番をお送りください。同じように定価を入れてお返しします。
定価を入れてお返しするのは、申込欄にお書きいただいた分と返信でお送りいただいた分を合わせて、1社100品番までです。

パナソニックとの提携・代理はありません。
正はメーカーの価格表です。

値上げのお願い文（Word）と新旧単価表（Excel）は、次のページからいつでも保存できます。
https://hinban.techworker.co.jp/neage/

ヒンバンAI のサービス概要資料（PDF）は、次のリンクからダウンロードできます。
${DECK_PDF}

株式会社TechWorker
info@techworker.co.jp
https://hinban.techworker.co.jp/

お心当たりが無い場合は、このメールを破棄してください。`;
const SALES_PITCH = '貴社のお役に立てると思い、広告枠のご提案です';
const allRoutes = () => ({ 'https://api.anthropic.com': SALES_VERDICT, 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_n1' } } });
const mailBody = (calls) => calls.find((c) => c.url === 'https://api.resend.com/emails')?.body;

test('値上げのページの品番の申込には、ページの約束と同じ文のメールが届き、携帯番号が無い（utm なし・品番なし・FAX の utm つきでも同じ）', async () => {
  for (const form of [NEAGE, { ...NEAGE, message: '' }, { ...NEAGE, page_url: 'https://hinban.techworker.co.jp/neage' },
    { ...NEAGE, ...FAX_UTM, page_url: 'https://hinban.techworker.co.jp/neage/?utm_source=faxdm&utm_content=fax_denzai_neage#form' }]) {
    const calls = fakeFetch(allRoutes());
    const res = await postForm(form, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
    assert.deepEqual(await res.json(), { success: true, lead: true, mailed: true });
    const mail = mailBody(calls);
    assert.equal(mail.subject, NEAGE_SUBJECT);
    assert.equal(mail.from, '株式会社TechWorker <media@news.techworker.co.jp>');
    assert.equal(mail.reply_to, 'info@techworker.co.jp');
    assert.deepEqual(mail.to, ['hanako@shiken-shoji.co.jp']);
    assert.equal(mail.text, NEAGE_TEXT);
    // HTML もタグを外せば同じ文
    assert.equal(mail.html.replace(/<br>/g, '\n').replace(/<\/p>\n<p>/g, '\n\n').replace(/<[^>]+>/g, '').trim(), NEAGE_TEXT);
    assert.ok(mail.html.includes('<a href="https://hinban.techworker.co.jp/neage/">') && mail.html.includes(`<a href="${DECK_PDF}">`));
    assert.ok(!/0[789]0-?\d{4}-?\d{4}|tel:|営業日/.test(mail.subject + mail.text + mail.html));
    assert.match(slackBody(calls).blocks[0].text.text, /^【ヒンバンAI サービス概要資料｜値上げのページ 品番の申込(｜FAX DM 資料請求)?】問い合わせ: 試験 花子$/);
    assert.ok(slackBody(calls).text.includes('値上げのページ 品番の申込'));
    assert.ok(notionMessage(calls).includes('値上げのページ（/neage/）の品番の申込から'));
  }
});

test('値上げのページのメールの HTML は、入れた名前と会社名をそのまま組み込まない', async () => {
  const calls = fakeFetch(allRoutes());
  await postForm({ ...NEAGE, name: '<img src=x>', company: 'A&B' }, { RESEND_API_KEY: 'r' });
  assert.ok(mailBody(calls).html.includes('<p>A&amp;B<br>&lt;img src=x&gt; 様</p>'));
});

test('値上げのページの品番の申込は、営業と判定される文でも止めず、Slack・メール・Notion（未対応）に出す', async () => {
  const calls = fakeFetch(allRoutes());
  const res = await postForm({ ...NEAGE, message: SALES_PITCH }, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: true });
  assert.equal(mailBody(calls).subject, NEAGE_SUBJECT);
  assert.ok(slackText(calls).includes(SALES_PITCH));
  assert.equal(notionSlack(calls), '届いた');
  assert.equal(notionProps(calls)['ステータス'].select.name, '未対応');
});

test('値上げのページの申込でも、ボット対策・送信元・必須の6項目の点検は外れない', async () => {
  const calls = fakeFetch({});
  const env = { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' };
  assert.deepEqual(await (await postForm({ ...NEAGE, website: 'http://bot.example' }, env)).json(), { success: true });
  for (const k of SIX_FIELDS) assert.equal((await postForm({ ...NEAGE, [k]: '' }, env)).status, 400, k);
  const request = new Request('https://techworker.co.jp/contact', { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: JSON.stringify(NEAGE) });
  assert.equal((await onRequestPost({ request, env: { NOTION_API_KEY: 'n', ...env } })).status, 403);
  assert.equal(calls.length, 0);
});

test('値上げのページの100品番（品名・数量つき）は、Notion と Slack に1つも欠けずに残り、どちらの長さの上限も超えない', async () => {
  const rows = Array.from({ length: 100 }, (_, i) => `WTP${50000 + i}WP コスモシリーズワイド21 埋込ダブルコンセント ${i + 1}個`);
  const calls = fakeFetch(allRoutes());
  const res = await postForm({ ...NEAGE, message: rows.join('\n') }, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: true });
  assert.ok(rows.join('\n').length > 3000);
  const notion = notionProps(calls)['相談内容'].rich_text.map((t) => t.text.content);
  const slack = slackBody(calls).blocks.filter((b) => b.text).map((b) => b.text.text);
  // Notion の rich_text は1つ2,000字・100個まで、Slack の section は1つ3,000字・50個まで
  assert.ok(notion.every((t) => t.length <= 2000) && notion.length <= 100);
  assert.ok(slack.every((t) => t.length <= 3000) && slackBody(calls).blocks.length <= 50);
  for (const all of [notion.join(''), slack.join('')]) {
    assert.ok(all.includes(rows.join('\n')));
    assert.ok(all.includes('資料のメール：送った（em_n1）'));
  }
  // 行の途中で切らない
  for (const row of rows) assert.ok(slack.some((t) => t.includes(row)), row);
});

test('ほかのページ・ほかの受け口・page_url の無い申込は、メールも営業の判定も Slack の件名も変わらない', async () => {
  const others = {
    'page_url なし': DECK,
    'トップ': { ...DECK, page_url: 'https://hinban.techworker.co.jp/' },
    '紙の utm でトップ': { ...DECK, page_url: 'https://hinban.techworker.co.jp/?utm_source=faxdm&utm_content=fax_denzai_neage#contact' },
    '下の階層': { ...DECK, page_url: 'https://hinban.techworker.co.jp/neage/x' },
    'ほかの host': { ...DECK, page_url: 'https://hinban.techworker.co.jp.evil.example/neage/' },
    'URL でない': { ...DECK, page_url: '/neage/' },
    'お試し直後の受け口': { ...DECK, inquiry_type: 'hinban_try_deck', page_url: NEAGE.page_url },
  };
  for (const [label, form] of Object.entries(others)) {
    let calls = fakeFetch(allRoutes());
    await postForm(form, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
    assert.equal(mailBody(calls).subject, '【株式会社TechWorker】ヒンバンAI サービス概要資料のお届け', label);
    assert.ok(mailBody(calls).text.includes('090-9258-5636'), label);
    assert.ok(!slackText(calls).includes('値上げのページ'), label);

    calls = fakeFetch(allRoutes());
    const res = await postForm({ ...form, message: SALES_PITCH }, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
    assert.deepEqual(await res.json(), { success: true, lead: false }, label);
    assert.equal(mailBody(calls), undefined, label);
    assert.equal(notionSlack(calls), '流さず（営業）', label);
  }
});

test('通常の hinban_deck の Slack の件名に FAX DM は付かない', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'x' } } });
  await postForm(DECK, { RESEND_API_KEY: 'r' });
  assert.match(slackBody(calls).blocks[0].text.text, /^【ヒンバンAI サービス概要資料】問い合わせ: /);
});

// 任意の自由記述（message）：hinban_deck・hinban_try_deck は空でも通り、書いた中身は Notion の「相談内容」と Slack の「相談内容」に残る（事前デモ /contact.html と同じ扱い。2026-12-15 古野さん指示）
const NOT_SALES = { body: { content: [{ type: 'tool_use', input: { sales: false, reason: '' } }] } };
const MESSAGE_CASES = {
  'hinban_deck（通常）': { ...DECK },
  'hinban_deck（utm_source=faxdm）': FAX_DECK,
  'hinban_try_deck（通常）': { ...TRY, page_url: 'https://hinban.techworker.co.jp/#try-window', utm_source: '', utm_medium: '', utm_campaign: '', utm_content: '' },
  'hinban_try_deck（utm_source=faxdm）': TRY,
};
for (const [label, form] of Object.entries(MESSAGE_CASES)) {
  test(`${label} は自由記述（message）が空でも受け付け、資料のメールを送る`, async () => {
    for (const body of [{ ...form, message: '' }, (({ message, ...r }) => r)(form)]) {
      const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'x' } } });
      const res = await postForm(body, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
      assert.equal(res.status, 200, label);
      assert.equal(calls.some((c) => c.url.startsWith('https://api.anthropic.com')), false, label);
      assert.ok(calls.some((c) => c.url === 'https://api.resend.com/emails'), label);
      assert.equal(notionProps(calls)['Slack通知'].select.name, '届いた', label);
    }
  });
  test(`${label} は自由記述（message）に書いた中身を Notion の相談内容と Slack の相談内容に残す`, async () => {
    const written = '販売管理は自社開発です。FAX は月300枚ほど届きます。';
    const calls = fakeFetch({ 'https://api.anthropic.com': NOT_SALES, 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'x' } } });
    const res = await postForm({ ...form, message: written }, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
    assert.equal(res.status, 200, label);
    assert.ok(notionMessage(calls).includes(written), label);
    const field = slackBody(calls).blocks.find((b) => b.text?.text?.startsWith('*相談内容*'));
    assert.ok(field && field.text.text.includes(written), label);
    assert.ok(calls.some((c) => c.url === 'https://api.resend.com/emails'), label);
  });
}

test('お試し直後の欄が頭に入れる「お試し窓の結果：…」だけなら営業の判定にかけず、その下の自由記述は判定にかけて残す', async () => {
  const auto = 'お試し窓の結果：電材の見積依頼FAXの見本：全12行のうち自動で確定9行';
  const calls = fakeFetch({ 'https://api.anthropic.com': NOT_SALES, 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'x' } } });
  await postForm({ ...TRY, message: auto }, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
  assert.equal(calls.some((c) => c.url.startsWith('https://api.anthropic.com')), false);
  assert.ok(notionMessage(calls).includes(auto));
  const calls2 = fakeFetch({ 'https://api.anthropic.com': NOT_SALES, 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'x' } } });
  await postForm({ ...TRY, message: `${auto}\n来月の会議で使いたい` }, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
  assert.equal(calls2.some((c) => c.url.startsWith('https://api.anthropic.com')), true);
  assert.ok(notionMessage(calls2).includes('来月の会議で使いたい'));
});

// ─── 再発防止のガード ───
// 2026-10-28・12-15 古野さん決定：必須6項目は絶対に減らさない。
// 会社名・部署・役職・お名前・メール・電話は、CVR のためでも、FAX DM（utm_source=faxdm）経由・お試しの直後を含め、
// どの経由でも必須。12-15 に hinban_try_deck（#367）と faxdm の hinban_deck（#370）を会社名・メールだけにして戻した。
// このテストが落ちたら、テストを直すのではなく contact.js の必須を6項目に戻す（CI の deploy.yml / test.yml がこのテストで止める）
const GUARD_CASES = {
  'hinban_deck（通常）': { ...SIX, inquiry_type: 'hinban_deck', source: 'ヒンバンAI（資料の受け取り）', website: '' },
  'hinban_deck（utm_source=faxdm）': FAX_DECK,
  'hinban_deck（intent_utm だけ faxdm）': (({ utm_source, utm_medium, utm_campaign, utm_content, page_url, ...r }) => ({ ...r, intent_utm: 'faxdm|offline|202612', intent_landing: '/' }))(FAX_DECK),
  'hinban_try_deck（通常）': (({ utm_source, utm_medium, utm_campaign, utm_content, page_url, ...r }) => ({ ...r, page_url: 'https://hinban.techworker.co.jp/#try-window' }))(TRY),
  'hinban_try_deck（utm_source=faxdm）': TRY,
};
for (const [label, form] of Object.entries(GUARD_CASES)) {
  for (const k of SIX_FIELDS) {
    test(`【ガード】${label} は ${k} が欠けると 400 で拒否し、どこにも送らない（2026-10-28・12-15 古野さん決定：必須6項目は絶対に減らさない）`, async () => {
      const { [k]: _omit, ...omitted } = form;
      for (const body of [{ ...form, [k]: '' }, { ...form, [k]: '   ' }, omitted]) {
        const calls = fakeFetch({});
        const res = await postForm(body, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
        assert.equal(res.status, 400, `${label} / ${k} 欠け`);
        assert.ok((await res.json()).fields.includes(k), `${label} / ${k}`);
        assert.equal(calls.length, 0, `${label} / ${k}：Resend・Notion・Slack に送ってはいけない`);
      }
    });
  }
  test(`【ガード】${label} は会社名とメールだけでは 400（部署・役職・お名前・電話が欠けと返る）`, async () => {
    const calls = fakeFetch({});
    const { department, position, name, phone, ...light } = form;
    const res = await postForm(light, { RESEND_API_KEY: 'r' });
    assert.equal(res.status, 400, label);
    assert.deepEqual((await res.json()).fields.sort(), ['department', 'name', 'phone', 'position'].sort(), label);
    assert.equal(calls.length, 0, label);
  });
}

// 研修サイトの助成金のペイ試算の下の「研修のサンプル資料を受け取る」（kenshu_sample、2026-12-19 から）：会社のメール・お名前・会社名の3つで受け、
// メールは送らない（画面が /download/thanks/ でその場で資料を渡す）。/download/ の研修の資料（kenshu_document）は6項目のまま
const SAMPLE = {
  email: 'taro@shiken.co.jp', name: '試験 太郎', company: '試験株式会社',
  inquiry_type: 'kenshu_sample', source: '研修サイト', website: '',
  message: '資料の請求：研修のサンプル資料（助成金のペイ試算から）\n試算：中小企業・20名・時給3,000円・1日30分の時短（自己負担500,000円・ペイ約17営業日）',
};

test('研修のサンプル資料は3項目で受け、メールは送らず、種別と試算の行を Notion に残す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
  const res = await postKenshu(SAMPLE, { RESEND_API_KEY: 'r' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, lead: true });
  assert.ok(!calls.some((c) => c.url.startsWith('https://api.resend.com')));
  const p = calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties;
  assert.equal(p['問い合わせ種別'].select.name, '研修のサンプル資料（助成金の試算から）');
  assert.match(p['相談内容'].rich_text[0].text.content, /試算：中小企業・20名/);
});

test('研修のサンプル資料も、お名前・会社名・メールのどれかが無ければ受け付けない', async () => {
  const calls = fakeFetch({});
  for (const k of ['email', 'name', 'company']) {
    const res = await postKenshu({ ...SAMPLE, [k]: '' });
    assert.equal(res.status, 400, k);
    assert.deepEqual((await res.json()).fields, [k], k);
  }
  assert.equal(calls.length, 0);
});

test('研修の資料（/download/ の kenshu_document）は、今まで通り6項目が無ければ受け付けない', async () => {
  fakeFetch({});
  const res = await postKenshu({ ...SAMPLE, inquiry_type: 'kenshu_document' });
  assert.equal(res.status, 400);
  assert.deepEqual((await res.json()).fields.sort(), ['department', 'phone', 'position'].sort());
});

test('外した稟議用 PDF の種別（kenshu_subsidy_pdf）は、3項目では受け付けずメールも送らない', async () => {
  const calls = fakeFetch({});
  const res = await postKenshu({ ...SAMPLE, inquiry_type: 'kenshu_subsidy_pdf', sim: 'sz=s&n=20&w=3000&m=30&u=100000&h=12&d=20&st=2027-03' });
  assert.equal(res.status, 400);
  assert.equal(calls.length, 0);
});

// 研修サイトの募集（kenshu_recruit、2026-12-19 から）：人事の扱い。相談と混ざらない種別・Slack の件名・lead: false、営業の判定にかけない
const RECRUIT = {
  name: '応募 花子', email: 'hanako@gmail.com', slot: 'fde', message: 'https://www.linkedin.com/in/example',
  inquiry_type: 'kenshu_recruit', source: '研修サイト', website: '', heard_from: 'YouTube',
};

test('募集の応募は4項目で受け、相談と分かれた種別で Notion・Slack に残し、申込みに数えない', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.anthropic.com': SALES_VERDICT });
  const res = await postKenshu(RECRUIT, { ANTHROPIC_API_KEY: 'a' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, lead: false });
  assert.equal(calls.some((c) => c.url.startsWith('https://api.anthropic.com')), false);
  const p = calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties;
  assert.equal(p['問い合わせ種別'].select.name, '採用の応募（研修講師・定着支援）');
  assert.equal(p['相談内容'].rich_text[0].text.content, '希望の枠：定着支援・FDE（業務委託・週1日〜）\nhttps://www.linkedin.com/in/example');
  assert.equal(p['ステータス'].select.name, '未対応');
  const slack = calls.find((c) => c.url.startsWith('https://hooks.slack.test')).body;
  assert.match(slack.blocks[0].text.text, /^【採用の応募】問い合わせ: 応募 花子$/);
});

test('募集の応募は、希望の枠かメモが無ければ受け付けない', async () => {
  fakeFetch({});
  let res = await postKenshu({ ...RECRUIT, slot: 'sales' });
  assert.equal(res.status, 400);
  assert.deepEqual((await res.json()).fields, ['slot']);
  res = await postKenshu({ ...RECRUIT, message: '  ' });
  assert.deepEqual((await res.json()).fields, ['message']);
});

test('知ったきっかけの「YouTube」は Notion に残り、知らない値は捨てる', async () => {
  let calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
  await postKenshu({ ...FORM, inquiry_type: 'kenshu_consult', source: '研修サイト', heard_from: 'YouTube' });
  assert.equal(calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties['知ったきっかけ'].select.name, 'YouTube');
  calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
  await postKenshu({ ...FORM, inquiry_type: 'kenshu_consult', source: '研修サイト', heard_from: 'TikTok' });
  assert.equal(calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties['知ったきっかけ'], undefined);
});

// HP 本体の /contact.html の資料請求（2026-12-20 から）：選んだ資料のリンクを、入れたアドレスにメールで送る。営業と判定した送信には送らない
const HP_DOC = { ...FORM, inquiry_type: 'document', source: 'HP本体', doc: 'gyomuzu', message: '', website: '' };
function postHp(form, env = {}, ip = '203.0.113.7') {
  const request = new Request('https://techworker.co.jp/contact', {
    method: 'POST',
    headers: { Origin: 'https://techworker.co.jp', 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify(form),
  });
  return onRequestPost({ request, env: { NOTION_API_KEY: 'n', SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x', ...env } });
}

test('HP 本体の資料請求は、選んだ資料のリンクをメールで送り、どの資料かと送れたことを Notion と Slack に残す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_d1' } } });
  const res = await postHp(HP_DOC, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a', ASSESS_LIMIT: memKV() });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: true });
  const mail = calls.find((c) => c.url === 'https://api.resend.com/emails').body;
  assert.deepEqual(mail.to, ['test@example.com']);
  assert.equal(mail.from, '株式会社TechWorker <media@news.techworker.co.jp>');
  assert.equal(mail.reply_to, 'info@techworker.co.jp');
  assert.equal(mail.subject, '【株式会社TechWorker】ギョウムズAI サービス概要資料のお届け');
  for (const s of ['https://techworker.co.jp/assets/companymap/resources/gyomuzu-ai-proposal.pdf', 'https://calendar.app.google/ETTj3WQZZ8qJCSfu6']) {
    assert.ok(mail.text.includes(s), s);
    assert.ok(mail.html.includes(s), s);
  }
  assert.ok(mail.text.startsWith('試験株式会社\n試験 太郎 様\n'));
  // 本文が空なので営業の判定にかけない
  assert.equal(calls.some((c) => c.url.startsWith('https://api.anthropic.com')), false);
  assert.equal(notionMessage(calls), '請求した資料：ギョウムズAI サービス概要資料（PDF）\n資料のメール：送った（em_d1）');
  const slack = calls.find((c) => c.url.startsWith('https://hooks.slack.test')).body;
  assert.match(slack.blocks.find((b) => b.text?.text?.startsWith('*相談内容*')).text.text, /資料のメール：送った（em_d1）/);
});

test('HP 本体の資料請求の資料は6つ。どれも決まった URL へのリンクを送る', async () => {
  const want = {
    cases: 'https://techworker.co.jp/library/cases-2026.html',
    kenshu: 'https://techworker.co.jp/dl/kenshu/TechWorker_Kenshu_Guide.pdf',
    copilot: 'https://techworker.co.jp/dl/copilot/TechWorker_Copilot_Guide.pdf',
    hinban: 'https://hinban.techworker.co.jp/dl/94645831a0/HinbanAI_ServiceOverview_TechWorker.pdf',
    gyomuzu: 'https://techworker.co.jp/assets/companymap/resources/gyomuzu-ai-proposal.pdf',
    uketsugi: 'https://uketsugi.techworker.co.jp/resources/deck.pdf',
  };
  for (const [doc, url] of Object.entries(want)) {
    const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em' } } });
    await postHp({ ...HP_DOC, doc }, { RESEND_API_KEY: 'r', ASSESS_LIMIT: memKV() });
    assert.ok(calls.find((c) => c.url === 'https://api.resend.com/emails').body.text.includes(url), doc);
  }
});

test('HP 本体の資料請求の Copilot 定着支援（doc=copilot、2026-12-21 から）は、正本の PDF のリンクを件名つきで送る', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_c1' } } });
  const res = await postHp({ ...HP_DOC, doc: 'copilot' }, { RESEND_API_KEY: 'r', ASSESS_LIMIT: memKV() });
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: true });
  const mail = calls.find((c) => c.url === 'https://api.resend.com/emails').body;
  assert.equal(mail.subject, '【株式会社TechWorker】Copilot 定着支援のご案内のお届け');
  assert.ok(mail.text.includes('https://techworker.co.jp/dl/copilot/TechWorker_Copilot_Guide.pdf'));
  assert.ok(mail.html.includes('https://techworker.co.jp/dl/copilot/TechWorker_Copilot_Guide.pdf'));
  assert.equal(notionMessage(calls), '請求した資料：Copilot 定着支援のご案内（PDF）\n資料のメール：送った（em_c1）');
});

test('/contact.html の「欲しい資料」の選択肢と、送る資料の札は同じ6つ', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../contact.html', import.meta.url), 'utf8');
  const select = html.match(/<select name="doc" id="docSelect"[\s\S]*?<\/select>/)[0];
  const values = [...select.matchAll(/<option value="([a-z]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(values, ['cases', 'copilot', 'gyomuzu', 'hinban', 'kenshu', 'uketsugi']);
  for (const doc of values) {
    const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em' } } });
    await postHp({ ...HP_DOC, doc }, { RESEND_API_KEY: 'r', ASSESS_LIMIT: memKV() });
    assert.ok(calls.some((c) => c.url === 'https://api.resend.com/emails'), doc);
  }
});

test('HP 本体の資料請求でも、営業と判定したらメールを送らない', async () => {
  const calls = fakeFetch({ 'https://api.anthropic.com': SALES_VERDICT, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'x' } } });
  const res = await postHp({ ...HP_DOC, message: '貴社のお役に立てると思い、広告枠のご提案です' }, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a', ASSESS_LIMIT: memKV() });
  assert.deepEqual(await res.json(), { success: true, lead: false });
  assert.ok(!calls.some((c) => c.url.startsWith('https://api.resend.com')));
});

test('資料の札が無い・知らない資料請求（/library/ など）はメールを送らない', async () => {
  for (const doc of [undefined, '', 'toString', 'evil']) {
    const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
    const res = await postHp({ ...HP_DOC, doc, source: 'library' }, { RESEND_API_KEY: 'r', ASSESS_LIMIT: memKV() });
    assert.deepEqual(await res.json(), { success: true, lead: true }, String(doc));
    assert.ok(!calls.some((c) => c.url.startsWith('https://api.resend.com')), String(doc));
  }
});

test('HP 本体の資料請求で Resend が断ったら、画面で渡す url を返し、送れなかったことを残す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { status: 429, body: { name: 'daily_quota_exceeded' } } });
  const res = await postHp({ ...HP_DOC, doc: 'kenshu' }, { RESEND_API_KEY: 'r', ASSESS_LIMIT: memKV() });
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: false, url: 'https://techworker.co.jp/dl/kenshu/TechWorker_Kenshu_Guide.pdf' });
  assert.match(notionMessage(calls), /資料のメール：送れず（Resend 429 daily_quota_exceeded）。画面で資料を渡した$/);
});

test('歯止め：同じあて先へは24時間で1通。2通目は送らず、受付と社内の通知は今まで通り出す', async () => {
  const kv = memKV();
  let calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_1' } } });
  await postHp(HP_DOC, { RESEND_API_KEY: 'r', ASSESS_LIMIT: kv }, '198.51.100.1');
  // あて先は SHA-256 で残し、アドレスそのものは KV に書かない
  assert.ok([...kv.map.keys()].every((k) => !k.includes('test@example.com')));
  // 大文字・前後の空白を変えても同じあて先、IP を変えても止まる
  calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_2' } } });
  const res = await postHp({ ...HP_DOC, email: 'TEST@example.com' }, { RESEND_API_KEY: 'r', ASSESS_LIMIT: kv }, '198.51.100.2');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: false, url: 'https://techworker.co.jp/assets/companymap/resources/gyomuzu-ai-proposal.pdf' });
  assert.ok(!calls.some((c) => c.url.startsWith('https://api.resend.com')));
  assert.ok(calls.some((c) => c.url.startsWith('https://hooks.slack.test')));
  assert.match(notionMessage(calls), /資料のメール：送らず（同じあて先へ24時間以内に送り済み）。画面で資料を渡した$/);
  // ヒンバンAI の資料・早見表も同じ歯止めにかかる（あて先は種類をまたいで1通）
  calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_3' } } });
  const deck = await postForm({ ...DECK, email: 'test@example.com' }, { RESEND_API_KEY: 'r', ASSESS_LIMIT: kv });
  assert.deepEqual(await deck.json(), { success: true, lead: true, mailed: false });
  assert.ok(!calls.some((c) => c.url.startsWith('https://api.resend.com')));
  assert.match(notionMessage(calls), /資料のメール：送らず（同じあて先へ24時間以内に送り済み）$/);
});

test('歯止め：同じ IP からは1時間に3通まで。4通目は送らない', async () => {
  const kv = memKV();
  for (let i = 1; i <= 4; i++) {
    const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: `em_${i}` } } });
    const res = await postHp({ ...HP_DOC, email: `u${i}@example.com` }, { RESEND_API_KEY: 'r', ASSESS_LIMIT: kv }, '192.0.2.9');
    const body = await res.json();
    assert.equal(body.mailed, i <= 3, `通目 ${i}`);
    assert.equal(calls.some((c) => c.url.startsWith('https://api.resend.com')), i <= 3, `通目 ${i}`);
    if (i === 4) assert.match(notionMessage(calls), /送らず（同じ IP から1時間に3通を超えた）/);
  }
});

test('歯止め：数を数える KV が無ければ送らず、そう残す（受付は成功）', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'x' } } });
  const res = await postHp(HP_DOC, { RESEND_API_KEY: 'r', ASSESS_LIMIT: undefined });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).mailed, false);
  assert.ok(!calls.some((c) => c.url.startsWith('https://api.resend.com')));
  assert.match(notionMessage(calls), /送れず（送った数を数えられない（ASSESS_LIMIT が無い））/);
});

// セツビAI（setsubi.techworker.co.jp、2026-12-23 から）：資料（setsubi_deck）は導入ガイドのリンクをメールで送り、相談（setsubi_consult）はメールを送らない。どちらも必須は6項目
const SETSUBI = {
  company: '試験設備株式会社', department: 'サービス部', position: '部長', name: '試験 花子', email: 'hanako@shiken-setsubi.co.jp', phone: '03-1234-5678',
  message: '', source: 'セツビAI', website: '',
};
const SETSUBI_ORIGIN = 'https://setsubi.techworker.co.jp';
const postSetsubi = (form, env = {}) => onRequestPost({
  request: new Request('https://techworker.co.jp/contact', {
    method: 'POST', headers: { Origin: SETSUBI_ORIGIN, 'Content-Type': 'application/json' }, body: JSON.stringify(form),
  }),
  env: { NOTION_API_KEY: 'n', SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x', ASSESS_LIMIT: memKV(), ...env },
});

test('セツビAI のサイトからの事前確認（OPTIONS）と送信に、許可の印を返す', async () => {
  const pre = await onRequestOptions({ request: new Request('https://techworker.co.jp/contact', { method: 'OPTIONS', headers: { Origin: SETSUBI_ORIGIN } }) });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), SETSUBI_ORIGIN);
  fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
  const res = await postSetsubi({ ...SETSUBI, inquiry_type: 'setsubi_consult' });
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), SETSUBI_ORIGIN);
});

test('セツビAI の資料の申込は、導入ガイドのリンクをメールで送り、Notion と Slack に種別と送れたことを残す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_s1' } } });
  const res = await postSetsubi({ ...SETSUBI, inquiry_type: 'setsubi_deck' }, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, lead: true, mailed: true });
  const mail = calls.find((c) => c.url === 'https://api.resend.com/emails').body;
  assert.deepEqual(mail.to, ['hanako@shiken-setsubi.co.jp']);
  assert.equal(mail.subject, '【株式会社TechWorker】セツビAI 導入ガイドのお届け');
  assert.equal(mail.from, '株式会社TechWorker <media@news.techworker.co.jp>');
  assert.equal(mail.reply_to, 'info@techworker.co.jp');
  assert.ok(mail.text.startsWith('試験設備株式会社\n試験 花子 様\n'));
  for (const s of ['https://setsubi.techworker.co.jp/dl/SetsubiAI_DownloadGuide_TechWorker.pdf', 'https://setsubi.techworker.co.jp/contact/', '090-9258-5636']) {
    assert.ok(mail.text.includes(s), s);
    assert.ok(mail.html.includes(s), s);
  }
  assert.ok(!/ヒンバン|hinban|\d+枚/.test(mail.text + mail.html));
  assert.match(notionMessage(calls), /^資料のメール：送った（em_s1）$/);
  assert.equal(calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties['問い合わせ種別'].select.name, 'セツビAI 導入ガイド資料');
  assert.match(slackBody(calls).blocks[0].text.text, /^【セツビAI 導入ガイド資料】問い合わせ: /);
});

test('セツビAI の相談は、メールを送らず、種別を Notion と Slack に残す', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {} });
  const res = await postSetsubi({ ...SETSUBI, inquiry_type: 'setsubi_consult' }, { RESEND_API_KEY: 'r' });
  assert.deepEqual(await res.json(), { success: true, lead: true });
  assert.ok(!calls.some((c) => c.url.startsWith('https://api.resend.com')));
  assert.equal(calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties['問い合わせ種別'].select.name, 'セツビAI 個別相談・診断');
  assert.match(slackBody(calls).blocks[0].text.text, /^【セツビAI 個別相談・診断】問い合わせ: /);
});

test('セツビAI の資料と相談は、6項目のどれが欠けても 400 で、どこにも送らない', async () => {
  for (const inquiry_type of ['setsubi_deck', 'setsubi_consult']) {
    for (const k of SIX_FIELDS) {
      const calls = fakeFetch({});
      const res = await postSetsubi({ ...SETSUBI, inquiry_type, [k]: '' }, { RESEND_API_KEY: 'r' });
      assert.equal(res.status, 400, `${inquiry_type} / ${k}`);
      assert.ok((await res.json()).fields.includes(k), `${inquiry_type} / ${k}`);
      assert.equal(calls.length, 0, `${inquiry_type} / ${k}`);
    }
  }
});

// 資料のメールの予約ページ（60分の事前デモ、2026-12-25）は、FAX「値上げのお願い文」の申込（utm_content=fax_denzai_neage）には載せない
test('FAX「値上げのお願い文」の申込の資料のメールには、予約ページのリンクを載せない', async () => {
  const BOOK = 'https://calendar.app.google/Brhn6QYFKuccQ97v8';
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_n1' } } });
  await postForm({ ...FAX_DECK, utm_content: 'fax_denzai_neage', page_url: FAX_DECK.page_url.replace('fax_a1_kairan', 'fax_denzai_neage') }, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
  const mail = calls.find((c) => c.url === 'https://api.resend.com/emails').body;
  assert.ok(!mail.text.includes(BOOK) && !mail.html.includes(BOOK));
  const calls2 = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.resend.com': { body: { id: 'em_n2' } } });
  await postForm(FAX_DECK, { RESEND_API_KEY: 'r', ANTHROPIC_API_KEY: 'a' });
  const mail2 = calls2.find((c) => c.url === 'https://api.resend.com/emails').body;
  assert.ok(mail2.text.includes(BOOK) && mail2.html.includes(BOOK));
  if (process.env.SHOW_MAIL) console.log('---text---\n' + mail2.text + '\n---html---\n' + mail2.html);
});

// ─── 長い相談内容（2026-12-25）───
// Notion の rich_text は1つ2,000字・100個まで、Slack の section は1つ3,000字・1通50個まで。超えると、どちらも丸ごと断る。その断り方をまねた偽の受け口で確かめる
function strictFetch() {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.startsWith('https://hooks.slack.test') && (body.blocks.length > 50 || body.blocks.some((b) => b.type === 'section' && b.text?.text.length > 3000))) {
      return new Response('invalid_blocks', { status: 400 });
    }
    if (url.startsWith('https://api.notion.com')) {
      const texts = body.properties['相談内容'].rich_text;
      if (texts.length > 100 || texts.some((t) => t.text.content.length > 2000)) return new Response('{"code":"validation_error"}', { status: 400 });
    }
    return new Response('{"id":"em_l1"}', { status: 200 });
  };
  return calls;
}
const notionTexts = (calls) => notionProps(calls)['相談内容'].rich_text.map((t) => t.text.content);
const slackSections = (calls) => slackBody(calls).blocks.filter((b) => b.type === 'section' && b.text).map((b) => b.text.text);
const longRows = (n) => Array.from({ length: n }, (_, i) => `${i + 1}行目：WTP${50000 + i}WP 埋込ダブルコンセント 見積をお願いします`);

test('長い相談内容でも、Slack の通知が断られず、Notion と Slack に最後の行まで残る（行の途中で切らない）', async () => {
  const rows = longRows(110);
  assert.ok(rows.join('\n').length > 3000);
  for (const form of [FORM, DECK]) {
    const calls = strictFetch();
    const res = await postForm({ ...form, message: rows.join('\n') }, { RESEND_API_KEY: 'r' });
    assert.equal(res.status, 200, form.inquiry_type);
    assert.equal(notionSlack(calls), '届いた', form.inquiry_type);
    assert.ok(notionTexts(calls).join('').includes(rows.join('\n')), form.inquiry_type);
    assert.ok(slackSections(calls).join('').includes(rows.join('\n')), form.inquiry_type);
    for (const row of rows) assert.ok(slackSections(calls).some((t) => t.includes(row)), row);
  }
});

test('診断の回答や見たページの記録が長くても、Slack の通知が断られない', async () => {
  const calls = strictFetch();
  const long = longRows(110).join('\n');
  await postForm({ ...FORM, diag_score: 40, diag_band: '初期', diag_answers: long, intent_referrer: '(direct)', intent_landing: '/', intent_pages: '/media/x > '.repeat(400) });
  assert.equal(notionSlack(calls), '届いた');
  assert.ok(notionTexts(calls).join('').includes(long));
  assert.ok(slackSections(calls).join('').includes(long));
});

test('とても長い相談内容は、Slack では途中を省いて Notion にあると書き、メールの結果の行は残す。Notion には全部残る', async () => {
  const calls = strictFetch();
  const long = longRows(700).join('\n');
  const res = await postForm({ ...DECK, message: long }, { RESEND_API_KEY: 'r' });
  assert.equal(res.status, 200);
  assert.equal(notionSlack(calls), '届いた');
  assert.ok(notionTexts(calls).join('').includes(long));
  const slack = slackSections(calls).join('\n');
  assert.ok(slack.includes('全文は Notion の相談内容にあります') && slack.includes('資料のメール：送った（em_l1）'));
});

test('上限に入る相談内容は、今まで通り Notion も Slack も1つの欄で、1字も変えない', async () => {
  const slackHead = '*相談内容*\n';
  for (const message of ['AI研修の相談です', 'a\n\nb', 'あ'.repeat(1900), 'い'.repeat(3000 - slackHead.length)]) {
    const calls = strictFetch();
    await postForm({ ...FORM, message });
    assert.deepEqual(slackSections(calls).filter((t) => t.startsWith(slackHead)), [slackHead + message]);
    assert.equal(slackBody(calls).blocks.length, 6);
    if (message.length <= 1900) assert.deepEqual(notionTexts(calls), [message]);
  }
});
