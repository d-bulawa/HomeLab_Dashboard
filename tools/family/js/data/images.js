// Image helpers in the browser: square crop of a profile photo to 640 px, and loading
// a Blob as an <img>.

export function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Not a readable image")); };
    img.src = url;
  });
}

/**
 * Crop a square from an image and scale it to `size` px. crop = { x, y, s } as fractions of
 * the image's shorter side ... in source pixels: { sx, sy, ss }.
 */
export async function cropSquare(img, { sx, sy, ss }, size = 640) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(img, sx, sy, ss, ss, 0, 0, size, size);
  return new Promise((r) => c.toBlob(r, "image/jpeg", 0.88));
}
