import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Component } from '../components/entities/component.entity';
import { CompatibilityService } from '../components/compatibility.service';
import { CreateConfigurationDto } from './dto/create-configuration.dto';
import { Configuration } from './configuration.entity';
import { ConfigurationItem } from './configuration-item.entity';
import { RealtimeEventsService } from '../realtime/realtime-events.service';

@Injectable()
export class ConfigurationsService {
  constructor(
    @InjectRepository(Configuration) private readonly configurations: Repository<Configuration>,
    @InjectRepository(ConfigurationItem) private readonly items: Repository<ConfigurationItem>,
    @InjectRepository(Component) private readonly components: Repository<Component>,
    private readonly events: RealtimeEventsService,
    private readonly compatibility: CompatibilityService,
  ) {}

  async findMine(ownerId: string) {
    const rows = await this.configurations.find({ where: { ownerId }, relations: { items: { component: { categoryEntity: true, offers: { seller: true }, specificationEntries: true } } }, order: { updatedAt: 'DESC' } });
    return Promise.all(rows.map((row) => this.toResponse(row)));
  }

  async create(ownerId: string, dto: CreateConfigurationDto) {
    const items = this.aggregateItems(dto.componentIds);
    const uniqueIds = items.map((item) => item.componentId);
    const found = await this.components.find({ where: { id: In(uniqueIds) }, relations: { categoryEntity: true } });
    if (found.length !== uniqueIds.length) throw new BadRequestException('Одна или несколько комплектующих больше не существуют');
    const row = await this.configurations.save(this.configurations.create({ ownerId, name: dto.name.trim() }));
    await this.items.save(items.map((item) => this.items.create({ configurationId: row.id, ...item })));
    const result = await this.toResponse(await this.configurations.findOneOrFail({ where: { id: row.id }, relations: { items: { component: { categoryEntity: true, offers: { seller: true }, specificationEntries: true } } } }));
    this.events.publish('configurations', ownerId);
    this.events.publish('administration');
    return result;
  }

  async update(ownerId: string, id: string, dto: CreateConfigurationDto) {
    const row = await this.configurations.findOne({ where: { id, ownerId } });
    if (!row) throw new NotFoundException('Конфигурация не найдена');
    const items = this.aggregateItems(dto.componentIds);
    const uniqueIds = items.map((item) => item.componentId);
    const found = await this.components.find({ where: { id: In(uniqueIds) }, relations: { categoryEntity: true } });
    if (found.length !== uniqueIds.length) throw new BadRequestException('Одна или несколько комплектующих больше не существуют');
    row.name = dto.name.trim();
    await this.configurations.save(row);
    await this.items.delete({ configurationId: row.id });
    await this.items.save(items.map((item) => this.items.create({ configurationId: row.id, ...item })));
    const result = await this.toResponse(await this.configurations.findOneOrFail({ where: { id: row.id }, relations: { items: { component: { categoryEntity: true, offers: { seller: true }, specificationEntries: true } } } }));
    this.events.publish('configurations', ownerId);
    this.events.publish('administration');
    return result;
  }

  async remove(ownerId: string, id: string): Promise<void> {
    const row = await this.configurations.findOne({ where: { id, ownerId } });
    if (!row) throw new NotFoundException('Конфигурация не найдена');
    await this.configurations.remove(row);
    this.events.publish('configurations', ownerId);
    this.events.publish('administration');
  }

  private async toResponse(row: Configuration) {
    const items = [...(row.items ?? [])].sort((left, right) => left.position - right.position);
    const components = items.flatMap((item) => item.component ? Array.from({ length: item.quantity }, () => item.component) : []);
    const compatibility = this.compatibility.checkLoaded(components.map((component) => component.id), components);
    return {
      id: row.id,
      name: row.name,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      components,
      totalPrice: components.reduce((sum, component) => sum + this.lowestPrice(component), 0),
      totalPowerW: components.reduce((sum, component) => sum + this.wattage(component), 0),
      compatibilityStatus: compatibility.status,
      compatibilityErrorCount: compatibility.findings.filter((finding) => finding.level === 'error').length,
    };
  }

  private lowestPrice(component: Component) {
    const prices = (component.offers ?? []).map((offer) => Number(offer.price)).filter((price) => Number.isFinite(price));
    return prices.length ? Math.min(...prices) : 0;
  }

  private wattage(component: Component) {
    const entry = component.specificationEntries?.find((item) => item.key === 'wattage');
    const value = entry ? JSON.parse(entry.valueJson) : null;
    const number = Number(String(value ?? '').replace(',', '.').match(/\d+(?:\.\d+)?/)?.[0]);
    return Number.isFinite(number) ? number : 0;
  }

  private aggregateItems(componentIds: string[]) {
    const positionById = new Map<string, number>();
    const quantityById = new Map<string, number>();
    componentIds.forEach((componentId, position) => {
      if (!positionById.has(componentId)) positionById.set(componentId, position);
      quantityById.set(componentId, (quantityById.get(componentId) ?? 0) + 1);
    });
    return [...positionById.entries()].map(([componentId, position]) => ({
      componentId,
      position,
      quantity: quantityById.get(componentId) ?? 1,
    }));
  }
}
