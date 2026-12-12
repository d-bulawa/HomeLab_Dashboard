// The self-drawn sample house for ?mock=1 and the public demo. Invented layout (not anyone's real home):
// two storeys of 11 × 9 m and an attic under a gable roof. Room names are English UI text (translated).

const R = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const OUT = 0.36, IN = 0.12;
const D = (wall, offset, width = 0.9) => ({ kind: "door", wall, offset, width, height: 2.05, sill: 0 });
const W = (wall, offset, width = 1.2, sill = 0.9, height = 1.3) => ({ kind: "window", wall, offset, width, sill, height });
const outer = () => [
  { id: "n", a: [0, 0], b: [11, 0], thickness: OUT },
  { id: "e", a: [11, 0], b: [11, 9], thickness: OUT },
  { id: "s", a: [11, 9], b: [0, 9], thickness: OUT },
  { id: "w", a: [0, 9], b: [0, 0], thickness: OUT },
];

export const SAMPLE_HOUSE = {
  v: 1,
  name: "Sample House",
  floors: [
    {
      id: "gf", name: "Ground Floor", elevation: 0, height: 2.85, wallHeight: 2.55,
      walls: [
        ...outer(),
        { id: "i1", a: [6.5, 0], b: [6.5, 5.5], thickness: IN },
        { id: "i2", a: [6.5, 4.5], b: [11, 4.5], thickness: IN },
        { id: "i3", a: [0, 5.5], b: [6.5, 5.5], thickness: IN },
        { id: "i4", a: [4, 5.5], b: [4, 9], thickness: IN },
        { id: "i5", a: [6.5, 6.5], b: [11, 6.5], thickness: IN },
        { id: "i6", a: [6.5, 6.5], b: [6.5, 9], thickness: IN },
        { id: "i7", a: [8.5, 6.5], b: [8.5, 9], thickness: IN },
      ],
      openings: [
        D("s", 5.75, 1.1), W("n", 3.2, 2.4, 0.5, 1.75), W("w", 6.5, 1.5), W("n", 8.75, 1.4, 0.95, 1.2), W("e", 2.2),
        W("s", 9, 1.4), W("w", 1.8), W("s", 3.5, 0.8, 1.25, 0.8), W("e", 7.7, 0.9, 1.0, 1.1),
        D("i1", 5.0), D("i2", 1.2), D("i4", 2.2), D("i5", 1.0, 0.8), D("i5", 3.2, 0.8),
      ],
      rooms: [
        { id: "living", name: "Living Room", polygon: R(0, 0, 6.5, 5.5), tint: 1, floor: "wood" },
        { id: "kitchen", name: "Kitchen", polygon: R(6.5, 0, 11, 4.5), tint: 5, floor: "tile" },
        { id: "office", name: "Office", polygon: R(0, 5.5, 4, 9), tint: 6, floor: "wood", wallColor: "#3e4146", floorColor: "#d8b88a" },
        { id: "hall-gf", name: "Hall", polygon: [[4, 5.5], [6.5, 5.5], [6.5, 4.5], [11, 4.5], [11, 6.5], [6.5, 6.5], [6.5, 9], [4, 9]], tint: 0, floor: "stone" },
        { id: "wc", name: "Guest WC", polygon: R(6.5, 6.5, 8.5, 9), tint: 7, floor: "tile" },
        { id: "utility", name: "Utility Room", polygon: R(8.5, 6.5, 11, 9), tint: 0, floor: "tile" },
      ],
      // made-up furniture (rot: degrees clockwise seen from above; a sofa's or chair's back is at its +y side)
      furniture: [
        // staircase up from the hall, banister on its open side
        { kind: "stairs", at: [4.6, 7.45], w: 0.95, d: 2.8, h: 2.4, rail: 1 },
        { kind: "rug", at: [3.2, 2.6], w: 2.6, d: 1.9, h: 0.012 },
        { kind: "sofa", at: [3.2, 3.9], w: 2.4, d: 0.95, h: 0.82 },
        { kind: "table", at: [3.2, 2.5], w: 1.1, d: 0.6, h: 0.4 },
        { kind: "cabinet", at: [3.2, 0.35], w: 1.9, d: 0.42, h: 0.5, color: "#ece9e3" },
        { kind: "monitor", at: [3.2, 0.35], w: 1.3, d: 0.3, h: 0.75, z: 0.5 },
        { kind: "plant", at: [0.55, 4.9], w: 0.6, d: 0.6, h: 1.3 },
        { kind: "cabinet", at: [8.75, 0.38], w: 4.2, d: 0.62, h: 0.92, color: "#f1efea", accent: "#f1efea" },
        { kind: "table", at: [8.6, 2.9], w: 1.4, d: 0.9, h: 0.75 },
        { kind: "chair", at: [8.25, 2.25], w: 0.45, d: 0.45, h: 0.85, rot: 180, color: "#c9a06a", accent: "#c9a06a" },
        { kind: "chair", at: [8.95, 2.25], w: 0.45, d: 0.45, h: 0.85, rot: 180, color: "#c9a06a", accent: "#c9a06a" },
        { kind: "chair", at: [8.25, 3.55], w: 0.45, d: 0.45, h: 0.85, color: "#c9a06a", accent: "#c9a06a" },
        { kind: "chair", at: [8.95, 3.55], w: 0.45, d: 0.45, h: 0.85, color: "#c9a06a", accent: "#c9a06a" },
        { kind: "desk", at: [2, 8.55], w: 1.8, d: 0.8, h: 0.75, rot: 180 },
        { kind: "monitor", at: [2, 8.75], w: 1.0, d: 0.22, h: 0.42, z: 0.75 },
        { kind: "chair", at: [2, 7.85], w: 0.6, d: 0.6, h: 1.15, rot: 180 },
        { kind: "rug", at: [2, 7.8], w: 1.0, d: 1.5, h: 0.01 },
        { kind: "shelf", at: [0.25, 6.6], w: 1.6, d: 0.35, h: 1.8, rot: 90 },
        { kind: "cabinet", at: [3.75, 6.3], w: 1.2, d: 0.42, h: 1.9, glass: 0.75, rot: 270 },
        { kind: "drawers", at: [9.75, 8.65], w: 1.6, d: 0.5, h: 0.9, rot: 180, color: "#f1efea", accent: "#c8c5bf" },
      ],
    },
    {
      id: "uf", name: "Upper Floor", elevation: 2.85, height: 2.85, wallHeight: 2.5,
      walls: [
        ...outer(),
        { id: "i1", a: [5, 0], b: [5, 6.5], thickness: IN },
        { id: "i2", a: [8.5, 0], b: [8.5, 4.5], thickness: IN },
        { id: "i3", a: [5, 4.5], b: [11, 4.5], thickness: IN },
        { id: "i4", a: [0, 6.5], b: [11, 6.5], thickness: IN },
        { id: "i5", a: [6, 6.5], b: [6, 9], thickness: IN },
      ],
      openings: [
        W("n", 2.5, 1.6), W("n", 6.7, 1.2), W("n", 9.7, 0.8, 1.3, 0.9), W("w", 6, 1.4), W("s", 8, 1.4), W("s", 2.5, 1.0), W("e", 5.5, 1.0),
        D("i1", 5.5), D("i3", 1.7), D("i3", 4.7, 0.8), D("i4", 5.5, 0.8), D("i4", 8),
      ],
      rooms: [
        { id: "bedroom", name: "Bedroom", polygon: R(0, 0, 5, 6.5), tint: 4, floor: "wood" },
        { id: "kids", name: "Kids Room", polygon: R(5, 0, 8.5, 4.5), tint: 3, floor: "wood" },
        { id: "bath", name: "Bathroom", polygon: R(8.5, 0, 11, 4.5), tint: 7, floor: "tile" },
        { id: "hall-uf", name: "Hall", polygon: R(5, 4.5, 11, 6.5), tint: 0, floor: "stone" },
        { id: "guest", name: "Guest Room", polygon: R(0, 6.5, 6, 9), tint: 2, floor: "wood" },
        { id: "dressing", name: "Dressing Room", polygon: R(6, 6.5, 11, 9), tint: 6, floor: "wood" },
      ],
      furniture: [
        { kind: "bed", at: [2.5, 1.25], w: 1.8, d: 2.1, h: 0.95 },
        { kind: "wardrobe", at: [4.65, 4.4], w: 2.2, d: 0.6, h: 2.2, rot: 270 },
        { kind: "rug", at: [2.5, 3.1], w: 2.2, d: 1.2, h: 0.012, color: "#b9aa97" },
        { kind: "bed", at: [5.6, 1.2], w: 0.95, d: 2.05, h: 0.8, color: "#dfe7ef", accent: "#e8e6e1" },
        { kind: "desk", at: [7.6, 0.45], w: 1.2, d: 0.65, h: 0.72, color: "#e8e6e1", accent: "#e8e6e1" },
        { kind: "shelf", at: [8.2, 3.6], w: 1.0, d: 0.35, h: 1.2, rot: 90, color: "#e8e6e1", accent: "#e8e6e1" },
        { kind: "cabinet", at: [9.75, 0.35], w: 1.6, d: 0.45, h: 0.85, color: "#f1efea" },
        { kind: "bed", at: [1.2, 7.75], w: 1.4, d: 2.0, h: 0.85, rot: 270 },
        { kind: "wardrobe", at: [8.5, 8.65], w: 4.5, d: 0.6, h: 2.2, rot: 180 },
      ],
    },
    {
      id: "at", name: "Attic", elevation: 5.7, height: 3.2, wallHeight: 2.9,
      walls: outer(),
      openings: [W("w", 4.5, 0.9, 0.2, 0.7), W("e", 4.5, 0.9, 0.2, 0.7)],
      rooms: [{ id: "attic", name: "Attic", polygon: R(0, 0, 11, 9), tint: 0 }],
      roof: { kind: "gable", axis: "x", rise: 3.0, eave: 1.0, overhang: 0.45 },
      // knee walls of 1 m along the eaves, the ceiling follows the roof (gable walls come out pointed)
      slopes: [{ a: [0, 0], b: [11, 0], knee: 1.0, pitch: 34 }, { a: [0, 9], b: [11, 9], knee: 1.0, pitch: 34 }],
    },
  ],
  devices: [],
};

/** Storage pins of the sample house for the demo (0.16.0), invented. */
export const SAMPLE_STORAGE = [
  { id: "st-utility", floor: "gf", at: [10.55, 8.55], z: 1.2, name: "Utility Shelf", kind: "shelf", items: [
    { id: "i1", name: "Cordless drill", category: "tools", qty: 1, note: "Charger in the blue case" },
    { id: "i2", name: "Screw assortment", category: "tools", qty: 3 },
    { id: "i3", name: "Light bulbs E27", category: "supplies", qty: 6 },
    { id: "i4", name: "Extension cord", category: "cables", qty: 2 } ] },
  { id: "st-hall", floor: "gf", at: [4.35, 8.5], z: 1.4, name: "Hall Wardrobe", kind: "cabinet", items: [
    { id: "i5", name: "Winter jackets", category: "clothing", qty: 4 },
    { id: "i6", name: "Umbrellas", category: "household", qty: 3 } ] },
  { id: "st-bedroom", floor: "uf", at: [0.45, 3.2], z: 1.5, name: "", kind: "cabinet", items: [
    { id: "i7", name: "Bed linen", category: "linen", qty: 4 },
    { id: "i8", name: "Passports and certificates", category: "documents", qty: 1 } ] },
  { id: "st-kids", floor: "uf", at: [8.0, 0.55], z: 0.3, name: "Toy Box", kind: "box", items: [
    { id: "i9", name: "Building bricks", category: "toys", qty: 1 } ] },
  { id: "st-attic", floor: "at", at: [3, 4.5], z: 0.3, name: "Christmas Boxes", kind: "box", items: [
    { id: "i10", name: "Fairy lights", category: "seasonal", qty: 3 },
    { id: "i11", name: "Tree stand", category: "seasonal", qty: 1 } ] },
];
