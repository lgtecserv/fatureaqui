import type jsPDF from "jspdf";

interface AndroidDownloadBridge {
  saveDownloadedFile?: (dataUrl: string, filename: string, mimeType: string) => void;
}

function getAndroidDownloadBridge(): AndroidDownloadBridge | null {
  if (typeof window === "undefined") return null;
  const candidate = (window as unknown as { FatureAquiAndroid?: AndroidDownloadBridge })
    .FatureAquiAndroid;
  return candidate && typeof candidate.saveDownloadedFile === "function" ? candidate : null;
}

export function isAndroidNativeDownloader(): boolean {
  return Boolean(getAndroidDownloadBridge());
}

export function sanitizeDownloadFilename(rawName: string, extensionWithDot: string): string {
  const ext = extensionWithDot.startsWith(".") ? extensionWithDot : `.${extensionWithDot}`;
  const trimmed = (rawName || "documento-fatureaqui")
    .trim()
    .replace(/[/\\:*?"<>|]+/g, "-")
    .replace(/\s+/g, "_");
  if (!trimmed) return `documento-fatureaqui${ext}`;
  return trimmed.toLowerCase().endsWith(ext.toLowerCase()) ? trimmed : `${trimmed}${ext}`;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === "string" && reader.result.length > 0) {
        resolve(reader.result);
      } else {
        reject(new Error("Não foi possível converter o ficheiro para transferência."));
      }
    };
    reader.onerror = () => reject(reader.error || new Error("Erro ao ler ficheiro para download."));
    reader.readAsDataURL(blob);
  });
}

function inferExtensionFromMime(mimeType: string): string {
  const lower = (mimeType || "").toLowerCase();
  if (lower.includes("pdf")) return ".pdf";
  if (lower.includes("wordprocessingml") || lower.includes("msword")) return ".docx";
  if (lower.includes("spreadsheetml") || lower.includes("excel")) return ".xlsx";
  if (lower.includes("csv")) return ".csv";
  if (lower.includes("json")) return ".json";
  return ".bin";
}

export async function saveBlobDownload(
  blob: Blob,
  rawFilename: string,
  mimeType?: string,
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const resolvedMime = mimeType || blob.type || "application/octet-stream";
  const ext = inferExtensionFromMime(resolvedMime);
  const cleanName = sanitizeDownloadFilename(rawFilename, ext);

  const androidBridge = getAndroidDownloadBridge();
  if (androidBridge?.saveDownloadedFile) {
    const dataUrl = await blobToDataUrl(blob);
    androidBridge.saveDownloadedFile(dataUrl, cleanName, resolvedMime);
    return true;
  }

  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = cleanName;
    link.rel = "noopener";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return true;
}

export async function saveJsPdfDownload(pdf: jsPDF, rawFilename: string): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const cleanName = sanitizeDownloadFilename(rawFilename, ".pdf");

  const androidBridge = getAndroidDownloadBridge();
  if (androidBridge?.saveDownloadedFile) {
    const dataUri = pdf.output("datauristring");
    if (!dataUri || !dataUri.startsWith("data:")) {
      throw new Error("Falha ao preparar os dados do PDF.");
    }
    androidBridge.saveDownloadedFile(dataUri, cleanName, "application/pdf");
    return true;
  }

  const blob = pdf.output("blob");
  return saveBlobDownload(blob, cleanName, "application/pdf");
}
