export const PRODUCT_NAME_MAX_LENGTH = 80;
export const PRODUCT_DESCRIPTION_MAX_LENGTH = 140;
export const DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH = 180;

/**
 * Collapses whitespace/newlines so long descriptions never break PDF table layouts.
 */
export function normalizeSingleLineText(value?: string | null): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Truncates text cleanly to `maxLength`, appending an ellipsis if truncated.
 */
export function truncateWithEllipsis(value: string, maxLength: number): string {
  const clean = normalizeSingleLineText(value);
  if (clean.length <= maxLength) return clean;
  if (maxLength <= 1) return clean.slice(0, Math.max(0, maxLength));
  return `${clean.slice(0, maxLength - 1).trimEnd()}…`;
}

/**
 * Builds a clean, layout-safe line description from a catalog product/service.
 * Protects invoices/quotes/PDFs even when legacy catalog records have long descriptions.
 */
export function buildDocumentItemDescription(
  name?: string | null,
  description?: string | null,
  maxLength: number = DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH,
): string {
  const cleanName = normalizeSingleLineText(name);
  const cleanDesc = normalizeSingleLineText(description);
  if (!cleanName && !cleanDesc) return "";
  if (!cleanDesc) return truncateWithEllipsis(cleanName, maxLength);
  if (!cleanName) return truncateWithEllipsis(cleanDesc, maxLength);

  const combined = `${cleanName} - ${cleanDesc}`;
  return truncateWithEllipsis(combined, maxLength);
}
