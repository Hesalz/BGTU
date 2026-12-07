import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ComponentSpecification } from './entities/component-specification.entity';

@Injectable()
export class ComponentSpecificationsService {
  constructor(@InjectRepository(ComponentSpecification) private readonly specifications: Repository<ComponentSpecification>) {}

  async replace(componentId: string, values: Record<string, unknown>, sourceName: string | null) {
    await this.specifications.delete({ componentId });
    const entries = Object.entries(values)
      .filter(([key, value]) => Boolean(key.trim()) && value !== undefined && value !== null && value !== '')
      .map(([key, value]) => this.specifications.create({ componentId, key: key.trim(), valueJson: JSON.stringify(value), sourceName }));
    if (entries.length) await this.specifications.save(entries);
  }

  async object(componentId: string): Promise<Record<string, unknown>> {
    const entries = await this.specifications.find({ where: { componentId } });
    const result: Record<string, unknown> = {};
    for (const entry of entries) {
      try { result[entry.key] = JSON.parse(entry.valueJson); }
      catch { result[entry.key] = entry.valueJson; }
    }
    return result;
  }
}
