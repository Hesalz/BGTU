import type { ComponentItem } from "./types";

function imageList(primary?: string | null, gallery?: string | null): string[] {
  const values: string[] = [];
  if (gallery) {
    try {
      const parsed: unknown = JSON.parse(gallery);
      if (Array.isArray(parsed))
        values.push(
          ...parsed.filter(
            (value): value is string => typeof value === "string",
          ),
        );
    } catch {
      /* Older records may not have a gallery yet. */
    }
  }
  if (primary) values.unshift(primary);
  return [...new Set(values.filter((url) => /^https?:\/\//i.test(url)))];
}

export function getComponentImages(item: ComponentItem) {
  return imageList(item.imageUrl, item.imageUrls);
}

export function getCardPreview(item: ComponentItem, images: string[]) {
  return imageList(item.imagePreviewUrl, item.imagePreviewUrls)[0] ?? images[0];
}

export function getPriceOffers(
  item: ComponentItem,
): { shop: string; price: number; url: string | null }[] {
  if (!item.priceOffers) return [];
  try {
    const parsed: unknown = JSON.parse(item.priceOffers);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (offer): offer is { shop: string; price: number; url: string | null } =>
        Boolean(offer) &&
        typeof offer.shop === "string" &&
        Number.isFinite(Number(offer.price)),
    );
  } catch {
    return [];
  }
}
