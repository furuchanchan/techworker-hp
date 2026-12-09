---
title: よくある質問
description: 費用、社内の手間、聞き取りの答えの扱い、業務図の作り方など、ご相談のときによく聞かれることです。
updated: 2026-12-09
---
## 進め方と費用

<div class="qa" markdown="1">
<details markdown="1"><summary>費用はいくらですか。</summary><div markdown="1">
30分のご相談は無料です。料金は、業務選定・検証（1か月）、生成AI構築支援（業務ごと）、定着支援（3か月）、保守・運用（月額）の4つです。生成AI構築支援・定着支援・保守・運用は、業務選定・検証の結果をもとに、個別にお見積りします。席や人数ではいただきません。
</div></details>
<details markdown="1"><summary>社内のご負担はどの程度ですか。</summary><div markdown="1">
業務選定・検証では、質問票に1時間、確認会に2時間の計3時間以内です。新しく資料を作っていただく必要はありません。動き始めてからは、月1回の実例の共有と、30分の報告会をお願いします。
</div></details>
<details markdown="1"><summary>どのAIで動きますか。</summary><div markdown="1">
御社が契約中の Microsoft 365・Google Workspace などの上に作ります。AIの利用料は御社のご契約のままです。
</div></details>
<details markdown="1"><summary>AIが間違えたらどうなりますか。</summary><div markdown="1">
止める条件に当たる件は人に回します。毎月の検証で基準を下回った工程は、人の作業に戻して直します。
</div></details>
<details markdown="1"><summary>業務選定・検証だけで終えることはできますか。</summary><div markdown="1">
できます。お渡しした業務図・優先順位表・効果の試算は、御社のものです。
</div></details>
<details markdown="1"><summary>秘密保持契約は、どちらのひな形を使いますか。</summary><div markdown="1">
当社のひな形をお送りします。御社のひな形でも構いません。
</div></details>
<details markdown="1"><summary>やめるときは、どうなりますか。</summary><div markdown="1">
業務図・AIエージェント・記録は、すべて御社のものです。当社側のデータは30日で削除します。
</div></details>
<details markdown="1"><summary>どなたに、どれくらいお時間をいただきますか。</summary><div markdown="1">
窓口の方1名と、その業務の担当者・ベテランの方です。質問票に1時間ほど、確認会に2時間です。報告会には、導入を決める方に出ていただきます。詳しくは[業務選定・検証の1か月](/gyoumuzuai/docs/first-month)をご覧ください。
</div></details>
<details markdown="1"><summary>資料がなくても始められますか。</summary><div markdown="1">
はい。手順書やExcelがあれば使いますが、なくてもお話から業務図を作れます。
</div></details>
<details markdown="1"><summary>どんな業務が向いていますか。</summary><div markdown="1">
「〇〇さんに聞かないと決まらない」仕事です。たとえば、返金・値引きの判断、月次の数字がずれた理由の説明、納期が短い注文の受け方などです。合わない使い方は[向いていない使い方](/gyoumuzuai/docs/not-fit)にまとめています。
</div></details>
</div>

## 聞き取りと情報の扱い

<div class="qa" markdown="1">
<details markdown="1"><summary>だれがどう答えたか、会社に分かりますか。</summary><div markdown="1">
名前・連絡先は聞かず、お客さまの画面にも回答者の名前は出しません。最初の質問で役割を選んでもらいます。業務図には、根拠として、回答者の名前を付けない答えの一文と「何人中何人がこう答えたか」を示します。同じ役割の方が5人未満のときは、役割も伏せます。答えの本文に出てくる人名などは、自動では伏せません。答えの中身から推測できてしまうこともあるため、「完全な匿名」とはお伝えしていません。

Teams・Google Meet の会議の中で聞いた答えから作った提案では、会議の回の日時をお客さまの画面に出しません。会議は1対1で、日時からだれの答えか分かるためです。日時を見るのは、聞き取りを運用するTechWorkerの担当者だけです。詳しくは[提案の根拠に出るもの](/gyoumuzuai/docs/security#提案の根拠に出るもの)をご覧ください。
</div></details>
<details markdown="1"><summary>聞き取りの録音は残りますか。</summary><div markdown="1">
弊社には残りません。答える方の声は文字にするために Cloudflare へ送ります。既定の声で会話する形では、聞き手の OpenAI にも送ります。OpenAI 側には、不正利用の発見などのため最長30日残ることがあります。弊社に残るのは、答える方が画面で確かめて送った文だけです。答えの保管の期間は、ご契約で決めます。答える方の最初の画面にも、そのことを示しています。
</div></details>
<details markdown="1"><summary>Teams や Google Meet の会議の中で聞くとき、会議の録画は残りますか。</summary><div markdown="1">
残りません。会議の中で聞くときは、Recall.ai の会議の Bot が「ギョウムズAI（聞き手）」の名前で会議に入ります。会社の外の参加者なので、Bot を入れるかは会議の主催者が決め、参加者の一覧にも名前が出ます。会議の声と共有された画面の映像は、Recall の東京の領域の Bot が受け、その場でギョウムズAIへ渡します。弊社は Recall の Bot を、録画と録音を残さない設定で呼んでいます。Recall 側に残るのは、会議の URL と Bot の設定（Bot が会議を出てから2週間）と、弊社が付けた番号（個人の情報は含みません）です。詳しくは[データの取り扱い](/gyoumuzuai/docs/security#会議の中で聞くとき)をご覧ください。
</div></details>
<details markdown="1"><summary>業務の情報が、AIの学習に使われませんか。</summary><div markdown="1">
使っているAIの提供会社（Anthropic、Cloudflare）は、法人向けの規約で、送った内容をAIの学習に使わないとしています。聞き取りの聞き手に使う OpenAI も、API に送った内容を既定では学習に使わないとしています。構築したAIエージェントが動く場所は御社が契約中のAI環境で、その取り扱いは御社の契約によります。弊社がサービスの改善に使うのは、会社名・数値・判断の中身を除いた質問の形と工程の骨組みだけです。詳しくは[データの取り扱い](/gyoumuzuai/docs/security)をご覧ください。
</div></details>
<details markdown="1"><summary>社員のパソコンに、何か入れる必要がありますか。</summary><div markdown="1">
ありません。答える方も、業務図を見る方も、ブラウザだけで使えます。
</div></details>
<details markdown="1"><summary>SSOや、日本国内だけでの保存に対応していますか。</summary><div markdown="1">
いまは対応していません。必要なときは個別にご相談ください。[機能と提供状況](/gyoumuzuai/docs/status)に、いまの提供範囲をまとめています。
</div></details>
</div>

## 業務図

<div class="qa" markdown="1">
<details markdown="1"><summary>どのくらい細かく図にしますか。</summary><div markdown="1">
1つの作業が、1人で1回に終わる作業になるまで分けます。作業が10個を超えるときは、業務を2枚に分けます。
</div></details>
<details markdown="1"><summary>手順書と、担当者の説明が違うときは。</summary><div markdown="1">
どちらかに決めず、どの条件で違うのかを分けて、責任者に確かめます。違いは「人による違い」として図に残します。
</div></details>
<details markdown="1"><summary>業務図は、一度作ったら終わりですか。</summary><div markdown="1">
やり方が変わったら、新しい版を作ります。AIを入れた後の図も、前の版と並べて残します。動き始めてからは、運用担当が毎月の検証とあわせて図を直します。
</div></details>
<details markdown="1"><summary>自社で業務図を描くこともできますか。</summary><div markdown="1">
描けます。ギョウムズAIをお使いの場合は、お預かりした資料からAIが下書きし、確認会で一緒に仕上げます。
</div></details>
</div>
