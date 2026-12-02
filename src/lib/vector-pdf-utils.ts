export interface CachedPdfImage {
  dataUrl: string;
  format: "PNG" | "JPEG";
  pixelWidth: number;
  pixelHeight: number;
}

const imageCache = new Map<string, Promise<CachedPdfImage | null>>();

export function hexToRgb(hex?: string | null, fallback: [number, number, number] = [2, 102, 77]): [number, number, number] {
  if (!hex) return fallback;
  const cleaned = hex.trim().replace("#", "");
  if (cleaned.length === 3) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    return Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b) ? [r, g, b] : fallback;
  }
  if (cleaned.length >= 6) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    return Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b) ? [r, g, b] : fallback;
  }
  return fallback;
}

/**
 * Normalizes punctuation outside Standard Type1 Latin-1 / WinAnsi so built-in
 * jsPDF Times & Helvetica fonts never render garbled glyph boxes.
 */
export function normalizePdfLatinText(input: string): string {
  if (!input) return "";
  return input
    .replace(/\u2014|\u2013/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/\u2022/g, "-")
    .replace(/\u00A0/g, " ");
}

/**
 * Checks whether any string uses scripts outside Latin-1 / European punctuation
 * (e.g. CJK Chinese characters), where DOM raster capture should be used instead.
 */
export function containsNonLatinScript(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x024f) continue;
    if (
      code === 0x2013 ||
      code === 0x2014 ||
      code === 0x2018 ||
      code === 0x2019 ||
      code === 0x201c ||
      code === 0x201d ||
      code === 0x2022 ||
      code === 0x2026 ||
      code === 0x20ac
    ) {
      continue;
    }
    return true;
  }
  return false;
}

export function fitMmDimensions(
  pixelWidth: number,
  pixelHeight: number,
  maxWidthMm: number,
  maxHeightMm: number
): { widthMm: number; heightMm: number } {
  if (!pixelWidth || !pixelHeight) {
    return { widthMm: maxWidthMm, heightMm: maxHeightMm };
  }
  const ratio = Math.min(maxWidthMm / pixelWidth, maxHeightMm / pixelHeight);
  return {
    widthMm: Math.max(4, pixelWidth * ratio),
    heightMm: Math.max(4, pixelHeight * ratio),
  };
}

async function fetchAndPrepareImage(url: string): Promise<CachedPdfImage | null> {
  if (!url) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);

  try {
    const response = await fetch(url, { signal: controller.signal, mode: "cors" });
    if (!response.ok) return null;
    const blob = await response.blob();
    const mime = (blob.type || "").toLowerCase();

    if (typeof document !== "undefined") {
      const objectUrl = URL.createObjectURL(blob);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = (e) => reject(e);
          el.src = objectUrl;
        });

        const canvas = document.createElement("canvas");
        const w = img.naturalWidth || 300;
        const h = img.naturalHeight || 100;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0, w, h);

        const isJpeg = mime.includes("jpeg") || mime.includes("jpg");
        const format: "PNG" | "JPEG" = isJpeg ? "JPEG" : "PNG";
        const dataUrl = isJpeg ? canvas.toDataURL("image/jpeg", 0.94) : canvas.toDataURL("image/png");
        return { dataUrl, format, pixelWidth: w, pixelHeight: h };
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    }

    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Fetches and caches company logos, stamps, and signatures in memory so repeated
 * PDF exports finish instantaneously without re-downloading images.
 */
export function loadCachedImageForPdf(url?: string | null): Promise<CachedPdfImage | null> {
  const cleanUrl = url?.trim();
  if (!cleanUrl) return Promise.resolve(null);
  const existing = imageCache.get(cleanUrl);
  if (existing) return existing;

  const promise = fetchAndPrepareImage(cleanUrl).then((res) => {
    if (!res) {
      imageCache.delete(cleanUrl);
    }
    return res;
  });
  imageCache.set(cleanUrl, promise);
  return promise;
}
