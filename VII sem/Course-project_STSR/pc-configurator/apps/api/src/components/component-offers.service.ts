import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Component } from './entities/component.entity';
import { ComponentOffer } from './entities/component-offer.entity';
import { ComponentSeller } from './entities/component-seller.entity';

export type OfferInput = { shop: string; price: number; url?: string | null; sourceName?: string | null };

@Injectable()
export class ComponentOffersService {
  private readonly sellerIds = new Map<string, Promise<string>>();
  constructor(
    @InjectRepository(ComponentOffer) private readonly offers: Repository<ComponentOffer>,
    @InjectRepository(ComponentSeller) private readonly sellers: Repository<ComponentSeller>,
  ) {}

  async replaceSource(componentId: string, sourceName: string, values: OfferInput[]) {
    const rows = await Promise.all(values
      .filter((offer) => offer.shop.trim() && Number.isFinite(offer.price) && offer.price > 0)
      .map(async (offer) => this.offers.create({ componentId, sellerId: await this.sellerId(offer.shop), price: offer.price, url: offer.url?.trim() || null, sourceName })));
    await this.offers.manager.transaction(async manager => {
      await manager.findOneOrFail(Component, { where: { id: componentId }, select: { id: true }, lock: { mode: 'pessimistic_write' } });
      await manager.delete(ComponentOffer, { componentId, sourceName });
      if (rows.length) await manager.save(ComponentOffer, rows);
      const price = await manager.minimum(ComponentOffer, 'price', { componentId });
      await manager.update(Component, componentId, { price });
    });
  }

  private async sellerId(name: string) {
    const normalized = name.trim().slice(0, 160);
    const cached = this.sellerIds.get(normalized);
    if (cached) return cached;
    const resolving = this.resolveSellerId(normalized);
    this.sellerIds.set(normalized, resolving);
    try { return await resolving; }
    catch (error) {
      this.sellerIds.delete(normalized);
      throw error;
    }
  }

  private async resolveSellerId(normalized: string) {
    const existing = await this.sellers.findOne({ where: { name: normalized } });
    return existing?.id ?? (await this.sellers.save(this.sellers.create({ name: normalized }))).id;
  }
}
