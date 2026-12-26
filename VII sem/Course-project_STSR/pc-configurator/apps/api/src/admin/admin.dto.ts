import { TrimmedText } from '../validation';
import { IsArray, IsIn, IsString, IsUUID, Matches, MaxLength, ValidateIf, ArrayNotEmpty, ArrayUnique } from 'class-validator';

export class ReorderCategoriesDto { @IsArray() @ArrayNotEmpty() @ArrayUnique() @IsUUID('all', { each: true }) ids: string[]; }

export class UpdateUserRoleDto {
  @IsIn(['USER', 'ADMIN'])
  role: 'USER' | 'ADMIN';
}

export class CreateCategoryDto {
  @TrimmedText(2, 40, 'Системный код')
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i, { message: 'Код категории может содержать латинские буквы, цифры и дефисы между словами.' })
  slug: string;

  @TrimmedText(2, 100, 'Название категории')
  name: string;

  @ValidateIf((_, value) => value !== undefined) @IsString() @MaxLength(500)
  description?: string;
}

export class UpdateCategoryDto {
  @ValidateIf((_, value) => value !== undefined) @TrimmedText(2, 100, 'Название категории')
  name?: string;

  @ValidateIf((_, value) => value !== undefined) @IsString() @MaxLength(500)
  description?: string;
}
