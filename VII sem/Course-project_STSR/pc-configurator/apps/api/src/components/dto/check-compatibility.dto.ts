import { ArrayMaxSize, IsArray, Matches } from 'class-validator';

export const MAX_BUILD_ITEMS = 1024;
export const BUILD_SIZE_MESSAGE = `В одном запросе можно передать до ${MAX_BUILD_ITEMS} экземпляров комплектующих.`;

// Older catalogs can contain GUIDs of any version.
export const componentIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export class CheckCompatibilityDto {
  @IsArray()
  @ArrayMaxSize(MAX_BUILD_ITEMS, { message: BUILD_SIZE_MESSAGE })
  @Matches(componentIdPattern, { each: true, message: 'Некорректный идентификатор комплектующей.' })
  componentIds: string[];
}
