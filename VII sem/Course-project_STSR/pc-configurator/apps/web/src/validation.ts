export type NumericKind = "price" | "positive" | "positiveCount" | "count";

// Keep a trailing separator while typing. Reject a bad paste as a whole
// instead of silently turning a negative price or "1e3" into another amount.
export function numericInput(raw: string, kind: NumericKind): string | null {
  if (raw === "") return "";
  const value = raw.replace(/^([.,])/, "0$1");
  if (kind === "price") return /^\d{1,10}([.,]\d{0,2})?$/.test(value) ? value : null;
  if (kind === "positive") {
    return /^\d+([.,]\d*)?$/.test(value) && Number.isFinite(decimal(value)) ? value : null;
  }
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? value : null;
}

export const decimal = (value: string) => Number(value.replace(",", "."));

export function invalidPriceRange(min: string, max: string) {
  return min !== "" && max !== "" && decimal(min) > decimal(max);
}

export function validHttpUrl(value: string) {
  if (value.length > 1000 || !/^https?:\/\/[^\s/]/i.test(value) || /\s/.test(value)) return false;
  try {
    return !!new URL(value).hostname;
  } catch {
    return false;
  }
}

export function componentImageUrls(primary: string, gallery: string) {
  return [...new Set([primary, ...gallery.split(/\r?\n/)].map(s => s.trim()).filter(Boolean))];
}
