# Personal Reminders & Push Implementation

Read this playbook when changing reminder preferences, overrides, upcoming plans, push delivery (Expo, FCM, Web Push), device reconciliation, or Android native alarms. General API contracts live in [api.md](api.md); general client rules live in [client.md](client.md); user-facing setup and limits live in [../development.md](../development.md#提醒与闹铃).

## Server plan and push

[reminders.service.ts](../../apps/api/src/modules/reminders/reminders.service.ts) and [reminder-schedule.ts](../../apps/api/src/modules/reminders/reminder-schedule.ts) share recipient and timing rules across server push and device schedules.

- Settings and overrides belong to the caller. Returning to default deletes an override. Reminder changes neither require nor change the content edit version; assistant tools omit personal `myReminder` data.
- An override on recurring content belongs to its rule and applies to every occurrence. Splitting a rule copies each user's override to the new rule.
- The plan must include unmaterialized upcoming occurrences. Derive them after `materializedThrough`, but exclude dates with any existing instance row, including cancelled or completed rows. Stable rule/date keys survive materialization so the same occurrence cannot be scheduled twice.
- Date-only reminders use the person's configured local reference time in the request time zone, not a default lead time subtracted from UTC midnight. Closed household switches, disabled defaults, and explicit overrides all participate in the server calculation.
- Alarm choice is independent of timing. An off reminder has no alarm override; the plan resolves defaults before returning `alarm` to the device. User-facing limitations live in the [development guide](../development.md#提醒与闹铃).
- [reminder-push.service.ts](../../apps/api/src/modules/reminders/reminder-push.service.ts) recomputes due reminders for active registered sessions and claims each device and occurrence time once. Registrations select Expo, direct Firebase Cloud Messaging, or Web Push. Expo receipts, FCM `UNREGISTERED`, and Web Push `404` or `410` retire invalid registrations. Expired and revoked sessions cannot receive new pushes. A device with native alarms keeps its ringing reminders local.
- Web Push stores the subscription endpoint and encryption keys with the session. Use the same [endpoint allowlist](../../apps/api/src/modules/reminders/web-push-subscription.ts) at registration and before sending. Allow HTTPS without user info or a port on `fcm.googleapis.com`, `*.notify.windows.com`, `web.push.apple.com`, and `updates.push.services.mozilla.com`. Send with redirects disabled. [ADR 0001](../adr/0001-web-push-reminders.md)

## Client reconciliation and native alarms

[reminder-sync.ts](../../apps/client/src/features/reminders/reminder-sync.ts) reconciles the server plan with device registrations. Startup, foreground return, changes to the interface language or households, and relevant successful writes request a sync.

- Reconciliation is idempotent and serialized, with one follow-up run for changes received during a run. Offline failure preserves existing registrations. Only reminder-owned identifiers may be cancelled; content and delivery changes must replace obsolete registrations.
- Builds configured for push obtain an Expo token, or an Android FCM token when direct FCM is enabled. When the API activates push for the session, remove local ordinary reminders and keep Android's selected native alarms. Devices without a push token or server registration keep local scheduling.
- The Web reminder adapters (`apps/client/src/platform/reminders/`) register [public/sw.js](../../apps/client/public/sw.js) at root scope. Request notification permission directly from the button handler before any await. Reuse the subscription if its application server key matches the build's VAPID public key. On a key change, unsubscribe and subscribe again before registering the new endpoint and encryption keys. Signing out unsubscribes the browser. Web delivers ordinary notifications. [ADR 0001](../adr/0001-web-push-reminders.md)
- Sign-out and revoked/replayed sessions clear scheduled notifications, alarms, snoozes, and active ringing; ordinary expiry preserves them. Stable server keys identify recurring occurrences before and after materialization.
- Notification taps open content once. On cold start, session restoration uses the reminder route as its initial destination. A future occurrence without an instance opens the household's Today page.
- Keep runtime SDK imports inside [local-notifications.ts](../../apps/client/src/platform/reminders/local-notifications.ts). It avoids package-root remote-push modules unavailable in some runtimes; verify its SDK subpaths on upgrades. Shared native/Web types belong in a separate module to avoid Metro resolving a platform import back to itself.
- `apps/client/modules/reminder-alarm/` implements Android ringing and snooze. Snoozes stay outside regular reconciliation but participate in cancel-all; expired registrations are removed without catch-up ringing. Missing alarm support falls back to ordinary notifications. Native module changes require a new binary.
- Platform limits and the local-only scheduling tradeoff live in the [development guide](../development.md#提醒与闹铃); pending hardware verification lives in the [roadmap](../roadmap.md#待验收).
