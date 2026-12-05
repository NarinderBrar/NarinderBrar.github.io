#!/usr/bin/env python3
"""Cover illustration for Zenoh Motion Stacks (projects/img/zenoh-motion.jpg), drawn in code.

A robot's-eye debug view of what the two stacks do: zms_navigation (an occupancy map with a costmap
halo, an A* global plan, the robot with its LiDAR scan and a goal pose) and zms_manipulation (an arm
planning a grasp), with the Zenoh key expressions they exchange through the router.

    python3 site/tools/make_zenoh_art.py
"""
import heapq, math, random
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'projects' / 'img' / 'zenoh-motion.jpg'
S = 2                                   # supersampling
W, H = 1600 * S, 1000 * S
BG = (7, 8, 11)
CYAN, ORANGE, GREEN, MAGENTA, TEXT, DIM = (61, 214, 255), (255, 107, 61), (95, 224, 138), (200, 90, 255), (233, 236, 243), (138, 147, 168)
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'
FONTB = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf'
font = lambda px, bold=False: ImageFont.truetype(FONTB if bold else FONT, px * S)
random.seed(7)

# ------------------------------------------------------------------ occupancy map (cells)
C = 11 * S                              # cell size, px
GW, GH = 96, 84                         # grid size, cells
OX, OY = 50 * S, 70 * S                 # map origin, px
occ = np.zeros((GH, GW), np.uint8)      # 1 = wall


def wall(x0, y0, x1, y1):
    occ[min(y0, y1):max(y0, y1) + 1, min(x0, x1):max(x0, x1) + 1] = 1


# outer walls and rooms, with door gaps
wall(2, 2, 93, 2); wall(2, 81, 93, 81); wall(2, 2, 2, 81); wall(93, 2, 93, 81)
wall(2, 30, 30, 30); wall(38, 30, 60, 30); wall(68, 30, 93, 30)
wall(34, 2, 34, 13); wall(34, 20, 34, 30)
wall(60, 30, 60, 48); wall(60, 56, 60, 81)
wall(2, 56, 22, 56); wall(30, 56, 60, 56)
wall(78, 30, 78, 40); wall(78, 47, 78, 62)
# furniture blobs
for (x, y, w, h) in [(8, 8, 9, 5), (44, 8, 6, 10), (70, 10, 12, 4), (12, 38, 5, 9), (42, 40, 9, 5), (84, 66, 5, 8), (14, 66, 8, 5), (66, 64, 6, 6)]:
    occ[y:y + h, x:x + w] = 1
# distance to the nearest wall (cells), for the costmap halo
dist = np.full(occ.shape, 99.0)
ys, xs = np.nonzero(occ)
yy, xx = np.mgrid[0:GH, 0:GW]
for y, x in zip(ys, xs):
    d = np.hypot(yy - y, xx - x)
    np.minimum(dist, d, out=dist)


def astar(a, b):
    INF = 1e9
    g = {a: 0.0}; prev = {}; pq = [(0, a)]
    while pq:
        _, cur = heapq.heappop(pq)
        if cur == b: break
        cx, cy = cur
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                if not dx and not dy: continue
                nx, ny = cx + dx, cy + dy
                if not (0 <= nx < GW and 0 <= ny < GH) or dist[ny, nx] < 2.5: continue
                cost = math.hypot(dx, dy) * (1 + 6 * max(0, 5 - dist[ny, nx]) / 5)   # keep away from walls
                ng = g[cur] + cost
                if ng < g.get((nx, ny), INF):
                    g[(nx, ny)] = ng; prev[(nx, ny)] = cur
                    heapq.heappush(pq, (ng + math.hypot(b[0] - nx, b[1] - ny), (nx, ny)))
    path = [b]
    while path[-1] != a: path.append(prev[path[-1]])
    return path[::-1]


def chaikin(pts, n=3):
    for _ in range(n):
        out = [pts[0]]
        for p, q in zip(pts, pts[1:]):
            out += [(0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]), (0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1])]
        out.append(pts[-1]); pts = out
    return pts


start, goal = (14, 18), (72, 74)
path = chaikin([(x + 0.5, y + 0.5) for x, y in astar(start, goal)][::2] + [(goal[0] + 0.5, goal[1] + 0.5)], 3)
px = lambda p: (OX + p[0] * C, OY + p[1] * C)

img = Image.new('RGB', (W, H), BG)
d = ImageDraw.Draw(img)
# faint world grid
for x in range(0, W, 40 * S): d.line([(x, 0), (x, H)], fill=(13, 16, 23), width=S)
for y in range(0, H, 40 * S): d.line([(0, y), (W, y)], fill=(13, 16, 23), width=S)
# map: free space, costmap halo (magenta -> blue), walls
for y in range(GH):
    for x in range(GW):
        x0, y0 = OX + x * C, OY + y * C
        if occ[y, x]:
            d.rectangle([x0, y0, x0 + C - 1, y0 + C - 1], fill=(214, 224, 240))
        else:
            k = max(0.0, 1 - dist[y, x] / 6)
            col = tuple(int(16 + (m - 16) * k * 0.55) for m in (MAGENTA if k > 0.55 else (60, 110, 255)))
            d.rectangle([x0, y0, x0 + C - 1, y0 + C - 1], fill=col if k > 0 else (16, 20, 28))
# global plan with a glow
glow = Image.new('RGB', (W, H), (0, 0, 0)); gd = ImageDraw.Draw(glow)
gd.line([px(p) for p in path], fill=ORANGE, width=14 * S, joint='curve')
img = Image.composite(img, img, Image.new('L', (W, H), 0))
img = Image.fromarray(np.minimum(255, np.asarray(img, np.int16) + np.asarray(glow.filter(ImageFilter.GaussianBlur(10 * S)), np.int16) // 2).astype(np.uint8))
d = ImageDraw.Draw(img)
d.line([px(p) for p in path], fill=ORANGE, width=3 * S, joint='curve')
# robot partway along the plan
ri = int(len(path) * 0.42)
rp, rq = path[ri], path[ri + 6]
heading = math.atan2(rq[1] - rp[1], rq[0] - rp[0])
# LiDAR: rays to the first wall, hit points coloured by range
for k in range(0, 360, 2):
    a = math.radians(k)
    for step in np.arange(0.5, 26, 0.25):
        x, y = rp[0] + math.cos(a) * step, rp[1] + math.sin(a) * step
        if not (0 <= int(x) < GW and 0 <= int(y) < GH) or occ[int(y), int(x)]:
            break
    t = min(1, step / 26)
    col = tuple(int(c0 + (c1 - c0) * t) for c0, c1 in zip((255, 80, 80), CYAN))
    d.line([px(rp), px((x, y))], fill=tuple(int(c * 0.16) for c in col), width=S)
    hx, hy = px((x, y)); d.ellipse([hx - 3 * S, hy - 3 * S, hx + 3 * S, hy + 3 * S], fill=col)
# local plan (short, green) and footprint
d.line([px(p) for p in path[ri:ri + 14]], fill=GREEN, width=4 * S)
cx, cy = px(rp); r = 2.2 * C
d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(10, 14, 20), outline=CYAN, width=3 * S)
d.line([(cx, cy), (cx + math.cos(heading) * r * 1.6, cy + math.sin(heading) * r * 1.6)], fill=CYAN, width=4 * S)
# goal pose
gx, gy = px((goal[0] + 0.5, goal[1] + 0.5))
for rr, w in ((2.6 * C, 3), (1.4 * C, 2)): d.ellipse([gx - rr, gy - rr, gx + rr, gy + rr], outline=GREEN, width=w * S)
d.polygon([(gx - 1.5 * C, gy), (gx + 2.6 * C, gy), (gx + 1.6 * C, gy - 0.8 * C)], fill=GREEN)
d.text((OX, OY - 34 * S), 'zms_navigation', font=font(20, True), fill=TEXT)
d.text((OX + 230 * S, OY - 31 * S), 'occupancy · costmap · A* plan · LiDAR', font=font(14), fill=DIM)
d.text((gx - 40 * S, gy + 3 * C), 'goal', font=font(14), fill=GREEN)

# ------------------------------------------------------------------ arm panel (side view)
AX0, AY0 = 1150 * S, 70 * S
d.rounded_rectangle([AX0, AY0, W - 50 * S, 600 * S], radius=14 * S, outline=(34, 40, 56), width=2 * S, fill=(11, 13, 19))
d.text((AX0 + 24 * S, AY0 + 20 * S), 'zms_manipulation', font=font(20, True), fill=TEXT)
d.text((AX0 + 24 * S, AY0 + 50 * S), 'IK · trajectory · grasp', font=font(14), fill=DIM)
base = (AX0 + 120 * S, 520 * S)
d.line([(AX0 + 30 * S, base[1] + 18 * S), (W - 80 * S, base[1] + 18 * S)], fill=(40, 46, 62), width=3 * S)
d.rectangle([base[0] - 34 * S, base[1] - 6 * S, base[0] + 34 * S, base[1] + 18 * S], fill=(40, 46, 62))
L1, L2, L3 = 170 * S, 140 * S, 60 * S


def arm(q1, q2, q3):
    p0 = (base[0], base[1] - 6 * S)
    p1 = (p0[0] + L1 * math.cos(q1), p0[1] - L1 * math.sin(q1))
    p2 = (p1[0] + L2 * math.cos(q1 + q2), p1[1] - L2 * math.sin(q1 + q2))
    p3 = (p2[0] + L3 * math.cos(q1 + q2 + q3), p2[1] - L3 * math.sin(q1 + q2 + q3))
    return p0, p1, p2, p3


# planned end-effector trajectory (dotted arc) from a few intermediate poses
poses = [arm(1.75 - 0.75 * t, -0.95 - 0.55 * t, -0.55 - 0.15 * t) for t in np.linspace(0, 1, 40)]
for k, pz in enumerate(poses[::2]):
    x, y = pz[3]; d.ellipse([x - 3 * S, y - 3 * S, x + 3 * S, y + 3 * S], fill=tuple(int(c * (0.3 + 0.7 * k / 20)) for c in ORANGE))
for pz, a in ((poses[0], 0.25), (poses[20], 0.4)):              # ghosts of earlier poses
    d.line(pz, fill=tuple(int(c * a) for c in CYAN), width=10 * S, joint='curve')
p = poses[-1]
d.line(p, fill=(210, 222, 240), width=16 * S, joint='curve')
d.line(p, fill=CYAN, width=4 * S, joint='curve')
for j in p[:3]: d.ellipse([j[0] - 11 * S, j[1] - 11 * S, j[0] + 11 * S, j[1] + 11 * S], fill=(10, 14, 20), outline=CYAN, width=3 * S)
# gripper + target object
ex, ey = p[3]; a = math.atan2(p[2][1] - ey, p[2][0] - ex)
for s in (-1, 1):
    ox, oy = math.cos(a + s * 1.2) * 22 * S, math.sin(a + s * 1.2) * 22 * S
    d.line([(ex, ey), (ex + ox, ey + oy)], fill=CYAN, width=4 * S)
obj = (ex - 4 * S, ey + 16 * S)
d.rounded_rectangle([obj[0] - 26 * S, obj[1], obj[0] + 26 * S, base[1] + 18 * S], radius=5 * S, outline=GREEN, width=3 * S)
f = font(13); d.text((min(obj[0] - d.textlength('grasp target', font=f) / 2, W - 50 * S - 16 * S - d.textlength('grasp target', font=f)), base[1] + 30 * S), 'grasp target', font=f, fill=GREEN)

# ------------------------------------------------------------------ Zenoh: key expressions through the router
ZX, ZY = AX0, 640 * S
d.rounded_rectangle([ZX, ZY, W - 50 * S, 930 * S], radius=14 * S, outline=(34, 40, 56), width=2 * S, fill=(11, 13, 19))
d.text((ZX + 24 * S, ZY + 20 * S), 'zenoh', font=font(20, True), fill=TEXT)
d.text((ZX + 120 * S, ZY + 23 * S), 'pub/sub · no ROS', font=font(14), fill=DIM)
hub = ((ZX + W - 50 * S) // 2, ZY + 165 * S)   # centre of the panel
keys = [('nav/scan', CYAN, -1), ('nav/cmd_vel', ORANGE, -1), ('nav/goal', GREEN, -1),
        ('arm/joints', CYAN, 1), ('arm/traj', ORANGE, 1), ('arm/grasp', GREEN, 1)]
f = font(12)
# arm length chosen so the widest label still fits inside the panel
arm = (W - 50 * S - ZX) // 2 - 18 * S - 14 * S - max(d.textlength(n, font=f) for n, _, _ in keys)
for k, (name, col, side) in enumerate(keys):
    i = k % 3
    x = hub[0] + side * arm; y = hub[1] - 70 * S + i * 70 * S
    d.line([hub, (x, y)], fill=tuple(int(c * 0.55) for c in col), width=2 * S)
    d.ellipse([x - 6 * S, y - 6 * S, x + 6 * S, y + 6 * S], fill=col)
    tw = d.textlength(name, font=f)
    d.text((x + 14 * S if side > 0 else x - 14 * S - tw, y - 8 * S), name, font=f, fill=TEXT)
d.ellipse([hub[0] - 30 * S, hub[1] - 30 * S, hub[0] + 30 * S, hub[1] + 30 * S], fill=(16, 20, 28), outline=MAGENTA, width=3 * S)
f = font(12, True); d.text((hub[0] - d.textlength('zenohd', font=f) / 2, hub[1] - 8 * S), 'zenohd', font=f, fill=TEXT)

img = img.resize((W // S, H // S), Image.LANCZOS)
OUT.parent.mkdir(parents=True, exist_ok=True)
img.save(OUT, quality=88, optimize=True, progressive=True)
print('wrote', OUT, img.size)
