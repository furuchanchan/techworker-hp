// YouTube の動画を、押すまで読み込まない（サムネイルは自前の画像）。押したら youtube-nocookie.com の iframe に差し替える。
document.addEventListener('click', function (e) {
  var a = e.target.closest && e.target.closest('a.yt-lite-box[data-yt]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  var f = document.createElement('iframe');
  f.src = 'https://www.youtube-nocookie.com/embed/' + a.dataset.yt + '?autoplay=1&playsinline=1&rel=0';
  f.title = a.dataset.title || 'YouTube の動画';
  f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  f.allowFullscreen = true;
  var box = document.createElement('div');
  box.className = 'yt-lite-box';
  box.appendChild(f);
  a.replaceWith(box);
  f.focus();
});
