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
    // Nuxt serializes the product gallery into the page state. Read only
    // literal image URLs from that array; never execute the remote script.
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
}
