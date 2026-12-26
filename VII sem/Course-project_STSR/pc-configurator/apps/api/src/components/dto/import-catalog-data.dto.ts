import { HttpUrl, Price, TrimmedText } from '../../validation';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsOptional, IsString, MaxLength,
  ValidateNested,
} from 'class-validator';

export class CatalogPriceOfferDto {
  @TrimmedText(1, 160, 'Магазин')
  shop: string;

  @Price(true)
  price: number;

  @IsOptional()
  @HttpUrl()
  url?: string;
}

export class CatalogDataRowDto {
  @TrimmedText(1, 180, 'Артикул')
  partNumber: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  manufacturer?: string;

  @IsOptional()
  @Price(true)
  price?: number;

  @IsOptional()
  @HttpUrl()
  productUrl?: string;

  @IsOptional()
  @HttpUrl()
  imageUrl?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @HttpUrl(true)
  imageUrls?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CatalogPriceOfferDto)
  priceOffers?: CatalogPriceOfferDto[];
}

export class ImportCatalogDataDto {
  @TrimmedText(1, 120, 'Источник')
  source: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => CatalogDataRowDto)
  rows: CatalogDataRowDto[];
}
