import { QuantityLimitsService } from '../components/quantity-limits.service';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Component } from '../components/entities/component.entity';
import { CompatibilityService } from '../components/compatibility.service';
import { CreateConfigurationDto } from './dto/create-configuration.dto';
import { Configuration } from './configuration.entity';
import { ConfigurationItem } from './configuration-item.entity';
import { RealtimeEventsService } from '../realtime/realtime-events.service';
import { summarizeConfiguration } from './configuration-summary';

const configurationRelations = {
  items: { component: { categoryEntity: true, offers: { seller: true }, specificationEntries: true } },
};

@Injectable()
export class ConfigurationsService {
  constructor(
    @InjectRepository(Configuration) private readonly configurations: Repository<Configuration>,
    @InjectRepository(ConfigurationItem) private readonly items: Repository<ConfigurationItem>,
    @InjectRepository(Component) private readonly components: Repository<Component>,
    private readonly events: RealtimeEventsService,
    private readonly compatibility: CompatibilityService,
    private readonly quantities: QuantityLimitsService,
  ) {}

  async findMine(ownerId: string) {
    const rows = await this.configurations.find({
      where: { ownerId },
      relations: configurationRelations,
      order: { updatedAt: 'DESC' },
    });
    return rows.map(row => this.toResponse(row));
  }

  create(ownerId: string, dto: CreateConfigurationDto) {
    return this.saveConfiguration(ownerId, dto);
  }

  async update(ownerId: string, id: string, dto: CreateConfigurationDto) {
    const row = await this.findOwned(ownerId, id);
    return this.saveConfiguration(ownerId, dto, row);
  }

  async remove(ownerId: string, id: string): Promise<void> {
    const row = await this.findOwned(ownerId, id);
    await this.configurations.remove(row);
    this.publishChanges(ownerId);
  }

  private async findOwned(ownerId: string, id: string) {
    const row = await this.configurations.findOne({ where: { id, ownerId } });
    if (!row) throw new NotFoundException('Конфигурация не найдена');
    return row;
  }

  private async saveConfiguration(ownerId: string, dto: CreateConfigurationDto, existing?: Configuration) {
    const items = this.aggregateItems(dto.componentIds);
    const uniqueIds = items.map(item => item.componentId);
    const found = await this.components.find({
      where: { id: In(uniqueIds) },
      relations: { categoryEntity: true, specificationEntries: true },
    });
    if (found.length !== uniqueIds.length) {
      throw new BadRequestException('Одна или несколько комплектующих недоступны для сборки. Замените их в каталоге.');
    }
    await this.quantities.validate(dto.componentIds, found);

    const row = existing ?? this.configurations.create({ ownerId });
    row.name = dto.name.trim();
    const saved = await this.configurations.save(row);
    const configurationId = saved.id;
    if (existing) await this.items.delete({ configurationId });
    await this.items.save(items.map(item => this.items.create({ configurationId, ...item })));

    const result = await this.configurations.findOneOrFail({
      where: { id: configurationId },
      relations: configurationRelations,
    });
    const response = this.toResponse(result);
    this.publishChanges(ownerId);
    return response;
  }

  private publishChanges(ownerId: string) {
    this.events.publish('configurations', ownerId);
    this.events.publish('administration');
  }

  private toResponse(row: Configuration) {
    const summary = summarizeConfiguration(row);
    const { components } = summary;
    const compatibility = this.compatibility.checkLoaded(components.map((component) => component.id), components);
    return {
      id: row.id,
      name: row.name,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      ...summary,
      compatibilityStatus: compatibility.status,
      compatibilityErrorCount: compatibility.findings.filter((finding) => finding.level === 'error').length,
    };
  }

  private aggregateItems(componentIds: string[]) {
    const items = new Map<string, Pick<ConfigurationItem, 'componentId' | 'position' | 'quantity'>>();
    componentIds.forEach((componentId, position) => {
      const item = items.get(componentId);
      if (item) item.quantity += 1;
      else items.set(componentId, { componentId, position, quantity: 1 });
    });
    return [...items.values()];
  }
}
