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

@Injectable()
export class ComponentsService {
  constructor(
    @InjectRepository(Component) private readonly componentsRepository: Repository<Component>,
    @InjectRepository(Category) private readonly categoriesRepository: Repository<Category>,
    @InjectRepository(ComponentSpecification) private readonly specificationsRepository: Repository<ComponentSpecification>,
    private readonly componentSpecifications: ComponentSpecificationsService,
    private readonly componentImages: ComponentImagesService,
  ) {}

  async findAll(filters: QueryComponentsDto): Promise<Component[] | { items: Component[]; total: number; page: number; pageSize: number }> {
    const query = this.componentsRepository.createQueryBuilder('component')
      .orderBy('component.categoryId', 'ASC')
      .addOrderBy('component.manufacturer', 'ASC')
      .addOrderBy('component.model', 'ASC');

    if (!filters.includeArchived) query.andWhere('component.isArchived = :archived', { archived: false });

    if (filters.categoryId) query.andWhere('component.categoryId = :categoryId', { categoryId: filters.categoryId });
    if (filters.search?.trim()) {
      query.andWhere('(component.model LIKE :search OR component.manufacturer LIKE :search OR component.description LIKE :search)',
        { search: `%${filters.search.trim()}%` });
    }
    if (filters.manufacturer?.trim()) query.andWhere('component.manufacturer LIKE :manufacturer', { manufacturer: `%${filters.manufacturer.trim()}%` });
    if (filters.minPrice !== undefined) query.andWhere('(SELECT MIN(price) FROM component_offers WHERE component_id = component.id) >= :minPrice', { minPrice: filters.minPrice });
    if (filters.maxPrice !== undefined) query.andWhere('(SELECT MIN(price) FROM component_offers WHERE component_id = component.id) <= :maxPrice', { maxPrice: filters.maxPrice });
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
    return saved;
  }

  async remove(id: string): Promise<void> {
    const component = await this.findOne(id);
    await this.componentsRepository.remove(component);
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
