-- 問い合わせの置き場（Cloudflare D1「techworker-inquiries」、Pages の binding は INQUIRIES）。2026-12-27 に Notion「HP問い合わせ管理」から移した。
-- 書くのは functions/contact.js、社内の読み書きの口は ~/scripts/hp_inquiries.py。列の名前は Notion の時と同じ。
-- 作り直すとき：npx wrangler d1 execute techworker-inquiries --remote --file scripts/inquiries_schema.sql
CREATE TABLE IF NOT EXISTS inquiries (
  "id"             TEXT PRIMARY KEY,           -- 移した行は Notion の行の id、新しい行は UUID
  "問い合わせ日"   TEXT NOT NULL,              -- UTC の ISO 8601（ミリ秒・Z つき）
  "更新日"         TEXT NOT NULL,
  "お名前"         TEXT NOT NULL DEFAULT '',
  "会社名"         TEXT NOT NULL DEFAULT '',
  "メール"         TEXT NOT NULL DEFAULT '',
  "電話番号"       TEXT NOT NULL DEFAULT '',
  "部署"           TEXT NOT NULL DEFAULT '',
  "役職"           TEXT NOT NULL DEFAULT '',
  "会社規模"       TEXT NOT NULL DEFAULT '',
  "問い合わせ種別" TEXT NOT NULL DEFAULT '',
  "相談内容"       TEXT NOT NULL DEFAULT '',
  "ステータス"     TEXT NOT NULL DEFAULT '未対応',
  "担当"           TEXT NOT NULL DEFAULT '',   -- だれが持つか
  "対応メモ"       TEXT NOT NULL DEFAULT '',
  "Slack通知"      TEXT NOT NULL DEFAULT '',   -- 届いた／届かず／流さず（営業）／結果待ち（行を書いた後、送り終える前に止まった）
  "ソース"         TEXT NOT NULL DEFAULT '',
  "流入チャネル"   TEXT NOT NULL DEFAULT '',
  "流入元"         TEXT NOT NULL DEFAULT '',
  "ランディング"   TEXT NOT NULL DEFAULT '',
  "UTM"            TEXT NOT NULL DEFAULT '',
  "今回の訪問"     TEXT NOT NULL DEFAULT '',
  "知ったきっかけ" TEXT NOT NULL DEFAULT '',
  "行の本文"       TEXT NOT NULL DEFAULT '',   -- Notion の行を開いた中に書いてあった文（移した行だけ）
  -- 対応済みか：ステータスから決まる（二重に書いて食い違わせない）。済／未／対象外
  "対応済みか"     TEXT GENERATED ALWAYS AS (CASE WHEN "ステータス" IN ('対応済み', '対応済') THEN '済'
                     WHEN "ステータス" IN ('営業（自動判定）', '失注', 'テスト') THEN '対象外' ELSE '未' END) VIRTUAL
);
CREATE INDEX IF NOT EXISTS inquiries_date ON inquiries ("問い合わせ日");
