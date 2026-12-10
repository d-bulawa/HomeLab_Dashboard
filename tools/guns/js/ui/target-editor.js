// Target evaluation (stage 4), phone first: 1 Setup (target type, gauge, session, photo from camera or file,
// or without photo) → 2 Mark (four points on a ring, or the four sheet corners; the rings are drawn back onto
// the photo so a bad mark shows at once) → 3 Hits (rectified photo under the vector rings: tap to add, drag
// to move, select and delete; series; live score and group; automatic suggestions only on request and only
// as dashed circles the shooter accepts one by one or all at once).
//
// PRIVACY: the photo stays in this page's memory (canvas + object URLs). It is never uploaded or stored and is
// dropped (URLs revoked, canvases emptied) when the editor closes. Only { typeId, gauge, date, session, hits }
// are saved.
import { h, icon, btn, clear, seg, select, iconButton } from "./dom.js";
import { field, input } from "./sheet.js";
import { targetSvg, viewHalf, seriesColor } from "./target-svg.js";
import { groupCard, typeName } from "./targets.js";
import { gunName } from "./guns.js";
import { newId } from "../model/ids.js";
import { scoreAll, scoreHit, groupStats, seriesSums, defaultGauge, markRings, photoToTarget, invertH, applyH } from "../model/target.js";
import { frame, warp, toGray } from "../model/warp.js";
import { detectHits } from "../model/detect.js";
import { sortedSessions } from "../model/sessions.js";
import { todayIso } from "../model/dates.js";
import * as S from "../settings.js";
import * as F from "./fmt.js";
import { t, tn } from "../i18n.js";

const MAX_SIDE = 1600;        // photo is scaled down to this in memory
const RECT_SIZE = 900;        // rectified image in px
const POINT_NAMES = { ring: ["Top", "Right", "Bottom", "Left"], corners: ["Top Left", "Top Right", "Bottom Right", "Bottom Left"] };

async function readPhoto(file) {
  let src = null;
  try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { /* older browsers */ }
  if (!src) {
    const url = URL.createObjectURL(file);
    try { src = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("This file is not a photo")); im.src = url; }); }
    finally { URL.revokeObjectURL(url); }
  }
  const w0 = src.width, h0 = src.height, k = Math.min(1, MAX_SIDE / Math.max(w0, h0));
  const c = document.createElement("canvas");
  c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  src.close?.();
  return c;
}
const wipe = (c) => { if (c) { c.width = 1; c.height = 1; } };

export function openEditor(app, root, types, { target = null, sessionId = "", onDone }) {
  const book = app.book;
  const sess0 = book.sessions[target?.sessionId || sessionId];
  const gun0 = sess0 ? book.guns[sess0.gunId] : null;
  const lastType = S.get("last-type", "");
  const typeId0 = target?.typeId || (types.has(lastType) ? lastType : [...types.keys()][0]);
  const st = {
    step: target ? "hits" : "setup",
    typeId: typeId0, sessionId: sess0?.id || "", date: target?.date || sess0?.date || todayIso(),
    gauge: target?.caliber || defaultGauge(types.get(typeId0), gun0?.caliber).mm,
    hits: target ? target.hits.map((p) => ({ ...p })) : [],
    series: 0, selected: -1, showPhoto: true,
    photo: null, which: "main", mode: "ring", ringIdx: blackIdx(types.get(typeId0)), points: [],
    rect: null, ref: null, suggestions: [], detect: null, busy: false,
    write: false, count: "rings",
  };
  const urls = new Set();
  const type = () => types.get(st.typeId);
  const done = (id) => { cleanup(); onDone(id); };

  function cleanup() {
    for (const u of urls) URL.revokeObjectURL(u);
    urls.clear();
    wipe(st.photo); st.photo = null;
    st.rect = null; st.ref = null;
  }

  function render() {
    const page = h("div", { class: "gn-page gn-editor" },
      h("div", { class: "gn-back" }, btn(t("Cancel"), () => done(target?.id || null), { iconName: "left", variant: "ghost", cls: "gn-small" })),
      h("div", { class: "gn-pagehead" }, h("div", { class: "gn-titleblock" },
        h("span", { class: "gn-caliber" }, t(st.step === "setup" ? "Step 1 of 3" : st.step === "mark" ? "Step 2 of 3" : "Step 3 of 3")),
        h("h2", { class: "gn-h1" }, t(target ? "Edit Hits" : "Evaluate Target")),
        h("span", { class: "gn-meta" }, typeName(type())))));
    page.append(st.step === "setup" ? setup() : st.step === "mark" ? mark() : hitsStep());
    clear(root, page);
  }

  // ── step 1 ──
  function setup() {
    const sessions = sortedSessions(book).slice(0, 40);
    const tp = type();
    const gaugeIn = input(F.dec(st.gauge, 2), { inputmode: "decimal", class: "m-input gn-num", "aria-label": t("Gauge (mm)") });
    gaugeIn.addEventListener("change", () => { const v = F.parseNum(gaugeIn.value); if (v && v >= 1 && v <= 30) st.gauge = v; else gaugeIn.value = F.dec(st.gauge, 2); });
    const caliber = () => { const s = book.sessions[st.sessionId]; return s ? book.guns[s.gunId]?.caliber || "" : ""; };
    const g = defaultGauge(tp, caliber());
    const gaugeHint = g.from === "rule" ? t("Gauge from the rules: {src}", { src: tp.gaugeSource || tp.source }) : g.from === "bullet" ? t("No gauge in the rules for this caliber: bullet diameter used (unverified).") : t("Set the gauge for your caliber.");
    const dateIn = input(st.date, { type: "date", max: todayIso(), onchange: (e) => { st.date = e.target.value || st.date; } });
    const fileIn = (capture) => {
      const el = h("input", { type: "file", accept: "image/*", hidden: true, capture: capture ? "environment" : null });
      el.addEventListener("change", () => app.act(async () => {
        const f = el.files?.[0];
        el.value = "";
        if (!f) return;
        if (!/^image\//.test(f.type || "image/")) throw new Error("This file is not a photo");
        const c = await readPhoto(f);
        wipe(st.photo);
        st.photo = c; st.which = "main"; st.points = []; st.rect = null; st.ref = null; st.suggestions = []; st.detect = null;
        S.set("last-type", st.typeId);
        st.step = "mark"; render();
      }));
      return el;
    };
    const cam = fileIn(true), file = fileIn(false);
    return h("div", { class: "gn-editsetup" },
      h("section", { class: "gn-card gn-pane" },
        field(t("Target Type"), select([...types.values()].map((x) => [x.id, typeName(x)]), st.typeId, (v) => {
          st.typeId = v; st.gauge = defaultGauge(types.get(v), caliber()).mm; st.ringIdx = blackIdx(types.get(v)); render();
        }, t("Target Type")), tp.verified ? t("Source: {src}", { src: tp.source }) : t("Unverified: {src}", { src: tp.source })),
        field(t("Session"), select([["", t("No Session")], ...sessions.map((s) => [s.id, `${F.date(s.date)} · ${s.discipline || t("Training")} · ${gunName(book.guns[s.gunId] || {})}`])], st.sessionId, (v) => {
          st.sessionId = v; const s = book.sessions[v]; if (s) st.date = s.date; st.gauge = defaultGauge(tp, caliber()).mm; render();
        }, t("Session"))),
        h("div", { class: "gn-formrow" }, field(t("Gauge (mm)"), gaugeIn, gaugeHint), field(t("Date"), dateIn))),
      h("section", { class: "gn-card gn-pane" },
        h("h3", { class: "m-section-title" }, t("Photo")),
        h("p", { class: "gn-meta" }, t("Photograph the whole target, as straight as you can, in landscape if it fits better. The photo stays on this device and is not saved.")),
        h("div", { class: "gn-bigacts" },
          btn(t("Take Photo"), () => cam.click(), { iconName: "camera", cls: "gn-big" }),
          btn(t("Choose Photo"), () => file.click(), { iconName: "image", variant: "ghost", cls: "gn-big" }),
          btn(t("Without Photo"), () => { S.set("last-type", st.typeId); st.step = "hits"; render(); }, { iconName: "target", variant: "ghost", cls: "gn-big" })),
        cam, file));
  }

  // ── step 2 ──
  function sheetOf(tp) {
    let saved = null;
    try { saved = JSON.parse(S.get(`sheet-${tp.id}`, "null")); } catch { saved = null; }
    return saved || tp.sheet || null;
  }
  function currentH() {
    const tp = type();
    if (st.points.length < 4) return null;
    try {
      if (st.mode === "corners") { const sh = sheetOf(tp); return sh ? photoToTarget(st.points, { mode: "corners", sheet: sh }) : null; }
      return photoToTarget(st.points, { mode: "ring", radius: markRings(tp)[st.ringIdx].r });
    } catch { return null; }
  }

  function mark() {
    const tp = type();
    const photo = st.photo;
    const rings = markRings(tp);
    const canvas = h("canvas", { class: "gn-markcanvas", width: photo.width, height: photo.height, role: "img", "aria-label": t("Photo of the target"), tabindex: "0" });
    const ctx = canvas.getContext("2d");
    const prompt = h("p", { class: "gn-markprompt", "aria-live": "polite" });
    const nextBtn = btn(t("Next"), () => rectify(), { iconName: "right", cls: "gn-big" });
    const sheetBox = h("div", { class: "gn-formrow" });
    const scale = () => photo.width / canvas.getBoundingClientRect().width;

    function paint() {
      ctx.drawImage(photo, 0, 0);
      const k = Math.max(photo.width, photo.height) / 900;
      const H = currentH();
      if (H) {
        // draw the target's rings back onto the photo: they must sit on the printed rings
        const back = invertH(H);
        ctx.lineWidth = 2.2 * k;
        ctx.strokeStyle = getComputedStyle(canvas).getPropertyValue("--accent").trim();
        for (const r of markRings(tp)) {
          ctx.beginPath();
          for (let a = 0; a <= 64; a++) { const p = applyH(back, { x: r.r * Math.cos(a / 32 * Math.PI), y: r.r * Math.sin(a / 32 * Math.PI) }); if (a) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }
          ctx.stroke();
        }
      }
      st.points.forEach((p, i) => {
        ctx.beginPath(); ctx.arc(p.x, p.y, 13 * k, 0, Math.PI * 2);
        ctx.fillStyle = getComputedStyle(canvas).getPropertyValue("--accent").trim(); ctx.fill();
        ctx.lineWidth = 3 * k; ctx.strokeStyle = getComputedStyle(canvas).getPropertyValue("--paper-light").trim(); ctx.stroke();
        ctx.fillStyle = getComputedStyle(canvas).getPropertyValue("--accent-ink").trim();
        ctx.font = `700 ${15 * k}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(String(i + 1), p.x, p.y + k);
      });
      const names = POINT_NAMES[st.mode];
      const where = st.mode === "ring" ? (rings[st.ringIdx].label === "black" ? t("the edge of the black") : rings[st.ringIdx].label === "black-inner" ? t("the inner edge of the black") : t("ring {n}", { n: rings[st.ringIdx].value })) : t("the sheet");
      prompt.textContent = st.points.length < 4
        ? t("Tap point {n} of 4: {name} of {where}.", { n: st.points.length + 1, name: t(names[st.points.length]), where })
        : H ? t("Check that the drawn rings sit on the printed rings. Drag a point to correct it.") : t("These points do not work: reset and tap them again.");
      nextBtn.disabled = !H;
    }

    // pointer: tap adds the next point, drag moves the nearest one
    let drag = -1;
    const at = (e) => { const r = canvas.getBoundingClientRect(), k = photo.width / r.width; return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k }; };
    canvas.addEventListener("pointerdown", (e) => {
      const p = at(e), tol = 28 * scale();
      drag = st.points.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < tol);
      if (drag < 0 && st.points.length < 4) { st.points.push(p); drag = st.points.length - 1; }
      if (drag >= 0) { canvas.setPointerCapture(e.pointerId); e.preventDefault(); }
      paint();
    });
    canvas.addEventListener("pointermove", (e) => { if (drag < 0) return; st.points[drag] = at(e); paint(); });
    const end = () => { drag = -1; };
    canvas.addEventListener("pointerup", end); canvas.addEventListener("pointercancel", end);

    const drawSheet = () => {
      if (st.mode !== "corners") { clear(sheetBox); return; }
      const sh = sheetOf(tp) || { w: "", h: "", cx: "", cy: "" };
      const num = (k, label) => { const el = input(sh[k] === "" ? "" : F.dec(sh[k], 0), { inputmode: "decimal", class: "m-input gn-num" });
        el.addEventListener("change", () => { const cur = { ...(sheetOf(tp) || {}) }; cur[k] = F.parseNum(el.value); if (["w", "h", "cx", "cy"].every((x) => cur[x] > 0)) S.set(`sheet-${tp.id}`, JSON.stringify({ w: cur.w, h: cur.h, cx: cur.cx, cy: cur.cy })); paint(); });
        return field(label, el); };
      clear(sheetBox, num("w", t("Sheet Width (mm)")), num("h", t("Sheet Height (mm)")), num("cx", t("Centre From Left (mm)")), num("cy", t("Centre From Top (mm)")));
    };
    const ui = h("div", { class: "gn-mark" },
      h("div", { class: "gn-markbar" },
        seg([["ring", t("Ring")], ["corners", t("Sheet Corners")]], st.mode, (v) => { st.mode = v; st.points = []; render(); }, t("Mark By")),
        st.mode === "ring" ? select(rings.map((r, i) => [i, r.label === "black" ? t("Edge of the Black") : r.label === "black-inner" ? t("Inner Edge of the Black") : t("Ring {n}", { n: r.value })]), st.ringIdx, (v) => { st.ringIdx = Number(v); paint(); }, t("Ring to Mark")) : null,
        btn(t("Reset"), () => { st.points = []; paint(); }, { iconName: "undo", variant: "ghost", cls: "gn-small" })),
      sheetBox, prompt,
      h("div", { class: "gn-markwrap" }, canvas),
      h("div", { class: "gn-endrow" },
        btn(t("Other Photo"), () => { wipe(st.photo); st.photo = null; st.step = st.which === "ref" ? "hits" : "setup"; render(); }, { variant: "ghost" }),
        nextBtn));
    drawSheet();
    requestAnimationFrame(paint);
    return ui;
  }

  function rectify() {
    const H = currentH();
    if (!H) return;
    const tp = type();
    const half = viewHalf(tp);
    const fr = frame(half, RECT_SIZE);
    const src = st.photo.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, st.photo.width, st.photo.height);
    const out = warp(src.data, src.width, src.height, 4, invertH(H), fr, { outside: 0 });
    const gray = toGray(out, RECT_SIZE, RECT_SIZE);
    if (st.which === "ref") {
      st.ref = { gray };
      st.which = "main";
    } else {
      const c = document.createElement("canvas");
      c.width = c.height = RECT_SIZE;
      c.getContext("2d").putImageData(new ImageData(out, RECT_SIZE, RECT_SIZE), 0, 0);
      c.toBlob((blob) => {
        const url = URL.createObjectURL(blob);
        urls.add(url);
        st.rect = { url, half, fr, gray };
        wipe(c);
        render();
      }, "image/jpeg", 0.88);
    }
    wipe(st.photo); st.photo = null;      // the rectified copy is all we keep (in memory) from here on
    st.points = []; st.step = "hits"; st.suggestions = []; st.detect = null;
    render();
  }

  // ── step 3 ──
  function hitsStep() {
    const tp = type();
    const figBox = h("div", { class: "gn-editfig" });
    const panel = h("div", { class: "gn-editpanel" });
    let svg = null;

    function drawFig() {
      const group = st.hits.length ? groupStats(st.hits, st.gauge) : null;
      svg = targetSvg(tp, { hits: st.hits, gauge: st.gauge, group, suggestions: st.suggestions, selected: st.selected, photo: st.rect?.url, photoHalf: st.rect?.half, showPhoto: st.showPhoto && !!st.rect, numbers: !st.rect || !st.showPhoto, cls: "gn-editsvg", label: t("Target: tap to add a hit, drag to move it") });
      svg.setAttribute("tabindex", "0");
      bind(svg);
      clear(figBox, svg);
    }

    function mm(e) {
      const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
      const q = p.matrixTransform(svg.getScreenCTM().inverse());
      return { x: q.x, y: -q.y };
    }
    function bind(el) {
      let drag = -1, down = null, moved = false;
      const tolOf = () => Math.max(st.gauge * 0.7, 16 * (el.viewBox.baseVal.width / el.getBoundingClientRect().width));
      el.addEventListener("pointerdown", (e) => {
        const p = mm(e), tol = tolOf();
        down = { x: e.clientX, y: e.clientY }; moved = false;
        let bi = -1, bd = Infinity;
        st.hits.forEach((q, i) => { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; bi = i; } });
        if (bi >= 0 && bd < tol) { drag = bi; st.selected = bi; el.setPointerCapture(e.pointerId); e.preventDefault(); return; }
        drag = -1;
      });
      el.addEventListener("pointermove", (e) => {
        if (!down) return;
        if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) moved = true;
        if (drag < 0 || !moved) return;
        const p = mm(e);
        st.hits[drag] = { ...st.hits[drag], x: round1(p.x), y: round1(p.y) };
        const c = el.querySelector(`[data-i="${drag}"]`);
        c?.setAttribute("cx", p.x); c?.setAttribute("cy", -p.y);
      });
      el.addEventListener("pointerup", (e) => {
        if (!down) return;
        const p = mm(e), tol = tolOf();
        if (drag < 0 && !moved) {
          const si = st.suggestions.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < tol);
          if (si >= 0) { const [q] = st.suggestions.splice(si, 1); st.hits.push({ x: q.x, y: q.y, s: st.series }); st.selected = st.hits.length - 1; }
          else { st.hits.push({ x: round1(p.x), y: round1(p.y), s: st.series }); st.selected = st.hits.length - 1; }
        }
        down = null; drag = -1;
        update();
      });
      el.addEventListener("pointercancel", () => { down = null; drag = -1; update(); });
      el.addEventListener("keydown", (e) => {
        const i = st.selected;
        if (i < 0 || !st.hits[i]) return;
        const step = e.shiftKey ? 2 : 0.5;
        const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
        if (mv) { e.preventDefault(); st.hits[i] = { ...st.hits[i], x: round1(st.hits[i].x + mv[0]), y: round1(st.hits[i].y + mv[1]) }; update(true); }
        else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeHit(i); }
      });
    }

    function removeHit(i) { st.hits.splice(i, 1); st.selected = -1; update(); }

    function suggest() {
      if (!st.rect || st.busy) return;
      st.busy = true; drawPanel();
      setTimeout(() => {
        try {
          const res = detectHits(st.rect.gray, st.rect.fr, tp, st.gauge, { reference: st.ref?.gray || null });
          st.suggestions = res.hits.filter((q) => !st.hits.some((p) => Math.hypot(p.x - q.x, p.y - q.y) < st.gauge * 0.8));
          st.detect = res;
        } finally { st.busy = false; update(); }
      }, 30);
    }

    function drawPanel() {
      const sc = scoreAll(tp, st.hits, st.gauge);
      const group = st.hits.length ? groupStats(st.hits, st.gauge) : null;
      const nSeries = Math.max(st.series + 1, ...st.hits.map((p) => (p.s || 0) + 1), 1);
      const seriesSeg = h("div", { class: "gn-chips", role: "group", "aria-label": t("Series") },
        Array.from({ length: nSeries }, (_, i) => h("button", { type: "button", class: "m-chip gn-serieschip", "data-c": seriesColor(i), "aria-pressed": String(st.series === i), onclick: () => {
          st.series = i;
          if (st.selected >= 0 && st.hits[st.selected]) st.hits[st.selected] = { ...st.hits[st.selected], s: i };
          update();
        } }, t("Series {n}", { n: i + 1 }))),
        h("button", { type: "button", class: "m-chip", onclick: () => { st.series = nSeries; st.selected = -1; update(); } }, icon("plus", { cls: "gn-ico gn-chipico" }), t("New Series")));
      const det = st.detect;
      const reasonText = { none: t("No holes found."), doubtful: t("Some suggestions are doubtful (marked in the warning colour)."), "low-contrast": t("The photo has little contrast or a lot of noise."), count: t("The number of holes differs from the shots.") };
      const sel = st.hits[st.selected];
      clear(panel,
        h("div", { class: "m-kpis gn-kpis gn-editkpis" },
          h("div", { class: "m-kpi" }, h("b", {}, F.int(sc.rings)), h("span", {}, t("Rings"))),
          h("div", { class: "m-kpi" }, h("b", {}, F.dec(sc.decimal, 1)), h("span", {}, t("Tenths"))),
          h("div", { class: "m-kpi" }, h("b", {}, F.int(sc.count)), h("span", {}, t("Hits")))),
        seriesSeg,
        h("div", { class: "gn-acts" },
          st.rect ? btn(st.busy ? t("Searching…") : t("Suggest Hits"), suggest, { iconName: "search", variant: "ghost", cls: "gn-small", disabled: st.busy }) : null,
          st.rect ? btn(st.showPhoto ? t("Hide Photo") : t("Show Photo"), () => { st.showPhoto = !st.showPhoto; update(); }, { iconName: st.showPhoto ? "eyeoff" : "eye", variant: "ghost", cls: "gn-small" }) : null,
          st.rect && !st.ref ? btn(t("Compare With Empty Target"), () => refPick.click(), { iconName: "copy", variant: "ghost", cls: "gn-small", title: t("A photo of an unused target of the same type helps the suggestions") }) : null,
          sel ? btn(t("Delete Hit"), () => removeHit(st.selected), { iconName: "trash", variant: "ghost", cls: "gn-small" }) : null),
        sel ? h("p", { class: "gn-meta" }, (() => { const s = scoreHit(tp, sel, st.gauge); return t("Selected: hit {n}, ring {ring} ({dec}), {mm} mm from the centre. Arrow keys move it.", { n: st.selected + 1, ring: s.ring, dec: F.dec(s.decimal, 1), mm: F.dec(s.dist, 1) }); })()) : null,
        det && (st.suggestions.length || det.unsure) ? h("div", { class: "m-notice gn-suggest", "data-tone": det.unsure ? "warn" : null },
          h("b", {}, st.suggestions.length ? tn(st.suggestions.length, "{n} suggestion: tap it to accept.", "{n} suggestions: tap one to accept.") : t("No further suggestions.")),
          det.unsure ? h("p", {}, t("Please check carefully:"), " ", det.reasons.map((r) => reasonText[r]).filter(Boolean).join(" ")) : null,
          st.suggestions.length ? h("div", { class: "gn-acts" },
            btn(t("Accept All"), () => { st.hits.push(...st.suggestions.map((q) => ({ x: q.x, y: q.y, s: st.series }))); st.suggestions = []; update(); }, { iconName: "check", cls: "gn-small" }),
            btn(t("Discard Suggestions"), () => { st.suggestions = []; st.detect = null; update(); }, { variant: "ghost", cls: "gn-small" })) : null) : null,
        groupCard(group),
        st.hits.length ? hitList(tp) : null,
        saveBox(sc));
    }

    function hitList(tp) {
      return h("details", { class: "gn-card gn-pane gn-table" }, h("summary", {}, tn(st.hits.length, "{n} hit", "{n} hits")),
        h("ul", { class: "gn-hitlist" }, st.hits.map((p, i) => { const s = scoreHit(tp, p, st.gauge); return h("li", {},
          h("button", { type: "button", class: "gn-hitrow", "aria-pressed": String(st.selected === i), onclick: () => { st.selected = i; update(); } },
            h("span", { class: "m-chart-key", "data-c": seriesColor(p.s || 0) }, `${F.int(i + 1)}`), h("span", {}, t("Series {n}", { n: (p.s || 0) + 1 })), h("b", {}, `${s.ring} · ${F.dec(s.decimal, 1)}`)),
          iconButton("trash", t("Delete hit {n}", { n: i + 1 }), () => removeHit(i), { cls: "gn-hitdel" })); })));
    }

    function saveBox(sc) {
      const sess = book.sessions[st.sessionId];
      const sums = seriesSums(tp, st.hits, st.gauge);
      return h("section", { class: "gn-card gn-pane gn-savebox" },
        sess ? h("label", { class: "gn-check" }, h("input", { type: "checkbox", checked: st.write, onchange: (e) => { st.write = e.target.checked; drawPanel(); } }),
          h("span", {}, t("Use the series as the results of the session ({date})", { date: F.date(sess.date) }))) : null,
        sess && st.write ? seg([["rings", t("Whole Rings")], ["decimal", t("Tenths")]], st.count, (v) => { st.count = v; drawPanel(); }, t("Count")) : null,
        sess && st.write ? h("p", { class: "m-hint" }, sums.map((x) => F.dec(x[st.count], st.count === "decimal" ? 1 : 0)).join(" · ") || "–") : null,
        h("div", { class: "gn-endrow" },
          btn(t("Cancel"), () => done(target?.id || null), { variant: "ghost" }),
          btn(t("Save Target"), () => save(sums), { iconName: "check", disabled: !st.hits.length })));
    }

    async function save(sums) {
      const id = target?.id || newId("t");
      const rec = { id, sessionId: book.sessions[st.sessionId] ? st.sessionId : "", typeId: st.typeId, date: st.date, caliber: st.gauge, hits: st.hits.map((p) => ({ x: round1(p.x), y: round1(p.y), s: p.s || 0 })), note: target?.note || "" };
      const ok = await app.act(async () => {
        await app.update((d) => {
          d.targets[id] = rec;
          if (st.write && rec.sessionId && d.sessions[rec.sessionId]) d.sessions[rec.sessionId].series = sums.map((x) => x[st.count]);
        }, target ? "Target changed" : "Target added");
        return true;
      });
      if (ok) { app.toast(t("Target saved")); done(id); }
    }

    function update(keepFocus) { drawFig(); drawPanel(); if (keepFocus) svg.focus({ preventScroll: true }); }

    const refPick = h("input", { type: "file", accept: "image/*", hidden: true });
    refPick.addEventListener("change", () => app.act(async () => {
      const f = refPick.files?.[0]; refPick.value = "";
      if (!f) return;
      wipe(st.photo);
      st.photo = await readPhoto(f); st.which = "ref"; st.points = []; st.step = "mark"; render();
    }));

    const ui = h("div", { class: "gn-edithits" },
      h("p", { class: "gn-meta gn-markprompt" }, st.rect ? t("Tap a hole to mark a hit, drag a hit to move it. Suggestions are only shown when you ask for them.") : t("Without a photo: tap where the hits are on the target.")),
      h("div", { class: "gn-editlayout" }, figBox, panel), refPick);
    update();
    return ui;
  }

  render();
  return { destroy: cleanup };
}

const round1 = (v) => Math.round(v * 10) / 10;
/** Marking starts on the edge of the black (easiest to see on a photo), else on the outer ring. */
const blackIdx = (tp) => Math.max(0, markRings(tp).findIndex((r) => r.label === "black"));
