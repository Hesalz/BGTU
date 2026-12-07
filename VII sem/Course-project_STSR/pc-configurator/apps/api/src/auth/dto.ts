import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class RegisterDto {
  @Transform(normalizeEmail)
  @IsEmail({}, { message: 'Укажите корректный адрес электронной почты.' })
  @MaxLength(254, { message: 'Email не может быть длиннее 254 символов.' })
  email: string;

  @IsString({ message: 'Введите пароль.' })
  @MinLength(8, { message: 'Пароль должен содержать не менее 8 символов.' })
  @MaxLength(72, { message: 'Пароль не может быть длиннее 72 символов.' })
  password: string;

  @IsOptional() @IsString() @MinLength(2) @MaxLength(80)
  displayName?: string;
}

export class LoginDto {
  @Transform(normalizeEmail)
  @IsEmail({}, { message: 'Укажите корректный адрес электронной почты.' })
  @MaxLength(254, { message: 'Email не может быть длиннее 254 символов.' })
  email: string;

  @IsString({ message: 'Введите пароль.' })
  @MinLength(1, { message: 'Введите пароль.' })
  @MaxLength(72, { message: 'Пароль не может быть длиннее 72 символов.' })
  password: string;
}

export class UpdateProfileDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80)
  displayName?: string;

  @IsOptional() @Transform(normalizeEmail) @IsEmail({}, { message: 'Укажите корректный адрес электронной почты.' }) @MaxLength(254, { message: 'Email не может быть длиннее 254 символов.' })
  email?: string;

  @IsOptional() @IsString() @MinLength(8) @MaxLength(72)
  newPassword?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(72)
  currentPassword?: string;

  @IsOptional() @IsString() @MaxLength(2_800_000)
  avatarUrl?: string | null;
}
