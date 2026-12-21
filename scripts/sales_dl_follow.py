#!/usr/bin/env python3
"""HP の資料請求（functions/contact.js の DOCS）で送る PDF を、最新の営業資料の正本（numbers-dash/sales.json）に合わせる（2026-12-20）。

使い方：
  python3 scripts/sales_dl_follow.py          # 正本と違う PDF を差し替える（書く）
  python3 scripts/sales_dl_follow.py --check  # すべて正本と同じなら 0、違う物があれば 1（書かない）

- 正本は numbers-dash/sales.json の items（製品ごとに1本。file が PDF の置き場）。差し替えは put_doc.py --kind 最新の営業資料 か、sales.json を直して put_sales.py。
- ここで持つのは techworker.co.jp から配る分だけ（TARGETS）。URL は替えない。ヒンバンAI は sokumitsu-site の src/docs_follow.sh が
  hinban.techworker.co.jp/dl/ を同じ形で追従させている。ホリダシAI は HP の資料請求に無い。
- 手を入れずに追従させる仕組みは scripts/sales_dl_follow.sh（mini の Orca の定期実行が15分おきに流す）。
"""
import hashlib
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
MANIFEST = pathlib.Path(os.environ.get("SALES_MANIFEST", "~/Projects/numbers-dash/sales.json")).expanduser()
# sales.json の id → このリポジトリの置き場（公開の URL は https://techworker.co.jp/<置き場>）
TARGETS = {
    "gyomuzu": "assets/companymap/resources/gyomuzu-ai-proposal.pdf",
    "kenshu": "dl/kenshu/TechWorker_Kenshu_Guide.pdf",
    "copilot": "dl/copilot/TechWorker_Copilot_Guide.pdf",
}


def sha256(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def pages(p):
    out = subprocess.run(["pdfinfo", str(p)], check=True, capture_output=True, text=True).stdout
    return int(re.search(r"^Pages:\s+(\d+)", out, re.M).group(1))


def main():
    check = "--check" in sys.argv
    items = {x["id"]: x for x in json.loads(MANIFEST.read_text(encoding="utf-8"))["items"]}
    differ = []
    for did, rel in TARGETS.items():
        if did not in items:
            raise SystemExit(f"sales.json に id {did} が無い（{MANIFEST}）")
        src = pathlib.Path(items[did]["file"]).expanduser()
        if not src.is_file():
            raise SystemExit(f"正本の PDF が無い：{did} {src}")
        if src.suffix.lower() != ".pdf":
            raise SystemExit(f"正本が PDF でない：{did} {src}")
        dst = ROOT / rel
        digest = sha256(src)
        same = dst.is_file() and sha256(dst) == digest
        print(f"{'同じ' if same else '違う'} {did} {pages(src)}枚 {digest[:12]} {items[did]['date']} 版 → {rel}")
        if not same:
            differ.append((did, src, dst))
    if check:
        sys.exit(1 if differ else 0)
    for did, src, dst in differ:
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)
        print(f"差し替えた：{did} → {dst.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
