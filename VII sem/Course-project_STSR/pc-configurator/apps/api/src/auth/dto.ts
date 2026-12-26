import { TrimmedText, validHttpUrl } from '../validation';
import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateBy } from 'class-validator';

const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class RegisterDto {
  @Transform(normalizeEmail)
  @IsEmail({}, { message: 'Укажите корректный адрес электронной почты.' })
  @MaxLength(254, { message: 'Email не может быть длиннее 254 символов.' })
  email: string;

  @IsString({ message: 'Введите пароль.' })
  @Matches(/\S/, { message: 'Пароль не может состоять только из пробелов.' })
  @MinLength(8, { message: 'Пароль должен содержать не менее 8 символов.' })
  @MaxLength(72, { message: 'Пароль не может быть длиннее 72 символов.' })
  password: string;

  @IsOptional() @TrimmedText(2, 80, 'Имя')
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
  @IsOptional() @TrimmedText(2, 80, 'Имя')
  displayName?: string;

  @IsOptional() @Transform(normalizeEmail) @IsEmail({}, { message: 'Укажите корректный адрес электронной почты.' }) @MaxLength(254, { message: 'Email не может быть длиннее 254 символов.' })
  email?: string;

  @IsOptional() @IsString() @MinLength(8) @MaxLength(72)
  @Matches(/\S/, { message: 'Новый пароль не может состоять только из пробелов.' })
  newPassword?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(72)
  currentPassword?: string;

  @IsOptional()
  @ValidateBy({
    name: 'avatar',
    validator: {
      validate(value: unknown) {
        if (typeof value !== 'string' || value.length > 2_800_000) return false;
        if (validHttpUrl(value)) return true;
        if (!/^data:image\/[a-z0-9.+-]+;base64,/i.test(value)) return false;
        const data = value.slice(value.indexOf(',') + 1);
        return data.length % 4 === 0 && /^[a-z0-9+/]+={0,2}$/i.test(data)
          && Buffer.byteLength(data, 'base64') <= 2 * 1024 * 1024;
      },
    },
  }, { message: 'Укажите ссылку на изображение или загрузите фото размером до 2 МБ.' })
  avatarUrl?: string | null;
}
