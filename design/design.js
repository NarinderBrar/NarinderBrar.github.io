// Lightbox for the design galleries: click a tile; arrows / swipe to step, Esc or click outside to close.
(() => {
  const tiles = [...document.querySelectorAll('.tile')];
  const lb = document.getElementById('lb');
  if (!tiles.length || !lb) return;
  const img = lb.querySelector('img'), cap = lb.querySelector('figcaption');
  let k = 0;
  const show = (i) => {
    k = (i + tiles.length) % tiles.length;
    const t = tiles[k];
    img.src = t.getAttribute('href'); img.alt = t.dataset.cap || '';
    cap.textContent = `${t.dataset.cap ? t.dataset.cap + ' · ' : ''}${k + 1} / ${tiles.length}`;
    new Image().src = tiles[(k + 1) % tiles.length].getAttribute('href');   // preload the next one
  };
  const open = (i) => { show(i); lb.hidden = false; document.body.style.overflow = 'hidden'; lb.querySelector('.lb-x').focus(); };
  const close = () => { lb.hidden = true; document.body.style.overflow = ''; tiles[k].focus(); };
  tiles.forEach((t, i) => t.addEventListener('click', (e) => { e.preventDefault(); open(i); }));
  lb.querySelector('.lb-x').onclick = close;
  lb.querySelector('.lb-p').onclick = () => show(k - 1);
  lb.querySelector('.lb-n').onclick = () => show(k + 1);
  lb.addEventListener('click', (e) => { if (e.target === lb || e.target.tagName === 'FIGURE') close(); });
  addEventListener('keydown', (e) => {
    if (lb.hidden) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') show(k - 1);
    else if (e.key === 'ArrowRight') show(k + 1);
  });
  let x0 = null;
  lb.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 40) show(k + (dx < 0 ? 1 : -1));
  });
})();
