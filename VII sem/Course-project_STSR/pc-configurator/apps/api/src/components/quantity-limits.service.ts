import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Component } from './entities/component.entity';

type Capacity = { slots: number; drives: number };

function specNumber(item: Component, key: string): number {
  const entry = item.specificationEntries?.find(row => row.key === key);
  return Number(entry?.valueJson) || 0;
}

@Injectable()
export class QuantityLimitsService {
  constructor(@InjectRepository(Component) private readonly components: Repository<Component>) {}

  async limits(componentIds: string[], candidateIds: string[]) {
    const ids = [...new Set([...componentIds, ...candidateIds])];
    if (!ids.length) return {};
    const items = await this.components.find({
      where: { id: In(ids) },
      relations: { categoryEntity: true, specificationEntries: true }, relationLoadStrategy: 'query',
    });
    const limits = await this.calculate(componentIds, items);
    return Object.fromEntries(ids.map(id => [id, limits[id.toLowerCase()] ?? 0]));
  }

  async validate(componentIds: string[], items: Component[]) {
    const message = await this.excess(componentIds, items);
    if (message) throw new BadRequestException(message);
  }

  async excess(componentIds: string[], items: Component[]) {
    const candidates = items.filter(item => ['ram', 'storage'].includes(item.categoryEntity?.slug ?? ''));
    if (!candidates.length) return;
    const limits = await this.calculate(componentIds, items);
    for (const item of candidates) {
      const key = item.id.toLowerCase();
      if (componentIds.filter(id => id.toLowerCase() === key).length > limits[key]) {
        const reason = item.categoryEntity?.slug === 'ram'
          ? 'Общее количество модулей ограничено максимальным числом слотов памяти у плат в каталоге.'
          : 'Проверьте общее количество разъёмов M.2 и SATA на плате.';
        return limits[key] === 0
          ? `В этой сборке нет подходящего места для «${item.model}». ${reason}`
          : `Для «${item.model}» в этой сборке доступно до ${limits[key]} шт. ${reason}`;
      }
    }
  }

  private async calculate(componentIds: string[], items: Component[]) {
    const counts = new Map<string, number>();
    for (const id of componentIds) {
      const key = id.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const selectedBoards = items.filter(item => item.categoryEntity?.slug === 'motherboard' && counts.has(item.id.toLowerCase()));
    const board = selectedBoards[0];
    // The selected board's RAM slots are a compatibility limit, not the add-button limit.
    const catalog = !board || items.some(item => item.categoryEntity?.slug === 'ram')
      ? await this.catalogCapacity() : undefined;
    const capacity: Capacity = {
      slots: catalog?.slots ?? 0,
      drives: board ? specNumber(board, 'm_2_slots') + specNumber(board, 'sata_ports') : catalog?.drives ?? 0,
    };

    // Only physical counts limit selection. CompatibilityService checks interfaces and case bays.
    const used: Capacity = { slots: 0, drives: 0 };
    const parts: { id: string; resource: keyof Capacity; perCopy: number; count: number }[] = [];
    for (const item of items) {
      const category = item.categoryEntity?.slug;
      if (category !== 'ram' && category !== 'storage') continue;
      const id = item.id.toLowerCase();
      const resource = category === 'ram' ? 'slots' : 'drives';
      const perCopy = category === 'ram' ? specNumber(item, 'module_count') : 1;
      const count = counts.get(id) ?? 0;
      used[resource] += count * perCopy;
      parts.push({ id, resource, perCopy, count });
    }
    const result: Record<string, number> = {};
    for (const { id, resource, perCopy, count } of parts) {
      // Maximum selectable quantity for this model, including its current copies.
      const remaining = capacity[resource] - used[resource];
      result[id] = perCopy > 0 && selectedBoards.length <= 1
        ? Math.max(0, count + Math.floor(remaining / perCopy)) : 0;
    }
    return result;
  }

  private async catalogCapacity(): Promise<Capacity> {
    // Sum connectors per board before taking the catalog maximum.
    const [capacity] = await this.components.query(`
      SELECT COALESCE(MAX(slots), 0) slots, COALESCE(MAX(m2 + sata), 0) drives
      FROM (
        SELECT
          MAX(CASE WHEN s.[key]='memory_slots' THEN TRY_CONVERT(int,s.value_json) END) slots,
          MAX(CASE WHEN s.[key]='m_2_slots' THEN TRY_CONVERT(int,s.value_json) END) m2,
          MAX(CASE WHEN s.[key]='sata_ports' THEN TRY_CONVERT(int,s.value_json) END) sata
        FROM components c JOIN component_categories cat ON cat.id=c.category_id
        JOIN component_specifications s ON s.component_id=c.id AND s.requirement_id IS NOT NULL
        WHERE cat.slug='motherboard'
          AND s.[key] IN ('memory_slots','m_2_slots','sata_ports')
        GROUP BY c.id
      ) boards
    `);
    return capacity;
  }
}
