import { recordStop } from './_ai_stop.js';
import { countUp } from './_count.js';

// 問い合わせの置き場は D1「techworker-inquiries」（binding INQUIRIES、表の形は scripts/inquiries_schema.sql）。
// 社内の読み書きは ~/scripts/hp_inquiries.py。2026-12-27 に Notion「HP問い合わせ管理」から移した

// 自サイトのオリジンのみ許可（スパム・他サイトからの不正POST対策）
const ALLOWED_ORIGINS = new Set([
  'https://techworker.co.jp',
  'https://www.techworker.co.jp',
]);

// 自サイトに加え、techworker.co.jp 配下のサブドメイン（電材卸向けサイトなど）の https オリジンも許可する
function isAllowedOrigin(origin) {
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const u = new URL(origin);
    if (u.origin !== origin || u.protocol !== 'https:') return false;
    return u.hostname === 'techworker.co.jp' || u.hostname.endsWith('.techworker.co.jp');
  } catch { return false; }
}

// リクエスト Origin が許可されていればその値を反映（無ければ ACAO を付けずブラウザ側で遮断）
function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const h = {
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
  if (isAllowedOrigin(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

// サーバ側でも送信元を検証（CORSはブラウザ越しのみ。Origin/Referer で他サイト発を弾く）
function isAllowedSource(request) {
  const origin = request.headers.get('Origin');
  if (origin) return isAllowedOrigin(origin);
  // 同一オリジンPOSTで Origin が省略される場合は Referer のオリジンで判定
  const ref = request.headers.get('Referer') || '';
  try { return isAllowedOrigin(new URL(ref).origin); } catch { return false; }
}

// 営業の連絡に使うため、すべてのフォームで必須にしている項目。空や形式違いの送信は受け付けない
const REQUIRED_FIELDS = ['name', 'company', 'email', 'phone', 'department', 'position'];

// 電材卸向けサイトの実演申込・承継HD向けサイトの相談・研修サイトの点検30分の申込は、部署・役職を求めない
// ホリダシAIのサイトの資料の受け取り（horidashi_download）も、LP のフォームに部署・役職の欄が無いので求めない（2026-11-12 まで全件 400 で落ちていた）
const SHORT_FORM_TYPES = new Set(['denzai_demo', 'denzai_document', 'shokei_consult', 'kenshu_check', 'horidashi_consult', 'horidashi_download']);
// 本体以外のサイト（電材卸・卸・商社・承継HD）からの申込。Slack の件名の頭に【種別】を付ける
const SITE_FORM_TYPES = new Set([...SHORT_FORM_TYPES, 'sokumitsu_demo', 'sokumitsu_report', 'hinban_deck', 'hinban_try_deck', 'sokumitsu_partner', 'sokumitsu_webinar', 'kenshu_consult', 'kenshu_document', 'kenshu_check', 'shokei_document', 'copilot_hayamihyo', 'automation_ep01_hayamihyo', 'automation_ep02_hayamihyo', 'automation_ep03_hayamihyo', 'kenshu_sample', 'kenshu_recruit', 'setsubi_deck', 'setsubi_consult']);
const SHORT_FORM_REQUIRED_FIELDS = ['name', 'company', 'email', 'phone'];
// ヒンバンAIのセミナーの申込（sokumitsu_webinar）は、電話を聞かず部署を任意にした（2026-12-08。12/8 の回で申込者がどういう人か分からなかったため、
// どの受け口でも同じ7項目：お名前・会社名・部署（任意）・役職・業種・メール・申込理由（任意）を聞く。業種と申込理由はサイトが相談内容の本文に入れて送る）
const EVENT_FORM_TYPES = new Set(['sokumitsu_webinar']);
const EVENT_FORM_REQUIRED_FIELDS = ['name', 'company', 'email', 'position'];

// 研修サイトの早見表の受け取り。YouTube の概要欄から来た人が、会社のメールで PDF を受け取る。聞くのは会社のメール・お名前・会社名の3つだけ。
// - copilot_hayamihyo（2026-12-09）：長尺「会社の Copilot でできること」→ kenshu.techworker.co.jp/copilot/hayamihyo/（PDF 2枚）
// - automation_ep01_hayamihyo（2026-12-10）：長尺第1回「Power Automate 入門」→ kenshu.techworker.co.jp/automation/template/ep01/ の下の欄（PDF 1枚）。
//   Excel テンプレートはメールなしで配り、早見表だけを会社のメールで渡す。種類の名前は YouTube の朝の数字で数えるので変えない
// - automation_ep02_hayamihyo（2026-12-14）：長尺第2回「Copilot Studio 入門」→ kenshu.techworker.co.jp/automation/template/ep02/ の下の欄（PDF 1枚）。
//   指示のひな形と規程の見本2本はメールなしで配り、早見表だけを会社のメールで渡す（第1回と同じ分け方）
// - automation_ep03_hayamihyo（2026-12-15）：長尺第3回「Copilot Studio のワークフロー入門」→ kenshu.techworker.co.jp/automation/template/ep03/ の下の欄（PDF 1枚）。
//   メッセージのひな形・確認の項目の見本・メールの本文の式はメールなしで配り、早見表だけを会社のメールで渡す（第2回と同じ分け方）
// 会社のメールで受け取ってもらい、どの会社の人かを分かるようにする受け口なので、個人のメール（FREE_MAIL_DOMAINS）は受け付けない。
// プロバイダのメール（nifty・biglobe・ocn など）は小さな会社が仕事に使うので通す。
// 画面の側（kenshu-site src/components/HayamihyoForm.astro の FREE_MAIL）も同じ一覧で断る。直すときは両方を直す
const COMPANY_MAIL_TYPES = new Set(['copilot_hayamihyo', 'automation_ep01_hayamihyo', 'automation_ep02_hayamihyo', 'automation_ep03_hayamihyo']);
const COMPANY_MAIL_REQUIRED_FIELDS = ['name', 'company', 'email'];
// 研修のサンプル資料（kenshu_sample、2026-12-19）：助成金のペイ試算の下（kenshu.techworker.co.jp/contact/?q=subsidy の「研修のサンプル資料を受け取る」）。
// 会社のメール・お名前・会社名の3項目で受け、画面は /download/ と同じお礼のページ（/download/thanks/）でその場で資料を渡す。個人のメールは断らない（/download/ と同じ）。
// /download/ の研修の資料（kenshu_document）は6項目のまま。稟議用 PDF の受け取り（kenshu_subsidy_pdf、12/19 に作って試しの2件だけ）は、古野さんの判断でこれに替えて外した
const THREE_FIELD_TYPES = new Set(['kenshu_sample']);

// 研修サイトの募集（kenshu.techworker.co.jp/recruit/、2026-12-19）：研修講師・Microsoft の定着支援（FDE）の業務委託の応募。
// 人事の扱いなので、相談と混ざらないように種別を分け、営業の自動判定にもインテントの点数にもかけず、Slack の件名は【採用の応募】、
// 返事は lead: false（GA4・Meta の申込みに数えない）。聞くのは氏名・メール・希望の枠・LinkedIn の URL か3行の実務メモの4つ。個人のメールも通す
const RECRUIT_TYPE = 'kenshu_recruit';
const RECRUIT_REQUIRED_FIELDS = ['name', 'email', 'slot', 'message'];
const RECRUIT_SLOTS = { trainer: '研修講師（業務委託・スポット可）', fde: '定着支援・FDE（業務委託・週1日〜）', both: 'どちらも' };
const FREE_MAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com',
  'yahoo.co.jp', 'yahoo.com',
  'outlook.com', 'outlook.jp', 'hotmail.com', 'hotmail.co.jp', 'live.com', 'live.jp', 'msn.com',
  'icloud.com', 'me.com', 'mac.com',
  'docomo.ne.jp', 'ezweb.ne.jp', 'au.com', 'softbank.ne.jp', 'i.softbank.jp',
]);
// ヒンバンAI の資料の受け口（hinban_deck・hinban_try_deck）は、どの経由（FAX DM の utm_source=faxdm・お試しの直後を含む）でも
// 6項目（REQUIRED_FIELDS：会社名・部署・役職・お名前・メール・電話）を必須にする。
// 2026-10-28・12-15 古野さん決定：営業に要る6項目は、CVR のためでも経由ごとに減らしたり任意にしたりしない。
// （12-15 の朝に hinban_try_deck を会社名・メールだけ（#367）、faxdm の hinban_deck を同じ扱い（#370）にしたのを戻した。scripts/test_contact.mjs が止める）
// FAX DM 経由の資料請求は、必須はそのままで、Slack の件名の【】と相談内容の1行で一目で分かるようにだけする。今回の UTM は欄・page_url・今回の訪問の記録（intent_utm）の順に見る
const isFaxDmDeck = (data) => data.inquiry_type === 'hinban_deck'
  && [currentUtm(data).utm_source, String(data.intent_utm ?? '').split('|')[0]].some((v) => String(v ?? '').trim().toLowerCase() === 'faxdm');
// 値上げのページ（hinban.techworker.co.jp/neage/）からの資料請求。メールに新旧単価表（Excel）のページを載せ（neageDeckMail）、Slack の件名と相談内容の1行に印を付ける。
// 必須の6項目と営業の判定は、ほかの資料請求と同じ。utm の無い人（URL の手打ち）もいるので、送ったページで見分ける
function isNeageDeck(data) {
  if (data.inquiry_type !== 'hinban_deck') return false;
  try {
    const u = new URL(String(data.page_url ?? '').trim());
    return u.host === 'hinban.techworker.co.jp' && (u.pathname === '/neage/' || u.pathname === '/neage');
  } catch { return false; }
}
const isFreeMail = (email) => FREE_MAIL_DOMAINS.has(String(email).split('@').pop().trim().toLowerCase());

// 早見表は、入れたアドレスに PDF のリンクをメールで送る（2026-12-09）。画面で PDF を渡すと、よその会社のアドレスを打っても受け取れて、
// どの会社の人かが確かめられないため。鍵（RESEND_API_KEY）と差出人のアドレスは、メディアのメール配信（functions/api/newsletter.js と
// founder-os の scripts/newsletter/config.json）と同じ物を使う。Resend が送れなかったとき（送信の枠を超えた 429 を含む）だけ、
// 返事に pdf を付けて画面で PDF を渡し、送れなかったことを相談内容の1行（置き場と Slack）に残す。受け取れない人を出さないため
// 早見表の種類ごとの PDF・相談の入口・件名・本文の言葉。PDF は kenshu-site の public/dl/ に置き、検索に出さない（Worker が .pdf に noindex を付ける）
const HAYAMIHYO = {
  copilot_hayamihyo: {
    pdf: 'https://kenshu.techworker.co.jp/dl/copilot-hayamihyo-2026-12.pdf',
    consult: 'https://kenshu.techworker.co.jp/contact/?utm_source=copilot-hayamihyo&utm_medium=email#apply',
    subject: '会社の Copilot 早見表（PDF）',
    what: '会社の Copilot 早見表（PDF 2枚）',
    who: '社内で Copilot を広めたい方・研修を頼みたい方',
  },
  automation_ep01_hayamihyo: {
    pdf: 'https://kenshu.techworker.co.jp/dl/automation-ep01-hayamihyo-2026-12.pdf',
    consult: 'https://kenshu.techworker.co.jp/contact/?utm_source=automation-ep01-hayamihyo&utm_medium=email&utm_campaign=shanai-ai-ep01#apply',
    subject: 'Power Automate 入門の早見表（PDF）',
    what: 'Power Automate 入門の早見表（PDF 1枚）',
    who: '社内で Power Automate を広めたい方・研修を頼みたい方',
  },
  automation_ep02_hayamihyo: {
    pdf: 'https://kenshu.techworker.co.jp/dl/automation-ep02-hayamihyo-2026-12.pdf',
    consult: 'https://kenshu.techworker.co.jp/contact/?utm_source=automation-ep02-hayamihyo&utm_medium=email&utm_campaign=shanai-ai-ep02#apply',
    subject: 'Copilot Studio 入門の早見表（PDF）',
    what: 'Copilot Studio 入門の早見表（PDF 1枚）',
    who: '社内で Copilot Studio のエージェントを広めたい方・研修を頼みたい方',
  },
  automation_ep03_hayamihyo: {
    pdf: 'https://kenshu.techworker.co.jp/dl/automation-ep03-hayamihyo-2026-12.pdf',
    consult: 'https://kenshu.techworker.co.jp/contact/?utm_source=automation-ep03-hayamihyo&utm_medium=email&utm_campaign=shanai-ai-ep03#apply',
    subject: 'Copilot Studio のワークフロー入門の早見表（PDF）',
    what: 'Copilot Studio のワークフロー入門の早見表（PDF 1枚）',
    who: '社内で Copilot Studio のワークフローを広めたい方・研修を頼みたい方',
  },
};
const MAIL_FROM = '株式会社TechWorker <media@news.techworker.co.jp>';
const MAIL_REPLY_TO = 'info@techworker.co.jp';

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function hayamihyoMail(data) {
  const h = HAYAMIHYO[data.inquiry_type];
  const lines = [
    data.company,
    `${data.name} 様`,
    '',
    `${h.what}のリンクをお送りします。`,
    h.pdf,
    '',
    `${h.who}は、30分の相談をお申し込みください。`,
    h.consult,
    '',
    '株式会社TechWorker',
    'https://kenshu.techworker.co.jp/',
    '',
    'お心当たりが無い場合は、このメールを破棄してください。',
  ];
  const a = (href, label) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
  const html = [
    `<p>${escapeHtml(data.company)}<br>${escapeHtml(data.name)} 様</p>`,
    `<p>${escapeHtml(h.what)}のリンクをお送りします。<br>${a(h.pdf, h.pdf)}</p>`,
    `<p>${escapeHtml(h.who)}は、30分の相談をお申し込みください。<br>${a(h.consult, '30分の相談を申し込む')}</p>`,
    `<p>株式会社TechWorker<br>${a('https://kenshu.techworker.co.jp/', 'https://kenshu.techworker.co.jp/')}</p>`,
    '<p style="color:#666;font-size:12px">お心当たりが無い場合は、このメールを破棄してください。</p>',
  ].join('\n');
  return {
    from: MAIL_FROM,
    to: [data.email],
    reply_to: MAIL_REPLY_TO,
    subject: h.subject,
    text: lines.join('\n'),
    html: `<div style="font-family:sans-serif;font-size:15px;line-height:1.8;color:#222">\n${html}\n</div>`,
  };
}

// ヒンバンAI のサービス概要資料（hinban_deck、2026-12-09 から）：申込のあとすぐ、入れたアドレスに PDF のリンクをメールで送る。
// それまでは受け口が送らず、届いてから人が 12/2 版をメールで送っていた。営業と判定した送信には送らない。
// 送る PDF は sokumitsu-site の public/dl/94645831a0/ にあり（検索に出さない。Worker が PDF に X-Robots-Tag: noindex を付ける）、正本の差し替えには sokumitsu-site の src/docs_follow.sh が同じ URL のまま追従する。
// 枚数は差し替えのたびに変わるので、メールの本文には書かない（2026-12-11 から。それまでは「41枚」などと書いていた）。
// 送れなかったときは、相談内容の1行（置き場と Slack）に残し、今まで通り人が送る
const HINBAN_DECK_PDF = 'https://hinban.techworker.co.jp/dl/94645831a0/HinbanAI_ServiceOverview_TechWorker.pdf';
const HINBAN_DEMO = 'https://hinban.techworker.co.jp/contact.html';
const HINBAN_TEL = '090-9258-5636';
// 無料お試し（60分）の予約ページ（Google カレンダー。2026-12-25 から資料のメールに載せる。FAX「値上げのお願い文」の申込には載せない）
const HINBAN_BOOKING = 'https://calendar.app.google/Brhn6QYFKuccQ97v8';

// 値上げのページからの資料請求へのメール。資料のリンクは hinban_deck と同じ。新旧単価表（Excel）はページで配っているので、ページの URL を載せる。携帯番号と返す日数は書かない
const HINBAN_NEAGE = 'https://hinban.techworker.co.jp/neage/';
function neageDeckMail(data) {
  const site = 'https://hinban.techworker.co.jp/';
  const paragraphs = [
    [data.company, `${data.name} 様`],
    ['ヒンバンAI のサービス概要資料をお申し込みいただき、ありがとうございます。', '資料（PDF）は次のリンクからダウンロードできます。', HINBAN_DECK_PDF],
    ['新旧単価表（Excel）は、次のページからいつでも保存できます。', HINBAN_NEAGE],
    ['株式会社TechWorker', MAIL_REPLY_TO, site],
    ['お心当たりが無い場合は、このメールを破棄してください。'],
  ];
  const line = (s) => ([HINBAN_NEAGE, HINBAN_DECK_PDF, site].includes(s) ? `<a href="${s}">${s}</a>` : escapeHtml(s));
  return {
    from: MAIL_FROM,
    to: [data.email],
    reply_to: MAIL_REPLY_TO,
    subject: '【株式会社TechWorker】ヒンバンAI サービス概要資料のお届け',
    text: paragraphs.map((p) => p.join('\n')).join('\n\n'),
    html: `<div style="font-family:sans-serif;font-size:15px;line-height:1.8;color:#222">\n${paragraphs.map((p) => `<p>${p.map(line).join('<br>')}</p>`).join('\n')}\n</div>`,
  };
}

function hinbanDeckMail(data) {
  if (isNeageDeck(data)) return neageDeckMail(data);
  // FAX DM の資料請求はお名前が任意なので、無ければ「ご担当者様」にする
  const who = data.name ? `${data.name} 様` : 'ご担当者様';
  const book = !(isFaxDmDeck(data) && currentUtm(data).utm_content === 'fax_denzai_neage');
  const lines = [
    data.company,
    who,
    '',
    'ヒンバンAI のサービス概要資料をお申し込みいただき、ありがとうございます。',
    '資料（PDF）は次のリンクからダウンロードできます。',
    HINBAN_DECK_PDF,
    '',
    '無料お試し（60分・オンライン）では、弊社の見本の帳票で品番の照合と下書きを実演します。御社の見積依頼や FAX がどこまで読めるかは、秘密保持契約の後に、御社の帳票1〜3件でお試しいただけます。',
    ...(book ? ['空いている日時は次のページで選べます。', HINBAN_BOOKING, 'フォームから申し込む場合は、次のページからどうぞ。'] : []),
    HINBAN_DEMO,
    '',
    `お電話でのご相談も受け付けています。${HINBAN_TEL}（平日 9:00〜18:00）`,
    '',
    '株式会社TechWorker',
    `電話 ${HINBAN_TEL}`,
    'https://hinban.techworker.co.jp/',
    '',
    'お心当たりが無い場合は、このメールを破棄してください。',
  ];
  const a = (href, label) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
  const html = [
    `<p>${escapeHtml(data.company)}<br>${escapeHtml(who)}</p>`,
    `<p>ヒンバンAI のサービス概要資料をお申し込みいただき、ありがとうございます。<br>資料（PDF）は次のリンクからダウンロードできます。<br>${a(HINBAN_DECK_PDF, HINBAN_DECK_PDF)}</p>`,
    `<p>無料お試し（60分・オンライン）では、弊社の見本の帳票で品番の照合と下書きを実演します。御社の見積依頼や FAX がどこまで読めるかは、秘密保持契約の後に、御社の帳票1〜3件でお試しいただけます。<br>${book ? `${a(HINBAN_BOOKING, '空いている日時から無料お試し（60分）を選ぶ')}<br>${a(HINBAN_DEMO, 'フォームから申し込む')}` : a(HINBAN_DEMO, '無料お試し（60分）を申し込む')}</p>`,
    `<p>お電話でのご相談も受け付けています。${a(`tel:${HINBAN_TEL.replace(/-/g, '')}`, HINBAN_TEL)}（平日 9:00〜18:00）</p>`,
    `<p>株式会社TechWorker<br>電話 ${HINBAN_TEL}<br>${a('https://hinban.techworker.co.jp/', 'https://hinban.techworker.co.jp/')}</p>`,
    '<p style="color:#666;font-size:12px">お心当たりが無い場合は、このメールを破棄してください。</p>',
  ].join('\n');
  return {
    from: MAIL_FROM,
    to: [data.email],
    reply_to: MAIL_REPLY_TO,
    subject: '【株式会社TechWorker】ヒンバンAI サービス概要資料のお届け',
    text: lines.join('\n'),
    html: `<div style="font-family:sans-serif;font-size:15px;line-height:1.8;color:#222">\n${html}\n</div>`,
  };
}

// お試しの直後の受け口のメール。資料のリンクは hinban_deck と同じ。試した見本と結果の要約が届いていれば、先ほどお試しいただいた結果として短く添える。
// 要約は入れた本人以外のアドレスにも届き得るので、短く切り、URL は除いて載せる（よその宛先への宣伝文の踏み台にさせない）
const mailSafe = (s, max) => String(s ?? '').replace(/https?:\/\/\S+/gi, '').replace(/[\r\t]/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);

function hinbanTryDeckMail(data) {
  const industry = mailSafe(data.try_industry, 60).replace(/\n/g, ' ');
  const summary = mailSafe(data.try_summary, 300);
  const who = data.name ? `${data.name} 様` : 'ご担当者様';
  const tried = industry || summary;
  const lines = [
    data.company,
    who,
    '',
    'ヒンバンAI をお試しいただき、ありがとうございます。',
    'サービス概要資料（PDF）は次のリンクからダウンロードできます。',
    HINBAN_DECK_PDF,
    ...(tried ? ['', '先ほどお試しいただいた結果', ...(industry ? [`見本：${industry}`] : []), ...(summary ? [summary] : [])] : []),
    '',
    '無料お試し（60分・オンライン）では、弊社の見本の帳票で品番の照合と下書きを実演します。御社の実際の見積依頼や FAX がどこまで読めるかは、秘密保持契約の後に、御社の帳票1〜3件でお試しいただけます。',
    HINBAN_DEMO,
    '',
    `お電話でのご相談も受け付けています。${HINBAN_TEL}（平日 9:00〜18:00）`,
    '',
    '株式会社TechWorker',
    `電話 ${HINBAN_TEL}`,
    'https://hinban.techworker.co.jp/',
    '',
    'お心当たりが無い場合は、このメールを破棄してください。',
  ];
  const a = (href, label) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
  const br = (s) => escapeHtml(s).replace(/\n/g, '<br>');
  const html = [
    `<p>${escapeHtml(data.company)}<br>${escapeHtml(who)}</p>`,
    `<p>ヒンバンAI をお試しいただき、ありがとうございます。<br>サービス概要資料（PDF）は次のリンクからダウンロードできます。<br>${a(HINBAN_DECK_PDF, HINBAN_DECK_PDF)}</p>`,
    ...(tried ? [`<p><b>先ほどお試しいただいた結果</b>${industry ? `<br>見本：${escapeHtml(industry)}` : ''}${summary ? `<br>${br(summary)}` : ''}</p>`] : []),
    `<p>無料お試し（60分・オンライン）では、弊社の見本の帳票で品番の照合と下書きを実演します。御社の実際の見積依頼や FAX がどこまで読めるかは、秘密保持契約の後に、御社の帳票1〜3件でお試しいただけます。<br>${a(HINBAN_DEMO, '無料お試し（60分）を申し込む')}</p>`,
    `<p>お電話でのご相談も受け付けています。${a(`tel:${HINBAN_TEL.replace(/-/g, '')}`, HINBAN_TEL)}（平日 9:00〜18:00）</p>`,
    `<p>株式会社TechWorker<br>電話 ${HINBAN_TEL}<br>${a('https://hinban.techworker.co.jp/', 'https://hinban.techworker.co.jp/')}</p>`,
    '<p style="color:#666;font-size:12px">お心当たりが無い場合は、このメールを破棄してください。</p>',
  ].join('\n');
  return {
    from: MAIL_FROM,
    to: [data.email],
    reply_to: MAIL_REPLY_TO,
    subject: tried ? '【株式会社TechWorker】ヒンバンAI お試しの結果とサービス概要資料のお届け' : '【株式会社TechWorker】ヒンバンAI サービス概要資料のお届け',
    text: lines.join('\n'),
    html: `<div style="font-family:sans-serif;font-size:15px;line-height:1.8;color:#222">\n${html}\n</div>`,
  };
}

// セツビAI の導入ガイド（setsubi_deck、2026-12-23 から）：ヒンバンAI の資料と同じく、申込のあとすぐ、入れたアドレスに PDF のリンクをメールで送る。
// PDF は setsubi-site の public/dl/ にあり、同じ URL のまま差し替えるので、本文に枚数を書かない。
// 画面（/thanks/?d=dl）でもその場で PDF を開ける。相談（setsubi_consult）にはメールを送らず、人が日程を連絡する
const SETSUBI_DECK_PDF = 'https://setsubi.techworker.co.jp/dl/SetsubiAI_DownloadGuide_TechWorker.pdf';
const SETSUBI_CONSULT = 'https://setsubi.techworker.co.jp/contact/';
const SETSUBI_TEL = '090-9258-5636';

function setsubiDeckMail(data) {
  const lines = [
    data.company,
    `${data.name} 様`,
    '',
    'セツビAI の導入ガイドをお申し込みいただき、ありがとうございます。',
    '資料（PDF）は次のリンクからダウンロードできます。',
    SETSUBI_DECK_PDF,
    '',
    '御社の修理の依頼がどこで止まっているかは、30分の無料相談で一緒に確かめられます。2週間の業務診断のご相談も、次のページから受け付けています。',
    SETSUBI_CONSULT,
    '',
    `お電話でのご相談も受け付けています。${SETSUBI_TEL}（平日 9:00〜18:00）`,
    '',
    '株式会社TechWorker',
    `電話 ${SETSUBI_TEL}`,
    'https://setsubi.techworker.co.jp/',
    '',
    'お心当たりが無い場合は、このメールを破棄してください。',
  ];
  const a = (href, label) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
  const html = [
    `<p>${escapeHtml(data.company)}<br>${escapeHtml(data.name)} 様</p>`,
    `<p>セツビAI の導入ガイドをお申し込みいただき、ありがとうございます。<br>資料（PDF）は次のリンクからダウンロードできます。<br>${a(SETSUBI_DECK_PDF, SETSUBI_DECK_PDF)}</p>`,
    `<p>御社の修理の依頼がどこで止まっているかは、30分の無料相談で一緒に確かめられます。2週間の業務診断のご相談も、次のページから受け付けています。<br>${a(SETSUBI_CONSULT, '30分の無料相談を申し込む')}</p>`,
    `<p>お電話でのご相談も受け付けています。${a(`tel:${SETSUBI_TEL.replace(/-/g, '')}`, SETSUBI_TEL)}（平日 9:00〜18:00）</p>`,
    `<p>株式会社TechWorker<br>電話 ${SETSUBI_TEL}<br>${a('https://setsubi.techworker.co.jp/', 'https://setsubi.techworker.co.jp/')}</p>`,
    '<p style="color:#666;font-size:12px">お心当たりが無い場合は、このメールを破棄してください。</p>',
  ].join('\n');
  return {
    from: MAIL_FROM,
    to: [data.email],
    reply_to: MAIL_REPLY_TO,
    subject: '【株式会社TechWorker】セツビAI 導入ガイドのお届け',
    text: lines.join('\n'),
    html: `<div style="font-family:sans-serif;font-size:15px;line-height:1.8;color:#222">\n${html}\n</div>`,
  };
}

// 申込のあとすぐ資料のリンクをメールで送る種別と、その文面
const DECK_MAILS = { hinban_deck: hinbanDeckMail, hinban_try_deck: hinbanTryDeckMail, setsubi_deck: setsubiDeckMail };

// 送れたら { ok: true, id }、送れなければ { ok: false, detail }（例 'Resend 429 daily_quota_exceeded'）を返す。投げない
async function sendMail(message, apiKey) {
  if (!apiKey) return { ok: false, detail: 'RESEND_API_KEY が無い' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
    });
    const body = await res.text();
    // 送信の枠の使った数。1日の数は無料のプランのときだけ付く（Resend の Usage Limits）
    console.log('Resend quota:', res.headers.get('x-resend-daily-quota') ?? '-', res.headers.get('x-resend-monthly-quota') ?? '-');
    let parsed = {};
    try { parsed = JSON.parse(body); } catch {}
    if (!res.ok) {
      console.error('Resend send failed:', res.status, body.slice(0, 500));
      return { ok: false, detail: `Resend ${res.status} ${parsed.name || ''}`.trim() };
    }
    return { ok: true, id: parsed.id || '' };
  } catch (err) {
    console.error('Resend send failed:', err.name, err.message);
    return { ok: false, detail: `Resend ${err.name}` };
  }
}

// HP 本体の /contact.html の資料請求（inquiry_type document・doc に資料の札）：申込のあとすぐ、入れたアドレスに資料のリンクをメールで送る（2026-12-20 から。
// 古野さん 2026-12-20 決定：資料請求へのお礼の定型文と製品ごとの最新の営業資料は、確認なしで送ってよい）。営業と判定した送信には送らない。
// 資料はどれも各製品のサイトが最新版を同じ URL に置く物を指す（ヒンバンAI は sokumitsu-site の docs_follow.sh が正本 numbers-dash/sales.json の差し替えに追従。
// ギョウムズAI・研修・Copilot 定着支援（2026-12-21 から）はこのリポジトリの PDF で、scripts/sales_dl_follow.sh が正本の差し替えに同じ URL のまま追従（2026-12-20 から）。
// ウケツギAI は shokei-site の public/resources/、事例集は /library/ のページ）。URL を替えるときはここと scripts/sales_dl_follow.py の TARGETS も替える。
// 送れなかったとき（歯止めで止めたときを含む）は、返事に url を付けて画面で資料を渡す。/library/ の資料請求（doc を送らない）は今まで通り画面で渡すだけ
const DOCS = {
  cases:    { title: '生成AI活用事例集（2026年版）', url: 'https://techworker.co.jp/library/cases-2026.html' },
  kenshu:   { title: '生成AI研修のご案内（PDF）', url: 'https://techworker.co.jp/dl/kenshu/TechWorker_Kenshu_Guide.pdf' },
  copilot:  { title: 'Copilot 定着支援のご案内（PDF）', url: 'https://techworker.co.jp/dl/copilot/TechWorker_Copilot_Guide.pdf' },
  hinban:   { title: 'ヒンバンAI サービス概要資料（PDF）', url: HINBAN_DECK_PDF },
  gyomuzu:  { title: 'ギョウムズAI サービス概要資料（PDF）', url: 'https://techworker.co.jp/assets/companymap/resources/gyomuzu-ai-proposal.pdf' },
  uketsugi: { title: 'ウケツギAI サービス紹介資料（PDF）', url: 'https://uketsugi.techworker.co.jp/resources/deck.pdf' },
};
const CONSULT_BOOKING = 'https://calendar.app.google/ETTj3WQZZ8qJCSfu6';

function documentMail(data) {
  const d = DOCS[data.doc];
  const lines = [
    data.company,
    `${data.name} 様`,
    '',
    '資料をお申し込みいただき、ありがとうございます。',
    `${d.title}は、次のリンクから開けます。`,
    d.url,
    '',
    'ご質問は、このメールにそのままご返信ください。60分の無料相談（オンライン）は、次のページで日時を選べます。',
    CONSULT_BOOKING,
    '',
    '株式会社TechWorker',
    'https://techworker.co.jp/',
    '',
    'お心当たりが無い場合は、このメールを破棄してください。',
  ];
  const a = (href, label) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
  const html = [
    `<p>${escapeHtml(data.company)}<br>${escapeHtml(data.name)} 様</p>`,
    `<p>資料をお申し込みいただき、ありがとうございます。<br>${escapeHtml(d.title)}は、次のリンクから開けます。<br>${a(d.url, d.url)}</p>`,
    `<p>ご質問は、このメールにそのままご返信ください。60分の無料相談（オンライン）は、次のページで日時を選べます。<br>${a(CONSULT_BOOKING, '60分の無料相談の日時を選ぶ')}</p>`,
    `<p>株式会社TechWorker<br>${a('https://techworker.co.jp/', 'https://techworker.co.jp/')}</p>`,
    '<p style="color:#666;font-size:12px">お心当たりが無い場合は、このメールを破棄してください。</p>',
  ].join('\n');
  return {
    from: MAIL_FROM,
    to: [data.email],
    reply_to: MAIL_REPLY_TO,
    subject: `【株式会社TechWorker】${d.title.replace(/（PDF）$/, '')}のお届け`,
    text: lines.join('\n'),
    html: `<div style="font-family:sans-serif;font-size:15px;line-height:1.8;color:#222">\n${html}\n</div>`,
  };
}

// 送信の歯止め（2026-12-20）：他人のアドレスを入れて、こちらの名前でメールを飛ばさせる使い方を防ぐ。
// 同じあて先へは24時間で1通、同じ IP からは1時間に3通まで（相手へのメールの数。受付と社内の通知は止めない）。
// 24時間の間隔は KV の ASSESS_LIMIT（鍵の頭 mail:。あて先は SHA-256 にして残す）で見る。KV は同時の申込を数え落とすので、
// 送る直前に D1 の ask_counts で枠を取り、取れた1件だけが送る（2026-12-30。同時の3件で3通出ていた）。数えられないとき（KV・D1 が無い・読めない）は送らない
const MAIL_PER_ADDRESS_TTL = 86400;
const MAIL_PER_IP_HOUR = 3;
const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

// what（送る資料の URL）を渡すと、送れた時だけ mail:sent: に残し、止めた時に「同じ資料を送り済みか」を alreadySent で返す。
// 歯止めの mail:to: は送る前に、資料の種類をまたいで数えるので、それだけでは送り済みと言えない（送信に失敗した・別の資料を送った）
async function sendMailGuarded(message, env, ip, what = '') {
  if (!env.RESEND_API_KEY) return { ok: false, detail: 'RESEND_API_KEY が無い' };
  const kv = env.ASSESS_LIMIT;
  if (!kv) return { ok: false, detail: '送った数を数えられない（ASSESS_LIMIT が無い）' };
  const toHash = await sha256(String(message.to[0]).trim().toLowerCase());
  const toKey = `mail:to:${toHash}`;
  const sentKey = `mail:sent:${toHash}`;
  let sentTo;
  try {
    sentTo = await kv.get(toKey);
  } catch (err) {
    console.error('Mail limit read failed:', err?.message || err);
    return { ok: false, detail: '送った数を数えられない（KV を読めない）' };
  }
  if (sentTo) {
    let alreadySent = false;
    try { alreadySent = !!what && await kv.get(sentKey) === what; } catch (err) { console.error('Mail sent read failed:', err?.message || err); }
    return { ok: false, limited: true, alreadySent, detail: '同じあて先へ24時間以内に送り済み' };
  }
  // 送る前に数える（送れなかった試みも数に入れ、Resend を叩き続けさせない）。IP はそのまま残さず、鍵つきのハッシュにする
  const hour = new Date().toISOString().slice(0, 13);
  const day = hour.slice(0, 10);
  try {
    if (await countUp(env.INQUIRIES, day, `mail:ip:${await sha256(`${env.RESEND_API_KEY}:${hour}:${ip || 'unknown'}`)}`, MAIL_PER_IP_HOUR) === null) {
      return { ok: false, limited: true, detail: `同じ IP から1時間に${MAIL_PER_IP_HOUR}通を超えた` };
    }
    if (await countUp(env.INQUIRIES, day, toKey, 1) === null) return { ok: false, limited: true, detail: '同じあて先へ24時間以内に送り済み' };
    await kv.put(toKey, '1', { expirationTtl: MAIL_PER_ADDRESS_TTL });
  } catch (err) {
    console.error('Mail limit write failed:', err?.message || err);
    return { ok: false, detail: '送った数を数えられない（枠を取れない）' };
  }
  const result = await sendMail(message, env.RESEND_API_KEY);
  if (result.ok && what) {
    // 残せなくても、送れたことは変わらない（次の請求の画面が「お送りできませんでした」の方になり、PDF はどちらでも開ける）
    try { await kv.put(sentKey, what, { expirationTtl: MAIL_PER_ADDRESS_TTL }); } catch (err) { console.error('Mail sent write failed:', err?.message || err); }
  }
  return result;
}

function invalidFields(data) {
  const required = data.inquiry_type === RECRUIT_TYPE ? RECRUIT_REQUIRED_FIELDS
    : COMPANY_MAIL_TYPES.has(data.inquiry_type) || THREE_FIELD_TYPES.has(data.inquiry_type) ? COMPANY_MAIL_REQUIRED_FIELDS
    : EVENT_FORM_TYPES.has(data.inquiry_type) ? EVENT_FORM_REQUIRED_FIELDS
    : SHORT_FORM_TYPES.has(data.inquiry_type) ? SHORT_FORM_REQUIRED_FIELDS : REQUIRED_FIELDS;
  const bad = required.filter((k) => !data[k]);
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) bad.push('email');
  const digits = data.phone.replace(/\D/g, '').length;
  if (data.phone && (digits < 10 || digits > 15)) bad.push('phone');
  return bad;
}

const INQUIRY_MAP = {
  consultation: '無料相談',
  document:     '資料請求',
  other:        'その他',
  media_document: '資料請求',
  denzai_demo:  '電材卸の見積の実演',
  denzai_document: '電材卸の資料ダウンロード',
  shokei_consult: '承継の買収後100日の相談',
  shokei_document: '承継の資料ダウンロード',
  horidashi_consult: 'ホリダシAI（暗黙知）の相談',
  horidashi_download: 'ホリダシAIの資料ダウンロード',
  sokumitsu_demo: '卸・商社の見積の実演',
  sokumitsu_report: '卸・商社のAI活用レポート',
  // ヒンバンAI のトップの資料の申込（12/2 版のサービス概要資料）。12/3 まではレポートの種別で送っていて、置き場・Slack に「卸・商社のAI活用レポート」と出ていた
  hinban_deck: 'ヒンバンAI サービス概要資料',
  // お試しの窓の直後の受け口（必須は6項目）。種別と Slack の件名の【】で、どのフォームから来たかが分かるようにする
  hinban_try_deck: 'ヒンバンAI お試し直後の資料',
  sokumitsu_partner: 'パートナーの個別説明会',
  sokumitsu_webinar: '卸・商社の見積AIのウェビナー',
  kenshu_consult: '研修の相談',
  kenshu_document: '研修の資料ダウンロード',
  kenshu_sample: '研修のサンプル資料（助成金の試算から）',
  kenshu_check: '研修の点検30分の申込',
  copilot_hayamihyo: 'Copilot 早見表の受け取り',
  automation_ep01_hayamihyo: 'Power Automate 入門の早見表の受け取り',
  automation_ep02_hayamihyo: 'Copilot Studio 入門の早見表の受け取り',
  automation_ep03_hayamihyo: 'Copilot Studio のワークフロー入門の早見表の受け取り',
  kenshu_recruit: '採用の応募（研修講師・定着支援）',
  // セツビAI（setsubi.techworker.co.jp、2026-12-23 から）。どちらも必須は6項目
  setsubi_deck: 'セツビAI 導入ガイド資料',
  setsubi_consult: 'セツビAI 個別相談・診断',
};

// フォームの任意の問い「当社を知ったきっかけ」の選択肢。選択肢に無い値は捨てる
const HEARD_FROM = new Set([
  'LinkedIn',
  'X（旧Twitter）',
  '検索（Google・Yahoo! など）',
  'AI（ChatGPT など）',
  '当社からのご連絡（メール・お手紙・お電話）',
  '知人・取引先・団体からの紹介',
  '展示会・セミナー',
  'YouTube',
  'その他',
]);

// ===== Intent scoring =====
// 既存の sessionStorage 計測(intent_pages / intent_visits / source 等)を
// スコア化し、高意図リードを Slack で優先表示する。
function computeIntent(data) {
  if (data.inquiry_type === RECRUIT_TYPE) return { score: 0, emoji: '', label: '採用', priority: 'normal', reasons: [] };
  const pages   = (data.intent_pages || '').toLowerCase();
  const visits  = parseInt(data.intent_visits || '1', 10) || 1;
  const reasons = [];
  let score = 0;
  const occ = (re) => (pages.match(re) || []).length;

  const nTraining = occ(/training/g);
  const nCases    = occ(/cases/g);
  const nLP       = occ(/launch-simulation/g);
  const nLibrary  = occ(/library/g);
  const nMedia    = occ(/\/media/g);
  const isDiag    = /診断|security-check|diagnos/i.test((data.source || '') + ' ' + pages) || data.diag_score != null;

  if (nTraining) { score += Math.min(nTraining * 3, 6); reasons.push(`研修ページ${nTraining}回`); }
  if (nCases)    { score += Math.min(nCases * 2, 4);     reasons.push(`実績/事例${nCases}回`); }
  if (nLP)       { score += Math.min(nLP * 2, 4);        reasons.push(`シミュLP${nLP}回`); }
  if (isDiag)    { score += 4;                           reasons.push('AI活用度診断を実施'); }
  if (data.inquiry_type === 'kenshu_check') { score += 4; reasons.push('安全度チェックに回答'); }
  if (nLibrary)  { score += Math.min(nLibrary, 2);       reasons.push(`資料DL${nLibrary}回`); }
  if (nMedia)    { score += 1;                           reasons.push('メディア閲覧'); }
  if (visits >= 3)      { score += 3; reasons.push(`${visits}回目の訪問`); }
  else if (visits === 2){ score += 1; reasons.push('再訪問'); }

  let emoji = '', label = '通常', priority = 'normal';
  if (score >= 8)      { emoji = '🔥🔥🔥'; label = '最優先リード'; priority = 'hot'; }
  else if (score >= 4) { emoji = '🔥';     label = '高インテント'; priority = 'warm'; }
  return { score, emoji, label, priority, reasons };
}

// ===== 営業・売り込みの自動判定 =====
// 人が書いた本文がある送信だけを Claude Haiku に判定させる。
// 判定できない（キー未設定・タイムアウト・APIエラー）ときは通す：
// 本物の相談を取りこぼす損のほうが、営業が1通混ざる損より大きいため。
const SALES_MODEL = 'claude-haiku-5-5';
const SALES_STATUS = '営業（自動判定）';
const TRAP_REASON = '隠しの欄が埋まっていた（bot か、ブラウザの自動入力）';
// 「Slack通知」の列の値
const SLACK_SENT = '届いた';
const SLACK_FAILED = '届かず';
const SLACK_SKIPPED = '流さず（営業）';
const SLACK_PENDING = '結果待ち';
// 行を書いてからメールを送り終えるまで、相談内容に入っている印。送り終えたら結果の1行に書き替わる
const MAIL_PENDING = 'まだ送っていない（この行のままなら送る途中で止まっている。届いたかを確かめて、手で送る）';

// 各サイトのフォームが本文の頭に入れる定型の1行（site.js の message_prefix。例「資料の請求：…」「ご用件：研修内容・費用を相談したい」「関心のある型：販売パートナー」
// 「お試し窓の結果：…」はヒンバンAI のお試し直後の欄（hinban_try_deck）が頭に入れる結果の要約。その下に書いた任意の自由記述だけを営業の判定にかける）
const PREFIX_LINE = /^(資料の請求|ご用件|関心のある型|ウェビナーの申込|お試し窓の結果)：/;

// 人が書いた本文。定型の1行を除いて空なら、判定にかけない
function writtenMessage(message) {
  const lines = String(message ?? '').trim().split('\n');
  if (PREFIX_LINE.test(lines[0])) lines.shift();
  return lines.join('\n').trim();
}

const SALES_SYSTEM = `あなたは株式会社TechWorker（法人向け生成AI研修・AI活用支援・業務図サービスのギョウムズAI・見積AIのヒンバンAI（卸・商社と電材卸向け。旧名 デンミツAI・ソクミツAI）・セツビAI（業務用空調・冷凍冷蔵・給排水ポンプの保守会社向け）を提供）の問い合わせフォームの受付係です。
送られてきた問い合わせが「TechWorkerに対する営業・売り込み」かどうかを判定してください。

営業・売り込み（sales=true）の例:
- 送信者が自社の商品・サービス・ツールを紹介し、導入や商談を持ちかけている
- 業務提携・代理店・協業・アライアンスの打診で、送信者側のサービスを売る目的のもの
- SEO・広告・Web制作・営業代行・採用代行・人材紹介・オフショア開発・M&A仲介・資金調達・補助金申請代行などの案内
- メディア掲載・アワード・展示会出展などの有料枠の勧誘
- 「貴社のお役に立てると思い」「ご提案させていただきたく」など、送信者側が提供する立場で連絡している

営業ではない（sales=false）の例:
- TechWorkerの研修・AI活用支援・ギョウムズAI・見積AI（ヒンバンAI。旧名 デンミツAI・ソクミツAI）・セツビAIの導入検討、2週間の業務診断の相談、実演・見積・資料・レポートの申込、質問
- 自社のAI活用の悩みの相談
- 公募・協創プログラム・オープンイノベーションの窓口、自治体・業界団体・大企業の担当者が、TechWorkerのサービスの導入・実証・共同の取り組みを相談しているもの（「協業のご相談」と書かれていても、送信者が自社の商品を売り込んでいなければ営業ではない）
- 事業承継・M&Aで会社を買った（買う）側が、買収後の引き継ぎ・PMIについて相談しているもの
- 見積AI（ヒンバンAI）のパートナー制度（紹介・販売・連携と導入）の個別説明会の申込（ご用件が「パートナーの個別説明会」。送信者が販売管理ソフトの会社・IT販売店などで、自社の製品と組み合わせたい・代理店として売りたいと書いていても、TechWorkerの製品を売る側になる申込なので営業ではない）
- 取材依頼（掲載料を求めないもの）、採用への応募
- 定型文（例:「【資料ダウンロード】…」「ご希望: …」）だけの送信

迷うときは sales=false にしてください。本物のお客さんを止めることが一番の失敗です。`;

async function classifySales(data, env) {
  const apiKey = env.ANTHROPIC_API_KEY;
  const message = String(data.message || '').trim();
  if (!message || !apiKey) return null;
  const content = [
    `会社名: ${data.company || '-'}`,
    `部署: ${data.department || '-'}`,
    `役職: ${data.position || '-'}`,
    `ご用件: ${INQUIRY_MAP[data.inquiry_type] || data.inquiry_type || '-'}`,
    `お問い合わせ内容:\n${message.slice(0, 4000)}`,
  ].join('\n');
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: SALES_MODEL,
        max_tokens: 300,
        system: SALES_SYSTEM,
        tools: [{
          name: 'judge',
          description: '問い合わせが営業・売り込みかどうかの判定結果を返す',
          input_schema: {
            type: 'object',
            properties: {
              sales:  { type: 'boolean', description: '営業・売り込みなら true' },
              reason: { type: 'string',  description: '判定理由（日本語で1文）' },
            },
            required: ['sales', 'reason'],
          },
        }],
        tool_choice: { type: 'tool', name: 'judge' },
        messages: [{ role: 'user', content }],
      }),
    });
    if (!res.ok) {
      console.error('Sales classifier error:', res.status, await res.text());
      return null;
    }
    const body = await res.json();
    // 途中で止まった判定は、sales だけ読めても使わない（判定なし＝本物のお客さんとして通す）
    if (['max_tokens', 'refusal', 'schema_enforcement_failed'].includes(body.stop_reason)) {
      await recordStop(env, 'contact', body.stop_reason);
      return null;
    }
    const out = (body.content || []).find((c) => c.type === 'tool_use');
    if (!out || typeof out.input?.sales !== 'boolean') return null;
    return { sales: out.input.sales, reason: String(out.input.reason || '') };
  } catch (err) {
    console.error('Sales classifier failed:', err?.message || err);
    return null;
  }
}

// 最初のページに参照元が無い（直接の訪問）とき、フォームは直前に見ていたサイト内のページを流入元として送ってくる。
// サイト内のURLは流入元ではないので (direct) にそろえる
function normalizeReferrer(ref) {
  try { if (ALLOWED_ORIGINS.has(new URL(ref).origin)) return '(direct)'; } catch {}
  return ref;
}

// 流入元とUTMから、どこから来たかを分ける（「流入チャネル」の列と Slack の行動シグナルに出す）
const AI_HOST     = /(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com|copilot\.com|notebooklm\.google\.com|felo\.ai|genspark\.ai)$/;
const SEARCH_HOST = /^(www\.)?(google\.[a-z.]+|bing\.com|duckduckgo\.com|ecosia\.org|baidu\.com)$|^(search\.)?yahoo\.co\.jp$|^search\.yahoo\.com$|^search\.naver\.com$/;
const SNS_HOST    = /(^|\.)(t\.co|x\.com|twitter\.com|facebook\.com|fb\.com|instagram\.com|linkedin\.com|lnkd\.in|youtube\.com|threads\.net)$/;
const MAIL_HOST   = /^(mail\.google\.com|outlook\.(live|office|office365)\.com|mail\.yahoo\.co\.jp)$/;

function hostChannel(host) {
  if (AI_HOST.test(host))     return 'AI検索';
  if (SEARCH_HOST.test(host)) return '検索';
  if (SNS_HOST.test(host))    return 'SNS';
  if (MAIL_HOST.test(host))   return 'メール';
  return null;
}

function classifyChannel({ intent_referrer: ref, intent_landing: landing, intent_utm: utm }) {
  if (!ref && !landing) return '記録なし';
  const [source = '', medium = ''] = String(utm || '').toLowerCase().split('|');
  if (/^(cpc|ppc|cpm|paid|paid[-_]?social|display|banner|ads?)$/.test(medium)) return '広告';
  if (/^(e-?mail|mail|newsletter)$/.test(medium)) return 'メール';
  if (/^(social|sns|social[-_]?network)$/.test(medium)) return 'SNS';
  // utm_source は「chatgpt.com」のようなドメインのことも「google」のような名前だけのこともある
  if (source) return hostChannel(source) || hostChannel(`${source}.com`) || '外部サイト';
  if (!ref || ref === '(direct)') return '直接';
  try { return hostChannel(new URL(ref).hostname) || '外部サイト'; } catch { return '外部サイト'; }
}

// 「どこから来たか」は、初めてサイトに来たときの記録を使う（後日あらためて来て問い合わせた人も、最初の入口が分かる）。
// その記録が無い送信は、今回の訪問を使う
const pageTitle = (t) => String(t || '').replace(/\s*(｜|\||—|-)\s*(株式会社)?TechWorker\s*$/, '');

function firstTouch(data) {
  if (data.intent_first_landing) {
    return { intent_referrer: data.intent_first_referrer, intent_landing: data.intent_first_landing, intent_utm: data.intent_first_utm, title: pageTitle(data.intent_first_title), at: data.intent_first_at };
  }
  return { intent_referrer: data.intent_referrer, intent_landing: data.intent_landing, intent_utm: data.intent_utm, title: pageTitle(data.intent_landing_title) };
}

const hasUtm = (utm) => !!(utm && utm.replace(/\|/g, ''));

// 今回の訪問の UTM。フォームが utm_source・utm_medium・utm_campaign・utm_content を送ってきたらそれを使い、
// 無ければ page_url の問い合わせ文字列、それも無ければ今回の訪問の記録（intent_utm＝source|medium|campaign）から取る。
// FAX DM（utm_source=faxdm）のように、前に一度サイトに来た人が紙から戻ってきたとき、初回の UTM だけでは今回どこから来たかが分からないため（2026-12-15）
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];
function currentUtm(data) {
  const pick = (get) => Object.fromEntries(UTM_KEYS.map((k) => [k, String(get(k) ?? '').trim().slice(0, 200)]).filter(([, v]) => v));
  let utm = pick((k) => data[k]);
  if (!Object.keys(utm).length && data.page_url) {
    try { const q = new URL(String(data.page_url)).searchParams; utm = pick((k) => q.get(k)); } catch {}
  }
  if (!Object.keys(utm).length && hasUtm(data.intent_utm)) {
    const [s, m, c] = String(data.intent_utm).split('|');
    utm = pick((k) => ({ utm_source: s, utm_medium: m, utm_campaign: c })[k]);
  }
  return utm;
}

// 「UTM」の列と Slack に出す1行（例 utm_source=faxdm / utm_medium=offline / utm_campaign=202612 / utm_content=fax_a1_kairan｜初回の訪問 google|cpc|x）。
// 今回の UTM が無ければ、今まで通り初回の訪問の UTM（source|medium|campaign）だけを出す
function utmLine(data) {
  const utm = currentUtm(data);
  const first = firstTouch(data).intent_utm;
  const firstUtm = hasUtm(first) ? String(first) : '';
  if (!Object.keys(utm).length) return firstUtm;
  const now = Object.entries(utm).map(([k, v]) => `${k}=${v}`).join(' / ');
  const nowPipe = [utm.utm_source, utm.utm_medium, utm.utm_campaign].map((v) => v || '').join('|');
  return firstUtm && firstUtm !== nowPipe ? `${now}｜初回の訪問 ${firstUtm}` : now;
}

// 今回の訪問を1行にまとめる（例: 3回目の訪問（初回 2026-09-12）｜今回の流入元 (direct)（直接）｜/training > /contact）
function visitSummary(data) {
  const first = data.intent_first_at && Number(data.intent_visits) > 1 ? `（初回 ${data.intent_first_at}）` : '';
  return `${data.intent_visits || '1'}回目の訪問${first}｜今回の流入元 ${data.intent_referrer || '-'}（${classifyChannel(data)}）｜${data.intent_pages || '-'}`;
}

// 長い本文の分け方（2026-12-25）。Slack の section は1つ3,000字までで、超えると丸ごと断る。
// max に入る文はそのまま1つで返し、超える文だけを行の切れ目で分ける（1行が900字を超える時だけ、行の途中で分ける）
const splitText = (s, max) => (s.length <= max ? [s] : s.match(/[\s\S]{1,900}(?:\n|$)|[\s\S]{1,900}/gu));

// Slack の section。1通は50個までなので、とても長い文は途中を省く。最後の1つ（メールの結果の行がある）は残す
function slackSections(text) {
  const parts = splitText(text, 3000);
  const shown = parts.length <= 12 ? parts : [...parts.slice(0, 10), '（長いので途中を省きました。全文は問い合わせの置き場の相談内容にあります）', parts.at(-1)];
  return shown.map((t) => ({ type: 'section', text: { type: 'mrkdwn', text: t } }));
}

const MAX_TEXT = 100000;

// 残す相談内容。診断から来た人は点数と回答を、営業と判定した送信は理由を頭に付ける
function inquiryText(data, salesReason) {
  const msg = ((data.diag_score != null)
    ? `【📊AI活用度診断 ${data.diag_band || ''}（${data.diag_score}/${data.diag_max || 100}）】\n${data.diag_answers || ''}\n${data.message || ''}`
    : (data.message || '')).trim();
  return salesReason ? `【営業と自動判定・Slackに流さず】${salesReason}\n${msg}` : msg;
}

// 置き場に残す1行
function inquiryRow(data, salesReason, slackStatus) {
  const first = firstTouch(data);
  const now = new Date().toISOString();
  return {
    'id': crypto.randomUUID(),
    '問い合わせ日': now,
    '更新日': now,
    'お名前': data.name,
    '会社名': data.company,
    'メール': data.email,
    '電話番号': data.phone,
    '部署': data.department,
    '役職': data.position,
    '問い合わせ種別': data.inquiry_type ? INQUIRY_MAP[data.inquiry_type] || data.inquiry_type : '',
    '相談内容': inquiryText(data, salesReason),
    'ステータス': salesReason ? SALES_STATUS : '未対応',
    'Slack通知': slackStatus,
    'ソース': data.source,
    '流入チャネル': classifyChannel(first),
    '流入元': first.intent_referrer,
    'ランディング': first.intent_landing && first.title ? `${first.intent_landing}｜${first.title}` : first.intent_landing,
    'UTM': utmLine(data),
    '今回の訪問': data.intent_landing ? visitSummary(data) : '',
    '知ったきっかけ': data.heard_from,
  };
}

// 書けないときは少し待って2回まで書き直す
async function runWithRetry(stmt) {
  for (let i = 0; ; i++) {
    try { return await stmt.run(); } catch (err) {
      if (i === 2) throw err;
      await new Promise((r) => setTimeout(r, 200 * 2 ** i));
    }
  }
}

// id が同じなので、書けていたのに返事だけ落ちて書き直した場合も2行にならない
async function saveInquiry(db, row) {
  const cols = Object.keys(row);
  const stmt = db.prepare(`INSERT INTO inquiries (${cols.map((c) => `"${c}"`).join(',')}) VALUES (${cols.map(() => '?').join(',')}) ON CONFLICT("id") DO NOTHING`)
    .bind(...Object.values(row).map((v) => String(v ?? '')));
  await runWithRetry(stmt);
}

// 送り終えたメールと Slack の結果を、先に書いた行に足す。書けなくても受付は済んでいるので、送った人には成功を返す（行には「まだ送っていない」「結果待ち」が残る）
async function saveResult(db, id, text, slackStatus) {
  const stmt = db.prepare('UPDATE inquiries SET "相談内容" = ?, "Slack通知" = ? WHERE "id" = ?').bind(text, slackStatus, id);
  try { await runWithRetry(stmt); } catch (err) { console.error('Inquiry result save failed:', id, err?.message || err); }
}

// 置き場に残せなかった問い合わせを黙って落とさない：残すはずだった行の全部の列を社内（Slack）へ知らせ、送った人には失敗を返す。
// 長い相談内容も省かず、1通に12個（約1万字）ずつ分けて送る。2件が重なっても分かるよう、どの通にも id と通し番号を付ける
async function saveFailed(row, err, env, headers) {
  console.error('Inquiry save failed:', err?.message || err);
  const parts = splitText([
    'HP の問い合わせを置き場（D1 techworker-inquiries）に保存できませんでした。送った人の画面には失敗と出ていて、資料はメールでも画面でも渡していません。下の中身を見て、こちらから連絡してください。',
    `理由: ${err?.message || err}`,
    ...Object.entries(row).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`),
  ].join('\n'), 3000);
  const total = Math.ceil(parts.length / 12);
  try {
    for (let n = 0; n < total; n++) {
      const text = `🚨 HP の問い合わせを保存できませんでした（${n + 1}/${total}、${row.id}）`;
      const blocks = [text, ...parts.slice(n * 12, n * 12 + 12)].map((t) => ({ type: 'section', text: { type: 'plain_text', text: t } }));
      const res = await fetch(env.SLACK_WEBHOOK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, blocks }) });
      if (!res.ok) throw new Error(`Slack ${res.status}`);
    }
  } catch (e) {
    console.error('Save failure alert failed:', e?.message || e);
  }
  return new Response(JSON.stringify({ error: 'Failed to save' }), { status: 500, headers });
}

async function sendSlackNotification(data, webhookUrl) {
  if (!webhookUrl) throw new Error('SLACK_WEBHOOK_URL is not set');
  const type = INQUIRY_MAP[data.inquiry_type] || data.inquiry_type || '-';
  const intent = computeIntent(data);
  const first = firstTouch(data);
  const intentText = [
    '*行動シグナル*',
    `どこから来たか: ${first.intent_referrer || '(フォームから届いていない)'}（${classifyChannel(first)}）`,
    `入口のページ: ${first.intent_landing ? (first.title ? `${first.intent_landing}｜${first.title}` : first.intent_landing) : '-'}`,
    ...(utmLine(data) ? [`UTM: ${utmLine(data)}`] : []),
    ...(data.intent_landing ? [`今回: ${visitSummary(data)}`] : []),
  ].join('\n');
  // FAX DM（utm_source=faxdm）の資料請求は、件名の【】で一目で分かるようにする（種別の列は hinban_deck のまま。FAX DM かは UTM の列で見る）
  const typeTag = data.inquiry_type === RECRUIT_TYPE ? '【採用の応募】' : SITE_FORM_TYPES.has(data.inquiry_type) ? `【${type}${isNeageDeck(data) ? '｜値上げのページ' : ''}${isFaxDmDeck(data) ? '｜FAX DM 資料請求' : ''}】` : '';
  const who = data.name || (data.company ? `${data.company}（名前なし）` : '(名前なし)');
  const headerText = `${intent.emoji ? intent.emoji + ' ' + intent.label + '｜' : ''}${typeTag}問い合わせ: ${who}`;
  const payload = {
    text: `${intent.emoji ? intent.emoji + ' ' : ''}${typeTag}HP問い合わせ: ${data.name || '(名前なし)'} / ${data.company || '(会社名なし)'}`,
    blocks: [
      {
        type: 'header',
        text: { type: 'plain_text', text: headerText },
      },
      {
        type: 'section',
        text: { type: 'mrkdwn', text: `*インテントスコア: ${intent.score}* ${intent.emoji} ${intent.label}${intent.reasons.length ? `\n→ ${intent.reasons.join('・')}` : ''}` },
      },
      {
        type: 'section',
        fields: [
          { type: 'mrkdwn', text: `*会社名*\n${data.company || '-'}` },
          { type: 'mrkdwn', text: `*部署*\n${data.department || '-'}` },
          { type: 'mrkdwn', text: `*役職*\n${data.position || '-'}` },
          { type: 'mrkdwn', text: `*種別*\n${type}` },
          { type: 'mrkdwn', text: `*ソース*\n${data.source || 'HP本体'}` },
          { type: 'mrkdwn', text: `*メール*\n${data.email || '-'}` },
          { type: 'mrkdwn', text: `*電話番号*\n${data.phone || '-'}` },
          { type: 'mrkdwn', text: `*知ったきっかけ*\n${data.heard_from || '-'}` },
          { type: 'mrkdwn', text: `*UTM（今回）*\n${utmLine(data) || '-'}` },
        ],
      },
      ...slackSections(`*相談内容*\n${data.message || '-'}`),
      ...(data.diag_score != null ? slackSections(`*📊 AI活用度診断結果*\n成熟度: ${data.diag_band || '-'}（${data.diag_score}/${data.diag_max || 100}）${data.diag_answers ? '\n' + data.diag_answers : ''}`) : []),
      ...slackSections(intentText),
      {
        type: 'context',
        elements: [
          { type: 'mrkdwn', text: `TechWorker HP | ${new Date().toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}` },
        ],
      },
    ],
  };

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Slack ${res.status}: ${await res.text()}`);
}

const isHpDocument = (data) => data.inquiry_type === 'document' && !!data.doc;

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function onRequestPost({ request, env }) {
  const CORS = corsHeaders(request);
  const ip = request.headers.get('CF-Connecting-IP') || '';

  // 他サイト・不明な送信元からのPOSTを拒否
  if (!isAllowedSource(request)) {
    return new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  let data;
  try {
    data = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
      status: 400, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  // 隠しの欄（website / hp）が埋まっている送信は、bot か、ブラウザの自動入力が欄を埋めた本人。
  // 見分けられないので捨てずに、営業と同じ扱い（Slack・メールなし、lead: false）で行だけ残す（2026-12-31 まで黙って捨て、
  // 返事に lead が無いため画面は GA4・Meta の申込みに数えていた）。毎週の HP の回が、この理由の行を見る
  const trapped = [data.website, data.hp].some((v) => String(v ?? '').trim());

  // 必須項目チェック: 全角で入力された電話番号は半角にそろえてから数字の桁数を見る
  for (const k of REQUIRED_FIELDS) data[k] = String(data[k] ?? '').trim();
  data.phone = data.phone.normalize('NFKC');
  // 下でサーバーが足す定型の行（見積の月の件数・買収の頻度など）より前に、人が書いた本文があるかを見ておく
  const written = writtenMessage(data.message);
  if (data.inquiry_type === 'denzai_demo' || data.inquiry_type === 'sokumitsu_demo') {
    const quotes = String(data.quotes_per_month ?? '').trim().slice(0, 50);
    data.message = [String(data.message ?? '').trim(), quotes ? `見積の月の件数：${quotes}` : ''].filter(Boolean).join('\n');
  }
  if (data.inquiry_type === 'kenshu_check') {
    // 研修サイトの安全度チェック（15問）の点数と回答。人が書いた本文ではないので、営業の判定より後に足す
    const result = String(data.check_result ?? '').trim().slice(0, 1000);
    data.message = [String(data.message ?? '').trim(), result ? `安全度チェック: ${result}` : ''].filter(Boolean).join('\n');
  }
  if (data.inquiry_type === 'shokei_consult') {
    const deals = String(data.deals ?? '').trim().slice(0, 50);
    const diag = String(data.diag ?? '').trim().slice(0, 1000);
    data.message = [String(data.message ?? '').trim(), deals ? `買収の頻度: ${deals}` : '', diag ? `診断: ${diag}` : ''].filter(Boolean).join('\n');
  }
  if (data.inquiry_type === 'horidashi_consult') {
    // ホリダシAI（horidashi.techworker.co.jp）の相談：残したい技術・業務の選択
    const target = String(data.target ?? '').trim().slice(0, 50);
    data.message = [String(data.message ?? '').trim(), target ? `残したい技術・業務: ${target}` : ''].filter(Boolean).join('\n');
  }
  // お試しの窓から来た人：試した見本・結果の要約・送ったページ。人が書いた本文ではないので、営業の判定より後に足す
  {
    const industry = String(data.try_industry ?? '').trim().slice(0, 100);
    const summary = String(data.try_summary ?? '').trim().slice(0, 1000);
    const pageUrl = String(data.page_url ?? '').trim().slice(0, 500);
    data.message = [
      String(data.message ?? '').trim(),
      data.inquiry_type === 'hinban_try_deck' ? 'お試し直後のフォームから' : '',
      isNeageDeck(data) ? '値上げのページ（/neage/）の資料請求から' : '',
      isFaxDmDeck(data) ? 'FAX DM の資料請求から' : '',
      industry ? `試した見本：${industry}` : '',
      summary ? `お試しの結果：${summary}` : '',
      pageUrl ? `送ったページ：${pageUrl}` : '',
    ].filter(Boolean).join('\n');
    if (data.inquiry_type === 'hinban_try_deck' && !String(data.source ?? '').trim()) data.source = 'ヒンバンAI（お試し直後）';
  }
  // HP 本体の資料請求：どの資料かを相談内容の頭に書く（決まった札だけ。札が無い・知らない札は資料請求でもメールを送らない）
  data.doc = String(data.doc ?? '').trim();
  if (!Object.hasOwn(DOCS, data.doc)) data.doc = '';
  if (isHpDocument(data)) data.message = [`請求した資料：${DOCS[data.doc].title}`, String(data.message ?? '').trim()].filter(Boolean).join('\n');
  data.heard_from = String(data.heard_from ?? '').trim();
  if (!HEARD_FROM.has(data.heard_from)) data.heard_from = '';
  // 募集の応募：希望の枠を決まった3つに限り、相談内容の1行目に書く。メモ（LinkedIn の URL か3行の実務メモ）は2行目から
  let recruitMemo = '';
  if (data.inquiry_type === RECRUIT_TYPE) {
    recruitMemo = String(data.message ?? '').trim();
    data.slot = RECRUIT_SLOTS[String(data.slot ?? '').trim()] ? String(data.slot).trim() : '';
    data.message = recruitMemo;
  }
  const invalid = invalidFields(data);
  if (invalid.length) {
    return new Response(JSON.stringify({ error: 'Missing required fields', fields: invalid }), {
      status: 400, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }
  // 会社のメールに限る受け口（早見表）は、個人のメールを断る。画面は error で「会社のメールアドレスを入れてください」を出す
  if (COMPANY_MAIL_TYPES.has(data.inquiry_type) && isFreeMail(data.email)) {
    return new Response(JSON.stringify({ error: 'free_email', fields: ['email'] }), {
      status: 400, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  if (data.inquiry_type === RECRUIT_TYPE) data.message = `希望の枠：${RECRUIT_SLOTS[data.slot]}\n${recruitMemo}`;

  // 人が書く長さを大きく超えた相談内容は受け付けない（黙って途中で切らず、送った人に失敗を返す）
  if (inquiryText(data).length > MAX_TEXT) {
    return new Response(JSON.stringify({ error: 'Message too long', fields: ['message'] }), {
      status: 400, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }
  // 置き場が無ければ、資料のメールを送る前に止める
  if (!env.INQUIRIES) return saveFailed(inquiryRow(data, null, ''), new Error('INQUIRIES（D1）の binding が無い'), env, { ...CORS, 'Content-Type': 'application/json' });

  if (data.intent_referrer)       data.intent_referrer       = normalizeReferrer(String(data.intent_referrer));
  if (data.intent_first_referrer) data.intent_first_referrer = normalizeReferrer(String(data.intent_first_referrer));

  // 営業・売り込みと判定した送信は Slack に流さず、ステータス「営業（自動判定）」で残す。
  // 送った人には受付の画面を出す（公募・協創窓口の「協業のご相談」のような本物を誤って止めても、相手に失敗と見せない。
  // 拾い直しは ~/scripts/hp_inquiries.py list で見る）
  // 募集の応募は営業の判定にかけない（応募者が自分の経歴や会社を書くのは売り込みではない）
  const verdict = trapped ? { sales: true, reason: TRAP_REASON }
    : written && data.inquiry_type !== RECRUIT_TYPE ? await classifySales(data, env) : null;
  console.log('Sales verdict:', verdict ? JSON.stringify(verdict) : 'skipped');
  const salesReason = verdict?.sales ? (verdict.reason || '理由なし') : null;

  // メールで送る資料。早見表は隠しの欄が空ならいつも、ヒンバンAI・セツビAI・HP 本体の資料は営業でない申込にだけ送る
  const hayamihyo = !trapped && Object.hasOwn(HAYAMIHYO, data.inquiry_type);
  const deck = !salesReason && Object.hasOwn(DECK_MAILS, data.inquiry_type);
  const hpDocument = !salesReason && isHpDocument(data);
  const mailLabel = hayamihyo ? '早見表のメール' : deck || hpDocument ? '資料のメール' : '';
  const asked = String(data.message ?? '').trim();
  const withMail = (result) => [asked, `${mailLabel}：${result}`].filter(Boolean).join('\n');

  // 問い合わせの行を先に確定してから、メールと Slack を送る（2026-12-30）。書けなければ何も送らずに失敗を返すので、
  // 申込者が送り直しても、資料も知らせも二重にならない
  if (mailLabel) data.message = withMail(MAIL_PENDING);
  const row = inquiryRow(data, salesReason, salesReason ? SLACK_SKIPPED : SLACK_PENDING);
  try {
    await saveInquiry(env.INQUIRIES, row);
  } catch (err) {
    return saveFailed(row, err, env, { ...CORS, 'Content-Type': 'application/json' });
  }

  // 送れたかを相談内容の1行に書く
  let mail = null;
  if (hayamihyo) {
    mail = await sendMailGuarded(hayamihyoMail(data), env, ip);
    data.message = withMail(mail.ok ? `送った（${mail.id}）` : `${mail.limited ? '送らず' : '送れず'}（${mail.detail}）。画面で PDF を渡した`);
  } else if (deck) {
    mail = await sendMailGuarded(DECK_MAILS[data.inquiry_type](data), env, ip, data.inquiry_type === 'hinban_deck' ? HINBAN_DECK_PDF : '');
    data.message = withMail(mail.ok ? `送った（${mail.id}）` : mail.limited ? `送らず（${mail.detail}）` : `送れず（${mail.detail}）。手で送る`);
  } else if (hpDocument) {
    mail = await sendMailGuarded(documentMail(data), env, ip);
    data.message = withMail(mail.ok ? `送った（${mail.id}）` : `${mail.limited ? '送らず' : '送れず'}（${mail.detail}）。画面で資料を渡した`);
  }

  // Slack に届かなくても受付は置き場に残し、送った人には受付の画面を出す。
  // 届かなかったことは「Slack通知」の列に「届かず」で残す
  let slackStatus = SLACK_SKIPPED;
  if (!salesReason) {
    slackStatus = SLACK_SENT;
    try {
      await sendSlackNotification(data, env.SLACK_WEBHOOK_URL);
    } catch (err) {
      console.error('Slack notification failed:', err.message);
      slackStatus = SLACK_FAILED;
    }
  }
  if (mailLabel || !salesReason) await saveResult(env.INQUIRIES, row.id, inquiryText(data, salesReason), slackStatus);
  console.log('Slack result:', slackStatus);

  // lead: 申込みとして数えてよいか。営業と判定した送信は false にし、画面側で GA4・Meta の申込みを送らない
  // （2026-10-20〜26 は generate_lead 11件がすべて営業の送信で、本物の申込みは0件だった）
  // mailed: 早見表・ヒンバンAI の資料をメールで送れたか。早見表は送れなかったときだけ pdf を付け、画面で PDF を開けるようにする。
  // ヒンバンAI の資料（hinban_deck）も、送れなかったときだけ、画面の文を選ぶ印 reason（already：同じ資料を24時間以内に送り済み／unsent：送れていない）と
  // pdf を付け、お礼のページ（sokumitsu-site の public/thanks.html・public/neage/thanks/）で PDF を開けるようにする（2026-12-30）
  // HP 本体の資料請求は、送れなかったとき url を付け、画面で資料を渡す
  const mailResult = !mail ? {} : mail.ok ? { mailed: true }
    : HAYAMIHYO[data.inquiry_type] ? { mailed: false, pdf: HAYAMIHYO[data.inquiry_type].pdf }
    : isHpDocument(data) ? { mailed: false, url: DOCS[data.doc].url }
    : data.inquiry_type === 'hinban_deck' ? { mailed: false, reason: mail.alreadySent ? 'already' : 'unsent', pdf: HINBAN_DECK_PDF } : { mailed: false };
  // 募集の応募は申込み（リード）に数えない
  return new Response(JSON.stringify({ success: true, lead: !salesReason && data.inquiry_type !== RECRUIT_TYPE, ...mailResult }), {
    status: 200, headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}
