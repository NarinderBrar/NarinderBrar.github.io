// Car catalogue. Each car is a glTF in models/<id>/ with real materials and named parts.
//
// materials: which glTF material names the configurator drives
//   paint     body paint (upgraded to a clear-coated physical material)
//   rims      material on the wheel meshes (cloned so trims elsewhere keep theirs)
//   rimNodes  regex for the wheel nodes whose `rims` material gets the rim colour
//   interior  leather / upholstery (tinted, texture detail kept)
// explode: parts are the direct children of the glTF RootNode
//   scale     how far each part moves, relative to its distance from the car's centre
//   anchor    regex of parts that stay put
//   rules     per-part overrides: { match, scale?, lift? } (lift is in car lengths)
// doors: animation clip + time range that opens the doors
// finishes: metalness / roughness / clearcoat per paint finish

export const FINISHES = {
  gloss: { label: 'Gloss', metalness: 0.05, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.03 },
  metallic: { label: 'Metallic', metalness: 0.75, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.05 },
  matte: { label: 'Matte', metalness: 0.2, roughness: 0.62, clearcoat: 0, clearcoatRoughness: 1 },
};

export const CARS = [
  {
    id: 'x7',
    file: 'models/x7/scene.gltf',
    name: 'Executive SUV',
    kind: 'Luxury · All-wheel drive',
    featured: 'Explode view',
    credit: { title: 'BMW X7 M60i', author: 'KOElkast1007', url: 'https://sketchfab.com/3d-models/bmw-x7-m60i-5664218111d345c6b79c64ae48c6dd8b', license: 'Sketchfab Standard' },
    materials: {
      paint: ['inmx7m60i_body'],
      rims: 'inmx7m60i_black',
      rimNodes: '^inmx7m60i_wheel',
      interior: ['inmx7m60i_leather1'],
    },
    explode: {
      scale: 0.75,
      anchor: '^inmx7m60i_(bodyshell|chassis)$',
      rules: [
        { match: '(seat|dash|steeringwheel)', lift: 0.17 },
        { match: '^inmx7m60i_door', scale: 1.9 },
        { match: '^inmx7m60i_hood', scale: 1.0, lift: 0.1 },
        { match: '^inmx7m60i_tailgate', scale: 1.4, lift: 0.1 },
        { match: '(wheel|tire)', scale: 1.5 },
        { match: '(bump|grille|headlight|taillight|tailglass|gateglass)', scale: 1.35 },
        { match: '(windscreen|window)', scale: 1.0, lift: 0.1 },
      ],
    },
    doors: { clip: 'Doors opened', from: 0.04, to: 2.98 },
    // Hotspots: numbered dots attached to parts (they follow the explode + door animations).
    //   node    regex for the part; pick 'front' / 'rear' chooses among several matches
    //   offset  [forward, side, up] nudge of the dot from the part's centre, in car lengths
    //   view    camera direction from the dot in car space [forward, side, up] + distance;
    //           `side` always points towards the side of the car the part is on
    //   action  optional button in the info card: 'doors' or 'explode'
    //   inside  first-person view from a seat instead of an orbit view: eye + look points in the
    //           car frame [forward, side, up] in car lengths from the car's centre (side > 0 is
    //           the steering-wheel side here), plus a wider field of view
    front: '^inmx7m60i_f_grille$',
    hotspots: [
      { node: '^inmx7m60i_f_grille$', offset: [0.03, 0, 0.02], view: [1, 0.3, 0.25], dist: 3.0,
        title: 'Signature grille', text: 'The wide front grille defines the face of the car. In the model it is its own part, so it lifts away with the front bumper in the exploded view.' },
      { node: '^inmx7m60i_headlights1\\.?003$', offset: [0.02, 0, 0], view: [0.8, 0.6, 0.2], dist: 2.2,
        title: 'Split LED headlights', text: 'Slim daytime running lights sit above the main beams, with fog lamps low in the bumper. Every lamp is a separate part with its own glowing material.' },
      { node: '^inmx7m60i_wheel', pick: 'front', offset: [0, 0.04, 0], view: [0.35, 1, 0.12], dist: 2.6,
        title: 'Multi-spoke alloy wheels', text: 'Large alloy wheels on low-profile tyres. Recolour them under Customise › Rims. In the exploded view the wheel, tyre, hub and suspension separate to show the whole corner.' },
      { node: '^inmx7m60i_door(fl|fr)$', offset: [0, 0.03, 0.02], view: [0.25, 1, 0.3], dist: 3.6, action: 'doors',
        title: 'Four doors, real hinges', text: 'Each door swings on its own hinge axis, driven by the animation that ships with the model. Open them to see the door cards and the cabin.' },
      { node: '^inmx7m60i_steeringwheel$', offset: [0, 0, 0.02],
        inside: { eye: [-0.012, 0.083, 0.095], look: [0.29, 0.07, 0.05], fov: 62 },
        title: 'Driver’s seat', text: 'The view from behind the wheel: a leather-wrapped steering wheel and a wide curved display running across the dashboard. Drag to look around; change the upholstery under Customise › Interior.' },
      { node: '^inmx7m60i_rearseats$', offset: [0, 0, 0.04],
        inside: { eye: [-0.178, -0.07, 0.1], look: [0.19, 0.01, 0.045], fov: 64 },
        title: 'Rear passenger seat', text: 'Sitting in the second row, looking forward between the front seats. Leather on every row, with room for up to seven across three rows. Drag to look around.' },
      { node: '^inmx7m60i_(l|r)taillight$', offset: [-0.02, 0, 0], view: [-1, 0.55, 0.2], dist: 2.4,
        title: 'Slim LED tail lights', text: 'Thin tail lamps wrap around the rear corners, with separate glass covers, brake and indicator elements.' },
      { node: '^inmx7m60i_transmission$', offset: [0.12, 0, 0.15], view: [0.8, 0.7, 0.4], dist: 4.2, action: 'explode',
        title: 'All-wheel-drive drivetrain', text: 'Under the body sit the transmission, transfer case, drive shafts, both differentials, the radiator and the intercooler. Explode the car to see the whole drivetrain laid out.' },
    ],
    presets: [
      { name: 'Original', paint: null, finish: 'gloss', rims: null, interior: null },
      { name: 'Obsidian', paint: '#0b0c0e', finish: 'metallic', rims: '#1a1a1c', interior: '#e8dcc8' },
      { name: 'Alpine', paint: '#efefec', finish: 'gloss', rims: '#2a2a2c', interior: '#2b2522' },
      { name: 'Deep Ocean', paint: '#0f2d66', finish: 'metallic', rims: '#c9ccd1', interior: '#d9cbb3' },
      { name: 'Racing Green', paint: '#0f3b2c', finish: 'metallic', rims: '#a8834f', interior: '#8a5a3b' },
      { name: 'Lava Red', paint: '#8e0f14', finish: 'metallic', rims: '#1a1a1a', interior: '#1e1e1e' },
      { name: 'Graphite', paint: '#3a3d42', finish: 'matte', rims: '#121212', interior: '#6e1423' },
      { name: 'Sand Dune', paint: '#b9a48a', finish: 'matte', rims: '#3b3631', interior: '#3a2c22' },
      { name: 'Electric', paint: '#1f6fff', finish: 'gloss', rims: '#e6e6e6', interior: '#151515' },
    ],
  },
];
