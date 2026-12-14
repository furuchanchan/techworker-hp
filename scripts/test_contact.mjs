// functions/contact.js の確かめ。Notion・Slack・Anthropic への送信はすべて偽の fetch で受けるので、本物の行も通知もできない。
// 実行: node --test scripts/test_contact.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost } from '../functions/contact.js';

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

const SALES_VERDICT = { body: { content: [{ type: 'tool_use', input: { sales: true, reason: '広告の売り込み' } }] } };

function post(env) {
  const request = new Request('https://techworker.co.jp/contact', {
    method: 'POST',
    headers: { Origin: 'https://techworker.co.jp', 'Content-Type': 'application/json' },
    body: JSON.stringify(FORM),
  });
  return onRequestPost({ request, env: { NOTION_API_KEY: 'n', SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x', ...env } });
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
  return onRequestPost({ request, env: { NOTION_API_KEY: 'n', SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x', ...env } });
}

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
  return onRequestPost({ request, env: { NOTION_API_KEY: 'n', SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x', ...env } });
}

test('Copilot 早見表は電話・部署・役職が無くても受け付け、種別と UTM が Notion に残る', async () => {
  const calls = fakeFetch({ 'https://hooks.slack.test': {}, 'https://api.notion.com': {}, 'https://api.anthropic.com': SALES_VERDICT, 'https://api.resend.com': { body: { id: 'em_1' } } });
  const res = await postKenshu(HAYAMIHYO, { ANTHROPIC_API_KEY: 'a', RESEND_API_KEY: 'r' });
  assert.equal(res.status, 200);
  const p = calls.find((c) => c.url.startsWith('https://api.notion.com')).body.properties;
  assert.equal(p['問い合わせ種別'].select.name, 'Copilot 早見表の受け取り');
  assert.equal(p['メール'].email, 'taro@shiken.co.jp');
  assert.equal(p['UTM'].rich_text[0].text.content, 'youtube|video|shanai-ai-entry-long');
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
  assert.equal(p['UTM'].rich_text[0].text.content, 'youtube|video|shanai-ai-ep01');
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
  assert.equal(p['UTM'].rich_text[0].text.content, 'youtube|video|shanai-ai-ep02');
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
  for (const s of [DECK_PDF, '資料（PDF）', 'https://hinban.techworker.co.jp/contact.html', '090-9258-5636', '平日 9:00〜18:00']) {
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
