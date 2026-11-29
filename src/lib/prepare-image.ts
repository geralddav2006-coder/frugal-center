/**
 * Shrinks a photo in the browser before upload. Phone photos are often 3–10 MB and 4000px wide;
 * we only ever show them at a few hundred pixels, and uploads are capped at a few MB.
 * Small JPG/PNG/WebP files that already fit are sent as they are.
 */
const MAX_DIM = { logos: 800, covers: 2000, deals: 1600 } as const;
const KEEP_UNDER_BYTES = 900 * 1024;
const OK_TYPES = ["image/jpeg", "image/png", "image/webp"];

type Folder = keyof typeof MAX_DIM;

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if ("createImageBitmap" in window) {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // Fall through to <img>, which some browsers decode more formats with.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("We couldn't read that photo. Try a JPG or PNG.");
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function prepareImage(file: File, folder: Folder): Promise<File> {
  const max = MAX_DIM[folder];
  if (OK_TYPES.includes(file.type) && file.size <= KEEP_UNDER_BYTES) {
    // Small enough already; only resize if it's also very large in pixels.
    const probe = await decode(file).catch(() => null);
    const fits = probe ? Math.max(probe.width, probe.height) <= max : true;
    probe?.close();
    if (fits) return file;
  }

  const img = await decode(file);
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    img.close();
    throw new Error("We couldn't prepare that photo. Try another one.");
  }
  // Logos keep transparency (PNG); photos become JPEG, which is far smaller.
  const keepAlpha = folder === "logos" && file.type !== "image/jpeg";
  if (!keepAlpha) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img.source, 0, 0, w, h);
  img.close();

  let blob = keepAlpha ? await toBlob(canvas, "image/png") : await toBlob(canvas, "image/jpeg", 0.85);
  if (blob && blob.size > 3.5 * 1024 * 1024 && !keepAlpha) blob = await toBlob(canvas, "image/jpeg", 0.7);
  if (!blob) throw new Error("We couldn't prepare that photo. Try another one.");
  const base = file.name.replace(/\.[^.]+$/, "") || "photo";
  return new File([blob], `${base}.${keepAlpha ? "png" : "jpg"}`, { type: blob.type });
}
