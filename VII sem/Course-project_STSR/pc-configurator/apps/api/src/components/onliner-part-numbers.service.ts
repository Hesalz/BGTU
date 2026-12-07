import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Component } from './entities/component.entity';
import { OnlinerImagesService } from './onliner-images.service';

@Injectable()
export class OnlinerPartNumbersService {
  private static readonly REQUEST_INTERVAL_MS = 2500;
  private static readonly MAX_CONSECUTIVE_FAILURES = 3;
  private progress = { running: false, processed: 0, total: 0, updated: 0, skipped: 0, failed: 0, notFound: 0, lastMessage: '' };
  private cancelRequested = false;
  private readonly logger = new Logger(OnlinerPartNumbersService.name);
  constructor(@InjectRepository(Component) private readonly components: Repository<Component>, private readonly onliner: OnlinerImagesService) {}

  async enrich() {
    this.cancelRequested = false;
    const items = (await this.components.find({ where: { isArchived: false }, relations: { offers: true } }))
      .filter((item) => item.sourceName === 'Каталог Onliner')
      .map((item) => ({ item, url: item.offers.find((offer) => offer.sourceName === 'Каталог Onliner')?.url ?? null }))
      .filter(({ item, url }) => (!item.manufacturerPartNumber?.trim() || this.isOnlinerProductCode(item.manufacturerPartNumber)) && Boolean(url));
    this.progress = { running: true, processed: 0, total: items.length, updated: 0, skipped: 0, failed: 0, notFound: 0, lastMessage: '' };
    try {
      let consecutiveFailures = 0;
      for (const { item, url } of items) {
        if (this.cancelRequested) break;
        try {
          const partNumber = (await this.onliner.details(url!)).manufacturerPartNumber;
          if (!partNumber) { this.progress.skipped += 1; this.progress.notFound += 1; }
          else { await this.components.update(item.id, { manufacturerPartNumber: partNumber }); this.progress.updated += 1; }
          consecutiveFailures = 0;
        } catch (error) {
          this.progress.failed += 1;
          this.progress.lastMessage = `${item.model}: ${error instanceof Error ? error.message : String(error)}`;
          this.logger.warn(this.progress.lastMessage);
          consecutiveFailures += 1;
        } finally { this.progress.processed += 1; }
        if (consecutiveFailures >= OnlinerPartNumbersService.MAX_CONSECUTIVE_FAILURES) {
          this.progress.lastMessage = 'Onliner временно недоступен или ограничил запросы. Поиск артикулов остановлен, чтобы не усиливать блокировку.';
          this.logger.warn(this.progress.lastMessage);
          break;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, OnlinerPartNumbersService.REQUEST_INTERVAL_MS));
      }
      return { ...this.progress, running: false, source: 'Каталог Onliner' };
    } finally { this.progress.running = false; }
  }
  getProgress() { return this.progress; }
  cancel() { this.cancelRequested = true; }
  private isOnlinerProductCode(value: string | null): boolean { return /^\d{7,8}$/.test(value?.trim() ?? ''); }
}
