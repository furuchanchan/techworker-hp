#!/usr/bin/env python3
"""記事ページを AI の検索（ChatGPT・Perplexity・Google の AI による概要など）に拾われやすくする仕上げ。

使い方: python3 scripts/geo_enrich.py [フォルダ]   （省略時はリポジトリの直下。deploy.yml は _site に対して毎回走らせる）

- 記事（media/<分野>/<slug>.html と media/token-management.html。noindex は除く）の Article の構造化データに、
  無い時だけ inLanguage・publisher.logo・citation（本文の外部の出典の URL。無ければ「出典」の節のリンク）を足す。何度走らせても同じ結果になる。
- llms.txt（サイトの説明・主なページ・分野ごとの記事の一覧）を書き出す。llmstxt.org の提案（Jeremy Howard, 2024）の形。
根拠: Aggarwal ほか「GEO」（KDD 2024）は出典・数字を本文に示すと AI の答えでの見え方が上がると報告。
Google Search Central「AI features and your website」は、構造化データを見えている中身と合わせることを求める。
"""
import html, json, pathlib, re, sys
from urllib.parse import urljoin

ROOT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parent.parent)
SITE = "https://techworker.co.jp"
LOGO = {"@type": "ImageObject", "url": f"{SITE}/assets/ogp.png", "width": 1200, "height": 630}
SKIP_HOSTS = ("techworker.co.jp", "facebook.com", "x.com", "twitter.com", "fonts.googleapis.com", "fonts.gstatic.com",
              "googletagmanager.com", "google-analytics.com", "linkedin.com/shareArticle", "line.me", "b.hatena.ne.jp")
LD = re.compile(r'(<script type="application/ld\+json">)(.*?)(</script>)', re.S)


def articles():
    # media の直下の記事は Token ラボの token-* だけ（2026-11-23。前は token-management だけを名指しで読み、11/11 の token-cost が抜けていた）
    for p in sorted((ROOT / "media").glob("*/*.html")) + sorted((ROOT / "media").glob("token-*.html")):
        if p.name == "index.html" or not p.exists():
            continue
        t = p.read_text(encoding="utf-8")
        if 'name="robots" content="noindex' in t:
            continue
        yield p, t


def body_links(t):
    m = re.search(r"<article\b.*?</article>", t, re.S) or re.search(r"<main\b.*?</main>", t, re.S)
    seen = []
    for u in re.findall(r'href="(https?://[^"#]+)', m.group(0) if m else ""):
        u = html.unescape(u)
        if not any(h in u for h in SKIP_HOSTS) and u not in seen:
            seen.append(u)
    return seen


def source_links(p, t):
    """本文の「出典」の節に並ぶリンク（自社の事例・公開資料も含む）。外部の出典が無い記事の citation に使う。"""
    m = re.search(r"<h2[^>]*>[^<]*出典.*?(?=<h2|</article>)", t, re.S)
    page = f"{SITE}/{p.relative_to(ROOT).with_suffix('')}"
    seen = []
    caps = "".join(re.findall(r'出典：\s*<a href="[^"#]+', t))  # 図の下の「出典：<a …>」
    for u in re.findall(r'href="([^"#]+)', (m.group(0) if m else "") + caps):
        u = urljoin(page, html.unescape(u)).removesuffix(".html").removesuffix("index")
        if u.startswith("http") and u != page and not any(h in u for h in SKIP_HOSTS[1:]) and u not in seen:
            seen.append(u)
    return seen


def enrich(p, t):
    links = body_links(t) or source_links(p, t)

    def fix(m):
        try:
            d = json.loads(m.group(2))
        except json.JSONDecodeError:
            return m.group(0)
        if not isinstance(d, dict) or d.get("@type") not in ("Article", "BlogPosting", "TechArticle"):
            return m.group(0)
        d.setdefault("inLanguage", "ja")
        pub = d.setdefault("publisher", {"@type": "Organization", "name": "株式会社TechWorker", "url": f"{SITE}/"})
        pub.setdefault("logo", LOGO)
        if links and not d.get("citation"):
            d["citation"] = links
        return m.group(1) + json.dumps(d, ensure_ascii=False) + m.group(3)

    new = LD.sub(fix, t)
    if new != t:
        p.write_text(new, encoding="utf-8")
        return 1
    return 0


def meta(t, name):
    m = re.search(rf'<meta (?:name|property)="{name}" content="([^"]*)"', t)
    return html.unescape(m.group(1)) if m else ""


def title(t):
    m = re.search(r"<title>(.*?)</title>", t, re.S)
    return html.unescape(re.split(r"\s+—\s+", m.group(1))[0].strip()) if m else ""


def llms(arts):
    top = (ROOT / "index.html").read_text(encoding="utf-8")
    out = [f"# 株式会社TechWorker\n\n> {meta(top, 'description')}\n",
           "所在地は東京都新宿区西早稲田一丁目22番3号（2023年12月設立）。代表取締役 CEO兼CTO 古野光太朗。\n",
           "## 製品\n",
           # 2026-12-01：デンミツAI・ソクミツAI は 2026-11-09 にヒンバンAI へ一本化した（sokumitsu は hinban へ転送）。
           "- [ヒンバンAI](https://hinban.techworker.co.jp/)（旧名 デンミツAI・ソクミツAI）：卸・商社の、注文の打ち直しと見積の調べ直しをなくすAI。機械工具・管材・ねじ・包装資材などの卸・商社、図面から加工品の見積を出す製造業、電材・電線卸（[電材・電線卸向けのページ](https://denmitsu.techworker.co.jp/)）向け。得意先から FAX・メール・Excel で届く注文書を、その卸の品番と数量に直す。FAX や写真から読んだ行は1行ずつ人が確かめ、人の承認のあとに、販売管理の取込ファイルと仕入先ごとの発注書にする（仕入先へ送るのは人。導入時に会社ごとに設定して使う）。見積・値上げにも使え、図面を含む見積依頼は、品番と単価が入った見積の下書きにする。弊社の見本の帳票を使う60分の無料の実演から始める。お客さまの帳票は秘密保持契約の後に1〜3件で試せる。本導入の前の精度検証は1か月・有料で、過去の書類100枚で測り、2週間は今の作業と並べて試す",
           "- [ウケツギAI](https://uketsugi.techworker.co.jp/)：会社を譲り受けた経営者・承継ホールディングス向け。前社長の判断（誰に・いくらで・どの順で）を聞き取り、業務の流れの図と判断の台帳にして、最初の30日で新しい担当が1つの業務を回せるところまで進める。株式会社UKETUGI とは別の会社・別のサービス",
           "- 製品の導入トレーニング：[生成AI研修](https://techworker.co.jp/training)・[Microsoft Copilot の研修](https://techworker.co.jp/copilot)",
           "",
           # 2026-12-22：ギョウムズAI は製品の提供を止め、定着支援のサービスとして続ける。製品の一覧には入れない
           "## 生成AIの定着支援\n",
           f"- [ギョウムズAI]({SITE}/gyoumuzuai)（旧名 CompanyMap AI）：生成AIを導入済みの企業向けの支援サービス。資料と聞き取りから TechWorker が業務図を作り、AIに任せる工程と人が行う判断を決める。任せる工程は、お客さまが契約中のAI（Microsoft 365・Google Workspace など）の上でAIエージェントとして作り、現場に定着するまで伴走する。30分の無料の相談と1か月の業務選定・検証から始め、検証では業務図・過去30件の採点表・回収の試算（工程ごとに減る時間を出したもの）を渡す。お客さまがログインして使う製品としては提供していない",
           "",
           "## 主なページ\n",
           f"- [会社概要]({SITE}/company)", f"- [製品]({SITE}/services)", f"- [生成AI研修]({SITE}/training)",
           f"- [Microsoft Copilot の研修]({SITE}/copilot)", f"- [ギョウムズAI（旧 CompanyMap AI）]({SITE}/gyoumuzuai)",
           # ソクトウAI は llms.txt にだけ手で足され、ここに無かったので本番の llms.txt から消えていた（2026-12-01 に足した）
           f"- [ソクトウAI]({SITE}/sokutou)：メーカー・卸・商社の商品ページに載せるAIの質問窓口。カタログと仕様表から後継品・品番の違い・使える条件に答え、比べる表を出し、見積の依頼まで受け付ける",
           f"- [事例]({SITE}/cases)",
           f"- [国内上場企業の生成AI活用データ]({SITE}/genai-data/)：国内の上場企業が生成AIを使っていると公表しているかを東証33業種ごとに数えたデータ。出典のリンクつき、2026-12-22 時点、CC BY 4.0",
           f"- [AIエージェントの事例]({SITE}/agent-cases/)：TechWorkerが社内で動かしているAIエージェントと、お客さんと作ったAIの仕組みの事例",
           f"- [お知らせ]({SITE}/news)", f"- [TechWorker Media（記事の一覧）]({SITE}/media/)", ""]
    # フォルダを動かさずに作ったラボ（Claude ラボ＝kenshu の claude-*）の記事は、ラボの見出しの下に並べる。正本は media/audiences.json の labs
    aud = ROOT / "media" / "audiences.json"
    labs = json.loads(aud.read_text(encoding="utf-8")).get("labs", {}) if aud.exists() else {}
    def hub(p):
        for key, lab in labs.items():
            d = "" if p.parent == ROOT / "media" else p.parent.name  # dir が "" のラボは media の直下の記事（Token ラボ）
            if d == lab["dir"] and p.stem.startswith(tuple(lab["prefixes"])):
                return ROOT / "media" / key
        return p.parent
    by = {}
    for p, t in arts:
        by.setdefault(hub(p), []).append((p, t))
    for d in sorted(by):
        if d.name == "media":
            name = "TechWorker Media"
        else:
            name = title((d / "index.html").read_text(encoding="utf-8")).split("｜")[0]
        out.append(f"## {name}\n")
        for p, t in by[d]:
            url = f"{SITE}/{p.relative_to(ROOT).with_suffix('')}"
            out.append(f"- [{title(t)}]({url})：{meta(t, 'description')}")
        out.append("")
    (ROOT / "llms.txt").write_text("\n".join(out) + "\n", encoding="utf-8")


if __name__ == "__main__":
    arts = list(articles())
    n = sum(enrich(p, t) for p, t in arts)
    llms([(p, p.read_text(encoding="utf-8")) for p, _ in arts])
    print(f"geo_enrich: 記事 {len(arts)} 本、構造化データを直した {n} 本、llms.txt を書き出した")
