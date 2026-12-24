import type { RecurrenceDto, RecurrenceResponseDto } from '@muchakucha/api-client';

import { lunarAnchorFor } from '../lunar/lunar-recurrence';

/** The recurrence payload a form submits. */
export type RecurrenceInput = RecurrenceDto;

/** Google Calendar's repeat menu: fixed presets plus 自定义…, with a lunar 每年 beside the Gregorian one. */
export type RecurrencePreset =
  'none' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'lunarYearly' | 'custom';
export type Frequency = 'daily' | 'weekly' | 'monthly' | 'yearly';
const FREQUENCIES: readonly string[] = ['daily', 'weekly', 'monthly', 'yearly'];

export const PRESET_OPTIONS = [
  'none',
  'daily',
  'weekly',
  'monthly',
  'yearly',
  'lunarYearly',
] as const satisfies readonly Exclude<RecurrencePreset, 'custom'>[];

export const MAX_INTERVAL = 52;
export const MAX_COUNT = 1000;

export function weekdayOf(date: string): number {
  const parsed = new Date(`${date}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? 0 : parsed.getDay();
}

function hasEnding(rule: RecurrenceDto): boolean {
  return rule.endsOn !== undefined || rule.count !== undefined;
}

/** Which menu entry describes `rule`; anything a preset cannot express is custom. */
export function presetOf(rule: RecurrenceDto | null, startDate: string): RecurrencePreset {
  if (rule === null) return 'none';
  if ((rule.interval ?? 1) !== 1 || hasEnding(rule)) return 'custom';
  if (rule.freq === 'weekly') {
    const days = rule.byWeekday ?? [];
    return days.length === 1 && days[0] === weekdayOf(startDate) ? 'weekly' : 'custom';
  }
  if (rule.lunar !== undefined) {
    const anchor = lunarAnchorFor(startDate, rule.lunar);
    return rule.freq === 'yearly' &&
      anchor?.month === rule.lunar.month &&
      anchor.day === rule.lunar.day
      ? 'lunarYearly'
      : 'custom';
  }
  return FREQUENCIES.includes(rule.freq) ? (rule.freq as Frequency) : 'custom';
}

/**
 * A rule that stops repeating yearly can no longer be a birthday. The server
 * keeps a series' birthday when an edit omits it, so it is cleared explicitly.
 */
function withoutYearlyMarks(rule: RecurrenceDto): RecurrenceDto {
  if (rule.freq === 'yearly' || (rule.occasion == null && rule.birthYear == null)) return rule;
  return { ...rule, occasion: null, birthYear: null };
}

/** A fresh preset rule, keeping server-owned fields (series time and duration) from `previous`. */
export function presetRule(
  preset: Frequency | 'lunarYearly',
  startDate: string,
  timezone: string,
  previous: RecurrenceDto | null,
): RecurrenceDto {
  const next: RecurrenceDto = {
    ...(previous ?? {}),
    freq: preset === 'lunarYearly' ? 'yearly' : preset,
    interval: 1,
    startsOn: startDate,
    timezone,
  };
  delete next.endsOn;
  delete next.count;
  delete next.lunar;
  if (preset === 'weekly') next.byWeekday = [weekdayOf(startDate)];
  else delete next.byWeekday;
  const anchor = preset === 'lunarYearly' ? lunarAnchorFor(startDate, previous?.lunar) : null;
  if (anchor !== null) next.lunar = anchor;
  return withoutYearlyMarks(next);
}

/**
 * Keeps a rule anchored to the start date. When the user moves the start
 * date (`moveWeekday`), a weekly rule that only repeats on the old start
 * weekday moves with it, as Google Calendar does. Anchoring an existing rule
 * to a new split date keeps its weekdays.
 */
export function followStartDate(
  rule: RecurrenceDto,
  startDate: string,
  moveWeekday = true,
): RecurrenceDto {
  if (startDate === '' || rule.startsOn === startDate) return rule;
  const next: RecurrenceDto = { ...rule, startsOn: startDate };
  const days = rule.byWeekday ?? [];
  if (
    rule.freq === 'weekly' &&
    (days.length === 0 ||
      (moveWeekday && days.length === 1 && days[0] === weekdayOf(rule.startsOn)))
  ) {
    next.byWeekday = [weekdayOf(startDate)];
  }
  // A lunar date moves with the start date as a Gregorian one does.
  if (rule.lunar !== undefined && moveWeekday)
    next.lunar = lunarAnchorFor(startDate, rule.lunar) ?? rule.lunar;
  return next;
}

export type CustomEnding = 'never' | 'date' | 'count';

/** Editable form of a custom rule; text fields stay strings while typing. */
export interface CustomDraft {
  freq: Frequency;
  intervalText: string;
  byWeekday: number[];
  ending: CustomEnding;
  endsOn: string;
  countText: string;
  /** First day of the series; only editable where the rule owns its start. */
  startsOn: string;
  /** Local "HH:MM" of each occurrence, or '' for none. */
  startTime: string;
  /** A yearly rule follows the lunar calendar. */
  lunar: boolean;
}

export function draftFromRule(rule: RecurrenceDto | null, startDate: string): CustomDraft {
  const freq = rule && FREQUENCIES.includes(rule.freq) ? (rule.freq as Frequency) : 'weekly';
  const startsOn = rule?.startsOn || startDate;
  return {
    freq,
    startsOn,
    startTime: rule?.startTimeLocal ?? '',
    intervalText: String(rule?.interval ?? 1),
    byWeekday: rule?.byWeekday?.length ? [...rule.byWeekday] : [weekdayOf(startsOn)],
    ending: rule?.endsOn !== undefined ? 'date' : rule?.count !== undefined ? 'count' : 'never',
    endsOn: rule?.endsOn ?? '',
    countText: String(rule?.count ?? 13),
    lunar: rule?.lunar !== undefined,
  };
}

export interface CustomErrors {
  interval?: 'field.invalidInterval';
  byWeekday?: 'validation.weekday';
  endsOn?: 'validation.endRequired' | 'field.invalidEndOrder';
  count?: 'validation.count';
}

export function validateDraft(draft: CustomDraft, startDate: string): CustomErrors {
  const errors: CustomErrors = {};
  const interval = Number(draft.intervalText);
  if (!Number.isInteger(interval) || interval < 1 || interval > MAX_INTERVAL)
    errors.interval = 'field.invalidInterval';
  if (draft.freq === 'weekly' && draft.byWeekday.length === 0)
    errors.byWeekday = 'validation.weekday';
  if (draft.ending === 'date') {
    if (draft.endsOn === '') errors.endsOn = 'validation.endRequired';
    else if (draft.endsOn <= startDate) errors.endsOn = 'field.invalidEndOrder';
  }
  if (draft.ending === 'count') {
    const count = Number(draft.countText);
    if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT)
      errors.count = 'validation.count';
  }
  return errors;
}

/** Moves the draft's start date; a weekly rule on the old start weekday moves with it. */
export function moveDraftStart(draft: CustomDraft, startsOn: string): CustomDraft {
  const days = draft.byWeekday;
  const byWeekday =
    draft.freq === 'weekly' && days.length === 1 && days[0] === weekdayOf(draft.startsOn)
      ? [weekdayOf(startsOn)]
      : days;
  return { ...draft, startsOn, byWeekday };
}

/** Applies the draft's own start date and time, for a rule that owns its start. */
export function withDraftStart(rule: RecurrenceDto, draft: CustomDraft): RecurrenceDto {
  const next: RecurrenceDto = { ...rule, startsOn: draft.startsOn };
  if (draft.startTime === '') delete next.startTimeLocal;
  else next.startTimeLocal = draft.startTime;
  return next;
}

export function ruleFromDraft(
  draft: CustomDraft,
  startDate: string,
  timezone: string,
  previous: RecurrenceDto | null,
): RecurrenceDto {
  const next: RecurrenceDto = {
    ...(previous ?? {}),
    freq: draft.freq,
    interval: Number(draft.intervalText),
    startsOn: startDate,
    timezone,
  };
  delete next.endsOn;
  delete next.count;
  delete next.byWeekday;
  delete next.lunar;
  if (draft.freq === 'weekly') next.byWeekday = [...new Set(draft.byWeekday)].sort((a, b) => a - b);
  if (draft.ending === 'date') next.endsOn = draft.endsOn;
  if (draft.ending === 'count') next.count = Number(draft.countText);
  const anchor =
    draft.freq === 'yearly' && draft.lunar ? lunarAnchorFor(startDate, previous?.lunar) : null;
  if (anchor !== null) next.lunar = anchor;
  return withoutYearlyMarks(next);
}

export function deviceTimeZone(): string | null {
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof timeZone === 'string' && timeZone.trim().length > 0 ? timeZone : null;
  } catch {
    return null;
  }
}

export function recurrenceInputFromResponse(
  response: RecurrenceResponseDto | null | undefined,
): RecurrenceInput | null {
  if (response === null || response === undefined) return null;
  return {
    freq: response.freq,
    interval: response.interval,
    byWeekday: [...response.byWeekday],
    startsOn: response.startsOn,
    timezone: response.timezone,
    ...(response.endsOn === null || response.endsOn === undefined
      ? {}
      : { endsOn: response.endsOn }),
    ...(response.count === null || response.count === undefined ? {} : { count: response.count }),
    ...(response.startTimeLocal === null || response.startTimeLocal === undefined
      ? {}
      : { startTimeLocal: response.startTimeLocal }),
    ...(response.durationMinutes === null || response.durationMinutes === undefined
      ? {}
      : { durationMinutes: response.durationMinutes }),
    ...(response.lunar ? { lunar: { month: response.lunar.month, day: response.lunar.day } } : {}),
    ...(response.occasion ? { occasion: response.occasion } : {}),
    ...(response.birthYear ? { birthYear: response.birthYear } : {}),
  };
}

export type RecurrenceErrorKey =
  'endRequired' | 'endOrder' | 'count' | 'timeZone' | 'weekday' | 'lunar' | 'save';

export function recurrenceErrorsFromApi(error: unknown): Record<string, RecurrenceErrorKey> {
  if (typeof error !== 'object' || error === null || !('body' in error)) return {};
  const body = (error as { body?: unknown }).body;
  if (typeof body !== 'object' || body === null || !('error' in body)) return {};
  const apiError = (body as { error?: { code?: string; details?: unknown } }).error;
  if (apiError?.code !== 'VALIDATION_FAILED' || !Array.isArray(apiError.details)) return {};

  const messages: Record<string, RecurrenceErrorKey> = {};
  for (const detail of apiError.details) {
    if (typeof detail !== 'object' || detail === null || !('field' in detail)) continue;
    const field = (detail as { field?: unknown }).field;
    if (typeof field !== 'string' || !field.startsWith('recurrence.')) continue;
    const leaf = field.slice('recurrence.'.length);
    messages[field] =
      leaf === 'endsOn'
        ? 'endRequired'
        : leaf === 'count'
          ? 'count'
          : leaf === 'timezone'
            ? 'timeZone'
            : leaf === 'byWeekday'
              ? 'weekday'
              : leaf === 'lunar'
                ? 'lunar'
                : 'save';
  }
  return messages;
}

/** Whether a failed write names repeat-rule fields the form can point at. */
export function hasRecurrenceFieldErrors(error: unknown): boolean {
  return Object.keys(recurrenceErrorsFromApi(error)).length > 0;
}
