import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Category } from './entities/category.entity';
import { Component } from './entities/component.entity';

type OnlinerProduct = {
  key?: string;
  name?: string;
  full_name?: string;
  name_prefix?: string;
  description?: string;
  description_list?: string[];
  html_url?: string;
  status?: string;
  manufacturer?: { name?: string };
  images?: { header?: string };
  prices?: { price_min?: { amount?: string | number } };
};
type OnlinerPage = { products?: OnlinerProduct[]; total?: number; page?: { last?: number } };

const SOURCE_NAME = 'Каталог Onliner';
const PAGE_LIMIT = 50;
const CATEGORY_MAP = [
  { endpoint: 'cpu', slug: 'cpu' },
  { endpoint: 'videocard', slug: 'gpu' },
  { endpoint: 'motherboard', slug: 'motherboard' },
  { endpoint: 'dram', slug: 'ram' },
  { endpoint: 'ssd', slug: 'storage' },
  { endpoint: 'hdd', slug: 'storage' },
  { endpoint: 'fan', slug: 'cooling' },
  { endpoint: 'powersupply', slug: 'psu' },
  // `case` is photo bags and camera covers; `chassis` is the PC-case
  // catalogue required by the configurator.
  { endpoint: 'chassis', slug: 'case' },
];

@Injectable()
export class OnlinerDirectImportService {
  private readonly logger = new Logger(OnlinerDirectImportService.name);
  private progress = { running: false, processed: 0, total: 0, inserted: 0, updated: 0, skipped: 0, failed: 0 };
  private cancelRequested = false;

  constructor(
    @InjectRepository(Component) private readonly components: Repository<Component>,
    @InjectRepository(Category) private readonly categories: Repository<Category>,
  ) {}

  async importCatalog() {
    this.cancelRequested = false;
    const categories = new Map((await this.categories.find()).map((category) => [category.slug, category]));
    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    let failed = 0;
    let processed = 0;
    this.progress = { running: true, processed: 0, total: 0, inserted: 0, updated: 0, skipped: 0, failed: 0 };

    for (const mapping of CATEGORY_MAP) {
      if (this.cancelRequested) break;
      const category = categories.get(mapping.slug);
      if (!category) { skipped += 1; continue; }
      let page = 1;
      let lastPage = 1;
      let totalRegistered = false;
      do {
        try {
          const result = await this.fetchPage(mapping.endpoint, page);
          const products = result.products ?? [];
          lastPage = Math.max(page, result.page?.last ?? page);
          if (!totalRegistered) {
            this.progress.total += result.total ?? products.length;
            totalRegistered = true;
          }
          for (const product of products) {
            if (this.cancelRequested) break;
            try {
              const record = await this.upsert(product, mapping.slug, category);
              if (record === 'inserted') inserted += 1;
              else if (record === 'updated') updated += 1;
              else skipped += 1;
            } catch (error) {
              failed += 1;
              this.logger.warn(`Onliner import: ${this.errorText(error)}`);
            }
            processed += 1;
            this.progress = { running: true, processed, total: this.progress.total, inserted, updated, skipped, failed };
          }
        } catch (error) {
          failed += 1;
          this.logger.warn(`Onliner import: не удалось загрузить ${mapping.endpoint}, страница ${page}: ${this.errorText(error)}`);
        }
        page += 1;
      } while (!this.cancelRequested && page <= lastPage);
    }

    // Old OpenDB records without a market price are exactly the obsolete
    // entries this direct market import replaces. Manual and priced records
    // remain untouched.
    await this.components.createQueryBuilder().update(Component)
      .set({ isArchived: true })
      .where('source_name = :source AND price IS NULL', { source: 'BuildCores OpenDB' })
      .execute();
    // Hide records imported by the earlier, incorrect Onliner `case` endpoint
    // (camera bags, covers and backpacks).  PC enclosures use `/chassis/`.
    await this.components.createQueryBuilder().update(Component)
      .set({ isArchived: true })
      .where("source_name = :source AND category = 'case' AND price_url LIKE :photoCase", { source: SOURCE_NAME, photoCase: '%/case/%' })
      .execute();
    await this.components.createQueryBuilder().update(Component)
      .set({ isArchived: true })
      .where("source_name = :source AND category = 'cooling' AND (description LIKE :paste OR description LIKE :pad OR description LIKE :interface)", {
        source: SOURCE_NAME,
        paste: '%термопаст%',
        pad: '%термопроклад%',
        interface: '%термоинтерф%',
      })
      .execute();
    this.progress = { running: false, processed, total: processed, inserted, updated, skipped, failed };
    return { source: SOURCE_NAME, inserted, updated, skipped, failed, imported: processed, cancelled: this.cancelRequested };
  }

  getProgress() { return this.progress; }
  cancel() { this.cancelRequested = true; }

  private async upsert(product: OnlinerProduct, slug: string, category: Category): Promise<'inserted' | 'updated' | 'skipped'> {
    const externalId = product.key?.trim();
    const manufacturer = product.manufacturer?.name?.trim();
    const model = (product.name ?? product.full_name)?.trim();
    const price = this.price(product);
    if (!externalId || !manufacturer || !model || price == null || product.status !== 'active') return 'skipped';
    if (slug === 'cooling' && !this.isCoolingProduct(product)) return 'skipped';
    const existing = await this.components.findOne({ where: { sourceName: SOURCE_NAME, externalId } });
    const image = product.images?.header ?? null;
    const onlinerSpecifications = this.onlinerSpecifications(slug, product);
    const specifications = { ...onlinerSpecifications, ...this.existingSpecifications(existing?.specifications) };
    const importedPower = this.numeric(specifications.wattage);
    await this.components.save(this.components.create({
      ...(existing ? { id: existing.id } : {}),
      category: slug,
      categoryId: category.id,
      categoryEntity: category,
      manufacturer: manufacturer.slice(0, 120),
      model: model.slice(0, 180),
      description: product.description?.slice(0, 4000) ?? null,
      price,
      // Compatibility calculations read `powerW`, while the detail view reads
      // `wattage` from specifications. Keep both values in sync for PSUs.
      powerW: slug === 'psu' ? importedPower ?? existing?.powerW ?? null : existing?.powerW ?? null,
      specifications: JSON.stringify(specifications),
      imageUrl: image ?? existing?.imageUrl ?? null,
      imageUrls: image ? JSON.stringify([image]) : existing?.imageUrls ?? null,
      imagePreviewUrl: image ?? existing?.imagePreviewUrl ?? null,
      imagePreviewUrls: image ? JSON.stringify([image]) : existing?.imagePreviewUrls ?? null,
      priceOffers: existing?.priceOffers ?? null,
      priceSource: SOURCE_NAME,
      priceUrl: product.html_url ?? null,
      priceUpdatedAt: new Date(),
      imageSource: image ? SOURCE_NAME : existing?.imageSource ?? null,
      sourceName: SOURCE_NAME,
      externalId,
      manufacturerPartNumber: existing?.manufacturerPartNumber ?? null,
      isArchived: false,
    }));
    return existing ? 'updated' : 'inserted';
  }

  private async fetchPage(endpoint: string, page: number): Promise<OnlinerPage> {
    const response = await fetch(`https://catalog.api.onliner.by/search/${endpoint}?page=${page}&limit=${PAGE_LIMIT}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'PC-Configurator-Educational-Project' },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json() as OnlinerPage;
  }

  private price(product: OnlinerProduct): number | null {
    const raw = product.prices?.price_min?.amount;
    const value = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(',', '.'));
    return Number.isFinite(value) && value > 0 ? value : null;
  }

  private numeric(value: unknown): number | null {
    const parsed = Number(String(value ?? '').replace(',', '.').match(/\d+(?:\.\d+)?/)?.[0]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  private isCoolingProduct(product: OnlinerProduct): boolean {
    // The Onliner `fan` schema also includes thermal paste, pads and other
    // maintenance accessories.  The configurator needs only actual coolers,
    // liquid cooling systems and case fans.
    return /^(кулер для процессора|система жидкостного охлаждения для процессора|вентилятор для корпуса|комплект вентиляторов для корпуса)$/i
      .test(product.name_prefix?.trim() ?? '');
  }

  private onlinerSpecifications(category: string, product: OnlinerProduct): Record<string, unknown> {
    const text = (product.description_list?.join(', ') ?? product.description ?? '').replace(/\s+/g, ' ');
    const result: Record<string, unknown> = {};
    const capture = (key: string, expression: RegExp, group = 1) => {
      const value = text.match(expression)?.[group]?.trim();
      if (value) result[key] = value;
    };
    capture('release_year', /\b(20\d{2})\s*г\b/i);
    capture('socket', /сокет\s+([^,;]+)/i);
    const cores = text.match(/(\d+)\s*ядер(?:[^\d]{0,24}(\d+)\s*поток)/i);
    if (cores) result.cores = { total: Number(cores[1]), ...(cores[2] ? { threads: Number(cores[2]) } : {}) };
    capture('base_clock', /частота\s*[\d.,]+\s*\/\s*([\d.,]+)\s*ГГц/i);
    capture('boost_clock', /частота\s*([\d.,]+)\s*\/\s*[\d.,]+\s*ГГц/i);
    const memory = text.match(/(\d+(?:[.,]\d+)?)\s*ГБ\s*(G?DDR\d(?:X)?)/i);
    if (memory) {
      result.memory = Number(memory[1].replace(',', '.'));
      result.memory_type = memory[2].toUpperCase();
    }
    capture('memory_type', /(?:поддержка|тип памяти)\s*(DDR\d(?:L)?)/i);
    capture('frequency', /(?:частота|скорость)\s*([\d.,]+(?:\s*МГц|\s*ГГц)?)/i);
    const capacity = text.match(/(\d+(?:[.,]\d+)?)\s*(ТБ|TB|ГБ|GB)/i);
    if (capacity && ['storage', 'ram'].includes(category)) {
      const amount = Number(capacity[1].replace(',', '.'));
      result.capacity = /тб|tb/i.test(capacity[2]) ? Math.round(amount * 1024) : amount;
    }
    capture('tdp', /(?:TDP|теплопакет|энергопотребление)\s*(\d+(?:[.,]\d+)?)\s*(?:W|Вт)/i);
    if (category === 'psu') capture('wattage', /(\d{3,4})\s*(?:Вт|W)/i);
    capture('form_factor', /\b(ATX|Micro-ATX|Mini-ITX|E-ATX|SFX|M\.2|2\.5\")\b/i);
    capture('interface', /\b(PCIe\s*[\d.]+|SATA\s*[\d.]*|NVMe|USB\s*[\d.]*)\b/i);
    if (category === 'case') {
      capture('case_type', /\b((?:Mini|Mid|Full)\s*Tower)\b/i);
      capture('supported_motherboard_form_factors', /для плат\s+([^,;]+)/i);
      capture('included_fans', /с\s*(\d+)\s*вентиляторами?\s*в комплекте/i);
      capture('side_panel', /окно:\s*([^,;]+)/i);
      capture('max_video_card_length', /видеокарта\s+до\s*(\d+(?:[.,]\d+)?)\s*мм/i);
      capture('max_cpu_cooler_height', /охлаждение ЦП\s+до\s*(\d+(?:[.,]\d+)?)\s*мм/i);
      capture('dust_filters', /пылевой фильтр\s*[-:]+\s*([^,;]+)/i);
      capture('front_panel_usb', /((?:\d+x)?USB[^,;]*)/i);
      capture('color', /цвет\s+([^,;]+)/i);
    }
    // Keep remaining compact source facts separate, rather than as one long
    // unfilterable string; they are still useful in the comparison view.
    if (category !== 'case') (product.description_list ?? []).forEach((value, index) => {
      if (value && !Object.values(result).some((known) => String(known).includes(value))) result[`onliner_fact_${index + 1}`] = value;
    });
    return result;
  }

  private existingSpecifications(value: string | null | undefined): Record<string, unknown> {
    if (!value) return {};
    try {
      const parsed: unknown = JSON.parse(value);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const result = { ...(parsed as Record<string, unknown>) };
      delete result['Характеристики Onliner'];
      return result;
    } catch { return {}; }
  }

  private errorText(error: unknown) { return error instanceof Error ? error.message : String(error); }
}
