import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Component } from './entities/component.entity';
import { ComponentOffersService } from './component-offers.service';

type StoreProduct = {
  name?: unknown;
  producerName?: unknown;
  price?: unknown;
  salePrice?: unknown;
  discount?: unknown;
  link?: unknown;
};

/**
 * A price fallback for products that are absent from the Onliner catalogue.
 * 21vek renders the search result in its server-side Next.js state, so no
 * private API or browser automation is required.
 */
@Injectable()
export class TwentyOneVekCatalogService {
  private progress = { running: false, processed: 0, total: 0, updatedPrices: 0, skipped: 0, failed: 0 };
  private cancelRequested = false;
  private readonly logger = new Logger(TwentyOneVekCatalogService.name);
  private readonly source = '21vek.by';

  constructor(@InjectRepository(Component) private readonly components: Repository<Component>, private readonly offers: ComponentOffersService) {}

  async enrichMissingPrices() {
    this.cancelRequested = false;
    // Products explicitly discontinued by Onliner must stay hidden and do not
    // need expensive fallback lookups on every import.
    const components = (await this.components.find({ where: { isArchived: false }, relations: { offers: true } })).filter((component) => !component.offers.length);
    let updatedPrices = 0;
    let skipped = 0;
    let failed = 0;
    let processed = 0;
    this.progress = { running: true, processed: 0, total: components.length, updatedPrices: 0, skipped: 0, failed: 0 };

    await this.processInBatches(components, async (component) => {
      if (this.cancelRequested) return;
      try {
        const product = await this.findProduct(component);
        if (!product) {
          skipped += 1;
          processed += 1;
          this.progress = { running: true, processed, total: components.length, updatedPrices, skipped, failed };
          return;
        }

        const price = this.price(product);
        if (price == null) {
          skipped += 1;
          processed += 1;
          this.progress = { running: true, processed, total: components.length, updatedPrices, skipped, failed };
          return;
        }

        const url = this.url(product);
        component.isArchived = false;
        await this.components.save(component);
        await this.offers.replaceSource(component.id, this.source, [{ shop: this.source, price, url }]);
        updatedPrices += 1;
      } catch (error) {
        failed += 1;
        this.logger.warn(`Не удалось получить цену 21vek для ${component.manufacturer} ${component.model}: ${this.errorText(error)}`);
      }
      processed += 1;
      this.progress = { running: true, processed, total: components.length, updatedPrices, skipped, failed };
      // Keep requests polite and avoid triggering the shop's rate limits.
      await this.pause(300);
    });

    this.progress = { running: false, processed: components.length, total: components.length, updatedPrices, skipped, failed };
    return { source: this.source, processed, updatedPrices, skipped, failed, cancelled: this.cancelRequested };
  }

  getProgress() { return this.progress; }
  cancel() { this.cancelRequested = true; }

  private async processInBatches<T>(items: T[], process: (item: T) => Promise<void>) {
    // Three simultaneous requests noticeably reduce a long import while
    // remaining conservative enough for the public shop search endpoint.
    for (let start = 0; start < items.length; start += 3) {
      if (this.cancelRequested) break;
      await Promise.all(items.slice(start, start + 3).map(process));
    }
  }

  private async findProduct(component: Component): Promise<StoreProduct | null> {
    const queries = [...new Set([
      component.manufacturerPartNumber,
      [component.manufacturer, component.model].filter(Boolean).join(' '),
      component.model,
    ].filter((value): value is string => Boolean(value?.trim())).map((value) => value.trim()))];

    const candidates: StoreProduct[] = [];
    for (const query of queries) {
      const response = await fetch(`https://www.21vek.by/search/?term=${encodeURIComponent(query)}`, {
        headers: { Accept: 'text/html', 'User-Agent': 'PC-Configurator-Educational-Project' },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const products = this.products(await response.text());
      candidates.push(...products);
      const best = this.best(candidates, component);
      if (best && this.score(best, component) >= 0.96) return best;
    }
    const best = this.best(candidates, component);
    return best && this.score(best, component) >= 0.9 ? best : null;
  }

  private products(html: string): StoreProduct[] {
    const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/i);
    if (!match) return [];
    try {
      const data: unknown = JSON.parse(match[1]);
      return this.findProducts(data);
    } catch {
      return [];
    }
  }

  private findProducts(value: unknown): StoreProduct[] {
    if (!value || typeof value !== 'object') return [];
    const record = value as Record<string, unknown>;
    if (record.searchResult && typeof record.searchResult === 'object') {
      const products = (record.searchResult as Record<string, unknown>).products;
      if (products && typeof products === 'object') {
        const all = (products as Record<string, unknown>).all;
        if (Array.isArray(all)) return all.filter((item): item is StoreProduct => Boolean(item) && typeof item === 'object');
      }
    }
    for (const child of Object.values(record)) {
      if (typeof child === 'string' && child.includes('"searchResult"')) {
        try {
          const found = this.findProducts(JSON.parse(child));
          if (found.length) return found;
        } catch { /* not a serialized application state */ }
      } else {
        const found = this.findProducts(child);
        if (found.length) return found;
      }
    }
    return [];
  }

  private best(products: StoreProduct[], component: Component): StoreProduct | null {
    return products
      .map((product) => ({ product, score: this.score(product, component) }))
      .sort((a, b) => b.score - a.score)[0]?.product ?? null;
  }

  private score(product: StoreProduct, component: Component): number {
    const text = this.clean([product.name, product.producerName].filter((value): value is string => typeof value === 'string').join(' '));
    if (!text) return 0;
    const part = this.clean(component.manufacturerPartNumber ?? '').replace(/ /g, '');
    // Store search cards often omit the manufacturer part number even when
    // the requested item was found.  An exact article is decisive, but its
    // absence in a card must not reject an otherwise exact model/brand match.
    if (part.length >= 5 && text.replace(/ /g, '').includes(part)) return 1;

    const modelTokens = this.clean(component.model).split(' ').filter((token) => token.length > 1);
    const brandTokens = this.clean(component.manufacturer).split(' ').filter((token) => token.length > 1);
    if (!modelTokens.length) return 0;
    const modelScore = modelTokens.filter((token) => text.includes(token)).length / modelTokens.length;
    const brandMatch = !brandTokens.length || brandTokens.some((token) => text.includes(token));
    return modelScore === 1 && brandMatch ? 0.96 : modelScore >= 0.9 && brandMatch ? 0.9 : 0;
  }

  private price(product: StoreProduct): number | null {
    const raw = Number(product.discount) > 0 ? product.salePrice : product.price;
    const value = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(',', '.'));
    return Number.isFinite(value) && value > 0 ? value : null;
  }

  private url(product: StoreProduct): string | null {
    return typeof product.link === 'string' && product.link.startsWith('/') ? `https://www.21vek.by${product.link}` : null;
  }

  private clean(value: string) { return value.toLocaleLowerCase().replace(/[^a-zа-я0-9]+/gi, ' ').trim(); }
  private pause(ms: number) { return new Promise<void>((resolve) => setTimeout(resolve, ms)); }
  private errorText(error: unknown) { return error instanceof Error ? error.message : String(error); }
}
