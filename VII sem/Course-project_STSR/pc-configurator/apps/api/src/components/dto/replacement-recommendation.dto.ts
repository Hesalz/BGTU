import { IsOptional, Matches } from 'class-validator';
import { CheckCompatibilityDto, componentIdPattern } from './check-compatibility.dto';

export class ReplacementRecommendationDto extends CheckCompatibilityDto {
  @Matches(componentIdPattern, { message: 'Некорректный идентификатор комплектующей.' })
  targetComponentId: string;

  /** Compatibility rule which the replacement must resolve. */
  @IsOptional()
  @Matches(/\S/)
  rule?: string;
}
