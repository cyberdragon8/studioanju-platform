// Downloads one picture in this browser, from the listing the designer is viewing, and makes it small enough to
// send. Used by Clip This Listing in the panel and by the one click import in the background worker.

// Sending is capped below the platform's request size. Larger pictures are made smaller here first.
export const MAX_SEND_BYTES = 3.5 * 1024 * 1024;

export async function fetchPicture(url) {
  const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
  if (!response.ok) throw new Error(`Picture answered ${response.status}`);
  let blob = await response.blob();
  const type = (blob.type || "").split(";")[0];
  if (type === "application/pdf") return blob.size <= MAX_SEND_BYTES ? blob : null;
  if (!/^image\/(jpeg|png|webp)$/.test(type) || blob.size > MAX_SEND_BYTES) {
    // Saved again as a JPEG no more than 2,400 pixels on the long side. This also turns AVIF into JPEG.
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.86 });
  }
  return blob.size <= MAX_SEND_BYTES ? blob : null;
}
