import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { Price } from '../../validation';

const integer = ({ value }: { value: unknown }) =>
  typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;

export class QueryComponentsDto {
  @IsOptional()
  @Transform(({ value }) => value === 'true' ? true : value === 'false' ? false : value)
  @IsBoolean()
  includeSpecifications?: boolean;

  @IsOptional() @Transform(integer) @IsInt() @Min(1) @Max(2147483647)
  page?: number;

  @IsOptional() @Transform(integer) @IsInt() @Min(1) @Max(100)
  pageSize?: number;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  search?: string;

  @IsOptional() @Price()
  minPrice?: number;

  @IsOptional() @Price()
  maxPrice?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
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
