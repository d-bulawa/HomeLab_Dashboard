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
        { id: "office", name: "Office", polygon: R(0, 5.5, 4, 9), tint: 6, floor: "wood" },
        { id: "hall-gf", name: "Hall", polygon: [[4, 5.5], [6.5, 5.5], [6.5, 4.5], [11, 4.5], [11, 6.5], [6.5, 6.5], [6.5, 9], [4, 9]], tint: 0, floor: "stone" },
        { id: "wc", name: "Guest WC", polygon: R(6.5, 6.5, 8.5, 9), tint: 7, floor: "tile" },
        { id: "utility", name: "Utility Room", polygon: R(8.5, 6.5, 11, 9), tint: 0, floor: "tile" },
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
    },
    {
      id: "at", name: "Attic", elevation: 5.7, height: 3.2, wallHeight: 1.0,
      walls: outer(),
      openings: [W("w", 4.5, 0.9, 0.2, 0.7), W("e", 4.5, 0.9, 0.2, 0.7)],
      rooms: [{ id: "attic", name: "Attic", polygon: R(0, 0, 11, 9), tint: 0 }],
      roof: { kind: "gable", axis: "x", rise: 3.0, overhang: 0.45 },
    },
  ],
  devices: [],
};
