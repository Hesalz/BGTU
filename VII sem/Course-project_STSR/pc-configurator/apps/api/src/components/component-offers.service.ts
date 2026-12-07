import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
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

  async replace(componentId: string, values: OfferInput[]) {
    await this.offers.delete({ componentId });
    const rows = await Promise.all(values
      .filter((offer) => offer.shop.trim() && Number.isFinite(offer.price) && offer.price > 0)
      .map(async (offer) => this.offers.create({ componentId, sellerId: await this.sellerId(offer.shop), price: offer.price, url: offer.url?.trim() || null, sourceName: offer.sourceName?.trim() || null })));
    if (rows.length) await this.offers.save(rows);
  }

  async replaceSource(componentId: string, sourceName: string, values: OfferInput[]) {
    await this.offers.delete({ componentId, sourceName });
    const rows = await Promise.all(values
      .filter((offer) => offer.shop.trim() && Number.isFinite(offer.price) && offer.price > 0)
      .map(async (offer) => this.offers.create({ componentId, sellerId: await this.sellerId(offer.shop), price: offer.price, url: offer.url?.trim() || null, sourceName })));
    if (rows.length) await this.offers.save(rows);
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
