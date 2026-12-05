# API Implementation

Read this playbook when changing an endpoint, DTO, error code, permission rule, Prisma schema, or migration. It covers the contracts a server change must keep; test selection lives in [testing.md](testing.md). For AI assistant protocols/tools read [assistant.md](assistant.md); for personal reminders/push read [reminders.md](reminders.md).

## Request and response contracts

There are no legacy clients to support. Change `/api/v1` and the current client together when a product rule requires it; regenerate the contract and update callers instead of adding compatibility bypasses. Edit versions are mandatory for tasks, notes, events, and recurrence rules. Recurring occurrence edits also require the rule version. Deletes take the same versions as optional query parameters (labels: name and colour), and a label edit sends that name and colour in its body. The current client always sends them; an unversioned delete or label edit stays unchecked only until installed app builds from before the check are replaced. Adding `recurrence` to a one-time task or event turns it into the first occurrence of a new series. A note's pin and labels are not edits of it: `PUT`/`DELETE …/notes/:noteId/pin` and `PUT …/notes/:noteId/labels` take no edit version and leave `updatedAt` and `updatedBy` as they were, so Prisma's `@updatedAt` is written back explicitly.

`apps/api/src/main.ts` fixes the shapes every module inherits:

- Errors are `{ error: { code, message, details?, retryAfterSeconds? }, requestId }`. Reading `body.code` finds nothing — the code sits at `body.error.code`, in tests as well as in client code.
- A service raises a typed failure by passing a structured body: `throw new NotFoundException({ code: 'NOTE_NOT_FOUND', message: 'Note not found.' })`. Without that body the filter falls back to a generic code derived from the status.
- `ValidationPipe` runs with `whitelist`, `forbidNonWhitelisted`, `forbidUnknownValues`, and `transform`. Failures become `400 VALIDATION_FAILED` with `details` listing each field and its constraint names.
- `/api/v1/auth/*` accepts only `POST` and `OPTIONS`; anything else is rejected with `405 METHOD_NOT_ALLOWED` before routing.
- Logs redact authorization headers, cookies, URLs, and any `password`, `token`, `refreshToken`, or `pendingProof` field. New sensitive fields join that redaction list in the same change.

Every DTO property carries a `class-validator` decorator, and array properties validate their element type with `{ each: true }`. An undecorated property is not merely unvalidated: a value of the wrong shape reaches the service and surfaces as a 500 instead of a 400.

## Rate limits

A global throttler allows 60 requests per minute per client. Authentication routes tighten this per route with `@Throttle`, down to 5 per hour for registration.

Counting is per client address, so a deployment behind a reverse proxy sets `TRUST_PROXY` to the proxy's own address — without it every caller shares one quota. The variable takes explicit IPs or CIDR ranges only; `true` and hostnames fail at startup, since trusting any upstream would let a caller forge `X-Forwarded-For` and mint a fresh quota.

The limiter is bypassed only when `NODE_ENV=test` and `E2E_DISABLE_RATE_LIMITS=true`. A test suite that issues many requests sets both in the app environment; one that does not will start seeing `429 RATE_LIMITED` partway through and fail in a way that looks like a logic bug.

## Permissions

Authorization is a server property. Client guards and hidden buttons are convenience, never the boundary.

Every household-scoped handler resolves the caller's membership first. A caller who is not a member receives `404 HOUSEHOLD_NOT_FOUND`, and a resource belonging to another household receives that resource's own not-found code — existence is not disclosed to a non-member. A member who is authenticated and in scope but lacks the role for an action receives `403 FORBIDDEN`. Follow `src/modules/notes/notes.service.ts` for the ordering of these checks.

The 总览 (`src/modules/overview/`) reads across households without widening access: it resolves the caller's current memberships first and passes only those household ids to `EventsService.listAcross` / `TasksService.listAcross`, which check no membership themselves and must not be called with ids from a request. Each membership's `inOverview` is the member's own choice; when none is chosen, every household counts as chosen, and `GET /households` reports that effective value. Writes always go through each household's own routes.

`src/modules/households/household-policy.ts` holds the governance decisions as pure functions — role change, removal, ownership transfer, owner leave — so services and integration tests share one source. Extend those functions rather than re-deciding a rule inside a service, and keep the staleness, cross-household, and foreign-key checks in the service where the database is available.

## Schema and data

- Schema changes ship with a migration in `apps/api/prisma/migrations/`. Integration setup runs `prisma migrate deploy`, so an uncommitted schema edit fails the suite rather than silently drifting.
- Preserve database constraints and transactions. A rule the database can enforce is enforced there as well as in the service.
- Time points are `timestamptz` in UTC. Calendar dates and recurrence time zones are distinct concepts and stay distinct in the schema, the DTO, and the client.
- Prisma models stay inside the API. Controllers return DTOs; `src/generated/prisma/` is generated output.
- A yearly rule may repeat on a lunar month and day (`recurrence.lunar`). The anchor is part of how the rule repeats, so a request without it repeats on Gregorian dates; the first occurrence is the first lunar date on or after `startsOn`. `occasion` (`birthday`) and `birthYear` describe the series instead: an edit that omits them keeps the rule's, and `null` clears them. [series-marks.ts](../../apps/api/src/modules/recurrence/series-marks.ts) resolves both, and database CHECKs enforce the same combinations.
- A series' labels belong to its rule (`recurrence_rule_labels`), like its `template_*` fields: generated occurrences copy them, an edit to one occurrence relabels that row only, and a series edit writes the successor rule's labels. Assignees have no rule template yet and still come from an instance row.
- A new household gets the starter labels in [starter-labels.ts](../../apps/api/src/modules/labels/starter-labels.ts). Until renamed, a starter stores no name: the API reports its default names in `localizedNames` (and the Chinese one as `name`), apps show the reader's language, and no other label may take one of those names. Renaming a starter to one of its default names restores that. New birthday series (`occasion = 'birthday'`) created without `labelIds` get the `birthday` starter. Owners and admins may rename, recolour or delete any starter, and a deleted one is not recreated.
- Refresh credentials are stored as hashes only (`RefreshToken.tokenHash`). Invitations are account-bound inbox records: every list/response checks the authenticated recipient; an invitation ID alone grants no access.

## Regenerating the contract

Update the DTOs and templates in `apps/api/src/openapi/generate-openapi.ts`, then:

```sh
pnpm openapi:generate   # rewrites packages/api-client
pnpm openapi:check      # regenerates and fails on any diff against HEAD
```

`packages/api-client/` is generated in full, including `openapi.json` and `src/generated/`. Editing it by hand produces a change that the next generation silently discards, and `openapi:check` compares against `HEAD`, so a regenerated client is committed together with the server change.
