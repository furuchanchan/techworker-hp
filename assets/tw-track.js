// 問い合わせの流入元を記録する。値はこの端末のブラウザの中だけに置き、フォームを送ったときに一緒に送る。
// - 今回の訪問: 最初に開いたページ・参照元・UTM・見たページの順番（sessionStorage）
// - 初めて来たとき: 参照元・入口のページと題名・UTM・日付（localStorage。次の訪問以降も残る）
(function () {
  try {
    var ss = sessionStorage, ls = localStorage;
    if (!ss.getItem('tw_landing')) {
      var q = new URLSearchParams(location.search);
      var here = {
        ref: document.referrer || '',
        landing: location.pathname + (q.get('r') ? '?r=' + q.get('r') : ''),  // r＝打診の本文のリンクに付けた会社ごとの印。問い合わせと打診を結ぶ
        title: document.title,
        utm: ['utm_source', 'utm_medium', 'utm_campaign'].map(function (k) { return q.get(k) || ''; }).join('|'),
        at: new Date().toISOString().slice(0, 10),
      };
      ss.setItem('tw_landing', here.landing);
      ss.setItem('tw_landing_title', here.title);
      ss.setItem('tw_ref', here.ref);
      ss.setItem('tw_utm', here.utm);
      if (!ls.getItem('tw_first')) ls.setItem('tw_first', JSON.stringify(here));
    }
    var p = JSON.parse(ss.getItem('tw_pages') || '[]');
    if (p[p.length - 1] !== location.pathname) { p.push(location.pathname); ss.setItem('tw_pages', JSON.stringify(p.slice(-20))); }
    if (!ss.getItem('tw_counted')) { ls.setItem('tw_visits', parseInt(ls.getItem('tw_visits') || '0', 10) + 1); ss.setItem('tw_counted', '1'); }
  } catch (e) {}
})();

// フォームの送信データに足す値を返す。記録が無ければ空のオブジェクト（サーバー側で「記録なし」になる）
window.twIntent = function () {
  try {
    var ss = sessionStorage, ls = localStorage;
    if (ss.getItem('tw_landing') === null) return {};
    var f = JSON.parse(ls.getItem('tw_first') || 'null');
    var out = {
      intent_referrer: ss.getItem('tw_ref') || '(direct)',
      intent_landing: ss.getItem('tw_landing'),
      intent_landing_title: ss.getItem('tw_landing_title') || '',
      intent_utm: ss.getItem('tw_utm') || '',
      intent_pages: JSON.parse(ss.getItem('tw_pages') || '[]').join(' > '),
      intent_visits: ls.getItem('tw_visits') || '1',
    };
    if (f) {
      out.intent_first_referrer = f.ref || '(direct)';
      out.intent_first_landing = f.landing;
      out.intent_first_title = f.title || '';
      out.intent_first_utm = f.utm || '';
      out.intent_first_at = f.at || '';
    }
    return out;
  } catch (e) { return {}; }
};

// 質問の窓（右下の「AIに質問する」）を全ページに出す。本体は /assets/ask/ask.js。
// 英語のページと、別の窓を載せているソクトウAI のページには出さない
(function () {
  if (/^\/(en|personas|sokutou)(\/|\.|$)/.test(location.pathname)) return;
  var s = document.createElement('script');
  s.src = '/assets/ask/ask.js?v=20261130b';
  s.defer = true;
  document.head.appendChild(s);
})();

// 自動で動かすブラウザ（Playwright など。navigator.webdriver が true）からの申込みの合図は送らない。
// 対象は GA4 の generate_lead と Meta の Lead だけで、ページビューなどほかの計測はそのまま送る。
// 2026-11-02〜11-29 の本体の generate_lead 4件のうち3件は画面 1280x720（Playwright の既定）で、Notion の問い合わせに行が無かった
// （動作確認で /contact の返事を差し替えた送信）。動作確認では、送らなかったことをコンソールの「[tw] skipped」で確かめる
(function () {
  try {
    if (!navigator.webdriver) return;
    var LEAD = { generate_lead: 1, Lead: 1 };
    ['gtag', 'fbq'].forEach(function (name) {
      var orig = window[name];
      if (typeof orig !== 'function') return;
      var guarded = function (cmd, ev) {
        if ((cmd === 'event' || cmd === 'track') && LEAD[ev]) { console.info('[tw] skipped ' + name + ' ' + ev + ' (automated browser)'); return; }
        return orig.apply(this, arguments);
      };
      for (var k in orig) { try { guarded[k] = orig[k]; } catch (e) {} }
      window[name] = guarded;
    });
  } catch (e) {}
})();

// 横にスクロールする表の枠を、キーボードでも動かせるようにする（WCAG 2.1.1）。記事を1本ずつ直さず、ここで全ページに効かせる。
// 枠（div）は role=region と名前を付ける。table そのものが枠のとき（gyoumuzuai/docs のスマホ幅）は表の意味を残すため role は付けない。
(function () {
  function label(el) {
    var t = el.tagName === 'TABLE' ? el : el.querySelector('table');
    var cap = t && t.querySelector('caption');
    var name = cap ? cap.textContent.trim() : '';
    if (!name) {
      for (var p = el; p && !name; p = p.parentElement) {
        for (var s = p.previousElementSibling; s; s = s.previousElementSibling) {
          if (/^H[2-4]$/.test(s.tagName)) { name = s.textContent.trim(); break; }
        }
        if (p.tagName === 'MAIN' || p.tagName === 'ARTICLE') break;
      }
    }
    return (name ? name.slice(0, 40) + 'の' : '') + '表（横にスクロールできます）';
  }
  function run() {
    document.querySelectorAll('.tbl-wrap, .blank-wrap, div.tbl, table').forEach(function (el) {
      if (el.hasAttribute('tabindex')) return;
      if (el.tagName === 'TABLE') {
        var ox = getComputedStyle(el).overflowX;
        if (ox !== 'auto' && ox !== 'scroll') return;
      } else {
        el.setAttribute('role', 'region');
      }
      el.setAttribute('tabindex', '0');
      if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', label(el));
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();
