#!/usr/bin/env python3
"""質問の窓（/assets/ask/ask.js）が答えの根拠にする抜き書きを、公開するページから書き出す。

使い方: python3 scripts/build_ask.py <公開するフォルダ>   → <フォルダ>/ask/knowledge.json
反映のたびに .github/workflows/deploy.yml が _site に対して実行する（記事が増えても、答えの元が古くならない）。

- 主なページ（CORE）は、h2 の節ごとに本文を入れる。
- 記事・事例・お知らせ・資料は、1ページを1節にして、題と要約（meta description）だけを入れる。
  本文は /ask/p/<id>.txt に分けて書き出し、そのページで聞かれたときだけ関数が読む。
- 別のサイトにある製品（デンミツAI など）は、llms.txt の「製品」から入れる。
- 英語のページ・転送だけのページ・検索に出さないページは入れない。
"""
import html
import json
import os
import re
import sys
import unicodedata

SITE = "https://techworker.co.jp"

# 主なページ：(ファイル, ページの呼び名)。節ごとに本文を入れる
CORE = [
    ("index.html", "トップ"),
    ("services.html", "サービス"),
    ("company.html", "会社概要"),
    ("cases.html", "実績・導入事例"),
    ("copilot.html", "Microsoft 365 Copilot 活用・定着支援"),
    ("gyoumuzuai.html", "ギョウムズAI（生成AIの定着支援）"),
    ("sokutou.html", "ソクトウAI"),
    ("agent-cases/index.html", "AIエージェントの事例"),
    ("launch-simulation/index.html", "生活者デジタルツインリサーチ"),
    ("genai-data/index.html", "国内上場企業の生成AI活用データ"),
    ("ai-assessment.html", "生成AI活用 かんたん診断"),
    ("library/index.html", "資料ダウンロード"),
    ("contact.html", "お問い合わせ"),
    ("privacy.html", "個人情報保護方針"),
]
# 1ページ1節で入れるフォルダ：(フォルダ, 呼び名)
LISTS = [
    ("media", "TechWorker Media"),
    ("agent-cases", "AIエージェントの事例"),
    ("news", "ニュース"),
    ("library", "資料ダウンロード"),
    ("gyoumuzuai/docs", "ギョウムズAI（生成AIの定着支援）の資料"),
]
# 窓が今の製品として答えないように入れない物（ページは残す）：news/009・010 は CoeSignal（2026-12-22 に凍結）、
# news/011・012 はそれとギョウムズAI（同じ日に製品の提供を止め、定着支援のサービスにした）を製品として書いた採択のお知らせ。採択のことはトップと会社概要から答える
SKIP = re.compile(r"^(en/|personas/|assets/|sokutou/|gyoumuzuai/sample/|news/0(09|1[0-2])\.html|404\.html)")
MAX_SECTION = 1400  # 1節の本文の上限（字）
MAX_DESC = 170
MAX_PAGE = 9000  # 1ページの本文の上限（字）


def nfkc(s):
    return unicodedata.normalize("NFKC", s)


def text_of(h):
    h = re.sub(r"<(script|style|svg|noscript|template|form|select|button)\b[\s\S]*?</\1>", " ", h)
    h = re.sub(r"<br\s*/?>|</(p|li|h[1-6]|div|tr|dt|dd|figcaption|summary|blockquote)>", "\n", h)
    h = html.unescape(re.sub(r"<[^>]+>", " ", h))
    lines = [re.sub(r"[ \t　]+", " ", ln).strip() for ln in nfkc(h).split("\n")]
    return "\n".join(ln for ln in lines if ln)


def meta(s, pat):
    m = re.search(pat, s, re.S)
    return html.unescape(m.group(1)).strip() if m else ""


def url_of(path):
    u = re.sub(r"(^|/)index\.html$", r"\1", path)
    return "/" + re.sub(r"\.html$", "", u)


def image_in(h, base):
    """節の中の、絵として見せられる最初の画像（印・顔写真・小さい物は除く）"""
    for m in re.finditer(r"<img\b[^>]*>", h):
        tag = m.group(0)
        src = meta(tag, r'\bsrc="([^"]+)"')
        if not src or src.startswith("data:") or re.search(r"\.svg(\?|$)|logo|avatar|icon|mark|badge|portrait|ogp|/top/bg-|/top/wall/|cta-map", src):
            continue
        w = meta(tag, r'\bwidth="(\d+)"')
        if w and int(w) < 400:
            continue
        if src.startswith("http"):
            return (src, meta(tag, r'\balt="([^"]*)"')) if src.startswith(SITE) else None
        if not src.startswith("/"):
            src = os.path.normpath(os.path.join("/", os.path.dirname(base), src))
        return src, meta(tag, r'\balt="([^"]*)"')
    return None


def body_of(s):
    m = re.search(r"<main\b[\s\S]*</main>", s)
    b = m.group(0) if m else re.sub(r"^[\s\S]*?<body[^>]*>", "", s)
    return re.sub(r"<(header|footer|nav)\b[\s\S]*?</\1>", " ", b) if not m else b


def core_items(root, path, name):
    s = open(os.path.join(root, path), encoding="utf-8").read()
    b = body_of(s)
    slug = re.sub(r"[^a-z0-9]+", "-", path.replace("index.html", "").replace(".html", "").lower()).strip("-") or "top"
    url = url_of(path)
    parts = re.split(r"(?=<h2\b)", b)
    out = []
    lead = text_of(parts[0])
    desc = meta(s, r'<meta name="description" content="([^"]*)"')
    first = "\n".join(x for x in [desc, lead] if x)
    if first:
        out.append({"head": nfkc(meta(s, r"<h1[^>]*>([\s\S]*?)</h1>") and text_of(meta(s, r"<h1[^>]*>([\s\S]*?)</h1>")).replace("\n", " ") or name), "html": parts[0], "text": first})
    for p in parts[1:]:
        head = text_of(meta(p, r"<h2[^>]*>([\s\S]*?)</h2>")).replace("\n", " ")
        txt = text_of(re.sub(r"<h2[^>]*>[\s\S]*?</h2>", "", p, count=1))
        if not head or len(txt) < 20:
            continue
        out.append({"head": head, "html": p, "text": txt})
    items = []
    for i, o in enumerate(out):
        it = {"id": f"{slug}-{i + 1}", "page": name, "url": url, "head": o["head"][:60], "text": o["text"][:MAX_SECTION]}
        im = image_in(o["html"], path)
        if im and os.path.exists(os.path.join(root, im[0].split("?")[0].lstrip("/"))):
            it["img"], it["cap"] = im[0], (im[1] or f"{name}のページから")[:60]
        items.append(it)
    return items


def list_items(root, folder, name, taken, pages):
    items = []
    for dirpath, _, files in os.walk(os.path.join(root, folder)):
        for f in sorted(files):
            if not f.endswith(".html"):
                continue
            path = os.path.relpath(os.path.join(dirpath, f), root)
            if path in taken or SKIP.match(path):
                continue
            s = open(os.path.join(root, path), encoding="utf-8").read()
            if re.search(r'http-equiv="refresh"|name="robots" content="[^"]*noindex', s):
                continue
            title = re.sub(r"\s*[｜|—-]\s*(株式会社)?TechWorker.*$", "", meta(s, r"<title>([\s\S]*?)</title>"))
            desc = meta(s, r'<meta name="description" content="([^"]*)"')
            if not title or not desc:
                continue
            taken.add(path)
            slug = re.sub(r"[^a-z0-9]+", "-", path.replace("/index.html", "").replace(".html", "").lower()).strip("-")
            it = {"id": slug, "page": name, "url": url_of(path), "head": nfkc(title)[:70], "text": nfkc(desc)[:MAX_DESC]}
            m = re.search(r"<(article|main)\b[\s\S]*</\1>", s)
            full = text_of(re.sub(r"<(header|footer|nav|aside)\b[\s\S]*?</\1>", " ", m.group(0))) if m else ""
            if len(full) > 400:
                it["full"] = f"/ask/p/{slug}.txt"
                pages[slug] = full[:MAX_PAGE]
            og = meta(s, r'property="og:image" content="([^"]+)"')
            if og.startswith(SITE) and "ogp" not in og:
                rel = og[len(SITE):]
                if os.path.exists(os.path.join(root, rel.split("?")[0].lstrip("/"))):
                    it["img"], it["cap"] = rel, "記事の表紙"
            items.append(it)
    return sorted(items, key=lambda x: x["id"])


def product_items(root):
    """別のサイトにある製品。llms.txt の「製品」の行から"""
    p = os.path.join(root, "llms.txt")
    if not os.path.exists(p):
        return []
    s = open(p, encoding="utf-8").read()
    sec = re.search(r"## 製品\n([\s\S]*?)\n## ", s)
    items = []
    for m in re.finditer(r"^- \[([^\]]+)\]\((https://[^)]+)\)：(.+)$", sec.group(1) if sec else "", re.M):
        name, url, text = m.groups()
        if url.startswith(SITE):
            continue
        items.append({"id": "product-" + re.sub(r"[^a-z0-9]+", "-", url.split("//")[1].split(".")[0]), "page": "製品のサイト", "url": url, "head": nfkc(name), "text": nfkc(text)})
    return items


def build(root, pages):
    items, taken = [], set()
    for path, name in CORE:
        if os.path.exists(os.path.join(root, path)):
            items += core_items(root, path, name)
            taken.add(path)
    items += product_items(root)
    # 研修は別のサイト（kenshu.techworker.co.jp）にある。/training はそこへ転送している
    items.append({"id": "product-kenshu", "page": "製品のサイト", "url": "https://kenshu.techworker.co.jp/program/", "head": "法人向け生成AI研修", "text": "法人向けの生成AI研修は、研修のサイト（kenshu.techworker.co.jp）で案内しています。内容・進め方・費用は、研修のサイトか、お問い合わせでお答えします。"})
    for folder, name in LISTS:
        items += list_items(root, folder, name, taken, pages)
    ids = [it["id"] for it in items]
    assert len(ids) == len(set(ids)), "id が重なっています: " + ", ".join(sorted({i for i in ids if ids.count(i) > 1}))
    assert any(it["id"].startswith("contact-") for it in items), "お問い合わせの節がありません"
    return {
        "service": "株式会社TechWorker",
        "site": SITE,
        "audience": "生成AIの活用・研修・AIエージェントづくりを検討している会社の経営者・推進担当者や、TechWorker の製品・記事を調べている人です。TechWorker に相談するかを考えています。",
        "material": "サイトの本文と、記事・事例・お知らせの題と要約",
        "price_rule": "費用を聞かれたら、抜き書きに金額や費用の決まり方があればその表記のまま答える。無ければ、内容に合わせた個別のお見積りになるので、お問い合わせで担当者がお答えすると伝える。金額が無いだけのときは unknown を true にせず、その製品・サービスの節を sources に入れる。相場や目安の数字を自分で書かない。",
        "ctas": {
            "contact": "無料相談・お問い合わせ（自社に合うか・費用・進め方・依頼の相談を聞かれたとき）",
            "library": "資料ダウンロード（社内で検討する資料・事例集がほしいとき）",
            "assess": "生成AI活用 かんたん診断（自社が何から始めればよいか・自社のレベルを聞かれたとき）",
        },
        "always": [it["id"] for it in items if it["id"].startswith("contact-")][:2],
        "items": items,
    }


if __name__ == "__main__":
    root = sys.argv[1] if len(sys.argv) > 1 else "."
    pages = {}
    k = build(root, pages)
    os.makedirs(os.path.join(root, "ask", "p"), exist_ok=True)
    for slug, text in pages.items():
        open(os.path.join(root, "ask", "p", slug + ".txt"), "w", encoding="utf-8").write(text)
    out = os.path.join(root, "ask", "knowledge.json")
    json.dump(k, open(out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    chars = sum(len(it["head"]) + len(it["text"]) for it in k["items"])
    print(f"ask: {len(k['items'])} 節・{chars} 字・絵つき {sum(1 for it in k['items'] if it.get('img'))} 節・本文つき {len(pages)} ページ → {out}")
