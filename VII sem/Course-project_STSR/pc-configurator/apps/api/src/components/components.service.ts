import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Component } from './entities/component.entity';
import { Category } from './entities/category.entity';
import { ComponentSpecification } from './entities/component-specification.entity';
import { CreateComponentDto } from './dto/create-component.dto';
import { UpdateComponentDto } from './dto/update-component.dto';
import { QueryComponentsDto } from './dto/query-components.dto';
import { ComponentSpecificationsService } from './component-specifications.service';
import { ComponentImagesService, type ComponentImageInput } from './component-images.service';
import { mergeImageUrls, parseImageUrls } from './component-images';
import { RealtimeEventsService } from '../realtime/realtime-events.service';

@Injectable()
export class ComponentsService {
  constructor(
    @InjectRepository(Component) private readonly componentsRepository: Repository<Component>,
    @InjectRepository(Category) private readonly categoriesRepository: Repository<Category>,
    @InjectRepository(ComponentSpecification) private readonly specificationsRepository: Repository<ComponentSpecification>,
    private readonly componentSpecifications: ComponentSpecificationsService,
    private readonly componentImages: ComponentImagesService,
    private readonly events: RealtimeEventsService,
  ) {}

  async findAll(filters: QueryComponentsDto): Promise<Component[] | { items: Component[]; total: number; page: number; pageSize: number }> {
    const query = this.componentsRepository.createQueryBuilder('component');

    if (!filters.includeArchived) query.andWhere('component.isArchived = :archived', { archived: false });

    if (filters.categoryId) query.andWhere('component.categoryId = :categoryId', { categoryId: filters.categoryId });
    if (filters.search?.trim()) {
      query.andWhere('(component.model LIKE :search OR component.manufacturer LIKE :search OR component.description LIKE :search)',
        { search: `%${filters.search.trim()}%` });
    }
    if (filters.manufacturer?.trim()) query.andWhere('component.manufacturer LIKE :manufacturer', { manufacturer: `%${filters.manufacturer.trim()}%` });
    const manufacturers = filters.manufacturers?.split('|').map((value) => value.trim()).filter(Boolean) ?? [];
    if (manufacturers.length) query.andWhere('component.manufacturer IN (:...manufacturers)', { manufacturers });
    if (filters.minPrice !== undefined) query.andWhere('(SELECT MIN(price) FROM component_offers WHERE component_id = component.id) >= :minPrice', { minPrice: filters.minPrice });
    if (filters.maxPrice !== undefined) query.andWhere('(SELECT MIN(price) FROM component_offers WHERE component_id = component.id) <= :maxPrice', { maxPrice: filters.maxPrice });
    const specificationAliases: Record<string, string[]> = {
      socket: ['socket', 'Сокет', 'Сокет процессора'],
      memory_type: ['memory_type', 'ram_type', 'Тип памяти', 'Тип'],
      form_factor: ['form_factor', 'Форм-фактор', 'Форм Фактор', 'Тип', 'Тип памяти'],
      interface: ['interface', 'Интерфейс'],
      supported_sockets: ['supported_sockets', 'Поддерживаемые сокеты', 'Сокет', 'socket'],
      cooling_method: ['cooling_method', 'Метод охлаждения', 'Тип'],
      storage_type: ['storage_type', 'Тип накопителя', 'Тип'],
      power_connectors: ['power_connectors', 'Разъёмы питания'],
      supported_motherboard_form_factors: ['supported_motherboard_form_factors', 'Поддерживаемые платы', 'Совместимые материнские платы'],
      supported_power_supply_form_factors: ['supported_power_supply_form_factors', 'Форм-фактор блока питания'],
      modular: ['modular', 'Модульное подключение кабелей питания'],
    };
    try {
      const parsed = filters.specificationFilters ? JSON.parse(filters.specificationFilters) as Record<string, unknown> : {};
      Object.entries(parsed).forEach(([key, requested], index) => {
        const value = typeof requested === 'string' ? requested.trim() : '';
        if (!value) return;
        if (key === 'storage_type' && /^(SSD|HDD)$/i.test(value)) {
          query.andWhere('(component.model LIKE :storageTypeValue OR component.description LIKE :storageTypeValue)', {
            storageTypeValue: `%${value}%`,
          });
          return;
        }
        const keys = specificationAliases[key] ?? [key];
        const keyParameter = `specKeys${index}`;
        const valueParameter = `specValue${index}`;
        const normalizedRequestedValue = key === 'form_factor'
          ? value.replace(/["']/g, '')
          : value;
        const ramDimmOnly = key === 'form_factor' && /^DIMM$/i.test(value);
        const normalizedValue = `(CASE WHEN ISJSON(${keyParameter}.value_json) = 1 THEN JSON_VALUE(${keyParameter}.value_json, '$') ELSE ${keyParameter}.value_json END)`;
        const matchCondition = ramDimmOnly
          ? `${normalizedValue} LIKE :${valueParameter} AND ${normalizedValue} NOT LIKE '%SO-DIMM%'`
          : `${normalizedValue} LIKE :${valueParameter}`;
        query.andWhere(`EXISTS (SELECT 1 FROM component_specifications ${keyParameter} WHERE ${keyParameter}.component_id = component.id AND ${keyParameter}.[key] IN (:...${keyParameter}Keys) AND ${matchCondition})`, {
          [`${keyParameter}Keys`]: keys,
          [valueParameter]: `%${normalizedRequestedValue}%`,
        });
      });
    } catch {
      // Invalid filter JSON is ignored; the public catalogue remains available.
    }
    if (filters.sort === 'price-asc' || filters.sort === 'price-desc') {
      const lowestPrice = '(SELECT MIN(offer.price) FROM component_offers offer WHERE offer.component_id = component.id)';
      query
        .orderBy(`CASE WHEN ${lowestPrice} IS NULL THEN 1 ELSE 0 END`, 'ASC')
        .addOrderBy(lowestPrice, filters.sort === 'price-asc' ? 'ASC' : 'DESC')
        .addOrderBy('component.id', 'ASC');
    } else {
      query
        .orderBy('component.categoryId', 'ASC')
        .addOrderBy('component.manufacturer', 'ASC')
        .addOrderBy('component.model', 'ASC');
    }
    const isPaged = filters.page !== undefined;
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 24;
    const total = isPaged ? await query.getCount() : 0;
    if (isPaged) query.skip((page - 1) * pageSize).take(pageSize);
    const base = await query.getMany();
    if (!base.length) return isPaged ? { items: [], total, page, pageSize } : [];
    // A component may have dozens of specifications and several offers/images.
    // Joining all three collections turns one catalogue request into their
    // cartesian product and can exhaust the Node heap after a full import.
    const hydrated: Component[] = [];
    const ids = base.map((component) => component.id);
    // SQL Server accepts at most 2100 bound parameters per statement.
    // Keep room for relation-loader parameters and avoid a giant allocation.
    for (let start = 0; start < ids.length; start += 1000) {
      hydrated.push(...await this.componentsRepository.find({
        where: { id: In(ids.slice(start, start + 1000)) },
        relations: { categoryEntity: true, offers: { seller: true }, images: true },
        relationLoadStrategy: 'query',
      }));
    }
    if (filters.includeSpecifications) {
      const specifications: ComponentSpecification[] = [];
      for (let start = 0; start < ids.length; start += 1000) {
        specifications.push(...await this.specificationsRepository.find({
          where: { componentId: In(ids.slice(start, start + 1000)) },
        }));
      }
      const byComponent = new Map<string, ComponentSpecification[]>();
      specifications.forEach((specification) => {
        const entries = byComponent.get(specification.componentId) ?? [];
        entries.push(specification);
        byComponent.set(specification.componentId, entries);
      });
      hydrated.forEach((component) => { component.specificationEntries = byComponent.get(component.id) ?? []; });
    }
    const byId = new Map(hydrated.map((component) => [component.id, component]));
    const items = base.map((component) => byId.get(component.id)).filter((component): component is Component => Boolean(component));
    return isPaged ? { items, total, page, pageSize } : items;
  }

  async findOne(id: string): Promise<Component> {
    const component = await this.componentsRepository.findOne({ where: { id }, relations: { categoryEntity: true, specificationEntries: true, offers: { seller: true }, images: true } });
    if (!component) throw new NotFoundException(`Комплектующая с идентификатором ${id} не найдена`);
    return component;
  }

  async filterOptions(categoryId: string): Promise<Record<string, string[]>> {
    const category = await this.categoriesRepository.findOne({ where: { id: categoryId } });
    if (!category) throw new NotFoundException('Категория не найдена');
    const keysByCategory: Record<string, string[]> = {
      cpu: ['socket', 'memory_type'], motherboard: ['socket', 'memory_type', 'form_factor'],
      gpu: ['memory_type', 'interface', 'power_connectors'], ram: ['memory_type', 'form_factor'],
      storage: ['storage_type', 'form_factor', 'interface'], cooling: ['supported_sockets', 'cooling_method'],
      psu: ['form_factor', 'modular'], case: ['form_factor', 'supported_motherboard_form_factors', 'supported_power_supply_form_factors'],
    };
    const aliases: Record<string, string[]> = {
      socket: ['socket', 'Сокет', 'Сокет процессора'], memory_type: ['memory_type', 'ram_type', 'Тип памяти', 'Тип'],
      form_factor: ['form_factor', 'Форм-фактор', 'Форм Фактор', 'Тип', 'Тип памяти'], interface: ['interface', 'Интерфейс'],
      supported_sockets: ['supported_sockets', 'Поддерживаемые сокеты', 'Сокет', 'socket'], cooling_method: ['cooling_method', 'Метод охлаждения', 'Тип'],
      storage_type: ['storage_type', 'Тип накопителя', 'Тип'], power_connectors: ['power_connectors', 'Разъёмы питания'],
      supported_motherboard_form_factors: ['supported_motherboard_form_factors', 'Поддерживаемые платы', 'Совместимые материнские платы'],
      supported_power_supply_form_factors: ['supported_power_supply_form_factors', 'Форм-фактор блока питания'], modular: ['modular', 'Модульное подключение кабелей питания'],
    };
    const requested = keysByCategory[category.slug] ?? [];
    if (!requested.length) return {};
    const rawKeys = requested.flatMap((key) => aliases[key] ?? [key]);
    const rows = await this.specificationsRepository.createQueryBuilder('spec')
      .innerJoin(Component, 'component', 'component.id = spec.component_id')
      .select('spec.key', 'key').addSelect('spec.value_json', 'valueJson')
      .where('component.category_id = :categoryId', { categoryId })
      .andWhere('spec.[key] IN (:...rawKeys)', { rawKeys })
      .getRawMany<{ key: string; valueJson: string }>();
    const result = Object.fromEntries(requested.map((key) => [key, new Set<string>()])) as Record<string, Set<string>>;
    for (const row of rows) {
      const canonicals = requested.filter((key) => (aliases[key] ?? [key]).some((alias) => alias.toLowerCase() === row.key.toLowerCase()));
      if (!canonicals.length) continue;
      let value: unknown = row.valueJson;
      try { value = JSON.parse(row.valueJson); } catch { /* legacy plain text */ }
      if (typeof value !== 'string' && typeof value !== 'number') continue;
      const text = String(value).trim();
      if (!text || /^(?:нет|no|none)$/i.test(text)) continue;
      canonicals.forEach((canonical) => {
        const sourceParts = canonical === 'form_factor' && category.slug === 'ram'
          ? text.match(/SO[-\s]?DIMM|\bDIMM\b/i)?.[0] ? [text.match(/SO[-\s]?DIMM|\bDIMM\b/i)?.[0]!] : []
          : [text];
        const parts = ['socket', 'supported_sockets', 'supported_motherboard_form_factors', 'supported_power_supply_form_factors'].includes(canonical)
          ? sourceParts.flatMap((entry) => entry.split(/[,;/|]/).map((part) => part.trim()).filter(Boolean))
          : sourceParts;
        parts.forEach((part) => { if (result[canonical].size < 100) result[canonical].add(part); });
      });
    }
    const manufacturerRows = await this.componentsRepository.createQueryBuilder('component')
      .select('DISTINCT component.manufacturer', 'manufacturer')
      .where('component.category_id = :categoryId', { categoryId })
      .andWhere('component.isArchived = :archived', { archived: false })
      .orderBy('component.manufacturer', 'ASC')
      .getRawMany<{ manufacturer: string }>();
    if (category.slug === 'storage') {
      const storageKindRows = await this.componentsRepository.createQueryBuilder('component')
        .select('component.model', 'model').addSelect('component.description', 'description')
        .where('component.category_id = :categoryId', { categoryId })
        .andWhere('component.isArchived = :archived', { archived: false })
        .getRawMany<{ model: string; description: string | null }>();
      storageKindRows.forEach((row) => {
        const searchable = `${row.model ?? ''} ${row.description ?? ''}`;
        if (/\bSSD\b/i.test(searchable)) result.storage_type.add('SSD');
        if (/\bHDD\b/i.test(searchable)) result.storage_type.add('HDD');
      });
    }
    return {
      ...Object.fromEntries(Object.entries(result).map(([key, values]) => [key, [...values].sort((a, b) => a.localeCompare(b, 'ru'))])),
      manufacturer: manufacturerRows.map((row) => row.manufacturer).filter(Boolean),
    };
  }

  async create(dto: CreateComponentDto): Promise<Component> {
    const category = await this.categoriesRepository.findOne({ where: { id: dto.categoryId } });
    if (!category) throw new BadRequestException('Указанная категория не существует');
    const { categoryId: _categoryId, specifications: _specifications, powerW, imageUrl, imageUrls, imagePreviewUrl, imagePreviewUrls, ...fields } = dto;
    const component = this.componentsRepository.create({
      ...fields,
      categoryId: category.id,
      categoryEntity: category,
    });
    const saved = await this.componentsRepository.save(component);
    await this.syncSpecifications(saved.id, dto.specifications);
    await this.syncPower(saved.id, powerW);
    if (this.hasImageInput(dto)) await this.componentImages.replace(saved.id, this.imageInputs(imageUrl, imageUrls, imagePreviewUrl, imagePreviewUrls));
    this.events.publish('catalog');
    return saved;
  }

  async update(id: string, dto: UpdateComponentDto): Promise<Component> {
    const component = await this.findOne(id);
    if (dto.categoryId) {
      const category = await this.categoriesRepository.findOne({ where: { id: dto.categoryId } });
      if (!category) throw new BadRequestException('Указанная категория не существует');
      component.categoryId = category.id;
      component.categoryEntity = category;
    }
    const { categoryId: _categoryId, specifications: _specifications, powerW, imageUrl, imageUrls, imagePreviewUrl, imagePreviewUrls, ...fields } = dto;
    Object.assign(component, fields);
    const saved = await this.componentsRepository.save(component);
    if (dto.specifications !== undefined) await this.syncSpecifications(saved.id, dto.specifications);
    if (powerW !== undefined) await this.syncPower(saved.id, powerW);
    if (this.hasImageInput(dto)) await this.componentImages.replace(saved.id, this.imageInputs(imageUrl, imageUrls, imagePreviewUrl, imagePreviewUrls));
    this.events.publish('catalog');
    return saved;
  }

  async remove(id: string): Promise<void> {
    const component = await this.findOne(id);
    await this.componentsRepository.remove(component);
    this.events.publish('catalog');
  }

  private async syncSpecifications(componentId: string, value: string | null | undefined) {
    if (!value?.trim()) return this.componentSpecifications.replace(componentId, {}, 'Ручное редактирование');
    try {
      const parsed: unknown = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        await this.componentSpecifications.replace(componentId, parsed as Record<string, unknown>, 'Ручное редактирование');
        return;
      }
    } catch { /* Plain key-value text is handled below. */ }
    const entries: Record<string, string> = {};
    value.split(/\r?\n/).forEach((line) => {
      const pair = line.match(/^\s*([^:：]+)\s*[:：]\s*(.+)\s*$/);
      if (pair) entries[pair[1].trim()] = pair[2].trim();
    });
    await this.componentSpecifications.replace(componentId, entries, 'Ручное редактирование');
  }

  private async syncPower(componentId: string, value: number | null | undefined) {
    if (value === undefined) return;
    const specifications = await this.componentSpecifications.object(componentId);
    if (value == null) delete specifications.wattage;
    else specifications.wattage = value;
    await this.componentSpecifications.replace(componentId, specifications, 'Ручное редактирование');
  }

  private hasImageInput(dto: CreateComponentDto | UpdateComponentDto) {
    return dto.imageUrl !== undefined || dto.imageUrls !== undefined || dto.imagePreviewUrl !== undefined || dto.imagePreviewUrls !== undefined;
  }

  private imageInputs(imageUrl?: string | null, imageUrls?: string | null, imagePreviewUrl?: string | null, imagePreviewUrls?: string | null): ComponentImageInput[] {
    const full = mergeImageUrls([imageUrl], parseImageUrls(imageUrls));
    const previews = mergeImageUrls([imagePreviewUrl], parseImageUrls(imagePreviewUrls));
    return full.map((url, index) => ({ url, previewUrl: previews[index] ?? url }));
  }
}
