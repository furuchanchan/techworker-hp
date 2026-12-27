// 質問の窓：全ページの右下の「AIに質問する」（2026-11-30、本人「これ、会社の全ページに導入してほしい」。元は hinban.techworker.co.jp の窓）。
// 入口（右下）→ 開くと、左に答えのスライド（要点と絵→根拠の箇所→次の一歩）・右に会話。答えは /api/ask が、
// このサイトの本文（/ask/knowledge.json、scripts/build_ask.py が反映のたびに書き出す）だけを根拠に返す。記事のページでは、その記事の本文も読んで答える。
// 読み込むのは assets/tw-track.js（全ページ共通）。お問い合わせのページには入口を出さない（窓から送った質問を相談欄に入れるだけ）。
// 製品のサイト（電材卸向けのヒンバンAI・ウケツギAI・研修。2026-11-30〜）も、この1本を読み込んで使う。製品の名前・質問の例・勧める入口は、
// 各サイトが先に読み込む /ask/conf.js（window.TW_ASK。各サイトの src/ask_build.py が書き出す）で渡す。無い項目は、このサイトの決まりのまま。
// 答える関数とこの窓の見た目は、このファイルを読み込んだ元（techworker.co.jp）の物を使う。
(function () {
  var C = window.TW_ASK || {};
  // 読み込み元。ほかのサイトから読まれたときは、関数と見た目の定義をこのサイトから取る
  var HOME = '';
  try { var from = new URL(document.currentScript.src).origin; if (from !== location.origin) HOME = from; } catch (e) {}
  function start() {
    var PREFILL = 'tw_ask', path = location.pathname;
    var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    var isJuchu = path.indexOf('/media/juchu') === 0;
    var NAME = C.name || (isJuchu ? '受注AI・ヒンバンAI' : 'TechWorker'), CONTACT = C.contact || (isJuchu ? 'https://hinban.techworker.co.jp/' : '/contact');
    // 窓から「担当者に送る」を押した人：お問い合わせの相談欄に、聞いたことを入れておく（本人が見て直せる）
    try {
      var kept = sessionStorage.getItem(PREFILL);
      var ta = kept && path.indexOf(CONTACT.split(/[?#]/)[0].replace(/\/$/, '')) === 0 && document.querySelector('form textarea[name=message]');
      if (ta && !ta.value) { ta.value = kept; sessionStorage.removeItem(PREFILL); }
    } catch (e) {}

    if (new RegExp(C.hide || '^/(contact|404)').test(path) || document.querySelector('.aq-launch')) return;
    if (!window.HTMLDialogElement || !window.fetch) return;

    var css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = HOME + '/assets/ask/ask.css?v=20261227b';
    document.head.appendChild(css);

    // 記事・事例・お知らせ・資料の1ページ（一覧のページは除く）では、そのページのことを聞けるようにする
    var onPage = new RegExp(C.onPage || '^/(media|news|agent-cases|library|gyoumuzuai/docs)/[^/]+').test(path);
    var SAMPLES = C.samples ? C.samples.slice() : [
      ['サービスについて', ['どんなサービスがありますか。', 'ギョウムズAIは、何をしてくれますか。', 'Copilot の活用・定着支援では、何をしますか。']],
      ['実績と会社', ['どんな会社を支援してきましたか。', '研修は、どこで申し込めますか。']],
      ['相談の進め方', ['無料相談では、何を話せますか。', '問い合わせると、いつ返信が来ますか。']]
    ];
    if (onPage) SAMPLES.unshift(['このページについて', ['このページの要点を3つで教えてください。', C.samples ? 'このページは、' + NAME + 'とどう関係しますか。' : 'このページに関係するサービスはありますか。']]);
    var LEAD = onPage ? 'このページや ' + esc(NAME) + ' について、<br>AIに質問できます' : esc(NAME) + ' について、<br>わからないことを質問できます';
    var EXAMPLE = onPage ? '例：このページの要点を教えてください' : C.example || '例：どんなサービスがありますか';
    var CTA = C.cta || {
      contact: ['/contact', '無料相談を申し込む'],
      library: ['/library/', '資料を受け取る（無料）'],
      assess: ['/ai-assessment', 'かんたん診断を受ける（約1分）']
    };
    var NONE = ['ほかに確かめたいことは、担当者へ', '聞いたことを相談欄に入れて、お問い合わせへ進めます。'];
    var NEXT = C.next || {
      contact: ['御社の状況に合わせて、お答えします', 'オンライン30分・無料の相談で、御社のAI活用の状況をうかがい、進め方と費用感をお伝えします。'],
      library: ['社内で回覧できる資料があります', '生成AI活用事例集などの資料を、無料でお渡ししています。'],
      assess: ['御社の現在地が、約1分でわかります', '6つの質問に答えると、生成AI活用のレベルと次の一手がその場で表示されます。']
    };
    var MARK = '<svg class="aq-mk" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 5.5h16v10.5h-8.2L7.5 19.6V16H4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8 9.5h8M8 12.5h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    var track = function (name, p) { if (window.gtag) window.gtag('event', name, p || {}); };
    var wide = function () { return matchMedia('(min-width:861px)').matches; };

    // 入口（右下）。1画面目では質問の欄つき、スクロールしたら小さなボタンにたたむ。見た目の定義を読み終えてから出す
    var launch = document.createElement('div');
    launch.className = 'aq-launch';
    launch.hidden = true;
    launch.innerHTML =
      '<form class="aq-card" autocomplete="off"><p class="aq-lead">' + MARK + '<span>' + LEAD + '</span></p>' +
      '<div class="aq-row"><input type="text" name="q" maxlength="200" enterkeyhint="send" placeholder="' + esc(EXAMPLE) + '" aria-label="' + esc(NAME) + ' についての質問"><button type="submit" class="aq-go" aria-label="質問を送る">→</button></div></form>' +
      '<button type="button" class="aq-pill">' + MARK + '<span>AIに質問する</span></button>';
    document.body.appendChild(launch);
    var fold = function () { launch.classList.toggle('mini', scrollY > innerHeight * 0.5); };
    // ページごとに、下の端に貼りつく帯や小窓（申込の帯・資料の案内など）がある。入口の真下にそれがあれば、その上へ逃がす
    var BASE = 0, pending = false;
    var dodge = function () {
      pending = false;
      if (launch.hidden) return;
      if (!BASE) BASE = parseFloat(getComputedStyle(launch).bottom) || 14;
      var top = innerHeight, w = launch.offsetWidth, xs = [innerWidth - 24, innerWidth - 12 - w / 2, innerWidth - w];
      xs.forEach(function (x) {
        [innerHeight - 8, innerHeight - BASE - 24].forEach(function (y) {
          (document.elementsFromPoint(Math.max(1, x), y) || []).forEach(function (el) {
            if (launch.contains(el)) return;
            for (var n = el; n && n !== document.body && n.nodeType === 1; n = n.parentElement) {
              var pos = getComputedStyle(n).position;
              if (pos !== 'fixed' && pos !== 'sticky') continue;
              var r = n.getBoundingClientRect();
              if (r.top > innerHeight * 0.45 && r.height < innerHeight * 0.5 && r.bottom > innerHeight - BASE - 60) {
                top = Math.min(top, r.top);
                n.querySelectorAll('a,button').forEach(function (c) {   // 帯の上にはみ出す閉じるボタンや札も避ける
                  var q = c.getBoundingClientRect();
                  if (q.width && q.top > innerHeight * 0.45) top = Math.min(top, q.top);
                });
              }
              break;
            }
          });
        });
      });
      launch.style.bottom = top < innerHeight ? (innerHeight - top + 10) + 'px' : '';
    };
    // スマホの丸い印は、ボタン・リンク・入力欄・短い数字の上に来た間だけ隠す（2026-12-27。「資料を受け取る」と「6,000万円」に重なっていた）
    var clear = function () {
      if (!matchMedia('(max-width:767px)').matches) { launch.classList.remove('away'); return; }
      var r = launch.getBoundingClientRect(), over = false, g = document.createRange();
      if (r.width) [r.left - 4, r.left + r.width / 2, r.right - 1].forEach(function (x) {
        [r.top - 4, r.top + r.height / 2, r.bottom + 4].forEach(function (y) {
          (document.elementsFromPoint(x, y) || []).forEach(function (el) {
            if (launch.contains(el) || el === document.body || el === document.documentElement) return;
            var t = el.textContent.trim();
            if (el.closest('a,button,input,select,textarea,summary') || (t.length <= 16 && /[0-9０-９]/.test(t))) over = true;
            if (!over) el.childNodes.forEach(function (n) {   // 長い文は、数字の字そのものに重なる時だけ
              if (n.nodeType === 3) for (var i = 0; i < n.data.length && !over; i++) if (/[0-9０-９]/.test(n.data[i])) {
                g.setStart(n, i); g.setEnd(n, i + 1);
                var c = g.getBoundingClientRect();
                over = c.left < r.right && c.right > r.left && c.top < r.bottom && c.bottom > r.top;
              }
            });
          });
        });
      });
      launch.classList.toggle('away', over);
    };
    var tick = function () { fold(); if (!pending) { pending = true; requestAnimationFrame(function () { dodge(); clear(); }); } };
    fold();
    addEventListener('scroll', tick, { passive: true });
    addEventListener('resize', tick);
    addEventListener('transitionend', tick);  // 下の帯が滑って出終わった時
    setInterval(tick, 1500);  // あとから出てくる小窓にも合わせる
    var show = function () { launch.hidden = false; tick(); };
    if (css.sheet) show(); else css.addEventListener('load', show);

    var dlg, log, sheet, input, sendBtn, turns = [], busy = false;

    function build() {
      dlg = document.createElement('dialog');
      dlg.className = 'aq';
      dlg.setAttribute('aria-label', NAME + ' についての質問');
      dlg.innerHTML =
        '<div class="aq-in"><section class="aq-sheet" aria-live="polite"></section>' +
        '<section class="aq-chat"><header><b>' + MARK + 'AIに質問する</b><button type="button" class="aq-x" aria-label="閉じる">×</button></header>' +
        '<div class="aq-log" role="log" aria-live="polite"></div>' +
        '<form class="aq-form" autocomplete="off"><input type="text" name="q" maxlength="200" enterkeyhint="send" placeholder="質問を入力してください" aria-label="質問"><button type="submit" class="aq-btn">送る</button></form>' +
        '<p class="aq-note">AIが、このサイトに書いてあることをもとに答えます。質問の内容は、サービスの改善のために記録します。</p></section></div>';
      document.body.appendChild(dlg);
      log = dlg.querySelector('.aq-log');
      sheet = dlg.querySelector('.aq-sheet');
      input = dlg.querySelector('.aq-form input');
      sendBtn = dlg.querySelector('.aq-form button');
      dlg.querySelector('.aq-x').addEventListener('click', function () { dlg.close(); });
      dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });  // 窓の外を押したら閉じる
      dlg.addEventListener('keydown', function (e) {  // 左右のキーでスライドを送る（文字を打っている間は送らない）
        if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
        var d = sheet.querySelector('.aq-deck');
        if (d) { d.go(e.key === 'ArrowRight' ? 1 : -1); e.preventDefault(); }
      });
      dlg.querySelector('.aq-form').addEventListener('submit', function (e) { e.preventDefault(); ask(input.value); });
      dlg.addEventListener('click', function (e) {
        var b = e.target.closest('[data-q]');
        if (b) { ask(b.getAttribute('data-q')); return; }
        var h = e.target.closest('[data-hand]');
        if (h) hand();
      });
      bubble('ai', (onPage ? 'このページや ' + NAME + ' について' : NAME + ' について') + '、わからないことを質問できます。このサイトに書いてあることをもとに、AIがお答えします。');
      // スマホは左の面が無いので、よく聞かれる質問を会話の中に出す
      var first = document.createElement('div');
      first.className = 'aq-next aq-first';
      first.innerHTML = SAMPLES.map(function (g) { return g[1][0]; }).concat([SAMPLES[SAMPLES.length - 1][1][1]]).filter(Boolean).slice(0, 4).map(function (q) { return '<button type="button" data-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join('');
      log.appendChild(first);
      home();
    }

    // from：入口（右下）以外から開いた時の置き場所
    function open(q, from) {
      if (!dlg) build();
      if (!dlg.open) { dlg.showModal(); track('ask_open', from ? { page: path, cta_placement: from } : { page: path }); }
      if (q) ask(q); else if (wide()) input.focus();  // スマホは、開いただけでキーボードを出さない
    }

    function bubble(who, text) {
      var d = document.createElement('div');
      d.className = 'aq-b ' + who;
      d.textContent = text;
      log.appendChild(d);
      log.scrollTop = log.scrollHeight;
      return d;
    }

    // 左の面：はじめは、よく聞かれる質問
    function home() {
      sheet.innerHTML = '<p class="aq-k">' + esc(NAME) + '｜質問の窓</p><h2>よく聞かれる質問</h2><p class="aq-sub">押すと、その場でお答えします。右の欄に、御社の言葉で書いていただいても構いません。</p>' +
        SAMPLES.map(function (g) {
          return '<h3>' + g[0] + '</h3><ul class="aq-qs">' + g[1].map(function (q) { return '<li><button type="button" data-q="' + esc(q) + '">' + esc(q) + '<i aria-hidden="true">→</i></button></li>'; }).join('') + '</ul>';
        }).join('');
    }

    function ctaHTML(r) {
      var c = CTA[r.cta];
      var main = c ? '<a class="aq-btn main" href="' + esc(c[0]) + '" data-cta="' + esc(r.cta) + '">' + esc(c[1]) + '</a>' : '';
      return '<div class="aq-cta">' + main + '<button type="button" class="aq-btn" data-hand>この質問を担当者に送る</button></div>';
    }

    function figHTML(s) {
      return s && s.img ? '<figure><img src="' + esc(s.img) + '" alt="" loading="lazy"><figcaption>' + esc(s.cap) + '</figcaption></figure>' : '';
    }

    // 答えを、スライドの並びにする：1枚目＝答えの要点と絵、次＝根拠にした箇所、最後＝次の一歩
    function slidesOf(q, r) {
      if (r.unknown) return ['<p class="aq-k">サイトに記載がありません</p><h2>' + esc(q) + '</h2><p class="aq-ans">' + esc(r.answer) + '</p>' + ctaHTML(r)];
      var pic = r.sources.filter(function (s) { return s.img; })[0];
      var body = r.points && r.points.length
        ? '<ol class="aq-pts">' + r.points.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ol>'
        : '<p class="aq-ans">' + esc(r.answer) + '</p>';
      var out = ['<p class="aq-k">サイトの記載から</p><h2>' + esc(r.title || q) + '</h2>' + body + figHTML(pic)];
      out.push('<p class="aq-k">根拠</p><h2>サイトの、この箇所をもとに答えました</h2>' + r.sources.map(function (s) {
        var out = /^https?:/.test(s.url);
        return '<section class="aq-src"><p class="aq-where">' + esc(s.page) + '<i aria-hidden="true">›</i>' + esc(s.head) + '</p><blockquote>' +
          s.lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') + '</blockquote><a class="aq-read" href="' + esc(s.url) + '" target="_blank" rel="noopener">' + (out ? '製品のサイトで読む →' : 'このページで読む →') + '</a></section>';
      }).join(''));
      var n = NEXT[r.cta] || NONE;
      out.push('<p class="aq-k">次の一歩</p><h2>' + esc(n[0]) + '</h2><p class="aq-ans">' + esc(n[1]) + '</p>' + ctaHTML(r));
      return out;
    }

    // スライドの束：横に送る（ボタン・左右のキー・指で横にずらす）
    function deck(q, r) {
      var sl = slidesOf(q, r);
      var d = document.createElement('div');
      d.className = 'aq-deck';
      d.innerHTML = '<div class="aq-track" tabindex="0" aria-label="答えのスライド">' +
        sl.map(function (h, i) { return '<article class="aq-sl" aria-label="' + (i + 1) + '枚目">' + h + '</article>'; }).join('') + '</div>' +
        (sl.length > 1 ? '<nav class="aq-nav"><button type="button" data-go="-1" aria-label="前のスライド">←</button><span class="aq-no">1 / ' + sl.length + '</span><button type="button" data-go="1" aria-label="次のスライド">→</button></nav>' : '');
      var tr = d.querySelector('.aq-track'), no = d.querySelector('.aq-no');
      var at = function () { var w = tr.firstElementChild.offsetWidth + 12; return Math.max(0, Math.min(sl.length - 1, Math.round(tr.scrollLeft / w))); };
      var mark = function () {
        var i = at();
        // スマホ（会話の中の束）は、いま見えている1枚の高さに合わせる。長い隣の1枚に引っぱられて下が空かないように
        if (d.parentNode && /aq-inl/.test(d.parentNode.className)) tr.style.height = (tr.children[i].offsetHeight + 16) + 'px';
        if (!no) return;
        no.textContent = (i + 1) + ' / ' + sl.length;
        d.querySelector('[data-go="-1"]').disabled = i === 0;
        d.querySelector('[data-go="1"]').disabled = i === sl.length - 1;
      };
      d.go = function (step) { var el = tr.children[at() + step]; if (el) tr.scrollTo({ left: el.offsetLeft - tr.firstElementChild.offsetLeft, behavior: 'smooth' }); };
      tr.addEventListener('scroll', mark, { passive: true });
      d.addEventListener('click', function (e) { var g = e.target.closest('[data-go]'); if (g) { d.go(Number(g.getAttribute('data-go'))); track('ask_slide', {}); } });
      Array.prototype.forEach.call(d.querySelectorAll('img'), function (im) { im.addEventListener('load', mark); });
      setTimeout(mark, 0);
      return d;
    }

    // 左の面にスライドを出す（スマホでは会話の中に同じ束を出す）
    function showAnswer(q, r) {
      sheet.innerHTML = '';
      sheet.className = 'aq-sheet stage';
      sheet.appendChild(deck(q, r));
      var inl = document.createElement('div');
      inl.className = 'aq-inl';
      inl.appendChild(deck(q, r));
      log.appendChild(inl);
      if (window.twCopilotTrial) trial(window.twCopilotTrial('ask'));
      if (r.next && r.next.length) {
        var nx = document.createElement('div');
        nx.className = 'aq-next';
        nx.innerHTML = r.next.map(function (n) { return '<button type="button" data-q="' + esc(n) + '">' + esc(n) + '</button>'; }).join('');
        log.appendChild(nx);
      }
    }

    // 答えの下の無料トライアルの案内。Copilot の記事だけ（media/cv-dock.js が twCopilotTrial を置いたページ）。次の質問をしたら消し、いつも1つにする
    function trial(url) {
      var d = document.createElement('div');
      d.className = 'aq-trial';
      d.setAttribute('data-cta-placement', 'ask');
      d.innerHTML = '<p>続きは7日間無料で。質問のほか、業務に合わせた講座も頼めます</p><a class="aq-btn" href="' + esc(url) + '" target="_blank" rel="noopener" data-cta-offer="copilot_trial">無料で試す</a>';
      log.appendChild(d);
      new IntersectionObserver(function (es, io) {
        if (!es.some(function (e) { return e.isIntersecting; })) return;
        io.disconnect();
        track('ask_trial_view', { page: path, cta_placement: 'ask', cta_offer: 'copilot_trial' });
      }, { threshold: 0.5 }).observe(d);
    }

    // 担当者へ：聞いたことをお問い合わせの相談欄に入れて、お問い合わせへ進む
    function hand() {
      var qs = turns.filter(function (t) { return t.role === 'user'; }).slice(-3).map(function (t) { return '・' + t.text; });
      try { sessionStorage.setItem(PREFILL, '【質問の窓で聞いたこと】（' + path + '）\n' + qs.join('\n')); } catch (e) {}
      track('ask_handoff', { page: path });
      location.href = C.contact || '/contact#contactForm';
    }

    function ask(q) {
      q = (q || '').trim().slice(0, 200);
      if (!q || busy) return;
      busy = true;
      input.value = '';
      sendBtn.disabled = true;
      Array.prototype.forEach.call(log.querySelectorAll('.aq-next,.aq-trial'), function (n) { n.remove(); });
      bubble('me', q);
      turns.push({ role: 'user', text: q });
      var wait = bubble('ai wait', 'サイトの記載を確かめています');
      track('ask_send', { page: path });
      fetch(HOME + '/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: turns.slice(-6), page: path }) })
        .then(function (res) { return res.json().then(function (j) { j.status = res.status; return j; }); })
        .then(function (r) {
          if (!r.ok) throw r;
          wait.className = 'aq-b ai';
          wait.textContent = r.answer;
          turns.push({ role: 'assistant', text: r.answer });
          showAnswer(q, r);
          track('ask_answer', { unknown: r.unknown ? 1 : 0 });
        })
        .catch(function (err) {
          turns.pop();
          wait.className = 'aq-b ai';
          wait.textContent = err && err.status === 429
            ? '本日の質問の受付が上限に達しました。お手数ですが、お問い合わせのページからご連絡ください。'
            : err && err.reason === 'max_tokens'
            ? '答えが長くなり、途中で止まりました。質問を1つに絞ってもう一度お送りいただくか、お問い合わせのページからご連絡ください。'
            : 'いま答えを出せませんでした。もう一度お試しいただくか、お問い合わせのページからご連絡ください。';
          var inl = document.createElement('div');
          inl.className = 'aq-inl show';
          inl.innerHTML = '<div class="aq-cta"><a class="aq-btn" href="' + esc(CONTACT) + '">お問い合わせへ</a></div>';
          log.appendChild(inl);
        })
        .then(function () {
          busy = false;
          sendBtn.disabled = false;
          log.scrollTop = log.scrollHeight;
          if (wide()) input.focus();
        });
    }

    launch.querySelector('.aq-card').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.currentTarget.elements.q;
      var q = f.value;
      f.value = '';
      open(q);
    });
    launch.querySelector('.aq-pill').addEventListener('click', function () { open(); });
    // ページの中のボタン（data-ask-open="置き場所"）からも開ける
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ask-open]');
      if (b) open('', b.getAttribute('data-ask-open'));
    });
  }
  if (document.body && document.readyState !== 'loading') start(); else document.addEventListener('DOMContentLoaded', start);
})();
