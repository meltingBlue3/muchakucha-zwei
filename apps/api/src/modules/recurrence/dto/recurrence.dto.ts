import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { DeleteVersionQueryDto } from '../../shared/delete-version.dto.js';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsBoolean,
  IsDateString,
  IsDefined,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  IsUUID,
  Length,
  ValidateNested,
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from 'class-validator';

export const RECURRENCE_FREQUENCIES = ['daily', 'weekly', 'monthly', 'yearly'] as const;
export const RECURRENCE_MAX_COUNT = 1000;
export const RECURRENCE_MAX_INTERVAL = 52;
export const SERIES_SCOPES = ['this_only', 'this_and_following'] as const;
export const RECURRENCE_OCCASIONS = ['birthday'] as const;
export type RecurrenceOccasion = (typeof RECURRENCE_OCCASIONS)[number];
export type SeriesScope = (typeof SERIES_SCOPES)[number];

export function IsIanaTimeZone(validationOptions?: ValidationOptions): PropertyDecorator {
  return (target, propertyKey) => {
    registerDecorator({
      name: 'isIanaTimeZone',
      target: target.constructor,
      propertyName: propertyKey.toString(),
      ...(validationOptions === undefined ? {} : { options: validationOptions }),
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== 'string') return false;
          try {
            new Intl.DateTimeFormat('en', { timeZone: value });
            return true;
          } catch {
            return false;
          }
        },
        defaultMessage(args: ValidationArguments): string {
          return `${args.property} must be a valid IANA time zone`;
        },
      },
    });
  };
}

/** A lunar month and day; someone born in a leap month gives the ordinary month. */
export class LunarAnchorDto {
  @ApiProperty({ minimum: 1, maximum: 12 })
  @IsInt()
  @Min(1)
  @Max(12)
  month!: number;

  @ApiProperty({
    minimum: 1,
    maximum: 30,
    description: '30 falls on the 29th in a year whose month is short.',
  })
  @IsInt()
  @Min(1)
  @Max(30)
  day!: number;
}

export class RecurrenceDto {
  @ApiProperty({ enum: RECURRENCE_FREQUENCIES })
  @IsString()
  @IsIn(RECURRENCE_FREQUENCIES)
  freq!: (typeof RECURRENCE_FREQUENCIES)[number];

  @ApiPropertyOptional({ minimum: 1, maximum: RECURRENCE_MAX_INTERVAL, default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(RECURRENCE_MAX_INTERVAL)
  interval?: number;

  @ApiPropertyOptional({ type: [Number] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  byWeekday?: number[];

  @ApiProperty({ example: '2026-08-13' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startsOn!: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endsOn?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: RECURRENCE_MAX_COUNT })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(RECURRENCE_MAX_COUNT)
  count?: number;

  @ApiProperty({ example: 'Asia/Shanghai' })
  @IsString()
  @MaxLength(64)
  @IsIanaTimeZone()
  timezone!: string;

  @ApiPropertyOptional({ example: '08:30' })
  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  startTimeLocal?: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 1440 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  durationMinutes?: number;

  @ApiPropertyOptional({
    type: () => LunarAnchorDto,
    description:
      'Repeats a yearly rule on this lunar month and day instead of that of startsOn; the first occurrence is the first one on or after startsOn.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => LunarAnchorDto)
  lunar?: LunarAnchorDto;

  @ApiPropertyOptional({
    enum: RECURRENCE_OCCASIONS,
    nullable: true,
    description:
      'Marks a yearly series as a birthday. An edit that omits it keeps the value of the series; null clears it.',
  })
  @IsOptional()
  @IsIn(RECURRENCE_OCCASIONS)
  occasion?: RecurrenceOccasion | null;

  @ApiPropertyOptional({
    type: Number,
    minimum: 1900,
    maximum: 2100,
    nullable: true,
    description:
      'Year of birth for a birthday, the lunar year for a lunar one. An edit that omits it keeps the value of the series; null clears it.',
  })
  @IsOptional()
  @IsInt()
  @Min(1900)
  @Max(2100)
  birthYear?: number | null;
}

/** What a rule repeats on besides its frequency, and what it marks. */
class SeriesMarksResponse {
  @ApiProperty({ type: () => LunarAnchorDto, nullable: true }) lunar!: LunarAnchorDto | null;
  @ApiProperty({ enum: RECURRENCE_OCCASIONS, nullable: true }) occasion!: RecurrenceOccasion | null;
  @ApiProperty({ type: Number, nullable: true }) birthYear!: number | null;
}

export class RecurrenceResponseDto extends SeriesMarksResponse {
  @ApiProperty()
  updatedAt!: string;

  @ApiProperty() id!: string;
  @ApiProperty({ enum: RECURRENCE_FREQUENCIES }) freq!: string;
  @ApiProperty() interval!: number;
  @ApiProperty({ type: [Number] }) byWeekday!: number[];
  @ApiProperty() startsOn!: string;
  @ApiProperty({ nullable: true }) endsOn!: string | null;
  @ApiProperty({ nullable: true }) count!: number | null;
  @ApiProperty() timezone!: string;
  @ApiProperty({ nullable: true }) materializedThrough!: string | null;
  @ApiProperty({ nullable: true }) startTimeLocal!: string | null;
  @ApiProperty({ nullable: true }) durationMinutes!: number | null;
}

export class UpdateSeriesDto {
  @ApiProperty()
  @IsDateString()
  expectedUpdatedAt!: string;

  @ApiProperty()
  @IsDateString()
  expectedRuleUpdatedAt!: string;

  @ApiPropertyOptional({ minLength: 1, maxLength: 200 })
  @IsOptional()
  @IsString()
  @Length(1, 200)
  title?: string;

  @ApiPropertyOptional({ maxLength: 5000 })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ enum: ['pending', 'in_progress', 'completed', 'cancelled'] })
  @IsOptional()
  @IsString()
  @IsIn(['pending', 'in_progress', 'completed', 'cancelled'])
  status?: 'pending' | 'in_progress' | 'completed' | 'cancelled';

  @ApiPropertyOptional({ enum: ['low', 'medium', 'high', 'urgent'] })
  @IsOptional()
  @IsString()
  @IsIn(['low', 'medium', 'high', 'urgent'])
  priority?: 'low' | 'medium' | 'high' | 'urgent';

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  assigneeIds?: string[];

  /** Replaces the labels carried over from the pre-edit occurrence. */
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  labelIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  startTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  endTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allDay?: boolean;

  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  location?: string;

  @ApiPropertyOptional({ type: () => RecurrenceDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => RecurrenceDto)
  recurrence?: RecurrenceDto;
}

/**
 * Rule-level edit body: recurrence settings and the required version precondition.
 *
 * A rule-level edit has no "the occurrence you selected", so it must not be
 * able to express instance-level intent: title/status/assigneeIds and friends
 * belong to a single occurrence and would silently rewrite the whole successor
 * series if accepted here. The app's `forbidNonWhitelisted` pipe rejects any
 * extra property outright (T-07-41).
 */
export class UpdateRecurrenceRuleDto {
  @ApiProperty()
  @IsDateString()
  expectedUpdatedAt!: string;

  // @IsDefined() is not redundant with @ValidateNested(): a body that omits
  // `recurrence` entirely must fail as a 400 here, never reach the service and
  // dereference undefined into a 500.
  @ApiProperty({ type: () => RecurrenceDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => RecurrenceDto)
  recurrence!: RecurrenceDto;
}

export class DeleteSeriesQueryDto extends DeleteVersionQueryDto {
  @ApiProperty({ enum: SERIES_SCOPES })
  @IsString()
  @IsIn(SERIES_SCOPES)
  scope!: SeriesScope;
}

export class SeriesMutationResponseDto {
  @ApiProperty()
  recurrenceRuleId!: string;
}

export class RecurrenceRuleListItemDto extends SeriesMarksResponse {
  @ApiProperty()
  updatedAt!: string;

  @ApiProperty() id!: string;
  // `kind` has no backing column. It is derived from which instance relation
  // (tasks vs events) the rule owns. Ending a series or splitting it via
  // this_and_following can delete every one of a rule's instance rows, at
  // which point neither relation has any rows to derive from — this returns
  // null rather than guessing a type the rule can no longer prove it has.
  @ApiProperty({ enum: ['task', 'event'], nullable: true }) kind!: 'task' | 'event' | null;
  // The rule's own template title, NOT any instance's title — an instance
  // can be renamed independently and is not a trustworthy label
  // for the series itself.
  @ApiProperty() title!: string;
  @ApiProperty({ enum: RECURRENCE_FREQUENCIES }) freq!: string;
  @ApiProperty() interval!: number;
  @ApiProperty({ type: [Number] }) byWeekday!: number[];
  @ApiProperty() startsOn!: string;
  @ApiProperty({ nullable: true }) endsOn!: string | null;
  @ApiProperty({ nullable: true }) count!: number | null;
  @ApiProperty() timezone!: string;
  @ApiProperty({ nullable: true }) startTimeLocal!: string | null;
  @ApiProperty({ nullable: true }) durationMinutes!: number | null;
  // Computed by walking the rule from today, not by querying already
  // generated rows — see `nextOccurrenceFor`. Null means the rule will never
  // occur again (ended, exhausted count, or endsOn already passed).
  @ApiProperty({ nullable: true }) nextOccurrenceDate!: string | null;
}

export class RecurrenceRuleListResponseDto {
  @ApiProperty({ type: [RecurrenceRuleListItemDto] })
  rules!: RecurrenceRuleListItemDto[];

  @ApiProperty()
  total!: number;
}
