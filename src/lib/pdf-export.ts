import type jsPDF from "jspdf";
import { saveJsPdfDownload } from "@/lib/native-download";

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const A4_PX_WIDTH = 794;
const A4_PX_HEIGHT = 1123;

interface CaptureOptions {
  scale: number;
  format: "PNG" | "JPEG";
  jpegQuality?: number;
}

async function waitForImagesAndFonts(root: HTMLElement): Promise<void> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Ignore font loading errors and proceed
    }
  }

  const images = Array.from(root.querySelectorAll("img"));
  await Promise.all(
    images.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) {
            resolve();
            return;
          }
          const done = () => resolve();
          img.addEventListener("load", done, { once: true });
          img.addEventListener("error", done, { once: true });
          setTimeout(done, 3500);
        })
    )
  );
}

function sanitizeClonedStylesForHtml2Canvas(originalRoot: HTMLElement, clonedRoot: HTMLElement) {
  const origElements = [originalRoot, ...Array.from(originalRoot.querySelectorAll<HTMLElement>("*"))];
  const cloneElements = [clonedRoot, ...Array.from(clonedRoot.querySelectorAll<HTMLElement>("*"))];
  const colorProps = [
    "color",
    "background-color",
    "border-top-color",
    "border-right-color",
    "border-bottom-color",
    "border-left-color",
    "outline-color",
  ];

  const probeCanvas = document.createElement("canvas");
  probeCanvas.width = 1;
  probeCanvas.height = 1;
  const probeCtx = probeCanvas.getContext("2d");

  const normalizeColor = (value: string): string => {
    if (!value || (!value.includes("oklch") && !value.includes("oklab") && !value.includes("color-mix"))) {
      return value;
    }
    if (!probeCtx) return value;
    try {
      probeCtx.clearRect(0, 0, 1, 1);
      probeCtx.fillStyle = "rgba(0,0,0,0)";
      probeCtx.fillStyle = value;
      probeCtx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = probeCtx.getImageData(0, 0, 1, 1).data;
      return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
    } catch {
      return value;
    }
  };

  for (let i = 0; i < Math.min(origElements.length, cloneElements.length); i++) {
    const origEl = origElements[i];
    const cloneEl = cloneElements[i];
    const computed = window.getComputedStyle(origEl);
    for (const prop of colorProps) {
      const val = computed.getPropertyValue(prop);
      if (val && (val.includes("oklch") || val.includes("oklab") || val.includes("color-mix"))) {
        cloneEl.style.setProperty(prop, normalizeColor(val), "important");
      }
    }
  }
}

async function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

async function captureElementDataUrl(
  element: HTMLElement,
  options: CaptureOptions
): Promise<{ dataUrl: string; widthPx: number; heightPx: number }> {
  await waitForImagesAndFonts(element);

  const baseWidth = element.offsetWidth || A4_PX_WIDTH;
  const baseHeight = Math.max(element.scrollHeight || element.offsetHeight || A4_PX_HEIGHT, A4_PX_HEIGHT);
  const scaledWidth = Math.round(baseWidth * options.scale);
  const scaledHeight = Math.round(baseHeight * options.scale);

  try {
    const domtoimageMod = await import("dom-to-image-more");
    const domtoimage = domtoimageMod.default || domtoimageMod;
    const domToImageOptions = {
      bgcolor: "#ffffff",
      width: scaledWidth,
      height: scaledHeight,
      cacheBust: false,
      style: {
        transform: `scale(${options.scale})`,
        transformOrigin: "top left",
        width: `${baseWidth}px`,
        height: `${baseHeight}px`,
        margin: "0",
      },
    };

    const dataUrl =
      options.format === "JPEG"
        ? await domtoimage.toJpeg(element, {
            ...domToImageOptions,
            quality: options.jpegQuality ?? 0.95,
          })
        : await domtoimage.toPng(element, domToImageOptions);

    return { dataUrl, widthPx: scaledWidth, heightPx: scaledHeight };
  } catch (domImgErr) {
    console.warn("dom-to-image high-res capture fallback to html2canvas:", domImgErr);

    const html2canvasMod = await import("html2canvas");
    const html2canvas = html2canvasMod.default || html2canvasMod;

    const canvas = await html2canvas(element, {
      scale: options.scale,
      useCORS: true,
      allowTaint: false,
      backgroundColor: "#ffffff",
      logging: false,
      width: baseWidth,
      height: baseHeight,
      windowWidth: baseWidth,
      onclone: (_clonedDoc, clonedEl) => {
        sanitizeClonedStylesForHtml2Canvas(element, clonedEl);
      },
    });

    const dataUrl =
      options.format === "JPEG"
        ? canvas.toDataURL("image/jpeg", options.jpegQuality ?? 0.95)
        : canvas.toDataURL("image/png");

    return { dataUrl, widthPx: canvas.width, heightPx: canvas.height };
  }
}

async function buildPdfDocument(elements: HTMLElement[], options: CaptureOptions): Promise<jsPDF> {
  const { jsPDF: JsPDF } = await import("jspdf");
  const pdf = new JsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  // Capture all pages in parallel for fast multi-page fallback exports
  const capturedPages = await Promise.all(
    elements.map(async (el) => {
      const { dataUrl, widthPx } = await captureElementDataUrl(el, options);
      const img = await loadHtmlImage(dataUrl);
      return { dataUrl, widthPx, img };
    })
  );

  let isFirstPage = true;
  for (const { dataUrl, widthPx, img } of capturedPages) {
    const pageSlicePxHeight = Math.round(widthPx * (A4_HEIGHT_MM / A4_WIDTH_MM));
    const totalPagesForEl =
      img.height <= pageSlicePxHeight * 1.03 ? 1 : Math.ceil(img.height / pageSlicePxHeight);

    if (totalPagesForEl === 1) {
      if (!isFirstPage) {
        pdf.addPage();
      }
      isFirstPage = false;
      pdf.addImage(dataUrl, options.format, 0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, undefined, "FAST");
      continue;
    }

    const sliceCanvas = document.createElement("canvas");
    sliceCanvas.width = img.width;
    sliceCanvas.height = pageSlicePxHeight;
    const ctx = sliceCanvas.getContext("2d");

    for (let pageIdx = 0; pageIdx < totalPagesForEl; pageIdx++) {
      const sy = pageIdx * pageSlicePxHeight;
      const remainingHeight = Math.min(pageSlicePxHeight, img.height - sy);
      if (remainingHeight <= 4) break;

      if (!isFirstPage) {
        pdf.addPage();
      }
      isFirstPage = false;

      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
        ctx.drawImage(img, 0, sy, img.width, remainingHeight, 0, 0, img.width, remainingHeight);
        const sliceUrl =
          options.format === "JPEG"
            ? sliceCanvas.toDataURL("image/jpeg", options.jpegQuality ?? 0.95)
            : sliceCanvas.toDataURL("image/png");
        pdf.addImage(sliceUrl, options.format, 0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, undefined, "FAST");
      }
    }
  }

  return pdf;
}

function resolveTargetPageElements(elementOrPages: HTMLElement | HTMLElement[]): HTMLElement[] {
  if (Array.isArray(elementOrPages)) {
    return elementOrPages.filter(Boolean);
  }
  const explicitPages = Array.from(elementOrPages.querySelectorAll<HTMLElement>(".pdf-page"));
  if (explicitPages.length > 0) {
    return explicitPages;
  }
  return [elementOrPages];
}

/**
 * Fallback DOM raster PDF export (e.g. for non-Latin scripts like CJK Chinese).
 * Uses parallel page capture at 3x scale (~288 DPI) for rapid generation.
 */
export async function exportElementToPdf(element: HTMLElement, filename: string): Promise<boolean> {
  if (!element) return false;
  const targets = resolveTargetPageElements(element);
  return exportPagesToPdf(targets, filename);
}

export async function exportPagesToPdf(pageElements: HTMLElement[], filename: string): Promise<boolean> {
  const validPages = pageElements.filter(Boolean);
  if (validPages.length === 0) return false;

  try {
    const pdf = await buildPdfDocument(validPages, {
      scale: 3,
      format: "JPEG",
      jpegQuality: 0.96,
    });

    const cleanFilename = filename.endsWith(".pdf") ? filename : `${filename}.pdf`;
    await saveJsPdfDownload(pdf, cleanFilename);
    return true;
  } catch (err) {
    console.error("Failed to generate PDF:", err);
    return false;
  }
}

export async function generatePdfBase64FromElement(
  element: HTMLElement
): Promise<{ base64: string; sizeBytes: number } | null> {
  if (!element) return null;
  const targets = resolveTargetPageElements(element);
  return generatePdfBase64FromPages(targets);
}

export async function generatePdfBase64FromPages(
  pageElements: HTMLElement[]
): Promise<{ base64: string; sizeBytes: number } | null> {
  const validPages = pageElements.filter(Boolean);
  if (validPages.length === 0) return null;

  try {
    let pdf = await buildPdfDocument(validPages, {
      scale: 2.5,
      format: "JPEG",
      jpegQuality: 0.93,
    });
    let dataUri = pdf.output("datauristring");
    let base64 = dataUri.split(",")[1] || "";
    let sizeBytes = Math.ceil((base64.length * 3) / 4);

    if (sizeBytes > 12 * 1024 * 1024) {
      pdf = await buildPdfDocument(validPages, {
        scale: 2,
        format: "JPEG",
        jpegQuality: 0.88,
      });
      dataUri = pdf.output("datauristring");
      base64 = dataUri.split(",")[1] || "";
      sizeBytes = Math.ceil((base64.length * 3) / 4);
    }

    return { base64, sizeBytes };
  } catch (err) {
    console.error("Failed to generate Base64 PDF for email:", err);
    return null;
  }
}

export function printInvoiceElement(element: HTMLElement, title: string = "Documento"): void {
  if (!element) return;
  const pages = resolveTargetPageElements(element);
  void printPagesElements(pages, title);
}

export async function printPagesElements(pageElements: HTMLElement[], title: string = "Documento"): Promise<void> {
  const validPages = pageElements.filter(Boolean);
  if (validPages.length === 0 || typeof document === "undefined") return;

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";
  document.body.appendChild(iframe);

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 1000);
  };

  try {
    const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!iframeDoc) {
      cleanup();
      return;
    }

    iframeDoc.open();
    iframeDoc.write(
      `<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/</g, "&lt;")}</title></head><body></body></html>`
    );
    iframeDoc.close();

    iframeDoc.documentElement.className = document.documentElement.className;
    iframeDoc.documentElement.style.cssText = document.documentElement.style.cssText;
    iframeDoc.documentElement.style.colorScheme = "light";

    const headPromises: Promise<void>[] = [];

    const styleNodes = Array.from(document.head.querySelectorAll('link[rel="stylesheet"], style'));
    for (const node of styleNodes) {
      if (node.tagName === "LINK") {
        const origLink = node as HTMLLinkElement;
        const href = origLink.getAttribute("href");
        if (!href) continue;
        const clonedLink = iframeDoc.createElement("link");
        clonedLink.rel = "stylesheet";
        clonedLink.href = new URL(href, document.baseURI).href;
        if (origLink.media) clonedLink.media = origLink.media;
        headPromises.push(
          new Promise<void>((resolve) => {
            clonedLink.addEventListener("load", () => resolve(), { once: true });
            clonedLink.addEventListener("error", () => resolve(), { once: true });
            setTimeout(resolve, 3500);
          })
        );
        iframeDoc.head.appendChild(clonedLink);
      } else {
        const clonedStyle = iframeDoc.createElement("style");
        clonedStyle.textContent = node.textContent;
        iframeDoc.head.appendChild(clonedStyle);
      }
    }

    const printCss = iframeDoc.createElement("style");
    printCss.textContent = `
      @page {
        size: A4 portrait;
        margin: 0;
      }
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color-scheme: light !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .print-page-sheet {
        width: 210mm;
        min-height: 297mm;
        margin: 0 auto !important;
        background: #ffffff !important;
        box-shadow: none !important;
        transform: none !important;
        page-break-after: always;
        break-after: page;
        overflow: hidden;
      }
      .print-page-sheet:last-child {
        page-break-after: auto;
        break-after: auto;
      }
    `;
    iframeDoc.head.appendChild(printCss);

    const body = iframeDoc.body;
    for (const pageEl of validPages) {
      const sheet = iframeDoc.createElement("div");
      sheet.className = "print-page-sheet";

      const cloned = pageEl.cloneNode(true) as HTMLElement;
      cloned.style.transform = "none";
      cloned.style.margin = "0 auto";
      cloned.style.boxShadow = "none";
      cloned.style.width = "794px";
      cloned.style.minHeight = "1123px";
      sheet.appendChild(cloned);
      body.appendChild(sheet);
    }

    await Promise.all(headPromises);
    await waitForImagesAndFonts(body);

    await new Promise<void>((resolve) => {
      const win = iframe.contentWindow;
      if (!win) {
        resolve();
        return;
      }
      win.requestAnimationFrame(() => {
        win.requestAnimationFrame(() => resolve());
      });
    });

    const win = iframe.contentWindow;
    if (win) {
      const fallbackTimer = setTimeout(cleanup, 60000);
      win.addEventListener(
        "afterprint",
        () => {
          clearTimeout(fallbackTimer);
          cleanup();
        },
        { once: true }
      );
      win.focus();
      win.print();
    } else {
      cleanup();
    }
  } catch (err) {
    console.error("Failed to print document cleanly:", err);
    cleanup();
  }
}
