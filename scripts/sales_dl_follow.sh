#!/bin/zsh
# HP の資料請求で送る PDF（ギョウムズAI・研修・Copilot 定着支援）を、最新の営業資料の正本（numbers-dash/sales.json）に追従させる（2026-12-20）。
#   mini の Orca の定期実行「HP の資料請求：営業資料の差し替えを取り込む」（15分おき）の前さばき（precheck）が動かす。前さばきは必ず 1 で終わるので AI は動かない。
#   launchd にしないのは、launchd から動く python は macOS の決まりで ~/Downloads を読めないため（sokumitsu-site の src/docs_follow.sh と同じ理由）。
#   正本と違う PDF があれば、作業用の写しで差し替えて master に push する。push で GitHub Actions が本番に出す。同じなら何もしない。
#   止まった時（正本が無い・push できない）と取り込めた時は AI基盤に知らせる。
# 手で動かす： zsh scripts/sales_dl_follow.sh
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
MAIN="$HOME/Projects/techworker-hp"
WT="$HOME/Projects/techworker-hp-wt-sales-follow"
LOCK="$HOME/Library/Logs/techworker/hp-sales-dl.lock"
NOTIFY="$HOME/scripts/notify-ai-kiban.sh"

mkdir -p "${LOCK:h}"
mkdir "$LOCK" 2>/dev/null || { echo "$(date '+%F %T') 前の回が動いているので終える"; exit 0; }
trap 'rm -rf "$LOCK"' EXIT

fail() {
  echo "$(date '+%F %T') 失敗：$1" >&2
  bash "$NOTIFY" 'HP の資料請求：営業資料の取り込みが止まった' \
    "HP（techworker.co.jp/contact）の資料請求で送る PDF を、sales.json の正本に合わせられませんでした。理由：$1
資料請求のメールはひとつ前の PDF を送っています。直してから zsh $WT/scripts/sales_dl_follow.sh で取り込み直してください。記録：~/Library/Logs/hp-sales-dl.log" || true
  exit 1
}

[[ -d "$WT" ]] || git -C "$MAIN" worktree add -q --detach "$WT" origin/master || fail "作業用の写し（$WT）を作れない"
cd "$WT"
git fetch -q origin master || fail "GitHub から master を取れない"
git checkout -q --detach --force origin/master

if python3 scripts/sales_dl_follow.py --check >/dev/null 2>"$LOCK/check.err"; then
  echo "$(date '+%F %T') 資料は正本と同じ（変わりなし）"; exit 0
fi
[[ -s "$LOCK/check.err" ]] && fail "点検で止まった：$(tail -c 400 "$LOCK/check.err")"
# 書き出しの途中で起きた時のため、正本の大きさが落ち着くまで待つ
sleep 30
out=$(python3 scripts/sales_dl_follow.py 2>&1) || fail "差し替えで止まった：${out: -400}"
stray=$(git status --porcelain | grep -v -e ' assets/companymap/resources/gyomuzu-ai-proposal.pdf$' -e ' dl/kenshu/' -e ' dl/copilot/' || true)
[[ -z "$stray" ]] || fail "資料の PDF 以外の物まで替わった：${stray:0:400}"
summary=$(print -r -- "$out" | grep -e '^違う' | sed 's/^違う //' | paste -sd '、' -)
git add -A assets/companymap/resources/gyomuzu-ai-proposal.pdf dl/kenshu dl/copilot
git commit -qm "資料請求で送る PDF を営業資料の正本に追従させる（$summary）

scripts/sales_dl_follow.sh が numbers-dash/sales.json の正本の差し替えを見つけて取り込んだ。" || fail "commit できない"
for i in 1 2 3; do
  git push -q origin HEAD:master && break
  [[ $i == 3 ]] && fail "master に push できない"
  git fetch -q origin master && git rebase -q origin/master || fail "master の新しい変更と重なった"
done
echo "$(date '+%F %T') 取り込んだ：$summary"
bash "$NOTIFY" 'HP の資料請求：営業資料の差し替えを取り込んだ' \
  "数分後（GitHub Actions の反映後）から、HP の資料請求のメールは新しい PDF を送ります：$summary
ギョウムズAI の LP・受け取りのページの文（中身の説明）は自動では替わりません。資料の中身が変わったなら、gyoumuzuai.html と gyoumuzuai/download.html の説明も確かめてください。" || true
