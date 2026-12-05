"""Convert the "Stairs and Azumaya - Blue Print" point cloud (glTF, POINTS) into a compact
particle target for the hero's Light stage.

Output: site/models/azumaya.bin
  header  : uint32 count, float32 min[3], float32 max[3]
  body    : int16  position[count*3]  (quantised to the header box)
            int8   normal[count*3]    (unit normal * 127)

Model: "Stairs and Azumaya - Blue Print" by O_Hitsuji, CC BY 4.0
https://sketchfab.com/3d-models/stairs-and-azumaya-blue-print-5d224ca0708e49699cbf48ff2861b3bb

usage: python3 site/tools/make_scan.py [folder with scene.gltf, default hero_models/…] [count]
"""
import json, struct, sys
from pathlib import Path
import numpy as np

# source models live in hero_models/ at the repo root (not served by the site)
src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / 'hero_models' / 'stairs_and_azumaya_-_blue_print'
count = int(sys.argv[2]) if len(sys.argv) > 2 else 64000
out = Path(__file__).resolve().parents[1] / 'models' / 'azumaya.bin'

g = json.loads((src / 'scene.gltf').read_text())
buf = (src / g['buffers'][0]['uri']).read_bytes()

def read(idx):
    acc = g['accessors'][idx]; bv = g['bufferViews'][acc['bufferView']]
    off = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    return np.frombuffer(buf, np.float32, acc['count'] * 3, off).reshape(-1, 3)

P, N = [], []
for m in g['meshes']:
    for prim in m['primitives']:
        P.append(read(prim['attributes']['POSITION'])); N.append(read(prim['attributes']['NORMAL']))
P = np.concatenate(P).astype(np.float64); N = np.concatenate(N).astype(np.float64)

# Sketchfab root node: Z-up -> Y-up
P = np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1); N = np.stack([N[:, 0], N[:, 2], -N[:, 1]], 1)

# drop stray scan points, centre
lo, hi = np.percentile(P, 0.5, 0), np.percentile(P, 99.5, 0)
keep = np.all((P >= lo) & (P <= hi), 1)
P, N = P[keep], N[keep]
P -= (lo + hi) / 2

# three-quarter view: stairs climbing diagonally, azumaya in front
a = 2.4
c, s = np.cos(a), np.sin(a)
P = np.stack([P[:, 0] * c - P[:, 2] * s, P[:, 1], P[:, 0] * s + P[:, 2] * c], 1)
N = np.stack([N[:, 0] * c - N[:, 2] * s, N[:, 1], N[:, 0] * s + N[:, 2] * c], 1)

# fit: 4.8 units wide, sitting slightly low in frame
P *= 4.8 / np.ptp(P[:, 0])
P -= [(P[:, 0].max() + P[:, 0].min()) / 2, (P[:, 1].max() + P[:, 1].min()) / 2 + 0.15, (P[:, 2].max() + P[:, 2].min()) / 2]

rng = np.random.default_rng(7)
idx = rng.permutation(len(P))[:count]           # random order: any prefix is an even subsample
P, N = P[idx].astype(np.float32), N[idx]
N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-6)

mn, mx = P.min(0), P.max(0)
q = np.round((P - mn) / (mx - mn) * 65535 - 32768).astype(np.int16)
nq = np.round(N * 127).astype(np.int8)

out.parent.mkdir(parents=True, exist_ok=True)
with open(out, 'wb') as f:
    f.write(struct.pack('<I6f', len(P), *mn, *mx))
    f.write(q.tobytes()); f.write(nq.tobytes())
print(f'{out}: {len(P)} points, {out.stat().st_size / 1024:.0f} KB, box {mn.round(2)} .. {mx.round(2)}')
