import { ArrayMaxSize, IsArray, IsUUID } from 'class-validator';
import { CheckCompatibilityDto } from './check-compatibility.dto';

export class QuantityLimitsDto extends CheckCompatibilityDto {
  @IsArray()
  @ArrayMaxSize(128, { message: 'За один запрос можно проверить до 128 моделей.' })
  @IsUUID('all', { each: true })
  candidateIds: string[];
}
