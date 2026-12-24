import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createApplication, createOpenApiDocument } from '../main.js';

const repositoryRoot = resolve(import.meta.dirname, '../../../..');
const packageRoot = resolve(repositoryRoot, 'packages/api-client');
const generatedRoot = resolve(packageRoot, 'src/generated');

const modelsSource = `// Generated from openapi.json. Do not edit.
export interface RegisterDto {
  username: string;
  password: string;
  confirmPassword: string;
  platform: 'native' | 'web';
}

export interface RegistrationAcceptedDto {
  code: 'REGISTRATION_ACCEPTED';
  /** Username registration signs in immediately. */
  accessToken: string;
  /** Native-only refresh credential for username registration. */
  refreshToken?: string;
}

export interface LoginDto {
  username: string;
  password: string;
  platform: 'native' | 'web';
}

export interface LoginResponseDto {
  accessToken: string;
  /** Native-only refresh credential. Web responses omit this property. */
  refreshToken?: string;
}

export interface RefreshDto {
  /** Native-only refresh credential. Web requests omit this property. */
  refreshToken?: string;
}

export interface RefreshResponseDto {
  accessToken: string;
  /** Native-only rotated refresh credential. Web responses omit this property. */
  refreshToken?: string;
}

export interface UpdateMeDto {
  displayName: string;
}

export interface CurrentUserDto {
  id: string;
  username: string;
  displayName: string;
}

export interface CreateHouseholdDto {
  /** 1–40 Unicode code points after trim and NFC normalization. */
  name: string;
}

export interface UpdateHouseholdDto {
  /** 1–40 Unicode code points after trim and NFC normalization. */
  name: string;
}

export interface MembershipResponseDto {
  id: string;
  userId: string;
  householdId: string;
  role: 'ADMIN' | 'MEMBER';
}

export interface CreateHouseholdResponseDto {
  id: string;
  name: string;
  ownerMembershipId: string;
  createdAt: string;
  membership: MembershipResponseDto;
}

export interface ListMyHouseholdsItemDto {
  id: string;
  name: string;
  role: 'OWNER' | 'ADMIN' | 'MEMBER';
  memberCount: number;
  ownerMembershipId: string;
  /** Whether your 总览 shows this household. When none of your households is chosen, all of them count as chosen. */
  inOverview: boolean;
  /** When you joined, which keeps each household’s mark in the same order. */
  joinedAt: string;
}

export interface GetHouseholdMemberDto {
  membershipId: string;
  userId: string;
  displayName: string;
  username: string;
  role: 'OWNER' | 'ADMIN' | 'MEMBER';
  isCurrentUser: boolean;
}

export interface GetHouseholdResponseDto {
  id: string;
  name: string;
  ownerMembershipId: string;
  createdAt: string;
  members: GetHouseholdMemberDto[];
}

/** Invite a registered username. */
export interface SendHouseholdInvitationDto {
  username: string;
}

export interface SendHouseholdInvitationResponseDto {
  code: 'INVITATION_SENT';
  message: string;
  invitationId: string;
}

export interface InboxInvitationDto {
  id: string;
  householdName: string;
  inviterDisplayName: string;
  expiresAt: string;
  createdAt: string;
}

export interface InvitationInboxResponseDto {
  invitations: InboxInvitationDto[];
}

export interface AcceptInvitationDto {
  invitationId: string;
}

export interface InvitationListItemDto {
  id: string;
  username: string;
  status: 'pending' | 'expired' | 'accepted' | 'revoked' | 'declined';
  expiresAt: string;
  role: string;
  createdAt: string;
}

export interface ListInvitationsResponseDto {
  invitations: InvitationListItemDto[];
}

export interface ResendInvitationResponseDto {
  code: 'INVITATION_RESENT';
  message: string;
  invitationId: string;
}

export interface RevokeInvitationResponseDto {
  code: 'INVITATION_REVOKED';
  message: string;
}

export interface ChangeMemberRoleDto {
  role: 'ADMIN' | 'MEMBER';
}

export interface TransferOwnershipDto {
  /** Membership ID of the successor who will become the new owner. */
  successorMembershipId: string;
}

export interface LeaveHouseholdDto {
  /** Membership ID of the successor who will become the new owner after the current owner leaves. */
  successorMembershipId: string;
}

export interface CreateEventDto {
  title: string;
  description?: string;
  startTime: string;
  endTime: string;
  allDay?: boolean;
  location?: string;
  recurrence?: RecurrenceDto;
  labelIds?: string[];
  myReminder?: ReminderChoiceDto;
}

export interface UpdateEventDto {
  expectedUpdatedAt: string;
  expectedRuleUpdatedAt?: string;
  labelIds?: string[];

  title?: string;
  description?: string;
  startTime?: string;
  endTime?: string;
  allDay?: boolean;
  location?: string;
  recurrence?: RecurrenceDto;
}

/** A lunar month and day; someone born in a leap month gives the ordinary month. */
export interface LunarAnchorDto {
  month: number;
  /** 30 falls on the 29th in a year whose month is short. */
  day: number;
}

export type RecurrenceOccasion = 'birthday';

export interface RecurrenceDto {
  freq: string;
  interval?: number;
  byWeekday?: number[];
  startsOn: string;
  endsOn?: string;
  count?: number;
  timezone: string;
  startTimeLocal?: string;
  durationMinutes?: number;
  /** Repeats a yearly rule on this lunar month and day; the first occurrence is the first one on or after startsOn. */
  lunar?: LunarAnchorDto;
  /** Marks a yearly series as a birthday. An edit that omits it keeps the value of the series; null clears it. */
  occasion?: RecurrenceOccasion | null;
  /** Year of birth, the lunar year for a lunar birthday. An edit that omits it keeps the value of the series; null clears it. */
  birthYear?: number | null;
}

export interface RecurrenceResponseDto {
  updatedAt: string;
  id: string;
  freq: string;
  interval: number;
  byWeekday: number[];
  startsOn: string;
  endsOn?: string | null;
  count?: number | null;
  timezone: string;
  materializedThrough?: string | null;
  startTimeLocal?: string | null;
  durationMinutes?: number | null;
  lunar: LunarAnchorDto | null;
  occasion: RecurrenceOccasion | null;
  birthYear: number | null;
}

export type SeriesScope = 'this_only' | 'this_and_following';

/** The version a delete was confirmed against; a stale delete returns 409 EDIT_CONFLICT. */
export interface DeleteVersion {
  expectedUpdatedAt: string;
  expectedRuleUpdatedAt?: string;
}

/** Labels have no updatedAt; their name and colour are the version. */
export interface LabelDeleteVersion {
  expectedName: string;
  expectedColor: string;
}

export interface UpdateSeriesDto {
  expectedUpdatedAt: string;
  expectedRuleUpdatedAt: string;

  title?: string;
  description?: string;
  status?: 'pending' | 'in_progress' | 'completed' | 'cancelled';
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  assigneeIds?: string[];
  labelIds?: string[];
  dueDate?: string;
  startTime?: string;
  endTime?: string;
  allDay?: boolean;
  location?: string;
  recurrence?: RecurrenceDto;
}

/**
 * Rule-level edit body. Carries only \`recurrence\` on purpose — a rule-level
 * edit has no selected occurrence, so it must not be able to express
 * instance-level intent (title, status, assignees).
 */
export interface UpdateRecurrenceRuleDto {
  expectedUpdatedAt: string;

  recurrence: RecurrenceDto;
}

export interface SeriesMutationResponseDto {
  recurrenceRuleId: string;
}

export interface RecurrenceRuleListItemDto {
  updatedAt: string;
  id: string;
  kind: 'task' | 'event' | null;
  title: string;
  freq: string;
  interval: number;
  byWeekday: number[];
  startsOn: string;
  endsOn: string | null;
  count: number | null;
  timezone: string;
  startTimeLocal: string | null;
  durationMinutes: number | null;
  lunar: LunarAnchorDto | null;
  occasion: RecurrenceOccasion | null;
  birthYear: number | null;
  nextOccurrenceDate: string | null;
}

export interface RecurrenceRuleListResponseDto {
  rules: RecurrenceRuleListItemDto[];
  total: number;
}

export interface EventResponseDto {
  id: string;
  householdId: string;
  title: string;
  description?: string | null;
  startTime: string;
  endTime: string;
  allDay: boolean;
  location?: string | null;
  recurrenceRuleId?: string | null;
  occurrenceDate?: string | null;
  cancelledAt?: string | null;
  recurrence?: RecurrenceResponseDto | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  labels: LabelResponseDto[];
  /** Your own reminder; a recurring occurrence reports its series. */
  myReminder: ReminderChoiceDto;
}

export interface EventListResponseDto {
  events: EventResponseDto[];
  total: number;
  materializedThrough?: string | null;
}

export interface CreateTaskDto {
  title: string;
  description?: string;
  status?: string;
  priority?: string;
  assigneeIds?: string[];
  labelIds?: string[];
  dueDate?: string;
  recurrence?: RecurrenceDto;
  myReminder?: ReminderChoiceDto;
}

export interface UpdateTaskDto {
  expectedUpdatedAt: string;
  expectedRuleUpdatedAt?: string;
  labelIds?: string[];

  title?: string;
  description?: string;
  status?: string;
  priority?: string;
  assigneeIds?: string[];
  dueDate?: string;
  recurrence?: RecurrenceDto;
}

export interface TaskResponseDto {
  id: string;
  householdId: string;
  title: string;
  description?: string | null;
  status: string;
  priority: string;
  assigneeIds: string[];
  dueDate?: string | null;
  recurrenceRuleId?: string | null;
  occurrenceDate?: string | null;
  recurrence?: RecurrenceResponseDto | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  labels: LabelResponseDto[];
  /** Your own reminder; a recurring occurrence reports its series. */
  myReminder: ReminderChoiceDto;
}

export interface TaskListResponseDto {
  tasks: TaskResponseDto[];
  total: number;
  materializedThrough?: string | null;
}

export interface CreateNoteDto {
  title: string;
  body?: string;
  labelIds?: string[];
  pinned?: boolean;
}

/** Replaces the note's labels; an empty list removes them all. */
export interface NoteLabelsDto {
  labelIds: string[];
}

export interface UpdateNoteDto {
  expectedUpdatedAt: string;

  title?: string;
  body?: string;
}

export interface NoteResponseDto {
  id: string;
  householdId: string;
  title: string;
  body?: string | null;
  createdBy: string;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  /** When the note was pinned for the household; null when it is not. Pinning does not change updatedAt. */
  pinnedAt: string | null;
  /** Changing them does not change updatedAt. */
  labels: LabelResponseDto[];
}

export interface NoteListResponseDto {
  notes: NoteResponseDto[];
  total: number;
}

export interface CreateLabelDto {
  name: string;
  color: string;
}

/** The name and colour read before editing are the label's version. Send both or neither. */
export interface UpdateLabelRequestDto {
  name?: string;
  color?: string;
  expectedName?: string;
  expectedColor?: string;
}

/** The starter label a label began as; new birthdays are tagged with birthday. */
export type LabelSystemKey = 'birthday' | 'chores' | 'shopping' | 'health' | 'outings';

/** A starter label's default name in each interface language. */
export interface LabelNamesDto {
  zh: string;
  ja: string;
}

export interface LabelResponseDto {
  id: string;
  householdId: string;
  name: string;
  color: string;
  systemKey: LabelSystemKey | null;
  /** Set while a starter label keeps its default name: show the reader's language. name then holds the Chinese one. */
  localizedNames: LabelNamesDto | null;
  createdBy: string;
  createdAt: string;
}

export interface LabelUsageDto {
  events: number;
  tasks: number;
  notes: number;
}

/** A recurring series counts once in usage, however many occurrences it has. */
export interface LabelListItemDto extends LabelResponseDto {
  usage: LabelUsageDto;
}

export interface LabelListResponseDto {
  labels: LabelListItemDto[];
  total: number;
}

/** qwen-asr transcribes voice input; the other protocols drive conversations. */
export type ReminderMode = 'default' | 'off' | 'before';

/**
 * Your own reminder for one task or event. \`default\` follows your settings,
 * \`off\` silences it, \`before\` fires \`minutesBefore\` ahead (0 to 10080).
 * \`alarm\` separately chooses whether it rings; responses always carry it.
 */
export interface ReminderChoiceDto {
  mode: ReminderMode;
  /** Required with mode "before"; null otherwise. */
  minutesBefore?: number | null;
  /** Ring like an alarm clock until dismissed; null or omitted follows your settings. Always null with mode "off". */
  alarm?: boolean | null;
}

export interface ReminderSettingsHouseholdDto {
  id: string;
  name: string;
  muted: boolean;
}

export interface ReminderSettingsDto {
  /** Minutes before a task is due; null means no task reminders. */
  taskMinutesBefore: number | null;
  /** Minutes before an event starts; null means no event reminders. */
  eventMinutesBefore: number | null;
  /** Local HH:MM used for date-only tasks and all-day events. */
  dateOnlyTime: string;
  /** Reminders ring like an alarm clock until dismissed, on phones that can. */
  alarm: boolean;
  households: ReminderSettingsHouseholdDto[];
}

/** Replaces all settings at once, so null means "off" rather than "unchanged". */
export interface UpdateReminderSettingsDto {
  taskMinutesBefore: number | null;
  eventMinutesBefore: number | null;
  dateOnlyTime: string;
  alarm: boolean;
  mutedHouseholdIds: string[];
}

/** Which of your households the 总览 shows. At least one stays chosen. */
export interface UpdateOverviewHouseholdsDto {
  /** Households to show in the 总览; every one must be yours. */
  householdIds: string[];
}

export interface OverviewHouseholdsDto {
  householdIds: string[];
}

/** A member of one of the households in the 总览, so its tasks can name their assignees. */
export interface OverviewMemberDto {
  householdId: string;
  userId: string;
  displayName: string;
}

export interface OverviewTaskListResponseDto {
  tasks: TaskResponseDto[];
  total: number;
  materializedThrough?: string | null;
  members: OverviewMemberDto[];
}

export interface UpcomingReminderDto {
  /** Stable across edits of the same occurrence; a series occurrence is keyed by rule and date. */
  key: string;
  kind: 'task' | 'event';
  householdId: string;
  householdName: string;
  /** Null for a series occurrence that has no row yet. */
  itemId: string | null;
  occurrenceDate: string | null;
  title: string;
  /** The due or start time. */
  at: string;
  /** A task without a time, or an all-day event. */
  dateOnly: boolean;
  fireAt: string;
  location: string | null;
  /** Ring like an alarm clock until dismissed, where the phone can; otherwise a notification. */
  alarm: boolean;
}

export interface UpcomingReminderListDto {
  reminders: UpcomingReminderDto[];
}

export interface RegisterReminderPushDto {
  token: string;
  provider?: 'expo' | 'fcm' | 'web';
  /** Required when provider is web. */
  keys?: { p256dh: string; auth: string };
  timeZone: string;
  language: 'zh' | 'ja';
  localAlarms: boolean;
}

export interface ReminderPushStatusDto {
  active: boolean;
}

export type AssistantProtocol = 'openai-compatible' | 'anthropic' | 'qwen-asr';
export interface CreateAssistantProviderDto {
  name: string;
  protocol: AssistantProtocol;
  baseUrl: string;
  model: string;
  visibility: 'private' | 'household';
  apiKey: string;
}
export interface UpdateAssistantProviderDto extends Partial<CreateAssistantProviderDto> {
  expectedUpdatedAt: string;
}
export interface CheckAssistantProviderDto {
  providerId?: string;
  protocol: AssistantProtocol;
  baseUrl: string;
  model: string;
  apiKey?: string;
}
export interface AssistantProviderCheckResponseDto {
  toolCalling: boolean;
  /** Present for a transcription configuration that accepted a short silent recording. */
  transcription?: boolean;
}
export interface AssistantProviderResponseDto {
  id: string;
  name: string;
  protocol: AssistantProtocol;
  baseUrl: string;
  model: string;
  visibility: 'private' | 'household';
  ownedByMe: boolean;
  hasCredential: boolean;
  updatedAt: string;
  usage: AssistantProviderUsageDto | null;
}
export interface AssistantUsageMemberDto { userId: string; displayName: string; requests: number; inputTokens: number; outputTokens: number }
export interface AssistantProviderUsageDto { month: string; requests: number; inputTokens: number; outputTokens: number; members: AssistantUsageMemberDto[] }
export interface AssistantProviderListResponseDto { providers: AssistantProviderResponseDto[] }
export interface CreateAssistantConversationDto { providerId: string }
export interface TranscribeAssistantAudioDto {
  providerId: string;
  mimeType: 'audio/mp4' | 'audio/aac' | 'audio/webm' | 'audio/ogg' | 'audio/wav' | 'audio/mpeg';
  /** Base64 recording without a data: prefix, at most 880,000 characters. */
  audio: string;
}
export interface AssistantTranscriptionResponseDto { text: string }
export interface SendAssistantMessageDto { message: string; timeZone: string; expectedVersion: number }
export interface DecideAssistantActionDto { approvedIds: string[]; expectedVersion: number }
export interface AssistantVisibleMessageDto { role: 'user' | 'assistant' | 'tool'; content: string }
export interface AssistantPendingActionDto { id: string; name: string; arguments: Record<string, unknown> }
export interface AssistantConversationSummaryDto { id: string; title: string | null; updatedAt: string }
export interface AssistantConversationListResponseDto { conversations: AssistantConversationSummaryDto[] }
export interface AssistantConversationResponseDto extends AssistantConversationSummaryDto {
  providerId: string | null;
  version: number;
  state: 'idle' | 'running';
  messages: AssistantVisibleMessageDto[];
  pendingActions: AssistantPendingActionDto[];
}
`;

const clientSource = `// Generated from openapi.json. Do not edit.
import type {
  CreateAssistantProviderDto,
  UpdateAssistantProviderDto,
  CheckAssistantProviderDto,
  AssistantProviderCheckResponseDto,
  AssistantProviderResponseDto,
  AssistantProviderListResponseDto,
  CreateAssistantConversationDto,
  TranscribeAssistantAudioDto,
  AssistantTranscriptionResponseDto,
  SendAssistantMessageDto,
  DecideAssistantActionDto,
  AssistantConversationListResponseDto,
  AssistantConversationResponseDto,
  RegisterDto,
  RegistrationAcceptedDto,
  CreateHouseholdDto,
  CreateHouseholdResponseDto,
  GetHouseholdResponseDto,
  ListMyHouseholdsItemDto,
  LoginDto,
  LoginResponseDto,
  RefreshDto,
  RefreshResponseDto,
  UpdateMeDto,
  CurrentUserDto,
  UpdateHouseholdDto,
  SendHouseholdInvitationDto,
  SendHouseholdInvitationResponseDto,
  InvitationInboxResponseDto,
  AcceptInvitationDto,
  ListInvitationsResponseDto,
  ResendInvitationResponseDto,
  RevokeInvitationResponseDto,
  ChangeMemberRoleDto,
  TransferOwnershipDto,
  LeaveHouseholdDto,
  CreateEventDto,
  UpdateEventDto,
  UpdateSeriesDto,
  SeriesMutationResponseDto,
  SeriesScope,
  DeleteVersion,
  LabelDeleteVersion,
  EventResponseDto,
  EventListResponseDto,
  CreateTaskDto,
  UpdateTaskDto,
  TaskResponseDto,
  TaskListResponseDto,
  CreateNoteDto,
  NoteLabelsDto,
  UpdateNoteDto,
  NoteResponseDto,
  NoteListResponseDto,
  CreateLabelDto,
  UpdateLabelRequestDto,
  LabelResponseDto,
  LabelListResponseDto,
  RecurrenceRuleListItemDto,
  RecurrenceRuleListResponseDto,
  UpdateRecurrenceRuleDto,
  ReminderChoiceDto,
  ReminderSettingsDto,
  UpdateReminderSettingsDto,
  UpcomingReminderListDto,
  RegisterReminderPushDto,
  ReminderPushStatusDto,
  UpdateOverviewHouseholdsDto,
  OverviewHouseholdsDto,
  OverviewTaskListResponseDto,
} from './models';

export class ApiClientError extends Error {
  constructor(readonly status: number, readonly body: unknown) {
    super(\`API request failed with status \${status}.\`);
    this.name = 'ApiClientError';
  }
}

function withQuery(path: string, query: object | undefined): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) if (typeof value === 'string') params.set(key, value);
  const search = params.toString();
  return search === '' ? path : \`\${path}?\${search}\`;
}

export class ApiClient {
  constructor(private readonly baseUrl: string) {}

  async register(body: RegisterDto, signal?: AbortSignal): Promise<RegistrationAcceptedDto> {
    const response = await fetch(\`\${this.baseUrl}/api/v1/auth/register\`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      ...(signal === undefined ? {} : { signal }),
    });
    const payload: unknown = await response.json();
    if (!response.ok) {
      throw new ApiClientError(response.status, payload);
    }
    return payload as RegistrationAcceptedDto;
  }

  async login(body: LoginDto, signal?: AbortSignal): Promise<LoginResponseDto> {
    return this.post('/api/v1/auth/login', body, signal);
  }

  async refresh(body: RefreshDto = {}, signal?: AbortSignal): Promise<RefreshResponseDto> {
    return this.post('/api/v1/auth/refresh', body, signal);
  }

  async logout(accessToken: string, signal?: AbortSignal): Promise<void> {
    await this.authenticated<void>('POST', '/api/v1/auth/logout', accessToken, undefined, signal);
  }

  async getMe(accessToken: string, signal?: AbortSignal): Promise<CurrentUserDto> {
    return this.authenticated<CurrentUserDto>('GET', '/api/v1/users/me', accessToken, undefined, signal);
  }

  async updateMe(
    accessToken: string,
    body: UpdateMeDto,
    signal?: AbortSignal,
  ): Promise<CurrentUserDto> {
    return this.authenticated<CurrentUserDto>('PATCH', '/api/v1/users/me', accessToken, body, signal);
  }

  async createHousehold(
    accessToken: string,
    body: CreateHouseholdDto,
    signal?: AbortSignal,
  ): Promise<CreateHouseholdResponseDto> {
    return this.authenticated<CreateHouseholdResponseDto>(
      'POST',
      '/api/v1/households',
      accessToken,
      body,
      signal,
    );
  }

  async listMyHouseholds(
    accessToken: string,
    signal?: AbortSignal,
  ): Promise<ListMyHouseholdsItemDto[]> {
    return this.authenticated<ListMyHouseholdsItemDto[]>(
      'GET',
      '/api/v1/households',
      accessToken,
      undefined,
      signal,
    );
  }

  async getHousehold(
    accessToken: string,
    householdId: string,
    signal?: AbortSignal,
  ): Promise<GetHouseholdResponseDto> {
    return this.authenticated<GetHouseholdResponseDto>(
      'GET',
      \`/api/v1/households/\${encodeURIComponent(householdId)}\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async updateHousehold(
    accessToken: string,
    householdId: string,
    body: UpdateHouseholdDto,
    signal?: AbortSignal,
  ): Promise<GetHouseholdResponseDto> {
    return this.authenticated<GetHouseholdResponseDto>(
      'PATCH',
      \`/api/v1/households/\${encodeURIComponent(householdId)}\`,
      accessToken,
      body,
      signal,
    );
  }

  async sendHouseholdInvitation(
    accessToken: string,
    householdId: string,
    body: SendHouseholdInvitationDto,
    signal?: AbortSignal,
  ): Promise<SendHouseholdInvitationResponseDto> {
    return this.authenticated<SendHouseholdInvitationResponseDto>(
      'POST',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/invitations\`,
      accessToken,
      body,
      signal,
    );
  }

  async listInvitationInbox(accessToken: string, signal?: AbortSignal): Promise<InvitationInboxResponseDto> {
    return this.authenticated<InvitationInboxResponseDto>('GET', '/api/v1/households/invitations/inbox', accessToken, undefined, signal);
  }

  async declineInvitation(accessToken: string, body: AcceptInvitationDto, signal?: AbortSignal): Promise<void> {
    return this.authenticated<void>('POST', '/api/v1/households/invitations/decline', accessToken, body, signal);
  }

  async acceptInvitation(
    accessToken: string,
    body: AcceptInvitationDto,
    signal?: AbortSignal,
  ): Promise<GetHouseholdResponseDto> {
    return this.authenticated<GetHouseholdResponseDto>(
      'POST',
      '/api/v1/households/invitations/accept',
      accessToken,
      body,
      signal,
    );
  }

  async listInvitations(
    accessToken: string,
    householdId: string,
    signal?: AbortSignal,
  ): Promise<ListInvitationsResponseDto> {
    return this.authenticated<ListInvitationsResponseDto>(
      'GET',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/invitations\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async resendInvitation(
    accessToken: string,
    householdId: string,
    invitationId: string,
    signal?: AbortSignal,
  ): Promise<ResendInvitationResponseDto> {
    return this.authenticated<ResendInvitationResponseDto>(
      'POST',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/invitations/\${encodeURIComponent(invitationId)}/resend\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async revokeInvitation(
    accessToken: string,
    householdId: string,
    invitationId: string,
    signal?: AbortSignal,
  ): Promise<RevokeInvitationResponseDto> {
    return this.authenticated<RevokeInvitationResponseDto>(
      'POST',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/invitations/\${encodeURIComponent(invitationId)}/revoke\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async changeMemberRole(
    accessToken: string,
    householdId: string,
    membershipId: string,
    body: ChangeMemberRoleDto,
    signal?: AbortSignal,
  ): Promise<GetHouseholdResponseDto> {
    return this.authenticated<GetHouseholdResponseDto>(
      'PATCH',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/members/\${encodeURIComponent(membershipId)}/role\`,
      accessToken,
      body,
      signal,
    );
  }

  async removeMember(
    accessToken: string,
    householdId: string,
    membershipId: string,
    signal?: AbortSignal,
  ): Promise<GetHouseholdResponseDto> {
    return this.authenticated<GetHouseholdResponseDto>(
      'DELETE',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/members/\${encodeURIComponent(membershipId)}\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async transferOwnership(
    accessToken: string,
    householdId: string,
    body: TransferOwnershipDto,
    signal?: AbortSignal,
  ): Promise<GetHouseholdResponseDto> {
    return this.authenticated<GetHouseholdResponseDto>(
      'POST',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/ownership/transfer\`,
      accessToken,
      body,
      signal,
    );
  }

  async leaveHouseholdMembership(
    accessToken: string,
    householdId: string,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.authenticated<void>(
      'POST',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/leave\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async leaveHousehold(
    accessToken: string,
    householdId: string,
    body: LeaveHouseholdDto,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.authenticated<void>(
      'POST',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/ownership/leave\`,
      accessToken,
      body,
      signal,
    );
  }

  async createEvent(
    accessToken: string,
    householdId: string,
    body: CreateEventDto,
    signal?: AbortSignal,
  ): Promise<EventResponseDto> {
    return this.authenticated<EventResponseDto>(
      'POST',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/events\`,
      accessToken,
      body,
      signal,
    );
  }

  async listEvents(
    accessToken: string,
    householdId: string,
    startDate?: string,
    endDate?: string,
    recurring?: boolean,
    signal?: AbortSignal,
    expandRecurring?: boolean,
  ): Promise<EventListResponseDto> {
    const params = new URLSearchParams();
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    if (recurring !== undefined) params.set('recurring', recurring ? 'true' : 'false');
    if (expandRecurring !== undefined) params.set('expandRecurring', String(expandRecurring));
    const qs = params.toString();
    return this.authenticated<EventListResponseDto>(
      'GET',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/events\${qs ? \`?\${qs}\` : ''}\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async getEvent(
    accessToken: string,
    householdId: string,
    eventId: string,
    signal?: AbortSignal,
  ): Promise<EventResponseDto> {
    return this.authenticated<EventResponseDto>(
      'GET',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/events/\${encodeURIComponent(eventId)}\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async updateEvent(
    accessToken: string,
    householdId: string,
    eventId: string,
    body: UpdateEventDto,
    signal?: AbortSignal,
  ): Promise<EventResponseDto> {
    return this.authenticated<EventResponseDto>(
      'PUT',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/events/\${encodeURIComponent(eventId)}\`,
      accessToken,
      body,
      signal,
    );
  }

  async deleteEvent(
    accessToken: string,
    householdId: string,
    eventId: string,
    version?: DeleteVersion,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.authenticated<void>(
      'DELETE',
      withQuery(\`/api/v1/households/\${encodeURIComponent(householdId)}/events/\${encodeURIComponent(eventId)}\`, version),
      accessToken,
      undefined,
      signal,
    );
  }

  async updateEventSeries(
    accessToken: string,
    householdId: string,
    eventId: string,
    body: UpdateSeriesDto,
    signal?: AbortSignal,
  ): Promise<SeriesMutationResponseDto> {
    return this.authenticated<SeriesMutationResponseDto>(
      'PUT',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/events/\${encodeURIComponent(eventId)}/series\`,
      accessToken,
      body,
      signal,
    );
  }

  async deleteEventSeries(
    accessToken: string,
    householdId: string,
    eventId: string,
    scope: SeriesScope,
    version?: DeleteVersion,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.authenticated<void>(
      'DELETE',
      withQuery(\`/api/v1/households/\${encodeURIComponent(householdId)}/events/\${encodeURIComponent(eventId)}/series\`, { scope, ...version }),
      accessToken,
      undefined,
      signal,
    );
  }

  async createTask(
    accessToken: string,
    householdId: string,
    body: CreateTaskDto,
    signal?: AbortSignal,
  ): Promise<TaskResponseDto> {
    return this.authenticated<TaskResponseDto>(
      'POST',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/tasks\`,
      accessToken,
      body,
      signal,
    );
  }

  async listTasks(
    accessToken: string,
    householdId: string,
    status?: string,
    priority?: string,
    assigneeId?: string,
    recurring?: boolean,
    signal?: AbortSignal,
  ): Promise<TaskListResponseDto> {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (priority) params.set('priority', priority);
    if (assigneeId) params.set('assigneeId', assigneeId);
    if (recurring !== undefined) params.set('recurring', recurring ? 'true' : 'false');
    const qs = params.toString();
    return this.authenticated<TaskListResponseDto>(
      'GET',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/tasks\${qs ? '?' + qs : ''}\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async getTask(
    accessToken: string,
    householdId: string,
    taskId: string,
    signal?: AbortSignal,
  ): Promise<TaskResponseDto> {
    return this.authenticated<TaskResponseDto>(
      'GET',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/tasks/\${encodeURIComponent(taskId)}\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async updateTask(
    accessToken: string,
    householdId: string,
    taskId: string,
    body: UpdateTaskDto,
    signal?: AbortSignal,
  ): Promise<TaskResponseDto> {
    return this.authenticated<TaskResponseDto>(
      'PUT',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/tasks/\${encodeURIComponent(taskId)}\`,
      accessToken,
      body,
      signal,
    );
  }

  async deleteTask(
    accessToken: string,
    householdId: string,
    taskId: string,
    version?: DeleteVersion,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.authenticated<void>(
      'DELETE',
      withQuery(\`/api/v1/households/\${encodeURIComponent(householdId)}/tasks/\${encodeURIComponent(taskId)}\`, version),
      accessToken,
      undefined,
      signal,
    );
  }

  async updateTaskSeries(
    accessToken: string,
    householdId: string,
    taskId: string,
    body: UpdateSeriesDto,
    signal?: AbortSignal,
  ): Promise<SeriesMutationResponseDto> {
    return this.authenticated<SeriesMutationResponseDto>(
      'PUT',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/tasks/\${encodeURIComponent(taskId)}/series\`,
      accessToken,
      body,
      signal,
    );
  }

  async deleteTaskSeries(
    accessToken: string,
    householdId: string,
    taskId: string,
    scope: SeriesScope,
    version?: DeleteVersion,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.authenticated<void>(
      'DELETE',
      withQuery(\`/api/v1/households/\${encodeURIComponent(householdId)}/tasks/\${encodeURIComponent(taskId)}/series\`, { scope, ...version }),
      accessToken,
      undefined,
      signal,
    );
  }

  // ---- Notes ----

  async createNote(
    accessToken: string,
    householdId: string,
    body: CreateNoteDto,
    signal?: AbortSignal,
  ): Promise<NoteResponseDto> {
    return this.authenticated<NoteResponseDto>(
      'POST',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/notes\`,
      accessToken,
      body,
      signal,
    );
  }

  async listNotes(
    accessToken: string,
    householdId: string,
    signal?: AbortSignal,
  ): Promise<NoteListResponseDto> {
    return this.authenticated<NoteListResponseDto>(
      'GET',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/notes\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async getNote(
    accessToken: string,
    householdId: string,
    noteId: string,
    signal?: AbortSignal,
  ): Promise<NoteResponseDto> {
    return this.authenticated<NoteResponseDto>(
      'GET',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/notes/\${encodeURIComponent(noteId)}\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async updateNote(
    accessToken: string,
    householdId: string,
    noteId: string,
    body: UpdateNoteDto,
    signal?: AbortSignal,
  ): Promise<NoteResponseDto> {
    return this.authenticated<NoteResponseDto>(
      'PUT',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/notes/\${encodeURIComponent(noteId)}\`,
      accessToken,
      body,
      signal,
    );
  }

  async pinNote(
    accessToken: string,
    householdId: string,
    noteId: string,
    signal?: AbortSignal,
  ): Promise<NoteResponseDto> {
    return this.authenticated<NoteResponseDto>(
      'PUT',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/notes/\${encodeURIComponent(noteId)}/pin\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async unpinNote(
    accessToken: string,
    householdId: string,
    noteId: string,
    signal?: AbortSignal,
  ): Promise<NoteResponseDto> {
    return this.authenticated<NoteResponseDto>(
      'DELETE',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/notes/\${encodeURIComponent(noteId)}/pin\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async setNoteLabels(
    accessToken: string,
    householdId: string,
    noteId: string,
    body: NoteLabelsDto,
    signal?: AbortSignal,
  ): Promise<NoteResponseDto> {
    return this.authenticated<NoteResponseDto>(
      'PUT',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/notes/\${encodeURIComponent(noteId)}/labels\`,
      accessToken,
      body,
      signal,
    );
  }

  async deleteNote(
    accessToken: string,
    householdId: string,
    noteId: string,
    version?: DeleteVersion,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.authenticated<void>(
      'DELETE',
      withQuery(\`/api/v1/households/\${encodeURIComponent(householdId)}/notes/\${encodeURIComponent(noteId)}\`, version),
      accessToken,
      undefined,
      signal,
    );
  }

  // ---- Labels ----

  async createLabel(
    accessToken: string,
    householdId: string,
    body: CreateLabelDto,
    signal?: AbortSignal,
  ): Promise<LabelResponseDto> {
    return this.authenticated<LabelResponseDto>(
      'POST',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/labels\`,
      accessToken,
      body,
      signal,
    );
  }

  async listLabels(
    accessToken: string,
    householdId: string,
    signal?: AbortSignal,
  ): Promise<LabelListResponseDto> {
    return this.authenticated<LabelListResponseDto>(
      'GET',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/labels\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async updateLabel(
    accessToken: string,
    householdId: string,
    labelId: string,
    body: UpdateLabelRequestDto,
    signal?: AbortSignal,
  ): Promise<LabelResponseDto> {
    return this.authenticated<LabelResponseDto>(
      'PUT',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/labels/\${encodeURIComponent(labelId)}\`,
      accessToken,
      body,
      signal,
    );
  }

  async deleteLabel(
    accessToken: string,
    householdId: string,
    labelId: string,
    version?: LabelDeleteVersion,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.authenticated<void>(
      'DELETE',
      withQuery(\`/api/v1/households/\${encodeURIComponent(householdId)}/labels/\${encodeURIComponent(labelId)}\`, version),
      accessToken,
      undefined,
      signal,
    );
  }

  // ---- Recurrence rules ----

  async listRecurrenceRules(
    accessToken: string,
    householdId: string,
    signal?: AbortSignal,
  ): Promise<RecurrenceRuleListResponseDto> {
    return this.authenticated<RecurrenceRuleListResponseDto>(
      'GET',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/recurrence-rules\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async getRecurrenceRule(
    accessToken: string,
    householdId: string,
    ruleId: string,
    signal?: AbortSignal,
  ): Promise<RecurrenceRuleListItemDto> {
    return this.authenticated<RecurrenceRuleListItemDto>(
      'GET',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/recurrence-rules/\${encodeURIComponent(ruleId)}\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async updateRecurrenceRule(
    accessToken: string,
    householdId: string,
    ruleId: string,
    body: UpdateRecurrenceRuleDto,
    signal?: AbortSignal,
  ): Promise<SeriesMutationResponseDto> {
    return this.authenticated<SeriesMutationResponseDto>(
      'PUT',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/recurrence-rules/\${encodeURIComponent(ruleId)}\`,
      accessToken,
      body,
      signal,
    );
  }

  async endRecurrenceRule(
    accessToken: string,
    householdId: string,
    ruleId: string,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.authenticated<void>(
      'POST',
      \`/api/v1/households/\${encodeURIComponent(householdId)}/recurrence-rules/\${encodeURIComponent(ruleId)}/end\`,
      accessToken,
      undefined,
      signal,
    );
  }

  async getReminderSettings(accessToken: string, signal?: AbortSignal): Promise<ReminderSettingsDto> {
    return this.authenticated<ReminderSettingsDto>('GET', '/api/v1/users/me/reminder-settings', accessToken, undefined, signal);
  }

  async updateReminderSettings(accessToken: string, body: UpdateReminderSettingsDto, signal?: AbortSignal): Promise<ReminderSettingsDto> {
    return this.authenticated<ReminderSettingsDto>('PUT', '/api/v1/users/me/reminder-settings', accessToken, body, signal);
  }

  async listUpcomingReminders(accessToken: string, timeZone: string, signal?: AbortSignal): Promise<UpcomingReminderListDto> {
    return this.authenticated<UpcomingReminderListDto>('GET', \`/api/v1/users/me/reminders?timeZone=\${encodeURIComponent(timeZone)}\`, accessToken, undefined, signal);
  }

  async registerReminderPush(accessToken: string, body: RegisterReminderPushDto, signal?: AbortSignal): Promise<ReminderPushStatusDto> {
    return this.authenticated<ReminderPushStatusDto>('PUT', '/api/v1/users/me/reminder-push', accessToken, body, signal);
  }

  async unregisterReminderPush(accessToken: string, signal?: AbortSignal): Promise<void> {
    return this.authenticated<void>('DELETE', '/api/v1/users/me/reminder-push', accessToken, undefined, signal);
  }

  async updateOverviewHouseholds(accessToken: string, body: UpdateOverviewHouseholdsDto, signal?: AbortSignal): Promise<OverviewHouseholdsDto> {
    return this.authenticated<OverviewHouseholdsDto>('PUT', '/api/v1/users/me/overview', accessToken, body, signal);
  }

  async listOverviewEvents(
    accessToken: string,
    startDate?: string,
    endDate?: string,
    expandRecurring?: boolean,
    signal?: AbortSignal,
  ): Promise<EventListResponseDto> {
    const params = new URLSearchParams();
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    if (expandRecurring !== undefined) params.set('expandRecurring', String(expandRecurring));
    const qs = params.toString();
    return this.authenticated<EventListResponseDto>('GET', \`/api/v1/users/me/overview/events\${qs ? \`?\${qs}\` : ''}\`, accessToken, undefined, signal);
  }

  async listOverviewTasks(accessToken: string, signal?: AbortSignal): Promise<OverviewTaskListResponseDto> {
    return this.authenticated<OverviewTaskListResponseDto>('GET', '/api/v1/users/me/overview/tasks', accessToken, undefined, signal);
  }

  async setTaskReminder(accessToken: string, householdId: string, taskId: string, body: ReminderChoiceDto, signal?: AbortSignal): Promise<ReminderChoiceDto> {
    return this.authenticated<ReminderChoiceDto>('PUT', \`/api/v1/households/\${encodeURIComponent(householdId)}/tasks/\${encodeURIComponent(taskId)}/my-reminder\`, accessToken, body, signal);
  }

  async setEventReminder(accessToken: string, householdId: string, eventId: string, body: ReminderChoiceDto, signal?: AbortSignal): Promise<ReminderChoiceDto> {
    return this.authenticated<ReminderChoiceDto>('PUT', \`/api/v1/households/\${encodeURIComponent(householdId)}/events/\${encodeURIComponent(eventId)}/my-reminder\`, accessToken, body, signal);
  }

  async listAssistantProviders(accessToken: string, householdId: string, signal?: AbortSignal): Promise<AssistantProviderListResponseDto> {
    return this.authenticated<AssistantProviderListResponseDto>('GET', \`/api/v1/households/\${encodeURIComponent(householdId)}/assistant/providers\`, accessToken, undefined, signal);
  }

  async createAssistantProvider(accessToken: string, householdId: string, body: CreateAssistantProviderDto, signal?: AbortSignal): Promise<AssistantProviderResponseDto> {
    return this.authenticated<AssistantProviderResponseDto>('POST', \`/api/v1/households/\${encodeURIComponent(householdId)}/assistant/providers\`, accessToken, body, signal);
  }

  async checkAssistantProvider(accessToken: string, householdId: string, body: CheckAssistantProviderDto, signal?: AbortSignal): Promise<AssistantProviderCheckResponseDto> {
    return this.authenticated<AssistantProviderCheckResponseDto>('POST', \`/api/v1/households/\${encodeURIComponent(householdId)}/assistant/providers/check\`, accessToken, body, signal);
  }

  async updateAssistantProvider(accessToken: string, householdId: string, providerId: string, body: UpdateAssistantProviderDto, signal?: AbortSignal): Promise<AssistantProviderResponseDto> {
    return this.authenticated<AssistantProviderResponseDto>('PUT', \`/api/v1/households/\${encodeURIComponent(householdId)}/assistant/providers/\${encodeURIComponent(providerId)}\`, accessToken, body, signal);
  }

  async deleteAssistantProvider(accessToken: string, householdId: string, providerId: string, signal?: AbortSignal): Promise<void> {
    return this.authenticated<void>('DELETE', \`/api/v1/households/\${encodeURIComponent(householdId)}/assistant/providers/\${encodeURIComponent(providerId)}\`, accessToken, undefined, signal);
  }

  async transcribeAssistantAudio(accessToken: string, householdId: string, body: TranscribeAssistantAudioDto, signal?: AbortSignal, language?: 'zh' | 'ja'): Promise<AssistantTranscriptionResponseDto> {
    return this.authenticated<AssistantTranscriptionResponseDto>('POST', \`/api/v1/households/\${encodeURIComponent(householdId)}/assistant/transcriptions\`, accessToken, body, signal, language);
  }

  async listAssistantConversations(accessToken: string, householdId: string, signal?: AbortSignal): Promise<AssistantConversationListResponseDto> {
    return this.authenticated<AssistantConversationListResponseDto>('GET', \`/api/v1/households/\${encodeURIComponent(householdId)}/assistant/conversations\`, accessToken, undefined, signal);
  }

  async createAssistantConversation(accessToken: string, householdId: string, body: CreateAssistantConversationDto, signal?: AbortSignal): Promise<AssistantConversationResponseDto> {
    return this.authenticated<AssistantConversationResponseDto>('POST', \`/api/v1/households/\${encodeURIComponent(householdId)}/assistant/conversations\`, accessToken, body, signal);
  }

  async getAssistantConversation(accessToken: string, householdId: string, conversationId: string, signal?: AbortSignal, language?: 'zh' | 'ja'): Promise<AssistantConversationResponseDto> {
    return this.authenticated<AssistantConversationResponseDto>('GET', \`/api/v1/households/\${encodeURIComponent(householdId)}/assistant/conversations/\${encodeURIComponent(conversationId)}\`, accessToken, undefined, signal, language);
  }

  async deleteAssistantConversation(accessToken: string, householdId: string, conversationId: string, signal?: AbortSignal): Promise<void> {
    return this.authenticated<void>('DELETE', \`/api/v1/households/\${encodeURIComponent(householdId)}/assistant/conversations/\${encodeURIComponent(conversationId)}\`, accessToken, undefined, signal);
  }

  async sendAssistantMessage(accessToken: string, householdId: string, conversationId: string, body: SendAssistantMessageDto, signal?: AbortSignal, language?: 'zh' | 'ja'): Promise<AssistantConversationResponseDto> {
    return this.authenticated<AssistantConversationResponseDto>('POST', \`/api/v1/households/\${encodeURIComponent(householdId)}/assistant/conversations/\${encodeURIComponent(conversationId)}/messages\`, accessToken, body, signal, language);
  }

  async decideAssistantAction(accessToken: string, householdId: string, conversationId: string, body: DecideAssistantActionDto, signal?: AbortSignal, language?: 'zh' | 'ja'): Promise<AssistantConversationResponseDto> {
    return this.authenticated<AssistantConversationResponseDto>('POST', \`/api/v1/households/\${encodeURIComponent(householdId)}/assistant/conversations/\${encodeURIComponent(conversationId)}/decision\`, accessToken, body, signal, language);
  }

  private async post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
    const response = await fetch(\`\${this.baseUrl}\${path}\`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      ...(signal === undefined ? {} : { signal }),
    });
    const payload: unknown = await response.json();
    if (!response.ok) {
      throw new ApiClientError(response.status, payload);
    }
    return payload as T;
  }

  private async authenticated<T>(
    method: 'GET' | 'PATCH' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    accessToken: string,
    body?: unknown,
    signal?: AbortSignal,
    language?: 'zh' | 'ja',
  ): Promise<T> {
    const response = await fetch(\`\${this.baseUrl}\${path}\`, {
      method,
      credentials: 'include',
      headers: {
        authorization: \`Bearer \${accessToken}\`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(language === undefined ? {} : { 'accept-language': language }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(signal === undefined ? {} : { signal }),
    });
    const text = await response.text();
    const payload: unknown = text === '' ? undefined : JSON.parse(text);
    if (!response.ok) {
      throw new ApiClientError(response.status, payload);
    }
    return payload as T;
  }
}
`;

const indexSource = `// Generated from openapi.json. Do not edit.
export * from './client';
export * from './models';
`;

async function generate(): Promise<void> {
  process.env.DATABASE_URL ??= 'postgresql://openapi:openapi@127.0.0.1:1/openapi';
  process.env.NODE_ENV = 'test';
  const app = await createApplication({
    ...process.env,
  });
  try {
    const document = createOpenApiDocument(app);
    const registration = document.paths['/api/v1/auth/register']?.post;
    if (registration?.operationId !== 'register') {
      throw new Error('OpenAPI registration operation is missing or has an unstable operationId.');
    }
    if (
      document.components?.schemas?.RegisterDto === undefined ||
      document.components.schemas.RegistrationAcceptedDto === undefined
    ) {
      throw new Error('OpenAPI authentication schemas are missing.');
    }
    if (
      document.components?.schemas?.LoginDto === undefined ||
      document.components.schemas.LoginResponseDto === undefined ||
      document.components.schemas.RefreshDto === undefined ||
      document.components.schemas.RefreshResponseDto === undefined ||
      document.paths['/api/v1/auth/login']?.post?.operationId !== 'login' ||
      document.paths['/api/v1/auth/refresh']?.post?.operationId !== 'refresh' ||
      document.paths['/api/v1/auth/logout']?.post?.operationId !== 'logout'
    ) {
      throw new Error('OpenAPI login, refresh, or logout operations are missing or unstable.');
    }
    if (
      document.paths['/api/v1/users/me']?.get?.operationId !== 'getMe' ||
      document.paths['/api/v1/users/me']?.patch?.operationId !== 'updateMe' ||
      document.components?.schemas?.UpdateMeDto === undefined ||
      document.components.schemas.CurrentUserDto === undefined
    ) {
      throw new Error('OpenAPI current-user operations or schemas are missing or unstable.');
    }
    if (
      document.paths['/api/v1/households']?.post?.operationId !== 'createHousehold' ||
      document.components?.schemas?.CreateHouseholdDto === undefined ||
      document.components.schemas.CreateHouseholdResponseDto === undefined ||
      document.components.schemas.MembershipResponseDto === undefined
    ) {
      throw new Error('OpenAPI household creation operation or schemas are missing or unstable.');
    }
    if (
      document.paths['/api/v1/households']?.get?.operationId !== 'listMyHouseholds' ||
      document.components?.schemas?.ListMyHouseholdsItemDto === undefined
    ) {
      throw new Error('OpenAPI household list operation or schemas are missing or unstable.');
    }
    const getHouseholdPath = document.paths['/api/v1/households/{id}']?.get;
    if (
      getHouseholdPath?.operationId !== 'getHousehold' ||
      getHouseholdPath?.security === undefined ||
      document.components?.schemas?.GetHouseholdResponseDto === undefined ||
      document.components.schemas.GetHouseholdMemberDto === undefined
    ) {
      throw new Error('OpenAPI household roster operation or schemas are missing or unstable.');
    }
    const updateHouseholdPath = document.paths['/api/v1/households/{id}']?.patch;
    if (
      updateHouseholdPath?.operationId !== 'updateHousehold' ||
      updateHouseholdPath?.security === undefined ||
      document.components?.schemas?.UpdateHouseholdDto === undefined ||
      document.components.schemas.GetHouseholdResponseDto === undefined
    ) {
      throw new Error('OpenAPI household rename operation or schemas are missing or unstable.');
    }
    const sendInvitationPath = document.paths['/api/v1/households/{id}/invitations']?.post;
    if (
      sendInvitationPath?.operationId !== 'sendHouseholdInvitation' ||
      sendInvitationPath?.security === undefined ||
      document.components?.schemas?.SendHouseholdInvitationDto === undefined ||
      document.components.schemas.SendHouseholdInvitationResponseDto === undefined
    ) {
      throw new Error('OpenAPI household invitation operation or schemas are missing or unstable.');
    }

    const inboxPath = document.paths['/api/v1/households/invitations/inbox']?.get;
    if (
      inboxPath?.operationId !== 'listInvitationInbox' ||
      inboxPath.security === undefined ||
      document.components?.schemas?.InvitationInboxResponseDto === undefined
    ) {
      throw new Error('OpenAPI invitation inbox operation or schemas are missing.');
    }

    const acceptInvitationPath = document.paths['/api/v1/households/invitations/accept']?.post;
    if (
      acceptInvitationPath?.operationId !== 'acceptInvitation' ||
      acceptInvitationPath?.security === undefined ||
      document.components?.schemas?.AcceptInvitationDto === undefined
    ) {
      throw new Error('OpenAPI invitation accept operation or schemas are missing or unstable.');
    }

    const listInvitationsPath = document.paths['/api/v1/households/{id}/invitations']?.get;
    if (
      listInvitationsPath?.operationId !== 'listInvitations' ||
      listInvitationsPath?.security === undefined ||
      document.components?.schemas?.InvitationListItemDto === undefined ||
      document.components.schemas.ListInvitationsResponseDto === undefined
    ) {
      throw new Error('OpenAPI invitation list operation or schemas are missing or unstable.');
    }

    const resendInvitationPath =
      document.paths['/api/v1/households/{id}/invitations/{invitationId}/resend']?.post;
    if (
      resendInvitationPath?.operationId !== 'resendInvitation' ||
      resendInvitationPath?.security === undefined ||
      document.components?.schemas?.ResendInvitationResponseDto === undefined
    ) {
      throw new Error('OpenAPI invitation resend operation or schemas are missing or unstable.');
    }

    const revokeInvitationPath =
      document.paths['/api/v1/households/{id}/invitations/{invitationId}/revoke']?.post;
    if (
      revokeInvitationPath?.operationId !== 'revokeInvitation' ||
      revokeInvitationPath?.security === undefined ||
      document.components?.schemas?.RevokeInvitationResponseDto === undefined
    ) {
      throw new Error('OpenAPI invitation revoke operation or schemas are missing or unstable.');
    }

    const changeMemberRolePath =
      document.paths['/api/v1/households/{id}/members/{membershipId}/role']?.patch;
    if (
      changeMemberRolePath?.operationId !== 'changeMemberRole' ||
      changeMemberRolePath?.security === undefined ||
      document.components?.schemas?.ChangeMemberRoleDto === undefined
    ) {
      throw new Error('OpenAPI changeMemberRole operation or schemas are missing or unstable.');
    }

    const removeMemberPath =
      document.paths['/api/v1/households/{id}/members/{membershipId}']?.delete;
    if (
      removeMemberPath?.operationId !== 'removeMember' ||
      removeMemberPath?.security === undefined
    ) {
      throw new Error('OpenAPI removeMember operation is missing or unstable.');
    }

    const transferOwnershipPath =
      document.paths['/api/v1/households/{id}/ownership/transfer']?.post;
    if (
      transferOwnershipPath?.operationId !== 'transferOwnership' ||
      transferOwnershipPath?.security === undefined ||
      document.components?.schemas?.TransferOwnershipDto === undefined
    ) {
      throw new Error('OpenAPI transferOwnership operation or schemas are missing or unstable.');
    }

    const leaveHouseholdPath = document.paths['/api/v1/households/{id}/ownership/leave']?.post;
    if (
      leaveHouseholdPath?.operationId !== 'leaveHousehold' ||
      leaveHouseholdPath?.security === undefined ||
      document.components?.schemas?.LeaveHouseholdDto === undefined
    ) {
      throw new Error('OpenAPI leaveHousehold operation or schemas are missing or unstable.');
    }

    const eventSeriesPath =
      document.paths['/api/v1/households/{householdId}/events/{eventId}/series'];
    const taskSeriesPath = document.paths['/api/v1/households/{householdId}/tasks/{taskId}/series'];
    if (
      eventSeriesPath?.put?.operationId !== 'updateEventSeries' ||
      eventSeriesPath.delete?.operationId !== 'deleteEventSeries' ||
      taskSeriesPath?.put?.operationId !== 'updateTaskSeries' ||
      taskSeriesPath.delete?.operationId !== 'deleteTaskSeries' ||
      document.components?.schemas?.UpdateSeriesDto === undefined ||
      document.components.schemas.SeriesMutationResponseDto === undefined
    ) {
      throw new Error('OpenAPI series mutation operations or schemas are missing or unstable.');
    }

    const listRecurrenceRulesPath =
      document.paths['/api/v1/households/{householdId}/recurrence-rules']?.get;
    const recurrenceRuleItemPath =
      document.paths['/api/v1/households/{householdId}/recurrence-rules/{ruleId}'];
    const getRecurrenceRulePath = recurrenceRuleItemPath?.get;
    const updateRecurrenceRulePath = recurrenceRuleItemPath?.put;
    const endRecurrenceRulePath =
      document.paths['/api/v1/households/{householdId}/recurrence-rules/{ruleId}/end']?.post;
    if (
      listRecurrenceRulesPath?.operationId !== 'listRecurrenceRules' ||
      getRecurrenceRulePath?.operationId !== 'getRecurrenceRule' ||
      updateRecurrenceRulePath?.operationId !== 'updateRecurrenceRule' ||
      endRecurrenceRulePath?.operationId !== 'endRecurrenceRule' ||
      document.components?.schemas?.RecurrenceRuleListItemDto === undefined ||
      document.components.schemas.RecurrenceRuleListResponseDto === undefined ||
      document.components.schemas.UpdateRecurrenceRuleDto === undefined
    ) {
      throw new Error('OpenAPI recurrence rule operations or schemas are missing or unstable.');
    }

    const listTasksParams =
      document.paths['/api/v1/households/{householdId}/tasks']?.get?.parameters ?? [];
    const listEventsParams =
      document.paths['/api/v1/households/{householdId}/events']?.get?.parameters ?? [];
    const hasRecurringParam = (parameters: unknown): boolean =>
      Array.isArray(parameters) &&
      parameters.some((parameter) => (parameter as { name?: string }).name === 'recurring');
    if (!hasRecurringParam(listTasksParams) || !hasRecurringParam(listEventsParams)) {
      throw new Error('OpenAPI recurring list filter parameters are missing or unstable.');
    }

    const reminderSettingsPath = document.paths['/api/v1/users/me/reminder-settings'];
    if (
      reminderSettingsPath?.get?.operationId !== 'getReminderSettings' ||
      reminderSettingsPath.put?.operationId !== 'updateReminderSettings' ||
      document.paths['/api/v1/users/me/reminders']?.get?.operationId !== 'listUpcomingReminders' ||
      document.paths['/api/v1/users/me/reminder-push']?.put?.operationId !==
        'registerReminderPush' ||
      document.paths['/api/v1/users/me/reminder-push']?.delete?.operationId !==
        'unregisterReminderPush' ||
      document.paths['/api/v1/households/{householdId}/tasks/{taskId}/my-reminder']?.put
        ?.operationId !== 'setTaskReminder' ||
      document.paths['/api/v1/households/{householdId}/events/{eventId}/my-reminder']?.put
        ?.operationId !== 'setEventReminder' ||
      document.components?.schemas?.ReminderChoiceDto === undefined ||
      document.components.schemas.ReminderSettingsDto === undefined ||
      document.components.schemas.UpdateReminderSettingsDto === undefined ||
      document.components.schemas.RegisterReminderPushDto === undefined ||
      document.components.schemas.ReminderPushStatusDto === undefined ||
      document.components.schemas.UpcomingReminderListDto === undefined
    ) {
      throw new Error('OpenAPI reminder operations or schemas are missing or unstable.');
    }

    if (
      document.paths['/api/v1/users/me/overview']?.put?.operationId !==
        'updateOverviewHouseholds' ||
      document.paths['/api/v1/users/me/overview/events']?.get?.operationId !==
        'listOverviewEvents' ||
      document.paths['/api/v1/users/me/overview/tasks']?.get?.operationId !== 'listOverviewTasks' ||
      document.components?.schemas?.UpdateOverviewHouseholdsDto === undefined ||
      document.components.schemas.OverviewHouseholdsDto === undefined ||
      document.components.schemas.OverviewTaskListResponseDto === undefined
    ) {
      throw new Error('OpenAPI overview operations or schemas are missing or unstable.');
    }

    await mkdir(generatedRoot, { recursive: true });
    await Promise.all([
      writeFile(
        resolve(packageRoot, 'openapi.json'),
        `${JSON.stringify(document, null, 2)}\n`,
        'utf8',
      ),
      writeFile(resolve(generatedRoot, 'models.ts'), modelsSource, 'utf8'),
      writeFile(resolve(generatedRoot, 'client.ts'), clientSource, 'utf8'),
      writeFile(resolve(generatedRoot, 'index.ts'), indexSource, 'utf8'),
    ]);
  } finally {
    await app.close();
  }
}

await generate();
