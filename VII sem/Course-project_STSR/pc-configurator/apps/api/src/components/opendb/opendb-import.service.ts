import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Category } from '../entities/category.entity';
import { Component } from '../entities/component.entity';
import { ComponentSpecificationsService } from '../component-specifications.service';

type OpenDbRecord = {
  opendb_id?: string;
  metadata?: { name?: string; manufacturer?: string; part_numbers?: string[]; series?: string; variant?: string; releaseYear?: number };
  manufacturer?: string;
  chipset_manufacturer?: string;
  chipset?: string;
  series?: string;
  socket?: string;
  cores?: { total?: number; threads?: number };
  memory?: number;
  memory_type?: string;
  storage_type?: string;
  capacity?: number;
  specifications?: { tdp?: number; wattage?: number; [key: string]: unknown };
  tdp?: number;
  wattage?: number;
  general_product_information?: { manufacturer_url?: string };
  [key: string]: unknown;
};
type OnlinerCandidate = { component: Component; brand: string; model: string; tokens: string[]; identifiers: string[] };

const SOURCE_NAME = 'BuildCores OpenDB';
const ONLINER_SOURCE_NAME = 'Каталог Onliner';
const CATEGORY_MAP = [
  { folder: 'CPU', slug: 'cpu' },
  { folder: 'GPU', slug: 'gpu' },
  { folder: 'Motherboard', slug: 'motherboard' },
  { folder: 'RAM', slug: 'ram' },
  { folder: 'Storage', slug: 'storage' },
  { folder: 'CPUCooler', slug: 'cooling' },
  { folder: 'PSU', slug: 'psu' },
  { folder: 'PCCase', slug: 'case' },
];
const API_ROOT = 'https://api.github.com/repos/buildcores/buildcores-open-db/contents/open-db';
const RAW_ROOT = 'https://raw.githubusercontent.com/buildcores/buildcores-open-db/main/open-db';

@Injectable()
export class OpenDbImportService {
  private progress = { running: false, processed: 0, total: 0, inserted: 0, updated: 0, skipped: 0, failed: 0 };
  private cancelRequested = false;
  private readonly logger = new Logger(OpenDbImportService.name);

  constructor(
    @InjectRepository(Component) private readonly components: Repository<Component>,
    @InjectRepository(Category) private readonly categories: Repository<Category>,
    private readonly componentSpecifications: ComponentSpecificationsService,
  ) {}

  async importCatalog(): Promise<{ source: string; inserted: number; updated: number; skipped: number }> {
    this.cancelRequested = false;
    const categories = new Map<string, Category>((await this.categories.find()).map((item) => [item.slug, item] as [string, Category]));
    const onlinerByCategory = new Map<string, OnlinerCandidate[]>();
    for (const component of await this.components.find({ where: { sourceName: ONLINER_SOURCE_NAME, isArchived: false }, relations: { categoryEntity: true } })) {
      const slug = component.categoryEntity?.slug;
      if (!slug) continue;
      const values = onlinerByCategory.get(slug) ?? [];
      // The manufacturer's part number is the strongest identity available
      // between marketplace records and OpenDB.  Keep the external key and
      // title as fallbacks because older catalogue entries may lack an MPN.
      const identifiers = [component.manufacturerPartNumber, component.externalId, component.model]
        .map((value) => this.normalized(value ?? ''))
        .filter((value) => value.length >= 5);
      values.push({ component, brand: this.normalized(component.manufacturer), model: this.normalized(component.model), tokens: this.tokens(component.model), identifiers });
      onlinerByCategory.set(slug, values);
    }
    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    let processed = 0;
    this.progress = { running: true, processed: 0, total: 0, inserted: 0, updated: 0, skipped: 0, failed: 0 };

    for (const mapping of CATEGORY_MAP) {
      if (this.cancelRequested) break;
      const category = categories.get(mapping.slug);
      if (!category) {
        this.logger.warn(`Категория ${mapping.slug} отсутствует; пропуск ${mapping.folder}`);
        skipped += 1;
        continue;
      }

      let files: Array<{ name?: string; type?: string }>;
      try {
        files = await this.fetchJson<Array<{ name?: string; type?: string }>>(`${API_ROOT}/${mapping.folder}?ref=main`, {
          Accept: 'application/vnd.github+json', 'User-Agent': 'PC-Configurator-OpenDB-Importer',
        });
      } catch (error) {
        // A temporary unavailable category must not cancel components imported
        // from the previous categories during the same run.
        this.logger.warn(`Не удалось получить категорию ${mapping.folder}: ${this.errorText(error)}`);
        skipped += 1;
        continue;
      }
      const selected = files
        .filter((file) => file.type === 'file' && /^[0-9a-f-]{36}\.json$/i.test(file.name ?? ''));
      this.progress.total += selected.length;

      for (const file of selected) {
        if (this.cancelRequested) break;
        try {
          const externalId = (file.name as string).replace(/\.json$/i, '');
          const data = await this.fetchJson<OpenDbRecord>(`${RAW_ROOT}/${mapping.folder}/${file.name}`, {
            'User-Agent': 'PC-Configurator-OpenDB-Importer',
          });
          const name = data.metadata?.name?.trim();
          const manufacturer = (data.metadata?.manufacturer ?? data.manufacturer ?? data.chipset_manufacturer ?? '').trim();
          if (!name || !manufacturer) {
            skipped += 1;
          } else {

            // Onliner and OpenDB format the same model differently (colour,
            // memory and punctuation often differ). Match an exact manufacturer
            // plus a strong model/SKU fingerprint instead of literal title text.
            const existing = this.findCandidate(
              onlinerByCategory.get(mapping.slug) ?? [], name, manufacturer, data.metadata?.part_numbers ?? [],
            );
            if (!existing) {
              skipped += 1;
            } else {
          const details = this.buildDescription(mapping.slug, data);
          const existingSpecifications = await this.componentSpecifications.object(existing.id);
          const specifications = this.mergeSpecifications(JSON.stringify(existingSpecifications), mapping.slug, data);
          const record = this.components.create({
            ...(existing ? { id: existing.id } : {}),
            categoryId: existing.categoryId,
            categoryEntity: existing.categoryEntity,
            manufacturer: existing.manufacturer,
            model: existing.model,
            // Existing catalogue text and facts are authoritative. OpenDB only
            // fills the blanks that Onliner did not provide.
            description: existing.description?.trim() || details.slice(0, 4000),
            imageSource: existing?.imageSource ?? null,
            sourceName: ONLINER_SOURCE_NAME,
            externalId: existing.externalId,
            manufacturerPartNumber: existing.manufacturerPartNumber ?? (data.metadata?.part_numbers?.[0]?.trim().slice(0, 180) || null),
          });
          const saved = await this.components.save(record);
          await this.componentSpecifications.replace(saved.id, specifications, SOURCE_NAME);
          updated += 1;
            }
          }
        } catch (error) {
          if (error instanceof BadGatewayException) throw error;
          this.logger.warn(`Не удалось импортировать ${mapping.folder}/${file.name}: ${this.errorText(error)}`);
          skipped += 1;
        } finally {
          // A skipped record is still processed.  Keeping this in `finally`
          // makes the progress total match the sum of updated and skipped.
          processed += 1;
          this.progress = { running: true, processed, total: this.progress.total, inserted, updated, skipped, failed: 0 };
        }
      }
    }
    this.progress = { running: false, processed, total: this.progress.total, inserted, updated, skipped, failed: 0 };
    return { source: SOURCE_NAME, inserted, updated, skipped };
  }

  getProgress() { return this.progress; }
  cancel() { this.cancelRequested = true; }

  private mergeSpecifications(existingValue: string | null, category: string, incoming: OpenDbRecord): Record<string, unknown>;
  private mergeSpecifications(existingValue: string | null, incoming: OpenDbRecord): Record<string, unknown>;
  private mergeSpecifications(existingValue: string | null, categoryOrIncoming: string | OpenDbRecord, optionalIncoming?: OpenDbRecord): Record<string, unknown> {
    const category = typeof categoryOrIncoming === 'string' ? categoryOrIncoming : '';
    const incoming = typeof categoryOrIncoming === 'string' ? optionalIncoming : categoryOrIncoming;
    if (!incoming) return this.specificationObject(existingValue);
    const existing = this.specificationObject(existingValue);
    // Preserve the complete OpenDB document for the component card, and add
    // the stable keys consumed by CompatibilityService.  The latter prevents
    // valid OpenDB fields from being lost among vendor-specific descriptions.
    const combined = this.mergeMissing(existing, incoming as Record<string, unknown>);
    return this.mergeMissing(combined, this.compatibilityFields(category, incoming));
  }

  private compatibilityFields(category: string, data: OpenDbRecord): Record<string, unknown> {
    const fields: Record<string, unknown> = {};
    const set = (key: string, value: unknown) => { if (!this.isBlank(value)) fields[key] = value; };
    const boardMemory: Record<string, unknown> = this.isRecord(data.memory) ? data.memory : {};
    switch (category) {
      case 'cpu':
        set('socket', data.socket);
        break;
      case 'gpu':
        set('length', data.length);
        set('tdp', data.tdp ?? data.specifications?.tdp);
        break;
      case 'motherboard':
        set('socket', data.socket);
        set('form_factor', data.form_factor);
        // OpenDB keeps the board's RAM capabilities in a nested `memory`
        // object, whereas CompatibilityService needs these canonical fields.
        set('memory_type', data.memory_type ?? boardMemory.ram_type);
        set('memory_slots', data.memory_slots ?? boardMemory.slots);
        set('max_memory', data.max_memory ?? boardMemory.max);
        break;
      case 'ram':
        set('memory_type', data.memory_type ?? data.ram_type ?? data.type);
        set('capacity', data.capacity);
        break;
      case 'cooling':
        set('height', data.height);
        // CPUCooler records use `cpu_sockets`, not the generic `socket` key.
        const sockets = data.cpu_sockets ?? data.supported_sockets ?? data.socket;
        set('supported_sockets', Array.isArray(sockets) ? sockets.join(', ') : sockets);
        break;
      case 'case':
        set('form_factor', data.form_factor);
        set('supported_motherboard_form_factors', Array.isArray(data.supported_motherboard_form_factors) ? data.supported_motherboard_form_factors.join(', ') : data.supported_motherboard_form_factors);
        set('max_video_card_length', data.max_video_card_length);
        set('max_cpu_cooler_height', data.max_cpu_cooler_height);
        break;
      case 'psu':
        set('wattage', data.wattage ?? data.specifications?.wattage);
        break;
    }
    return fields;
  }

  private specificationObject(value: string | null): Record<string, unknown> {
    if (!value) return {};
    try {
      const parsed: unknown = JSON.parse(value);
      return this.isRecord(parsed) ? parsed : {};
    } catch { return {}; }
  }

  private mergeMissing(existing: Record<string, unknown>, incoming: Record<string, unknown>): Record<string, unknown> {
    const result: Record<string, unknown> = { ...existing };
    for (const [key, incomingValue] of Object.entries(incoming)) {
      const current = result[key];
      if (this.isRecord(current) && this.isRecord(incomingValue)) {
        result[key] = this.mergeMissing(current, incomingValue);
      } else if (this.isBlank(current)) {
        result[key] = incomingValue;
      }
    }
    return result;
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  private isBlank(value: unknown): boolean {
    return value == null || value === '' || (Array.isArray(value) && value.length === 0);
  }

  private findCandidate(candidates: OnlinerCandidate[], name: string, manufacturer: string, partNumbers: string[]): Component | null {
    const brand = this.normalized(manufacturer);
    const model = this.normalized(name);
    const recordTokens = this.tokens(name);
    const sourcePartNumbers = partNumbers.map((part) => this.normalized(part)).filter((part) => part.length >= 5);
    let best: { component: Component; score: number } | null = null;
    for (const candidate of candidates) {
      if (!brand || candidate.brand !== brand) continue;
      const identifiers = candidate.identifiers ?? [candidate.component.manufacturerPartNumber, candidate.component.externalId, candidate.component.model]
        .map((value) => this.normalized(value ?? ''))
        .filter((value) => value.length >= 5);
      const skuMatch = sourcePartNumbers.some((part) => identifiers.some((identifier) => identifier === part || identifier.includes(part) || part.includes(identifier)));
      const common = recordTokens.filter((token) => candidate.tokens.includes(token));
      const coverage = recordTokens.length ? common.length / recordTokens.length : 0;
      const candidateCoverage = candidate.tokens.length ? common.length / candidate.tokens.length : 0;
      const score = candidate.model === model ? 1 : skuMatch ? 0.99 : Math.min(coverage, candidateCoverage);
      // A single generic token (for example, "gaming") must never link two
      // neighbouring SKUs. Require a nearly complete shared fingerprint.
      // An exact MPN is sufficient even if a marketplace title is translated
      // or abbreviated.  Name-based matches still need two distinctive terms.
      if (score >= 0.82 && (skuMatch || common.length >= 2) && (!best || score > best.score)) best = { component: candidate.component, score };
    }
    return best?.component ?? null;
  }

  private normalized(value: string): string {
    return value.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '');
  }

  private tokens(value: string): string[] {
    return [...new Set(value.normalize('NFKD').toLowerCase().match(/[a-z0-9]+/g) ?? [])]
      .filter((token) => token.length >= 2 && !['black', 'white', 'gray', 'grey', 'edition', 'version', 'with'].includes(token));
  }

  private buildDescription(category: string, data: OpenDbRecord): string {
    const details: string[] = [];
    const add = (label: string, value: unknown) => {
      if (value === null || value === undefined || value === '' || typeof value === 'object') return;
      details.push(`${label}: ${String(value)}`);
    };

    switch (category) {
      case 'cpu':
        add('Сокет', data.socket);
        add('Ядра', data.cores?.total);
        add('Потоки', data.cores?.threads);
        add('Базовая частота', data.base_clock);
        add('Максимальная частота', data.boost_clock);
        add('Теплопакет', data.tdp ?? data.specifications?.tdp);
        break;
      case 'gpu':
        add('Память видеокарты', typeof data.memory === 'number' ? `${data.memory} ГБ` : data.memory);
        add('Тип памяти', data.memory_type);
        add('Интерфейс', data.interface);
        add('Длина видеокарты', data.length);
        add('Энергопотребление', data.tdp ?? data.specifications?.tdp);
        break;
      case 'motherboard':
        add('Сокет процессора', data.socket);
        add('Чипсет', data.chipset);
        add('Форм-фактор', data.form_factor);
        add('Тип памяти', data.memory_type);
        add('Слоты памяти', data.memory_slots);
        add('Максимальный объём памяти', data.max_memory);
        break;
      case 'ram':
        add('Тип памяти', data.memory_type ?? data.type);
        add('Объём комплекта', typeof data.capacity === 'number' ? `${data.capacity} ГБ` : data.capacity);
        add('Скорость', data.speed);
        add('Форм-фактор', data.form_factor);
        add('CAS Latency', data.cas_latency);
        break;
      case 'storage':
        add('Тип накопителя', data.storage_type);
        add('Ёмкость', typeof data.capacity === 'number' ? `${data.capacity} ГБ` : data.capacity);
        add('Форм-фактор', data.form_factor);
        add('Интерфейс', data.interface);
        add('Скорость чтения', data.sequential_read);
        add('Скорость записи', data.sequential_write);
        break;
      case 'cooling':
        add('Тип охлаждения', data.type);
        add('Совместимые сокеты', Array.isArray(data.socket) ? data.socket.join(', ') : data.socket);
        add('Высота', data.height);
        add('Размер вентилятора', data.fan_size);
        add('Уровень шума', data.noise_level);
        break;
      case 'psu':
        add('Мощность', typeof data.wattage === 'number' ? `${data.wattage} Вт` : data.wattage);
        add('Сертификат эффективности', data.efficiency);
        add('Форм-фактор', data.form_factor);
        add('Модульные кабели', data.modular);
        break;
      case 'case':
        add('Форм-фактор корпуса', data.form_factor);
        add('Поддерживаемые платы', Array.isArray(data.supported_motherboard_form_factors) ? data.supported_motherboard_form_factors.join(', ') : undefined);
        add('Максимальная длина видеокарты', typeof data.max_video_card_length === 'number' ? `${data.max_video_card_length} мм` : data.max_video_card_length);
        add('Максимальная высота кулера', typeof data.max_cpu_cooler_height === 'number' ? `${data.max_cpu_cooler_height} мм` : data.max_cpu_cooler_height);
        add('Отсеки 3,5 дюйма', data.internal_3_5_bays);
        add('Отсеки 2,5 дюйма', data.internal_2_5_bays);
        add('Цвет', Array.isArray(data.color) ? data.color.join(', ') : data.color);
        break;
    }

    if (details.length) return details.join(' · ');
    return 'Подробные характеристики пока не указаны. Проверьте спецификацию на сайте производителя.';
  }

  private errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  /** Includes parsing the body in the timeout and retries transient GitHub delays. */
  private async fetchJson<T>(url: string, headers: Record<string, string>): Promise<T> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const response = await fetch(url, { headers, signal: AbortSignal.timeout(45000) });
        if (!response.ok) throw new Error(`GitHub вернул HTTP ${response.status}`);
        return await response.json() as T;
      } catch (error) {
        lastError = error;
        if (attempt < 3) await new Promise<void>((resolve) => setTimeout(resolve, attempt * 800));
      }
    }
    throw lastError instanceof Error ? lastError : new BadGatewayException('Не удалось получить ответ GitHub.');
  }
}
