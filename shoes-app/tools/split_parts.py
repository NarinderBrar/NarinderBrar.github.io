"""Find the loose parts of each built shoe so the app can explode them.

Works on the built files in shoes-app/models/<id>/ (run after build_models.py).
For each model's mesh this:
  * finds connected pieces (triangles sharing welded vertex positions)
  * detects a left/right pair (every piece duplicated on two sides) and keeps one shoe
  * merges tiny pieces into their nearest larger neighbour
  * reorders the index buffer so each part is one contiguous range (in place, scene.bin)
  * writes parts.json: [{start, count, zone, center}] in index units / mesh-local space.
    Models with fewer than MIN_PARTS parts get no parts.json (not explodable).

Idempotent: once a pair is reduced to one shoe it is no longer detected as a pair.

usage (from the repo root): python3 -I shoes-app/tools/split_parts.py [id ...]
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

MODELS = Path(__file__).resolve().parents[1] / 'models'
MIN_PARTS = 3
TINY = 64  # pieces with fewer triangles are merged into the nearest larger part
CT = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def accessor_view(g, buf, i):
    """Return (array copy, byte offset, dtype) for a tightly packed accessor."""
    a = g['accessors'][i]
    bv = g['bufferViews'][a['bufferView']]
    n, dt = NC[a['type']], np.dtype(CT[a['componentType']])
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride', dt.itemsize * n)
    if stride == dt.itemsize * n:
        arr = np.frombuffer(buf, dt, count=a['count'] * n, offset=off).reshape(-1, n).copy()
    else:
        rows = np.frombuffer(buf, np.uint8, count=stride * a['count'], offset=off).reshape(-1, stride)
        arr = rows[:, :dt.itemsize * n].copy().view(dt).reshape(-1, n)
    return arr, off, dt, stride


def islands(pos, tris):
    _, weld = np.unique(np.round(pos, 5), axis=0, return_inverse=True)
    t = weld.ravel()[tris]
    parent = np.arange(t.max() + 1)

    def find(x):
        root = x
        while parent[root] != root:
            root = parent[root]
        while parent[x] != root:
            parent[x], x = root, parent[x]
        return root

    for a, b, c in t:
        ra, rb, rc = find(a), find(b), find(c)
        parent[rb] = ra
        parent[find(rc)] = ra
    comp = np.array([find(x) for x in t[:, 0]])
    _, labels = np.unique(comp, return_inverse=True)
    return labels.ravel()


def detect_pair(labels, centers, counts):
    """If pieces split into two mirrored halves along one axis, return a keep-mask per piece."""
    if len(counts) < 4:
        return None
    best = None
    for axis in range(3):
        x = centers[:, axis]
        lo, hi = x.min(), x.max()
        if hi - lo < 1e-6:
            continue
        # 1-D 2-means
        c0, c1 = lo, hi
        for _ in range(20):
            side = np.abs(x - c1) < np.abs(x - c0)
            if side.all() or (~side).all():
                break
            c0, c1 = x[~side].mean(), x[side].mean()
        if side.all() or (~side).all():
            continue
        a, b = np.sort(counts[~side]), np.sort(counts[side])
        if len(a) != len(b):
            continue
        match = np.mean(np.abs(a - b) <= np.maximum(2, 0.02 * a))
        gap = abs(c1 - c0) / (hi - lo)
        if match > 0.8 and (best is None or gap > best[0]):
            best = (gap, ~side)
    return None if best is None else best[1]


def process(sid):
    d = MODELS / sid
    g = json.loads((d / 'scene.gltf').read_text())
    buf = bytearray((d / 'scene.bin').read_bytes())
    used = []

    def walk(i):
        n = g['nodes'][i]
        if 'mesh' in n:
            used.append(n['mesh'])
        for c in n.get('children', []):
            walk(c)

    for r in g['scenes'][g.get('scene', 0)]['nodes']:
        walk(r)
    if len(used) != 1 or len(g['meshes'][used[0]]['primitives']) != 1:
        print(sid, 'skipped: expected exactly one mesh with one primitive')
        return
    prim = g['meshes'][used[0]]['primitives'][0]
    pos, *_ = accessor_view(g, buf, prim['attributes']['POSITION'])
    uv, *_ = accessor_view(g, buf, prim['attributes']['TEXCOORD_0'])
    idx, idx_off, idx_dt, idx_stride = accessor_view(g, buf, prim['indices'])
    tris = idx.reshape(-1, 3).astype(np.int64)

    labels = islands(pos, tris)
    n = labels.max() + 1
    counts = np.bincount(labels, minlength=n)
    tri_center = pos[tris].mean(1)
    centers = np.stack([np.bincount(labels, tri_center[:, k], n) / counts for k in range(3)], 1)

    keep_piece = detect_pair(labels, centers, counts)
    if keep_piece is not None:
        keep_tri = keep_piece[labels]
        print(f'{sid}: pair detected, keeping {keep_tri.sum()} of {len(tris)} triangles')
        tris, labels, tri_center = tris[keep_tri], labels[keep_tri], tri_center[keep_tri]
        _, labels = np.unique(labels, return_inverse=True)
        labels = labels.ravel()
        n = labels.max() + 1
        counts = np.bincount(labels, minlength=n)
        centers = np.stack([np.bincount(labels, tri_center[:, k], n) / counts for k in range(3)], 1)
        # tighten POSITION bounds: GLTFLoader uses accessor min/max as the bounding box
        vs = pos[np.unique(tris)]
        pa = g['accessors'][prim['attributes']['POSITION']]
        pa['min'], pa['max'] = vs.min(0).tolist(), vs.max(0).tolist()

    # merge tiny pieces into the nearest big one
    big = np.where(counts >= TINY)[0]
    if len(big) == 0:
        big = np.array([counts.argmax()])
    remap = np.arange(n)
    for p in np.where(counts < TINY)[0]:
        remap[p] = big[np.argmin(((centers[big] - centers[p]) ** 2).sum(1))]
    _, labels = np.unique(remap[labels], return_inverse=True)
    labels = labels.ravel()
    n = labels.max() + 1

    # dominant colour zone per part, sampled from the zone masks at triangle UV centres
    zone_names = [z['name'] for z in json.loads((d / 'zones.json').read_text())['zones']]
    zm = np.concatenate([np.asarray(Image.open(d / 'zones.png'), np.float32),
                         np.asarray(Image.open(d / 'zones4.png'), np.float32)[..., None]], -1) / 255
    tuv = uv[tris].mean(1) % 1.0
    px = np.clip((tuv * zm.shape[0]).astype(int), 0, zm.shape[0] - 1)
    tri_zone = zm[px[:, 1], px[:, 0], :len(zone_names)]

    order = np.argsort(labels, kind='stable')
    tris, labels, tri_zone, tri_center = tris[order], labels[order], tri_zone[order], tri_center[order]
    parts, start = [], 0
    for p in range(n):
        m = labels == p
        cnt = int(m.sum())
        z = tri_zone[m].mean(0)
        parts.append({
            'start': start * 3, 'count': cnt * 3,
            'zone': zone_names[int(z.argmax())] if z.max() > 0.2 else None,
            'center': [round(float(c), 5) for c in tri_center[m].mean(0)],
        })
        start += cnt

    # write reordered (possibly shortened) index buffer back in place
    if idx_stride != idx_dt.itemsize:
        raise SystemExit(f'{sid}: strided index buffers not supported')
    flat = tris.astype(idx_dt).ravel()
    buf[idx_off:idx_off + flat.nbytes] = flat.tobytes()
    g['accessors'][prim['indices']]['count'] = int(flat.size)
    (d / 'scene.bin').write_bytes(bytes(buf))
    (d / 'scene.gltf').write_text(json.dumps(g, separators=(',', ':')))

    pf = d / 'parts.json'
    if n >= MIN_PARTS:
        pf.write_text(json.dumps({'parts': parts}, indent=1))
        print(f'{sid}: {n} parts', sorted({p["zone"] for p in parts if p["zone"]}))
    else:
        pf.unlink(missing_ok=True)
        print(f'{sid}: {n} part(s), not explodable')


if __name__ == '__main__':
    ids = sys.argv[1:] or sorted(p.name for p in MODELS.iterdir() if p.is_dir())
    for sid in ids:
        process(sid)
