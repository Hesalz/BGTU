import { parseSpecificationValue } from './specification-values';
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
    if (filters.minPrice !== undefined && filters.maxPrice !== undefined && filters.minPrice > filters.maxPrice) {
      throw new BadRequestException('Минимальная цена не может быть больше максимальной.');
    }
    const query = this.componentsRepository.createQueryBuilder('component');

    if (filters.categoryId) query.andWhere('component.categoryId = :categoryId', { categoryId: filters.categoryId });
    if (filters.search?.trim()) {
      query.andWhere('(component.model LIKE :search OR component.manufacturer LIKE :search OR component.description LIKE :search)',
        { search: `%${filters.search.trim()}%` });
    }
    if (filters.manufacturer?.trim()) query.andWhere('component.manufacturer LIKE :manufacturer', { manufacturer: `%${filters.manufacturer.trim()}%` });
    const manufacturers = filters.manufacturers?.split('|').map((value) => value.trim()).filter(Boolean) ?? [];
    if (manufacturers.length) query.andWhere('component.manufacturer IN (:...manufacturers)', { manufacturers });
    if (filters.minPrice !== undefined) query.andWhere('component.price >= :minPrice', { minPrice: filters.minPrice });
    if (filters.maxPrice !== undefined) query.andWhere('component.price <= :maxPrice', { maxPrice: filters.maxPrice });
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
    if (filters.specificationFilters !== undefined) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(filters.specificationFilters);
      } catch {
        throw new BadRequestException('Некорректный формат фильтров характеристик.');
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
          Object.entries(parsed).some(([key, value]) => !key.trim() || key.length > 160 || typeof value !== 'string')) {
        throw new BadRequestException('Фильтры характеристик должны содержать названия и текстовые значения.');
      }
      Object.entries(parsed).forEach(([key, requested], index) => {
        const value = typeof requested === 'string' ? requested.trim() : '';
        if (!value) return;
        if (key === 'storage_type' && /^(SSD|HDD)$/i.test(value)) {
          query.andWhere('(component.model LIKE :storageTypeValue OR component.description LIKE :storageTypeValue)', {
            storageTypeValue: `%${value}%`,
          });
          return;
        }
        const keys = Object.hasOwn(specificationAliases, key) ? specificationAliases[key] : [key];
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
    }
    if (filters.sort === 'price-asc' || filters.sort === 'price-desc') {
      query
        .orderBy('CASE WHEN component.price IS NULL THEN 1 ELSE 0 END', 'ASC')
        .addOrderBy('component.price', filters.sort === 'price-asc' ? 'ASC' : 'DESC')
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
      const value = parseSpecificationValue(row.valueJson);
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
      .orderBy('component.manufacturer', 'ASC')
      .getRawMany<{ manufacturer: string }>();
    if (category.slug === 'storage') {
      const storageKindRows = await this.componentsRepository.createQueryBuilder('component')
        .select('component.model', 'model').addSelect('component.description', 'description')
        .where('component.category_id = :categoryId', { categoryId })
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
    return this.saveComponent(dto);
  }

  async update(id: string, dto: UpdateComponentDto): Promise<Component> {
    return this.saveComponent(dto, id);
  }

  private async saveComponent(dto: UpdateComponentDto, id?: string) {
    const { categoryId, specifications, powerW, imageUrl, imageUrls, imagePreviewUrl, imagePreviewUrls, ...fields } = dto;
    if (categoryId && !await this.categoriesRepository.existsBy({ id: categoryId })) {
      throw new BadRequestException('Указанная категория не существует');
    }
    if (new Set([imageUrl, ...parseImageUrls(imageUrls)].filter(Boolean)).size > 12) {
      throw new BadRequestException('Можно добавить не более 12 изображений вместе с основным.');
    }
    const saved = await this.componentSpecifications.saveComponent({ ...fields, id, categoryId }, previous => {
      const values = specifications === undefined ? previous : this.parseSpecifications(specifications);
      if (specifications !== undefined) {
        const keys = new Set<string>();
        for (const [key, value] of Object.entries(values)) {
          const normalized = key.trim().toLowerCase();
          if (!normalized || key.length > 160) throw new BadRequestException('Название характеристики должно содержать от 1 до 160 символов.');
          if (keys.has(normalized)) throw new BadRequestException('Название характеристики повторяется: ' + key);
          keys.add(normalized);
          if (value == null || (typeof value === 'string' && !value.trim())) {
            throw new BadRequestException('Укажите значение характеристики «' + key + '».');
          }
        }
      }
      if (powerW === null) delete values.wattage;
      else if (powerW !== undefined) values.wattage = powerW;
      return values;
    }, 'Ручное редактирование');
    if (this.hasImageInput(dto)) await this.componentImages.replace(saved.id, this.imageInputs(imageUrl, imageUrls, imagePreviewUrl, imagePreviewUrls));
    this.events.publish('catalog');
    return this.findOne(saved.id);
  }

  async remove(id: string): Promise<void> {
    const component = await this.findOne(id);
    await this.componentsRepository.remove(component);
    this.events.publish('catalog');
  }

  private parseSpecifications(value: string | null): Record<string, unknown> {
    if (!value?.trim()) return {};
    try {
      const parsed: unknown = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch { /* Plain key-value text is handled below. */ }
    const entries: Record<string, string> = {};
    value.split(/\r?\n/).forEach((line) => {
      const pair = line.match(/^\s*([^:：]+)\s*[:：]\s*(.+)\s*$/);
      if (!line.trim()) return;
      if (!pair || !pair[1].trim() || !pair[2].trim() || Object.hasOwn(entries, pair[1].trim())) {
        throw new BadRequestException('Проверьте названия и значения характеристик.');
      }
      entries[pair[1].trim()] = pair[2].trim();
    });
    return entries;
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
