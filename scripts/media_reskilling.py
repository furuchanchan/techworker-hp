#!/usr/bin/env python3
"""Copilot・Microsoft 365・Power Automate の記事に、2027年3月開講の公開講座（研修サイト /reskilling/）と
助成金の参考試算への案内を1つ差し込む（2026-12-22）。

使い方: python3 scripts/media_reskilling.py [フォルダ]   （省略時はリポジトリの直下。deploy.yml は _site に対して毎回走らせる）

- 対象: media/kenshu/ の記事のうち、名前の頭が media/audiences.json の labs.copilot.prefixes か EXTRA_PREFIXES に当たる物。
  GitHub Copilot（開発者向け）の記事と noindex は除く。新しい記事も、名前の頭が合えば本番に出すときに自動で入る。
- 置き場所: 「よくある質問」の見出し（<h2 id="faq">）の直前。<!-- reskilling:start --> 〜 <!-- reskilling:end --> の間を
  毎回書き直すので、文面を直すときはここだけ直して走らせる。何度走らせても同じ結果になる。
- 本文に /reskilling/ への手書きの案内が既にある記事（copilot-training-cost など）には足さない（案内が重なるため）。
- 「よくある質問」の見出しが無い対象の記事は、黙って飛ばさずに止める（入れ忘れが本番に出ないように）。
- 文面の決まり: 受講料は1名280,000円（税別）／税込308,000円。助成金は要件を満たす場合の参考試算で、申請・受給の可否は
  管轄労働局の審査による、の範囲で書く。助成金を引いた後の額の言い切り・申請の代行・受給の約束は書かない
  （scripts/test_media_reskilling.mjs が止める）。
"""
import json, pathlib, re, sys

ROOT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parent.parent)
EXTRA_PREFIXES = ["power-automate-", "copilot-studio-", "microsoft-365-", "m365-"]
EXCLUDE_PREFIXES = ["github-copilot-"]
START, END = "<!-- reskilling:start -->", "<!-- reskilling:end -->"
BLOCK_RE = re.compile(r"\n?" + re.escape(START) + r".*?" + re.escape(END) + r"\n?", re.S)
ANCHOR = '<h2 id="faq">'

COURSE = "https://kenshu.techworker.co.jp/reskilling/?utm_source=media&amp;utm_medium=article&amp;utm_campaign=reskilling_202703&amp;utm_content={slug}"
SUBSIDY = "https://kenshu.techworker.co.jp/contact/?q=subsidy&amp;utm_source=media&amp;utm_medium=article&amp;utm_campaign=reskilling_202703&amp;utm_content={slug}#apply"

# 枠は記事中の申込み（article.css の .mid-cta）をそのまま使う。見えた回数は cv-dock.js の media_reskilling_view、
# 押した回数は article-tracker.js の media_cta_click（cta_placement=reskilling）で数える
BLOCK = (
    START + "\n"
    '<aside class="mid-cta" data-reskilling data-cta-placement="reskilling"><div class="mc-body">'
    '<div class="mc-k">2027年3月開講の公開講座</div>'
    '<div class="mc-t">Microsoft 365 Copilot 業務エージェント構築 実践公開講座</div>'
    '<div class="mc-d">見積依頼の受付から上長の承認、台帳への転記までを、Copilot Studio と Power Automate でつなぐ講座です。'
    '全4回・10時間40分のオンラインライブで、演習用の Microsoft 365 環境を使います。'
    '受講料は1名280,000円（税別）／税込308,000円で、演習環境の費用を含みます。1名から申し込めて、申込締切は2027年1月15日（金）です。</div>'
    '<div class="mc-d"><a href="' + SUBSIDY + '" data-cta-offer="reskilling_subsidy">助成金の参考試算と研修のサンプル資料</a>は、研修サイトで受け取れます。'
    '金額は人材開発支援助成金の要件を満たす場合の参考試算で、申請と受給の可否は管轄の労働局の審査で決まります。</div>'
    '</div><a href="' + COURSE + '" class="btn" data-cta-offer="reskilling_course">講座の詳細を見る <i>→</i></a></aside>\n'
    + END + "\n"
)


def prefixes():
    labs = json.loads((ROOT / "media" / "audiences.json").read_text(encoding="utf-8"))["labs"]
    return labs["copilot"]["prefixes"] + EXTRA_PREFIXES


def targets():
    pre = prefixes()
    for p in sorted((ROOT / "media" / "kenshu").glob("*.html")):
        slug = p.stem
        if slug == "index" or any(slug.startswith(x) for x in EXCLUDE_PREFIXES):
            continue
        if any(slug.startswith(x) for x in pre):
            yield p


def apply(p):
    """書き換えた後の本文を返す。足さない記事は None。"""
    t = p.read_text(encoding="utf-8")
    if 'name="robots" content="noindex' in t:
        return None
    base = BLOCK_RE.sub("\n", t) if START in t else t
    if "kenshu.techworker.co.jp/reskilling/" in base:
        return base if base != t else None
    if ANCHOR not in base:
        raise SystemExit(f"media_reskilling: {p.relative_to(ROOT)} に {ANCHOR} がありません。置き場所を決めてから走らせてください")
    i = base.index(ANCHOR)
    return base[:i] + BLOCK.replace("{slug}", p.stem) + base[i:]


def main():
    added = skipped = 0
    for p in targets():
        new = apply(p)
        if new is None or "data-reskilling" not in new:
            skipped += 1
        else:
            added += 1
        if new is not None and new != p.read_text(encoding="utf-8"):
            p.write_text(new, encoding="utf-8")
    print(f"media_reskilling: 案内あり {added} 本、手書きの案内があり足さない {skipped} 本")


if __name__ == "__main__":
    main()
