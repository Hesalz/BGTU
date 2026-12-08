import { Injectable } from '@nestjs/common';

export type ProductPicture = { full: string; preview: string };
export type OnlinerProductDetails = { pictures: ProductPicture[]; manufacturerPartNumber: string | null; properties: Record<string, string> };

/** Use the gallery of the exact source product, never images from search results. */
@Injectable()
export class OnlinerImagesService {
  productUrl(value: string | null): string | null {
    try {
      const url = new URL(value ?? '');
      if (url.protocol !== 'https:' || url.hostname !== 'catalog.onliner.by') return null;
      if (!/^\/[a-z\d_]+\/[a-z\d_]+\/[a-z\d_]+\/?$/i.test(url.pathname)) return null;
      return `${url.origin}${url.pathname}`;
    } catch { return null; }
  }

  async pictures(productUrl: string): Promise<ProductPicture[]> {
    return (await this.details(productUrl)).pictures;
  }

  async details(productUrl: string): Promise<OnlinerProductDetails> {
    const url = this.productUrl(productUrl);
    if (!url) return { pictures: [], manufacturerPartNumber: null, properties: {} };
    const response = await fetch(url, {
      headers: { Accept: 'text/html', 'User-Agent': 'PC-Configurator-Educational-Project' },
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    });
    if (response.status === 404) return { pictures: [], manufacturerPartNumber: null, properties: {} };
    if (!response.ok) throw new Error(`Onliner вернул HTTP ${response.status}`);
    const html = await response.text();
    let pictures: ProductPicture[] = [];
    try { pictures = this.readPictures(html); } catch { /* A product may have no gallery but still expose its MPN. */ }
    return { pictures, manufacturerPartNumber: this.readPartNumber(html), properties: this.readProperties(html) };
  }

  /** Reads literal SKU/MPN values only; no remote page scripts are evaluated. */
  readPartNumber(html: string): string | null {
    const decoded = html.replace(/\\u002F/g, '/').replace(/&quot;/g, '"').replace(/&#x2F;/g, '/');
    const patterns = [
      /(?:manufacturer_part_number|manufacturerPartNumber|part_number|partNumber|mpn)["']?\s*[:=]\s*["']([^"']{3,180})["']/i,
      // A plain "код товара" is Onliner's own numeric product identifier,
      // not a manufacturer MPN and cannot be matched against OpenDB.
      /артикул\s+производителя\s*(?:<[^>]*>\s*)*[:：]?\s*(?:<[^>]*>\s*)*([A-Za-z0-9][A-Za-z0-9._\-/]{2,179})/i,
    ];
    for (const pattern of patterns) {
      const value = decoded.match(pattern)?.[1]?.trim();
      if (value && !/^null|undefined$/i.test(value)) return value;
    }
    return null;
  }

  /** Reads literal JSON-LD property values from the already fetched product page. */
  private readProperties(html: string): Record<string, string> {
    const properties: Record<string, string> = {};
    const propertyPattern = /"@type":"PropertyValue","name":"((?:\\.|[^"\\])*)","value":"((?:\\.|[^"\\])*)"/g;
    for (const match of html.matchAll(propertyPattern)) {
      try {
        const name = JSON.parse(`"${match[1]}"`).replace(/\u00a0/g, ' ').trim();
        const value = JSON.parse(`"${match[2]}"`).replace(/\u00a0/g, ' ').trim();
        if (name && value && !properties[name]) properties[name] = value;
      } catch { /* Skip an unexpectedly malformed property. */ }
    }
    return properties;
  }

  private readPictures(html: string): ProductPicture[] {
    const currentGallery = this.readNuxtGallery(html);
    if (currentGallery.length) return currentGallery;
    // Nuxt serializes the product gallery into the page state. Read only
    // literal image URLs from that array; never execute the remote script.
    // This fallback supports the older Onliner payload format.
    const state = html.match(/<script\b[^>]*>\s*window\.__NUXT__=([\s\S]*?)<\/script>/i)?.[1];
    const gallery = state?.match(/\bgallery:\[([\s\S]*?)\](?:,|})/)?.[1];
    if (gallery === undefined) throw new Error('Onliner: не найдена галерея на странице товара');
    const result: ProductPicture[] = [];
    for (const entry of gallery.match(/\{[^{}]*\}/g) ?? []) {
      const literal = (name: string): string | null => {
        const match = entry.match(new RegExp(`(?:^|[,\\{])(?:"${name}"|${name}):("(?:\\\\.|[^"\\\\])*")`));
        if (!match) return null;
        try {
          const value: unknown = JSON.parse(match[1]);
          if (typeof value !== 'string') return null;
          const url = new URL(value);
          return url.protocol === 'https:' && ['imgproxy.onliner.by', 'content.onliner.by'].includes(url.hostname) ? value : null;
        } catch { return null; }
      };
      const full = literal('retina') ?? literal('main') ?? literal('xl@x2');
      const preview = literal('sm@x1') ?? literal('thumbnail') ?? full;
      if (full && preview) result.push({ full, preview });
    }
    if (gallery.trim() && !result.length) throw new Error('Onliner: не удалось прочитать изображения галереи');
    return result;
  }

  /**
   * Current Onliner pages serialize their state with Nuxt/devalue. Gallery
   * entries are references in a JSON table rather than a literal `gallery:`
   * object, so the legacy parser above sees only the catalogue cover.
   */
  private readNuxtGallery(html: string): ProductPicture[] {
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((match) => match[1]);
    const payload = scripts.find((script) => script.startsWith('[[') && script.includes('"retina"'));
    if (!payload) return [];
    try {
      const table: unknown[] = JSON.parse(payload);
      const memo = new Map<number, unknown>();
      const revive = (reference: unknown): unknown => {
        if (reference == null || typeof reference !== 'number') return reference;
        if (memo.has(reference)) return memo.get(reference);
        const value = table[reference];
        if (value == null || typeof value !== 'object') return value;
        if (Array.isArray(value)) {
          if (value[0] === 'ShallowReactive' || value[0] === 'Reactive') return revive(value[1]);
          const result: unknown[] = [];
          memo.set(reference, result);
          value.forEach((child, index) => { result[index] = revive(child); });
          return result;
        }
        const result: Record<string, unknown> = {};
        memo.set(reference, result);
        Object.entries(value).forEach(([key, child]) => { result[key] = revive(child); });
        return result;
      };
      const root = revive(0);
      const seen = new Set<object>();
      const findProduct = (value: unknown): Record<string, unknown> | null => {
        if (!value || typeof value !== 'object' || seen.has(value)) return null;
        seen.add(value);
        const record = value as Record<string, unknown>;
        if (record.product && typeof record.product === 'object') {
          const product = record.product as Record<string, unknown>;
          if (Array.isArray(product.gallery)) return product;
        }
        for (const child of Object.values(record)) {
          const product = findProduct(child);
          if (product) return product;
        }
        return null;
      };
      const gallery = findProduct(root)?.gallery;
      if (!Array.isArray(gallery)) return [];
      const pictures: ProductPicture[] = [];
      for (const entry of gallery) {
        if (!entry || typeof entry !== 'object') continue;
        const image = entry as Record<string, unknown>;
        const full = this.onlinerUrl(image.retina) ?? this.onlinerUrl(image.main) ?? this.onlinerUrl(image['xl@x2']);
        const preview = this.onlinerUrl(image.thumbnail) ?? this.onlinerUrl(image['sm@x1']) ?? full;
        if (full && preview) pictures.push({ full, preview });
      }
      return [...new Map(pictures.map((picture) => [picture.full, picture])).values()];
    } catch { return []; }
  }

  private onlinerUrl(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && ['imgproxy.onliner.by', 'content.onliner.by'].includes(url.hostname) ? value : null;
    } catch { return null; }
  }
}
