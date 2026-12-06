// Auto-layout: generations in rows, partners side by side, children below the union
// (partnership node) they belong to, siblings by birth date.
//
// 1. Generations: breadth-first over the visible people. Partners share a row, children
//    sit one row below their union. Each connected group is laid out on its own.
// 2. Blocks: in every row, people joined by partnerships form one block (A–B, or
//    A–B–C for someone with two partners). Blocks are the units that get ordered.
// 3. Order and x: a few sweeps down and up. In each sweep every block gets a desired
//    position (under its parents' union, or centred above its children); the row is
//    then placed as close to those wishes as possible without overlaps, keeping the order
//    (weighted isotonic regression, solved with pool-adjacent-violators).
//
// All sizes are world units; the viewport scales them.

import { buildIndex } from "../model/model.js";
import { sortKey } from "../model/dates.js";

export const NODE_W = 184;
export const NODE_H = 64;
export const PARTNER_GAP = 60;
export const SIB_GAP = 28;
export const GROUP_GAP = 72;
export const ROW_H = 200;

const birthKey = (tree, id) => sortKey(tree.people[id]?.birth?.date) ?? 99999;

export function layoutTree(tree, { visible = null, homeId = null } = {}) {
  const ix = buildIndex(tree);
  const vis = (id) => !!id && !!tree.people[id] && (!visible || visible.has(id));
  const people = Object.keys(tree.people).filter(vis);
  if (!people.length) return emptyLayout();

  // visible unions with their visible partners/children
  const unions = [];
  for (const u of Object.values(tree.unions)) {
    const partners = u.partners.filter(vis);
    const children = u.children.map((c) => c.id).filter(vis);
    if (!partners.length) continue; // children of an invisible union behave like parentless
    unions.push({ u, partners, children });
  }
  // A child whose two birth parents are entered in different unions (say the mother's new
  // marriage with a step-father, and the father alone) while the birth parents also have a
  // union of their own (often divorced): the birth line comes from that union, the step
  // union only adds a dashed line, and a single-parent entry for a birth parent is dropped.
  const stepOnly = new Set();
  const homeUnionOf = new Map(); // child → id of its birth parents' union, when moved there
  {
    const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
    const byPair = new Map();
    for (const x of unions) if (x.partners.length === 2) byPair.set(pairKey(...x.partners), x);
    const holders = new Map();
    for (const x of unions) for (const c of x.children) { if (!holders.has(c)) holders.set(c, []); holders.get(c).push(x); }
    for (const [c, xs] of holders) {
      const bio = new Set();
      for (const x of xs) {
        const rel = x.u.children.find((k) => k.id === c)?.rel || {};
        for (const p of x.partners) if ((rel[p] || "biological") === "biological") bio.add(p);
      }
      if (bio.size !== 2) continue;
      const home = byPair.get(pairKey(...bio));
      if (!home) continue;
      // also when the child is already entered under the birth parents' union: the other
      // couple (mother and step-father, say) must not draw a second birth line
      if (xs.length < 2 && home.children.includes(c)) continue;
      if (!home.children.includes(c)) home.children.push(c);
      homeUnionOf.set(c, home.u.id);
      for (const x of xs) {
        if (x === home) continue;
        if (x.partners.every((p) => bio.has(p))) x.children = x.children.filter((k) => k !== c);
        else stepOnly.add(`${x.u.id}:${c}`);
      }
    }
  }
  const unionsOfPartner = new Map(), unionsOfChild = new Map();
  const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  for (const x of unions) {
    for (const p of x.partners) push(unionsOfPartner, p, x);
    for (const c of x.children) push(unionsOfChild, c, x);
  }

  // ── 1. generations ──
  const gen = new Map();
  const comp = new Map();
  let compCount = 0;
  const starts = [...people].sort((a, b) => (a === homeId ? -1 : b === homeId ? 1 : birthKey(tree, a) - birthKey(tree, b)));
  for (const s of starts) {
    if (gen.has(s)) continue;
    const c = compCount++;
    const members = [];
    gen.set(s, 0); comp.set(s, c);
    const q = [s];
    while (q.length) {
      const x = q.shift();
      members.push(x);
      const g = gen.get(x);
      const visit = (id, ng) => { if (!gen.has(id)) { gen.set(id, ng); comp.set(id, c); q.push(id); } };
      for (const un of unionsOfPartner.get(x) || []) {
        for (const p of un.partners) visit(p, g);
        for (const ch of un.children) visit(ch, g + 1);
      }
      for (const un of unionsOfChild.get(x) || []) for (const p of un.partners) visit(p, g - 1);
    }
    const min = Math.min(...members.map((m) => gen.get(m)));
    for (const m of members) gen.set(m, gen.get(m) - min);
  }
  // Align groups by birth years: shift later groups so their rows match the main group's years.
  alignComponents(tree, people, gen, comp);
  const maxGen = Math.max(...people.map((p) => gen.get(p)));

  // ── 2. blocks ──
  const rows = Array.from({ length: maxGen + 1 }, () => []);
  const blockOf = new Map();
  const partnerAdj = new Map();
  for (const x of unions) {
    if (x.partners.length === 2 && gen.get(x.partners[0]) === gen.get(x.partners[1])) {
      const [a, b] = x.partners;
      push(partnerAdj, a, { other: b, un: x });
      push(partnerAdj, b, { other: a, un: x });
    }
  }
  const done = new Set();
  for (const p of [...people].sort((a, b) => birthKey(tree, a) - birthKey(tree, b))) {
    if (done.has(p)) continue;
    const compMembers = [];
    const st = [p];
    while (st.length) {
      const x = st.pop();
      if (done.has(x)) continue;
      done.add(x); compMembers.push(x);
      for (const e of partnerAdj.get(x) || []) st.push(e.other);
    }
    const block = { id: `b${blockOf.size}`, members: orderChain(compMembers, partnerAdj, tree), gen: gen.get(p), comp: comp.get(p), left: 0, x: 0 };
    for (const m of block.members) blockOf.set(m, block);
    rows[block.gen].push(block);
  }
  for (const r of rows) for (const b of r) b.width = b.members.length * NODE_W + (b.members.length - 1) * PARTNER_GAP;
  const memberOffset = (b, id) => b.members.indexOf(id) * (NODE_W + PARTNER_GAP) + NODE_W / 2;

  // union anchors relative to blocks
  const unionPos = (x) => {
    const ps = x.partners;
    if (ps.length === 1) { const b = blockOf.get(ps[0]); return { x: b.left + memberOffset(b, ps[0]), single: true }; }
    const [a, c] = ps.map((id) => { const b = blockOf.get(id); return b.left + memberOffset(b, id); });
    return { x: (a + c) / 2, single: false };
  };
  const personX = (id) => { const b = blockOf.get(id); return b.left + memberOffset(b, id); };

  // initial order: depth-first from the oldest blocks, children in birth order
  const ordered = rows.map(() => []);
  const seen = new Set();
  const visitBlock = (b) => {
    if (seen.has(b)) return;
    seen.add(b); ordered[b.gen].push(b);
    for (const m of b.members) {
      const kids = (unionsOfPartner.get(m) || []).flatMap((x) => x.children);
      for (const k of [...new Set(kids)].sort((a, c) => birthKey(tree, a) - birthKey(tree, c))) visitBlock(blockOf.get(k));
    }
  };
  const roots = rows.flat().sort((a, b) => a.comp - b.comp || a.gen - b.gen || minBirth(tree, a) - minBirth(tree, b));
  for (const b of roots) visitBlock(b);
  for (let g = 0; g <= maxGen; g++) rows[g] = ordered[g];

  const parentUnionsOfBlock = (b) => b.members.flatMap((m) => (unionsOfChild.get(m) || []).map((x) => ({ m, x })));
  const childLinksOfBlock = (b) => {
    const out = [];
    for (const m of b.members) for (const x of unionsOfPartner.get(m) || []) for (const c of x.children) out.push({ x, c });
    return out;
  };
  const sameParents = (a, b) => groupOf(a).key === groupOf(b).key;

  function place(row, desired, weights) {
    // offsets: minimum distance from the row start for each block, keeping order
    const n = row.length;
    const off = new Array(n);
    let acc = 0;
    for (let i = 0; i < n; i++) {
      if (i > 0) acc += row[i - 1].width + (row[i - 1].comp !== row[i].comp ? GROUP_GAP * 2 : sameParents(row[i - 1], row[i]) ? SIB_GAP : GROUP_GAP);
      off[i] = acc;
    }
    const y = desired.map((d, i) => d - off[i]);
    const fit = pava(y, weights);
    for (let i = 0; i < n; i++) row[i].left = fit[i] + off[i];
  }

  function wishDown(b) {
    const links = parentUnionsOfBlock(b);
    if (!links.length) return { d: b.left, w: 0.05 };
    let s = 0;
    for (const { m, x } of links) s += unionPos(x).x - memberOffset(b, m);
    return { d: s / links.length, w: links.length };
  }
  function wishUp(b) {
    const links = childLinksOfBlock(b);
    if (!links.length) return { d: b.left, w: 0.05 };
    // per union: centre over its children
    const byUnion = new Map();
    for (const { x, c } of links) { if (!byUnion.has(x)) byUnion.set(x, []); byUnion.get(x).push(personX(c)); }
    let s = 0, w = 0;
    for (const [x, xs] of byUnion) {
      const target = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cur = unionPos(x).x;
      s += (target - (cur - b.left)) * xs.length;
      w += xs.length;
    }
    return { d: s / w, w };
  }
  function flipBlocks(row) {
    for (const b of row) {
      if (b.members.length < 2) continue;
      // siblings of the blood member in this row: the blood member should face them
      const g = groupOf(b);
      const sibs = g.m ? row.filter((o) => o !== b && groupOf(o).key === g.key) : [];
      const sibX = sibs.length ? sibs.reduce((acc, o) => acc + o.left + o.width / 2, 0) / sibs.length : null;
      const cost = (ms) => ms.reduce((acc, m, i) => {
        const x = b.left + i * (NODE_W + PARTNER_GAP) + NODE_W / 2;
        if (m === g.m && sibX != null) acc += 1.5 * Math.abs(x - sibX);
        const ps = unionsOfChild.get(m) || [];
        if (!ps.length) return acc;
        const px = ps.reduce((s, x) => s + unionPos(x).x, 0) / ps.length;
        return acc + Math.abs(x - px);
      }, 0);
      const rev = [...b.members].reverse();
      if (cost(rev) + 1 < cost(b.members)) b.members = rev;
    }
  }
  // The sibling group a block belongs to: the parent union of its member with the longer
  // ancestry (the "blood" side); blocks without parents form their own group.
  const ancestorCount = new Map();
  const countAnc = (id, seen = new Set()) => {
    if (ancestorCount.has(id)) return ancestorCount.get(id);
    let n = 0;
    for (const x of unionsOfChild.get(id) || []) for (const p of x.partners) if (!seen.has(p)) { seen.add(p); n += 1 + countAnc(p, seen); }
    ancestorCount.set(id, n);
    return n;
  };
  const groupOf = (b) => {
    let best = null, bestN = -1;
    for (const m of b.members) {
      const ps = unionsOfChild.get(m);
      if (!ps?.length) continue;
      const n = countAnc(m);
      if (n > bestN) { bestN = n; best = { key: ps[0].u.id, m }; }
    }
    return best || { key: b.id, m: null };
  };
  const bloodBirth = (b) => { const g = groupOf(b); return g.m ? birthKey(tree, g.m) : minBirth(tree, b); };

  function sweep(g, dir, reorder) {
    const row = rows[g];
    if (!row.length) return;
    const wishes = row.map((b) => (dir === "down" ? wishDown(b) : wishUp(b)));
    if (!reorder) { place(row, wishes.map((w) => w.d), wishes.map((w) => w.w)); return; }
    // keep sibling groups together and in birth order; order the groups by their wish
    const groups = new Map();
    row.forEach((b, i) => {
      const k = groupOf(b).key;
      if (!groups.has(k)) groups.set(k, { items: [], s: 0, w: 0, comp: b.comp, first: i });
      const gr = groups.get(k);
      const w = Math.max(wishes[i].w, 0.05);
      gr.items.push(i); gr.s += (wishes[i].d + b.width / 2) * w; gr.w += w;
    });
    const list = [...groups.values()].sort((a, c) => a.comp - c.comp || a.s / a.w - c.s / c.w || a.first - c.first);
    // then swap neighbouring groups while that removes line crossings (the barycentre alone
    // can put a family under the wrong parents when one member is pulled away by a partner)
    // (a person with several parent couples counts once in all)
    const linkXs = (b) => (dir === "down"
      ? parentUnionsOfBlock(b).map(({ m, x }) => ({ x: unionPos(x).x, w: 1 / (unionsOfChild.get(m) || [1]).length }))
      : childLinksOfBlock(b).map(({ c }) => ({ x: personX(c), w: 1 })));
    for (const gr of list) gr.xs = gr.items.flatMap((i) => linkXs(row[i]));
    const crossings = (A, B) => { let n = 0; for (const a of A.xs) for (const c of B.xs) if (a.x > c.x + 1) n += a.w * c.w; return n; };
    for (let pass = 0, swapped = true; swapped && pass < list.length; pass++) {
      swapped = false;
      for (let i = 0; i + 1 < list.length; i++) {
        const A = list[i], B = list[i + 1];
        if (A.comp !== B.comp) continue;
        if (crossings(B, A) + 0.01 < crossings(A, B)) { list[i] = B; list[i + 1] = A; swapped = true; }
      }
    }
    // within a sibling group: married siblings whose partner stands on the left go first,
    // those with the partner on the right last, so the siblings stay together on one side
    // a couple that joins two families goes to the end of the group that faces the other
    // family, so the married-in partner stands next to their own siblings
    const side = (b, centre) => {
      if (b.members.length < 2) return 1;
      const g = groupOf(b);
      const other = b.members.find((m) => m !== g.m && (unionsOfChild.get(m) || []).length);
      if (other) {
        const ps = unionsOfChild.get(other);
        const px = ps.reduce((acc, x) => acc + unionPos(x).x, 0) / ps.length;
        return px < centre ? 0 : 2;
      }
      const i = b.members.indexOf(g.m);
      return i === 0 ? 2 : i === b.members.length - 1 ? 0 : 1;
    };
    const idx = list.flatMap((gr) => {
      const centre = gr.s / gr.w;
      return gr.items.sort((i, j) => side(row[i], centre) - side(row[j], centre) || bloodBirth(row[i]) - bloodBirth(row[j]) || i - j);
    });
    const r2 = idx.map((i) => row[i]), w2 = idx.map((i) => wishes[i]);
    rows[g] = r2;
    place(r2, w2.map((w) => w.d), w2.map((w) => w.w));
  }

  // pack initially
  for (const row of rows) place(row, row.map(() => 0), row.map(() => 1));
  for (let it = 0; it < 8; it++) {
    const reorder = it < 5;
    for (let g = 1; g <= maxGen; g++) { if (reorder) flipBlocks(rows[g]); sweep(g, "down", reorder); }
    for (let g = maxGen - 1; g >= 0; g--) sweep(g, "up", reorder && it < 3);
  }
  for (let g = 1; g <= maxGen; g++) sweep(g, "down", false);
  for (let g = 1; g <= maxGen; g++) sweep(g, "down", false);
  for (let g = maxGen - 1; g >= 0; g--) sweep(g, "up", false);
  for (let g = 1; g <= maxGen; g++) sweep(g, "down", false);

  // ── output ──
  let minX = Infinity;
  for (const row of rows) for (const b of row) minX = Math.min(minX, b.left);
  const nodes = new Map();
  for (const row of rows) for (const b of row) {
    b.left -= minX;
    for (const m of b.members) nodes.set(m, { id: m, x: b.left + memberOffset(b, m), y: b.gen * ROW_H, gen: b.gen });
  }
  const unionOut = new Map();
  const edges = [];
  // each couple with children gets its own bar height (lane): bars whose spans overlap in the
  // same row never share a height, so it stays clear which children belong to which parents
  const info = [];
  for (const x of unions) {
    const pts = x.partners.map((p) => nodes.get(p));
    let ux, uy, single = pts.length === 1;
    if (single) { ux = pts[0].x; uy = pts[0].y + NODE_H / 2; }
    else { ux = (pts[0].x + pts[1].x) / 2; uy = Math.min(pts[0].y, pts[1].y); }
    // the span of the bar itself (start and children), not of the partner cards: two couples
    // next to each other whose bars do not touch share one height
    // (a dashed step line that only joins the birth parents' bar has no bar of its own)
    const cx = x.children.filter((c) => !stepOnly.has(`${x.u.id}:${c}`)).map((c) => nodes.get(c).x);
    const xs = [ux, ...cx];
    info.push({ x, pts, ux, uy, single, cx, lo: Math.min(...xs), hi: Math.max(...xs), g: Math.round(Math.min(...pts.map((p) => p.y)) / ROW_H) });
  }
  const laneOf = new Map(), lanesInRow = new Map();
  const byRow = new Map();
  for (const it of info) if (it.cx.length) { if (!byRow.has(it.g)) byRow.set(it.g, []); byRow.get(it.g).push(it); }
  for (const [g, list] of byRow) {
    list.sort((a, b) => a.lo - b.lo || a.hi - b.hi);
    const ends = [];
    for (const it of list) {
      let lane = ends.findIndex((e) => e + 16 < it.lo);
      if (lane < 0) { lane = ends.length; ends.push(it.hi); } else ends[lane] = it.hi;
      it.lane = lane;
    }
    // stack the lanes so that as few lines as possible cross another couple's bar
    const order = bestLaneOrder(list, ends.length);
    for (const it of list) laneOf.set(it.x.u.id, order[it.lane]);
    lanesInRow.set(g, ends.length);
  }
  const laneY = (g, lane) => {
    const n = lanesInRow.get(g) || 1;
    const top = g * ROW_H + NODE_H / 2 + 22, bottom = (g + 1) * ROW_H - NODE_H / 2 - 18;
    const step = n > 1 ? Math.min(20, (bottom - top) / (n - 1)) : 0;
    const mid = (top + bottom) / 2;
    return mid - ((n - 1) * step) / 2 + lane * step;
  };
  const rowOfUnion = new Map(info.map((it) => [it.x.u.id, it.g]));
  const startOfUnion = new Map(info.map((it) => [it.x.u.id, it.uy]));
  const xOfUnion = new Map(info.map((it) => [it.x.u.id, it.ux]));
  // a line that ends in a person card: straight down when the card is (nearly) below the start
  const STRAIGHT = NODE_W / 2 - 22;
  for (const { x, pts, ux, uy, single, g } of info) {
    unionOut.set(x.u.id, { id: x.u.id, x: ux, y: uy, single, kind: x.u.kind, partners: x.partners, children: x.children, lane: laneOf.get(x.u.id) ?? null });
    if (!single) {
      const [a, b] = pts[0].x <= pts[1].x ? pts : [pts[1], pts[0]];
      const d = a.y === b.y ? `M${a.x} ${a.y}H${b.x}` : `M${a.x} ${a.y}L${b.x} ${b.y}`;
      edges.push({ id: `p:${x.u.id}`, type: "partner", union: x.u.id, kind: x.u.kind, a: a.id, b: b.id, d,
        box: { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y) } });
    }
    if (x.children.length) {
      const laneBar = laneY(g, laneOf.get(x.u.id) || 0);
      for (const c of x.children) {
        const cn = nodes.get(c);
        const childTop = cn.y - NODE_H / 2;
        const startY = uy;
        const bar = Math.max(startY + 10, Math.min(laneBar, childTop - 12));
        const rel = x.u.children.find((k) => k.id === c)?.rel || {};
        const kinds = x.partners.map((p) => rel[p] || "biological");
        const bio = x.partners.filter((p, i) => kinds[i] === "biological");
        if (stepOnly.has(`${x.u.id}:${c}`)) {
          // the birth line comes from the birth parents' own union; this couple adds a dashed one
          // that joins it at the same height (no step where the two lines meet)
          const others = x.partners.filter((p, i) => kinds[i] !== "biological");
          const hu = homeUnionOf.get(c);
          // the same height as the birth line's bar (same formula as below, from that union's start)
          const hb = hu != null ? Math.max((startOfUnion.get(hu) ?? startY) + 10, Math.min(laneY(rowOfUnion.get(hu) ?? g, laneOf.get(hu) || 0), childTop - 12)) : bar;
          // down to the birth bar; sideways only as far as needed to reach it (never along it)
          const hx = hu != null ? xOfUnion.get(hu) ?? cn.x : cn.x;
          const lo = Math.min(hx, cn.x), hi = Math.max(hx, cn.x);
          const end = ux < lo ? lo : ux > hi ? hi : ux;
          const sd = end === ux ? `M${ux} ${startY}V${hb}` : `M${ux} ${startY}V${hb}H${end}`;
          edges.push({ id: `s:${x.u.id}:${c}`, type: "child", union: x.u.id, child: c, parents: others, kind: rel[others[0]] || "step", d: sd, barY: hb,
            box: { minX: Math.min(ux, cn.x), maxX: Math.max(ux, cn.x), minY: startY, maxY: cn.y } });
          continue;
        }
        if (!single && bio.length === 1) {
          // one parent by birth, the other a step / adoptive / foster parent: a solid line
          // from the birth parent, and a dashed one from the couple that joins it
          const other = x.partners.find((p) => p !== bio[0]);
          const kind = rel[other];
          const bn = nodes.get(bio[0]);
          const by = bn.y + NODE_H / 2;
          const bar2 = Math.max(by + 12, bar);
          edges.push({ id: `c:${x.u.id}:${c}`, type: "child", union: x.u.id, child: c, parents: [bio[0]], kind: "biological", d: `M${bn.x} ${by}V${bar2}H${cn.x}V${cn.y}`, barY: bar2,
            box: { minX: Math.min(bn.x, cn.x), maxX: Math.max(bn.x, cn.x), minY: by, maxY: cn.y } });
          edges.push({ id: `s:${x.u.id}:${c}`, type: "child", union: x.u.id, child: c, parents: [other], kind, d: `M${ux} ${startY}V${bar2}H${bn.x}`, barY: bar2,
            box: { minX: Math.min(ux, bn.x), maxX: Math.max(ux, bn.x), minY: startY, maxY: bar2 } });
          continue;
        }
        // an only child (nearly) below its parents: one straight line instead of a small step
        const straight = x.children.length === 1 && Math.abs(cn.x - ux) <= STRAIGHT;
        const d = straight ? `M${ux} ${startY}V${childTop}` : `M${ux} ${startY}V${bar}H${cn.x}V${cn.y}`;
        const kind = kinds.every((k) => k === "biological") ? "biological" : kinds.find((k) => k !== "biological");
        edges.push({ id: `c:${x.u.id}:${c}`, type: "child", union: x.u.id, child: c, parents: x.partners, kind, d, barY: bar,
          box: { minX: Math.min(ux, cn.x), maxX: Math.max(ux, cn.x), minY: startY, maxY: cn.y } });
      }
    }
  }
  addHops(edges);
  const rowsOut = rows.map((row, g) => ({ gen: g, y: g * ROW_H, ids: row.flatMap((b) => b.members) }));
  let maxX = 0;
  for (const n of nodes.values()) maxX = Math.max(maxX, n.x + NODE_W / 2);
  return {
    nodes, unions: unionOut, edges, rows: rowsOut,
    bounds: { minX: 0, minY: -NODE_H / 2, maxX, maxY: maxGen * ROW_H + NODE_H / 2 },
  };
}

/** Crossings when bar a sits above bar b: a's bar over b's start line, b's bar over a's child lines. */
function barCrossings(a, b) {
  const inside = (v, it) => it.lo + 6 < v && v < it.hi - 6;
  return (inside(b.ux, a) ? 1 : 0) + a.cx.filter((v) => inside(v, b)).length;
}

/** Height order of the lanes in one row (lane -> level) with the fewest crossings; the first one found wins ties. */
function bestLaneOrder(list, n) {
  const ident = [...Array(n).keys()];
  if (n < 2 || n > 6) return ident;
  const pairs = [];
  for (const a of list) for (const b of list) if (a.lane < b.lane) pairs.push([a, b, barCrossings(a, b), barCrossings(b, a)]);
  const cost = (perm) => pairs.reduce((s, [a, b, ab, ba]) => s + (perm[a.lane] < perm[b.lane] ? ab : ba), 0);
  let best = ident, bestCost = cost(ident);
  const perm = [], used = new Array(n).fill(false);
  const rec = () => {
    if (!bestCost) return;
    if (perm.length === n) { const c = cost(perm); if (c < bestCost) { bestCost = c; best = [...perm]; } return; }
    for (let i = 0; i < n; i++) if (!used[i]) { used[i] = true; perm.push(i); rec(); perm.pop(); used[i] = false; }
  };
  rec();
  return best;
}

const HOP = 5;
/** Points of a path made of M / V / H / L commands (absolute). */
function pathPoints(d) {
  const pts = [];
  let x = 0, y = 0;
  for (const [, c, a, b] of d.matchAll(/([MVHL])\s*(-?[\d.]+)(?:\s+(-?[\d.]+))?/g)) {
    if (c === "V") y = +a; else if (c === "H") x = +a; else { x = +a; y = +b; }
    pts.push({ c, x, y });
  }
  return pts;
}

/**
 * Where a vertical child line crosses the bar of another couple, the vertical line jumps over
 * it in a small half circle (bulging right), so the crossing does not read as a junction.
 */
export function addHops(edges) {
  const child = edges.filter((e) => e.type === "child");
  const parsed = new Map(child.map((e) => [e, pathPoints(e.d)]));
  const bars = [];
  for (const [e, pts] of parsed) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (a.y === b.y && a.x !== b.x) bars.push({ union: e.union, y: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) });
    }
  }
  for (const [e, pts] of parsed) {
    let changed = false, out = `M${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (a.x === b.x && a.y !== b.y) {
        const down = b.y > a.y, top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
        const ys = [...new Set(bars
          .filter((r) => r.union !== e.union && r.lo + HOP < a.x && a.x < r.hi - HOP && top + HOP + 2 < r.y && r.y < bottom - HOP - 2)
          .map((r) => r.y))].sort((p, q) => (down ? p - q : q - p));
        let last = a.y;
        for (const y of ys) {
          if (Math.abs(y - last) < 2 * HOP + 2) continue;
          const s = down ? 1 : -1;
          out += `V${y - s * HOP}A${HOP} ${HOP} 0 0 ${down ? 1 : 0} ${a.x} ${y + s * HOP}`;
          last = y; changed = true;
        }
        out += `V${b.y}`;
      } else out += a.y === b.y ? `H${b.x}` : `L${b.x} ${b.y}`;
    }
    if (changed) e.d = out;
  }
}

function emptyLayout() {
  return { nodes: new Map(), unions: new Map(), edges: [], rows: [], bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 } };
}

function minBirth(tree, b) { return Math.min(...b.members.map((m) => birthKey(tree, m))); }

/** Order the members of a partner group so partners stand next to each other. */
function orderChain(members, adj, tree) {
  if (members.length === 1) return members;
  const deg = (m) => (adj.get(m) || []).filter((e) => members.includes(e.other)).length;
  const isPath = members.every((m) => deg(m) <= 2) && members.filter((m) => deg(m) === 1).length === 2;
  if (isPath) {
    const ends = members.filter((m) => deg(m) === 1).sort((a, b) => birthKey(tree, a) - birthKey(tree, b));
    const out = [ends[0]];
    const used = new Set(out);
    while (out.length < members.length) {
      const nxt = (adj.get(out[out.length - 1]) || []).map((e) => e.other).find((o) => !used.has(o) && members.includes(o));
      if (!nxt) break;
      out.push(nxt); used.add(nxt);
    }
    for (const m of members) if (!used.has(m)) out.push(m);
    return out;
  }
  // star or more complex: the most connected person in the middle, partners by start of the partnership
  const center = [...members].sort((a, b) => deg(b) - deg(a))[0];
  const others = (adj.get(center) || [])
    .filter((e) => members.includes(e.other))
    .sort((a, b) => (sortKey(a.un.u.start) ?? 9999) - (sortKey(b.un.u.start) ?? 9999))
    .map((e) => e.other);
  const rest = members.filter((m) => m !== center && !others.includes(m));
  const left = [], right = [];
  others.forEach((o, i) => (i % 2 === 0 ? left.unshift(o) : right.push(o)));
  return [...rest, ...left, center, ...right];
}

/** Shift separate groups so their generations line up with the main group by birth years. */
function alignComponents(tree, people, gen, comp) {
  const byComp = new Map();
  for (const p of people) { const c = comp.get(p); if (!byComp.has(c)) byComp.set(c, []); byComp.get(c).push(p); }
  if (byComp.size < 2) return;
  // estimate the birth year of generation 0 for each group: mean(birth - 28 * gen)
  const est = new Map();
  for (const [c, ps] of byComp) {
    const vals = ps.map((p) => { const k = sortKey(tree.people[p].birth?.date); return k == null ? null : k - 28 * gen.get(p); }).filter((v) => v != null);
    est.set(c, vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null);
  }
  const base = est.get(0);
  if (base == null) return;
  for (const [c, ps] of byComp) {
    const e = est.get(c);
    if (c === 0 || e == null) continue;
    const shift = Math.round((e - base) / 28);
    if (!shift) continue;
    for (const p of ps) gen.set(p, gen.get(p) + shift);
  }
  // make the minimum 0 again
  const min = Math.min(...people.map((p) => gen.get(p)));
  if (min !== 0) for (const p of people) gen.set(p, gen.get(p) - min);
}

/** Weighted isotonic regression (non-decreasing fit), pool-adjacent-violators. */
export function pava(y, w) {
  const blocks = [];
  for (let i = 0; i < y.length; i++) {
    blocks.push({ v: y[i], w: Math.max(w[i], 1e-6), n: 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2].v > blocks[blocks.length - 1].v) {
      const b = blocks.pop(), a = blocks.pop();
      const ww = a.w + b.w;
      blocks.push({ v: (a.v * a.w + b.v * b.w) / ww, w: ww, n: a.n + b.n });
    }
  }
  const out = [];
  for (const b of blocks) for (let i = 0; i < b.n; i++) out.push(b.v);
  return out;
}
