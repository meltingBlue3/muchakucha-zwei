import { lockTaskAssignments } from '../shared/task-assignment.js';
import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import {
  RECURRENCE_MAX_INSTANCES_PER_RUN,
  addDays,
  compareDates,
  currentCalendarDateIn,
  formatIsoDate,
  localDateTimeToInstant,
  parseIsoDate,
  lunarAnchorOf,
  walkOccurrences,
  type CalendarDate,
} from './recurrence-date.js';
import { recurringEventEnd } from './recurring-event-end.js';

export { RECURRENCE_MAX_INSTANCES_PER_RUN } from './recurrence-date.js';
import { RECURRENCE_LOCK_NAMESPACE } from './recurrence-lock.js';
import { seriesLabelIds } from '../shared/series-labels.js';
export { RECURRENCE_LOCK_NAMESPACE } from './recurrence-lock.js';

// The lookahead window is per-frequency, not a single fixed number of
// days. daily=0 means "today" only appears after the rule's own local
// midnight; weekly=6 means a rule becomes eligible exactly one week minus a
// day before it is due. monthly/yearly reuse 6 as an adjustable default (the
// user did not specify one) — not a hard constraint; revisit with real usage
// feedback.
export const RECURRENCE_LOOKAHEAD_DAYS: Record<string, number> = {
  daily: 0,
  weekly: 6,
  monthly: 6,
  yearly: 6,
};
// This used to be the hardcoded literal 6, duplicating the map above
// by hand. materializeAllDue's SQL prefilter depends on it being a true
// maximum ("a rule's local calendar date is at most 1 day ahead of the UTC
// date, so max lookahead + 1 is a safe superset") — raising any entry in
// the map without updating this literal would silently narrow the
// prefilter, and the affected rules would just stop being picked up by the
// tick with no error anywhere. Deriving it makes that impossible.
export const RECURRENCE_MAX_LOOKAHEAD_DAYS = Math.max(...Object.values(RECURRENCE_LOOKAHEAD_DAYS));

export function lookaheadFor(freq: string): number {
  return RECURRENCE_LOOKAHEAD_DAYS[freq] ?? RECURRENCE_MAX_LOOKAHEAD_DAYS;
}

type TransactionClient = Prisma.TransactionClient;

export interface MaterializationResult {
  /**
   * True when another writer held the rule's advisory lock, so this call
   * generated nothing and the other writer is responsible for the work.
   * Distinguishing it from a genuine no-op is what lets a caller explain a
   * series that momentarily shows only its first occurrence.
   */
  skipped: boolean;
  created: number;
}

function calendarDate(value: Date): CalendarDate {
  return parseIsoDate(value.toISOString().slice(0, 10));
}

function databaseDate(value: CalendarDate): Date {
  return new Date(`${formatIsoDate(value)}T00:00:00.000Z`);
}

function localTime(value: string | null): { hour: number; minute: number } {
  if (value === null) return { hour: 0, minute: 0 };
  return { hour: Number(value.slice(0, 2)), minute: Number(value.slice(3, 5)) };
}

@Injectable()
export class RecurrenceMaterializerService {
  private readonly logger = new Logger(RecurrenceMaterializerService.name);

  constructor(private readonly prisma: PrismaService) {}

  async materializeAllDue(): Promise<number> {
    const utcToday = parseIsoDate(new Date().toISOString().slice(0, 10));
    // Superset prefilter only: this is a SQL-side bound to keep
    // RecurrenceRule_materialized_through_idx useful, not the exact due
    // decision. Each rule's exact eligibility depends on its own freq and
    // timezone and is decided inside materializeRule. A rule's local calendar
    // date is at most 1 day ahead of the UTC date, so max lookahead + 1 is a
    // safe superset.
    const prefilter = databaseDate(addDays(utcToday, RECURRENCE_MAX_LOOKAHEAD_DAYS + 1));
    const dueRules = await this.prisma.recurrenceRule.findMany({
      where: {
        AND: [
          {
            OR: [{ materializedThrough: null }, { materializedThrough: { lt: prefilter } }],
          },
          // A rule whose endsOn has passed can never become due again —
          // its watermark is frozen (it only moves forward) and re-scanning it on
          // every tick forever is pure waste, worse once the tick is hourly.
          {
            OR: [{ endsOn: null }, { endsOn: { gte: databaseDate(utcToday) } }],
          },
        ],
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });

    let created = 0;
    for (const rule of dueRules) {
      try {
        created += (await this.materializeRule(rule.id)).created;
      } catch (error: unknown) {
        // One rule's timezone becoming unresolvable (e.g. an ICU data
        // change) must not abort the tick for every other household.
        this.logger.error(`materialization failed for rule ${rule.id}`, error);
      }
    }
    return created;
  }

  /** Calendar browsing fills only the requested window, never the gap from
   * today to that window. It must not advance the scheduler's contiguous
   * watermark, or visiting a future month would skip intervening occurrences.
   * The caller has already authorized household membership and bounded dates.
   */
  async materializeEventRange(
    householdId: string,
    from: CalendarDate,
    through: CalendarDate,
  ): Promise<void> {
    const horizon = addDays(through, 1); // Client and rule time zones may differ.
    const rules = await this.prisma.recurrenceRule.findMany({
      where: { householdId, startsOn: { lte: databaseDate(horizon) }, events: { some: {} } },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    for (const { id } of rules) {
      await this.prisma.$transaction(async (tx) => {
        // Wait for concurrent creation/editing rather than returning an empty
        // calendar while another writer owns the series. All writers use this lock.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(${RECURRENCE_LOCK_NAMESPACE}, hashtext(${id}))::text`;
        const rule = await tx.recurrenceRule.findUnique({ where: { id } });
        if (rule === null) return;
        const template = await tx.event.findFirst({
          where: { recurrenceRuleId: id },
          orderBy: { occurrenceDate: 'asc' },
        });
        if (template === null) return;
        // Include occurrences starting before the window but still spanning it.
        let cursor = addDays(from, -Math.ceil((rule.durationMinutes ?? 0) / 1440) - 1);
        while (compareDates(cursor, horizon) <= 0) {
          const occurrences = walkOccurrences(
            {
              freq: rule.freq,
              interval: rule.interval,
              byWeekday: rule.byWeekday,
              startsOn: calendarDate(rule.startsOn),
              endsOn: rule.endsOn === null ? null : calendarDate(rule.endsOn),
              count: rule.count,
              lunar: lunarAnchorOf(rule),
            },
            { from: cursor, horizon },
          );
          await this.materializeEventOccurrences(tx, rule, occurrences);
          if (occurrences.length < RECURRENCE_MAX_INSTANCES_PER_RUN) break;
          cursor = addDays(occurrences[occurrences.length - 1]!, 1);
        }
      });
    }
  }

  async materializeRule(ruleId: string): Promise<MaterializationResult> {
    return this.prisma.$transaction(async (tx) => {
      const scope = await tx.recurrenceRule.findUnique({
        where: { id: ruleId },
        select: { householdId: true },
      });
      if (scope === null) return { skipped: false, created: 0 };
      await lockTaskAssignments(tx, scope.householdId);
      const lock = await tx.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_try_advisory_xact_lock(${RECURRENCE_LOCK_NAMESPACE}, hashtext(${ruleId})) AS locked
      `;
      if (lock[0]?.locked !== true) {
        this.logger.warn(`materialization skipped: rule ${ruleId} is locked by another writer`);
        return { skipped: true, created: 0 };
      }

      const rule = await tx.recurrenceRule.findUnique({ where: { id: ruleId } });
      if (rule === null) return { skipped: false, created: 0 };

      const taskTemplate = await tx.task.findFirst({
        where: { recurrenceRuleId: ruleId },
        orderBy: { occurrenceDate: 'asc' },
      });
      const eventTemplate = await tx.event.findFirst({
        where: { recurrenceRuleId: ruleId },
        orderBy: { occurrenceDate: 'asc' },
      });
      if (taskTemplate === null && eventTemplate === null) return { skipped: false, created: 0 };

      // Horizon is anchored on the RULE's own local calendar date, not
      // the server's UTC date — a 0-day daily lookahead must produce "today"
      // at this rule's local midnight, not whenever the server's UTC date
      // happens to roll over.
      const today = currentCalendarDateIn(rule.timezone);
      const horizon = addDays(today, lookaheadFor(rule.freq));
      // Resume at the watermark instead of re-walking the whole history: the
      // per-run cap truncates the tail of what is emitted, so starting at
      // `startsOn` every time meant the cap always kept the OLDEST occurrences
      // and the series silently stopped extending once it grew past the cap.
      const walkStart =
        rule.materializedThrough === null
          ? calendarDate(rule.startsOn)
          : addDays(calendarDate(rule.materializedThrough), 1);
      const occurrences = walkOccurrences(
        {
          freq: rule.freq,
          interval: rule.interval,
          byWeekday: rule.byWeekday,
          startsOn: calendarDate(rule.startsOn),
          endsOn: rule.endsOn === null ? null : calendarDate(rule.endsOn),
          count: rule.count,
          lunar: lunarAnchorOf(rule),
        },
        { horizon, from: walkStart },
      );

      const created =
        taskTemplate !== null
          ? await this.materializeTaskOccurrences(tx, rule, taskTemplate, occurrences)
          : await this.materializeEventOccurrences(tx, rule, occurrences);

      // Never claim coverage past what this run actually wrote — a truncated
      // run must leave the remainder due so the next tick picks it up.
      const truncated = occurrences.length === RECURRENCE_MAX_INSTANCES_PER_RUN;
      const runWatermark = truncated ? occurrences[occurrences.length - 1]! : horizon;
      const existing =
        rule.materializedThrough === null ? null : calendarDate(rule.materializedThrough);
      // The watermark is forward-only. A narrower lookahead window
      // must not make a rule's watermark regress — generation never deletes
      // rows, so the watermark must not claim it did either. A rule that was
      // materialized further out under the old 90-day window keeps reporting
      // that (larger, still-true) coverage.
      const nextWatermark =
        existing !== null && compareDates(existing, runWatermark) > 0 ? existing : runWatermark;
      await tx.recurrenceRule.update({
        where: { id: ruleId },
        data: { materializedThrough: databaseDate(nextWatermark), updatedAt: rule.updatedAt },
      });
      return { skipped: false, created };
    });
  }

  private async materializeTaskOccurrences(
    tx: TransactionClient,
    rule: Awaited<ReturnType<TransactionClient['recurrenceRule']['findUnique']>> & {},
    template: NonNullable<Awaited<ReturnType<TransactionClient['task']['findFirst']>>>,
    occurrences: CalendarDate[],
  ): Promise<number> {
    const time = localTime(rule.startTimeLocal);
    const created = await tx.task.createManyAndReturn({
      // Field values come from the rule's series template, never from a
      // sibling instance: instances are independently editable,
      // and a generated occurrence always starts its own life as `pending`
      // regardless of how any other occurrence was completed or cancelled.
      data: occurrences.map((occurrence) => ({
        householdId: rule.householdId,
        title: rule.templateTitle,
        description: rule.templateDescription,
        status: 'pending',
        priority: rule.templatePriority,
        dueDate: localDateTimeToInstant(occurrence, time.hour, time.minute, rule.timezone),
        createdBy: rule.createdBy,
        recurrenceRuleId: rule.id,
        occurrenceDate: databaseDate(occurrence),
      })),
      select: { id: true },
      skipDuplicates: true,
    });
    // Only rows written by THIS run may receive the template's associations.
    // Fanning out over every instance of the series re-inserted assignees and
    // labels a user had deliberately removed from an individual occurrence.
    if (created.length > 0) {
      await this.materializeTaskAssociations(
        tx,
        template.id,
        rule.id,
        created.map(({ id }) => id),
      );
    }
    return created.length;
  }

  private async materializeEventOccurrences(
    tx: TransactionClient,
    rule: Awaited<ReturnType<TransactionClient['recurrenceRule']['findUnique']>> & {},
    occurrences: CalendarDate[],
  ): Promise<number> {
    const time = localTime(rule.startTimeLocal);
    const created = await tx.event.createManyAndReturn({
      data: occurrences.map((occurrence) => {
        const startTime = localDateTimeToInstant(occurrence, time.hour, time.minute, rule.timezone);
        return {
          householdId: rule.householdId,
          title: rule.templateTitle,
          description: rule.templateDescription,
          startTime,
          endTime: recurringEventEnd(occurrence, startTime, rule),
          allDay: rule.templateAllDay,
          location: rule.templateLocation,
          createdBy: rule.createdBy,
          recurrenceRuleId: rule.id,
          occurrenceDate: databaseDate(occurrence),
        };
      }),
      select: { id: true },
      skipDuplicates: true,
    });
    // Same rule as tasks: label fan-out is limited to rows written by this run,
    // so a label removed from one occurrence stays removed. The labels are the
    // series' own, never an instance's: relabelling one occurrence stays on it.
    if (created.length === 0) return 0;
    const labels = await seriesLabelIds(tx, rule.id);
    if (labels.length > 0) {
      await tx.eventLabel.createMany({
        data: created.flatMap(({ id }) => labels.map((labelId) => ({ eventId: id, labelId }))),
        skipDuplicates: true,
      });
    }
    return created.length;
  }

  // Assignees still come from the template row: the rule has no assignee
  // template. Labels are the series' own, as for events.
  private async materializeTaskAssociations(
    tx: TransactionClient,
    templateTaskId: string,
    ruleId: string,
    newTaskIds: string[],
  ): Promise<void> {
    const [assignees, labels] = await Promise.all([
      tx.taskAssignee.findMany({ where: { taskId: templateTaskId }, select: { userId: true } }),
      seriesLabelIds(tx, ruleId),
    ]);
    if (assignees.length > 0) {
      await tx.taskAssignee.createMany({
        data: newTaskIds.flatMap((taskId) => assignees.map(({ userId }) => ({ taskId, userId }))),
        skipDuplicates: true,
      });
    }
    if (labels.length > 0) {
      await tx.taskLabel.createMany({
        data: newTaskIds.flatMap((taskId) => labels.map((labelId) => ({ taskId, labelId }))),
        skipDuplicates: true,
      });
    }
  }
}
