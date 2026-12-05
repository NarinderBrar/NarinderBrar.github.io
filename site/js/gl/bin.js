// Model binaries ship gzipped (site/tools/pack_models.py): fetch `<url>.gz` and unpack it in the browser.
// If the server already decoded it (Content-Encoding: gzip), the bytes arrive unpacked and are used as is.
export async function fetchBin(url) {
  const res = await fetch(url + '.gz');
  if (!res.ok) throw new Error(`${res.status} ${url}.gz`);
  const buf = await res.arrayBuffer();
  const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (head[0] !== 0x1f || head[1] !== 0x8b) return buf;
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
