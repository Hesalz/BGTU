import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { CompatibilityService } from './compatibility.service';
import { Component } from './entities/component.entity';

/** Finds replacements by simulating every candidate in the current build. */
@Injectable()
export class ReplacementRecommendationService {
  constructor(
    @InjectRepository(Component) private readonly components: Repository<Component>,
    private readonly compatibility: CompatibilityService,
  ) {}

  async recommend(componentIds: string[], targetComponentId: string, rule?: string) {
    const uniqueIds = [...new Set(componentIds)];
    const selected = await this.components.find({
      where: { id: In(uniqueIds) },
      relations: { categoryEntity: true, specificationEntries: true, offers: true },
      relationLoadStrategy: 'query',
    });
    const target = selected.find((item) => item.id === targetComponentId);
    if (!target) throw new BadRequestException('Компонент для замены отсутствует в текущей сборке.');
    if (!target.categoryId) throw new BadRequestException('У заменяемого компонента не указана категория.');

    const targetPrice = this.price(target);
    if (!targetPrice) return { targetComponentId, candidates: [], message: 'У заменяемого компонента не указана цена, поэтому нельзя подобрать близкий по цене вариант.' };

    const lowerPrice = targetPrice * 0.85;
    const upperPrice = targetPrice * 1.15;
    const lowestOfferPrice = '(SELECT MIN(offer.price) FROM component_offers offer WHERE offer.component_id = candidate.id)';
    const cpu = selected.find((item) => item.categoryEntity?.slug === 'cpu');
    const board = selected.find((item) => item.categoryEntity?.slug === 'motherboard');
    // Socket is a hard requirement. Apply it in SQL before limiting the pool,
    // otherwise rare platforms (such as AM1) can be hidden by closer prices.
    const requiredSocket = rule === 'cpu-motherboard'
      ? this.specification(target.categoryEntity?.slug === 'cpu' ? board : cpu, 'socket')
      : undefined;
    const candidateQuery = (limitToPriceRange: boolean) => {
      const query = this.components.createQueryBuilder('candidate')
        .select('candidate.id', 'id')
        .where('candidate.category_id = :categoryId', { categoryId: target.categoryId })
        .andWhere('candidate.is_archived = :archived', { archived: false })
        .andWhere(`${lowestOfferPrice} IS NOT NULL`)
        .take(300);
      if (requiredSocket) {
        query.andWhere(`EXISTS (SELECT 1 FROM component_specifications socket_spec WHERE socket_spec.component_id = candidate.id AND socket_spec.[key] IN (:...socketKeys) AND (CASE WHEN ISJSON(socket_spec.value_json) = 1 THEN JSON_VALUE(socket_spec.value_json, '$') ELSE socket_spec.value_json END) LIKE :socketValue)`, {
          socketKeys: ['socket', 'Сокет', 'Сокет процессора'], socketValue: `%${requiredSocket}%`,
        });
      }
      if (limitToPriceRange) query.andWhere(`${lowestOfferPrice} BETWEEN :lowerPrice AND :upperPrice`, { lowerPrice, upperPrice });
      else query.orderBy(`ABS(${lowestOfferPrice} - :targetPrice)`, 'ASC').setParameter('targetPrice', targetPrice);
      return query.getRawMany<{ id: string }>();
    };

    let priceMatch: 'within-range' | 'nearest' = 'within-range';
    let candidateRows = await candidateQuery(true);
    if (!candidateRows.length) {
      priceMatch = 'nearest';
      candidateRows = await candidateQuery(false);
    }
    const targetScore = this.quality(target);
    const replacementIds = componentIds.map((id) => id === target.id ? '__replacement__' : id);
    const selectedWithoutTarget = selected.filter((item) => item.id !== target.id);
    const baselineErrors = this.compatibility.checkLoaded(componentIds, selected).findings
      .filter((finding) => finding.level === 'error');
    const rank = async (rows: Array<{ id: string }>, nearest: boolean) => {
      const candidateIds = rows.map((row) => row.id).filter((id) => id !== target.id);
      if (!candidateIds.length) return [];
      const candidates = await this.components.find({
        where: { id: In(candidateIds) },
        // Only the fields used by compatibility and ranking are needed here.
        // Images and seller details are loaded for the final five below.
        relations: { categoryEntity: true, specificationEntries: true, offers: true },
        relationLoadStrategy: 'query',
      });
      return candidates
        .map((candidate) => {
        const price = this.price(candidate);
        if (price == null) return null;
        const simulated = this.compatibility.checkLoaded(
          replacementIds.map((id) => id === '__replacement__' ? candidate.id : id),
          [...selectedWithoutTarget, candidate],
        );
        const resolvesRule = !rule || !simulated.findings.some((finding) => finding.level === 'error' && this.sameRule(finding.rule, rule));
        const introducesNewError = simulated.findings.some((finding) => finding.level === 'error'
          && !baselineErrors.some((baseline) => this.sameRule(finding.rule, baseline.rule)));
        return resolvesRule && !introducesNewError ? { item: candidate, price, quality: this.quality(candidate) } : null;
        })
        .filter((item): item is { item: Component; price: number; quality: number } => Boolean(item))
        .sort((left, right) => nearest
        ? Math.abs(left.price - targetPrice) - Math.abs(right.price - targetPrice) || right.quality - left.quality
        : right.quality - left.quality || Math.abs(left.price - targetPrice) - Math.abs(right.price - targetPrice))
        .slice(0, 5);
    };
    let ranked = await rank(candidateRows, priceMatch === 'nearest');
    if (!ranked.length && priceMatch === 'within-range') {
      priceMatch = 'nearest';
      candidateRows = await candidateQuery(false);
      ranked = await rank(candidateRows, true);
    }
    const detailedCandidates = ranked.length ? await this.components.find({
      where: { id: In(ranked.map(({ item }) => item.id)) },
      relations: { categoryEntity: true, specificationEntries: true, offers: { seller: true }, images: true },
      relationLoadStrategy: 'query',
    }) : [];
    const detailedById = new Map(detailedCandidates.map((item) => [item.id, item]));

    return {
      targetComponentId,
      candidates: ranked.map(({ item, price, quality }) => ({
        component: (detailedById.get(item.id) ?? item).toJSON(),
        improvement: quality > targetScore ? 'better' : quality === targetScore ? 'equal' : 'compatible',
        priceDifferencePercent: Math.round(((price - targetPrice) / targetPrice) * 100),
      })),
      priceMatch,
      message: ranked.length && priceMatch === 'nearest'
        ? 'В диапазоне ±15% вариантов нет. Показаны ближайшие по цене совместимые товары.'
        : ranked.length ? null
          : requiredSocket && !candidateRows.length
            ? `В каталоге нет ${target.categoryEntity?.slug === 'motherboard' ? 'материнских плат' : 'компонентов'} с сокетом ${requiredSocket}. Попробуйте заменить второй компонент пары.`
            : 'Совместимых вариантов для устранения этого конфликта не найдено.',
    };
  }

  private sameRule(actual: string, requested: string) {
    if (actual === requested) return true;
    return ['ram-form-factor-', 'storage-pcie-'].some((prefix) => actual.startsWith(prefix) && requested.startsWith(prefix));
  }
  private price(item: Component): number | null {
    const values = (item.offers ?? []).map((offer) => Number(offer.price)).filter((value) => Number.isFinite(value) && value > 0);
    return values.length ? Math.min(...values) : null;
  }
  private specification(item: Component | undefined, ...keys: string[]) {
    if (!item) return undefined;
    const requested = keys.map((key) => this.key(key));
    for (const entry of item.specificationEntries ?? []) {
      if (!requested.includes(this.key(entry.key))) continue;
      try {
        const value: unknown = JSON.parse(entry.valueJson);
        if (typeof value === 'string' || typeof value === 'number') return String(value);
      } catch { return entry.valueJson; }
    }
    return undefined;
  }
  private quality(item: Component) {
    const specs: Record<string, string> = {};
    item.specificationEntries?.forEach((entry) => {
      let raw: unknown = entry.valueJson;
      try { raw = JSON.parse(entry.valueJson); } catch { /* Legacy plain value. */ }
      if (typeof raw === 'string' || typeof raw === 'number') specs[this.key(entry.key)] = String(raw);
    });
    const value = (...keys: string[]) => keys.map((key) => specs[this.key(key)]).find(Boolean);
    const number = (raw?: string) => Number(raw?.replace(',', '.').match(/\d+(?:\.\d+)?/)?.[0] ?? 0);
    switch (item.categoryEntity?.slug) {
      case 'cpu': return number(value('cores', 'cpu_cores', 'Количество ядер')) * 10000 + number(value('threads', 'cpu_threads', 'Потоки')) * 500 + number(value('max_frequency', 'boost_clock', 'frequency')) * 10;
      case 'motherboard': return number(value('memory_slots', 'ram_slots', 'dimm_slots')) * 10000 + number(value('max_memory', 'maximum_memory')) * 10 + number(value('pcie_x16_slots', 'pci_express_x16_slots')) * 1000;
      case 'gpu': return number(value('memory_capacity', 'memory_size', 'Объём памяти')) * 1000 + number(value('stream_processors', 'shader_units', 'Потоковые процессоры')) + number(value('boost_clock', 'max_gpu_clock'));
      case 'ram': return number(value('capacity', 'memory_capacity', 'size')) * 100 + number(value('frequency', 'speed'));
      case 'psu': return number(value('wattage', 'power'));
      case 'storage': return number(value('capacity', 'storage_capacity', 'size')) * 100 + number(value('read_speed', 'sequential_read'));
      case 'cooling': return number(value('cooling_capacity', 'max_tdp', 'tdp')) * 100 + number(value('max_airflow', 'airflow'));
      default: return 0;
    }
  }
  private key(value: string) { return value.toLowerCase().replace(/([a-z])([A-Z])/g, '$1_$2').replace(/[\s-]+/g, '_'); }
}
