#!/usr/bin/env python3
"""Design-work galleries: Designing-Work/Albums (a Google Photos export) -> design/*.html.

Sorts every image into an area by its file name (and album), drops duplicates (the export holds
"x.jpg", "x(1).jpg", thumbnails and "_full" versions of the same picture: perceptual hash, keep the
largest), writes web copies (full resolution + 560 px thumbnails, WebP) to design/img/<area>/, and generates
design/index.html plus one page per area.

    python3 site/tools/make_design.py [albums_dir]
"""
import html, json, re, sys
from pathlib import Path
from PIL import Image, ImageFile

Image.MAX_IMAGE_PIXELS = None
ImageFile.LOAD_TRUNCATED_IMAGES = True       # one export file is cut short by a few bytes
ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'Designing-Work' / 'Albums'
OUT = ROOT / 'design'
BIG, THUMB = 4096, 560          # BIG: no original is larger, so the viewer shows every image at full resolution

# areas, in page order. `intro` is first person: what I do / did (site rule for capability copy).
AREAS = [
    ('architecture', 'Architecture & interiors',
     'I model and render buildings and interiors: homes, institutions, temples and floor-plan cut-aways, '
     'lit and textured for presentation, plus street and city environments for real-time use.'),
    ('product', 'Product & watch visualisation',
     'I model and render products for catalogues and campaigns: watch cases, dials, straps and packaging, '
     'speakers, instruments, machinery and wrap designs, with studio lighting and close-up detail.'),
    ('vehicles', 'Vehicles & hard-surface',
     'I build vehicles and hard-surface models: fighter jets, military trucks, sports cars and SUVs, '
     'concept hover-bikes and vehicle interiors, from clay renders to finished look-dev.'),
    ('characters', 'Characters, rigging & animation',
     'I sculpt, texture, rig and animate characters: ZBrush sculpts, game-ready heroes with skin and outfit '
     'variations, facial and body rigs, and stylised characters for animated shorts and films.'),
    ('games', 'Games & interactive',
     'I design and build games and interactive apps: 3D action prototypes, city and level environments, '
     'sports cinematics, mobile and puzzle games, driving and safety simulators and e-learning modules.'),
    ('graphic', 'Graphic, UI & web design',
     'I design brand and marketing graphics and app interfaces: logos, packaging, business cards, magazine '
     'covers, healthcare app UI, presentation visuals and promotional websites.'),
    ('vfx', 'VFX & look-dev',
     'I create visual effects and look-dev: particle and energy effects, procedural fire and glow, '
     'environment lighting studies and compositing.'),
]
AREA_IDS = [a[0] for a in AREAS]

# left out: watermarked stock copies (not publishable as-is)
SKIP = {'Brar Art Works/image_1.jpg'}

# (area, regex on the file name); first match wins. Album-specific rules use "album/name".
RULES = [
    ('characters', r'^UnderConstruction/(ZBrush|char_|image|render)'),
    ('games', r'^UnderConstruction/'),                                   # sports cinematics, posters
    ('vfx', r'/vfx_'),
    ('graphic', r'/(graphics_|Care View|Welcome to Pharm|Gluten Free|Corporate Event|Guest Seating|Personality Types|Citroen|barberApp|GOD SENT)'),
    ('architecture', r'/(arc_|Room1|tuuu|Punjabi HOme|highResRenders|FinalRender)'),
    ('vehicles', r'/(Airplanes|model_1[5-9]|model_2[01]|Ferrari|Back_Render|Front_Render|Inside vehicle|rider\d)'),
    ('characters', r'/(JimRig|clientRig|SaggersChar|bear|books?\d|laurali|model_1[4]|model_22|ill_|movie_|Lace|TheWater)'),
    ('product', r'/(1329_|660_|4dd4|CategoryPgBanner|TW|T2P|eta_|leatherStrap|Image\d|image[\d_.]|NoahNato|whiteRender|wirerender|model_\d|model_1[0-3]|KombiWrap|web_1_small|Car protection)'),
    ('games', r'/(GTA|Gaddira|Hungry Spider|Rolling Ball|InversMan|ScreenShot|game_|chilli|fourballs|Memory Game|Electronic Ball|FruitsAndBaskets|CrossTheRoad|Capture the Mosq|oslodclo|level_|Gwar|Shezar|ChitraKra|Traffic Signals|Saggers|The Flour Sack|newConcept|[Ss]hot_)'),
]

# captions for file-name groups worth naming (generic names like arc_3 / model_7 get none)
CAPTIONS = {
    'Punjabi HOme': 'Punjabi village home', 'Airplanes_Harrier_fighter_render': 'Harrier jump jet', 'model_15': 'Harrier jump jet',
    'model_16': 'M977 HEMTT truck', 'model_17': 'Ferrari F430', 'Ferrari_f430_Render': 'Ferrari F430', 'model_18': 'Audi Q5',
    'Back_Render': 'Audi Q5', 'Front_Render': 'Audi Q5', 'model_19': 'Sedan, clay render', 'model_20': 'Luxury saloon, clay render',
    'model_21': 'Saloon, clay render', 'Inside vehicle 3D environment': 'Vehicle interior', 'rider1': 'Hover-bike concept',
    'rider2': 'Hover-bike concept', 'rider3': 'Hover-bike concept', 'model_14': 'Buddha statue', 'model_22': 'Insect model',
    'JimRig': 'Character rig', 'clientRig': 'Character rig', 'SaggersChar': 'Game characters', 'ZBrush Document': 'ZBrush sculpt',
    'char_': 'Game hero variations', 'render': 'Character look-dev', 'Lace': 'Animated short', 'TheWater': 'Animated short',
    'movie_': 'Animated film still', 'laurali': 'Mermaid character', 'bear': 'Bear character', 'books': 'Book characters',
    'book': 'Book characters', 'ill_': 'Character illustration', 'GTA Sample Prototype': '3D action game prototype',
    'Gaddira': 'Gaddira (Niku Games)', 'Hungry Spider': 'Hungry Spider', 'Rolling Ball': 'Rolling Ball', 'InversMan': 'InversMan',
    'Saggers': 'City environment', 'level_': 'Level environment', 'level_10_th': 'Roulette game', 'Shezar Web Technologies': 'Driving simulator',
    'Traffic Signals and Turns': 'Road-safety e-learning', 'Capture the Mosquitoes': 'Capture the Mosquitoes', 'CrossTheRoad': 'Cross the Road',
    'Memory Game': 'Memory game', 'Electronic Ball': 'Electronic Ball', 'FruitsAndBaskets': 'Fruits and Baskets', 'chilli': 'Adventure game',
    'ChitraKra': 'Particle drawing game', 'Poster_KF': 'KnightFury poster', 'ScreenShot1Composting': 'Flying sports game',
    'ScreenShot2Composting': 'Flying sports game', 'ScreenShot3Composting': 'Flying sports game', 'shot_': 'Sports cinematic',
    'Shot_': 'Sports cinematic', 'Shot_2b_Test': 'Sports cinematic', 'The Flour Sack': 'Shop scene', 'Gwar': 'Space game',
    'oslodclo-arcade-game-level-layout': 'Arcade level layout', 'game_1': 'Gaddira (Niku Games)', 'game_2': 'Scary Maze Game',
    'graphics_': 'Graphic design', 'Care View': 'CareView healthcare app', 'Welcome to Pharmspective’s': 'Pharmspective',
    'Gluten Free University': 'Gluten Free University', 'Corporate Event Planning': 'Event-planning e-learning',
    'Guest Seating and Décor': 'Event-planning e-learning', 'Personality Types of Successful Event Planners': 'Event-planning e-learning',
    'Citroen Lucky Draw Website': 'Citroën lucky-draw website', 'barberApp': 'Barber app UI', 'GOD SENT template': 'Presentation template',
    'leatherStrap': 'Watch strap', 'eta_': 'Chronograph dial', 'whiteRender': 'Watch dial', 'wirerender': 'Watch dial, wireframe',
    'KombiWrap': 'Vehicle wrap design', 'web_1_small': 'Vehicle wrap design', 'Car protection system': 'Car protection system',
    'model_1': 'Packaging', 'model_10': 'Speaker', 'model_11': 'Watch dial', 'model_12': 'Watch dial', 'model_13': 'Watch dial',
    'model_2': 'Mechanism', 'model_3': 'Glass vase', 'model_5': 'Extruder machine', 'model_6': 'Trumpet', 'model_7': 'Microphone',
    'model_8': 'Clock', 'model_9': 'Wooden toy', 'vfx_': 'VFX study', 'highResRenders': 'Street environment', 'arc_28': 'Golden Temple',
    'Room1': 'Bedroom interior', 'Room1_New': 'Bedroom interior', 'TW': 'Watch', 'T2P': 'Watch', 'Image': 'Watch', 'image': 'Watch',
}


def group_of(name):
    """file name -> caption-group key: strip extension, (n) copies, _full, trailing numbers."""
    s = re.sub(r'\.(jpe?g|png|gif|bmp)$', '', name, flags=re.I)
    s = re.sub(r'\(\d+\)$', '', s)
    s = re.sub(r'_full$', '', s)
    s = re.sub(r' - 000 \(.*$', '', s)
    return s


def caption(name):
    g = group_of(name)
    for k in (g, re.sub(r'[\d_]+$', '', g), re.sub(r'\d+$', '', g), re.sub(r'_\d+$', '', g)):
        if k in CAPTIONS: return CAPTIONS[k]
    for k in sorted(CAPTIONS, key=len, reverse=True):                   # prefix match ('TW2P85300_' -> 'TW')
        if g.startswith(k) and len(k) >= 2: return CAPTIONS[k]
    return ''


def ahash(im):
    g = im.convert('L').resize((16, 16), Image.BILINEAR)
    px = list(g.getdata()); m = sum(px) / len(px)
    return sum(1 << i for i, p in enumerate(px) if p > m)


def main():
    files = sorted(p for p in SRC.glob('*/*') if p.suffix.lower() in ('.jpg', '.jpeg', '.png', '.gif', '.bmp'))
    items = {a: [] for a in AREA_IDS}
    unsorted = []
    for p in files:
        key = f'{p.parent.name}/{p.name}'
        if key in SKIP: continue
        area = next((a for a, rx in RULES if re.search(rx, key)), None)
        if not area: unsorted.append(key); continue
        try:
            im = Image.open(p); im.load()
        except Exception as e:
            print('skip', key, e); continue
        if im.mode in ('P', 'LA', 'RGBA'):                                # flatten transparency onto white (product shots)
            im = im.convert('RGBA'); bg = Image.new('RGB', im.size, (255, 255, 255)); bg.paste(im, mask=im.split()[3]); im = bg
        else:
            im = im.convert('RGB')
        items[area].append({'src': p, 'key': key, 'im': im, 'h': ahash(im), 'px': im.width * im.height})
    if unsorted: print('UNSORTED:', *unsorted, sep='\n  ')

    manifest = {}
    for area in AREA_IDS:
        kept = []
        for it in sorted(items[area], key=lambda x: -x['px']):            # largest first, so duplicates keep the best copy
            if any(bin(it['h'] ^ k['h']).count('1') <= 10 for k in kept): continue
            kept.append(it)
        kept.sort(key=lambda x: x['key'].lower())
        d = OUT / 'img' / area; (d / 't').mkdir(parents=True, exist_ok=True)
        for old in list(d.glob('*.webp')) + list((d / 't').glob('*.webp')): old.unlink()
        out = []
        for n, it in enumerate(kept):
            slug = f'{n:03d}'
            im = it['im']
            b = im.copy(); b.thumbnail((BIG, BIG), Image.LANCZOS); b.save(d / f'{slug}.webp', 'WEBP', quality=86, method=6)
            t = im.copy(); t.thumbnail((THUMB, THUMB), Image.LANCZOS); t.save(d / 't' / f'{slug}.webp', 'WEBP', quality=74, method=6)
            out.append({'f': slug, 'w': b.width, 'h': b.height, 'tw': t.width, 'th': t.height, 'cap': caption(it['src'].name)})
        manifest[area] = out
        print(f'{area:13s} {len(items[area]):4d} images -> {len(out):4d} unique')
    write_pages(manifest)


# ------------------------------------------------------------------ pages
HEAD = '''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} · Narinder Pal Singh</title>
<meta name="description" content="{desc}">
<link rel="icon" href="../assets/images/favicon.ico">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap">
<link rel="stylesheet" href="design.css">
</head>
<body>
<header class="nav">
  <a class="brand" href="../index.html" aria-label="Back to the portfolio"><span class="brand-mark">N</span><span class="brand-name">Narinder Pal Singh</span></a>
  <nav class="nav-links" aria-label="Design areas">
    <a href="index.html"{cur_index}>All design</a>
{links}
  </nav>
  <a class="pill" href="../index.html">← Portfolio</a>
</header>
<main>
'''
FOOT = '''</main>
<footer class="foot"><a href="../index.html">← Back to the portfolio</a><span>© Narinder Pal Singh</span></footer>
<div class="lb" id="lb" hidden><button class="lb-x" aria-label="Close">✕</button><button class="lb-p" aria-label="Previous">‹</button><figure><img alt=""><figcaption></figcaption></figure><button class="lb-n" aria-label="Next">›</button></div>
<script src="design.js"></script>
</body>
</html>
'''


def nav(cur):
    cur_attr = ' aria-current="page"'
    return '\n'.join(f'    <a href="{a}.html"{cur_attr if a == cur else ""}>{html.escape(t.split(" &")[0].split(",")[0])}</a>'
                     for a, t, _ in AREAS)


def write_pages(manifest):
    esc = html.escape
    # overview
    cards = []
    for a, t, intro in AREAS:
        imgs = manifest[a]
        if not imgs: continue
        cover = imgs[len(imgs) // 3]
        strip = ''.join(f'<img src="img/{a}/t/{m["f"]}.webp" alt="" loading="lazy" width="{m["tw"]}" height="{m["th"]}">' for m in imgs[:4])
        cards.append(f'''  <a class="area" href="{a}.html">
    <div class="area-strip">{strip}</div>
    <div class="area-body"><h2>{esc(t)}</h2><p>{esc(intro)}</p><span class="area-n">{len(imgs)} works →</span></div>
  </a>''')
    total = sum(len(v) for v in manifest.values())
    page = HEAD.format(title='Design work', desc='3D, product, character, game and graphic design work by Narinder Pal Singh.',
                       cur_index=' aria-current="page"', links=nav(None))
    page += f'''<section class="intro">
  <p class="eyebrow">Design work</p>
  <h1>Sixteen years of making things look right</h1>
  <p class="sub">Before and alongside the engines, I have designed across architecture, products, vehicles, characters, games, graphics and VFX. {total} selected works, in seven areas.</p>
</section>
<section class="areas">
{chr(10).join(cards)}
</section>
''' + FOOT
    (OUT / 'index.html').write_text(page)
    # one page per area
    for i, (a, t, intro) in enumerate(AREAS):
        imgs = manifest[a]
        figs = '\n'.join(
            f'  <a class="tile" href="img/{a}/{m["f"]}.webp" data-w="{m["w"]}" data-h="{m["h"]}" data-cap="{esc(m["cap"])}">'
            f'<img src="img/{a}/t/{m["f"]}.webp" alt="{esc(m["cap"] or t)}" loading="lazy" width="{m["tw"]}" height="{m["th"]}">'
            + (f'<span>{esc(m["cap"])}</span>' if m['cap'] else '') + '</a>' for m in imgs)
        prev_a, next_a = AREAS[i - 1], AREAS[(i + 1) % len(AREAS)]
        page = HEAD.format(title=t, desc=intro, cur_index='', links=nav(a))
        page += f'''<section class="intro">
  <p class="eyebrow">Design work · {i + 1:02d} / {len(AREAS):02d}</p>
  <h1>{esc(t)}</h1>
  <p class="sub">{esc(intro)}</p>
</section>
<section class="grid" id="grid">
{figs}
</section>
<nav class="pager" aria-label="Other areas"><a href="{prev_a[0]}.html">← {esc(prev_a[1])}</a><a href="{next_a[0]}.html">{esc(next_a[1])} →</a></nav>
''' + FOOT
        (OUT / f'{a}.html').write_text(page)
    (OUT / 'manifest.json').write_text(json.dumps(manifest, separators=(',', ':')))


if __name__ == '__main__':
    main()
