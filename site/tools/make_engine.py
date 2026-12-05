"""Convert "V6 car engine with engine [MoreThem]" (glTF) into particle targets for the hero's Engine stage.

Model: "V6 car engine with engine [MoreThem]" by Blendoriano, CC BY 4.0
https://sketchfab.com/3d-models/v6-car-engine-with-engine-morethem-7309cf5e6b07435c962f954513ca170e

The source scene holds the assembled engine plus a second, disassembled copy laid out on the floor.
Only the assembled engine is kept; every top-level part becomes one rigid "piece" that flies in
from an exploded layout and joins the engine.

Outputs (site/models/engine/):
  mesh.json   chunk table (one chunk per material: texture names, roughness/metalness) + labels
  mesh.bin    per chunk: int16 positions (same bounds as points), int8 normals (xyz + pad), uint16 uvs,
              uint8 part id, uint16/uint32 indices (each block padded to 4 bytes). Simplified by vertex clustering (UV seams and hard edges kept)
  tex/*.jpg   base colour (1024 px) and normal maps (512 px)
  points.bin  uint32 count, uint32 parts, float32 min[3], float32 max[3],
              int16 xyz[count*3] (quantised to bounds), int8 normal[count*3], uint8 rgb[count*3], uint8 part[count],
              then per part float32 [offset x, y, z, delay s]  (exploded offset in normalised units, assembly start time)

usage: python3 site/tools/make_engine.py [folder with scene.gltf, default hero_models/…] [points] [cell size]
"""
import json, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image

# source models live in hero_models/ at the repo root (not served by the site)
src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / 'hero_models' / 'v6_car_engine_with_engine_morethem'
NPTS = int(sys.argv[2]) if len(sys.argv) > 2 else 90000
out = Path(__file__).resolve().parents[1] / 'models' / 'engine'
out.mkdir(parents=True, exist_ok=True)

g = json.loads((src / 'scene.gltf').read_text())
buf = (src / g['buffers'][0]['uri']).read_bytes()
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

def acc(i):
    a = g['accessors'][i]; bv = g['bufferViews'][a['bufferView']]
    dt = np.dtype(CT[a['componentType']]); n = NC[a['type']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride', 0) or dt.itemsize * n
    raw = np.frombuffer(buf, np.uint8, stride * (a['count'] - 1) + dt.itemsize * n, off)
    arr = np.lib.stride_tricks.as_strided(raw, (a['count'], dt.itemsize * n), (stride, 1)).copy().view(dt).reshape(a['count'], n)
    return arr.reshape(-1).astype(np.int64) if a['type'] == 'SCALAR' else arr.astype(np.float64)

def local(node):
    if 'matrix' in node: return np.array(node['matrix']).reshape(4, 4).T
    M = np.eye(4)
    if 'scale' in node: M = np.diag([*node['scale'], 1]) @ M
    if 'rotation' in node:
        x, y, z, w = node['rotation']
        R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        R4 = np.eye(4); R4[:3, :3] = R; M = R4 @ M
    if 'translation' in node: T = np.eye(4); T[:3, 3] = node['translation']; M = T @ M
    return M

# descend to the FBX RootNode, whose children are the parts
ni, W = g['scenes'][g.get('scene', 0)]['nodes'][0], np.eye(4)
while True:
    node = g['nodes'][ni]; W = W @ local(node)
    if node.get('name') == 'RootNode': break
    ni = node['children'][0]

tex_cache = {}
def base_tex(mi):
    m = g['materials'][mi]; pb = m.get('pbrMetallicRoughness', {})
    col = np.array(pb.get('baseColorFactor', [1, 1, 1, 1])[:3])
    t = pb.get('baseColorTexture')
    if t is None: return None, col
    img = g['textures'][t['index']]['source']
    if img not in tex_cache:
        im = Image.open(src / g['images'][img]['uri']).convert('RGB')
        if max(im.size) > 1024: im = im.resize((1024, 1024), Image.BILINEAR)
        tex_cache[img] = np.asarray(im).astype(np.float64) / 255
    return tex_cache[img], col

parts = []  # name, [(tris[n,3,3], uvs[n,3,2], normals[n,3,3], pix, col)]
def collect(ni, parent, prims):
    node = g['nodes'][ni]; Wn = parent @ local(node)
    if 'mesh' in node:
        N3 = np.linalg.inv(Wn[:3, :3]).T
        for p in g['meshes'][node['mesh']]['primitives']:
            pos = acc(p['attributes']['POSITION']); pos = (np.c_[pos, np.ones(len(pos))] @ Wn.T)[:, :3]
            nrm = acc(p['attributes']['NORMAL']) @ N3.T if 'NORMAL' in p['attributes'] else np.zeros_like(pos)
            uv = acc(p['attributes']['TEXCOORD_0']) if 'TEXCOORD_0' in p['attributes'] else np.zeros((len(pos), 2))
            idx = (acc(p['indices']) if 'indices' in p else np.arange(len(pos))).reshape(-1, 3)
            pix, col = base_tex(p['material']) if 'material' in p else (None, np.array([0.7, 0.7, 0.7]))
            prims.append((pos[idx], uv[idx], nrm[idx], pix, col, p.get('material', -1)))
    for c in node.get('children', []): collect(c, Wn, prims)

for c in node['children']:
    prims = []; collect(c, W, prims)
    if prims: parts.append((g['nodes'][c]['name'], prims))

# keep the assembled engine: parts lying on the floor (y ~ 0.33) or outside the engine's footprint are the spare copy
def bounds(prims):
    P = np.concatenate([t.reshape(-1, 3) for t, *_ in prims]); return P.min(0), P.max(0)
SPARE = {'Cylinder.030'}   # a floor copy that sits inside the footprint
BLOCK = 'Cube.005'
keep = []
for name, prims in parts:
    lo, hi = bounds(prims); c = (lo + hi) / 2
    inside = 0.25 < c[0] < 1.7 and -0.3 < c[2] < 0.33 and name not in SPARE
    if inside: keep.append((name, prims, c))
print(f'parts {len(parts)}, assembled {len(keep)}')

allP = np.concatenate([t.reshape(-1, 3) for _, prims, _ in keep for t, *_ in prims])
lo, hi = allP.min(0), allP.max(0)
centre = (lo + hi) / 2
scale = 2.0 / (np.linalg.norm(hi - lo) / 2)          # half-diagonal -> 2 units
print('bounds', lo.round(3), hi.round(3))

# surface samples per part, proportional to area
areas = []
for _, prims, _ in keep:
    for T, *_ in prims: areas.append(np.linalg.norm(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]), axis=1) / 2)
tot = sum(a.sum() for a in areas)
rng = np.random.default_rng(7)
pts, nrms, cols, pid = [], [], [], []
k = 0
for pi, (_, prims, _) in enumerate(keep):
    for T, UV, NR, pix, col, _ in prims:
        A = areas[k]; k += 1
        n = int(round(NPTS * A.sum() / tot))
        if n == 0 or A.sum() == 0: continue
        sel = rng.choice(len(T), n, p=A / A.sum())
        r1, r2 = rng.random(n), rng.random(n); s = np.sqrt(r1)
        w = np.stack([1 - s, s * (1 - r2), s * r2], 1)[:, :, None]
        pts.append((T[sel] * w).sum(1))
        nv = (NR[sel] * w).sum(1); nrms.append(nv / np.maximum(np.linalg.norm(nv, axis=1, keepdims=True), 1e-9))
        if pix is None: cols.append(np.tile(col, (n, 1)))
        else:
            uv = (UV[sel] * w).sum(1) % 1.0; h, wd = pix.shape[:2]
            cols.append(pix[(uv[:, 1] * (h - 1)).astype(int), (uv[:, 0] * (wd - 1)).astype(int)] * col)
        pid.append(np.full(n, pi))
pts, nrms, cols, pid = map(np.concatenate, (pts, nrms, cols, pid))
perm = rng.permutation(len(pts)); pts, nrms, cols, pid = pts[perm], nrms[perm], cols[perm], pid[perm]

# exploded layout: every part is pushed out from the engine centre (upwards more than sideways),
# and parts join from the inside out: block first, then crank and pistons, heads, covers, belts, pulleys
C = np.array([c for *_, c in keep])
size = np.array([np.ptp(np.concatenate([t.reshape(-1, 3) for t, *_ in prims]), 0).max() for _, prims, _ in keep])
d = (C - centre) * scale
dist = np.linalg.norm(d * [1, 1.6, 1], axis=1)
key = d[:, 1] + 0.45 * np.hypot(d[:, 0], d[:, 2]) - size * scale * 0.3   # bottom-up, inside-out, big parts early
key[[n for n, *_ in keep].index(BLOCK)] = -1e9   # the block first
order = np.argsort(key)
delay = np.empty(len(keep)); delay[order] = np.linspace(0.0, 4.2, len(keep))
dirs = d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6)
dirs[:, 1] = np.abs(dirs[:, 1]) * 0.8 + 0.35          # everything rises up out of the engine
dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
mag = 0.9 + 1.3 * np.clip(dist / dist.max(), 0, 1)
off = dirs * mag[:, None]
off[order[0]] = [0, -0.6, 0]                         # the block rises from below
print('order:', ' '.join(keep[i][0] for i in order))

lo_n, hi_n = (lo - centre) * scale, (hi - centre) * scale
q = np.round(((pts - centre) * scale - lo_n) / (hi_n - lo_n) * 65535 - 32768).astype(np.int16)
nq = np.clip(np.round(nrms * 127), -127, 127).astype(np.int8)
cq = np.clip(np.round(cols * 255), 0, 255).astype(np.uint8)
with open(out / 'points.bin', 'wb') as f:
    f.write(struct.pack('<II6f', len(pts), len(keep), *lo_n, *hi_n))
    f.write(q.tobytes()); f.write(nq.tobytes()); f.write(cq.tobytes()); f.write(pid.astype(np.uint8).tobytes())
    f.write(b'\0' * ((-f.tell()) % 4))
    f.write(np.c_[off, delay].astype(np.float32).tobytes())

# ------------------------------------------------------------------ solid mesh
# Vertex clustering: vertices that share a grid cell, a UV cell and a normal bin collapse into one, so UV
# seams and hard edges survive. Hidden internals (crank, pistons, rods) get a coarser grid.
INTERNAL = ('Piston', 'Bielle', 'Cylinder.025')
H = float(sys.argv[3]) if len(sys.argv) > 3 else 0.018            # cell size in normalised units (engine ~3.5 long)
(out / 'tex').mkdir(exist_ok=True)
def save_tex(ti, name, size):
    img = g['textures'][ti]['source']
    im = Image.open(src / g['images'][img]['uri']).convert('RGB')
    if max(im.size) > size: im = im.resize((size, size), Image.LANCZOS)
    im.save(out / 'tex' / name, quality=85, optimize=True, progressive=True)
    return name

def cluster(T, UV, NR, h):
    P = T.reshape(-1, 3); U = UV.reshape(-1, 2); N = NR.reshape(-1, 3)
    N = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    key = np.c_[np.floor(P / h), np.floor(U * 96), np.round(N * 1.4)].astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.reshape(-1)
    m = inv.max() + 1; cnt = np.bincount(inv, minlength=m)[:, None]
    avg = lambda A: np.stack([np.bincount(inv, A[:, k], m) for k in range(A.shape[1])], 1) / cnt
    VP, VU, VN = avg(P), avg(U), avg(N)
    VN /= np.maximum(np.linalg.norm(VN, axis=1, keepdims=True), 1e-9)
    F = inv.reshape(-1, 3)
    F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])]
    F = np.unique(F, axis=0)
    return VP, VU, VN, F

chunks = {}
src_tris = 0
for pi, (name, prims, _) in enumerate(keep):
    h = H * (3.0 if name.startswith(INTERNAL) else 1.0)
    for T, UV, NR, _, _, mi in prims:
        src_tris += len(T)
        VP, VU, VN, F = cluster((T - centre) * scale, UV, NR, h)
        chunks.setdefault(mi, []).append((VP, VU, VN, F, pi))

table, body, off_b, tris = [], bytearray(), 0, 0
def put(b):
    global off_b, body
    body += b; off_b += len(b); pad = (-off_b) % 4; body += b'\0' * pad; off_b += pad
for mi, L in chunks.items():
    m = g['materials'][mi]; pb = m.get('pbrMetallicRoughness', {})
    VP = np.concatenate([l[0] for l in L]); VU = np.concatenate([l[1] for l in L]); VN = np.concatenate([l[2] for l in L])
    PID = np.concatenate([np.full(len(l[0]), l[4]) for l in L])
    F, base = [], 0
    for l in L: F.append(l[3] + base); base += len(l[0])
    F = np.concatenate(F).astype(np.uint32); tris += len(F)
    entry = {'name': m['name'], 'verts': len(VP), 'index': F.size, 'offset': off_b,
             'color': [round(c, 4) for c in pb.get('baseColorFactor', [1, 1, 1, 1])[:3]]}
    if 'baseColorTexture' in pb: entry['map'] = save_tex(pb['baseColorTexture']['index'], f'{m["name"]}_c.jpg', 1024)
    if 'normalTexture' in m: entry['normalMap'] = save_tex(m['normalTexture']['index'], f'{m["name"]}_n.jpg', 512)
    # constant roughness / metalness from the packed texture (G = roughness, B = metalness)
    if 'metallicRoughnessTexture' in pb:
        img = g['textures'][pb['metallicRoughnessTexture']['index']]['source']
        mr = np.asarray(Image.open(src / g['images'][img]['uri']).convert('RGB').resize((64, 64))).reshape(-1, 3).mean(0) / 255
        entry['roughness'], entry['metalness'] = round(float(mr[1]), 3), round(float(mr[2]), 3)
    put(np.round((VP - lo_n) / (hi_n - lo_n) * 65535 - 32768).astype(np.int16).tobytes())
    put(np.c_[np.clip(np.round(VN * 127), -127, 127), np.zeros(len(VN))].astype(np.int8).tobytes())
    put(np.round(np.clip(VU, 0, 1) * 65535).astype(np.uint16).tobytes())
    put(PID.astype(np.uint8).tobytes())
    entry['i32'] = len(VP) > 65535
    put(F.astype(np.uint32 if entry['i32'] else np.uint16).tobytes())
    table.append(entry)
(out / 'mesh.bin').write_bytes(bytes(body))

# annotation labels: anchored on the part's outward-facing surface (centre for hidden internals)
LABELS = {
    'Cube.005': ('Engine block', 0), 'Plane.003': ('Oil pan', 0), 'Cylinder.025': ('Crankshaft', 1),
    'Piston1.002': ('Pistons ×6', 1), 'Bielle_Sup.002': ('Connecting rods', 1), 'Plane.001': ('Cylinder head', 0),
    'Cylinder.002': ('Camshafts', 1), 'Plane.010': ('Valve cover', 0), 'Cylinder.028': ('Exhaust manifold', 0),
    'PLUG_LOW.003': ('Spark plugs', 0), 'Plane.008': ('Timing belt', 0), 'hute_pulley_crank.002': ('Crank pulley', 0),
    'Cylinder.040': ('Air filter', 0), 'hute_gearbox.001': ('Gearbox', 0),
}
names = [n for n, *_ in keep]
labels = []
for nm, (text, internal) in LABELS.items():
    if nm not in names: print('label part missing:', nm); continue
    i = names.index(nm); P = (pts[pid == i] - centre) * scale
    c = P.mean(0)
    if internal: a = c
    else:
        out_dir = c - [0, -0.3, 0]; out_dir /= np.linalg.norm(out_dir) + 1e-9
        a = P[np.argmax(P @ out_dir)] * 0.6 + c * 0.4
        a = P[np.argmin(np.linalg.norm(P - a, axis=1))]
    labels.append({'text': text, 'part': i, 'at': a.round(4).tolist(), 'internal': bool(internal), 'delay': round(float(delay[i]), 3)})

(out / 'mesh.json').write_text(json.dumps({'min': lo_n.round(5).tolist(), 'max': hi_n.round(5).tolist(), 'chunks': table, 'labels': labels}, indent=1))
print(f'mesh: {src_tris} -> {tris} tris, {(out / "mesh.bin").stat().st_size / 1e6:.2f} MB, tex {sum(f.stat().st_size for f in (out / "tex").iterdir()) / 1e6:.2f} MB')
(out / 'LICENSE.txt').write_text((src / 'license.txt').read_text())
print(f'points {len(pts)}, parts {len(keep)}, {(out / "points.bin").stat().st_size / 1e6:.2f} MB')
