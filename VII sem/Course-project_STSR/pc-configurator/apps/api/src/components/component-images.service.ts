import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ComponentImage } from './entities/component-image.entity';
import { imageKey, mergeImageUrls } from './component-images';

export type ComponentImageInput = { url: string; previewUrl?: string | null };

@Injectable()
export class ComponentImagesService {
  constructor(@InjectRepository(ComponentImage) private readonly images: Repository<ComponentImage>) {}

  /** Replaces one component's ordered gallery. */
  async replace(componentId: string, values: ComponentImageInput[]) {
    const byUrl = new Map<string, ComponentImageInput>();
    for (const value of values) {
      const [url] = mergeImageUrls([value.url]);
      if (!url || byUrl.has(imageKey(url))) continue;
      const [previewUrl] = mergeImageUrls([value.previewUrl ?? url]);
      byUrl.set(imageKey(url), { url, previewUrl: previewUrl ?? url });
    }

    await this.images.delete({ componentId });
    const rows = [...byUrl.values()].slice(0, 12).map((image, position) => this.images.create({
      componentId,
      position,
      url: image.url,
      previewUrl: image.previewUrl ?? image.url,
    }));
    if (rows.length) await this.images.save(rows);
  }
}
