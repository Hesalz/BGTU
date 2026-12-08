import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';

export class QueryComponentsDto {
  @IsOptional() @Type(() => Boolean) @IsBoolean()
  includeSpecifications?: boolean;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(1)
  page?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(100)
  pageSize?: number;

  @IsOptional() @Type(() => Boolean) @IsBoolean()
  includeArchived?: boolean;
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxPrice?: number;

  @IsOptional()
  @IsString()
  manufacturer?: string;

  /** JSON object of canonical specification key → requested text value. */
  @IsOptional()
  @IsString()
  specificationFilters?: string;

  @IsOptional()
  @IsString()
  manufacturers?: string;

  @IsOptional()
  @IsIn(['name', 'price-asc', 'price-desc'])
  sort?: 'name' | 'price-asc' | 'price-desc';
}
