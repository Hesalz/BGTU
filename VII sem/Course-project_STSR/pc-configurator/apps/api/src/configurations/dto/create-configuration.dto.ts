import { TrimmedText } from '../../validation';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';
import { BUILD_SIZE_MESSAGE, MAX_BUILD_ITEMS } from '../../components/dto/check-compatibility.dto';

export class CreateConfigurationDto {
  @TrimmedText(1, 100, 'Название сборки')
  name: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BUILD_ITEMS, { message: BUILD_SIZE_MESSAGE })
  @IsUUID('all', { each: true })
  componentIds: string[];
}
