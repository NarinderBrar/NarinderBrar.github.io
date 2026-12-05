import { VIDEO_PLAYLISTS } from './videos.js?v=video-section-6';
import { VideoWall } from './video-wall.js?v=perf-1';

export function initVideos() {
  const section = document.querySelector('#videos');
  if (!section) return;
  const grid = section.querySelector('#video-grid');
  const filters = section.querySelector('#video-filters');
  const player = section.querySelector('#video-player');
  const more = section.querySelector('#video-more');
  const count = section.querySelector('#video-count');
  const title = section.querySelector('#video-title');
  const meta = section.querySelector('#video-meta');
  const watch = section.querySelector('#video-watch');
  const videos = VIDEO_PLAYLISTS.flatMap(p => p.videos.map(v => ({ ...v, collection: p.id, collectionTitle: p.title })));
  if (!videos.length) { section.hidden = true; return; }
  const PAGE_SIZE = 8;
  let collection = '', limit = PAGE_SIZE, selected = videos[0];
  const wallElement = section.querySelector('#video-wall');
  const featured = section.querySelector('.video-featured');
  let mode = matchMedia('(max-width: 760px), (prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('lite') ? 'list' : 'wall';
  const playVideo = video => {
    select(video, true);
    player.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  };
  const wall = new VideoWall(wallElement, { onSelect: playVideo });

  const select = (video, play = false) => {
    selected = video;
    title.textContent = video.title;
    meta.textContent = `${video.collectionTitle} · ${video.duration}`;
    watch.href = `https://www.youtube.com/watch?v=${video.id}`;
    player.replaceChildren();
    if (play) {
      featured.hidden = false;
      const frame = document.createElement('iframe');
      frame.src = `https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0`;
      frame.title = video.title;
      frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      frame.allowFullscreen = true;
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      player.append(frame);
    } else {
      const preview = document.createElement('button');
      preview.type = 'button'; preview.className = 'video-preview';
      preview.setAttribute('aria-label', `Play ${video.title}`);
      const image = document.createElement('img');
      image.src = video.thumbnail; image.alt = ''; image.loading = 'lazy';
      image.width = 480; image.height = 360;
      const badge = document.createElement('span');
      badge.className = 'video-play'; badge.textContent = '▶'; badge.setAttribute('aria-hidden', 'true');
      preview.append(image, badge);
      preview.addEventListener('click', () => select(video, true));
      player.append(preview);
    }
    for (const card of grid.children) card.setAttribute('aria-pressed', String(card.dataset.video === video.id));
    wall.select(video.id);
  };

  const render = () => {
    const matches = videos.filter(v => !collection || v.collection === collection);
    grid.replaceChildren();
    for (const video of matches.slice(0, limit)) {
      const card = document.createElement('button');
      card.type = 'button'; card.className = 'video-card'; card.dataset.video = video.id;
      card.setAttribute('aria-pressed', String(video.id === selected.id));
      const media = document.createElement('span'); media.className = 'video-card-media';
      const image = document.createElement('img');
      image.dataset.src = video.thumbnail; image.alt = ''; image.loading = 'lazy'; image.decoding = 'async';
      image.width = 480; image.height = 360;
      const duration = document.createElement('span'); duration.className = 'video-duration'; duration.textContent = video.duration;
      media.append(image, duration);
      const body = document.createElement('span'); body.className = 'video-card-body';
      const label = document.createElement('span'); label.className = 'video-collection'; label.textContent = video.collectionTitle;
      const name = document.createElement('span'); name.className = 'video-card-title'; name.textContent = video.title;
      body.append(label, name); card.append(media, body);
      card.addEventListener('click', () => playVideo(video));
      grid.append(card);
    }
    wall.render(matches, selected.id);
    updateCount(matches.length);
    loadGrid();
  };
  // list thumbnails get their src only while the list view is shown (the browser fetches lazy
  // images inside the hidden list too)
  const loadGrid = () => {
    if (mode !== 'list') return;
    for (const img of grid.querySelectorAll('img[data-src]')) { img.src = img.dataset.src; img.removeAttribute('data-src'); }
  };
  const updateCount = total => {
    more.hidden = mode === 'wall' || limit >= total;
    count.textContent = mode === 'wall' ? `${total} videos` : `${Math.min(limit, total)} of ${total} videos`;
  };

  for (const group of [{ id: '', title: 'All videos', videos }, ...VIDEO_PLAYLISTS]) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'chip';
    button.textContent = `${group.title} (${group.videos.length})`;
    button.classList.toggle('on', group.id === collection);
    button.setAttribute('aria-pressed', String(group.id === collection));
    button.addEventListener('click', () => {
      collection = group.id; limit = PAGE_SIZE;
      for (const other of filters.children) {
        other.classList.toggle('on', other === button);
        other.setAttribute('aria-pressed', String(other === button));
      }
      render();
    });
    filters.append(button);
  }
  more.addEventListener('click', () => {
    const previousCount = grid.children.length;
    limit += PAGE_SIZE;
    render();
    grid.children[previousCount]?.focus();
  });
  const setMode = next => {
    mode = next;
    grid.hidden = mode !== 'list'; wallElement.hidden = mode !== 'wall';
    wall.setActive(mode === 'wall');
    for (const button of section.querySelectorAll('[data-video-mode]')) {
      const on = button.dataset.videoMode === mode;
      button.classList.toggle('on', on); button.setAttribute('aria-pressed', String(on));
    }
    updateCount(videos.filter(v => !collection || v.collection === collection).length);
    if (mode === 'wall') wall.resize();
    loadGrid();
  };
  for (const button of section.querySelectorAll('[data-video-mode]')) button.addEventListener('click', () => setMode(button.dataset.videoMode));
  section.querySelector('#video-wall-in').addEventListener('click', () => wall.zoom(1.15));
  section.querySelector('#video-wall-out').addEventListener('click', () => wall.zoom(1 / 1.15));
  section.querySelector('#video-wall-reset').addEventListener('click', () => wall.reset());
  const fullscreen = section.querySelector('#video-wall-fullscreen');
  fullscreen.hidden = !document.fullscreenEnabled;
  fullscreen.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement === wallElement) await document.exitFullscreen();
      else await wallElement.requestFullscreen();
    } catch { /* The gallery remains usable when fullscreen is unavailable. */ }
  });
  document.addEventListener('fullscreenchange', () => {
    fullscreen.setAttribute('aria-label', document.fullscreenElement === wallElement ? 'Exit fullscreen' : 'View video wall fullscreen');
    wall.resize();
  });
  // set the view first, so the hidden list's lazy thumbnails never start loading during the first render
  setMode(mode);
  select(selected);
  render();
}
