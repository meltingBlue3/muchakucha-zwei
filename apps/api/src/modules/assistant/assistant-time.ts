import { formatLunarDate, toLunar } from '@muchakucha/lunar';
import {
  addDays,
  formatIsoDate,
  localDateTimeToInstant,
  parseIsoDate,
} from '../recurrence/recurrence-date.js';
import type { AssistantLanguage } from './assistant-language.js';

/**
 * Wall-clock views of stored instants. The model reasons in the user's zone, so it receives local
 * dates and weekdays instead of converting UTC timestamps itself; storage stays UTC.
 */
const WEEKDAYS = {
  zh: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'],
  ja: ['日曜日', '月曜日', '火曜日', '水曜日', '木曜日', '金曜日', '土曜日'],
} as const;

export interface WallClock {
  date: string;
  time: string;
  offset: string;
}

export function wallClock(instant: Date, timeZone: string): WallClock {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'longOffset',
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';
  // Intl renders a zero offset as a bare "GMT".
  const offset = part('timeZoneName').replace(/^(GMT|UTC)/, '') || '+00:00';
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    time: `${part('hour')}:${part('minute')}`,
    offset: `UTC${offset}`,
  };
}

export function weekdayOf(date: string, language: AssistantLanguage = 'zh'): string {
  const { year, month, day } = parseIsoDate(date);
  return WEEKDAYS[language][new Date(Date.UTC(year, month - 1, day)).getUTCDay()]!;
}

/** The lunar date rides along so the model never has to work it out for "today". */
export function describeNow(
  timeZone: string,
  now: Date = new Date(),
  language: AssistantLanguage = 'zh',
): string {
  const clock = wallClock(now, timeZone);
  const lunar = toLunar(parseIsoDate(clock.date));
  const label =
    lunar === null ? '' : ` ${formatLunarDate(lunar.month, lunar.day, lunar.leap, language)}`;
  return `${clock.date} ${weekdayOf(clock.date, language)}${label} ${clock.time}（${timeZone}，${clock.offset}）`;
}

export function localDateOf(instant: string | Date, timeZone: string): string {
  return wallClock(new Date(instant), timeZone).date;
}

/** `due` shows local midnight as a bare date: the app stores a due date without a time that way. */
export function localStamp(
  instant: string,
  timeZone: string,
  mode: 'datetime' | 'date' | 'due' = 'datetime',
  language: AssistantLanguage = 'zh',
): string {
  const clock = wallClock(new Date(instant), timeZone);
  const day = `${clock.date} ${weekdayOf(clock.date, language)}`;
  return mode === 'date' || (mode === 'due' && clock.time === '00:00')
    ? day
    : `${day} ${clock.time}`;
}

export function shiftDate(date: string, days: number): string {
  return formatIsoDate(addDays(parseIsoDate(date), days));
}

export function localMidnight(date: string, timeZone: string): Date {
  return localDateTimeToInstant(parseIsoDate(date), 0, 0, timeZone);
}

/** The app stores an all-day event as local 00:00:00 through 23:59:59 of its last day. */
export function allDayBounds(
  startTime: string | undefined,
  endTime: string | undefined,
  timeZone: string,
): { startTime?: string; endTime?: string } {
  const result: { startTime?: string; endTime?: string } = {};
  if (startTime !== undefined)
    result.startTime = localMidnight(localDateOf(startTime, timeZone), timeZone).toISOString();
  if (endTime !== undefined) {
    let last = localDateOf(endTime, timeZone);
    // A midnight end means "until the next day began", not one more whole day.
    if (
      wallClock(new Date(endTime), timeZone).time === '00:00' &&
      (startTime === undefined || Date.parse(endTime) > Date.parse(startTime))
    )
      last = shiftDate(last, -1);
    result.endTime = new Date(
      localMidnight(shiftDate(last, 1), timeZone).getTime() - 1000,
    ).toISOString();
  }
  return result;
}
