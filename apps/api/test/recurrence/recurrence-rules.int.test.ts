import { fixtureEditPayload } from '../../../../scripts/test-edit-version.js';
import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createApplication } from '../../src/main.js';
import { RecurrenceMaterializerService } from '../../src/modules/recurrence/recurrence-materializer.service.js';
import {
  addDays,
  currentCalendarDateIn,
  formatIsoDate,
  parseIsoDate,
} from '../../src/modules/recurrence/recurrence-date.js';
import { getTestDatabaseUrl, resetDatabase } from '../reset-database.js';

const accessSecret = 'test-only-access-secret-that-is-longer-than-thirty-two-bytes';
const jwt = new JwtService({
  secret: accessSecret,
  signOptions: { algorithm: 'HS256', expiresIn: 15 * 60 },
});
let app: NestFastifyApplication;
let passwordHash: string;

interface ActorFixture {
  accessToken: string;
  userId: string;
}

async function withDatabase<T>(run: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: getTestDatabaseUrl() });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

async function insertActor(username: string): Promise<ActorFixture> {
  const userId = randomUUID();
  const sessionId = randomUUID();
  await withDatabase(async (client) => {
    await client.query(
      `INSERT INTO "User" ("id", "username", "username_canonical", "display_name", "password_hash")
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, username, username.toLowerCase(), 'recurrence actor', passwordHash],
    );
    await client.query(
      `INSERT INTO "AuthSession" ("id", "user_id", "absolute_ends_at") VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '30 days')`,
      [sessionId, userId],
    );
  });
  return { userId, accessToken: await jwt.signAsync({ sub: userId, sid: sessionId }) };
}

async function createHousehold(accessToken: string): Promise<string> {
  const response = await app
    .getHttpAdapter()
    .getInstance()
    .inject({
      method: 'POST',
      url: '/api/v1/households',
      headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
      payload: { name: 'Recurrence household' },
    });
  expect(response.statusCode).toBe(201);
  return (response.json() as { id: string }).id;
}

async function addMemberViaDb(
  householdId: string,
  actor: ActorFixture,
  role: string = 'MEMBER',
): Promise<void> {
  await withDatabase(async (client) => {
    await client.query(
      `INSERT INTO "memberships" ("user_id", "household_id", "role") VALUES ($1, $2, $3)`,
      [actor.userId, householdId, role],
    );
  });
}

async function taskApi(
  accessToken: string,
  householdId: string,
  method: 'GET' | 'POST',
  payload?: unknown,
): Promise<{ statusCode: number; json: () => any }> {
  const response = await (app.getHttpAdapter().getInstance() as any).inject({
    method,
    url: `/api/v1/households/${householdId}/tasks`,
    headers: {
      authorization: `Bearer ${accessToken}`,
      ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(payload === undefined ? {} : { payload }),
  });
  return response as { statusCode: number; json: () => any };
}

async function taskItemApi(
  accessToken: string,
  householdId: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  payload?: unknown,
): Promise<{ statusCode: number; json: () => any }> {
  payload = await fixtureEditPayload(
    method,
    `/api/v1/households/${encodeURIComponent(householdId)}/tasks${path}`,
    payload,
    async (readUrl) => {
      const snapshot = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          method: 'GET',
          url: readUrl,
          headers: { authorization: `Bearer ${accessToken}` },
        });
      return snapshot.json();
    },
  );
  const response = await (app.getHttpAdapter().getInstance() as any).inject({
    method,
    url: `/api/v1/households/${encodeURIComponent(householdId)}/tasks${path}`,
    headers: {
      authorization: `Bearer ${accessToken}`,
      ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(payload === undefined ? {} : { payload }),
  });
  return response as { statusCode: number; json: () => any };
}

async function eventApi(
  accessToken: string,
  householdId: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string = '',
  payload?: unknown,
): Promise<{ statusCode: number; json: () => any }> {
  payload = await fixtureEditPayload(
    method,
    `/api/v1/households/${encodeURIComponent(householdId)}/events${path}`,
    payload,
    async (readUrl) => {
      const snapshot = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          method: 'GET',
          url: readUrl,
          headers: { authorization: `Bearer ${accessToken}` },
        });
      return snapshot.json();
    },
  );
  const response = await (app.getHttpAdapter().getInstance() as any).inject({
    method,
    url: `/api/v1/households/${encodeURIComponent(householdId)}/events${path}`,
    headers: {
      authorization: `Bearer ${accessToken}`,
      ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(payload === undefined ? {} : { payload }),
  });
  return response as { statusCode: number; json: () => any };
}

beforeAll(async () => {
  passwordHash = await argon2.hash('recurrence-fixture-password', {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });
  app = await createApplication({
    ...process.env,
    NODE_ENV: 'test',
    JWT_ACCESS_SECRET: accessSecret,
    DATABASE_URL: getTestDatabaseUrl(),
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app?.close();
});
beforeEach(async () => {
  await resetDatabase();
});

describe('daily task recurrence tracer', () => {
  test('adding a repeat to a one-time task takes the due date from the rule and keeps its people', async () => {
    const owner = await insertActor('convert-task-owner');
    const householdId = await createHousehold(owner.accessToken);
    const startsOn = formatIsoDate(currentCalendarDateIn('UTC'));
    const oldDue = '2020-01-01T00:00:00.000Z';
    const created = await taskApi(owner.accessToken, householdId, 'POST', {
      title: '倒垃圾',
      dueDate: oldDue,
      assigneeIds: [owner.userId],
      myReminder: { mode: 'off', minutesBefore: null, alarm: null },
    });
    expect(created.statusCode).toBe(201);
    const taskId = created.json().id as string;

    // The edit form sends the old due date along; the rule decides the occurrence's own.
    const converted = await taskItemApi(owner.accessToken, householdId, 'PUT', `/${taskId}`, {
      dueDate: oldDue,
      recurrence: { freq: 'daily', startsOn, timezone: 'UTC', startTimeLocal: '08:00' },
    });
    expect(converted.statusCode).toBe(200);
    expect(converted.json()).toMatchObject({
      id: taskId,
      dueDate: `${startsOn}T08:00:00.000Z`,
      assigneeIds: [owner.userId],
      recurrence: { freq: 'daily', startTimeLocal: '08:00' },
      myReminder: { mode: 'off' },
    });
    expect(converted.json().recurrenceRuleId).not.toBeNull();
  });

  test('creates a recurrence rule and five real task occurrences', async () => {
    const owner = await insertActor('recurrence-owner');
    const householdId = await createHousehold(owner.accessToken);
    // Daily's lookahead is 0, so only "today" materializes for a rule
    // starting today. Backdate startsOn so the count-5 walk (startsOn..today)
    // lands entirely inside the lookahead horizon and all 5 rows generate
    // immediately, the way this tracer originally asserted.
    const today = currentCalendarDateIn('Asia/Shanghai');
    const startsOn = formatIsoDate(addDays(today, -4));
    const response = await taskApi(owner.accessToken, householdId, 'POST', {
      title: 'Daily household task',
      priority: 'high',
      recurrence: {
        freq: 'daily',
        startsOn,
        count: 5,
        timezone: 'Asia/Shanghai',
        startTimeLocal: '08:30',
      },
    });
    expect(response.statusCode).toBe(201);
    const created = response.json() as {
      recurrenceRuleId: string | null;
      occurrenceDate: string;
      recurrence: { materializedThrough: string };
    };
    expect(created.recurrenceRuleId).not.toBeNull();
    expect(created.occurrenceDate).toBe(startsOn);
    expect(created.recurrence.materializedThrough).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const listed = await taskApi(owner.accessToken, householdId, 'GET');
    expect(listed.statusCode).toBe(200);
    const body = listed.json() as {
      total: number;
      materializedThrough: string;
      tasks: Array<{ recurrenceRuleId: string; occurrenceDate: string }>;
    };
    expect(body.total).toBe(5);
    expect(body.tasks).toHaveLength(5);
    expect(body.tasks.every((task) => task.recurrenceRuleId === created.recurrenceRuleId)).toBe(
      true,
    );
    expect(body.materializedThrough).toBe(created.recurrence.materializedThrough);

    const materializer = app.get(RecurrenceMaterializerService);
    expect((await materializer.materializeRule(created.recurrenceRuleId!)).created).toBe(0);
    const rerun = await taskApi(owner.accessToken, householdId, 'GET');
    expect((rerun.json() as { total: number }).total).toBe(5);
  });

  test('keeps ordinary tasks on the existing path', async () => {
    const owner = await insertActor('ordinary-owner');
    const householdId = await createHousehold(owner.accessToken);
    const response = await taskApi(owner.accessToken, householdId, 'POST', {
      title: 'One time task',
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      recurrenceRuleId: null,
      occurrenceDate: null,
      recurrence: null,
    });
  });

  test('rejects mutually exclusive endsOn and count at the API and database boundaries', async () => {
    const owner = await insertActor('invalid-recurrence');
    const householdId = await createHousehold(owner.accessToken);
    const startsOn = new Date().toISOString().slice(0, 10);
    const response = await taskApi(owner.accessToken, householdId, 'POST', {
      title: 'Invalid recurrence',
      recurrence: { freq: 'daily', startsOn, endsOn: startsOn, count: 2, timezone: 'UTC' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_FAILED');
    await expect(
      withDatabase((client) =>
        client.query(
          `INSERT INTO "recurrence_rules" ("household_id", "freq", "starts_on", "ends_on", "count", "timezone", "template_title", "created_by") VALUES ($1, 'daily', $2, $2, 2, 'UTC', 'Invalid recurrence', $3)`,
          [householdId, startsOn, owner.userId],
        ),
      ),
    ).rejects.toThrow();
  });

  test('does not disclose household existence to a non-member', async () => {
    const owner = await insertActor('member-recurrence');
    const outsider = await insertActor('outsider-recurrence');
    const householdId = await createHousehold(owner.accessToken);
    const response = await taskApi(outsider.accessToken, householdId, 'POST', {
      title: 'Forbidden recurrence',
      recurrence: {
        freq: 'daily',
        startsOn: new Date().toISOString().slice(0, 10),
        count: 2,
        timezone: 'UTC',
      },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('HOUSEHOLD_NOT_FOUND');
  });
});

describe('recurring events', () => {
  // Weekly's lookahead is 6 days, so a rule starting today would only
  // materialize the current week's remaining occurrences. Backdate startsOn
  // well past the lookahead horizon so the full count-6 series (2
  // occurrences/week over ~3 weeks) generates immediately at create time.
  const eventToday = currentCalendarDateIn('Asia/Shanghai');
  const startsOn = formatIsoDate(addDays(eventToday, -20));
  const recurringEvent = {
    title: 'Tuesday and Thursday family event',
    startTime: `${startsOn}T01:00:00.000Z`,
    endTime: `${startsOn}T02:30:00.000Z`,
    recurrence: {
      freq: 'weekly',
      byWeekday: [2, 4],
      startsOn,
      count: 6,
      timezone: 'Asia/Shanghai',
    },
  };

  test('materializes six wall-clock occurrences, filters cancellation from lists, and preserves deep links', async () => {
    const owner = await insertActor('recurring-event-owner');
    const member = await insertActor('recurring-event-member');
    const householdId = await createHousehold(owner.accessToken);
    await addMemberViaDb(householdId, member);

    const response = await eventApi(owner.accessToken, householdId, 'POST', '', recurringEvent);
    expect(response.statusCode).toBe(201);
    const created = response.json() as {
      recurrenceRuleId: string | null;
      recurrence: { freq: string; materializedThrough: string };
    };
    expect(created.recurrenceRuleId).not.toBeNull();
    expect(created.recurrence.freq).toBe('weekly');

    const listed = await eventApi(
      owner.accessToken,
      householdId,
      'GET',
      `?startDate=${formatIsoDate(addDays(eventToday, -25))}&endDate=${formatIsoDate(addDays(eventToday, 10))}`,
    );
    expect(listed.statusCode).toBe(200);
    const listBody = listed.json() as {
      total: number;
      materializedThrough: string;
      events: Array<{ id: string; startTime: string; endTime: string; occurrenceDate: string }>;
    };
    expect(listBody.total).toBe(6);
    expect(listBody.events).toHaveLength(6);
    expect(listBody.materializedThrough).toBe(created.recurrence.materializedThrough);
    expect(new Set(listBody.events.map((event) => event.occurrenceDate)).size).toBe(6);
    expect(
      listBody.events.every((event) =>
        [2, 4].includes(new Date(`${event.occurrenceDate}T00:00:00.000Z`).getUTCDay()),
      ),
    ).toBe(true);
    expect(
      listBody.events.every(
        (event) =>
          new Date(event.endTime).getTime() - new Date(event.startTime).getTime() === 90 * 60_000,
      ),
    ).toBe(true);

    const cancelledId = listBody.events[2]!.id;
    await withDatabase((client) =>
      client.query(`UPDATE "events" SET "cancelled_at" = CURRENT_TIMESTAMP WHERE "id" = $1`, [
        cancelledId,
      ]),
    );
    const afterCancellation = await eventApi(
      owner.accessToken,
      householdId,
      'GET',
      `?startDate=${formatIsoDate(addDays(eventToday, -25))}&endDate=${formatIsoDate(addDays(eventToday, 10))}`,
    );
    const afterBody = afterCancellation.json() as { total: number; events: Array<{ id: string }> };
    expect(afterBody.total).toBe(5);
    expect(afterBody.events.some((event) => event.id === cancelledId)).toBe(false);

    const deepLink = await eventApi(owner.accessToken, householdId, 'GET', `/${cancelledId}`);
    expect(deepLink.statusCode).toBe(200);
    expect((deepLink.json() as { cancelledAt: string | null }).cancelledAt).not.toBeNull();

    const editedId = listBody.events[0]!.id;
    const edited = await eventApi(member.accessToken, householdId, 'PUT', `/${editedId}`, {
      title: 'Shared recurring event edit',
    });
    expect(edited.statusCode).toBe(200);
    expect(
      (await eventApi(owner.accessToken, householdId, 'GET', `/${editedId}`)).json().title,
    ).toBe('Shared recurring event edit');
    for (const path of [
      `/${editedId}`,
      `/${editedId}/series?scope=this_only`,
      `/${editedId}/series?scope=this_and_following`,
    ]) {
      expect((await eventApi(member.accessToken, householdId, 'DELETE', path)).statusCode).toBe(
        403,
      );
    }
    expect(
      (await eventApi(owner.accessToken, householdId, 'GET', `/${editedId}`)).json().cancelledAt,
    ).toBeNull();
    const split = await eventApi(member.accessToken, householdId, 'PUT', `/${editedId}/series`, {
      title: 'Shared future events',
    });
    expect(split.statusCode).toBe(200);
    const successor = await withDatabase((client) =>
      client.query(
        'SELECT "template_title", "created_by" FROM "recurrence_rules" WHERE "id" = $1',
        [split.json().recurrenceRuleId],
      ),
    );
    expect(successor.rows[0]).toMatchObject({
      template_title: 'Shared future events',
      created_by: owner.userId,
    });
  });

  test('keeps a yearly all-day event within one calendar day', async () => {
    const owner = await insertActor('yearly-all-day-owner');
    const householdId = await createHousehold(owner.accessToken);
    const created = await eventApi(owner.accessToken, householdId, 'POST', '', {
      title: 'Annual all-day event',
      allDay: true,
      startTime: '2035-11-12T00:00:00+08:00',
      endTime: '2035-11-12T23:59:59+08:00',
      recurrence: { freq: 'yearly', startsOn: '2035-11-12', timezone: 'Asia/Shanghai' },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().endTime).toBe('2035-11-12T15:59:59.000Z');

    const listed = await eventApi(
      owner.accessToken,
      householdId,
      'GET',
      '?startDate=2036-11-12&endDate=2036-11-13&expandRecurring=true',
    );
    expect(listed.statusCode).toBe(200);
    const { events } = listed.json() as { events: Array<{ id: string; endTime: string }> };
    expect(events).toMatchObject([
      {
        allDay: true,
        occurrenceDate: '2036-11-12',
        startTime: '2036-11-11T16:00:00.000Z',
        endTime: '2036-11-12T15:59:59.000Z',
      },
    ]);
    const occurrence = events[0]!;
    const stored = await withDatabase((client) =>
      client.query<{ end_time: Date }>('SELECT "end_time" FROM "events" WHERE "id" = $1', [
        occurrence.id,
      ]),
    );
    expect(stored.rows[0]?.end_time.toISOString()).toBe(occurrence.endTime);

    // Reproduce a row saved by the old materializer, then re-read through the calendar API.
    await withDatabase((client) =>
      client.query('UPDATE "events" SET "end_time" = $2 WHERE "id" = $1', [
        occurrence.id,
        '2036-11-12T16:00:00.000Z',
      ]),
    );
    const existing = await eventApi(
      owner.accessToken,
      householdId,
      'GET',
      '?startDate=2036-11-12&endDate=2036-11-13&expandRecurring=true',
    );
    expect(existing.json().events).toMatchObject([
      { id: occurrence.id, endTime: occurrence.endTime },
    ]);

    const editedEnd = '2036-11-13T15:59:59.000Z';
    const edited = await eventApi(owner.accessToken, householdId, 'PUT', `/${occurrence.id}`, {
      endTime: editedEnd,
    });
    expect(edited.statusCode).toBe(200);
    const readBack = await eventApi(owner.accessToken, householdId, 'GET', `/${occurrence.id}`);
    expect(readBack.json().endTime).toBe(editedEnd);
  });

  test('returns a null household watermark when no recurrence rule exists', async () => {
    const owner = await insertActor('event-watermark-empty');
    const householdId = await createHousehold(owner.accessToken);
    const response = await eventApi(owner.accessToken, householdId, 'GET');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ events: [], total: 0, materializedThrough: null });
  });

  test('adding a repeat to a one-time event makes it the first occurrence of the series create would make', async () => {
    const owner = await insertActor('convert-event-owner');
    const householdId = await createHousehold(owner.accessToken);
    const { recurrence, ...oneTime } = recurringEvent;
    const created = await eventApi(owner.accessToken, householdId, 'POST', '', {
      ...oneTime,
      title: '一次性的活动',
      myReminder: { mode: 'before', minutesBefore: 30, alarm: null },
    });
    expect(created.statusCode).toBe(201);
    const eventId = created.json().id as string;

    const invalid = await eventApi(owner.accessToken, householdId, 'PUT', `/${eventId}`, {
      recurrence: { ...recurrence, endsOn: formatIsoDate(eventToday) },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error.details[0].field).toBe('recurrence.endsOn');
    expect(
      (await eventApi(owner.accessToken, householdId, 'GET', `/${eventId}`)).json()
        .recurrenceRuleId,
    ).toBeNull();

    const converted = await eventApi(owner.accessToken, householdId, 'PUT', `/${eventId}`, {
      title: recurringEvent.title,
      recurrence,
    });
    expect(converted.statusCode).toBe(200);
    expect(converted.json()).toMatchObject({
      id: eventId,
      recurrence: { freq: 'weekly', count: 6 },
      myReminder: { mode: 'before', minutesBefore: 30 },
    });
    const ruleId = converted.json().recurrenceRuleId as string;
    expect(ruleId).not.toBeNull();

    // The same request as a create gives the reference series to compare with.
    const reference = (
      await eventApi(owner.accessToken, householdId, 'POST', '', recurringEvent)
    ).json();
    const events = (await eventApi(owner.accessToken, householdId, 'GET', '?recurring=true')).json()
      .events as Array<{
      recurrenceRuleId: string;
      startTime: string;
      endTime: string;
      title: string;
    }>;
    const times = (rule: string) =>
      events
        .filter((event) => event.recurrenceRuleId === rule)
        .map((event) => `${event.startTime}/${event.endTime}`)
        .sort();
    expect(times(ruleId)).toHaveLength(6);
    expect(times(ruleId)).toEqual(times(reference.recurrenceRuleId));
    expect(
      events
        .filter((event) => event.recurrenceRuleId === ruleId)
        .every((event) => event.title === recurringEvent.title),
    ).toBe(true);

    // A this-only edit sends the form's repeat along; it must not start a second series.
    const thisOnly = await eventApi(owner.accessToken, householdId, 'PUT', `/${eventId}`, {
      title: '只改这一次',
      recurrence,
    });
    expect(thisOnly.statusCode).toBe(200);
    expect(thisOnly.json().recurrenceRuleId).toBe(ruleId);
  });

  test('rejects invalid recurrence bounds and timezones with stable validation errors', async () => {
    const owner = await insertActor('invalid-event-recurrence');
    const householdId = await createHousehold(owner.accessToken);

    const mutuallyExclusive = await eventApi(owner.accessToken, householdId, 'POST', '', {
      ...recurringEvent,
      recurrence: { ...recurringEvent.recurrence, endsOn: '2026-09-10' },
    });
    expect(mutuallyExclusive.statusCode).toBe(400);
    expect(mutuallyExclusive.json().error.code).toBe('VALIDATION_FAILED');
    expect(mutuallyExclusive.json().error.details[0].field).toBe('recurrence.endsOn');

    const invalidTimezone = await eventApi(owner.accessToken, householdId, 'POST', '', {
      ...recurringEvent,
      recurrence: { ...recurringEvent.recurrence, timezone: 'Not/AZone' },
    });
    expect(invalidTimezone.statusCode).toBe(400);
    expect(invalidTimezone.json().error.code).toBe('VALIDATION_FAILED');

    const excessiveCount = await eventApi(owner.accessToken, householdId, 'POST', '', {
      ...recurringEvent,
      recurrence: { ...recurringEvent.recurrence, count: 5000 },
    });
    expect(excessiveCount.statusCode).toBe(400);
    expect(excessiveCount.json().error.code).toBe('VALIDATION_FAILED');

    const repeatedWeekday = await eventApi(owner.accessToken, householdId, 'POST', '', {
      ...recurringEvent,
      recurrence: { ...recurringEvent.recurrence, freq: 'weekly', byWeekday: [1, 3, 1] },
    });
    expect(repeatedWeekday.statusCode).toBe(400);
    expect(repeatedWeekday.json().error.details).toEqual([
      expect.objectContaining({ field: 'recurrence.byWeekday', codes: ['arrayUnique'] }),
    ]);
  });

  test('does not disclose a household to a non-member creating recurrence', async () => {
    const owner = await insertActor('event-household-owner');
    const outsider = await insertActor('event-household-outsider');
    const householdId = await createHousehold(owner.accessToken);
    const response = await eventApi(outsider.accessToken, householdId, 'POST', '', recurringEvent);
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('HOUSEHOLD_NOT_FOUND');
  });

  // Regression: a recurring event whose derived duration exceeds 24h
  // used to reach Prisma and violate recurrence_rules.duration_minutes'
  // <= 1440 DB CHECK, surfacing as an opaque 500 with the event unsaved.
  test('rejects a recurring event whose span exceeds 24 hours with a 400, not a 500', async () => {
    const owner = await insertActor('long-span-owner');
    const householdId = await createHousehold(owner.accessToken);

    const tooLong = await eventApi(owner.accessToken, householdId, 'POST', '', {
      ...recurringEvent,
      startTime: `${startsOn}T01:00:00.000Z`,
      endTime: `${formatIsoDate(addDays(parseIsoDate(startsOn), 3))}T01:00:00.000Z`,
    });
    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.json().error.code).toBe('VALIDATION_FAILED');
    expect(tooLong.json().error.details[0].field).toBe('endTime');
    expect(tooLong.json().error.details[0].codes).toContain('recurring_duration_too_long');

    // At exactly 24h the same request must succeed — the boundary is <=, not <.
    const exactlyOneDay = await eventApi(owner.accessToken, householdId, 'POST', '', {
      ...recurringEvent,
      startTime: `${startsOn}T01:00:00.000Z`,
      endTime: `${formatIsoDate(addDays(parseIsoDate(startsOn), 1))}T01:00:00.000Z`,
    });
    expect(exactlyOneDay.statusCode).toBe(201);
    expect(
      Date.parse(exactlyOneDay.json().endTime) - Date.parse(exactlyOneDay.json().startTime),
    ).toBe(86_400_000);
  });
});

describe('series template isolation', () => {
  test('generates later occurrences from the rule template, never from an edited earlier instance', async () => {
    const owner = await insertActor('template-isolation-owner');
    const householdId = await createHousehold(owner.accessToken);
    // Daily's lookahead is 0, so backdate startsOn far enough that the
    // open-ended walk (startsOn..today) produces the >10 rows this test's
    // OFFSET 10 needs, immediately at create time.
    const today = currentCalendarDateIn('UTC');
    const startsOn = formatIsoDate(addDays(today, -15));
    const created = await taskApi(owner.accessToken, householdId, 'POST', {
      title: 'Daily original',
      recurrence: { freq: 'daily', startsOn, timezone: 'UTC', startTimeLocal: '08:00' },
    });
    expect(created.statusCode).toBe(201);
    const { recurrenceRuleId, id: firstTaskId } = created.json() as {
      recurrenceRuleId: string;
      id: string;
    };

    // The earliest surviving instance is exactly the row the materializer used
    // to treat as a mutable template. Edit it as one occurrence ("仅此一次")
    // and complete it.
    const edited = await taskItemApi(owner.accessToken, householdId, 'PUT', `/${firstTaskId}`, {
      title: 'Edited once',
      status: 'completed',
      priority: 'urgent',
    });
    expect(edited.statusCode).toBe(200);

    // Simulate the rolling horizon advancing: drop the tail of the series and
    // rewind the watermark so the next run genuinely has rows to generate.
    const cutoff = await withDatabase(async (client) => {
      const boundary = await client.query<{ occurrence_date: string }>(
        `SELECT "occurrence_date"::text AS "occurrence_date" FROM "tasks"
         WHERE "recurrence_rule_id" = $1 ORDER BY "occurrence_date" ASC OFFSET 10 LIMIT 1`,
        [recurrenceRuleId],
      );
      const cut = boundary.rows[0]!.occurrence_date;
      await client.query(
        `DELETE FROM "tasks" WHERE "recurrence_rule_id" = $1 AND "occurrence_date" > $2::date`,
        [recurrenceRuleId, cut],
      );
      await client.query(
        `UPDATE "recurrence_rules" SET "materialized_through" = $2::date WHERE "id" = $1`,
        [recurrenceRuleId, cut],
      );
      return cut;
    });

    const materializer = app.get(RecurrenceMaterializerService);
    expect((await materializer.materializeRule(recurrenceRuleId)).created).toBeGreaterThan(0);

    const state = await withDatabase(async (client) => {
      const regenerated = await client.query<{ title: string; status: string; priority: string }>(
        `SELECT "title", "status", "priority" FROM "tasks"
         WHERE "recurrence_rule_id" = $1 AND "occurrence_date" > $2::date`,
        [recurrenceRuleId, cutoff],
      );
      const first = await client.query<{ title: string; status: string; priority: string }>(
        `SELECT "title", "status", "priority" FROM "tasks" WHERE "id" = $1`,
        [firstTaskId],
      );
      return { regenerated: regenerated.rows, first: first.rows[0]! };
    });

    expect(state.regenerated.length).toBeGreaterThan(0);
    expect(state.regenerated.every((row) => row.title === 'Daily original')).toBe(true);
    expect(state.regenerated.every((row) => row.status === 'pending')).toBe(true);
    expect(state.regenerated.every((row) => row.priority === 'medium')).toBe(true);
    // The single-occurrence edit itself must survive untouched.
    expect(state.first).toMatchObject({
      title: 'Edited once',
      status: 'completed',
      priority: 'urgent',
    });
  });
});

describe('deleting a single occurrence', () => {
  test('cancels a recurring task instead of hard-deleting it, so no run resurrects it', async () => {
    const owner = await insertActor('occurrence-delete-owner');
    const householdId = await createHousehold(owner.accessToken);
    // Backdate startsOn so at least the 4 rows this test indexes into
    // (ordered[3]) exist immediately at create time.
    const today = currentCalendarDateIn('UTC');
    const startsOn = formatIsoDate(addDays(today, -15));
    const created = await taskApi(owner.accessToken, householdId, 'POST', {
      title: 'Deletable daily task',
      recurrence: { freq: 'daily', startsOn, timezone: 'UTC', startTimeLocal: '08:00' },
    });
    expect(created.statusCode).toBe(201);
    const recurrenceRuleId = (created.json() as { recurrenceRuleId: string }).recurrenceRuleId;
    const ordered = (
      (await taskApi(owner.accessToken, householdId, 'GET')).json() as {
        tasks: Array<{ id: string; occurrenceDate: string }>;
      }
    ).tasks.sort((left, right) => left.occurrenceDate.localeCompare(right.occurrenceDate));
    const target = ordered[3]!;

    const deleted = await taskItemApi(owner.accessToken, householdId, 'DELETE', `/${target.id}`);
    expect(deleted.statusCode).toBe(204);

    // Rewind the watermark so the walk genuinely re-enumerates the removed
    // occurrence's date — the exact tick that used to bring it back.
    await withDatabase((client) =>
      client.query(
        `UPDATE "recurrence_rules" SET "materialized_through" = $2::date - 1 WHERE "id" = $1`,
        [recurrenceRuleId, target.occurrenceDate],
      ),
    );
    const materializer = app.get(RecurrenceMaterializerService);
    await materializer.materializeRule(recurrenceRuleId);

    const rows = await withDatabase(
      async (client) =>
        (
          await client.query<{ id: string; status: string }>(
            `SELECT "id", "status" FROM "tasks" WHERE "recurrence_rule_id" = $1 AND "occurrence_date" = $2::date`,
            [recurrenceRuleId, target.occurrenceDate],
          )
        ).rows,
    );
    expect(rows).toEqual([{ id: target.id, status: 'cancelled' }]);
  });

  test('cancels a recurring event instead of hard-deleting it, so no run resurrects it', async () => {
    const owner = await insertActor('occurrence-delete-event-owner');
    const householdId = await createHousehold(owner.accessToken);
    // Backdate startsOn so the full count-6 series materializes at
    // create time instead of stalling at the 6-day weekly lookahead.
    const today = currentCalendarDateIn('Asia/Shanghai');
    const startsOn = formatIsoDate(addDays(today, -20));
    const response = await eventApi(owner.accessToken, householdId, 'POST', '', {
      title: 'Deletable weekly event',
      startTime: `${startsOn}T01:00:00.000Z`,
      endTime: `${startsOn}T02:30:00.000Z`,
      recurrence: {
        freq: 'weekly',
        byWeekday: [2, 4],
        startsOn,
        count: 6,
        timezone: 'Asia/Shanghai',
      },
    });
    expect(response.statusCode).toBe(201);
    const recurrenceRuleId = (response.json() as { recurrenceRuleId: string }).recurrenceRuleId;
    const events = (
      (await eventApi(owner.accessToken, householdId, 'GET')).json() as {
        events: Array<{ id: string; occurrenceDate: string }>;
      }
    ).events.sort((left, right) => left.occurrenceDate.localeCompare(right.occurrenceDate));
    const target = events[2]!;

    const deleted = await eventApi(owner.accessToken, householdId, 'DELETE', `/${target.id}`);
    expect(deleted.statusCode).toBe(204);

    await withDatabase((client) =>
      client.query(
        `UPDATE "recurrence_rules" SET "materialized_through" = $2::date - 1 WHERE "id" = $1`,
        [recurrenceRuleId, target.occurrenceDate],
      ),
    );
    const materializer = app.get(RecurrenceMaterializerService);
    await materializer.materializeRule(recurrenceRuleId);

    const rows = await withDatabase(
      async (client) =>
        (
          await client.query<{ id: string; cancelled: boolean }>(
            `SELECT "id", ("cancelled_at" IS NOT NULL) AS "cancelled" FROM "events"
       WHERE "recurrence_rule_id" = $1 AND "occurrence_date" = $2::date`,
            [recurrenceRuleId, target.occurrenceDate],
          )
        ).rows,
    );
    expect(rows).toEqual([{ id: target.id, cancelled: true }]);
  });
});

describe('per-instance association edits', () => {
  test('does not re-apply the template assignees to instances a later run did not create', async () => {
    const owner = await insertActor('assignee-fanout-owner');
    const householdId = await createHousehold(owner.accessToken);
    // Backdate startsOn so the >10 rows this test's OFFSET 10 needs
    // exist immediately at create time.
    const today = currentCalendarDateIn('UTC');
    const startsOn = formatIsoDate(addDays(today, -15));
    const created = await taskApi(owner.accessToken, householdId, 'POST', {
      title: 'Weekly chore',
      assigneeIds: [owner.userId],
      recurrence: { freq: 'daily', startsOn, timezone: 'UTC', startTimeLocal: '08:00' },
    });
    expect(created.statusCode).toBe(201);
    const recurrenceRuleId = (created.json() as { recurrenceRuleId: string }).recurrenceRuleId;

    const listed = (await taskApi(owner.accessToken, householdId, 'GET')).json() as {
      tasks: Array<{ id: string; occurrenceDate: string; assigneeIds: string[] }>;
    };
    const ordered = listed.tasks.sort((left, right) =>
      left.occurrenceDate.localeCompare(right.occurrenceDate),
    );
    const unassigned = ordered[2]!;
    expect(unassigned.assigneeIds).toEqual([owner.userId]);

    const removal = await taskItemApi(owner.accessToken, householdId, 'PUT', `/${unassigned.id}`, {
      assigneeIds: [],
    });
    expect(removal.statusCode).toBe(200);
    expect((removal.json() as { assigneeIds: string[] }).assigneeIds).toEqual([]);

    // Force a run that genuinely creates rows, the way the scheduler does once
    // the horizon advances.
    await withDatabase(async (client) => {
      const boundary = await client.query<{ occurrence_date: string }>(
        `SELECT "occurrence_date"::text AS "occurrence_date" FROM "tasks"
         WHERE "recurrence_rule_id" = $1 ORDER BY "occurrence_date" ASC OFFSET 10 LIMIT 1`,
        [recurrenceRuleId],
      );
      const cut = boundary.rows[0]!.occurrence_date;
      await client.query(
        `DELETE FROM "tasks" WHERE "recurrence_rule_id" = $1 AND "occurrence_date" > $2::date`,
        [recurrenceRuleId, cut],
      );
      await client.query(
        `UPDATE "recurrence_rules" SET "materialized_through" = $2::date WHERE "id" = $1`,
        [recurrenceRuleId, cut],
      );
    });
    const materializer = app.get(RecurrenceMaterializerService);
    expect((await materializer.materializeRule(recurrenceRuleId)).created).toBeGreaterThan(0);

    const after = await withDatabase(
      async (client) =>
        (
          await client.query<{ count: string }>(
            `SELECT COUNT(*)::text AS "count" FROM "task_assignees" WHERE "task_id" = $1`,
            [unassigned.id],
          )
        ).rows[0]!.count,
    );
    expect(after).toBe('0');
  });
});

describe('series scope operations', () => {
  async function createDailySeries(
    owner: ActorFixture,
    householdId: string,
    title: string,
  ): Promise<{
    recurrenceRuleId: string;
    tasks: Array<{ id: string; occurrenceDate: string; title: string; status: string }>;
  }> {
    // Daily's lookahead is 0, so backdate startsOn to today-6 — the
    // count-7 walk (startsOn..today) lands entirely inside the lookahead
    // horizon and all 7 rows generate immediately, as this helper's callers
    // (which index into tasks[0..3]) require.
    const today = currentCalendarDateIn('UTC');
    const startsOn = formatIsoDate(addDays(today, -6));
    const created = await taskApi(owner.accessToken, householdId, 'POST', {
      title,
      recurrence: {
        freq: 'daily',
        startsOn,
        count: 7,
        timezone: 'UTC',
        startTimeLocal: '08:00',
      },
    });
    expect(created.statusCode).toBe(201);
    const recurrenceRuleId = (created.json() as { recurrenceRuleId: string }).recurrenceRuleId;
    const listed = await taskApi(owner.accessToken, householdId, 'GET');
    const tasks = (
      listed.json() as {
        tasks: Array<{ id: string; occurrenceDate: string; title: string; status: string }>;
      }
    ).tasks.sort((left, right) => left.occurrenceDate.localeCompare(right.occurrenceDate));
    return { recurrenceRuleId, tasks };
  }

  test('keeps this_only edits isolated and never regenerates a cancelled occurrence', async () => {
    const owner = await insertActor('scope-once-owner');
    const householdId = await createHousehold(owner.accessToken);
    const series = await createDailySeries(owner, householdId, 'Daily original');
    const edited = series.tasks[1]!;
    const cancelled = series.tasks[2]!;

    const editResponse = await taskItemApi(owner.accessToken, householdId, 'PUT', `/${edited.id}`, {
      title: 'Edited once',
    });
    expect(editResponse.statusCode).toBe(200);
    const directCancel = await taskItemApi(
      owner.accessToken,
      householdId,
      'PUT',
      `/${series.tasks[0]!.id}`,
      {
        status: 'cancelled',
      },
    );
    expect(directCancel.statusCode).toBe(200);

    const cancelResponse = await taskItemApi(
      owner.accessToken,
      householdId,
      'DELETE',
      `/${cancelled.id}/series?scope=this_only`,
    );
    expect(cancelResponse.statusCode).toBe(204);
    const materializer = app.get(RecurrenceMaterializerService);
    expect((await materializer.materializeRule(series.recurrenceRuleId)).created).toBe(0);

    const after = (await taskApi(owner.accessToken, householdId, 'GET')).json() as {
      tasks: Array<{ id: string; occurrenceDate: string; title: string; status: string }>;
    };
    expect(after.tasks.find((task) => task.id === edited.id)?.title).toBe('Edited once');
    expect(
      after.tasks
        .filter((task) => task.id !== edited.id)
        .every((task) => task.title === 'Daily original'),
    ).toBe(true);
    expect(after.tasks.filter((task) => task.occurrenceDate === cancelled.occurrenceDate)).toEqual([
      expect.objectContaining({ id: cancelled.id, status: 'cancelled' }),
    ]);
  });

  test('stale series edits preserve every occurrence and the rule', async () => {
    const owner = await insertActor('conflict-series-owner');
    const householdId = await createHousehold(owner.accessToken);
    const series = await createDailySeries(owner, householdId, 'Shared series');
    const first = (
      await taskItemApi(owner.accessToken, householdId, 'GET', `/${series.tasks[0]!.id}`)
    ).json();
    await app.get(RecurrenceMaterializerService).materializeRule(series.recurrenceRuleId);
    expect(
      (await taskItemApi(owner.accessToken, householdId, 'GET', `/${first.id}`)).json().recurrence
        .updatedAt,
    ).toBe(first.recurrence.updatedAt);
    const changed = await taskItemApi(
      owner.accessToken,
      householdId,
      'PUT',
      `/${series.tasks[1]!.id}`,
      { title: 'Another occurrence changed' },
    );
    expect(changed.statusCode).toBe(200);
    const stale = await taskItemApi(owner.accessToken, householdId, 'PUT', `/${first.id}/series`, {
      title: 'Must not overwrite',
      expectedUpdatedAt: first.updatedAt,
      expectedRuleUpdatedAt: first.recurrence.updatedAt,
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe('EDIT_CONFLICT');
    const latest = (await taskApi(owner.accessToken, householdId, 'GET')).json();
    expect(latest.tasks).toHaveLength(series.tasks.length);
    expect(
      latest.tasks.every(
        (task: { recurrenceRuleId: string }) => task.recurrenceRuleId === series.recurrenceRuleId,
      ),
    ).toBe(true);
    expect(latest.tasks.find((task: { id: string }) => task.id === first.id).title).toBe(
      'Shared series',
    );
    expect(latest.tasks.find((task: { id: string }) => task.id === series.tasks[1]!.id).title).toBe(
      'Another occurrence changed',
    );
  });

  test('atomically splits this_and_following while preserving historical rows', async () => {
    const owner = await insertActor('scope-split-owner');
    const householdId = await createHousehold(owner.accessToken);
    const series = await createDailySeries(owner, householdId, 'Old series');
    const member = await insertActor('scope-split-member');
    await addMemberViaDb(householdId, member);
    const split = series.tasks[3]!;
    const historicalBefore = await withDatabase(
      async (client) =>
        (
          await client.query(
            `SELECT "id", "title", "status", "updated_at" FROM "tasks"
         WHERE "recurrence_rule_id" = $1 AND "occurrence_date" < $2::date ORDER BY "occurrence_date"`,
            [series.recurrenceRuleId, split.occurrenceDate],
          )
        ).rows,
    );

    const response = await taskItemApi(
      member.accessToken,
      householdId,
      'PUT',
      `/${split.id}/series`,
      {
        title: 'New weekday series',
        recurrence: {
          freq: 'weekly',
          byWeekday: [1, 3, 5],
          startsOn: split.occurrenceDate,
          count: 4,
          timezone: 'UTC',
          startTimeLocal: '08:00',
        },
      },
    );
    expect(response.statusCode).toBe(200);
    const newRuleId = (response.json() as { recurrenceRuleId: string }).recurrenceRuleId;

    const state = await withDatabase(async (client) => {
      const oldRule = await client.query(
        `SELECT "ends_on"::text AS "ends_on" FROM "recurrence_rules" WHERE "id" = $1`,
        [series.recurrenceRuleId],
      );
      const newRule = await client.query(
        `SELECT "starts_on"::text AS "starts_on", "by_weekday" FROM "recurrence_rules" WHERE "id" = $1`,
        [newRuleId],
      );
      const oldFuture = await client.query(
        `SELECT "id" FROM "tasks" WHERE "recurrence_rule_id" = $1 AND "occurrence_date" >= $2::date`,
        [series.recurrenceRuleId, split.occurrenceDate],
      );
      const newTasks = await client.query(
        `SELECT "id", "title" FROM "tasks" WHERE "recurrence_rule_id" = $1 ORDER BY "occurrence_date"`,
        [newRuleId],
      );
      const historicalAfter = await client.query(
        `SELECT "id", "title", "status", "updated_at" FROM "tasks"
         WHERE "recurrence_rule_id" = $1 AND "occurrence_date" < $2::date ORDER BY "occurrence_date"`,
        [series.recurrenceRuleId, split.occurrenceDate],
      );
      return {
        oldRule: oldRule.rows[0],
        newRule: newRule.rows[0],
        oldFuture: oldFuture.rows,
        newTasks: newTasks.rows,
        historicalAfter: historicalAfter.rows,
      };
    });
    const expectedEnd = new Date(`${split.occurrenceDate}T00:00:00.000Z`);
    expectedEnd.setUTCDate(expectedEnd.getUTCDate() - 1);
    expect(state.oldRule.ends_on).toBe(expectedEnd.toISOString().slice(0, 10));
    expect(state.newRule.starts_on).toBe(split.occurrenceDate);
    expect(state.newRule.by_weekday).toEqual([1, 3, 5]);
    expect(state.oldFuture).toHaveLength(0);
    expect(state.newTasks.length).toBeGreaterThan(0);
    expect(state.newTasks.every((task) => task.title === 'New weekday series')).toBe(true);
    expect(state.historicalAfter).toEqual(historicalBefore);
  });

  test('rolls back the old ends_on and future rows when successor creation fails', async () => {
    const owner = await insertActor('scope-rollback-owner');
    const householdId = await createHousehold(owner.accessToken);
    const series = await createDailySeries(owner, householdId, 'Rollback series');
    const split = series.tasks[3]!;
    const before = await withDatabase(async (client) => {
      const rule = await client.query(`SELECT "ends_on" FROM "recurrence_rules" WHERE "id" = $1`, [
        series.recurrenceRuleId,
      ]);
      const future = await client.query(
        `SELECT "id" FROM "tasks" WHERE "recurrence_rule_id" = $1 AND "occurrence_date" >= $2::date ORDER BY "id"`,
        [series.recurrenceRuleId, split.occurrenceDate],
      );
      return { ends_on: rule.rows[0].ends_on, future: future.rows };
    });
    const response = await taskItemApi(
      owner.accessToken,
      householdId,
      'PUT',
      `/${split.id}/series`,
      {
        recurrence: {
          freq: 'daily',
          startsOn: split.occurrenceDate,
          endsOn: '2026-09-01',
          count: 2,
          timezone: 'UTC',
        },
      },
    );
    expect(response.statusCode).toBe(400);
    const after = await withDatabase(async (client) => {
      const rule = await client.query(`SELECT "ends_on" FROM "recurrence_rules" WHERE "id" = $1`, [
        series.recurrenceRuleId,
      ]);
      const future = await client.query(
        `SELECT "id" FROM "tasks" WHERE "recurrence_rule_id" = $1 AND "occurrence_date" >= $2::date ORDER BY "id"`,
        [series.recurrenceRuleId, split.occurrenceDate],
      );
      return { ends_on: rule.rows[0].ends_on, future: future.rows };
    });
    expect(after.ends_on).toEqual(before.ends_on);
    expect(after.future).toEqual(before.future);
  });

  // Regression: changing an occurrence's own time without touching
  // `recurrence` used to leave the successor rule's startTimeLocal on the
  // OLD rule's value, so the edited occurrence showed the new time but every
  // later generated occurrence reverted to the old one.
  test('carries a submitted dueDate time onto the successor rule, not just the edited occurrence', async () => {
    const owner = await insertActor('scope-time-owner');
    const householdId = await createHousehold(owner.accessToken);
    const series = await createDailySeries(owner, householdId, 'Morning series');
    const split = series.tasks[2]!;
    expect(split.title).toBe('Morning series');

    const newDueDate = new Date(`${split.occurrenceDate}T15:30:00.000Z`).toISOString();
    const response = await taskItemApi(
      owner.accessToken,
      householdId,
      'PUT',
      `/${split.id}/series`,
      {
        dueDate: newDueDate,
      },
    );
    expect(response.statusCode).toBe(200);
    const newRuleId = (response.json() as { recurrenceRuleId: string }).recurrenceRuleId;

    const rule = await withDatabase(
      async (client) =>
        (
          await client.query<{ start_time_local: string }>(
            `SELECT "start_time_local" FROM "recurrence_rules" WHERE "id" = $1`,
            [newRuleId],
          )
        ).rows[0]!,
    );
    expect(rule.start_time_local).toBe('15:30');

    // Not just the rule column — a subsequently materialized future
    // occurrence must actually carry the new time, proving generation reads
    // it rather than the split's edited row alone.
    const materializer = app.get(RecurrenceMaterializerService);
    await withDatabase((client) =>
      client.query(`UPDATE "recurrence_rules" SET "materialized_through" = NULL WHERE "id" = $1`, [
        newRuleId,
      ]),
    );
    await materializer.materializeRule(newRuleId);
    const generated = await withDatabase(
      async (client) =>
        (
          await client.query<{ due_date: string }>(
            `SELECT "due_date" FROM "tasks" WHERE "recurrence_rule_id" = $1 AND "occurrence_date" > $2::date ORDER BY "occurrence_date" LIMIT 1`,
            [newRuleId, split.occurrenceDate],
          )
        ).rows[0],
    );
    expect(generated).toBeDefined();
    expect(new Date(generated!.due_date).getUTCHours()).toBe(15);
    expect(new Date(generated!.due_date).getUTCMinutes()).toBe(30);
  });

  // Regression: a regex-valid but calendar-invalid recurrence.endsOn
  // used to reach `new Date(...)` directly, either silently rolling over
  // ("2026-02-30" -> 2026-03-02) or 500ing ("2026-13-45") after the old
  // rule's endsOn/count were already mutated in the same transaction.
  test('rejects a calendar-invalid recurrence.endsOn on the split path with a 400, and rolls back cleanly', async () => {
    const owner = await insertActor('scope-baddate-owner');
    const householdId = await createHousehold(owner.accessToken);
    const series = await createDailySeries(owner, householdId, 'Bad date series');
    const split = series.tasks[3]!;
    const before = await withDatabase(
      async (client) =>
        (
          await client.query(`SELECT "ends_on" FROM "recurrence_rules" WHERE "id" = $1`, [
            series.recurrenceRuleId,
          ])
        ).rows[0],
    );

    const rolledOver = await taskItemApi(
      owner.accessToken,
      householdId,
      'PUT',
      `/${split.id}/series`,
      {
        recurrence: {
          freq: 'daily',
          startsOn: split.occurrenceDate,
          endsOn: '2026-02-30', // does not exist — must not silently become 2026-03-02
          timezone: 'UTC',
        },
      },
    );
    expect(rolledOver.statusCode).toBe(400);
    expect(rolledOver.json().error.code).toBe('VALIDATION_FAILED');
    expect(rolledOver.json().error.details[0]).toMatchObject({
      field: 'recurrence.endsOn',
      codes: ['invalid_date'],
    });

    const impossible = await taskItemApi(
      owner.accessToken,
      householdId,
      'PUT',
      `/${split.id}/series`,
      {
        recurrence: {
          freq: 'daily',
          startsOn: split.occurrenceDate,
          endsOn: '2026-13-45',
          timezone: 'UTC',
        },
      },
    );
    expect(impossible.statusCode).toBe(400);
    expect(impossible.json().error.code).toBe('VALIDATION_FAILED');

    const after = await withDatabase(
      async (client) =>
        (
          await client.query(`SELECT "ends_on" FROM "recurrence_rules" WHERE "id" = $1`, [
            series.recurrenceRuleId,
          ])
        ).rows[0],
    );
    expect(after.ends_on).toEqual(before.ends_on);
  });

  test('applies labelIds to the successor series instead of copying the old labels', async () => {
    const owner = await insertActor('scope-labels-owner');
    const householdId = await createHousehold(owner.accessToken);
    const createLabel = async (name: string): Promise<string> => {
      const response = await (app.getHttpAdapter().getInstance() as any).inject({
        method: 'POST',
        url: `/api/v1/households/${householdId}/labels`,
        headers: {
          authorization: `Bearer ${owner.accessToken}`,
          'content-type': 'application/json',
        },
        payload: { name, color: '#FF8A65' },
      });
      expect(response.statusCode).toBe(201);
      return (response.json() as { id: string }).id;
    };
    const keptLabelId = await createLabel('保留');
    const droppedLabelId = await createLabel('删除');

    const series = await createDailySeries(owner, householdId, 'Labelled series');
    const split = series.tasks[3]!;
    const tagged = await taskItemApi(owner.accessToken, householdId, 'PUT', `/${split.id}`, {
      labelIds: [keptLabelId, droppedLabelId],
    });
    expect(tagged.statusCode).toBe(200);

    // A label from outside the household must never be attachable this way.
    // Checked first: a successful split replaces the occurrence row entirely.
    const rejected = await taskItemApi(
      owner.accessToken,
      householdId,
      'PUT',
      `/${split.id}/series`,
      {
        labelIds: [randomUUID()],
      },
    );
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json().error.details[0].field).toBe('labelIds');

    const response = await taskItemApi(
      owner.accessToken,
      householdId,
      'PUT',
      `/${split.id}/series`,
      {
        title: 'Labelled series',
        labelIds: [keptLabelId],
      },
    );
    expect(response.statusCode).toBe(200);
    const newRuleId = (response.json() as { recurrenceRuleId: string }).recurrenceRuleId;

    const labelIds = await withDatabase(async (client) =>
      (
        await client.query<{ label_id: string }>(
          `SELECT DISTINCT tl."label_id" FROM "task_labels" tl
       JOIN "tasks" t ON t."id" = tl."task_id"
       WHERE t."recurrence_rule_id" = $1`,
          [newRuleId],
        )
      ).rows.map((row) => row.label_id),
    );
    expect(labelIds).toEqual([keptLabelId]);
  });

  test('rejects malformed path ids with 400 rather than a driver-level 500', async () => {
    const owner = await insertActor('scope-param-validation');
    const householdId = await createHousehold(owner.accessToken);

    const badHousehold = await taskItemApi(
      owner.accessToken,
      'not-a-uuid',
      'DELETE',
      `/${randomUUID()}/series?scope=this_only`,
    );
    expect(badHousehold.statusCode).toBe(400);

    const badTask = await taskItemApi(
      owner.accessToken,
      householdId,
      'DELETE',
      '/not-a-uuid/series?scope=this_only',
    );
    expect(badTask.statusCode).toBe(400);
  });

  test('rejects /series for a one-time task', async () => {
    const owner = await insertActor('scope-ordinary-owner');
    const householdId = await createHousehold(owner.accessToken);
    const created = await taskApi(owner.accessToken, householdId, 'POST', {
      title: 'One time only',
    });
    const taskId = (created.json() as { id: string }).id;
    const response = await taskItemApi(
      owner.accessToken,
      householdId,
      'DELETE',
      `/${taskId}/series?scope=this_only`,
    );
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  test('returns 404 across households and 403 for a member editing another creator series', async () => {
    const owner = await insertActor('scope-auth-owner');
    const member = await insertActor('scope-auth-member');
    const otherOwner = await insertActor('scope-auth-other');
    const householdId = await createHousehold(owner.accessToken);
    const otherHouseholdId = await createHousehold(otherOwner.accessToken);
    await addMemberViaDb(householdId, member);
    const series = await createDailySeries(owner, householdId, 'Protected series');

    const crossHousehold = await taskItemApi(
      otherOwner.accessToken,
      otherHouseholdId,
      'DELETE',
      `/${series.tasks[0]!.id}/series?scope=this_only`,
    );
    expect(crossHousehold.statusCode).toBe(404);
    const forbidden = await taskItemApi(
      member.accessToken,
      householdId,
      'DELETE',
      `/${series.tasks[0]!.id}/series?scope=this_and_following`,
    );
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json().error.code).toBe('FORBIDDEN');
  });
});
