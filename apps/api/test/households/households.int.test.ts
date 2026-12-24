import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createApplication } from '../../src/main.js';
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
  username: string;
  displayName: string;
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

async function insertActor(
  username: string,
  displayName: string,
  usernameCanonical?: string,
): Promise<ActorFixture> {
  const userId = randomUUID();
  const sessionId = randomUUID();
  const canonical = usernameCanonical ?? username.trim().normalize('NFC').toLowerCase();
  await withDatabase(async (client) => {
    await client.query(
      `INSERT INTO "User" ("id", "username", "username_canonical", "display_name", "password_hash")
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, username, canonical, displayName, passwordHash],
    );
    await client.query(
      `INSERT INTO "AuthSession" ("id", "user_id", "absolute_ends_at")
       VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '30 days')`,
      [sessionId, userId],
    );
  });
  return {
    userId,
    username,
    displayName,
    accessToken: await jwt.signAsync({ sub: userId, sid: sessionId }),
  };
}

async function createHouseholdViaApi(accessToken: string, name: string): Promise<string> {
  const response = await app
    .getHttpAdapter()
    .getInstance()
    .inject({
      method: 'POST',
      url: '/api/v1/households',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      payload: { name },
    });
  expect(response.statusCode).toBe(201);
  const body = response.json();
  const household = body as { id: string };
  return household.id;
}

async function addMemberViaDb(
  householdId: string,
  actor: ActorFixture,
  role: string = 'MEMBER',
): Promise<void> {
  await withDatabase(async (client) => {
    await client.query(
      `INSERT INTO "memberships" ("user_id", "household_id", "role")
       VALUES ($1, $2, $3)`,
      [actor.userId, householdId, role],
    );
  });
}

async function getHousehold(accessToken: string, householdId: string) {
  return app
    .getHttpAdapter()
    .getInstance()
    .inject({
      method: 'GET',
      url: `/api/v1/households/${encodeURIComponent(householdId)}`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
}

beforeAll(async () => {
  passwordHash = await argon2.hash('households-fixture-password', {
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

describe('household roster API contract', () => {
  let owner: ActorFixture;
  let admin: ActorFixture;
  let member: ActorFixture;
  let outsider: ActorFixture;
  let householdId: string;

  beforeEach(async () => {
    [owner, admin, member, outsider] = await Promise.all([
      insertActor('owner', '家主'),
      insertActor('admin', '管理员'),
      insertActor('member', '普通成员'),
      insertActor('outsider', '无关人员'),
    ]);
    householdId = await createHouseholdViaApi(owner.accessToken, '温暖小家');

    // Add admin and member to the household.
    await addMemberViaDb(householdId, admin, 'ADMIN');
    await addMemberViaDb(householdId, member, 'MEMBER');
  });

  test('returns the household roster for a member', async () => {
    const response = await getHousehold(owner.accessToken, householdId);
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toBeDefined();
    expect(body.id).toBe(householdId);
    expect(body.name).toBe('温暖小家');
    expect(body.ownerMembershipId).toBeDefined();
    expect(body.members).toHaveLength(3);
  });

  test('rejects an outsider (not a member of the household)', async () => {
    const response = await getHousehold(outsider.accessToken, householdId);
    expect(response.statusCode).toBe(404);
    const body = response.json();
    expect(body.error.code).toBe('HOUSEHOLD_NOT_FOUND');
  });

  test('returns 404 for a non-existent household ID', async () => {
    const response = await getHousehold(owner.accessToken, randomUUID());
    expect(response.statusCode).toBe(404);
  });

  test('sorts members in the canonical total order', async () => {
    const response = await getHousehold(owner.accessToken, householdId);
    expect(response.statusCode).toBe(200);
    const body = response.json();
    const members: Array<{ role: string; isCurrentUser: boolean; displayName: string }> =
      body.members;

    // Total order: OWNER -> ADMIN -> MEMBER; current user first within role.
    expect(members[0]!.role).toBe('OWNER');
    expect(members[0]!.isCurrentUser).toBe(true);
    expect(members[0]!.displayName).toBe('家主');

    // Admin comes before member.
    const adminIndex = members.findIndex((m) => m.role === 'ADMIN');
    const memberIndex = members.findIndex((m) => m.role === 'MEMBER');
    expect(adminIndex).toBeLessThan(memberIndex);
  });

  test('places the current user first within their own role', async () => {
    // Admin views the household — admin should appear first within ADMIN role.
    const response = await getHousehold(admin.accessToken, householdId);
    expect(response.statusCode).toBe(200);
    const body = response.json();
    const members: Array<{ role: string; isCurrentUser: boolean; displayName: string }> =
      body.members;

    // First should be owner (role takes priority).
    expect(members[0]!.role).toBe('OWNER');
    expect(members[0]!.isCurrentUser).toBe(false);

    // Second should be admin (current user within ADMIN role).
    expect(members[1]!.role).toBe('ADMIN');
    expect(members[1]!.isCurrentUser).toBe(true);
    expect(members[1]!.displayName).toBe('管理员');

    // Third should be member.
    expect(members[2]!.role).toBe('MEMBER');
  });

  test('does not return members in cross-household queries', async () => {
    // Create a second household owned by owner.
    const householdB = await createHouseholdViaApi(owner.accessToken, '第二家庭');

    // Get roster for household A — it should only contain members of household A.
    const response = await getHousehold(owner.accessToken, householdId);
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.id).toBe(householdId);

    // The admin and member actors are only members of householdId, not householdB.
    const householdBResponse = await getHousehold(owner.accessToken, householdB);
    expect(householdBResponse.statusCode).toBe(200);
    const householdBBody = householdBResponse.json();
    expect(householdBBody.members).toHaveLength(1); // Only the owner who created it.
  });

  test('rejects a household with no ownerMembershipId as inconsistent', async () => {
    // Directly nullify the ownerMembershipId to simulate inconsistency.
    await withDatabase(async (client) => {
      await client.query(`UPDATE "households" SET "owner_membership_id" = NULL WHERE "id" = $1`, [
        householdId,
      ]);
    });

    const response = await getHousehold(owner.accessToken, householdId);
    // The service should return null for inconsistent state, which the controller
    // maps to 404.
    expect(response.statusCode).toBe(404);
  });

  test('tie-breaks displayName with canonical username ascending', async () => {
    // Add two members with the same display name but different usernames.
    const tieA = await insertActor('aaa', '相同昵称', 'aaa');
    const tieB = await insertActor('bbb', '相同昵称', 'bbb');
    await addMemberViaDb(householdId, tieA, 'MEMBER');
    await addMemberViaDb(householdId, tieB, 'MEMBER');

    const response = await getHousehold(owner.accessToken, householdId);
    expect(response.statusCode).toBe(200);
    const body = response.json();
    const members: Array<{ displayName: string; username: string }> = body.members;

    // Find the two tied members.
    const tiedMembers = members.filter((m) => m.displayName === '相同昵称');
    expect(tiedMembers).toHaveLength(2);
    // Lower canonical username ('aaa') should come first.
    expect(tiedMembers[0]!.username).toBe('aaa');
    expect(tiedMembers[1]!.username).toBe('bbb');
  });

  test('requires a valid active access-token session', async () => {
    // No auth header.
    const missing = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: 'GET',
        url: `/api/v1/households/${encodeURIComponent(householdId)}`,
      });
    // Non-existent subject.
    const nonexistent = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: 'GET',
        url: `/api/v1/households/${encodeURIComponent(householdId)}`,
        headers: {
          authorization: `Bearer ${await jwt.signAsync({ sub: randomUUID(), sid: randomUUID() })}`,
        },
      });
    expect([missing.statusCode, nonexistent.statusCode]).toEqual([401, 401]);
  });
});

describe('household rename API contract', () => {
  let owner: ActorFixture;
  let admin: ActorFixture;
  let member: ActorFixture;
  let outsider: ActorFixture;
  let householdId: string;

  beforeEach(async () => {
    [owner, admin, member, outsider] = await Promise.all([
      insertActor('owner-rename', '家主'),
      insertActor('admin-rename', '管理员'),
      insertActor('member-rename', '普通成员'),
      insertActor('outsider-rename', '无关人员'),
    ]);
    householdId = await createHouseholdViaApi(owner.accessToken, '温暖小家');

    await addMemberViaDb(householdId, admin, 'ADMIN');
    await addMemberViaDb(householdId, member, 'MEMBER');
  });

  async function renameHousehold(accessToken: string, id: string, name: string) {
    return app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: 'PATCH',
        url: `/api/v1/households/${encodeURIComponent(id)}`,
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        payload: { name },
      });
  }

  test('allows the owner to rename the household', async () => {
    const response = await renameHousehold(owner.accessToken, householdId, '新家园');
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.name).toBe('新家园');
    expect(body.id).toBe(householdId);
    expect(body.members).toHaveLength(3);

    // Verify the roster endpoint reflects the rename.
    const roster = await getHousehold(owner.accessToken, householdId);
    expect(roster.statusCode).toBe(200);
    expect(roster.json().name).toBe('新家园');
  });

  test('applies trim and NFC normalization to the name', async () => {
    // Combining marks on the same base character — NFC should fold.
    const response = await renameHousehold(owner.accessToken, householdId, '  Café家庭  ');
    expect(response.statusCode).toBe(200);
    expect(response.json().name).toBe('Café家庭');
  });

  test('rejects a non-owner member with 403', async () => {
    const response = await renameHousehold(member.accessToken, householdId, '不该改');
    expect(response.statusCode).toBe(403);
    const body = response.json();
    expect(body.error.code).toBe('INSUFFICIENT_ROLE');
  });

  test('rejects an admin member with 403', async () => {
    const response = await renameHousehold(admin.accessToken, householdId, '也不该改');
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('INSUFFICIENT_ROLE');
  });

  test('rejects an outsider with 404', async () => {
    const response = await renameHousehold(outsider.accessToken, householdId, '试探');
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('HOUSEHOLD_NOT_FOUND');
  });

  test('rejects a non-existent household ID with 404', async () => {
    const response = await renameHousehold(owner.accessToken, randomUUID(), '无名');
    expect(response.statusCode).toBe(404);
  });

  test('rejects an empty name with 400', async () => {
    const response = await renameHousehold(owner.accessToken, householdId, '   ');
    expect(response.statusCode).toBe(400);
    const body = response.json();
    expect(body.error.code).toBe('VALIDATION_FAILED');
  });

  test('rejects a name longer than 40 code points with 400', async () => {
    const tooLong = 'あ'.repeat(41);
    const response = await renameHousehold(owner.accessToken, householdId, tooLong);
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_FAILED');
  });

  test('rejects rename on a household with null ownerMembershipId', async () => {
    await withDatabase(async (client) => {
      await client.query(`UPDATE "households" SET "owner_membership_id" = NULL WHERE "id" = $1`, [
        householdId,
      ]);
    });

    // The actor is still a member but ownerMembershipId is null — service returns null.
    // Controller checks getHousehold which also returns null for inconsistent state.
    const response = await renameHousehold(owner.accessToken, householdId, '无效');
    expect(response.statusCode).toBe(404);
  });

  test('requires a valid active access-token session', async () => {
    const missing = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: 'PATCH',
        url: `/api/v1/households/${encodeURIComponent(householdId)}`,
        headers: { 'content-type': 'application/json' },
        payload: { name: '无权限' },
      });
    const nonexistent = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: 'PATCH',
        url: `/api/v1/households/${encodeURIComponent(householdId)}`,
        headers: {
          authorization: `Bearer ${await jwt.signAsync({ sub: randomUUID(), sid: randomUUID() })}`,
          'content-type': 'application/json',
        },
        payload: { name: '假session' },
      });
    expect([missing.statusCode, nonexistent.statusCode]).toEqual([401, 401]);
  });
});

describe('household path ids', () => {
  test('malformed path ids are rejected with 400 rather than a driver-level 500', async () => {
    const owner = await insertActor('path-owner', '家主');
    const householdId = await createHouseholdViaApi(owner.accessToken, '路径检查');
    const successor = { successorMembershipId: randomUUID() };
    const cases: Array<
      [method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: unknown]
    > = [
      ['GET', '/households/not-a-uuid'],
      ['PATCH', '/households/not-a-uuid', { name: '不应保存' }],
      ['POST', '/households/not-a-uuid/invitations', { username: 'someone' }],
      ['GET', '/households/not-a-uuid/invitations'],
      ['POST', `/households/${householdId}/invitations/not-a-uuid/resend`],
      ['POST', `/households/${householdId}/invitations/not-a-uuid/revoke`],
      ['PATCH', `/households/${householdId}/members/not-a-uuid/role`, { role: 'ADMIN' }],
      ['DELETE', `/households/${householdId}/members/not-a-uuid`],
      ['POST', '/households/not-a-uuid/ownership/transfer', successor],
      ['POST', '/households/not-a-uuid/ownership/leave', successor],
    ];
    for (const [method, path, payload] of cases) {
      const response = await app
        .getHttpAdapter()
        .getInstance()
        .inject({
          method,
          url: `/api/v1${path}`,
          headers: {
            authorization: `Bearer ${owner.accessToken}`,
            ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
          },
          ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
        });
      expect({ method, path, status: response.statusCode }).toEqual({ method, path, status: 400 });
    }
    expect((await getHousehold(owner.accessToken, householdId)).json().name).toBe('路径检查');
  });
});
