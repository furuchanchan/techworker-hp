/* メディアの申込み（CVの入口）。media/article-tracker.js が全ページで読み込む。
   1) 右下の枠: 媒体ごとに、その読者がいちばん受け取りやすい申込みを1つ。見本・題・ボタン・一言だけに絞る。
      受け取る物の見本（資料の表紙・業務図）と、中身の具体例3つ、受け取り方（送信後すぐ読める等）を見せる。
   2) 記事中の申込み（.mid-cta）にも、同じ見本と中身の具体例を足す。研修・セキュリティの記事は、記事末の申込み（.art-cta）に研修サイトの安全度チェックへの1行を足す。
   中身の具体例は、実在する資料・ページに書いてあることだけ（library/cases-2026.html・claude-code-security.html・gyomuzu-templates.html・claude-code-ringi.html・claude-cost-sheet.html・copilot-ignite-sheet.html・ai-contract-pack.html・companymap）。
   絵は表紙と同じ型（公式ロゴの札・言い切りの帯・線の図）。founder-os scripts/media-covers/offer-specs を render.js で描く（2026-11-23 古野さん「受け取りの絵もここみたいなフォーマットでいいよ」）。
   - 出す時: ページを2割読んだ時か、12秒たった時（一覧・ホームはスクロールを始めた時）
   - 記事の冒頭、記事中・記事末の申込み、フッターが見えている間は隠す（図が見えていても出したまま。2026-11-20）。×で小さな札にたたむ（同じタブの間は維持）
   - 計測: media_dock_view／close／open。クリックは article-tracker.js の media_cta_click（cta_placement=dock） */
(function () {
  "use strict";
  if (window.__twCvDock) return;
  window.__twCvDock = true;

  var path = location.pathname;
  var seg = (path.match(/^\/media\/([a-z]+)\//) || [])[1] || "";
  var slug = (path.replace(/\.html$/, "").replace(/\/$/, "").split("/").pop()) || "";
  var isHub = /\/media\/([a-z]+\/)?(index(\.html)?)?$/.test(path);

  var GUIDE = {
    kind: "無料ダウンロード", img: "/media/cv/security.jpg?v=20261123-band", offer: "guide_claude_code_security", logos: ["/assets/logos/claude.svg"],
    title: "Claude Code 企業導入 セキュリティ＆セットアップ実践ガイド",
    points: ["情シスの確認にそのまま使える10項目のチェックリスト", "情報漏洩・過剰な権限・外部依存の3大リスク", "権限・シークレット・監査ログなど5つの設計原則"],
    note: "送信後、その場で読めます（PDF保存も可）",
    cta: "無料で受け取る", mcta: "受け取る", href: "/library/?doc=security", short: "導入ガイドを受け取る", mt: "Claude Code 導入ガイド（無料）"
  };
  var CASES = {
    kind: "無料ダウンロード", img: "/media/cv/cases.jpg?v=20261123-band", offer: "guide_cases_2026",
    title: "2026年版 生成AI活用事例集",
    points: ["化学メーカー：新素材のアイデア出しを、発散から収束まで1時間で", "大手製薬：市場リサーチを内製化し、外注費を削減", "さくらインターネット：全社300名のAI研修"],
    note: "送信後、その場で読めます（PDF保存も可）",
    cta: "無料で受け取る", mcta: "受け取る", href: "/library/?doc=cases", short: "事例集を受け取る", mt: "生成AI活用事例集（無料）"
  };
  var RINGI = {
    kind: "無料ダウンロード", img: "/media/cv/ringi.jpg?v=20261123-band", offer: "guide_claude_code_ringi", logos: ["/assets/logos/claude.svg"],
    title: "Claude Code 法人導入 稟議書テンプレート（料金比較表つき）",
    points: ["Team・Enterprise・API従量の料金比較表（2026年9月30日確認）", "人数と統制の要件で選ぶ、規模別の契約の選び方", "件名から承認者まで、［　］を埋めて使える稟議書の文例"],
    note: "送信後、その場で読めます（PDF保存も可）",
    cta: "無料で受け取る", mcta: "受け取る", href: "/library/?doc=ringi", short: "稟議書テンプレートを受け取る", mt: "Claude Code 稟議書テンプレート（無料）"
  };
  var TEMPLATES = {
    kind: "無料ダウンロード", img: "/media/cv/gyomuzu.jpg?v=20261123-band", offer: "guide_gyomuzu_templates",
    title: "部署別 業務図テンプレート集（AIに任せる工程の見つけ方つき）",
    points: ["経理・人事労務・カスタマー対応・総務法務・製造・営業の6部署の業務図の例", "自社の業務をそのまま書き込める空の型", "AIに任せる工程を決める札の付け方（2つの質問）"],
    note: "送信後、その場で読めます（PDF保存も可）",
    cta: "無料で受け取る", mcta: "受け取る", href: "/library/?doc=gyomuzu", short: "業務図テンプレートを受け取る", mt: "部署別 業務図テンプレート集（無料）"
  };
  // ラボの一覧（/media/claude/・/media/copilot/・/media/gemini/）では、そのラボの読者が受け取りやすい資料を出す。
  // 絵は表紙と同じ型（founder-os scripts/media-covers/offer-specs を render.js で描く）
  var CLAUDE_SHEET = {
    kind: "Excel を無料で受け取る", img: "/media/cv/claude-cost.jpg?v=20261123-band", offer: "sheet_claude_cost", logos: ["/assets/logos/claude.svg", "/assets/copilot/microsoft/excel.svg"],
    title: "Claude 法人契約の費用試算シート",
    points: ["Team Standard・Premium・Enterprise・API従量を、月額（ドル）と年額（円・税込）で1枚に（2026年11月20日に公式で確認した価格）", "件名から見直しの時期まで、［　］を埋めれば出せる稟議の行の文例", "契約を決めて稟議に載せるまでの5つの手順と、担当・期限の表"],
    note: "送信後、その場で開けます",
    cta: "無料で受け取る", mcta: "受け取る", href: "/library/?doc=claudecost", short: "費用試算シートを受け取る", mt: "Claude 費用試算シート（無料）"
  };
  var COPILOT_SHEET = {
    kind: "Excel を無料で受け取る", img: "/media/cv/copilot-ignite.jpg?v=20261123-band", offer: "sheet_copilot_ignite", logos: ["/assets/copilot/microsoft/copilot.svg", "/assets/copilot/microsoft/excel.svg"],
    title: "Copilot 稟議の追加分シート（Ignite 2026 対応）",
    points: ["席の料金・Agent 365・クレジットの上限を、月額と年額で1枚に（2026年11月18日に公式で確認した価格）", "2つの質問に答えると、Agent 365 の要否が出る", "稟議に足す行の文例と、今週決める5つの担当・期限の表"],
    note: "送信後、その場で開けます",
    cta: "無料で受け取る", mcta: "受け取る", href: "/library/?doc=copilotsheet", short: "追加分シートを受け取る", mt: "Copilot 稟議の追加分シート（無料）"
  };
  // 2027年3月の公開講座（2026-12-24）。Copilot の記事の右下だけ、申込締切の日本時間 2027-01-15 いっぱいまで出す。過ぎたら COPILOT_SHEET に戻る。
  // 中身は講座のページ（kenshu.techworker.co.jp/reskilling/、2026-12-24 に確認）に書いてあることだけ。助成金のことはここに書かない。
  // 注記は2行まで。枠が画面の高さの半分を超えると、質問の窓のボタン（assets/ask/ask.js）が上によけず、枠の裏に隠れる。
  // 低い画面（高さ840px以下）では tall の枠の絵を出さない
  // 絵は同じページで使っている教材の1枚（/assets/materials/agent.jpg）の左右に余白を足した物
  var RESKILLING_END = Date.parse("2027-01-16T00:00:00+09:00");
  var RESKILLING = {
    kind: "申込締切 2027年1月15日", img: "/media/cv/reskilling.jpg?v=20261224", offer: "reskilling_course", logos: ["/assets/copilot/microsoft/copilot.svg"],
    title: "Copilot の業務エージェントを作る\n3月開講・全4回の公開講座",
    points: [],
    tall: true, note: "オンライン・10時間40分・定員12名\n1名 280,000円（税別）・3名から開講",
    cta: "講座の詳細を見る", mcta: "詳細を見る", href: "https://kenshu.techworker.co.jp/reskilling/", short: "3月の公開講座を見る", mt: "Copilot の業務エージェント公開講座"
  };
  var CONTRACT = {
    kind: "無料ダウンロード", img: "/media/cv/contract.jpg?v=20261123-band", offer: "pack_ai_contract", logos: ["/assets/logos/chatgpt.png", "/assets/logos/claude.svg", "/assets/logos/gemini-2025.png", "/assets/copilot/microsoft/copilot.svg"],
    title: "生成AIの法人契約 稟議パック（4社の料金比較表つき）",
    points: ["4社の法人プランの料金・最低席数・データの扱いを1枚に（公式で確認した日付つき）", "件名から承認者まで、［　］を埋めれば出せる稟議書の文例", "入力してよい情報・だめな情報を決める、社内利用ルールの雛形"],
    note: "送信後、その場で読めます（PDF保存も可）",
    cta: "無料で受け取る", mcta: "受け取る", href: "/library/?doc=contract", short: "稟議パックを受け取る", mt: "生成AIの法人契約 稟議パック（無料）"
  };
  function companymap(where, img) {
    return {
      kind: "無料相談・30分", img: img || "/media/cv/companymap.jpg?v=20261123-band", offer: "companymap_consult",
      title: where + "の1つの業務を、30分の無料相談で業務図にします",
      points: ["お仕事の流れを伺いながら、その場で業務図を作ります", "詰まっている所、AIに任せられる所まで1枚で分かります", "手順書やExcelがあれば、その場で使います（なくてもお話から作れます）"],
      note: "最初の1枚は無料。申込みの入力は1分です",
      cta: "無料相談を申し込む", mcta: "申し込む", href: "/gyoumuzuai/contact", short: "業務図の無料相談を申し込む", mt: "最初の業務図を作る無料相談（30分）"
    };
  }
  // 受注AIラボの右下（2026-12-03）。#317 で記事と一覧の申込みをヒンバンAIにそろえたが、右下の枠だけ業務図テンプレート集のままだった。
  // 中身はヒンバンAIのサイト（hinban.techworker.co.jp、2026-12-03 に確認）に書いてあることだけ。絵は founder-os の offer-specs/offer__hinban.json
  var HINBAN = {
    kind: "無料の実演・60分", img: "/media/cv/hinban.jpg?v=20261226", offer: "hinban_demo",
    title: "見本の帳票で、ヒンバンAIの下書きを60分でお見せします",
    points: ["FAX・メール・Excel・図面で届く見積依頼を、御社の品番と単価に直した見積の下書きにします", "承認した見積は、販売管理に取り込むためのファイル（CSV）で受け取れます（PCA 商魂・商管と弥生販売の形を用意）", "御社の帳票は、秘密保持契約の後に1〜3件でお試しいただけます。精度検証は1か月（有料）です"],
    note: "販売管理を替える必要はありません",
    cta: "無料の実演を申し込む", mcta: "申し込む", href: "https://hinban.techworker.co.jp/contact/", short: "ヒンバンAIの実演を申し込む", mt: "ヒンバンAIの無料の実演（60分）"
  };
  // 研修の相談（研修・セキュリティ・エージェント・基盤の記事の右下）。見本は研修サイトに載せている教材の1枚
  var TRAINING = {
    kind: "無料相談・30分", img: "/media/cv/kenshu.jpg?v=20261123-band", offer: "training_consult",
    title: "御社のAI環境とセキュリティに合わせて、生成AI研修を組みます",
    points: [],
    note: "",
    cta: "研修を相談する", mcta: "相談する", href: "https://kenshu.techworker.co.jp/contact/", short: "研修を相談する", mt: "御社の環境に合わせた生成AI研修"
  };
  var DIAG = { label: "まずは1分の生成AI活用度診断（登録不要）", href: "/ai-assessment.html", offer: "assessment" };

  var OFFERS = {
    kenshu: function () { return TRAINING; },
    shigyo: function () { return Object.assign(companymap("事務所", "/media/cv/companymap-shigyo.jpg"), { sub: DIAG }); },
    interview: function () { return Object.assign(companymap("部署"), { sub: { label: "ギョウムズAIを見る", href: "/gyoumuzuai", offer: "companymap_lp" } }); },
    gyomuzu: function () { return Object.assign({}, TEMPLATES, { sub: { label: "30分の無料相談で、自社の業務図を作ります", href: "/gyoumuzuai/contact", offer: "companymap_consult" } }); },
    agents: function () { return TRAINING; },
    security: function () { return TRAINING; },
    infra: function () { return TRAINING; },
    claude: function () { return Object.assign({}, CLAUDE_SHEET, { sub: DIAG }); },
    // Copilot ラボ：一覧は追加分シート＋活用度診断。記事（/media/kenshu/ の copilot- など）も追加分シートを主にし、2つ目の入口は研修の相談（2026-12-02）。
    // 11/23〜11/29、本体の着地の上位5本は Copilot ラボの記事で、研修の相談の枠は表示303・クリック0だった
    // 2026-12-24 から講座の申込締切までは、記事だけ公開講座を主にする（12/2〜12/23 の追加分シートは表示1,100・クリック2）
    copilot: function () { return Object.assign({}, !isHub && Date.now() < RESKILLING_END ? RESKILLING : COPILOT_SHEET, { sub: isHub ? DIAG : { label: "研修を相談する", href: TRAINING.href, offer: TRAINING.offer } }); },
    gemini: function () { return Object.assign({}, CONTRACT, { sub: DIAG }); },
    // Token ラボ（/media/token/ と media 直下の token-* の記事）。記事は複数社のモデルの単価を比べるので、4社の料金比較表つきの稟議パック。
    // 11/23 まで Claude Code のセキュリティの手引きを出していて、11/11〜11/22 の表示 412回・開いた 0回だった
    token: function () { return Object.assign({}, CONTRACT, { sub: DIAG }); },
    // Codex ラボ（2026-11-23）：一覧は4社の料金比較表つきの稟議パック。記事は /media/kenshu/ の下なので研修（kenshu）のまま
    codex: function () { return Object.assign({}, CONTRACT, { sub: DIAG }); },
    // 暗黙知ラボ（2026-11-23、11-24 に zokujinka- を足した）：一覧と記事（/media/kenshu/ の anmokuchi-・gijutsu-shokei-・company-brain-・zokujinka-）は業務図と同じ案内
    anmokuchi: function () { return OFFERS.gyomuzu(); },
    // 受注AIラボ（2026-11-29）：卸・商社・メーカーの見積と受注の現場。2026-12-03 に業務図の案内からヒンバンAIの実演へ（#317 の続き）
    juchu: function () { return HINBAN; },
    simulation: function () { return Object.assign({}, CASES, { sub: { label: "発売前の検証を相談する", href: "/launch-simulation/", offer: "launch_simulation" } }); }
  };
  // 記事の名前で決まるラボ（フォルダが別のラボと同じ物）。名前の方を先に見る。
  // 名前の頭は media/audiences.json の labs.<ラボ>.prefixes と同じにする（scripts/check_media_audiences.py が食い違いで止める）。
  // Claude・Gemini ラボの記事はここに入れず、フォルダ（kenshu）の研修の相談のまま
  var SLUG_LABS = {
    token: ["token-"],
    codex: ["codex-"],
    anmokuchi: ["anmokuchi-", "gijutsu-shokei-", "company-brain-", "zokujinka-"],
    copilot: ["copilot-", "github-copilot-", "gpt-6-2-copilot", "ignite-2026-copilot"]
  };
  var bySlug = Object.keys(SLUG_LABS).filter(function (k) { return SLUG_LABS[k].some(function (p) { return slug.indexOf(p) === 0; }); })[0] || "";
  var make = OFFERS[bySlug] || OFFERS[seg] || function () { return Object.assign({}, CASES, { sub: DIAG }); };
  var o = make();
  var media = seg || "home";
  var DOCS = { security: GUIDE, cases: CASES, gyomuzu: TEMPLATES, ringi: RINGI, claudecost: CLAUDE_SHEET, copilotsheet: COPILOT_SHEET, contract: CONTRACT };

  function withUtm(href, content) {
    var u = new URL(href, location.origin);
    u.searchParams.set("utm_source", "techworker_media");
    u.searchParams.set("utm_medium", "dock");
    u.searchParams.set("utm_campaign", media);
    u.searchParams.set("utm_content", (isHub ? "hub" : slug) + "-" + content);
    return u.origin === location.origin ? u.pathname + u.search + u.hash : u.toString();
  }
  function gaEvent(name, params) {
    if (typeof window.gtag !== "function") return;
    window.gtag("event", name, Object.assign({ dock_offer: o.offer, dock_media: media, article_path: path, transport_type: "beacon" }, params || {}));
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function pointsList(points, cls) {
    var ul = el("ul", cls);
    points.forEach(function (p) { ul.appendChild(el("li", "", p)); });
    return ul;
  }

  var A = "var(--electric,#005EFF)";
  var css =
    ".twd{position:fixed;right:20px;bottom:20px;z-index:60;font-family:var(--jp,'IBM Plex Sans JP',system-ui,sans-serif);color:var(--ink,#11161D);transition:opacity .35s,transform .35s}" +
    ".twd.off{opacity:0;transform:translateY(14px);pointer-events:none}" +
    ".twd-card{width:316px;background:#FCFCFB;border:1px solid rgba(13,17,23,.12);border-radius:16px;overflow:hidden;box-shadow:0 30px 70px -28px rgba(13,17,23,.5),0 2px 8px rgba(13,17,23,.06);position:relative}" +
    ".twd-img{display:block;width:100%;height:auto;aspect-ratio:1200/630;object-fit:cover;background:#EEF3FF}" +
    ".twd-in{padding:14px 18px 14px}" +
    ".twd-k{display:inline-block;font-size:11.5px;font-weight:700;color:" + A + ";background:color-mix(in srgb," + A + " 9%,#FCFCFB);border-radius:999px;padding:3px 10px}" +
    ".twd-t{font-size:16px;font-weight:800;line-height:1.5;margin-top:8px;letter-spacing:.02em;white-space:pre-line}" +
    ".twd-p{list-style:none;margin:8px 0 0;padding:0}" +
    ".twd-p li{position:relative;padding-left:20px;font-size:12.5px;line-height:1.6;color:var(--ink-soft,#2A333F);margin-top:4px}" +
    ".twd-p li::before{content:'';position:absolute;left:2px;top:.42em;width:11px;height:11px;border-radius:50%;background:" + A + " url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4 8.4l2.6 2.6L12 5.4' fill='none' stroke='white' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\") center/9px no-repeat}" +
    ".twd-b{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:12px;background:" + A + ";color:#FCFCFB;text-decoration:none;font-size:16.5px;font-weight:800;letter-spacing:.03em;border-radius:9px;padding:15px 14px;box-shadow:0 10px 20px -12px color-mix(in srgb," + A + " 80%,transparent);transition:transform .2s,background .2s}" +
    ".twd a.twd-b,.twd a.twd-b:hover{color:#FCFCFB}" +
    ".twd-b{position:relative;overflow:hidden;animation:twdPulse 2.8s ease-in-out infinite}" +
    ".twd-b::after{content:'';position:absolute;top:0;bottom:0;left:-60%;width:45%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.42),transparent);transform:skewX(-18deg);animation:twdShine 2.8s ease-in-out infinite;pointer-events:none}" +
    "@keyframes twdShine{0%,55%{left:-60%}100%{left:130%}}" +
    "@keyframes twdPulse{0%,100%{box-shadow:0 10px 20px -10px rgba(0,94,255,.55),0 0 0 0 rgba(0,94,255,.38)}60%{box-shadow:0 10px 20px -10px rgba(0,94,255,.55),0 0 0 9px rgba(0,94,255,0)}}" +
    ".twd-b:hover{background:var(--electric-dark,#003DAA);transform:translateY(-1px)}" +
    ".twd-n{font-size:11.5px;color:var(--slate,#5A6677);text-align:center;margin-top:7px;white-space:pre-line}" +
    ".twd-s{display:block;text-align:center;margin-top:8px;padding-top:9px;border-top:1px solid rgba(13,17,23,.08);font-size:12.5px;font-weight:700;color:var(--ink-soft,#2A333F);text-decoration:underline;text-underline-offset:3px;text-decoration-color:rgba(13,17,23,.25)}" +
    ".twd-x{position:absolute;right:6px;top:6px;width:26px;height:26px;border:1px solid rgba(13,17,23,.14);background:rgba(252,252,251,.94);border-radius:50%;cursor:pointer;color:#4B5563;font-size:15px;line-height:1}.twd-x:hover{background:#FCFCFB}" +
    ".twd-mt,.twd-sm,.twd-th{display:none}" +
    ".twd-pill{display:none;align-items:center;gap:10px;border:0;cursor:pointer;background:" + A + ";color:#FCFCFB;font-family:inherit;font-size:13.5px;font-weight:700;border-radius:999px;padding:6px 18px 6px 6px;box-shadow:0 14px 34px -14px rgba(13,17,23,.6)}" +
    ".twd-pill img{width:34px;height:34px;border-radius:50%;object-fit:cover;object-position:52% 40%;background:#FCFCFB}" +
    ".twd-pill img.lgo{object-fit:contain;padding:6px;box-sizing:border-box}" +
    ".twd.min .twd-card{display:none}.twd.min .twd-pill{display:inline-flex}" +
    "@media(max-width:760px){.twd{left:10px;right:10px;bottom:10px}" +
    ".twd-card{width:auto;display:grid;grid-template-columns:52px 1fr auto;gap:0 12px;align-items:center;padding:8px 40px 8px 8px}" +
    ".twd-img,.twd-k,.twd-t,.twd-p,.twd-n,.twd-s,.twd-lg{display:none}.twd-in{display:contents}" +
    ".twd-th{display:block;width:52px;height:52px;border-radius:10px;object-fit:cover;object-position:52% 40%;background:#EEF3FF}" +
    ".twd-thl{display:grid;place-items:center;gap:3px;padding:7px;box-sizing:border-box;background:#fff;border:1px solid rgba(13,17,23,.12)}.twd-thl.n2,.twd-thl.n4{grid-template-columns:1fr 1fr}.twd-thl img{display:block;width:100%;height:auto;max-height:36px;object-fit:contain}.twd-thl.n1 img{width:34px}" +
    ".twd-mt{display:block;font-size:13.5px;font-weight:700;line-height:1.4;word-break:auto-phrase}.twd-mt small{display:block;font-size:11px;font-weight:700;color:" + A + ";margin-bottom:1px}" +
    ".twd-sm{display:inline}.twd-b{margin:0;padding:10px 14px;font-size:13.5px;white-space:nowrap}" +
    ".twd-x{top:50%;transform:translateY(-50%);right:4px;box-shadow:none;background:none}.twd.min{left:auto}}" +
    /* 記事中の申込み（.mid-cta）に見本と中身を足した形 */
    ".mid-cta.rich{display:grid;grid-template-columns:220px minmax(0,1fr);gap:22px;align-items:center;padding:20px 22px}" +
    ".mid-cta.rich .mc-img{display:block;width:100%;height:auto;aspect-ratio:1200/630;object-fit:cover;border-radius:10px;border:1px solid rgba(13,17,23,.08)}" +
    ".mid-cta.rich .mc-body{min-width:0}" +
    ".mid-cta.rich .mc-p{list-style:none;margin:8px 0 0;padding:0}.mid-cta.rich .mc-p li{position:relative;padding-left:18px;font-size:13px;line-height:1.65;color:var(--ink-soft,#2A333F);margin-top:3px}" +
    ".mid-cta.rich .mc-p li::before{content:'';position:absolute;left:2px;top:.5em;width:8px;height:8px;border-radius:50%;background:" + A + "}" +
    ".mid-cta.rich .btn{grid-column:2;justify-self:start}" +
    ".mid-cta.rich .mc-note{grid-column:2;font-size:12px;color:var(--slate,#5A6677);margin-top:-12px}" +
    "@media(max-width:720px){.mid-cta.rich{grid-template-columns:1fr;gap:14px}.mid-cta.rich .btn,.mid-cta.rich .mc-note{grid-column:1}.mid-cta.rich .mc-note{margin-top:-8px}}" +
    "@media(min-width:761px) and (max-height:760px){.twd-img{display:none}}" +
    "@media(min-width:761px) and (max-height:840px){.twd-img.tall{display:none}}" +
    ".art-cta .art-chk{color:var(--ink,#11161D)}.art-cta .art-chk a{color:" + A + ";font-weight:700;text-underline-offset:3px}" +
    "@media(prefers-reduced-motion:reduce){.twd,.twd-b{transition:none}.twd-b,.twd-b::after{animation:none}.twd-b::after{display:none}}";

  function build() {
    var box = el("aside", "twd off");
    box.setAttribute("aria-label", o.kind);
    box.setAttribute("data-cta-placement", "dock");
    var card = el("div", "twd-card");
    var img = el("img", o.tall ? "twd-img tall" : "twd-img"); img.src = o.img; img.alt = o.title + "の見本"; img.width = 1200; img.height = 630; img.loading = "lazy";
    // スマホの帯の小さな絵（52px）は、資料の画面だと読めないので、公式ロゴがある資料はロゴを並べる
    var th;
    if (o.logos) { th = el("span", "twd-th twd-thl n" + o.logos.length); o.logos.forEach(function (src) { var li = el("img"); li.src = src; li.alt = ""; th.appendChild(li); }); }
    else { th = el("img", "twd-th"); th.src = o.img; th.alt = ""; th.loading = "lazy"; }
    var inner = el("div", "twd-in");
    inner.appendChild(el("span", "twd-k", o.kind));
    inner.appendChild(el("div", "twd-t", o.title));
    // 右下は情報を絞る（見本・題・ボタン・一言だけ）。中身の具体例は記事中の申込みと受け取りフォームに出す
    var mt = el("div", "twd-mt"); mt.appendChild(el("small", "", o.kind)); mt.appendChild(document.createTextNode(o.mt));
    var b = el("a", "twd-b"); b.href = withUtm(o.href, "primary"); b.setAttribute("data-cta-offer", o.offer);
    b.appendChild(el("span", "twd-lg", o.cta + " →")); b.appendChild(el("span", "twd-sm", o.mcta));
    var x = el("button", "twd-x", "×"); x.type = "button"; x.setAttribute("aria-label", "小さくする");
    card.appendChild(img); card.appendChild(th); card.appendChild(inner); card.appendChild(mt); card.appendChild(b);
    inner.appendChild(b); var nt = el("div", "twd-n", o.note); if (!o.note) nt.style.display = "none"; inner.appendChild(nt);
    card.appendChild(x);
    var pill = el("button", "twd-pill"); pill.type = "button"; pill.setAttribute("aria-label", "申込みを開く");
    var pi = el("img", o.logos ? "lgo" : null); pi.src = o.logos ? o.logos[0] : o.img; pi.alt = ""; pill.appendChild(pi); pill.appendChild(el("span", "", o.short));
    box.appendChild(card); box.appendChild(pill);
    document.body.appendChild(box);
    // スマホの帯では、ボタンを帯の右端に置く（カードの直下の要素として並べ替える）
    var mq = window.matchMedia("(max-width:760px)");
    function place() { if (mq.matches) { card.insertBefore(b, x); } else { inner.insertBefore(b, inner.querySelector(".twd-n")); } }
    place(); if (mq.addEventListener) mq.addEventListener("change", place);
    return box;
  }

  // 記事中の申込み（その場で読める資料）に、見本と中身の具体例を足す
  function enrichMidCta() {
    document.querySelectorAll(".mid-cta").forEach(function (m) {
      if (m.classList.contains("rich")) return;
      var a = m.querySelector('a[href*="library/?doc="]'), d;
      if (a) d = DOCS[(a.getAttribute("href").match(/doc=([a-z]+)/) || [])[1]];
      else if ((a = m.querySelector('a[href*="gyoumuzuai"], a[href*="companymap"]'))) d = companymap(seg === "shigyo" ? "事務所" : "部署", seg === "shigyo" ? "/media/cv/companymap-shigyo.jpg" : null);
      if (!a || !d) return;
      var img = el("img", "mc-img"); img.src = d.img; img.alt = d.title + "の見本"; img.loading = "lazy"; img.width = 1200; img.height = 630;
      m.insertBefore(img, m.firstChild);
      var body = m.querySelector(".mc-body");
      var t = body && body.querySelector(".mc-t"); if (t) t.textContent = d.title;
      var desc = body && body.querySelector(".mc-d"); if (desc) desc.remove();
      if (body) body.appendChild(pointsList(d.points, "mc-p"));
      a.textContent = d.cta + " →";
      m.appendChild(el("div", "mc-note", d.note));
      m.classList.add("rich");
    });
  }

  // 研修とセキュリティの記事の末尾の申込み（.art-cta）に、研修サイトの安全度チェック（3分・登録不要）への1行を足す
  function addCheckToArtCta() {
    if ((seg !== "kenshu" && seg !== "security") || bySlug === "anmokuchi") return;
    var head = document.querySelector(".art-cta .inner > div");
    if (!head || head.querySelector(".art-chk")) return;
    var u = new URL("https://kenshu.techworker.co.jp/check/");
    u.searchParams.set("utm_source", "techworker_media");
    u.searchParams.set("utm_medium", "article_end");
    u.searchParams.set("utm_campaign", media);
    u.searchParams.set("utm_content", slug);
    var p = el("p", "art-chk");
    p.appendChild(document.createTextNode("自社の穴を先に知りたい方は、"));
    var a = el("a", "", "3分の安全度チェック"); a.href = u.toString(); a.setAttribute("data-cta-offer", "training_check");
    p.appendChild(a);
    p.appendChild(document.createTextNode("（無料・お名前不要）をお使いください。"));
    head.appendChild(p);
  }

  // 公開講座の案内（scripts/media_reskilling.py が記事に差し込む [data-reskilling]）が見えたら1回だけ数える
  function watchReskilling() {
    var r = document.querySelector("[data-reskilling]");
    if (!r || !("IntersectionObserver" in window)) return;
    var ro = new IntersectionObserver(function (es) {
      if (!es.some(function (e) { return e.isIntersecting; })) return;
      ro.disconnect();
      gaEvent("media_reskilling_view", { cta_offer: "reskilling_course" });
    }, { threshold: 0.4 });
    ro.observe(r);
  }

  var box, shown = false, blocked = 0;
  var KEY = "tw_dock_min";
  function isMin() { try { return sessionStorage.getItem(KEY) === "1"; } catch (e) { return false; } }
  function setMin(v) { try { v ? sessionStorage.setItem(KEY, "1") : sessionStorage.removeItem(KEY); } catch (e) {} }
  function render() { if (box) box.classList.toggle("off", !shown || blocked > 0); }
  function show() {
    if (shown) return;
    shown = true;
    if (isMin()) box.classList.add("min");
    render();
    gaEvent("media_dock_view", { dock_state: box.classList.contains("min") ? "min" : "open" });
  }

  function init() {
    var st = el("style"); st.textContent = css; document.head.appendChild(st);
    enrichMidCta();
    addCheckToArtCta();
    watchReskilling();
    box = build();
    // 本文の右側にカードを置く余白がなければ、最初は小さな案内にする。
    // 読者がボタンを押したときは、従来どおり展開できる。
    var article = document.querySelector(".art-body");
    if (article && article.getBoundingClientRect().right + 16 > document.documentElement.clientWidth - 336) {
      box.classList.add("min");
    }
    box.querySelector(".twd-x").addEventListener("click", function () { box.classList.add("min"); setMin(true); gaEvent("media_dock_close"); });
    box.querySelector(".twd-pill").addEventListener("click", function () { box.classList.remove("min"); setMin(false); gaEvent("media_dock_open"); });

    // メール登録の枠（newsletter.js）は後から差し込まれることがあるので、差し込んだ側からも登録できるようにする
    // 冒頭を読み終えるまでは、時間経過による表示でも本文を覆わない。
    var targets = document.querySelectorAll(".art-head, .mid-cta, .tw-lead, .art-cta, .mh-band, .inline-dx-cta, footer, .lb-cta");
    if ("IntersectionObserver" in window) {
      var seen = new Set();
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { e.isIntersecting ? seen.add(e.target) : seen.delete(e.target); });
        blocked = seen.size;
        render();
      }, { threshold: 0 });
      targets.forEach(function (t) { io.observe(t); });
      window.__twDockObserve = function (el) { io.observe(el); };
    }
    var root = document.documentElement;
    function onScroll() {
      var range = root.scrollHeight - root.clientHeight;
      var y = root.scrollTop || window.scrollY;
      if ((isHub && y > 320) || (!isHub && range > 0 && y / range >= 0.2)) { show(); removeEventListener("scroll", onScroll); }
    }
    addEventListener("scroll", onScroll, { passive: true });
    if (!isHub) setTimeout(show, 12000);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
