/** Pure date helpers for the calendar month grid. No React dependency. */

import { i18n } from '../../i18n';
import { daysSinceMonday, formatDate, formatYearMonth, weekHeader } from '../../ui/date-values';

export interface CalendarDay {
  date: Date;
  dayOfMonth: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  iso: string; // YYYY-MM-DD
}

export interface CalendarMonth {
  year: number;
  month: number; // 0-indexed
  weeks: CalendarDay[][];
}

export function getDayNames(): readonly string[] {
  return weekHeader();
}

export function getCalendarMonth(
  year: number,
  month: number,
  todayIso = toDateIso(new Date()),
): CalendarMonth {
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  // Start from the Monday of the week containing the 1st
  const start = new Date(firstDay);
  start.setDate(start.getDate() - daysSinceMonday(start));

  // End on the Sunday of the week containing the last day
  const end = new Date(lastDay);
  end.setDate(end.getDate() + (6 - daysSinceMonday(end)));

  const weeks: CalendarDay[][] = [];
  let current = new Date(start);
  let week: CalendarDay[] = [];

  while (current <= end) {
    const iso = toDateIso(current);
    week.push({
      date: new Date(current),
      dayOfMonth: current.getDate(),
      isCurrentMonth: current.getMonth() === month,
      isToday: iso === todayIso,
      iso,
    });

    if (daysSinceMonday(current) === 6) {
      weeks.push(week);
      week = [];
    }

    current.setDate(current.getDate() + 1);
  }

  // Push final partial week if exists
  if (week.length > 0) weeks.push(week);

  return { year, month, weeks };
}

export function toDateIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toDateRangeIso(year: number, month: number): { start: string; end: string } {
  const start = toDateIso(new Date(year, month, 1));
  const end = toDateIso(new Date(year, month + 1, 0));
  return { start, end };
}

/** Monday of the first week through Sunday of the last week displayed in a month grid. */
export function toCalendarGridRangeIso(
  year: number,
  month: number,
): { start: string; end: string } {
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const start = new Date(firstDay);
  start.setDate(start.getDate() - daysSinceMonday(start));
  const end = new Date(lastDay);
  end.setDate(end.getDate() + (6 - daysSinceMonday(end)));
  return { start: toDateIso(start), end: toDateIso(end) };
}

export function formatMonthLabel(year: number, month: number): string {
  return formatYearMonth(new Date(year, month, 1));
}

export function calendarDayName(
  date: string,
  isToday: boolean,
  count: number,
  holiday: string | null = null,
): string {
  const today = isToday ? i18n.t('events:dayLabelToday') : '';
  const named = holiday === null ? '' : i18n.t('events:dayLabelHoliday', { name: holiday });
  const events = count > 0 ? i18n.t('events:dayLabelEvents', { count }) : '';
  return `${date}${today}${named}${events}`;
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * "6月20日 09:00 – 10:00", "6月20日 全天", or both dates when the event
 * spans days, so a multi-day timed event never shows only its start date.
 */
export function formatDateRange(
  startIso: string,
  endIso: string,
  allDay: boolean,
  options: { weekday?: boolean } = {},
): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const startDate = formatDate(start, options);
  const sameDay = toDateIso(start) === toDateIso(end);
  if (allDay)
    return i18n.t('events:allDayRange', {
      range: sameDay ? startDate : `${startDate} – ${formatDate(end, options)}`,
    });
  return sameDay
    ? `${startDate} ${formatTime(startIso)} – ${formatTime(endIso)}`
    : `${startDate} ${formatTime(startIso)} – ${formatDate(end, options)} ${formatTime(endIso)}`;
}

/**
 * The time of an event within a day it is listed under: "07:30–08:00" when it
 * starts and ends that day, otherwise the full range so a multi-day event
 * never hides its other end.
 */
export function formatTimeRange(startIso: string, endIso: string, allDay: boolean): string {
  const sameDay = toDateIso(new Date(startIso)) === toDateIso(new Date(endIso));
  if (allDay) return sameDay ? i18n.t('events:allDay') : formatDateRange(startIso, endIso, true);
  return sameDay
    ? `${formatTime(startIso)}–${formatTime(endIso)}`
    : formatDateRange(startIso, endIso, false);
}

export function today(): Date {
  return new Date();
}
