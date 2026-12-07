// 旅シネマ 公式サイト 共通スクリプト(装飾と動画の再生操作のみ。外部との通信はしない)
document.documentElement.classList.add('js');
document.addEventListener('DOMContentLoaded', () => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // スクロールで現れる
  const items = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && !reduce) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    items.forEach(el => io.observe(el));
  } else items.forEach(el => el.classList.add('in'));

  // トップの動画: 動きを減らす設定では止めておく。再生/停止ボタン
  const vids = [...document.querySelectorAll('video[data-hero]')];
  const btn = document.querySelector('.vtoggle');
  const icon = playing => playing
    ? '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>';
  const set = play => {
    vids.forEach(v => { v.muted = true; (play && v.getClientRects().length) ? v.play().catch(() => {}) : v.pause(); });
    if (btn) { btn.innerHTML = icon(play); btn.setAttribute('aria-label', play ? '動画を止める' : '動画を再生する'); btn.dataset.playing = play ? '1' : ''; }
  };
  if (vids.length) {
    set(!reduce);
    if (btn) btn.addEventListener('click', () => set(!btn.dataset.playing));
  }

  // 締めの帯の星
  document.querySelectorAll('svg.stars').forEach(s => {
    const draw = () => {
      const W = s.clientWidth || 1200, H = s.clientHeight || 600;
      s.setAttribute('viewBox', `0 0 ${W} ${H}`);
      let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      let out = '';
      const n = Math.round(Math.max(W, 360) / 6);
      for (let i = 0; i < n; i++) {
        const big = r() > .93;
        out += `<circle cx="${(r() * W).toFixed(1)}" cy="${(r() * H).toFixed(1)}" r="${(big ? 1.2 + r() * 1.4 : .4 + r() * 1).toFixed(2)}" fill="#fff" opacity="${(.25 + r() * .65).toFixed(2)}"/>`;
      }
      s.innerHTML = out;
    };
    draw();
    const ro = new ResizeObserver(draw); ro.observe(s);
  });
});
