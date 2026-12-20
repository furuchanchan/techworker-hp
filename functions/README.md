# functions/（Cloudflare Pages Functions）

## Copilot定着支援LP の資料（/dl/copilot/TechWorker_Copilot_Guide.pdf）

`/copilot` で資料請求を送った後に開く PDF は、リポジトリに写しを持たず、numbers の「最新の営業資料」の id `copilot`（正本は numbers-dash の `sales.json`）を `functions/dl/copilot/TechWorker_Copilot_Guide.pdf.js` が KV（key `sales`）と R2（`numbers-send` の `sales/copilot/`）から読んでそのまま返す。版が替わったら、正本を `put_doc.py --kind 最新の営業資料`（または `sales.json` を直して `put_sales.py`）で差し替えるだけで、本番は5分以内（`cache-control: max-age=300`）に追いつく。このリポジトリの変更も定期実行も要らない。引けない時は 503 を返し、古い版は出さない。binding（`SALES_INDEX`＝KV `0586ed4e40174699a40161aa6efaa245`、`SALES_FILES`＝R2 `numbers-send`）は Pages プロジェクトの設定（production）に置いてあり、消えると 503 になる。画面の文言（枚数・約6MB・活用事例7件）は `assets/copilot/assets/domain-*.js` にあるので、正本の枚数や中身が大きく替わったときは合わせて直す。
