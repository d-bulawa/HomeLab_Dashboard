// Image helpers in the browser: load a Blob as an <img>, crop a 2:1 recipe photo.

export function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Not a Readable Image")); };
    img.src = url;
  });
}

/** Crop { sx, sy, sw, sh } (source pixels) and scale to width × width/2 as JPEG. */
export async function cropWide(img, { sx, sy, sw, sh }, width = 1600) {
  const w = Math.min(width, Math.round(sw)), hgt = Math.round(w / 2);
  const c = document.createElement("canvas");
  c.width = w; c.height = hgt;
  const g = c.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(img, sx, sy, sw, sh, 0, 0, w, hgt);
  return new Promise((r) => c.toBlob(r, "image/jpeg", 0.86));
}
