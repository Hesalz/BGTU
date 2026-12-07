import { IsArray, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class ReorderCategoriesDto { @IsArray() @IsUUID('all', { each: true }) ids: string[]; }

export class UpdateUserRoleDto {
  @IsIn(['USER', 'ADMIN'])
  role: 'USER' | 'ADMIN';
}

export class CreateCategoryDto {
  @IsString() @MinLength(2) @MaxLength(40)
  slug: string;

  @IsString() @MinLength(2) @MaxLength(100)
  name: string;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string;
}

export class UpdateCategoryDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100)
  name?: string;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string;
}
