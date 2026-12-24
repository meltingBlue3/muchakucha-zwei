import { statusLabel, priorityLabel } from './task-utils';
import { useTranslation } from '../../i18n';
import { DraftNotice } from '../../ui/draft-notice';
import { useWorkspaceState } from '../../ui/workspace-state';
import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import Calendar from 'lucide-react-native/icons/calendar';
import CircleCheck from 'lucide-react-native/icons/circle-check';
import Flag from 'lucide-react-native/icons/flag';
import Repeat from 'lucide-react-native/icons/repeat';
import Tag from 'lucide-react-native/icons/tag';
import TextAlignStart from 'lucide-react-native/icons/text-align-start';
import Users from 'lucide-react-native/icons/users';
import X from 'lucide-react-native/icons/x';
import { useTheme } from '@shopify/restyle';
import type { CreateTaskDto, TaskResponseDto } from '@muchakucha/api-client';
import type { Theme } from '../../ui/theme';
import { Stack, Text, FormActions } from '../../ui/primitives';
import {
  ChoiceField,
  FormRow,
  FormSection,
  ROW_CONTENT_INSET,
  RowMessage,
  rowIcon,
  useComposeInputStyles,
} from '../../ui/compose-rows';
import { DateField } from '../../ui/date-field';
import { toDateValue, toTimeValue } from '../../ui/date-values';
import { LabelPicker } from '../labels/label-picker';
import { focusFieldOnOpen } from '../../platform/keyboard/focus-on-open';
import { RecurrenceField } from '../recurrence/recurrence-field';
import { useCurrentUser } from '../auth/use-current-user';
import { ReminderField } from '../reminders/reminder-field';
import {
  alarmValue,
  choiceFromValue,
  choiceValue,
  DEFAULT_REMINDER,
  fitChoice,
  isOwnTask,
  sameChoice,
  type AlarmOptionValue,
  type ReminderOptionValue,
} from '../reminders/reminder-rules';
import {
  followStartDate,
  recurrenceErrorsFromApi,
  type RecurrenceErrorKey,
  recurrenceInputFromResponse,
  type RecurrenceInput,
} from '../recurrence/recurrence-options';

const STATUSES = ['pending', 'in_progress', 'completed'] as const;

const UNASSIGNED = '__unassigned__';

const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;

interface MemberOption {
  userId: string;
  displayName: string;
}

export interface TaskInput {
  title: string;
  description: string;
  status: string;
  priority: string;
  assigneeIds: string[];
  dueDate: string;
  /** Local "HH:MM" on the due date, or '' for a date without a time. */
  dueTime: string;
  recurrence: RecurrenceInput | null;
}

const EMPTY_TASK: TaskInput = {
  title: '',
  description: '',
  status: 'pending',
  priority: 'medium',
  assigneeIds: [],
  dueDate: '',
  dueTime: '',
  recurrence: null,
};

interface TaskFormProps {
  draftKey?: string;
  initial?: TaskResponseDto;
  members: MemberOption[];
  /**
   * `data.myReminder` carries the person's own reminder. An edit also says
   * whether anything shared changed, so a reminder alone is not saved as an edit.
   */
  onSubmit: (data: CreateTaskDto, edit: { contentChanged: boolean }) => Promise<void>;
  onCancel: () => void;
  submitLabel: string;
  isSubmitting: boolean;
  householdId?: string;
  selectedLabelIds?: string[];
  onLabelChange?: (labelIds: string[]) => void;
}

/** The form as a saved task opens it. Assignees who left the household are dropped. */
function taskInputFrom(initial: TaskResponseDto, members: MemberOption[]): TaskInput {
  // The picker only offers current members, so a stale ID would be invisible
  // and unremovable yet fail server-side validation on every save.
  const currentMemberIds = new Set(members.map((m) => m.userId));
  return {
    title: initial.title,
    description: initial.description ?? '',
    status: initial.status,
    priority: initial.priority,
    assigneeIds: (initial.assigneeIds ?? []).filter((uid) => currentMemberIds.has(uid)),
    ...dueFields(initial.dueDate),
    recurrence: recurrenceInputFromResponse(initial.recurrence),
  };
}

/** Splits a stored due instant into the local date and, unless it is midnight, time. */
function dueFields(iso: string | null | undefined): Pick<TaskInput, 'dueDate' | 'dueTime'> {
  const date = iso ? new Date(iso) : null;
  if (date === null || Number.isNaN(date.getTime())) return { dueDate: '', dueTime: '' };
  const time = toTimeValue(date);
  return { dueDate: toDateValue(date), dueTime: time === '00:00' ? '' : time };
}

export function TaskForm({
  draftKey,
  initial,
  members,
  onSubmit,
  onCancel,
  submitLabel,
  isSubmitting,
  householdId,
  selectedLabelIds,
  onLabelChange,
}: TaskFormProps) {
  const { t } = useTranslation(['tasks', 'shared', 'editConflict', 'picker']);
  const activeTheme = useTheme<Theme>();
  const inputs = useComposeInputStyles();
  // A brand-new task's due date starts empty (`EMPTY_TASK.dueDate`), and the
  // server ignores the top-level `dueDate` entirely once `recurrence` is
  // present (each occurrence's own due date is derived from the rule's
  // walk instead — see TasksService.create). Coupling the picker's anchor
  // to the due-date field was therefore both pointless and actively broken:
  // an empty due date produced `startsOn: ''`, which fails the server's
  // `startsOn` format validation on every recurring create. Scoped to
  // create only — an existing recurring task's due date is a real,
  // independently-editable field and must not move the repeat rule's anchor.
  const isCreate = initial === undefined;
  // The /series endpoint has no way to detach an occurrence into a
  // standalone item — selecting 不重复 here omits `recurrence` from the
  // payload, which the server reads as "unchanged" and just continues the
  // series. Disable the option entirely for an already-recurring task
  // rather than accept an edit that silently does nothing; 结束此重复 on
  // the rule detail screen is the real way to stop it.
  const isExistingRecurring = initial !== undefined && initial.recurrence !== null;
  const [todayIso] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  const [form, setForm] = useWorkspaceState<TaskInput>(draftKey, () =>
    initial ? taskInputFrom(initial, members) : { ...EMPTY_TASK },
  );
  const baseline = useMemo(
    () => (initial ? taskInputFrom(initial, members) : null),
    [initial, members],
  );
  // Drafts of their own, so the shape of saved form drafts stays as it was.
  const [reminder, setReminder] = useWorkspaceState<ReminderOptionValue>(
    draftKey === undefined ? undefined : `${draftKey}:reminder`,
    () => choiceValue(initial?.myReminder ?? DEFAULT_REMINDER),
  );
  const [alarm, setAlarm] = useWorkspaceState<AlarmOptionValue>(
    draftKey === undefined ? undefined : `${draftKey}:alarm`,
    () => alarmValue(initial?.myReminder ?? DEFAULT_REMINDER),
  );
  const userId = useCurrentUser()?.id ?? '';
  const [saveFailed, setSaveFailed] = useState(false);
  const [titleInvalid, setTitleInvalid] = useState(false);
  const titleError = titleInvalid ? t('titleRequired') : null;
  const titleInput = useRef<TextInput>(null);
  const titleErrorId = `task-title-error-${useId()}`;
  const [recurrenceErrors, setRecurrenceErrors] = useState<Record<string, RecurrenceErrorKey>>({});

  // Existing repeats keep their anchor even when this occurrence moves or
  // loses its due date. Other tasks use a nonempty default for the picker.
  const recurrenceStart =
    initial?.recurrence?.startsOn ?? (isCreate || form.dueDate === '' ? todayIso : form.dueDate);

  const updateField = useCallback(
    <K extends keyof TaskInput>(key: K, value: TaskInput[K]) => {
      setForm((prev) => ({ ...prev, [key]: value }));
      setSaveFailed(false);
      if (key === 'title' && typeof value === 'string' && value.trim() !== '')
        setTitleInvalid(false);
      if (key === 'recurrence' || key === 'dueDate') setRecurrenceErrors({});
    },
    [setForm],
  );

  const handleSubmit = useCallback(async () => {
    if (form.title.trim().length === 0) {
      setTitleInvalid(true);
      titleInput.current?.focus();
      return;
    }
    // A new task's rule carries its own start, chosen on the custom repeat page.
    const ruleStart =
      isCreate && form.recurrence !== null ? form.recurrence.startsOn : recurrenceStart;
    if (form.recurrence?.endsOn !== undefined && form.recurrence.endsOn <= ruleStart) {
      setRecurrenceErrors({ 'recurrence.endsOn': 'endOrder' });
      return;
    }

    const data: CreateTaskDto = {
      title: form.title.trim(),
      status: form.status,
      priority: form.priority,
      ...(form.recurrence === null ? {} : { recurrence: form.recurrence }),
    };

    // Always include optional fields so the backend can clear them
    // (the update endpoint treats absent/undefined as "no change").
    data.description = (form.description ?? '').trim();
    data.assigneeIds = form.assigneeIds;
    if (form.dueDate !== '') {
      // Convert through new Date() so the local date and time map to UTC —
      // never hardcode Z, which would treat them as UTC. No time is midnight.
      data.dueDate = new Date(`${form.dueDate}T${form.dueTime || '00:00'}:00`).toISOString();
    } else {
      data.dueDate = ''; // clears the due date
    }

    // Without a date the row is hidden and the stored choice is left alone,
    // since on a recurring task it belongs to the whole series.
    const firstRule = isCreate ? form.recurrence : null;
    if (firstRule !== null || form.dueDate !== '') {
      const myReminder = fitChoice(
        choiceFromValue(reminder, alarm),
        firstRule !== null ? !firstRule.startTimeLocal : !form.dueTime,
      );
      if (!isCreate || !sameChoice(myReminder, DEFAULT_REMINDER)) data.myReminder = myReminder;
    }

    try {
      await onSubmit(data, {
        contentChanged: baseline === null || JSON.stringify(form) !== JSON.stringify(baseline),
      });
    } catch (submitError: unknown) {
      const fieldErrors = recurrenceErrorsFromApi(submitError);
      if (Object.keys(fieldErrors).length > 0) {
        setRecurrenceErrors(fieldErrors);
      } else {
        setSaveFailed(true);
      }
    }
  }, [alarm, baseline, form, isCreate, onSubmit, recurrenceStart, reminder]);

  const setRecurrence = useCallback(
    (next: RecurrenceInput | null) => updateField('recurrence', next),
    [updateField],
  );
  const recurringCreate = isCreate && form.recurrence !== null;
  const dueRow =
    recurringCreate && form.recurrence !== null
      ? {
          recurring: true,
          date: form.recurrence.startsOn,
          time: form.recurrence.startTimeLocal ?? '',
          setDate: (date: string) => {
            if (date !== '' && form.recurrence)
              setRecurrence(followStartDate(form.recurrence, date));
          },
          setTime: (time: string) => {
            if (form.recurrence) setRecurrence({ ...form.recurrence, startTimeLocal: time });
          },
          // The first day is required; only the time can be cleared.
          clearable: Boolean(form.recurrence.startTimeLocal),
          clear: () => {
            if (form.recurrence) {
              const { startTimeLocal: _cleared, ...rest } = form.recurrence;
              setRecurrence(rest);
            }
          },
        }
      : {
          recurring: false,
          date: form.dueDate,
          time: form.dueTime ?? '',
          setDate: (date: string) => updateField('dueDate', date),
          // A time alone means today, as in Google Tasks.
          setTime: (time: string) =>
            setForm((prev) => ({ ...prev, dueTime: time, dueDate: prev.dueDate || todayIso })),
          clearable: form.dueDate !== '' || Boolean(form.dueTime),
          clear: () => setForm((prev) => ({ ...prev, dueDate: '', dueTime: '' })),
        };
  const memberNames = new Map(members.map((member) => [member.userId, member.displayName]));
  const assigneeSummary = form.assigneeIds
    .map((id) => memberNames.get(id))
    .filter(Boolean)
    .join('、');
  const status = statusLabel(form.status);
  const priority = priorityLabel(form.priority);

  return (
    <Stack gap={0}>
      {draftKey ? <DraftNotice /> : null}
      <FormRow>
        <TextInput
          ref={titleInput}
          autoFocus={focusFieldOnOpen && initial === undefined}
          editable={!isSubmitting}
          value={form.title}
          onChangeText={(v) => updateField('title', v)}
          placeholder={t('addTitle')}
          placeholderTextColor={activeTheme.colors.inkMuted}
          style={inputs.title}
          maxLength={200}
          accessibilityLabel={t('titleField')}
          aria-invalid={titleError !== null}
          {...(titleError === null
            ? {}
            : { 'aria-describedby': titleErrorId, accessibilityHint: titleError })}
        />
      </FormRow>
      {titleError !== null ? <RowMessage id={titleErrorId}>{titleError}</RowMessage> : null}

      <FormSection>
        {/* One date-and-time row for every task. A new recurring task has no
            single due date (the server derives each occurrence's), so there the
            row sets the rule's first day and its time, the same values as the
            custom repeat page. */}
        <FormRow icon={rowIcon(Calendar)}>
          <DateField
            appearance="plain"
            disabled={isSubmitting}
            value={dueRow.date}
            onChange={dueRow.setDate}
            mode="date"
            placeholder={t('addDueDate')}
            accessibilityLabel={dueRow.recurring ? t('firstDueDate') : t('editConflict:dueDate')}
          />
          <DateField
            appearance="plain"
            align="end"
            disabled={isSubmitting}
            value={dueRow.time}
            onChange={dueRow.setTime}
            mode="time"
            // Beside a full date and the clear button a phone has room for two
            // characters, so a chosen date shortens the prompt.
            placeholder={dueRow.date === '' ? t('addTime') : t('picker:name.time')}
            pickerDefault="09:00"
            accessibilityLabel={dueRow.recurring ? t('occurrenceTime') : t('dueTime')}
          />
          {dueRow.clearable ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={dueRow.recurring ? t('clearOccurrenceTime') : t('clearDueDate')}
              disabled={isSubmitting}
              onPress={dueRow.clear}
              style={({ pressed }) => ({
                width: activeTheme.controlSizes.touchTarget,
                height: activeTheme.controlSizes.touchTarget,
                borderRadius: activeTheme.borderRadii.full,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: pressed
                  ? activeTheme.colors.surfaceMuted
                  : activeTheme.colors.transparent,
              })}
            >
              <X
                size={activeTheme.controlSizes.icon}
                color={activeTheme.colors.inkMuted}
                strokeWidth={activeTheme.controlSizes.iconStroke}
              />
            </Pressable>
          ) : null}
        </FormRow>
        <RecurrenceField
          name={t('recurrenceSetting')}
          icon={rowIcon(Repeat)}
          disabled={isSubmitting}
          disableTurnOff={isExistingRecurring}
          errors={recurrenceErrors}
          onChange={setRecurrence}
          startDate={recurrenceStart}
          ownStart={isCreate}
          value={form.recurrence}
        />
        {dueRow.date !== '' ? (
          <ReminderField
            kind="task"
            own={isOwnTask(
              { assigneeIds: form.assigneeIds, createdBy: initial?.createdBy ?? userId },
              userId,
            )}
            dateOnly={dueRow.time === ''}
            recurring={form.recurrence !== null}
            value={choiceFromValue(reminder, alarm)}
            disabled={isSubmitting}
            onChange={(choice) => {
              setReminder(choiceValue(choice));
              setAlarm(alarmValue(choice));
            }}
          />
        ) : null}
      </FormSection>

      <FormSection>
        <ChoiceField
          name={t('shared:assignee')}
          title={t('shared:assignee')}
          icon={rowIcon(Users)}
          summary={assigneeSummary || t('unassigned')}
          muted={assigneeSummary === ''}
          multiple
          emptyValue={UNASSIGNED}
          options={[
            { value: UNASSIGNED, label: t('unassigned') },
            ...members.map((member) => ({ value: member.userId, label: member.displayName })),
          ]}
          value={form.assigneeIds}
          disabled={isSubmitting}
          onChange={(ids) =>
            updateField(
              'assigneeIds',
              ids.filter((id) => id !== UNASSIGNED),
            )
          }
        />
        <ChoiceField
          name={t('statusField')}
          title={t('editConflict:status')}
          icon={rowIcon(CircleCheck)}
          summary={status}
          options={STATUSES.map((value) => ({ value, label: statusLabel(value) }))}
          value={[form.status]}
          disabled={isSubmitting}
          onChange={([status]) => {
            if (status) updateField('status', status);
          }}
        />
        {form.status === 'cancelled' ? (
          <View
            style={{
              paddingLeft: ROW_CONTENT_INSET,
              flexDirection: 'row',
              alignItems: 'center',
              gap: activeTheme.spacing[2],
            }}
          >
            <Text variant="bodySm" style={{ flex: 1 }}>
              {t('occurrenceCancelled')}
            </Text>
            <Pressable
              accessibilityLabel={t('restoreOccurrence')}
              accessibilityRole="button"
              onPress={() => updateField('status', 'pending')}
              style={({ pressed }) => ({
                justifyContent: 'center',
                minHeight: activeTheme.controlSizes.touchTarget,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Text variant="label" color="link">
                {t('restoreOccurrence')}
              </Text>
            </Pressable>
          </View>
        ) : null}
        <ChoiceField
          name={t('priorityField')}
          title={t('editConflict:priority')}
          icon={rowIcon(Flag)}
          summary={t('prioritySummary', { label: priority })}
          options={PRIORITIES.map((value) => ({ value, label: priorityLabel(value) }))}
          value={[form.priority]}
          disabled={isSubmitting}
          onChange={([priority]) => {
            if (priority) updateField('priority', priority);
          }}
        />
      </FormSection>

      <FormSection>
        <FormRow align="start" icon={rowIcon(TextAlignStart)}>
          <TextInput
            editable={!isSubmitting}
            value={form.description}
            onChangeText={(v) => updateField('description', v)}
            placeholder={t('addDescription')}
            placeholderTextColor={activeTheme.colors.inkMuted}
            style={[
              inputs.row,
              {
                minHeight: activeTheme.spacing[16] + activeTheme.spacing[4],
                textAlignVertical: 'top',
              },
            ]}
            multiline
            numberOfLines={4}
            accessibilityLabel={t('descriptionField')}
          />
        </FormRow>
      </FormSection>

      {householdId !== undefined &&
        selectedLabelIds !== undefined &&
        onLabelChange !== undefined && (
          <FormSection>
            <FormRow align="start" icon={rowIcon(Tag)}>
              <View style={{ flex: 1, paddingVertical: activeTheme.spacing[3] }}>
                <LabelPicker
                  householdId={householdId}
                  selectedLabelIds={selectedLabelIds}
                  onChange={onLabelChange}
                />
              </View>
            </FormRow>
          </FormSection>
        )}

      {saveFailed && (
        <Text
          accessibilityRole="alert"
          variant="bodySm"
          color="destructive"
          style={{ marginTop: activeTheme.spacing[4] }}
        >
          {t('saveNetwork')}
        </Text>
      )}

      <FormActions
        onCancel={onCancel}
        onSubmit={() => void handleSubmit()}
        submitting={isSubmitting}
        submitLabel={submitLabel}
      />
    </Stack>
  );
}
