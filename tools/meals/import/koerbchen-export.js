// Körbchen → Mace Meals: saves your own Körbchen recipes as one JSON file that Mace Meals
// imports (menu ⋯ → Import Archive). Körbchen offers no export without a paid account.
//
// How to use (desktop browser):
//  1. Open https://web.koerbchen.app and sign in. Wait until your recipes are shown.
//  2. Open the developer tools (F12) → Console. Chrome asks you to type "allow pasting" first.
//  3. Paste this whole file and press Enter. The download starts when it is done.
//
// It only reads: the recipes your account owns (the same query the app runs), and the first
// photo of each recipe, cropped to 2:1 like Mace Meals photos. Nothing is sent anywhere else;
// the file is created in your browser. Recipes only shared with you through a household are
// not included. Körbchen may change its app at any time; then this script stops working.

(async () => {
  const FB = "https://www.gstatic.com/firebasejs/11.7.0";
  const PATH = "env/prod/recipes";
  const log = (...a) => console.log("%c[Körbchen-Export]", "color:#e8731a;font-weight:bold", ...a);

  // ── connect to the app's own Firebase session ──
  let uid, docs;
  try {
    const { getApps } = await import(`${FB}/firebase-app.js`);
    const app = getApps()[0];
    if (!app) throw new Error("no app");
    const { getAuth } = await import(`${FB}/firebase-auth.js`);
    const auth = getAuth(app);
    await auth.authStateReady?.();
    uid = auth.currentUser?.uid;
    if (!uid) throw new Error("Not signed in. Sign in to Körbchen first, then run this again.");
    const fs = await import(`${FB}/firebase-firestore.js`);
    const snap = await fs.getDocs(fs.query(fs.collection(fs.getFirestore(app), PATH), fs.where(`access.${uid}`, "==", true)));
    docs = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  } catch (err) {
    const fb = window.firebase;
    if (/Not signed in/.test(err?.message) || !fb?.apps?.length) { console.error("[Körbchen-Export]", err?.message === "no app" ? "Körbchen is not loaded in this tab. Open web.koerbchen.app, sign in and try again." : err); return; }
    uid = fb.auth().currentUser?.uid;
    if (!uid) { console.error("[Körbchen-Export] Not signed in. Sign in to Körbchen first, then run this again."); return; }
    const snap = await fb.firestore().collection(PATH).where(`access.${uid}`, "==", true).get();
    docs = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  }
  log(`${docs.length} recipes found. Loading photos…`);

  // Firestore values → plain JSON (timestamps as ISO strings)
  const plain = (v) => {
    if (v == null || typeof v !== "object") return v;
    if (typeof v.toDate === "function") { try { return v.toDate().toISOString(); } catch { return null; } }
    if (Array.isArray(v)) return v.map(plain);
    const o = {};
    for (const [k, x] of Object.entries(v)) if (k !== "access" && k !== "accessGroup" && k !== "shareLink") o[k] = plain(x);
    return o;
  };
  const recipes = docs.map(plain);

  // ── photos: first image of each recipe, centre 2:1, at most 1600 px wide ──
  const toDataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  // The app has usually shown these images already; a cached copy loaded without CORS
  // cannot be read, so every request goes past the cache. Thumbnails are tried after the
  // original (largest first). Sites that do not allow it (no CORS) give no photo.
  async function load(url) {
    const res = await fetch(url, { credentials: "omit", cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return createImageBitmap(await res.blob());
  }
  async function photo(img) {
    const thumbs = Object.entries(img.thumbnails || {}).sort((x, y) => parseInt(y[0]) - parseInt(x[0])).map(([, u]) => u);
    let bmp = null;
    for (const url of [img.url, ...thumbs].filter(Boolean)) { try { bmp = await load(url); break; } catch { /* next */ } }
    if (!bmp) throw new Error("no photo");
    const sw = Math.min(bmp.width, bmp.height * 2), sh = sw / 2;
    const w = Math.min(1600, Math.round(sw));
    const c = document.createElement("canvas");
    c.width = w; c.height = Math.round(w / 2);
    const g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, 0, 0, c.width, c.height);
    bmp.close?.();
    return toDataUrl(await new Promise((r) => c.toBlob(r, "image/jpeg", 0.86)));
  }
  const photos = {};
  let done = 0, failed = 0;
  const queue = recipes.filter((r) => Array.isArray(r.images) && r.images[0]?.url);
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let r; (r = queue.shift());) {
      try { photos[r.id] = await photo(r.images[0]); } catch { failed++; }
      if (++done % 10 === 0) log(`${done} photos…`);
    }
  }));
  if (failed) log(`${failed} photos could not be loaded (the website does not allow it); those recipes are exported without a photo.`);

  // ── download ──
  const data = { format: "koerbchen-dump", version: 1, exported: new Date().toISOString(), recipes, photos };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  a.download = `koerbchen-export-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(a); a.click(); a.remove();
  log(`Done: ${recipes.length} recipes, ${Object.keys(photos).length} photos. In Mace Meals: menu ⋯ → Import Archive → choose this file.`);
})();
