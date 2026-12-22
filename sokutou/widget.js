/* ソクトウAI：商品ページに載せる質問窓口。
   載せ方： <script src="https://techworker.co.jp/sokutou/widget.js" data-ledger="demo" data-product="VFA-007" async></script>
   data-mount="#id" を付けると、その要素の中に開いたまま置く（付けなければ右下に出る）。 */
(function () {
  'use strict';
  var tag = document.currentScript;
  if (!tag) return;
  var base = new URL(tag.src, location.href).origin;
  var cfg = {
    ledger: tag.dataset.ledger || 'demo',
    product: tag.dataset.product || '',
    mount: tag.dataset.mount || '',
    api: tag.dataset.api || base + '/api/sokutou',
  };

  var CSS = [
    ':host{all:initial;font-family:inherit;color:#0B0B0C;font-size:14px;line-height:1.7;-webkit-text-size-adjust:100%}',
    '*,*:before,*:after{box-sizing:border-box}',
    'button,input,textarea{font:inherit;color:inherit}',
    'button{cursor:pointer;background:none;border:0;padding:0;text-align:left}',
    ':focus-visible{outline:2px solid #0B0B0C;outline-offset:2px}',
    '.float{position:fixed;right:20px;bottom:20px;z-index:2147483000}',
    '.launch{display:flex;align-items:center;gap:10px;background:#fff;border:1px solid #C9C9CF;border-radius:10px;padding:12px 16px;box-shadow:0 6px 20px rgba(0,0,0,.12);font-weight:700;font-size:14px}',
    '.launch small{display:block;font-weight:500;font-size:11.5px;color:#5E5E66}',
    '.ai{display:inline-block;font-size:10.5px;font-weight:700;line-height:1;border:1px solid #0B0B0C;border-radius:3px;padding:3px 4px;letter-spacing:.04em}',
    '.panel{display:flex;flex-direction:column;background:#fff;border:1px solid #C9C9CF;border-radius:12px;overflow:hidden}',
    '.float .panel{width:420px;max-width:calc(100vw - 24px);height:min(640px,calc(100vh - 40px));box-shadow:0 10px 32px rgba(0,0,0,.16)}',
    '.inline .panel{width:100%;height:100%;border:0;border-radius:0}',
    '.head{display:flex;align-items:flex-start;gap:10px;padding:14px 16px;border-bottom:1px solid #E6E6EA}',
    '.head b{display:block;font-size:14.5px;line-height:1.4}',
    '.head span.s{display:block;font-size:12px;color:#5E5E66;line-height:1.5;margin-top:2px}',
    '.head .x{margin-left:auto;width:32px;height:32px;display:grid;place-items:center;border-radius:6px;font-size:18px;line-height:1;color:#5E5E66}',
    '.head .x:hover{background:#F2F2F4}',
    '.body{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:16px;overscroll-behavior:contain}',
    '.intro p{margin:0 0 10px;font-size:13.5px;color:#3A3A40}',
    '.st{display:block;width:100%;border:1px solid #D9D9DE;border-radius:8px;padding:10px 12px;font-size:13.5px;font-weight:500;line-height:1.5;margin-top:8px}',
    '.st:hover{border-color:#0B0B0C}',
    '.q{align-self:flex-end;max-width:88%;background:#F2F2F4;border-radius:10px;padding:9px 12px;font-size:13.5px;white-space:pre-wrap;overflow-wrap:anywhere}',
    '.a{display:flex;flex-direction:column;gap:10px}',
    '.meta{display:flex;align-items:center;gap:8px;font-size:11.5px;color:#5E5E66}',
    '.ans{margin:0;font-size:14.5px;font-weight:500;overflow-wrap:anywhere}',
    '.fit{list-style:none;margin:0;padding:0;border-top:1px solid #E6E6EA}',
    '.fit li{display:grid;grid-template-columns:auto auto 1fr;gap:4px 10px;padding:8px 0;border-bottom:1px solid #E6E6EA;font-size:13px;align-items:baseline}',
    '.fit .id{font-weight:700;white-space:nowrap}',
    '.fit .j{font-weight:700;white-space:nowrap}',
    '.fit .ng{color:#B42318}',
    '.fit .r{color:#3A3A40}',
    '.tbl{border:1px solid #D9D9DE;border-radius:8px;overflow-x:auto}',
    'table{border-collapse:collapse;width:100%;font-size:12.5px;line-height:1.55}',
    'th,td{padding:8px 10px;text-align:left;vertical-align:top;border-bottom:1px solid #E6E6EA}',
    'tr:last-child th,tr:last-child td{border-bottom:0}',
    'thead th{background:#FAFAFB;font-weight:700}',
    'thead th b{display:block;font-size:13px;white-space:nowrap}',
    'thead th small{display:block;font-weight:500;font-size:11px;color:#5E5E66}',
    'tbody th{font-weight:500;color:#5E5E66;width:6.2em;min-width:6.2em}',
    'tbody th i{display:block;font-style:normal;font-size:10.5px;font-weight:700;color:#0B0B0C}',
    'td{color:#3A3A40;overflow-wrap:anywhere}',
    'tr.d td{color:#0B0B0C;font-weight:700}',
    '.src{margin:0;font-size:11.5px;color:#5E5E66}',
    '.acts{display:flex;flex-wrap:wrap;gap:8px}',
    '.btn{border:1.5px solid #0B0B0C;border-radius:8px;padding:9px 14px;font-size:13.5px;font-weight:700;text-align:center}',
    '.btn:hover{background:#F2F2F4}',
    '.btn[disabled]{opacity:.45;cursor:default}',
    '.wait{font-size:13px;color:#5E5E66}',
    '.wait i{display:inline-block;width:1.2em;text-align:left;font-style:normal}',
    '.err{border:1px solid #D9D9DE;border-radius:8px;padding:10px 12px;font-size:13px}',
    '.err b{display:block}',
    'form{border:1px solid #D9D9DE;border-radius:10px;padding:14px;display:flex;flex-direction:column;gap:12px}',
    'form h3{margin:0;font-size:14px}',
    'label{display:block;font-size:12.5px;font-weight:700}',
    'label input,label textarea{display:block;width:100%;margin-top:4px;border:1px solid #C9C9CF;border-radius:6px;padding:8px 10px;font-size:16px;font-weight:500;background:#fff}',
    'label textarea{min-height:64px;resize:vertical;line-height:1.6}',
    'label em{display:block;font-style:normal;font-weight:500;font-size:12px;color:#B42318;margin-top:3px}',
    '.ck{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:13px;font-weight:500}',
    '.ck label{display:flex;align-items:center;gap:6px;font-weight:500;font-size:13px}',
    '.ck input{width:auto;margin:0}',
    '.done{border:1px solid #D9D9DE;border-radius:10px;padding:14px;font-size:13px}',
    '.done b{display:block;font-size:14px;margin-bottom:4px}',
    '.done dl{margin:10px 0 0;display:grid;grid-template-columns:5.5em 1fr;gap:4px 10px;font-size:12.5px}',
    '.done dt{color:#5E5E66}.done dd{margin:0;overflow-wrap:anywhere;white-space:pre-wrap}',
    '.foot{border-top:1px solid #E6E6EA;padding:10px 12px}',
    '.send{display:flex;gap:8px;align-items:flex-end}',
    '.send textarea{flex:1;border:1px solid #C9C9CF;border-radius:8px;padding:9px 12px;font-size:16px;line-height:1.5;resize:none;height:42px;max-height:96px;background:#fff}',
    '.send .btn{height:42px;white-space:nowrap}',
    '.note{margin:6px 2px 0;font-size:11px;color:#5E5E66;line-height:1.5}',
    '@media (max-width:520px){.float{right:12px;left:12px;bottom:12px}.float .panel{width:100%;max-width:none;height:min(78vh,640px)}.float .launch{width:100%}}',
    '@media (prefers-reduced-motion:no-preference){.wait i{animation:dots 1.2s steps(4,end) infinite}}',
    '@keyframes dots{0%{clip-path:inset(0 100% 0 0)}100%{clip-path:inset(0 -10% 0 0)}}',
  ].join('');

  var JUDGE = { ok: '使えます', ng: '使えません', check: '要確認' };
  var ERR = {
    rate_limited: ['本日の質問の受付が上限に達しました。', '明日もう一度お試しいただくか、下のボタンから担当者へお問い合わせください。'],
    not_configured: ['AI の回答が準備中です。', '下のボタンから担当者へお問い合わせください。'],
    max_tokens: ['答えが長くなり、途中で止まりました。', '質問を1つに絞ってもう一度送るか、下のボタンから担当者へお問い合わせください。'],
    net: ['通信できませんでした。', '電波の状態を確かめて、もう一度送ってください。入力した質問は残っています。'],
    other: ['AI が答えを作れませんでした。', '少し待ってもう一度送るか、下のボタンから担当者へお問い合わせください。'],
  };

  function el(name, attrs, kids) {
    var n = document.createElement(name);
    for (var k in attrs || {}) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function track(name, params) { try { if (window.gtag) window.gtag('event', name, params || {}); } catch (e) {} }

  var host = el('div', { 'data-sokutou': '' });
  var root = host.attachShadow({ mode: 'open' });
  root.appendChild(el('style', { text: CSS }));
  var inline = false, mountEl = null;
  if (cfg.mount) { mountEl = document.querySelector(cfg.mount); inline = !!mountEl; }
  var wrap = el('div', { class: inline ? 'inline' : 'float' });
  root.appendChild(wrap);
  if (inline) { host.style.cssText = 'display:block;height:100%'; wrap.style.height = '100%'; mountEl.appendChild(host); }
  else document.body.appendChild(host);

  var ledger = null, history = [], busy = false, body, input, sendBtn, panel, launch;

  function scrollTo(node) { requestAnimationFrame(function () { body.scrollTop = Math.max(0, node.offsetTop - body.offsetTop - 8); }); }

  function build() {
    var maker = ledger ? ledger.maker : '';
    launch = el('button', { class: 'launch', type: 'button', 'aria-haspopup': 'dialog', onclick: open }, [
      el('span', { class: 'ai', text: 'AI' }),
      el('span', {}, ['この商品について質問する', el('small', { text: '後継品・違い・使える条件に、商品台帳から答えます' })]),
    ]);
    body = el('div', { class: 'body', role: 'log', 'aria-live': 'polite' });
    input = el('textarea', { rows: '1', maxlength: '200', placeholder: '例：後継品は？ 取付穴は同じ？', 'aria-label': '質問を入力', onkeydown: function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); ask(input.value); }
    } });
    sendBtn = el('button', { class: 'btn', type: 'button', text: '送る', onclick: function () { ask(input.value); } });
    panel = el('section', { class: 'panel', role: inline ? 'region' : 'dialog', 'aria-label': 'この商品についての質問' }, [
      el('div', { class: 'head' }, [
        el('div', {}, [el('b', { text: 'この商品について質問' }), el('span', { class: 's', text: (maker ? maker + 'の' : '') + '商品台帳にある内容に、AIが答えます' })]),
        inline ? null : el('button', { class: 'x', type: 'button', 'aria-label': '閉じる', text: '×', onclick: close }),
      ]),
      body,
      el('div', { class: 'foot' }, [
        el('div', { class: 'send' }, [input, sendBtn]),
        ledger && ledger.demo ? el('p', { class: 'note', text: ledger.notice }) : null,
      ]),
    ]);
    var starters = (ledger && ledger.starters && ledger.starters[cfg.product]) || [];
    body.appendChild(el('div', { class: 'intro' }, [
      el('p', { text: 'カタログと仕様表に書かれている内容からお答えし、比べる表をお出しします。' }),
    ].concat(starters.map(function (s) { return el('button', { class: 'st', type: 'button', text: s, onclick: function () { ask(s); } }); }))));
    if (inline) wrap.appendChild(panel); else wrap.appendChild(launch);
  }

  function open() { wrap.replaceChildren(panel); input.focus(); track('sokutou_open', { product: cfg.product }); }
  function close() { wrap.replaceChildren(launch); launch.focus(); }

  function table(t) {
    var head = el('tr', {}, [el('th', {})].concat(t.cols.map(function (c) {
      return el('th', { scope: 'col' }, [el('b', { text: c.id }), el('small', { text: 'カタログ p.' + c.page + (c.current ? '・いま見ている品' : '') })]);
    })));
    var rows = t.rows.map(function (r) {
      return el('tr', { class: r.diff ? 'd' : null }, [el('th', { scope: 'row' }, [r.label, r.diff ? el('i', { text: '違いあり' }) : null])].concat(r.vals.map(function (v) { return el('td', { text: v }); })));
    });
    return el('div', { class: 'tbl' }, [el('table', {}, [el('thead', {}, [head]), el('tbody', {}, rows)])]);
  }

  function render(r, question) {
    var a = el('div', { class: 'a' });
    a.appendChild(el('div', { class: 'meta' }, [el('span', { class: 'ai', text: 'AI' }), el('span', { text: r.unknown ? '台帳に記載がありません' : 'AIの回答・数字と品番は台帳と照合済み' })]));
    a.appendChild(el('p', { class: 'ans', text: r.answer }));
    if (r.fit.length) a.appendChild(el('ul', { class: 'fit' }, r.fit.map(function (f) {
      return el('li', {}, [el('span', { class: 'id', text: f.id }), el('span', { class: 'j ' + f.judge, text: JUDGE[f.judge] }), el('span', { class: 'r', text: f.reason })]);
    })));
    if (r.table.cols.length) {
      a.appendChild(table(r.table));
      a.appendChild(el('p', { class: 'src', text: '表の値の出どころ：' + r.source.maker + '「' + r.source.title + '」' }));
    }
    var acts = el('div', { class: 'acts' }, [el('button', { class: 'btn', type: 'button', text: r.unknown ? '担当者に確認を依頼する' : 'この条件で見積を依頼する', onclick: function () { quote(r, question, a, acts); } })]);
    a.appendChild(acts);
    return a;
  }

  function ask(text) {
    text = (text || '').trim();
    if (!text || busy) return;
    busy = true; sendBtn.disabled = true; input.value = '';
    var intro = body.querySelector('.intro'); if (intro) intro.remove();
    var q = el('div', { class: 'q', text: text });
    var wait = el('div', { class: 'wait' }, ['台帳を確認しています', el('i', { text: '…' })]);
    body.appendChild(q); body.appendChild(wait); scrollTo(q);
    history.push({ role: 'user', text: text });
    track('sokutou_ask', { product: cfg.product });
    fetch(cfg.api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ledger: cfg.ledger, product: cfg.product, messages: history.slice(-6) }) })
      .then(function (res) { return res.json().catch(function () { return { ok: false }; }); }, function () { return { ok: false, reason: 'net' }; })
      .then(function (r) {
        wait.remove();
        if (!r.ok) {
          history.pop(); input.value = text;
          var m = ERR[r.reason] || ERR.other;
          var box = el('div', { class: 'err', role: 'alert' }, [el('b', { text: m[0] }), m[1]]);
          body.appendChild(box);
          if (r.reason !== 'net') box.appendChild(el('div', { class: 'acts', style: 'margin-top:10px' }, [el('button', { class: 'btn', type: 'button', text: '担当者に問い合わせる', onclick: function () { quote({ table: { cols: [] }, conditions: '', unknown: true }, text, box, box.lastChild); } })]));
          return;
        }
        history.push({ role: 'assistant', text: r.answer });
        body.appendChild(render(r, text));
      })
      .then(function () { busy = false; sendBtn.disabled = false; });
  }

  function field(label, name, attrs, hint) {
    var input = el(attrs && attrs.rows ? 'textarea' : 'input', Object.assign({ name: name }, attrs || {}));
    var err = el('em', { hidden: '' });
    var l = el('label', {}, [label, input, err]);
    function check() { var bad = !input.value.trim() && input.required; err.hidden = !bad; err.textContent = bad ? hint : ''; return !bad; }
    input.addEventListener('blur', check);
    return { l: l, input: input, check: check };
  }

  function quote(r, question, anchor, acts) {
    acts.remove();
    var ids = r.table.cols.map(function (c) { return c.id; });
    if (!ids.length && cfg.product) ids = [cfg.product];
    var picks = ids.map(function (id) { return el('input', { type: 'checkbox', value: id, checked: '' }); });
    var cond = field('条件・ご質問（担当者にそのまま届きます）', 'cond', { rows: '3' });
    cond.input.value = (r.conditions ? r.conditions + '\n' : '') + '質問：' + question;
    var qty = field('数量', 'qty', { inputmode: 'numeric', autocomplete: 'off' });
    var co = field('会社名', 'company', { required: '', autocomplete: 'organization' }, '会社名を入力してください。');
    var nm = field('お名前', 'name', { required: '', autocomplete: 'name' }, 'お名前を入力してください。');
    var ml = field('メールアドレス', 'email', { required: '', type: 'email', autocomplete: 'email' }, '見積の返信先のメールアドレスを入力してください。');
    var form = el('form', { novalidate: '', onsubmit: function (e) {
      e.preventDefault();
      var ok = [co, nm, ml].map(function (f) { return f.check(); }).every(Boolean);
      if (!ok) return;
      var payload = { 品番: picks.filter(function (p) { return p.checked; }).map(function (p) { return p.value; }).join('、') || '（指定なし）', 条件: cond.input.value.trim(), 数量: qty.input.value.trim() || '（未記入）', 会社名: co.input.value.trim(), お名前: nm.input.value.trim(), メール: ml.input.value.trim(), 商品ページ: location.href };
      track('sokutou_quote', { product: cfg.product });
      var demo = !ledger || ledger.demo;
      var dl = el('dl');
      Object.keys(payload).forEach(function (k) { dl.appendChild(el('dt', { text: k })); dl.appendChild(el('dd', { text: payload[k] })); });
      var done = el('div', { class: 'done', role: 'status' }, [
        el('b', { text: demo ? '見本のため、送信していません。' : '見積の依頼を送りました。' }),
        demo ? '実際の導入では、下の内容が御社の見積フォーム・メール・顧客管理に届きます。' : '担当者からメールでご連絡します。', dl,
      ]);
      form.replaceWith(done);
    } }, [
      el('h3', { text: '見積の依頼' }),
      ids.length ? el('div', {}, [el('label', { text: '品番' }), el('div', { class: 'ck' }, ids.map(function (id, i) { return el('label', {}, [picks[i], id]); }))]) : null,
      cond.l, qty.l, co.l, nm.l, ml.l,
      el('button', { class: 'btn', type: 'submit', text: '見積を依頼する' }),
    ]);
    anchor.appendChild(form);
    scrollTo(form);
    track('sokutou_quote_open', { product: cfg.product });
  }

  fetch(base + '/sokutou/ledger/' + encodeURIComponent(cfg.ledger) + '.json')
    .then(function (r) { return r.ok ? r.json() : null; }, function () { return null; })
    .then(function (d) {
      ledger = d; build();
      if (!tag.dataset.seed) return;
      // 最初から出しておく答え（同じ仕組みで作って保存した物）。開くたびに AI を呼ばない
      fetch(new URL(tag.dataset.seed, base)).then(function (r) { return r.ok ? r.json() : null; }, function () { return null; }).then(function (s) {
        if (!s || history.length) return;
        var intro = body.querySelector('.intro'), rest = intro ? Array.prototype.slice.call(intro.querySelectorAll('.st')).filter(function (b) { return b.textContent !== s.question; }) : [];
        if (intro) intro.remove();
        history.push({ role: 'user', text: s.question }, { role: 'assistant', text: s.response.answer });
        body.appendChild(el('div', { class: 'q', text: s.question }));
        body.appendChild(render(s.response, s.question));
        if (rest.length) body.appendChild(el('div', { class: 'intro' }, [el('p', { text: 'ほかの質問の例', style: 'margin:0' })].concat(rest)));
      });
    });
})();
