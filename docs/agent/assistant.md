# Assistant Implementation

Read this playbook when changing AI assistant provider protocols, tools, context budgets, action proposals/confirmations, transcription, or client voice input. General API contracts live in [api.md](api.md); general client rules live in [client.md](client.md); user-facing setup lives in [../development.md](../development.md#ai-助手).

## Server protocols, tools, and confirmation

The assistant keeps protocol conversion, bounded execution, and business actions separate. This follows the [ReAct loop](https://arxiv.org/abs/2210.03629); model choice does not change authorization or CRUD semantics.

- [assistant-provider.ts](../../apps/api/src/modules/assistant/assistant-provider.ts) owns provider protocols. Preserve opaque reasoning fields, signatures, and tool-call IDs required for subsequent requests; these belong to replay state, not visible answer text. Verify a complete tool round trip for each protocol.
- [assistant.service.ts](../../apps/api/src/modules/assistant/assistant.service.ts) owns execution and confirmation; [assistant-context.ts](../../apps/api/src/modules/assistant/assistant-context.ts) builds bounded model context from fuller stored history. Read budget values from code. The run budget is checked at call boundaries, so an in-flight request may exceed it; keep per-request timeouts as well.
- [assistant-tools.service.ts](../../apps/api/src/modules/assistant/assistant-tools.service.ts) injects authenticated user and household context, validates parameters, and reuses domain services. Tools expose business actions, never arbitrary SQL, scripts, URLs, or caller-selected actor IDs.
- Lunar dates, festivals, and solar terms reach the model only through tools that use `packages/lunar` (`lunar_calendar`, `find_lunar_dates`); each user message's time prefix carries today's lunar date. `list_recurring_series` computes each series' next date and birthday age from the rule, so reads never generate occurrences. A proposed series moves to the rule's first occurrence, because the events service keeps only the start time of day and the length.
- `japanese_holidays` and `japanese_era_dates` use `packages/wareki`, the same rules as the app calendar. The holiday tool includes substitute and citizens’ holidays and can calculate days from a reference date. The era tool converts Gregorian dates using the day of each era change. Japanese equinox holidays use Japan’s calendar day, which can differ from the Chinese solar term returned by the lunar tools.
- Writes become concrete proposals bound to user, household, parameters, and versions. Confirmation is consumed once, writes run serially, and partial success is reported per action. An edit conflict requires a fresh read and proposal, not replay against a silently updated version.
- Provider sharing grants invocation only. Changing the destination or protocol invalidates continuation of old conversations; revoking sharing, membership, or configuration blocks subsequent use and pending confirmation.
- Treat family content, provider responses, and upstream errors as untrusted data. Credentials stay encrypted on the server; logs retain bounded diagnostics and identifiers, not prompts, raw upstream bodies, or audio. The outbound transport supports HTTP and HTTPS, validates and pins public addresses, and refuses redirects. See [OWASP SSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html).
- Conversation requests carry the device interface language in Accept-Language. The Chinese system prompt asks the model to use the language the user requests or writes in, with the interface language as fallback. Tool results keep their original data and terminology. The API returns a null title for an empty conversation so the client can name it in the current language.
- Transcription reuses provider ownership, encryption, sharing, transport, and usage accounting. Chat and transcription purposes are isolated. The transcription request uses Accept-Language to select Chinese or Japanese recognition. Audio passes through API memory without storage; response limits and accepted formats live in the transcription implementation and DTOs.

## Client voice input

[use-assistant-voice-input.ts](../../apps/client/src/features/assistant/use-assistant-voice-input.ts) owns the attempt lifecycle; `apps/client/src/platform/voice/` owns recording and file access.

- A cancelled attempt's late permission, recording, or transcription result cannot modify the draft. Only append a successful transcript after checking the combined message length; never auto-send or silently truncate it.
- Leaving the page or losing access discards recording; backgrounding or a call during recording submits the captured portion. Ignore background events while merely opening the microphone: Android permission UI itself can produce them.
- Release microphone tracks, temporary files, and Blob URLs on success, cancellation, and departure. Audio is transient, not draft data. Native permissions and recording configuration belong to the platform layer.
- Web needs HTTPS or localhost for the microphone. Native recording formats, interruptions, and actual transcription acceptance require device evidence; pending checks live in the [roadmap](../roadmap.md#待验收).
