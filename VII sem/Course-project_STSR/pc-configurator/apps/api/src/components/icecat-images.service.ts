import { ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Component } from './entities/component.entity';
import { imageKey, mergeImageUrls } from './component-images';
import { ComponentImagesService } from './component-images.service';

type IcecatPicture = { main: boolean; order: number; full: string | null; preview: string | null; type: string };

const emptyProgress = () => ({
  running: false, processed: 0, total: 0, updated: 0, skipped: 0, failed: 0,
  imagesFound: 0, addedImages: 0, updatedIcecat: 0, updatedOnliner: 0,
  notFound: 0, accessDenied: 0, noPartNumber: 0, noImages: 0, unchanged: 0,
  lastMessage: '',
});

@Injectable()
export class IcecatImagesService {
  private progress = emptyProgress();
  private cancelRequested = false;
  private readonly logger = new Logger(IcecatImagesService.name);

  constructor(
    @InjectRepository(Component) private readonly components: Repository<Component>,
    private readonly config: ConfigService,
    private readonly componentImages: ComponentImagesService,
  ) {}

  async enrichImages() {
    if (this.progress.running) throw new ConflictException('Обновление изображений уже запущено.');
    this.cancelRequested = false;
    const username = this.config.get<string>('ICECAT_USERNAME');
    const password = this.config.get<string>('ICECAT_PASSWORD');
    if (!username || !password) {
      throw new ServiceUnavailableException('Укажите ICECAT_USERNAME и ICECAT_PASSWORD в .env и перезапустите приложение.');
    }

    this.progress = { ...emptyProgress(), running: true };
    try {
      // Onliner now loads a complete gallery while importing the catalogue.
      // Icecat is deliberately a fallback and must never replace or extend a
      // card that already has even one usable picture.
      const items = (await this.components.find({ where: { isArchived: false }, relations: { images: true } }))
        .filter((item) => !item.images.length);
      this.progress.total = items.length;
      for (const item of items) {
        if (this.cancelRequested) break;
        try {
          await this.enrichItem(item, username, password);
        } catch (error) {
          this.progress.failed += 1;
          this.progress.lastMessage = `${item.model}: ${this.errorText(error)}`;
          this.logger.warn(this.progress.lastMessage);
        } finally {
          this.progress.processed += 1;
        }
        await this.pause(75);
      }
      return { ...this.progress, running: false, source: 'Open Icecat', cancelled: this.cancelRequested };
    } finally {
      this.progress.running = false;
    }
  }

  private async enrichItem(item: Component, username: string, password: string): Promise<void> {
    const partNumber = this.partNumber(item);
    let reason: 'notFound' | 'accessDenied' | 'noPartNumber' | 'noImages' = partNumber ? 'noImages' : 'noPartNumber';
    let sourceError: unknown;
    let icecatPictures: Array<{ full: string; preview: string }> = [];
    if (partNumber) {
      try {
        const url = new URL('https://data.icecat.biz/xml_s3/xml_server3.cgi');
        url.search = new URLSearchParams({ prod_id: partNumber, vendor: item.manufacturer, lang: 'EN', output: 'productxml' }).toString();
        const response = await fetch(url, {
          headers: { Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`, Accept: 'application/xml' },
          signal: AbortSignal.timeout(15000),
        });
        if (response.status === 404) reason = 'notFound';
        else if (!response.ok) throw new Error(`Icecat вернул HTTP ${response.status}`);
        else {
          const xml = await response.text();
          const productTag = xml.match(/<Product\b[^>]*>/i)?.[0];
          if (!productTag) throw new Error('Icecat вернул ответ без данных товара');
          const error = this.attribute(productTag, 'ErrorMessage');
          if (error || (this.attribute(productTag, 'Code') ?? '').startsWith('-')) {
            if (/not present|not found/i.test(error ?? '')) reason = 'notFound';
            else if (/not allowed|access|subscription|permission/i.test(error ?? '')) reason = 'accessDenied';
            else throw new Error(`Icecat: ${error ?? 'ошибка данных товара'}`);
          } else {
            icecatPictures = this.readPictures(xml)
              .filter((picture): picture is IcecatPicture & { full: string } => Boolean(picture.full))
              .map((picture) => ({ full: picture.full, preview: picture.preview ?? picture.full }));
          }
        }
      } catch (error) { sourceError = error; }
    }

    const pictures = icecatPictures;
    if (!pictures.length) {
      if (sourceError) throw sourceError;
      this.progress.skipped += 1;
      this.progress[reason] += 1;
      const messages = {
        notFound: 'товар не найден в Icecat', accessDenied: 'фото недоступны по подписке Open Icecat',
        noPartNumber: 'нет артикула производителя', noImages: 'Icecat не содержит изображений',
      };
      this.progress.lastMessage = `${item.model}: ${messages[reason]}`;
      return;
    }

    const existing = mergeImageUrls(item.images.map((image) => image.url));
    const existingPreviews = mergeImageUrls(item.images.map((image) => image.previewUrl ?? image.url));
    const full = mergeImageUrls(pictures.map((picture) => picture.full));
    const previewByFull = new Map(pictures.map((picture) => [imageKey(picture.full), picture.preview]));
    existing.forEach((url, index) => {
      if (!previewByFull.has(imageKey(url))) previewByFull.set(imageKey(url), existingPreviews[index] ?? url);
    });
    const previews = full.map((url) => previewByFull.get(imageKey(url)) ?? url);
    const imageSource = 'Open Icecat';
    this.progress.imagesFound += mergeImageUrls(pictures.map((picture) => picture.full)).length;
    const currentImages = [...(item.images ?? [])].sort((left, right) => left.position - right.position);
    if (currentImages.length === full.length && currentImages.every((image, index) => image.url === full[index] && (image.previewUrl ?? image.url) === previews[index]) && item.imageSource === imageSource) {
      this.progress.skipped += 1;
      this.progress.unchanged += 1;
      this.progress.lastMessage = `${item.model}: галерея уже актуальна (${full.length} фото)`;
      return;
    }
    const previousKeys = new Set(existing.map(imageKey));
    // Update only image fields; a parallel edit to prices/specs must survive.
    await this.componentImages.replace(item.id, full.map((url, index) => ({ url, previewUrl: previews[index] ?? url })));
    await this.components.update(item.id, { imageSource });
    this.progress.updated += 1;
    this.progress.addedImages += full.filter((url) => !previousKeys.has(imageKey(url))).length;
    this.progress.updatedIcecat += 1;
    this.progress.lastMessage = `${item.model}: сохранено ${full.length} фото`;
  }

  getProgress() { return this.progress; }
  cancel() { this.cancelRequested = true; }

  /** Reads the actual ProductGallery/ProductPicture structure documented by Icecat. */
  private readPictures(xml: string): IcecatPicture[] {
    const pictures: IcecatPicture[] = [];
    const productPictures = xml.match(/<ProductPicture\b[^>]*>/gi) ?? [];

    for (const tag of productPictures) {
      const type = this.attribute(tag, 'Type') ?? '';
      // Feature logos and the fallback brand logo are not product views.
      if (/featurelogo/i.test(type)) continue;
      const orderValue = Number(this.attribute(tag, 'No') ?? 9999);
      if (orderValue === 999) continue;
      const full = this.imageUrl(
        this.attribute(tag, 'Pic') ??
        this.attribute(tag, 'Original') ??
        this.attribute(tag, 'HighPic') ??
        this.attribute(tag, 'Pic500x500') ??
        this.attribute(tag, 'LowPic'),
      );
      const preview = this.imageUrl(
        this.attribute(tag, 'Pic500x500') ??
        this.attribute(tag, 'LowPic') ??
        this.attribute(tag, 'ThumbPic') ??
        this.attribute(tag, 'Pic') ??
        this.attribute(tag, 'HighPic'),
      );
      if (!full && !preview) continue;
      pictures.push({
        main: this.attribute(tag, 'IsMain')?.toUpperCase() === 'Y',
        order: Number.isFinite(orderValue) ? orderValue : 9999,
        full: full ?? preview,
        preview: preview ?? full,
        type,
      });
    }

    // Product-level picture attributes are a safe fallback for XML variants
    // that do not include ProductGallery.
    if (!pictures.length) {
      const productTag = xml.match(/<Product\b[^>]*>/i)?.[0];
      if (productTag) {
        const full = this.imageUrl(this.attribute(productTag, 'HighPic') ?? this.attribute(productTag, 'Pic'));
        const preview = this.imageUrl(this.attribute(productTag, 'Pic500x500') ?? this.attribute(productTag, 'LowPic') ?? full);
        if (full || preview) pictures.push({ main: true, order: 1, full: full ?? preview, preview: preview ?? full, type: 'Product' });
      }
    }

    pictures.sort((a, b) => Number(b.main) - Number(a.main) || a.order - b.order);
    const seen = new Set<string>();
    return pictures.filter((picture) => {
      const key = picture.full ?? picture.preview ?? '';
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private attribute(tag: string, name: string): string | null {
    // Double escaping is required: this RegExp is built from a JS string.
    const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
    return match?.[1] ? this.decodeXml(match[1]) : null;
  }

  private imageUrl(value: string | null): string | null {
    if (!value) return null;
    const decoded = this.decodeXml(value.trim());
    const normalized = decoded.startsWith('//') ? `https:${decoded}` : decoded;
    return /^https?:\/\//i.test(normalized) ? normalized : null;
  }

  private decodeXml(value: string): string {
    return value
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
  }

  private partNumber(item: Component): string | null {
    return item.manufacturerPartNumber?.trim() || null;
  }

  private pause(ms: number) { return new Promise<void>((resolve) => setTimeout(resolve, ms)); }
  private errorText(error: unknown) { return error instanceof Error ? error.message : String(error); }
}
