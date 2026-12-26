import { parseWattage, specificationValues } from '../specification-values';
import {
  Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, OneToMany,
  PrimaryGeneratedColumn, UpdateDateColumn,
} from 'typeorm';
import { Category } from './category.entity';
import { ComponentSpecification } from './component-specification.entity';
import { ComponentOffer } from './component-offer.entity';
import { ComponentImage } from './component-image.entity';

@Entity({ name: 'components' })
export class Component {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'category_id', type: 'uniqueidentifier', nullable: true })
  categoryId: string | null;

  @ManyToOne(() => Category, (category) => category.components, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'category_id' })
  categoryEntity: Category | null;

  @Column({ type: 'nvarchar', length: 120 })
  manufacturer: string;

  @Column({ type: 'nvarchar', length: 180 })
  model: string;

  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  price: number | null;

  @Column({ type: 'nvarchar', length: 'MAX', nullable: true })
  description: string | null;

  @OneToMany(() => ComponentSpecification, (specification) => specification.component)
  specificationEntries: ComponentSpecification[];

  @OneToMany(() => ComponentOffer, (offer) => offer.component)
  offers: ComponentOffer[];

  @OneToMany(() => ComponentImage, (image) => image.component)
  images: ComponentImage[];

  // Compatibility aliases for the existing API. The persisted gallery is the
  // `component_images` relation; aliases keep the frontend response stable.
  private orderedImages(): ComponentImage[] {
    return [...(this.images ?? [])].sort((left, right) => left.position - right.position);
  }

  private galleryUrls(): string[] {
    return this.orderedImages().map((image) => image.url);
  }

  private previewUrls(): string[] {
    const normalized = this.orderedImages().map((image) => image.previewUrl ?? image.url);
    return normalized.length ? normalized : this.galleryUrls();
  }

  get imageUrl(): string | null { return this.galleryUrls()[0] ?? null; }
  get imagePreviewUrl(): string | null { return this.previewUrls()[0] ?? null; }
  get imagePreviewUrls(): string | null {
    const urls = this.previewUrls();
    return urls.length ? JSON.stringify(urls) : null;
  }

  toJSON() {
    const normalizedSpecifications = this.specificationEntries?.length
      ? specificationValues(this.specificationEntries)
      : null;
    const offers = [...(this.offers ?? [])].sort((left, right) => Number(left.price) - Number(right.price));
    const matchingOffer = offers.find(offer => Number(offer.price) === this.price);
    return {
      ...this,
      category: this.categoryEntity?.slug ?? null,
      specifications: JSON.stringify(normalizedSpecifications ?? {}),
      priceOffers: JSON.stringify(offers.map((offer) => ({ shop: offer.seller?.name ?? '', price: Number(offer.price), url: offer.url, source: offer.sourceName }))),
      priceSource: matchingOffer?.sourceName ?? null,
      priceUrl: matchingOffer?.url ?? null,
      powerW: parseWattage(normalizedSpecifications?.wattage),
      imageUrl: this.imageUrl,
      imageUrls: JSON.stringify(this.galleryUrls()),
      imagePreviewUrl: this.imagePreviewUrl,
      imagePreviewUrls: this.imagePreviewUrls,
    };
  }

  @Column({ type: 'nvarchar', length: 80, nullable: true, name: 'source_name' })
  sourceName: string | null;

  @Column({ type: 'nvarchar', length: 180, nullable: true, name: 'external_id' })
  externalId: string | null;

  @Column({ type: 'nvarchar', length: 180, nullable: true, name: 'manufacturer_part_number' })
  manufacturerPartNumber: string | null;

  @Column({ type: 'nvarchar', length: 120, nullable: true, name: 'image_source' })
  imageSource: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2' })
  updatedAt: Date;
}
