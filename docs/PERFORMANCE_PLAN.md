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

### Phase 1: quick wins (high impact, low risk)

1. **Load each 3D stage only when needed.** Fetch the scan, room, engine and Earth data when the visitor
   scrolls within about one stage of them, instead of all at once. Visitors who don't scroll skip ~11 MB,
   and the first stages get the full connection.
2. **Fix the three PNG screenshots.** Convert them to WebP. Add a 512 px `thumb` for "All work" and keep a
   full-size version (~1600 px) for the project panel. Keep a ~1200×630 JPG for `og:image`. Saves ~4.5 MB.
3. **Load the "All work" thumbnails only when `#map` gets close** (IntersectionObserver), 2.5 MB.
   The video gallery's YouTube thumbnails get the same treatment.

Expected result: the upfront download drops from 18.9 MB to roughly 1–1.5 MB, with no visual change.

### Phase 2: smaller 3D files

4. **Compress the meshes better.** Use a mesh compression format such as meshopt (typically 3–4× smaller
   than the current quantised buffers). Update `site/tools/make_*.py` and the loaders together.
5. **Shrink the room textures.** Reduce them from 2048 to 1024 px where they're seen from a distance, or
   move to KTX2/Basis. That cuts both download size and GPU memory.
6. **Use fewer font files.** The site loads 8 faces (Inter 400–800, JetBrains Mono 400–600); check which
   weights the CSS really uses and drop the rest (probably to 5).

### Phase 3: smoother on slower devices

7. **Split the 274 ms startup task.** Compile shaders in the background (`renderer.compileAsync`) and build
   particle buffers in smaller pieces or in a worker.
8. **Pause rendering when the hero is off-screen.** `Stage` currently runs `requestAnimationFrame` whenever
   the tab is visible. Stop it when no view is in the viewport.
9. **Detect low-power devices.** Use `navigator.deviceMemory` / `hardwareConcurrency` to lower the
   particle count or turn on lite mode automatically.

### Phase 4: other pages (lower priority)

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
