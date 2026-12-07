import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Component } from './entities/component.entity';
import { ComponentOffersService } from './component-offers.service';

type StoreProduct = { name: string; price: number; url: string };

/** Final BYN fallback for items not sold by Onliner or 21vek. */
@Injectable()
export class AmdCatalogService {
  private progress = { running: false, processed: 0, total: 0, updatedPrices: 0, skipped: 0, failed: 0 };
  private cancelRequested = false;
  private readonly logger = new Logger(AmdCatalogService.name);
  private readonly source = 'AMD.by';

  constructor(@InjectRepository(Component) private readonly components: Repository<Component>, private readonly offers: ComponentOffersService) {}

  async enrichMissingPrices() {
    this.cancelRequested = false;
    // Do not look up items already confirmed as discontinued.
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

        component.isArchived = false;
        await this.components.save(component);
        await this.offers.replaceSource(component.id, this.source, [{ shop: this.source, price: product.price, url: product.url }]);
        updatedPrices += 1;
      } catch (error) {
        failed += 1;
        this.logger.warn(`Не удалось получить цену AMD.by для ${component.manufacturer} ${component.model}: ${this.errorText(error)}`);
      }
      processed += 1;
      this.progress = { running: true, processed, total: components.length, updatedPrices, skipped, failed };
      await this.pause(300);
    });

    this.progress = { running: false, processed: components.length, total: components.length, updatedPrices, skipped, failed };
    return { source: this.source, processed, updatedPrices, skipped, failed, cancelled: this.cancelRequested };
  }

  getProgress() { return this.progress; }
  cancel() { this.cancelRequested = true; }

  private async processInBatches<T>(items: T[], process: (item: T) => Promise<void>) {
    // Keep the public search endpoint load modest, but do not make every
    // independent component wait for the previous network request.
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
      const response = await fetch(`https://www.amd.by/search/?search=${encodeURIComponent(query)}`, {
        headers: { Accept: 'text/html', 'User-Agent': 'PC-Configurator-Educational-Project' },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      candidates.push(...this.products(await response.text()));
      const best = this.best(candidates, component);
      if (best && this.score(best, component) >= 0.96) return best;
    }
    const best = this.best(candidates, component);
    return best && this.score(best, component) >= 0.9 ? best : null;
  }

  private products(html: string): StoreProduct[] {
    return html.split(/class="product-layout\b/i).slice(1).flatMap((card) => {
      if (!/class="in-stock"[\s\S]*?>\s*В наличии/i.test(card)) return [];
      const title = card.match(/class="title"[\s\S]*?<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      const price = card.match(/class="new-price">\s*([^<]+?)\s*<\/p>/i);
      if (!title || !price) return [];
      const value = Number(price[1].replace(/[^\d,.]/g, '').replace(',', '.'));
      if (!Number.isFinite(value) || value <= 0) return [];
      return [{ name: this.text(title[2]), price: value, url: title[1] }];
    });
  }

  private best(products: StoreProduct[], component: Component): StoreProduct | null {
    return products.map((product) => ({ product, score: this.score(product, component) }))
      .sort((a, b) => b.score - a.score)[0]?.product ?? null;
  }

  private score(product: StoreProduct, component: Component): number {
    const text = this.clean(product.name);
    const part = this.clean(component.manufacturerPartNumber ?? '').replace(/ /g, '');
    // AMD does not always place the manufacturer article in a search-card
    // title. Prefer an exact article, then require the same strict model and
    // brand match used for products without an article.
    if (part.length >= 5 && text.replace(/ /g, '').includes(part)) return 1;
    const modelTokens = this.clean(component.model).split(' ').filter((token) => token.length > 1);
    const brandTokens = this.clean(component.manufacturer).split(' ').filter((token) => token.length > 1);
    if (!modelTokens.length) return 0;
    const modelScore = modelTokens.filter((token) => text.includes(token)).length / modelTokens.length;
    return modelScore === 1 && (!brandTokens.length || brandTokens.some((token) => text.includes(token))) ? 0.96 : 0;
  }

  private text(value: string) { return value.replace(/<[^>]+>/g, ' ').replace(/&quot;/gi, '"').replace(/&amp;/gi, '&').replace(/\s+/g, ' ').trim(); }
  private clean(value: string) { return value.toLocaleLowerCase().replace(/[^a-zа-я0-9]+/gi, ' ').trim(); }
  private pause(ms: number) { return new Promise<void>((resolve) => setTimeout(resolve, ms)); }
  private errorText(error: unknown) { return error instanceof Error ? error.message : String(error); }
}
