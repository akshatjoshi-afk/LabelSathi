const MAX_DIMENSION = 1600;
const MAX_BYTES = 2 * 1024 * 1024;

export interface CompressedImage {
  base64: string;
  dataUrl: string;
  contentType: "image/jpeg";
  width: number;
  height: number;
}

export interface ImageStripPayload {
  image_base64: string;
  content_type: "image/jpeg";
  y0: number;
  y1: number;
}

/**
 * Downscale an image file to at most 1600px on the long side and <= 2 MB JPEG,
 * respecting EXIF orientation when supported by the browser.
 */
export async function compressImage(file: File): Promise<CompressedImage> {
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  }).catch(async () => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    try {
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Failed to load image."));
        img.src = url;
      });
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  });

  const srcWidth = bitmap.width;
  const srcHeight = bitmap.height;
  const scale = Math.min(1, MAX_DIMENSION / Math.max(srcWidth, srcHeight));
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable.");
  }
  ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
  if ("close" in bitmap && typeof bitmap.close === "function") {
    bitmap.close();
  }

  let quality = 0.88;
  let dataUrl = canvas.toDataURL("image/jpeg", quality);

  while (quality > 0.45 && dataUrl.length * 0.75 > MAX_BYTES) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }

  const base64 = dataUrl.split(",", 2)[1] ?? "";
  return {
    base64,
    dataUrl,
    contentType: "image/jpeg",
    width: targetWidth,
    height: targetHeight,
  };
}

/**
 * Slice an image dataUrl on a canvas into 1 strip if its height is under 900 px,
 * otherwise 3 overlapping strips (each about 40% height, 10% overlap), JPEG quality 0.85.
 */
export async function sliceImageIntoStrips(
  compressed: CompressedImage
): Promise<ImageStripPayload[]> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Failed to load compressed image for slicing."));
    img.src = compressed.dataUrl;
  });

  const width = img.width;
  const height = img.height;

  // 1 strip if height is under 900 px
  if (height < 900) {
    return [
      {
        image_base64: compressed.base64,
        content_type: "image/jpeg",
        y0: 0.0,
        y1: 1.0,
      },
    ];
  }

  // 3 overlapping strips: each ~40% of height, 10% overlap
  // Strip 1: 0% to 40% (y0=0.0, y1=0.40)
  // Strip 2: 30% to 70% (y0=0.30, y1=0.70)
  // Strip 3: 60% to 100% (y0=0.60, y1=1.00)
  const stripRanges: [number, number][] = [
    [0.0, 0.40],
    [0.30, 0.70],
    [0.60, 1.00],
  ];

  const strips: ImageStripPayload[] = [];
  const stripCanvas = document.createElement("canvas");
  const stripCtx = stripCanvas.getContext("2d");
  if (!stripCtx) {
    throw new Error("Strip Canvas 2D context unavailable.");
  }

  for (const [y0, y1] of stripRanges) {
    const sy = Math.floor(y0 * height);
    const sh = Math.ceil((y1 - y0) * height);

    stripCanvas.width = width;
    stripCanvas.height = sh;

    stripCtx.clearRect(0, 0, width, sh);
    stripCtx.drawImage(img, 0, sy, width, sh, 0, 0, width, sh);

    const stripDataUrl = stripCanvas.toDataURL("image/jpeg", 0.85);
    const stripB64 = stripDataUrl.split(",", 2)[1] ?? "";

    strips.push({
      image_base64: stripB64,
      content_type: "image/jpeg",
      y0,
      y1,
    });
  }

  return strips;
}

