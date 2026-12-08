import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Category } from './entities/category.entity';
import { Component } from './entities/component.entity';
import { mergeImageUrls } from './component-images';
import { OnlinerImagesService, ProductPicture } from './onliner-images.service';
import { ComponentSpecificationsService } from './component-specifications.service';
import { ComponentOffersService } from './component-offers.service';
import { ComponentImagesService } from './component-images.service';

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
const PAGE_LIMIT = 20;
const PRODUCT_BATCH_SIZE = 3;
const PRODUCT_BATCH_INTERVAL_MS = 1500;
const MAX_CONSECUTIVE_SEARCH_FAILURES = 3;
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
    private readonly onlinerImages: OnlinerImagesService,
    private readonly componentSpecifications: ComponentSpecificationsService,
    private readonly componentOffers: ComponentOffersService,
    private readonly componentImages: ComponentImagesService,
  ) {}

  async importCatalog() {
    this.cancelRequested = false;
    const categories = new Map((await this.categories.find()).map((category) => [category.slug, category]));
    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    let failed = 0;
    let processed = 0;
    let consecutiveSearchFailures = 0;
    let serviceUnavailable = false;
    this.progress = { running: true, processed: 0, total: 0, inserted: 0, updated: 0, skipped: 0, failed: 0 };

    for (const mapping of CATEGORY_MAP) {
      if (this.cancelRequested || serviceUnavailable) break;
      const category = categories.get(mapping.slug);
      if (!category) { skipped += 1; continue; }
      let page = 1;
      let lastPage = 1;
      let totalRegistered = false;
      do {
        try {
          const result = await this.fetchPage(mapping.endpoint, page);
          consecutiveSearchFailures = 0;
          const products = result.products ?? [];
          lastPage = Math.max(page, result.page?.last ?? page);
          if (!totalRegistered) {
            this.progress.total += result.total ?? products.length;
            totalRegistered = true;
          }
          // A bounded pool speeds up imports while avoiding the former burst
          // of five parallel product pages with no cooldown.
          for (let start = 0; start < products.length && !this.cancelRequested; start += PRODUCT_BATCH_SIZE) {
            const batch = products.slice(start, start + PRODUCT_BATCH_SIZE);
            const results = await Promise.all(batch.map(async (product) => {
              try { return await this.upsert(product, mapping.slug, category); }
              catch (error) { this.logger.warn(`Onliner import: ${this.errorText(error)}`); return 'failed' as const; }
            }));
            for (const itemResult of results) {
              if (itemResult === 'inserted') inserted += 1;
              else if (itemResult === 'updated') updated += 1;
              else if (itemResult === 'failed') failed += 1;
              else skipped += 1;
              processed += 1;
            }
            this.progress = { running: true, processed, total: this.progress.total, inserted, updated, skipped, failed };
            if (!this.cancelRequested && start + PRODUCT_BATCH_SIZE < products.length) {
              await new Promise<void>((resolve) => setTimeout(resolve, PRODUCT_BATCH_INTERVAL_MS));
            }
          }
        } catch (error) {
          failed += 1;
          consecutiveSearchFailures += 1;
          this.logger.warn(`Onliner import: не удалось загрузить ${mapping.endpoint}, страница ${page}: ${this.errorText(error)}`);
          if (consecutiveSearchFailures >= MAX_CONSECUTIVE_SEARCH_FAILURES) {
            serviceUnavailable = true;
            this.logger.warn('Onliner временно недоступен или ограничил запросы. Импорт остановлен, чтобы не усиливать блокировку.');
          }
        }
        page += 1;
      } while (!this.cancelRequested && !serviceUnavailable && page <= lastPage);
    }

    // Cleanup is optional housekeeping. It must never leave a fully processed
    // import permanently marked as running if the cleanup query fails.
    try {
      // Old OpenDB records without a market price are exactly the obsolete
      // entries this direct market import replaces. Manual and priced records
      // remain untouched.
      await this.components.createQueryBuilder().update(Component)
        .set({ isArchived: true })
        .where("source_name = :source AND NOT EXISTS (SELECT 1 FROM component_offers offer WHERE offer.component_id = components.id)", { source: 'BuildCores OpenDB' })
        .execute();
      // Hide records imported by the earlier, incorrect Onliner `case` endpoint
      // (camera bags, covers and backpacks). PC enclosures use `/chassis/`.
      await this.components.createQueryBuilder().update(Component)
        .set({ isArchived: true })
        .where("source_name = :source AND category_id IN (SELECT id FROM component_categories WHERE slug = 'case') AND EXISTS (SELECT 1 FROM component_offers offer WHERE offer.component_id = components.id AND offer.source_name = :source AND offer.url LIKE :photoCase)", { source: SOURCE_NAME, photoCase: '%/case/%' })
        .execute();
      await this.components.createQueryBuilder().update(Component)
        .set({ isArchived: true })
        .where("source_name = :source AND category_id IN (SELECT id FROM component_categories WHERE slug = 'cooling') AND (description LIKE :paste OR description LIKE :pad OR description LIKE :interface)", {
          source: SOURCE_NAME,
          paste: '%термопаст%',
          pad: '%термопроклад%',
          interface: '%термоинтерф%',
        })
        .execute();
    } catch (error) {
      this.logger.warn(`Onliner import: финальная очистка пропущена: ${this.errorText(error)}`);
    }
    this.progress = { running: false, processed, total: processed, inserted, updated, skipped, failed };
    return { source: SOURCE_NAME, inserted, updated, skipped, failed, imported: processed, cancelled: this.cancelRequested, stoppedForRateLimit: serviceUnavailable };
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
    const existing = await this.components.findOne({ where: { sourceName: SOURCE_NAME, externalId }, relations: { images: true } });
    const image = product.images?.header ?? null;
    let gallery: ProductPicture[] = [];
    let manufacturerPartNumber: string | null = null;
    let detailProperties: Record<string, string> = {};
    if (product.html_url) {
      try {
        const details = await this.onlinerImages.details(product.html_url);
        gallery = details.pictures;
        manufacturerPartNumber = details.manufacturerPartNumber;
        detailProperties = details.properties;
      }
      catch (error) { this.logger.warn(`Onliner gallery for ${manufacturer} ${model}: ${this.errorText(error)}`); }
    }
    // Onliner often puts the manufacturer model code into the title instead
    // of a dedicated MPN field (for example, F5-6000J... or AX5U6400...).
    // Use only an alphanumeric model identifier, never its numeric product ID.
    manufacturerPartNumber ??= this.partNumberFromText(`${model} ${product.description ?? ''}`);
    // A stable manufacturer MPN is required to enrich the card safely from
    // OpenDB and Icecat.  Do not admit unidentifiable marketplace listings.
    const knownPartNumber = this.isOnlinerProductCode(existing?.manufacturerPartNumber)
      ? manufacturerPartNumber
      : existing?.manufacturerPartNumber ?? manufacturerPartNumber;
    if (!knownPartNumber) return 'skipped';
    const fullImages = mergeImageUrls(
      gallery.map((picture) => picture.full), [image],
      [existing?.imageUrl],
    );
    const previewByImage = new Map(gallery.map((picture) => [picture.full, picture.preview]));
    const existingPreviews = mergeImageUrls([existing?.imagePreviewUrl], existing?.images?.map((item) => item.previewUrl ?? item.url) ?? []);
    const previews = fullImages.map((full, index) => previewByImage.get(full) ?? existingPreviews[index] ?? full);
    const onlinerSpecifications = this.onlinerSpecifications(slug, product, detailProperties);
    const pageSpecifications = this.pageSpecifications(slug, detailProperties);
    const existingSpecifications = existing ? await this.componentSpecifications.object(existing.id) : {};
    this.removeStructuredOnlinerFacts(existingSpecifications, Object.keys(detailProperties).length > 0);
    // Fields explicitly stated in the current Onliner listing are more
    // reliable than a stale value from an earlier catalogue match (notably
    // RAM-kit capacity), while fields absent from Onliner are preserved.
    const specifications = { ...existingSpecifications, ...onlinerSpecifications, ...pageSpecifications };
    const saved = await this.components.save(this.components.create({
      ...(existing ? { id: existing.id } : {}),
      categoryId: category.id,
      categoryEntity: category,
      manufacturer: manufacturer.slice(0, 120),
      model: model.slice(0, 180),
      description: product.description?.slice(0, 4000) ?? null,
      imageSource: fullImages.length ? SOURCE_NAME : existing?.imageSource ?? null,
      sourceName: SOURCE_NAME,
      externalId,
      manufacturerPartNumber: knownPartNumber,
      isArchived: false,
    }));
    await this.componentSpecifications.replace(saved.id, specifications, SOURCE_NAME);
    await this.componentOffers.replace(saved.id, [{ shop: SOURCE_NAME, price, url: product.html_url ?? null, sourceName: SOURCE_NAME }]);
    await this.componentImages.replace(saved.id, fullImages.map((url, index) => ({ url, previewUrl: previews[index] ?? url })));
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

  private isOnlinerProductCode(value: string | null | undefined): boolean {
    return /^\d{7,8}$/.test(value?.trim() ?? '');
  }

  private partNumberFromText(value: string): string | null {
    const ignored = /^(?:DDR\d(?:L|X)?|GDDR\d(?:X)?|RTX\d+|RX\d+|ARC\w*|PCI[EEX]*\d*|USB\d*|M\.2|\d+(?:GB|ГБ|TB|ТБ|W|Вт|MHZ|МГЦ))$/i;
    const candidates = value.match(/[A-Za-z0-9][A-Za-z0-9._-]{4,}/g) ?? [];
    const ranked = candidates
      .map((candidate) => candidate.trim())
      .filter((candidate) => /[A-Za-z]/.test(candidate) && /\d/.test(candidate))
      .filter((candidate) => !ignored.test(candidate) && !this.isOnlinerProductCode(candidate))
      .sort((left, right) => {
        const score = (item: string) => (/[._-]/.test(item) ? 1000 : 0) + item.length;
        return score(right) - score(left);
      });
    return ranked[0]?.slice(0, 180) ?? null;
  }

  private isCoolingProduct(product: OnlinerProduct): boolean {
    // The Onliner `fan` schema also includes thermal paste, pads and other
    // maintenance accessories.  The configurator needs only actual coolers,
    // liquid cooling systems and case fans.
    return /^(кулер для процессора|система жидкостного охлаждения для процессора|вентилятор для корпуса|комплект вентиляторов для корпуса)$/i
      .test(product.name_prefix?.trim() ?? '');
  }

  private onlinerSpecifications(category: string, product: OnlinerProduct, details: Record<string, string> = {}): Record<string, unknown> {
    const text = (product.description_list?.join(', ') ?? product.description ?? '').replace(/\s+/g, ' ');
    const result: Record<string, unknown> = {};
    const capture = (key: string, expression: RegExp, group = 1) => {
      const value = text.match(expression)?.[group]?.trim();
      if (value) result[key] = value;
    };
    capture('release_year', /\b(20\d{2})\s*г\b/i);
    capture('socket', /сокет\s+([^,;]+)/i);
    if (typeof result.socket === 'string') result.socket = result.socket.replace(/^(?:AMD|Intel)\s+/i, '');
    capture('cache', /кэш\s+([^,;]+)/i);
    capture('lithography', /техпроцесс\s+([^,;]+)/i);
    const architecture = text.match(/(?:^|,)\s*([^,()]+?)\s*\(([^)]+)\)/);
    // OEM/BOX is often written as "OEM (без коробки, без кулера)".  This is
    // a package description, not a CPU microarchitecture.
    if (architecture && !/\b(?:oem|box)\b|без\s+(?:коробки|кулера)/i.test(architecture[0])) {
      result.codename = architecture[1].trim();
      result.microarchitecture = architecture[2].trim();
    }
    const packageDescription = text.match(/\b(?:OEM|BOX)\b(?:\s*\([^)]+\))?/i);
    if (packageDescription) result.package_contents = packageDescription[0].trim();
    const cores = text.match(/(\d+)\s*яд(?:ер|ра)(?:[^\d]{0,24}(\d+)\s*поток)?/i);
    if (cores) result.cores = { total: Number(cores[1]), ...(cores[2] ? { threads: Number(cores[2]) } : {}) };
    capture('base_clock', /частота\s*[\d.,]+\s*\/\s*([\d.,]+)\s*ГГц/i);
    capture('boost_clock', /частота\s*([\d.,]+)\s*\/\s*[\d.,]+\s*ГГц/i);
    const memory = text.match(/(\d+(?:[.,]\d+)?)\s*ГБ\s*(G?DDR\d(?:X)?)/i);
    if (memory) {
      result.memory = Number(memory[1].replace(',', '.'));
      result.memory_type = memory[2].toUpperCase();
    }
    capture('memory_type', /(?:поддержка|тип памяти)\s*(DDR\d(?:L)?)/i);
    // RAM cards normally say "4 модуля DDR5 DIMM", rather than "тип
    // памяти DDR5".  Record that form too, so RAM/board checks work before
    // an external catalogue match is available.
    if (category === 'ram' && !result.memory_type) capture('memory_type', /\b(DDR[3-5](?:L|X)?)\b/i);
    capture('frequency', /(?:частота|скорость)\s*([\d.,]+(?:\s*МГц|\s*ГГц)?)/i);
    const capacity = text.match(/(\d+(?:[.,]\d+)?)\s*(ТБ|TB|ГБ|GB)/i);
    if (capacity && ['storage', 'ram'].includes(category)) {
      const amount = Number(capacity[1].replace(',', '.'));
      result.capacity = /тб|tb/i.test(capacity[2]) ? Math.round(amount * 1024) : amount;
    }
    if (category === 'motherboard') {
      capture('memory_type', /\b(DDR[3-5](?:L|X)?)\b/i);
      capture('memory_slots', /(\d+)\s*слот(?:а|ов)?\s*(?:оперативной\s*)?памяти/i);
      capture('max_memory', /(?:до|максимум)\s*(\d+)\s*ГБ\s*(?:оперативной\s*)?памяти/i);
      const boardMemory = text.match(/память\s+(\d+)x(DDR[3-5](?:\s+\w+)?)/i);
      if (boardMemory) {
        result.memory_slots ??= Number(boardMemory[1]);
        result.memory_type ??= boardMemory[2].match(/DDR[3-5]/i)?.[0]?.toUpperCase();
      }
      const boardForm = text.match(/\b(mATX|Micro-ATX|Mini[- ]?ITX|E-ATX|ATX)\b/i)?.[1];
      if (boardForm) result.form_factor = /^mATX$/i.test(boardForm) ? 'Micro-ATX' : /^mini[- ]?itx$/i.test(boardForm) ? 'Mini-ITX' : boardForm;
      capture('chipset', /чипсет\s+([^,;]+)/i);
      capture('pcie_slots', /слоты\s*:\s*([^,;]+)/i);
      capture('m_2_slots', /(\d+)xM\.2\b/i);
      capture('wifi', /(802\.11\w+(?:\s*\(Wi-Fi\s*[^)]*\))?)/i);
      capture('bluetooth', /(Bluetooth\s*[\d.]+)/i);
      capture('power_phases', /(\d+(?:\s*\+\s*\d+)*)\s*фаз\s*питания/i);
    }
    capture('tdp', /(?:TDP|теплопакет|энергопотребление)\s*(\d+(?:[.,]\d+)?)\s*(?:W|Вт)/i);
    if (category === 'psu') capture('wattage', /(\d{3,4})\s*(?:Вт|W)/i);
    capture('form_factor', /\b(ATX|Micro-ATX|Mini-ITX|E-ATX|SFX|M\.2|2\.5\")\b/i);
    capture('interface', /\b(PCIe\s*[\d.]+|SATA\s*[\d.]*|NVMe|USB\s*[\d.]*)\b/i);
    if (category === 'gpu') {
      // A typical Onliner GPU card is: "12 ГБ GDDR6, 1320 МГц / 1837 МГц,
      // 3584sp, 28 RT-ядер, трассировка лучей, 192 бит, 2 слота, ...".
      // Keep every number in its own stable field instead of an opaque fact.
      capture('gpu_base_clock', /(?:^|[,;])\s*(\d+(?:[.,]\d+)?)\s*МГц\s*\/\s*\d+(?:[.,]\d+)?\s*МГц/i);
      capture('gpu_boost_clock', /(?:^|[,;])\s*\d+(?:[.,]\d+)?\s*МГц\s*\/\s*(\d+(?:[.,]\d+)?)\s*МГц/i);
      if (!result.gpu_base_clock && !result.gpu_boost_clock) capture('gpu_clock', /(?:^|[,;])\s*(\d+(?:[.,]\d+)?)\s*МГц\b/i);
      capture('shader_cores', /(\d+)\s*(?:sp|shader(?:\s*cores?)?)/i);
      capture('ray_tracing_cores', /(\d+)\s*(?:RT[ -]?ядер|ray[ -]?tracing[ -]?cores?)/i);
      if (/трассировк[аи]\s+луч/i.test(text)) result.ray_tracing = true;
      capture('memory_bus_width', /(\d+)\s*бит(?:\s|$)/i);
      capture('occupies_slots', /(\d+(?:[.,]5)?)\s*слот(?:а|ов)?(?:\s|$)/i);
      capture('power_connectors', /питани[ея]\s*([^,;]+)/i);
      const outputs = text.match(/\b(?:HDMI|DisplayPort|DVI)(?:\s*[,/]\s*(?:HDMI|DisplayPort|DVI))+/i)?.[0];
      if (outputs) result.display_outputs = outputs;
      // These values are absent from the compact search description but are
      // present in the JSON-LD table of the page we already fetched above.
      const detail = (...names: string[]) => names.map((name) => details[name]).find(Boolean);
      const length = detail('Длина видеокарты');
      if (length) result.length = length.match(/\d+(?:[.,]\d+)?/)?.[0] ?? length;
      const fans = detail('Количество вентиляторов');
      if (fans) result.fan_count = fans.match(/\d+/)?.[0] ?? fans;
      const thickness = detail('Толщина системы охлаждения');
      if (thickness) result.occupies_slots ??= thickness.match(/\d+(?:[.,]5)?/)?.[0] ?? thickness;
    }
    if (category === 'ram') {
      capture('module_count', /(\d+)\s*модул(?:я|ей)(?:\s|$)/i);
      const kit = text.match(/\b(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(?:ГБ|GB)\b/i);
      if (kit) {
        result.module_count ??= Number(kit[1]);
        result.capacity = Number(kit[1]) * Number(kit[2].replace(',', '.'));
        result.module_capacity = Number(kit[2].replace(',', '.'));
      }
      capture('cas_latency', /\bCL\s*(\d+)\b/i);
      capture('timings', /тайминги\s+([\d-]+)/i);
      capture('voltage', /напряжение\s*([\d.,]+\s*В)/i);
      const perModule = text.match(/по\s*(\d+(?:[.,]\d+)?)\s*(?:ГБ|GB)/i)?.[1];
      if (perModule) result.module_capacity = Number(perModule.replace(',', '.'));
    }
    if (category === 'storage') {
      capture('sequential_read', /(?:чтени[ея]|read)\s*(?:до)?\s*(\d+(?:[.,]\d+)?)\s*(?:МБ\/с|MB\/s)/i);
      capture('sequential_write', /(?:запис[ьи]|write)\s*(?:до)?\s*(\d+(?:[.,]\d+)?)\s*(?:МБ\/с|MB\/s)/i);
      const sequential = text.match(/последовательный\s+доступ\s*:\s*(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)\s*(?:МБайт|МБ|MB)\/с/i);
      if (sequential) {
        result.sequential_read ??= sequential[1];
        result.sequential_write ??= sequential[2];
      }
      const random = text.match(/случайный\s+доступ\s*:\s*(\d+)\s*\/\s*(\d+)\s*IOps/i);
      if (random) {
        result.random_read_iops = random[1];
        result.random_write_iops = random[2];
      }
      capture('controller', /контроллер\s+([^,;]+)/i);
      capture('flash_memory', /микросхемы\s+([^,;]+)/i);
      capture('interface', /\b(PCI(?:e|\s+Express)\s*[\d.]+\s*x\d+|SATA\s*[\d.]*)\b/i);
      capture('form_factor', /(M\.2\s*\d{4}|2[.,]5\"|3[.,]5\")/i);
      if (/совместимост[ьи]\s+с\s+PS5/i.test(text)) result.ps5_compatible = true;
    }
    if (category === 'cooling') {
      capture('height', /высот[аы]\s*(\d+(?:[.,]\d+)?)\s*мм/i);
      const sockets = text.match(/(?:сокет(?:ы|а)?|совместим(?:ость|ые сокеты))\s*[:—-]?\s*([^,;]+)/i)?.[1];
      if (sockets) result.supported_sockets = sockets;
    }
    if (category === 'psu') {
      capture('efficiency', /\b(80\+\s*(?:Bronze|Silver|Gold|Platinum|Titanium))\b/i);
      if (/модульн(?:ые|ый)\s+(?:кабел|подключ)/i.test(text)) result.modular = true;
    }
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
    if (category !== 'case' && !Object.keys(details).length) (product.description_list ?? []).forEach((value, index) => {
      if (value && !this.isStructuredOnlinerFact(value) && !Object.values(result).some((known) => String(known).includes(value))) result[`onliner_fact_${index + 1}`] = value;
    });
    return result;
  }

  /**
   * Converts the complete JSON-LD characteristics table from an Onliner
   * product page. Unknown fields are intentionally kept under their Russian
   * table name, so every available characteristic remains visible. Known
   * fields get canonical keys used by filters and compatibility checks.
   */
  private pageSpecifications(category: string, details: Record<string, string>): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    const keyByLabel: Record<string, string> = {
      'сокет': 'socket',
      'чипсет': 'chipset',
      'форм-фактор': 'form_factor',
      'тип памяти': 'memory_type',
      'объём памяти': category === 'gpu' ? 'memory' : 'capacity',
      'объём комплекта': 'capacity',
      'количество модулей': 'module_count',
      'набор': 'module_count',
      'количество слотов памяти': 'memory_slots',
      'максимальный объём памяти': 'max_memory',
      'слоты m.2': 'm_2_slots',
      'разъёмы sata': 'sata_ports',
      'слоты pcie': 'pcie_slots',
      'версия pci express': 'pcie_version',
      'всего pci express x16': 'pcie_x16_slots',
      'спецификации накопителей': 'storage_specifications',
      'длина видеокарты': 'length',
      'максимальная длина видеокарты': 'max_video_card_length',
      'высота кулера': 'height',
      'максимальная высота кулера': 'max_cpu_cooler_height',
      'количество вентиляторов': 'fan_count',
      'разъёмы питания': 'power_connectors',
      'видеовыходы': 'display_outputs',
      'разрядность шины памяти': 'memory_bus_width',
      'поддерживаемые сокеты': 'supported_sockets',
      'форм-фактор блока питания': 'supported_power_supply_form_factors',
      'рекомендуемый блок питания': 'recommended_psu_wattage',
      'рассеиваемая мощность (tdp)': 'cooling_capacity',
      'типоразмер сжо': 'aio_radiator_size',
      'поддерживаемые размеры сжо': 'supported_aio_radiator_sizes',
      'метод охлаждения': 'cooling_method',
      'макс. длина блока питания': 'max_psu_length',
      'отсеки 2.5 дюймов': 'internal_2_5_bays',
      'отсеки 3.5 дюймов (внутренние)': 'internal_3_5_bays',
      'комбинированные отсеки 2.5/3.5"': 'combined_2_5_3_5_bays',
      'мощность': category === 'psu' ? 'wattage' : 'tdp',
      'тепловыделение (tdp)': 'tdp',
      'потребляемая мощность': 'tdp',
      'интерфейс': 'interface',
      'контроллер': 'controller',
      'тип флеш-памяти': 'flash_memory',
      'последовательное чтение': 'sequential_read',
      'последовательная запись': 'sequential_write',
      'wifi': 'wifi',
      'wi-fi': 'wifi',
      'bluetooth': 'bluetooth',
    };
    for (const [label, rawValue] of Object.entries(details)) {
      const normalizedLabel = label.replace(/\u00a0/g, ' ').trim().toLowerCase();
      // Price and retailer metadata are not technical characteristics.
      if (/^(?:цена|предложения продавцов|код товара|артикул производителя)$/i.test(normalizedLabel)) continue;
      const key = keyByLabel[normalizedLabel] ?? label.trim();
      let value: unknown = rawValue.replace(/\u00a0/g, ' ').trim();
      if (!value) continue;
      if (key === 'socket' && typeof value === 'string') value = value.replace(/^(?:AMD|Intel)\s+/i, '');
      if (key === 'form_factor' && /^mATX$/i.test(String(value))) value = 'Micro-ATX';
      if (key === 'form_factor' && /^mini[- ]?itx$/i.test(String(value))) value = 'Mini-ITX';
      result[key] = value;
    }
    return result;
  }

  /** Drops only source text that is now represented by a stable field. */
  private removeStructuredOnlinerFacts(specifications: Record<string, unknown>, hasPageProperties = false) {
    for (const [key, value] of Object.entries(specifications)) {
      if (/^onliner_fact_\d+$/i.test(key) && (hasPageProperties || (typeof value === 'string' && this.isStructuredOnlinerFact(value)))) delete specifications[key];
    }
    // Repair values that were saved by the older, overly broad parentheses
    // parser (for example "OEM (без коробки, без кулера)").
    if (typeof specifications.microarchitecture === 'string' && /\b(?:oem|box)\b|без\s+(?:коробки|кулера)/i.test(specifications.microarchitecture)) {
      delete specifications.microarchitecture;
    }
  }

  private isStructuredOnlinerFact(value: string): boolean {
    return /^(?:20\d{2}\s*г|сокет(?:\s|$)|\d+\s*яд(?:ер|ра)(?:\s|$)|частота(?:\s|$)|кэш(?:\s|$)|техпроцесс(?:\s|$)|поддержка\s+DDR\d|тип\s+памяти(?:\s|$)|TDP\b|теплопакет(?:\s|$)|энергопотребление(?:\s|$)|OEM\b|BOX\b|mATX\b|mini[- ]?ITX\b|чипсет(?:\s|$)|память\s+\d+xDDR|слоты\s*:|\d+xM\.2\b|802\.11|\d+(?:\s*\+\s*\d+)*\s*фаз\s*питания|\d+\s*(?:ГБ|GB|ТБ|TB)(?:\s*$|\s*G?DDR)|\d+\s*модул|CL\s*\d+|тайминги(?:\s|$)|напряжение(?:\s|$)|PCI(?:e|\s+Express)\s*[\d.]|контроллер(?:\s|$)|микросхемы(?:\s|$)|последовательный\s+доступ|случайный\s+доступ|совместимост[ьи]\s+с\s+PS5|2[.,]5\"|3[.,]5\"|\d+\s*МГц(?:\s*\/\s*\d+\s*МГц)?|\d+\s*(?:sp|RT[ -]?ядер)|трассировк[аи]\s+луч|\d+\s*бит(?:\s|$)|\d+(?:[.,]5)?\s*слот(?:а|ов)?(?:\s|$)|питани[ея]\s+(?:\d+\s*pin|нет)|(?:HDMI|DisplayPort|VGA|DVI)(?:\s*[,/]\s*(?:HDMI|DisplayPort|VGA|DVI))+)/i.test(value.trim());
  }

  private errorText(error: unknown) { return error instanceof Error ? error.message : String(error); }
}
