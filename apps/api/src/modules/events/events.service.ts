import { lockContent, replaceLabels } from '../shared/edit-version.js';
import { labelsByName } from '../shared/labels-by-name.js';
import { rowLabelIds, setSeriesLabels } from '../shared/series-labels.js';
import {
  readReminderChoice,
  readReminderChoices,
  writeReminderChoice,
} from '../shared/reminder-overrides.js';
import type { ReminderChoiceDto } from '../reminders/dto/reminder.dto.js';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import type {
  CreateEventDto,
  EventResponseDto,
  EventListResponseDto,
} from './dto/create-event.dto.js';
import type { UpdateEventDto } from './dto/update-event.dto.js';
import { RecurrenceMaterializerService } from '../recurrence/recurrence-materializer.service.js';
import type { RecurrenceDto } from '../recurrence/dto/recurrence.dto.js';
import {
  formatIsoDate,
  localDateTimeToInstant,
  parseIsoDate,
  firstOccurrence as firstOccurrenceOf,
} from '../recurrence/recurrence-date.js';
import { recurringEventEnd } from '../recurrence/recurring-event-end.js';
import { resolveSeriesMarks, seriesMarksResponse } from '../recurrence/series-marks.js';
import { labelResponse, type LabelRow } from '../labels/starter-labels.js';

const TITLE_MIN = 1;
const TITLE_MAX = 200;

/** UTC midnight for "today" — the boundary the ended-rule filter uses. */
function utcMidnightToday(): Date {
  return new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
}

// parseIsoDate throws a plain Error (not an HttpException) on a
// regex-valid but non-existent calendar date ("2026-02-30", "2026-13-45"),
// which StableHttpExceptionFilter maps to a 500. Request-supplied recurrence
// dates must go through this wrapper instead, so a malformed request stays
// a 400. Matches recurrence.service.ts's copy — deliberately duplicated
// rather than imported, same rationale as this file's other local helpers.
function parseRequestDate(value: string, field: string): ReturnType<typeof parseIsoDate> {
  try {
    return parseIsoDate(value);
  } catch {
    throw new BadRequestException({
      code: 'VALIDATION_FAILED',
      message: 'Request validation failed.',
      details: [{ field, codes: ['invalid_date'] }],
    });
  }
}

interface EventRow {
  id: string;
  householdId: string;
  title: string;
  description: string | null;
  startTime: Date;
  endTime: Date;
  allDay: boolean;
  location: string | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  recurrenceRuleId: string | null;
  occurrenceDate: Date | null;
  cancelledAt: Date | null;
  recurrenceRule: {
    id: string;
    freq: string;
    interval: number;
    byWeekday: number[];
    startsOn: Date;
    endsOn: Date | null;
    count: number | null;
    timezone: string;
    materializedThrough: Date | null;
    updatedAt: Date;
    startTimeLocal: string | null;
    durationMinutes: number | null;
    templateAllDay: boolean;
    lunarMonth: number | null;
    lunarDay: number | null;
    occasion: string | null;
    birthYear: number | null;
  } | null;
  labels: Array<{ label: LabelRow }>;
}

interface ListFilters {
  expandRecurring?: string | undefined;
  startDate?: string | undefined;
  endDate?: string | undefined;
  /** Only 'true' or 'false' are honored; any other value is treated as unset. */
  recurring?: string | undefined;
}

@Injectable()
export class EventsService {
  private readonly logger = new Logger(EventsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly materializer: RecurrenceMaterializerService,
  ) {}

  // ---- Authorization helpers ----

  /** Returns the actor's role in the household, or null if not a member. */
  private async resolveActorRole(
    actorId: string,
    householdId: string,
  ): Promise<'OWNER' | 'ADMIN' | 'MEMBER' | null> {
    const membership = await this.prisma.membership.findUnique({
      where: { userId_householdId: { userId: actorId, householdId } },
      include: { household: { select: { ownerMembershipId: true } } },
    });
    if (membership === null) return null;
    if (membership.id === membership.household.ownerMembershipId) return 'OWNER';
    return membership.role as 'ADMIN' | 'MEMBER';
  }

  /** Returns true if the actor can edit/delete the event. */
  private canMutate(
    actorRole: 'OWNER' | 'ADMIN' | 'MEMBER',
    eventCreatorId: string,
    actorId: string,
  ): boolean {
    if (actorRole === 'MEMBER') return eventCreatorId === actorId;
    return true; // OWNER or ADMIN
  }

  /**
   * Checks a repeat for an event running from `start` to `end` and works out
   * its rule and first occurrence. Create and an edit that adds a repeat both
   * use it, so a converted event becomes the series create would have made.
   */
  private seriesPlan(recurrence: RecurrenceDto, start: Date, end: Date) {
    if (recurrence.endsOn !== undefined && recurrence.count !== undefined) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Request validation failed.',
        details: [
          {
            field: 'recurrence.endsOn',
            codes: ['ends_on_and_count_mutually_exclusive'],
            message: '结束日期与重复次数只能二选一。',
          },
        ],
      });
    }
    const marks = resolveSeriesMarks(recurrence, null);
    const startsOn = parseRequestDate(recurrence.startsOn, 'recurrence.startsOn');
    const interval = recurrence.interval ?? 1;
    const firstOccurrence = firstOccurrenceOf({
      freq: recurrence.freq,
      interval,
      byWeekday: recurrence.byWeekday ?? [],
      startsOn,
      endsOn:
        recurrence.endsOn === undefined
          ? null
          : parseRequestDate(recurrence.endsOn, 'recurrence.endsOn'),
      count: recurrence.count ?? null,
      lunar: recurrence.lunar ?? null,
    });
    if (firstOccurrence === undefined) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Request validation failed.',
        details: [
          {
            field: 'recurrence.endsOn',
            codes: ['no_occurrence_in_range'],
            message: '重复规则在结束日期前没有可生成的日期。',
          },
        ],
      });
    }

    const timeParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: recurrence.timezone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(start);
    const hour = Number(timeParts.find((part) => part.type === 'hour')?.value);
    const minute = Number(timeParts.find((part) => part.type === 'minute')?.value);
    const durationMinutes = Math.round((end.getTime() - start.getTime()) / 60_000);
    // recurrence_rules.duration_minutes has a DB CHECK of <= 1440 (the same
    // bound RecurrenceDto.durationMinutes enforces for a client-supplied
    // value, which this derived-from-start/end path never uses). Without
    // this guard a >24h span — a multi-day all-day event or an overnight
    // event — reaches Prisma, violates the CHECK inside the transaction,
    // and surfaces as an opaque 500 rather than a validation error.
    if (durationMinutes > 1440) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Request validation failed.',
        details: [
          {
            field: 'endTime',
            codes: ['recurring_duration_too_long'],
            message: '重复事件的单次时长不能超过 24 小时。',
          },
        ],
      });
    }
    return {
      firstOccurrence,
      occurrenceStart: localDateTimeToInstant(firstOccurrence, hour, minute, recurrence.timezone),
      occurrenceDate: new Date(`${formatIsoDate(firstOccurrence)}T00:00:00.000Z`),
      rule: {
        freq: recurrence.freq,
        interval,
        byWeekday: recurrence.byWeekday ?? [],
        startsOn: new Date(`${recurrence.startsOn}T00:00:00.000Z`),
        endsOn:
          recurrence.endsOn === undefined ? null : new Date(`${recurrence.endsOn}T00:00:00.000Z`),
        count: recurrence.count ?? null,
        timezone: recurrence.timezone,
        startTimeLocal: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
        durationMinutes,
        ...marks,
      },
    };
  }

  // A new series is already committed when this runs. D-03's immediate
  // generation is a latency optimisation, not a correctness invariant — the
  // scheduler catches up — so a transient failure must not report a 500 for
  // a series that was in fact saved.
  private async generateNewSeries(ruleId: string): Promise<void> {
    try {
      const materialization = await this.materializer.materializeRule(ruleId);
      if (materialization.skipped) {
        this.logger.warn(
          `rule ${ruleId} was locked when first saved; the scheduler will generate it`,
        );
      }
    } catch (error: unknown) {
      this.logger.error(`immediate materialization failed for rule ${ruleId}`, error);
    }
  }

  // ---- CRUD ----

  async create(
    actorId: string,
    householdId: string,
    input: CreateEventDto,
  ): Promise<EventResponseDto> {
    const role = await this.resolveActorRole(actorId, householdId);
    if (role === null)
      throw new NotFoundException({ code: 'HOUSEHOLD_NOT_FOUND', message: 'Household not found.' });

    const trimmedTitle = input.title.trim();
    if (trimmedTitle.length < TITLE_MIN || trimmedTitle.length > TITLE_MAX) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Request validation failed.',
        details: [
          {
            field: 'title',
            codes: ['length'],
            message: `Title must be ${TITLE_MIN}–${TITLE_MAX} characters.`,
          },
        ],
      });
    }

    const start = new Date(input.startTime);
    const end = new Date(input.endTime);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Request validation failed.',
        details: [{ field: 'startTime/endTime', codes: ['invalid_date'] }],
      });
    }
    if (end <= start) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Request validation failed.',
        details: [
          {
            field: 'endTime',
            codes: ['must_be_after_start'],
            message: 'End time must be after start time.',
          },
        ],
      });
    }

    if (input.recurrence !== undefined) {
      const plan = this.seriesPlan(input.recurrence, start, end);
      const created = await this.prisma.$transaction(async (tx) => {
        const rule = await tx.recurrenceRule.create({
          data: {
            householdId,
            ...plan.rule,
            templateTitle: trimmedTitle,
            templateDescription: input.description?.trim() || null,
            templateLocation: input.location?.trim() || null,
            templateAllDay: input.allDay ?? false,
            createdBy: actorId,
          },
        });
        // This seed row is a deliberate exception to the per-frequency lookahead —
        // it is written unconditionally, not gated by the horizon check that
        // governs every later occurrence. Removing it would break three
        // things: the materializer discriminates a rule as task-owned vs.
        // event-owned by which relation has an existing row, so a rule with
        // zero rows could never generate again; labels are copied from this
        // row as the fan-out template, so there would be nothing to copy
        // from; and POST's response contract returns this row.
        const template = await tx.event.create({
          data: {
            householdId,
            title: trimmedTitle,
            description: input.description?.trim() || null,
            startTime: plan.occurrenceStart,
            endTime: recurringEventEnd(plan.firstOccurrence, plan.occurrenceStart, rule),
            allDay: input.allDay ?? false,
            location: input.location?.trim() || null,
            createdBy: actorId,
            recurrenceRuleId: rule.id,
            occurrenceDate: plan.occurrenceDate,
          },
        });
        // The first occurrence carries the labels itself; generateNewSeries
        // gives the occurrences it writes the series' own labels.
        let effectiveLabelIds = input.labelIds;
        if (effectiveLabelIds === undefined && plan.rule.occasion === 'birthday') {
          const birthdayLabel = await tx.label.findUnique({
            where: { householdId_systemKey: { householdId, systemKey: 'birthday' } },
            select: { id: true },
          });
          if (birthdayLabel !== null) effectiveLabelIds = [birthdayLabel.id];
        }
        await replaceLabels(tx, 'event', householdId, template.id, effectiveLabelIds);
        await setSeriesLabels(tx, rule.id, effectiveLabelIds ?? []);
        if (input.myReminder !== undefined) {
          await writeReminderChoice(
            tx,
            actorId,
            'event',
            { id: template.id, recurrenceRuleId: rule.id },
            input.myReminder,
          );
        }
        return { eventId: template.id, ruleId: rule.id };
      });

      await this.generateNewSeries(created.ruleId);
      const event = await this.prisma.event.findUniqueOrThrow({
        where: { id: created.eventId },
        include: { labels: labelsByName, recurrenceRule: true },
      });
      return this.toResponse(event, await readReminderChoice(this.prisma, actorId, 'event', event));
    }

    const event = await this.prisma.$transaction(async (tx) => {
      const created = await tx.event.create({
        data: {
          householdId,
          title: trimmedTitle,
          description: input.description?.trim() || null,
          startTime: start,
          endTime: end,
          allDay: input.allDay ?? false,
          location: input.location?.trim() || null,
          createdBy: actorId,
        },
      });
      await replaceLabels(tx, 'event', householdId, created.id, input.labelIds);
      if (input.myReminder !== undefined) {
        await writeReminderChoice(tx, actorId, 'event', created, input.myReminder);
      }
      return tx.event.findUniqueOrThrow({
        where: { id: created.id },
        include: { labels: labelsByName, recurrenceRule: true },
      });
    });

    return this.toResponse(event, await readReminderChoice(this.prisma, actorId, 'event', event));
  }

  async list(
    actorId: string,
    householdId: string,
    filters: ListFilters = {},
  ): Promise<EventListResponseDto> {
    const role = await this.resolveActorRole(actorId, householdId);
    if (role === null)
      throw new NotFoundException({ code: 'HOUSEHOLD_NOT_FOUND', message: 'Household not found.' });
    return this.listAcross(actorId, [householdId], filters);
  }

  /**
   * Lists events from several households at once, as the 总览 does. The
   * caller has already established that the actor belongs to every one of
   * them; this method checks no membership itself.
   */
  async listAcross(
    actorId: string,
    householdIds: string[],
    filters: ListFilters = {},
  ): Promise<EventListResponseDto> {
    const { startDate, endDate, recurring } = filters;
    // An unparseable query string used to reach Prisma as
    // `startTime.gte: Invalid Date`, which throws inside the query and
    // surfaces as a 500 — `GET /events?startDate=abc` is a one-line
    // reproduction. Reject it here instead, before it reaches the `where`.
    for (const [field, value] of [
      ['startDate', startDate],
      ['endDate', endDate],
    ] as const) {
      if (value !== undefined && isNaN(new Date(value).getTime())) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'Request validation failed.',
          details: [{ field, codes: ['invalid_date'] }],
        });
      }
    }
    const expandRecurring = filters.expandRecurring === 'true';
    if (expandRecurring) {
      if (startDate === undefined || endDate === undefined) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'Calendar expansion requires startDate and endDate.',
        });
      }
      const from = parseRequestDate(startDate, 'startDate');
      const through = parseRequestDate(endDate, 'endDate');
      const days = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000;
      if (days < 0 || days >= 366) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'Calendar range must contain 1 to 366 days.',
        });
      }
      if (recurring !== 'false') {
        for (const householdId of householdIds)
          await this.materializer.materializeEventRange(householdId, from, through);
      }
    }
    const where: Prisma.EventWhereInput = { householdId: { in: householdIds }, cancelledAt: null };
    if (startDate || endDate) {
      const startTime: Prisma.DateTimeFilter = {};
      if (startDate) {
        // startDate is the client's local date (e.g. "2026-08-06").
        // new Date("YYYY-MM-DD") creates midnight *UTC*, but an event
        // whose local start is on startDate may have a UTC timestamp
        // on the previous calendar day when the client is in a positive
        // UTC offset (e.g. CST = UTC+8 → local midnight = 16:00Z the
        // day before). Subtract one UTC day so those events are captured.
        const startUtc = new Date(startDate);
        startUtc.setUTCDate(startUtc.getUTCDate() - 1);
        if (expandRecurring) where.endTime = { gte: startUtc };
        else startTime.gte = startUtc;
      }
      if (endDate) {
        // endDate is inclusive (the last day to include). Advance by one
        // day and use < so events whose startTime falls anywhere on
        // endDate are captured, not just those at midnight UTC.
        const endExclusive = new Date(endDate);
        endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
        startTime.lt = endExclusive;
      }
      where.startTime = startTime;
    }
    if (recurring === 'true') where.recurrenceRuleId = { not: null };
    else if (recurring === 'false') where.recurrenceRuleId = null;

    const [events, watermark] = await Promise.all([
      this.prisma.event.findMany({
        where,
        orderBy: { startTime: 'asc' },
        include: { labels: labelsByName, recurrenceRule: true },
      }),
      // The monotonic watermark means an ended rule's watermark is frozen
      // in the past forever. Counting it into the household _min would
      // permanently under-report generation coverage for every rule that is
      // still active — scope the aggregate to rules that can still advance.
      this.prisma.recurrenceRule.aggregate({
        _min: { materializedThrough: true },
        where: {
          householdId: { in: householdIds },
          OR: [{ endsOn: null }, { endsOn: { gte: utcMidnightToday() } }],
        },
      }),
    ]);

    const reminders = await readReminderChoices(this.prisma, actorId, 'event', events);
    return {
      events: events.map((e) => this.toResponse(e, reminders.get(e.id)!)),
      total: events.length,
      materializedThrough: watermark._min.materializedThrough?.toISOString().slice(0, 10) ?? null,
    };
  }

  async getById(actorId: string, householdId: string, eventId: string): Promise<EventResponseDto> {
    const role = await this.resolveActorRole(actorId, householdId);
    if (role === null)
      throw new NotFoundException({ code: 'HOUSEHOLD_NOT_FOUND', message: 'Household not found.' });

    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: { labels: labelsByName, recurrenceRule: true },
    });
    if (event === null || event.householdId !== householdId) {
      throw new NotFoundException({ code: 'EVENT_NOT_FOUND', message: 'Event not found.' });
    }
    return this.toResponse(event, await readReminderChoice(this.prisma, actorId, 'event', event));
  }

  async update(
    actorId: string,
    householdId: string,
    eventId: string,
    input: UpdateEventDto,
  ): Promise<EventResponseDto> {
    const role = await this.resolveActorRole(actorId, householdId);
    if (role === null)
      throw new NotFoundException({ code: 'HOUSEHOLD_NOT_FOUND', message: 'Household not found.' });

    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (event === null || event.householdId !== householdId) {
      throw new NotFoundException({ code: 'EVENT_NOT_FOUND', message: 'Event not found.' });
    }

    const data: Record<string, unknown> = {};
    if (input.title !== undefined) {
      const trimmed = input.title.trim();
      if (trimmed.length < TITLE_MIN || trimmed.length > TITLE_MAX) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'Request validation failed.',
          details: [{ field: 'title', codes: ['length'] }],
        });
      }
      data.title = trimmed;
    }
    if (input.description !== undefined) data.description = input.description?.trim() || null;
    if (input.startTime !== undefined) data.startTime = new Date(input.startTime);
    if (input.endTime !== undefined) data.endTime = new Date(input.endTime);
    // The same order create enforces, checked against whichever side the edit leaves in place.
    const nextStart = input.startTime === undefined ? event.startTime : new Date(input.startTime);
    const nextEnd = input.endTime === undefined ? event.endTime : new Date(input.endTime);
    if (nextEnd <= nextStart) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Request validation failed.',
        details: [
          {
            field: 'endTime',
            codes: ['must_be_after_start'],
            message: 'End time must be after start time.',
          },
        ],
      });
    }
    if (input.allDay !== undefined) data.allDay = input.allDay;
    if (input.location !== undefined) data.location = input.location?.trim() || null;

    // Adding a repeat to a one-time event makes this row the first occurrence
    // of the series create would have made. An occurrence that already has a
    // series ignores `recurrence`: a this-only edit sends the form's value
    // along, and series changes go through /series.
    const plan =
      input.recurrence != null && event.recurrenceRuleId === null
        ? this.seriesPlan(input.recurrence, nextStart, nextEnd)
        : null;

    const updated = await this.prisma.$transaction(async (tx) => {
      const updatedAt = await lockContent(tx, 'event', householdId, eventId, input);
      await replaceLabels(tx, 'event', householdId, eventId, input.labelIds);
      if (plan !== null) {
        const template = { ...event, ...data } as typeof event;
        const rule = await tx.recurrenceRule.create({
          data: {
            householdId,
            ...plan.rule,
            templateTitle: template.title,
            templateDescription: template.description,
            templateLocation: template.location,
            templateAllDay: template.allDay,
            // The series stays with whoever owns the event, so the same people may manage its occurrences.
            createdBy: event.createdBy,
          },
        });
        // The series starts with the labels this row now carries.
        await setSeriesLabels(tx, rule.id, await rowLabelIds(tx, 'event', eventId));
        // Everyone's reminder on a recurring occurrence lives on its series.
        await tx.reminderOverride.updateMany({
          where: { eventId },
          data: { eventId: null, recurrenceRuleId: rule.id },
        });
        Object.assign(data, {
          recurrenceRuleId: rule.id,
          occurrenceDate: plan.occurrenceDate,
          startTime: plan.occurrenceStart,
          endTime: recurringEventEnd(plan.firstOccurrence, plan.occurrenceStart, rule),
        });
      }
      return tx.event.update({
        where: { id: eventId },
        data: { ...data, updatedAt },
        include: { labels: labelsByName, recurrenceRule: true },
      });
    });

    if (plan === null)
      return this.toResponse(
        updated,
        await readReminderChoice(this.prisma, actorId, 'event', updated),
      );
    await this.generateNewSeries(updated.recurrenceRuleId!);
    const converted = await this.prisma.event.findUniqueOrThrow({
      where: { id: eventId },
      include: { labels: labelsByName, recurrenceRule: true },
    });
    return this.toResponse(
      converted,
      await readReminderChoice(this.prisma, actorId, 'event', converted),
    );
  }

  async delete(
    actorId: string,
    householdId: string,
    eventId: string,
    expected?: { expectedUpdatedAt: string; expectedRuleUpdatedAt?: string },
  ): Promise<void> {
    const role = await this.resolveActorRole(actorId, householdId);
    if (role === null)
      throw new NotFoundException({ code: 'HOUSEHOLD_NOT_FOUND', message: 'Household not found.' });

    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (event === null || event.householdId !== householdId) {
      throw new NotFoundException({ code: 'EVENT_NOT_FOUND', message: 'Event not found.' });
    }

    if (!this.canMutate(role, event.createdBy, actorId)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Only the event creator, admin, or owner can delete this event.',
      });
    }

    // A generated occurrence must be cancelled, not removed: the generator
    // dedupes on the row itself, so a missing row reads as "not yet
    // generated" and the occurrence would come back on the next tick.
    await this.prisma.$transaction(async (tx) => {
      const updatedAt = await lockContent(tx, 'event', householdId, eventId, expected);
      if (event.recurrenceRuleId !== null) {
        await tx.event.update({
          where: { id: eventId },
          data: { cancelledAt: new Date(), updatedAt },
        });
      } else {
        await tx.event.delete({ where: { id: eventId } });
      }
    });
  }

  // ---- Mapping ----

  private toResponse(row: EventRow, myReminder: ReminderChoiceDto): EventResponseDto {
    const occurrenceDate = row.occurrenceDate?.toISOString().slice(0, 10) ?? null;
    const endTime =
      row.allDay && occurrenceDate !== null && row.recurrenceRule !== null
        ? recurringEventEnd(
            parseIsoDate(occurrenceDate),
            row.startTime,
            row.recurrenceRule,
            row.endTime,
          )
        : row.endTime;
    return {
      id: row.id,
      householdId: row.householdId,
      title: row.title,
      description: row.description,
      startTime: row.startTime.toISOString(),
      endTime: endTime.toISOString(),
      allDay: row.allDay,
      location: row.location,
      recurrenceRuleId: row.recurrenceRuleId,
      occurrenceDate,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      recurrence:
        row.recurrenceRule === null
          ? null
          : {
              id: row.recurrenceRule.id,
              freq: row.recurrenceRule.freq,
              interval: row.recurrenceRule.interval,
              byWeekday: row.recurrenceRule.byWeekday,
              startsOn: row.recurrenceRule.startsOn.toISOString().slice(0, 10),
              endsOn: row.recurrenceRule.endsOn?.toISOString().slice(0, 10) ?? null,
              count: row.recurrenceRule.count,
              timezone: row.recurrenceRule.timezone,
              updatedAt: row.recurrenceRule.updatedAt.toISOString(),
              materializedThrough:
                row.recurrenceRule.materializedThrough?.toISOString().slice(0, 10) ?? null,
              startTimeLocal: row.recurrenceRule.startTimeLocal,
              durationMinutes: row.recurrenceRule.durationMinutes,
              ...seriesMarksResponse(row.recurrenceRule),
            },
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      labels: row.labels.map((el) => labelResponse(el.label)),
      myReminder,
    };
  }
}
