// Shoe catalogue. `zones` order must match SHOES[id].zones in tools/build_models.py.
// Preset colours are sRGB hex, one per zone; `null` keeps the original texture for that zone.
// `explode: true` enables the exploded view (needs models/<id>/parts.json from tools/split_parts.py).
// `featured` adds a highlighted badge with that text to the shoe's switcher button.

export const SHOES = [
  {
    id: 'runner',
    name: 'Street Runner',
    kind: 'Lifestyle · High-top',
    zones: ['Upper', 'Overlay', 'Sole', 'Base'],
    rotation: 0,
    credit: { title: 'Brown Sneakers', author: 'yanix', url: 'https://sketchfab.com/3d-models/brown-sneakers-e6c51d2e77d945d1a0efbca530fb4b5b', license: 'CC BY 4.0' },
    presets: [
      { name: 'Original', colors: [null, null, null, null] },
      { name: 'Ember', colors: ['#e4572e', '#2b2d42', '#f4f1ea', '#1b1b1b'] },
      { name: 'Glacier', colors: ['#a8dadc', '#457b9d', '#ffffff', '#1d3557'] },
      { name: 'Volt', colors: ['#d4ff3a', '#1a1a1a', '#f2f2f2', '#2a2a2a'] },
      { name: 'Sakura', colors: ['#f7b2c4', '#ffffff', '#fff7f0', '#c98ba0'] },
      { name: 'Blackout', colors: ['#2a2a2a', '#3a3a3a', '#1e1e1e', '#111111'] },
    ],
  },
  {
    id: 'pegasus',
    name: 'Knit Racer',
    kind: 'Running',
    explode: true,
    featured: 'Explode view',
    zones: ['Knit', 'Midsole', 'Outsole', 'Trim'],
    rotation: 0,
    credit: { title: 'Nike Air Zoom Pegasus 36', author: 'quaz30', url: 'https://sketchfab.com/3d-models/nike-air-zoom-pegasus-36-00fd99e778c244c3bd3b65f99dad7cb2', license: 'CC BY 4.0' },
    presets: [
      { name: 'Original', colors: [null, null, null, null] },
      { name: 'Ocean', colors: ['#2563eb', '#f5f5f5', '#f97316', '#0f172a'] },
      { name: 'Infrared', colors: ['#2b2b2b', '#f5f5f5', '#ff3b30', '#ff3b30'] },
      { name: 'Triple White', colors: ['#e8e8e8', '#ffffff', '#d9d9d9', '#cfcfcf'] },
      { name: 'Forest', colors: ['#3f6f4a', '#efe9dc', '#c08a3e', '#1f2a22'] },
      { name: 'Lilac', colors: ['#b8a1e3', '#ffffff', '#f0c6d8', '#5b4a8a'] },
    ],
  },
  {
    id: 'boot',
    name: 'Heritage Derby',
    kind: 'Leather · Worn-in',
    zones: ['Leather', 'Sole', 'Suede'],
    rotation: 0,
    credit: { title: 'Used Canguro shoes', author: 'Andrea Spognetta (Spogna)', url: 'https://sketchfab.com/3d-models/used-canguro-shoes-free-6002f2744c4c488e81a30d3807337bfa', license: 'CC BY-NC 4.0' },
    presets: [
      { name: 'Original', colors: [null, null, null] },
      { name: 'Black Leather', colors: ['#2b2522', '#1c1c1c', '#1a1412'] },
      { name: 'Oxblood', colors: ['#6b1f24', '#2a2220', '#3d1215'] },
      { name: 'Sand', colors: ['#d8c3a0', '#7a6a58', '#a88b62'] },
      { name: 'Olive', colors: ['#6b6b3a', '#3a3328', '#4a4a28'] },
    ],
  },
  {
    id: 'court',
    name: 'Court Classic',
    kind: 'Casual',
    zones: ['Panels', 'Navy', 'Leather', 'Sole'],
    rotation: 0,
    credit: { title: 'shoes', author: 'shah_max', url: 'https://sketchfab.com/3d-models/shoes-5b57582865104fc9839656a6f160806a', license: 'CC BY 4.0' },
    presets: [
      { name: 'Original', colors: [null, null, null, null] },
      { name: 'Monochrome', colors: ['#d9d9d9', '#1f1f1f', '#3a3a3a', '#f5f5f5'] },
      { name: 'Burgundy', colors: ['#e8dccc', '#6e1423', '#8a5a3b', '#f3ead9'] },
      { name: 'Mint', colors: ['#dff3ea', '#2a9d8f', '#e9c46a', '#ffffff'] },
      { name: 'Sunset', colors: ['#f4a261', '#264653', '#e76f51', '#fff3e0'] },
    ],
  },
];
