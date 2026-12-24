import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { LABEL_SYSTEM_KEYS, type LabelSystemKey } from '../starter-labels.js';

export class CreateLabelDto {
  @ApiProperty({ description: 'Label name', minLength: 1, maxLength: 40 })
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  @Matches(/^\S/, { message: 'Name must not start with whitespace.' })
  name!: string;

  @ApiProperty({ description: 'Hex color (e.g. #EF4444)', pattern: '^#[0-9A-Fa-f]{6}$' })
  @IsString()
  color!: string;
}

/** Labels have no updatedAt; the name and colour read before deleting are its version. Send both or neither. */
export class DeleteLabelQueryDto {
  @ApiPropertyOptional({
    description:
      'Name read before deleting; with expectedColor, a changed label returns 409 EDIT_CONFLICT.',
  })
  @ValidateIf(
    (query: DeleteLabelQueryDto) =>
      query.expectedName !== undefined || query.expectedColor !== undefined,
  )
  @IsString()
  expectedName?: string;

  @ApiPropertyOptional({ description: 'Colour read before deleting; sent with expectedName.' })
  @ValidateIf(
    (query: DeleteLabelQueryDto) =>
      query.expectedName !== undefined || query.expectedColor !== undefined,
  )
  @IsString()
  expectedColor?: string;
}

export class UpdateLabelDto {
  @ApiPropertyOptional({ description: 'Label name', minLength: 1, maxLength: 40 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  @Matches(/^\S/, { message: 'Name must not start with whitespace.' })
  name?: string;

  @ApiPropertyOptional({ description: 'Hex color (e.g. #EF4444)', pattern: '^#[0-9A-Fa-f]{6}$' })
  @IsOptional()
  @IsString()
  color?: string;
}

/**
 * The edit request also carries the name and colour read before editing, as
 * a delete does. Kept off UpdateLabelDto: the assistant's arguments extend it
 * and require both, which an inherited ValidateIf would let them skip.
 */
export class UpdateLabelRequestDto extends UpdateLabelDto {
  @ApiPropertyOptional({
    description:
      'Name read before editing; with expectedColor, a changed label returns 409 EDIT_CONFLICT.',
  })
  @ValidateIf(
    (input: UpdateLabelRequestDto) =>
      input.expectedName !== undefined || input.expectedColor !== undefined,
  )
  @IsString()
  expectedName?: string;

  @ApiPropertyOptional({ description: 'Colour read before editing; sent with expectedName.' })
  @ValidateIf(
    (input: UpdateLabelRequestDto) =>
      input.expectedName !== undefined || input.expectedColor !== undefined,
  )
  @IsString()
  expectedColor?: string;
}

/** A starter label's default name in each interface language. */
export class LabelNamesDto {
  @ApiProperty()
  zh!: string;

  @ApiProperty()
  ja!: string;
}

export class LabelResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  householdId!: string;

  @ApiProperty({
    description:
      "The label's own name. A starter label that keeps its default name reports the Chinese one here; see localizedNames.",
  })
  name!: string;

  @ApiProperty()
  color!: string;

  @ApiProperty({
    enum: LABEL_SYSTEM_KEYS,
    nullable: true,
    description:
      'The starter label this one began as, renamed or not. New birthdays are tagged with `birthday`.',
  })
  systemKey!: LabelSystemKey | null;

  @ApiProperty({
    type: () => LabelNamesDto,
    nullable: true,
    description:
      "Set while a starter label keeps its default name: that name in each interface language, so apps show the reader's own.",
  })
  localizedNames!: LabelNamesDto | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty()
  createdAt!: string;
}

export class LabelUsageDto {
  @ApiProperty()
  events!: number;

  @ApiProperty()
  tasks!: number;

  @ApiProperty()
  notes!: number;
}

export class LabelListItemDto extends LabelResponseDto {
  @ApiProperty({
    type: () => LabelUsageDto,
    description: 'Events, tasks and notes carrying the label; a recurring series counts once.',
  })
  usage!: LabelUsageDto;
}

export class LabelListResponseDto {
  @ApiProperty({ type: [LabelListItemDto] })
  labels!: LabelListItemDto[];

  @ApiProperty()
  total!: number;
}
