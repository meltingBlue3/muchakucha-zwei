import {
  IsDateString as IsEditDate,
  IsArray as IsEditArray,
  IsUUID as IsEditUuid,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { RecurrenceDto } from '../../recurrence/dto/recurrence.dto.js';
import { TASK_PRIORITIES, TASK_STATUSES } from './create-task.dto.js';

export class UpdateTaskDto {
  @ApiProperty({
    description: 'Required version read before editing; stale writes return 409 EDIT_CONFLICT.',
  })
  @IsEditDate()
  expectedUpdatedAt!: string;

  @ApiPropertyOptional({ description: 'Required when editing a recurring occurrence.' })
  @IsOptional()
  @IsEditDate()
  expectedRuleUpdatedAt?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsEditArray()
  @IsEditUuid('4', { each: true })
  labelIds?: string[];

  @ApiPropertyOptional({ description: '任务标题', minLength: 1, maxLength: 200 })
  @IsOptional()
  @IsString()
  @Length(1, 200)
  title?: string;

  @ApiPropertyOptional({ description: '任务描述' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ description: '任务状态', enum: TASK_STATUSES })
  @IsOptional()
  @IsString()
  @IsIn(TASK_STATUSES)
  status?: string;

  @ApiPropertyOptional({ description: '任务优先级', enum: TASK_PRIORITIES })
  @IsOptional()
  @IsString()
  @IsIn(TASK_PRIORITIES)
  priority?: string;

  @ApiPropertyOptional({
    description: '负责人成员 ID 列表（传空数组可清除全部负责人）',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  assigneeIds?: string[];

  @ApiPropertyOptional({ description: '截止日期' })
  @IsOptional()
  @IsString()
  dueDate?: string;

  @ApiPropertyOptional({
    description:
      '重复规则：给一次性的条目加上，它就成为新系列的第一次；已属于系列的条目忽略此项，改系列走 /series。省略即不改变。',
    type: () => RecurrenceDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => RecurrenceDto)
  recurrence?: RecurrenceDto;
}
