import { ArrayMaxSize, IsArray, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class ReplacementRecommendationDto {
  @IsArray()
  @ArrayMaxSize(32)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  componentIds: string[];

  @IsString()
  @IsNotEmpty()
  targetComponentId: string;

  /** Compatibility rule which the replacement must resolve. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  rule?: string;
}
