// Photos are made small in the browser before upload: drawn onto a canvas (which applies the camera's
// rotation and drops EXIF, GPS and every other metadata) and saved as a JPEG of at most 1600 px. The original
// file never leaves the device. guns-api cleans the bytes once more.
export const MAX_SIDE = 1600;

export async function shrinkPhoto(file, { maxSide = MAX_SIDE, quality = 0.85 } = {}) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), hgt = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = hgt;
  canvas.getContext("2d").drawImage(bmp, 0, 0, w, hgt);
  bmp.close?.();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not read the photo"))), "image/jpeg", quality));
}
