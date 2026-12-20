// /dl/copilot/TechWorker_Copilot_Guide.pdf：Copilot定着支援LP（/copilot）で資料請求の後に渡す PDF（2026-12-20）。
// 手元に写しを持たず、numbers の「最新の営業資料」の id copilot（正本は numbers-dash/sales.json）を R2 の実体からそのまま返す。
// 一覧は KV（numbers-dash の key sales、binding SALES_INDEX）、実体は R2（numbers-send、binding SALES_FILES）の sales/copilot/ だけ読む。
// 引けなければ 503 で止める（古い版を黙って出さない）。kenshu-site の worker.js の guide() と同じ型。
const KEY = /^sales\/copilot\/[0-9a-f]{16}\.pdf$/;   // R2 の numbers-send には先方ごとの送る物もある。この形の key のほかは読まない

const fail = (why) => new Response(`Copilot定着支援の資料を引けませんでした（${why}）`, {
  status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'X-Robots-Tag': 'noindex' },
});

export async function onRequest({ request, env }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  if (!env.SALES_INDEX || !env.SALES_FILES) return fail('KV・R2 の binding が無い');
  const raw = await env.SALES_INDEX.get('sales');
  const it = raw && JSON.parse(raw).items.find((x) => x.id === 'copilot');
  if (!it || !KEY.test(it.key)) return fail('numbers の一覧に copilot が無い');
  const obj = await env.SALES_FILES.get(it.key, { range: request.headers, onlyIf: request.headers });
  if (obj === null) return fail('R2 に実体が無い');
  const h = new Headers({ 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="TechWorker_Copilot_Guide.pdf"', 'cache-control': 'public, max-age=300', 'accept-ranges': 'bytes', 'X-Robots-Tag': 'noindex' });
  h.set('etag', obj.httpEtag);
  if (!('body' in obj)) return new Response(null, { status: 304, headers: h });   // onlyIf（If-None-Match など）に合わなかった
  let status = 200;
  if (obj.range && request.headers.has('range')) {
    const off = obj.range.offset ?? obj.size - obj.range.suffix;
    const len = obj.range.length ?? obj.size - off;
    h.set('content-range', `bytes ${off}-${off + len - 1}/${obj.size}`);
    status = 206;
  }
  return new Response(request.method === 'HEAD' ? null : obj.body, { status, headers: h });
}
