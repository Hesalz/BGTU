import { Transform } from 'class-transformer';
import { IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { Gallery, HttpUrl, parseDecimal, Price, TrimmedText } from '../../validation';

export class CreateComponentDto {
  @IsUUID()
  categoryId: string;

  @TrimmedText(1, 120, 'Производитель')
  manufacturer: string;

  @TrimmedText(1, 180, 'Модель')
  model: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional() @Price()
  price?: number | null;

  @IsOptional()
  @Transform(({ value }) => value == null ? value : parseDecimal(value))
  @IsNumber()
  @Min(0)
  powerW?: number | null;

  @IsOptional()
  @IsString()
  specifications?: string | null;

  @IsOptional()
  @HttpUrl()
  imageUrl?: string | null;

  @IsOptional()
  @Gallery()
  imageUrls?: string | null;

  @IsOptional()
  @HttpUrl()
  imagePreviewUrl?: string | null;

  @IsOptional()
  @Gallery()
  imagePreviewUrls?: string | null;

  @IsOptional()
  @IsString()
  priceOffers?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  sourceName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  externalId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  manufacturerPartNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  priceSource?: string | null;

  @IsOptional()
  @HttpUrl()
  priceUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  imageSource?: string | null;
}
