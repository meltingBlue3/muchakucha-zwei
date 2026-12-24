import {
  FESTIVALS,
  LUNAR_LAST_YEAR,
  SOLAR_TERMS,
  formatLunarDate,
  formatLunarDay,
  formatLunarMonth,
  formatLunarYear,
  formatObservanceName,
  fromLunar,
  leapMonthOf,
  lunarAnniversary,
  lunarMonthLength,
  observancesOn,
  toLunar,
} from '@muchakucha/lunar';
import {
  addDays,
  compareDates,
  formatIsoDate,
  parseIsoDate,
  type CalendarDate,
  type LunarAnchor,
} from '../recurrence/recurrence-date.js';
import type { AssistantLanguage } from './assistant-language.js';
import { weekdayOf } from './assistant-time.js';

/**
 * Lunar lookups for the assistant. Models get lunar dates wrong, so every lunar
 * date, festival and solar term the assistant states comes from here, computed
 * by the same table the calendar and the recurrence walk use.
 */

/** Both languages look up the same observance in the Chinese calendar. */
const OBSERVANCE_BY_NAME = new Map(
  [...FESTIVALS, ...SOLAR_TERMS].flatMap(
    (name) =>
      [
        [name, name],
        [formatObservanceName(name, 'ja'), name],
      ] as const,
  ),
);
export const OBSERVANCE_NAMES = [...OBSERVANCE_BY_NAME.keys()];

export interface LunarDayRow {
  date: string;
  weekday: string;
  /** 农历冬月初八 */
  lunar: string;
  /** 丙午马年 */
  lunarYear: string;
  observances?: string[];
  note?: string;
}

const UNSUPPORTED = {
  zh: '只能查农历 1900 年到 2100 年。',
  ja: '旧暦の1900年から2100年まで検索できます。',
};

function row(date: CalendarDate, language: AssistantLanguage, note?: string): LunarDayRow | null {
  const lunar = toLunar(date);
  if (lunar === null) return null;
  const iso = formatIsoDate(date);
  const observances = observancesOn(date).map((name) => formatObservanceName(name, language));
  return {
    date: iso,
    weekday: weekdayOf(iso, language),
    lunar: formatLunarDate(lunar.month, lunar.day, lunar.leap, language),
    lunarYear: formatLunarYear(lunar.year, language),
    ...(observances.length ? { observances } : {}),
    ...(note === undefined ? {} : { note }),
  };
}

/** Every day from `start` through `end` inclusive, or only the days with a festival or solar term. */
export function lunarCalendar(
  start: string,
  end: string,
  notableOnly: boolean,
  language: AssistantLanguage = 'zh',
): { days: LunarDayRow[]; note?: string } {
  const days: LunarDayRow[] = [];
  let unsupported = false;
  const last = parseIsoDate(end);
  for (let date = parseIsoDate(start); compareDates(date, last) <= 0; date = addDays(date, 1)) {
    const day = row(date, language);
    if (day === null) unsupported = true;
    else if (!notableOnly || day.observances) days.push(day);
  }
  return { days, ...(unsupported ? { note: UNSUPPORTED[language] } : {}) };
}

export interface LunarDateQuery {
  month?: number;
  day?: number;
  leap?: boolean;
  lunarYear?: number;
  name?: string;
  count?: number;
}

export interface LunarDateMatches {
  dates: LunarDayRow[];
  note?: string;
}

/** A festival or solar term comes round within one lunar year, which can run to 385 days. */
const DAYS_PER_OCCURRENCE = 400;

/**
 * Dates on or after `from`. A name finds a festival or solar term. A lunar
 * month and day without a year repeats the way a lunar yearly recurrence does
 * (in the ordinary month, a 三十 on 廿九 when the month is short), so these are
 * the dates a lunar birthday series will have. With `lunarYear` it is one exact
 * date, such as a birth date, and `from` does not apply.
 */
export function findLunarDates(
  query: LunarDateQuery,
  from: string,
  language: AssistantLanguage = 'zh',
): LunarDateMatches {
  const start = parseIsoDate(from);
  const count = query.count ?? 1;
  const dates: LunarDayRow[] = [];
  const short = (): LunarDateMatches =>
    dates.length < count ? { dates, note: UNSUPPORTED[language] } : { dates };

  if (query.name !== undefined) {
    const name = OBSERVANCE_BY_NAME.get(query.name);
    if (name === undefined) return short();
    const last = addDays(start, DAYS_PER_OCCURRENCE * count);
    for (
      let date = start;
      dates.length < count && compareDates(date, last) <= 0;
      date = addDays(date, 1)
    ) {
      if (!observancesOn(date).includes(name)) continue;
      const day = row(date, language);
      if (day !== null) dates.push(day);
    }
    return short();
  }

  const month = query.month ?? 1;
  const day = query.day ?? 1;
  if (query.lunarYear !== undefined) {
    const leap = query.leap === true;
    const monthLabel = formatLunarMonth(month, leap, language);
    if (leap && leapMonthOf(query.lunarYear) !== month) {
      return {
        dates,
        note:
          language === 'ja'
            ? `旧暦${query.lunarYear}年には${monthLabel}がありません。`
            : `农历 ${query.lunarYear} 年没有${monthLabel}。`,
      };
    }
    const solar = fromLunar({ year: query.lunarYear, month, day, leap });
    const exact = solar === null ? null : row(solar, language);
    if (exact !== null) return { dates: [exact] };
    const length = lunarMonthLength(query.lunarYear, month, leap);
    if (!length) return { dates, note: UNSUPPORTED[language] };
    return {
      dates,
      note:
        language === 'ja'
          ? `旧暦${query.lunarYear}年の${monthLabel}は${length}日までです。`
          : `农历 ${query.lunarYear} 年${monthLabel}只有 ${length} 天。`,
    };
  }

  const firstYear = toLunar(start)?.year;
  for (
    let year = firstYear ?? LUNAR_LAST_YEAR + 1;
    dates.length < count && year <= LUNAR_LAST_YEAR;
    year += 1
  ) {
    const solar = lunarAnniversary(year, month, day);
    if (solar === null || compareDates(solar, start) < 0) continue;
    const length = lunarMonthLength(year, month);
    let note: string | undefined;
    if (day > length) {
      const monthLabel = formatLunarMonth(month, false, language);
      const requestedDay = formatLunarDay(day, language);
      const actualDay = formatLunarDay(length, language);
      note =
        language === 'ja'
          ? `この年の${monthLabel}に${requestedDay}はないため、${actualDay}になります。`
          : `这一年${monthLabel}没有${requestedDay}，按${actualDay}算。`;
    }
    const match = row(solar, language, note);
    if (match !== null) dates.push(match);
  }
  return short();
}

interface SeriesMarks {
  lunar: LunarAnchor | null;
  occasion: string | null;
  birthYear: number | null;
}

/**
 * What a family reads off one date of a series: its lunar date, for a series
 * that follows the lunar calendar, and the age a birthday marks (周岁, counted
 * in lunar years for a lunar birthday, as the app shows it).
 */
export function occurrenceFacts(
  marks: SeriesMarks | null | undefined,
  date: string | null | undefined,
  language: AssistantLanguage = 'zh',
): { lunarDate?: string; age?: number } {
  if (!marks || !date) return {};
  const lunar = marks.lunar === null ? null : toLunar(parseIsoDate(date));
  const lunarDate =
    lunar === null ? null : formatLunarDate(lunar.month, lunar.day, lunar.leap, language);
  const year = marks.lunar === null ? Number(date.slice(0, 4)) : lunar?.year;
  const age =
    marks.occasion === 'birthday' &&
    marks.birthYear !== null &&
    year !== undefined &&
    year >= marks.birthYear
      ? year - marks.birthYear
      : null;
  return { ...(lunarDate === null ? {} : { lunarDate }), ...(age === null ? {} : { age }) };
}

/** 农历冬月初八: the date a lunar series repeats on, before any short-month move. */
export function formatAnchor(anchor: LunarAnchor, language: AssistantLanguage): string {
  return formatLunarDate(anchor.month, anchor.day, false, language);
}
