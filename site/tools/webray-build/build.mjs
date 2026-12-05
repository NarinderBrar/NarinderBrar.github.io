import { cp, mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const source = path.resolve(process.argv[2] || path.join(root, '../WebRay'));
const output = path.join(root, 'webray');
const staging = await mkdtemp(path.join(tmpdir(), 'portfolio-webray-'));
try {
  await cp(path.join(source, 'src'), path.join(staging, 'src'), { recursive: true });
  await cp(path.join(source, 'build-shaders.js'), path.join(staging, 'build-shaders.js'));
  await writeFile(path.join(staging, 'package.json'), '{"type":"module"}\n');
  for (const name of ['App.tsx', 'App.css']) await cp(path.join(here, name), path.join(staging, 'src', name));
  // Avoid development-only StrictMode initialisation and the unused inspector bundle.
  await writeFile(path.join(staging, 'src/index.tsx'), `import React from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App';\ncreateRoot(document.getElementById('root')!).render(<App />);\n`);
  execFileSync(process.execPath, ['build-shaders.js'], { cwd: staging, stdio: 'inherit' });
  const result = await build({
    entryPoints: [path.join(staging, 'src/index.tsx')],
    outdir: path.join(staging, 'dist/assets'),
    bundle: true, minify: true, splitting: true, format: 'esm', target: 'es2022',
    entryNames: 'app-[hash]', chunkNames: 'chunk-[hash]', assetNames: '[name]-[hash]',
    nodePaths: [path.join(here, 'node_modules')],
    define: { 'process.env.NODE_ENV': '"production"' },
    metafile: true, legalComments: 'linked', logLevel: 'info',
  });
  const entries = Object.entries(result.metafile.outputs);
  const [jsPath, jsMeta] = entries.find(([, meta]) => meta.entryPoint?.endsWith('/src/index.tsx'));
  const assets = `<link rel="stylesheet" href="./assets/${path.basename(jsMeta.cssBundle)}">\n  <script type="module" src="./assets/${path.basename(jsPath)}"></script>`;
  const html = (await readFile(path.join(here, 'index.html'), 'utf8')).replace('<!-- BUILD_ASSETS -->', assets);
  await writeFile(path.join(staging, 'dist/index.html'), html);
  for (const compiler of ['glslang', 'twgsl']) {
    await cp(path.join(here, 'node_modules/@babylonjs/core/assets', compiler), path.join(staging, 'dist/assets', compiler), { recursive: true });
  }
  await cp(path.join(source, 'LICENSE'), path.join(staging, 'dist/LICENSE'));
  let commit = 'unknown';
  try { commit = execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); }
  catch {
    // Some sandboxed environments allow file reads but cannot spawn Git.
    try {
      let gitDir = path.join(source, '.git');
      try {
        const marker = await readFile(gitDir, 'utf8');
        if (marker.startsWith('gitdir: ')) gitDir = path.resolve(source, marker.slice(8).trim());
      } catch {}
      const head = (await readFile(path.join(gitDir, 'HEAD'), 'utf8')).trim();
      if (head.startsWith('ref: ')) {
        const ref = head.slice(5);
        try { commit = (await readFile(path.join(gitDir, ref), 'utf8')).trim(); }
        catch {
          const refs = await readFile(path.join(gitDir, 'packed-refs'), 'utf8');
          commit = refs.split('\n').find(line => line.endsWith(` ${ref}`))?.split(' ')[0] || 'unknown';
        }
      } else commit = head;
    } catch {}
  }
  await writeFile(path.join(staging, 'dist/build-info.json'), JSON.stringify({ source: 'https://github.com/NarinderBrar/WebRay', commit }, null, 2) + '\n');
  // Replace assets only after the complete bundle has built successfully.
  await mkdir(output, { recursive: true });
  await rm(path.join(output, 'assets'), { recursive: true, force: true });
  await cp(path.join(staging, 'dist'), output, { recursive: true });
  console.log(`Static WebRay demo built in ${output}`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
