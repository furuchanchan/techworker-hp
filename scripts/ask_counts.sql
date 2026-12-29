-- 質問の窓（functions/api/ask.js）の1日の回数。D1 の techworker-inquiries（INQUIRIES）に置く。問い合わせの表とは関係しない。
-- 資料のメールの歯止め（functions/contact.js）も、同じ表で枠を取る（who の頭が mail:。あて先は SHA-256、IP は鍵つきのハッシュ）。
-- who は 'all'（全体）か、日付と IP を鍵つきのハッシュにした値。前の日までの行は、その日の最初の質問の時に消す
CREATE TABLE ask_counts (
  day TEXT NOT NULL,
  who TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, who)
) WITHOUT ROWID;
