# Performance plan

Measured on 2026-12-05 on the local static server (`python3 -m http.server`), with no network throttling.
Treat the data sizes as reliable and the timings as a best case: a real phone on mobile data will be slower.

## Starting point (homepage, desktop, 1919×936)

| Metric | Value | Rating |
|---|---|---|
| First paint / LCP | 128 ms (LCP element is the hero text, `p.lede`) | Good |
| CLS | 0 | Good |
| Total blocking time (approx.) | ~240 ms, mostly one 274 ms task at startup | Borderline (expect 3–4× on phones) |
| **Data on first load** | **18.9 MB in 172 requests** | **Poor** |

Already in good shape:
- No layout shift.
- Design gallery pages use small thumbnails (`design/img/*/t/`) with `width`/`height` set and `loading="lazy"`.
- Mobile already gets fewer particles (42k instead of 90k) and a pixel ratio capped at 1.5.
- GitHub Pages serves gzip.

## What makes up the 18.9 MB

| What | Size | Where it's seen |
|---|---|---|
| Scan, room and engine models (`site/models/**/mesh.bin`, `points.bin`, `azumaya.bin`) | 7.9 MB | Hero stages 3–5, far down the scroll |
| Room and engine textures (`site/models/*/tex/`, 30+ JPGs up to 2048×2048 px) | 3.4 MB | Same stages |
| `projects/img/robotlens.png`, `splatshop.png`, `snaptrude.png` | 5.2 MB | Used as 512 px thumbnails in "All work" |
| "All work" thumbnails (`site/img/thumbs/`, 91 files) | 2.5 MB | Further down the page |
| Three.js and site scripts | 0.9 MB (~250 KB gzipped) | Needed right away |

Everything except the scripts starts downloading as soon as the page opens, on phones too
(`hero.js` calls `loadScan`, `loadApartment`, `loadEngine` and `loadEarth` during init; `galaxy.js` creates
every thumbnail `Image` up front).

Mesh files compress poorly with gzip: `engine/mesh.bin` 2850 → 1840 KB (64%), `apartment/mesh.bin`
2720 → 1566 KB (57%), `azumaya.bin` 562 → 557 KB (99%).

## Plan

### Phase 1: quick wins (high impact, low risk) — done 2026-12-05

1. **Load each 3D stage only when needed.** Fetch the scan, room, engine and Earth data when the visitor
   scrolls within about one stage of them, instead of all at once. Visitors who don't scroll skip ~11 MB,
   and the first stages get the full connection.
2. **Fix the three PNG screenshots.** Convert them to WebP. Add a 512 px `thumb` for "All work" and keep a
   full-size version (~1600 px) for the project panel. Keep a ~1200×630 JPG for `og:image`. Saves ~4.5 MB.
3. **Load the "All work" thumbnails only when `#map` gets close** (IntersectionObserver), 2.5 MB.
   The video gallery's YouTube thumbnails get the same treatment.

Expected result: the upfront download drops from 18.9 MB to roughly 1–1.5 MB, with no visual change.

What was done:
- `hero.js`: scan, room, engine and Earth data load on demand (`stageLoads` / `pumpStageLoads`):
  nothing on the intro screen, then one stage after another once the visitor scrolls; a stage within
  one stage-length starts at once.
- `projects/img`: `robotlens`, `splatshop`, `snaptrude` PNGs (5.2 MB) → WebP at 1600 px (480 KB) plus
  640 px `-thumb.webp` (85 KB); `og:image` → `robotlens-og.jpg` (156 KB).
- `galaxy.js`: thumbnails load when `#map` is within 1.5 screens.
- `video-wall.js` / `video-gallery.js`: the arch's 3D transforms made `loading="lazy"` fetch all 40 YouTube
  thumbnails at page load (570 KB), and the hidden list view fetched 8 more. Both now set `src` only
  when the wall is near or the list is shown.

### Phase 2: smaller 3D files — done 2026-12-05

4. **Compress the meshes better.** Use a mesh compression format such as meshopt (typically 3–4× smaller
   than the current quantised buffers). Update `site/tools/make_*.py` and the loaders together.
5. **Shrink the room textures.** Reduce them from 2048 to 1024 px where they're seen from a distance, or
   move to KTX2/Basis. That cuts both download size and GPU memory.
6. **Use fewer font files.** The site loads 8 faces (Inter 400–800, JetBrains Mono 400–600); check which
   weights the CSS really uses and drop the rest (probably to 5).

What was done:
- New `site/tools/pack_models.py`, run after the `make_*.py` tools. It converts model textures and the
  Earth map to WebP (colour q85, normal maps q90; 3.35 MB → 1.4 MB), updates the `mesh.json`
  references, and gzips every model binary to `*.bin.gz` (7.8 MB → 5.3 MB).
- New `site/js/gl/bin.js` (`fetchBin`): fetches `<file>.gz` and unpacks it with the browser's
  `DecompressionStream`, so it works whatever the server compresses. Used by the scan, room and engine loaders.
- Model folder: 12 MB → 6.9 MB. Full-scroll download for the homepage: ~19.5 MB → 12.7 MB.
- Not done, by choice:
  - meshopt: texture coordinates span about −1500…2000, so 16-bit quantisation isn't safe, and
    byte-plane or delta tricks gained under 5% on the point clouds. meshopt needs an npm encoder; it's the
    next step if the meshes need to shrink further.
  - Texture resolution kept at 2048 px: the walk-through looks at walls and floor up close.
  - KTX2 needs the Basis encoder (an extra download and tool); revisit if GPU memory becomes a problem.
  - Fonts: every requested weight is used (Inter 400/500/600/700/800, Mono 400/500/600), and browsers
    download only the faces a page uses (~78 KB). No change.

### Phase 3: smoother on slower devices — done 2026-12-05

7. **Split the 274 ms startup task.** Compile shaders in the background (`renderer.compileAsync`) and build
   particle buffers in smaller pieces or in a worker.
8. **Pause rendering when the hero is off-screen.** `Stage` currently runs `requestAnimationFrame` whenever
   the tab is visible. Stop it when no view is in the viewport.
9. **Detect low-power devices.** Use `navigator.deviceMemory` / `hardwareConcurrency` to lower the
   particle count or turn on lite mode automatically.

What was done:
- Hero setup took 121 ms of the startup task (landscape 45 ms, flow and neural 31 ms, placeholder
  shapes for later stages ~45 ms). The placeholders (scan, tower, engine, globe) now build in idle time
  after the first frame (`fillPlaceholders`); `pumpStageLoads` forces them first, so real stage data is
  never overwritten.
- `Stage.start()` compiles every view's shaders with `renderer.compileAsync` before the first frame.
  The separate ~65 ms first-frame compile task is gone.
- `Stage.frame()`: when no 3D view is on screen, it clears the canvas once and then skips all GPU work
  (verified: 0 clears in 2 s while reading the contact section).
- Low-power devices (under 4 GB memory or under 4 cores, where the browser reports it) get the 42k
  particle count and a 1.25× render resolution. Devices with 1 GB or less switch to lite mode unless
  the visitor has chosen a mode. Not measurable on the test machine; the thresholds are deliberately
  conservative so ordinary 4-core laptops keep the full effect.
- Not done: building the landscape and particle buffers in a worker. What's left on the main thread is
  needed for the first screen, and the remaining task is ~130 ms on desktop.

### Phase 4: other pages (lower priority) — left as is, by plan

10. `classic.html` uses the old template's Bootstrap and jQuery setup. It's an archive page; leave it as is.
11. `kid-robotics/` is a separate app (1.2 MB bundle) and is outside this plan.

## Limits we can't change

GitHub Pages sends `Cache-Control: max-age=600` and it can't be configured. Repeat visits still revalidate
cheaply (ETag → 304), and the `?v=` version tags on scripts and styles keep updates working.

## How to measure

Re-check after each phase and record the result here:

- upfront download size and request count (Resource Timing, first 8 s after load)
- total blocking time (long tasks after first paint)
- LCP and CLS
- Lighthouse on a throttled phone profile (slow 4G, 4× CPU slowdown)

| Phase | First-load data | Requests | Blocking time | LCP | CLS |
|---|---|---|---|---|---|
| Baseline | 18.9 MB | 172 | ~240 ms | 128 ms | 0 |
| After Phase 1 | 0.97 MB | 21 | ~160 ms | 60 ms | 0 |
| After Phases 2–3 | 0.98 MB (full scroll 12.7 MB, was ~19.5 MB) | 21 | ~134 ms | 64 ms | 0 |
