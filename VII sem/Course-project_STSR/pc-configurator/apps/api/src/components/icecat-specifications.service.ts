import { ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Component } from './entities/component.entity';
import { ComponentSpecificationsService } from './component-specifications.service';

type Progress = { running: boolean; processed: number; total: number; updated: number; skipped: number; failed: number; notFound: number; noPartNumber: number; unchanged: number; lastMessage: string };
const emptyProgress = (): Progress => ({ running: false, processed: 0, total: 0, updated: 0, skipped: 0, failed: 0, notFound: 0, noPartNumber: 0, unchanged: 0, lastMessage: '' });

/** Adds only absent Icecat properties, keeping catalogue and OpenDB values authoritative. */
@Injectable()
export class IcecatSpecificationsService {
  private progress = emptyProgress();
  private cancelRequested = false;
  private readonly logger = new Logger(IcecatSpecificationsService.name);

  constructor(
    @InjectRepository(Component) private readonly components: Repository<Component>,
    private readonly componentSpecifications: ComponentSpecificationsService,
    private readonly config: ConfigService,
  ) {}

  async enrichSpecifications() {
    if (this.progress.running) throw new ConflictException('Дополнение характеристик Icecat уже запущено.');
    this.cancelRequested = false;
    const username = this.config.get<string>('ICECAT_USERNAME');
    const password = this.config.get<string>('ICECAT_PASSWORD');
    if (!username || !password) throw new ServiceUnavailableException('Укажите ICECAT_USERNAME и ICECAT_PASSWORD в .env и перезапустите приложение.');

    const items = (await this.components.find())
      .filter((item) => Boolean(this.partNumber(item)));
    this.progress = { ...emptyProgress(), running: true, total: items.length };
    try {
      for (const item of items) {
        if (this.cancelRequested) break;
        try { await this.enrichItem(item, username, password); }
        catch (error) {
          this.progress.failed += 1;
          this.progress.lastMessage = `${item.model}: ${this.errorText(error)}`;
          this.logger.warn(this.progress.lastMessage);
        } finally { this.progress.processed += 1; }
        await this.pause(75);
      }
      return { ...this.progress, running: false, source: 'Open Icecat' };
    } finally { this.progress.running = false; }
  }

  getProgress() { return this.progress; }
  cancel() { this.cancelRequested = true; }

  private async enrichItem(item: Component, username: string, password: string) {
    const partNumber = this.partNumber(item);
    if (!partNumber) {
      this.progress.skipped += 1;
      this.progress.noPartNumber += 1;
      return;
    }
    const xml = await this.productXml(partNumber, item.manufacturer, username, password);
    if (!xml) {
      this.progress.skipped += 1;
      this.progress.notFound += 1;
      return;
    }
    const incoming = this.features(xml);
    if (!Object.keys(incoming).length) {
      this.progress.skipped += 1;
      this.progress.notFound += 1;
      return;
    }
    let changed = false;
    await this.componentSpecifications.saveComponent({ id: item.id }, previous => {
      const merged = this.mergeMissing(previous, incoming);
      changed = Object.keys(merged).some(key => merged[key] !== previous[key]);
      return merged;
    }, 'Open Icecat', 'import');
    if (!changed) {
      this.progress.skipped += 1;
      this.progress.unchanged += 1;
      return;
    }
    this.progress.updated += 1;
    this.progress.lastMessage = `${item.model}: добавлено характеристик Icecat`;
  }

  private async productXml(partNumber: string, manufacturer: string, username: string, password: string): Promise<string | null> {
    const url = new URL('https://data.icecat.biz/xml_s3/xml_server3.cgi');
    url.search = new URLSearchParams({ prod_id: partNumber, vendor: manufacturer, lang: 'EN', output: 'productxml' }).toString();
    const response = await fetch(url, { headers: { Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`, Accept: 'application/xml' }, signal: AbortSignal.timeout(15000) });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Icecat вернул HTTP ${response.status}`);
    const xml = await response.text();
    const product = xml.match(/<Product\b[^>]*>/i)?.[0];
    const error = product ? this.attribute(product, 'ErrorMessage') : 'ответ без товара';
    if (error || (this.attribute(product ?? '', 'Code') ?? '').startsWith('-')) {
      if (/not present|not found/i.test(error ?? '')) return null;
      throw new Error(`Icecat: ${error ?? 'ошибка данных товара'}`);
    }
    return xml;
  }

  private features(xml: string): Record<string, string> {
    const result: Record<string, string> = {};
    for (const tag of xml.match(/<Feature\b[^>]*>/gi) ?? []) {
      const name = this.attribute(tag, 'Name')?.trim();
      const value = this.attribute(tag, 'Presentation_Value') ?? this.attribute(tag, 'LocalValue') ?? this.attribute(tag, 'Value');
      if (!name || !value?.trim()) continue;
      const key = name.toLowerCase().replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '');
      if (key && !result[key]) result[key] = value.trim();
    }
    return result;
  }

  private partNumber(item: Component): string | null {
    return item.manufacturerPartNumber?.trim() || null;
  }
  private mergeMissing(existing: Record<string, unknown>, incoming: Record<string, unknown>): Record<string, unknown> {
    const result = { ...existing };
    for (const [key, value] of Object.entries(incoming)) if (result[key] == null || result[key] === '') result[key] = value;
    return result;
  }
  private attribute(tag: string, name: string): string | null {
    const value = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1];
    return value ? value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>') : null;
  }
  private pause(ms: number) { return new Promise<void>((resolve) => setTimeout(resolve, ms)); }
  private errorText(error: unknown) { return error instanceof Error ? error.message : String(error); }
}
