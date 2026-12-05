# WebRay static demo build

The standalone demo is served from `webray/`. Commit that generated folder with the website; GitHub Pages serves it directly. Its scripts, styles, shader compilers and WASM files load only on the demo page. No website build step or backend is required.

To refresh it from the separate WebRay repository:

```sh
cd site/tools/webray-build
npm ci
npm run build -- /path/to/WebRay
```

The default source is the sibling `../WebRay` repository beside the website. The script reads that repository, copies its source to a temporary directory, regenerates its WGSL shader, and bundles the demo using pinned dependencies. It does not modify the original WebRay repository. The local `App.tsx`, `App.css` and `index.html` provide the standalone website shell, navigation, loading and WebGPU error states. The unused development inspector is excluded.

`webray/build-info.json` records the upstream commit. The upstream MIT license and bundled dependency notices are included in the output.

Preview using the website's static server and visit `/webray/`. Use localhost or HTTPS and a WebGPU-capable browser/device for rendering. If WebGPU is unavailable, the page offers the project description and video instead.
