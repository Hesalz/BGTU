import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsNumber, IsString, Length, Min, ValidateBy } from 'class-validator';

export function TrimmedText(min: number, max: number, label: string) {
  return applyDecorators(
    Transform(({ value }) => typeof value === 'string' ? value.trim() : value),
    IsString(),
    Length(min, max, { message: label + ' — от ' + min + ' до ' + max + ' символов.' }),
  );
}

// Check the original representation before Number() can coerce blanks, booleans or exponents.
export function parseDecimal(value: unknown, money = false): number {
  if (typeof value !== 'string' && typeof value !== 'number') return NaN;
  const text = String(value).trim();
  const pattern = money ? /^\d{1,10}(?:[.,]\d{1,2})?$/ : /^\d+(?:[.,]\d+)?$/;
  return pattern.test(text) ? Number(text.replace(',', '.')) : NaN;
}

export function Price(positive = false) {
  return applyDecorators(
    Transform(({ value }) => value == null ? value : parseDecimal(value, true)),
    IsNumber({}, { message: 'Укажите цену от 0 до 9 999 999 999,99 BYN с точностью до двух знаков после запятой.' }),
    ...(positive ? [Min(0.01, { message: 'Цена предложения должна быть не меньше 0,01 BYN.' })] : []),
  );
}

export function validHttpUrl(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > 1000 || !/^https?:\/\/[^\s/]/i.test(value) || /\s/.test(value)) return false;
  try {
    return !!new URL(value).hostname;
  } catch {
    return false;
  }
}

export function HttpUrl(each = false) {
  return ValidateBy({ name: 'httpUrl', validator: { validate: validHttpUrl } },
    { each, message: 'Укажите корректную ссылку HTTP или HTTPS длиной до 1000 символов.' });
}

export function Gallery() {
  return ValidateBy({
    name: 'gallery',
    validator: {
      validate(value: unknown) {
        if (typeof value !== 'string') return false;
        try {
          const urls: unknown = JSON.parse(value);
          return Array.isArray(urls) && urls.length <= 12 && urls.every(validHttpUrl);
        } catch { return false; }
      },
    },
  }, { message: 'Галерея должна содержать до 12 корректных ссылок HTTP или HTTPS.' });
}
