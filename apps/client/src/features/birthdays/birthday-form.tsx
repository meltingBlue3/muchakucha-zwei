import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { Pressable, Switch, TextInput, View } from 'react-native';
import Cake from 'lucide-react-native/icons/cake';
import CalendarDays from 'lucide-react-native/icons/calendar-days';
import CalendarPlus from 'lucide-react-native/icons/calendar-plus';
import Hash from 'lucide-react-native/icons/hash';
import Tag from 'lucide-react-native/icons/tag';
import { useTheme } from '@shopify/restyle';
import type { CreateEventDto, LabelResponseDto } from '@muchakucha/api-client';

import { i18n, useTranslation } from '../../i18n';
import { focusElement } from '../../platform/keyboard/focus-element';
import { DraftNotice } from '../../ui/draft-notice';
import { FilterOptions } from '../../ui/filter-options';
import {
  FormRow,
  FormSection,
  RowMessage,
  ROW_CONTENT_INSET,
  SummaryRow,
  rowIcon,
  useComposeInputStyles,
} from '../../ui/compose-rows';
import { formatDate } from '../../ui/date-values';
import { FormActions, Stack, Text } from '../../ui/primitives';
import type { Theme } from '../../ui/theme';
import { useDesktopDensity } from '../../ui/use-desktop';
import { useWindowStep, type RouteWindowStep } from '../../ui/window-step';
import { useWorkspaceState, useWorkspaceStore } from '../../ui/workspace-state';
import { focusFieldOnOpen } from '../../platform/keyboard/focus-on-open';
import { LabelPicker } from '../labels/label-picker';
import { deviceTimeZone } from '../recurrence/recurrence-options';
import { ReminderField } from '../reminders/reminder-field';
import {
  alarmValue,
  choiceFromValue,
  choiceValue,
  DEFAULT_REMINDER,
  fitChoice,
  sameChoice,
  type AlarmOptionValue,
  type ReminderOptionValue,
} from '../reminders/reminder-rules';
import {
  ageOn,
  BIRTH_YEAR_MIN,
  birthYearOf,
  birthdayEvents,
  EMPTY_BIRTHDAY,
  formatBirthdayDate,
  nextBirthday,
  NAME_MAX,
  otherBirthday,
  validateBirthday,
  type BirthdayCalendar,
  type BirthdayDraft,
  type BirthdayErrors,
} from './birthday-dates';
import { MonthDayPicker } from './month-day-picker';

/** 农历十月十五：11月23日周一 · 58 岁, the next time a birthday comes round. */
function nextLine(
  calendar: BirthdayCalendar,
  month: number,
  day: number,
  birthYear: number | null,
  todayIso: string,
): string | null {
  const next = nextBirthday(calendar, month, day, todayIso);
  if (next === null) return null;
  const date = formatDate(new Date(`${next}T12:00:00`), { weekday: true });
  const age = ageOn(
    { occasion: 'birthday', birthYear, lunar: calendar === 'lunar' ? { month, day } : null },
    next,
  );
  // A Gregorian date would only repeat itself, so that line names the calendar instead.
  const label =
    calendar === 'lunar'
      ? formatBirthdayDate(calendar, month, day)
      : i18n.t('birthdays:form.solarBirthday');
  return age === null
    ? i18n.t('birthdays:form.nextLine', { label, date })
    : i18n.t('birthdays:form.nextLineAge', { label, date, age: i18n.t('birthdays:age', { age }) });
}

/**
 * 添加生日: whose birthday, lunar or Gregorian, its month and day, and an
 * optional year of birth. With the year known, the other calendar's birthday
 * can be kept as well, so one entry gives a person both.
 */
export function BirthdayForm({
  draftKey,
  people,
  todayIso,
  submitting,
  onSubmit,
  onCancel,
  householdId,
}: {
  draftKey: string;
  /** Names offered as one tap: 我 and the household's members. */
  people: string[];
  todayIso: string;
  submitting: boolean;
  onSubmit(events: CreateEventDto[]): void;
  onCancel(): void;
  /** The household whose labels are offered. */
  householdId: string;
}) {
  const { t } = useTranslation(['birthdays', 'common', 'recurrence']);
  const activeTheme = useTheme<Theme>();
  const inputs = useComposeInputStyles();
  const dense = useDesktopDensity();
  const workspace = useWorkspaceStore();
  const [draft, setDraft] = useWorkspaceState<BirthdayDraft>(
    `${draftKey}:birthday`,
    EMPTY_BIRTHDAY,
  );
  const [reminder, setReminder] = useWorkspaceState<ReminderOptionValue>(
    `${draftKey}:reminder`,
    () => choiceValue(DEFAULT_REMINDER),
  );
  const [alarm, setAlarm] = useWorkspaceState<AlarmOptionValue>(`${draftKey}:alarm`, () =>
    alarmValue(DEFAULT_REMINDER),
  );
  const labelsKey = `${draftKey}:labels`;
  const [labelIds, setLabelIds] = useWorkspaceState<string[]>(labelsKey, []);
  const [labelsLoaded, setLabelsLoaded] = useState(false);
  // The household's birthday label starts chosen. Seeding is not an edit, so
  // an untouched form is still not a draft, and a draft keeps its own choice.
  const chooseBirthdayLabel = useCallback(
    (labels: LabelResponseDto[]) => {
      const birthday = labels.find((label) => label.systemKey === 'birthday');
      workspace.seed(labelsKey, birthday ? [birthday.id] : []);
      setLabelsLoaded(true);
    },
    [labelsKey, workspace],
  );
  const [errors, setErrors] = useState<BirthdayErrors>({});
  const [picking, setPicking] = useState(false);
  const [timeZoneError, setTimeZoneError] = useState(false);
  const dateTrigger = useRef<View>(null);
  const nameErrorId = useId();
  const yearErrorId = useId();

  const update = useCallback(
    (patch: Partial<BirthdayDraft>) => {
      setDraft((current) => ({ ...current, ...patch }));
      setErrors((current) => {
        const next = { ...current };
        if ('name' in patch) delete next.name;
        if ('month' in patch || 'day' in patch) delete next.date;
        if ('birthYearText' in patch) delete next.birthYear;
        return next;
      });
    },
    [setDraft],
  );

  const chooseCalendar = (value: string) => {
    // A month and day mean something else in the other calendar, so they are chosen again.
    if (value !== draft.calendar)
      update({ calendar: value as BirthdayCalendar, month: 0, day: 0, alsoOther: false });
  };

  const step = useMemo<RouteWindowStep | null>(
    () =>
      picking
        ? {
            title: t(
              draft.calendar === 'lunar' ? 'form.pickerTitle.lunar' : 'form.pickerTitle.solar',
            ),
            onClose: () => setPicking(false),
            onReturn: () => focusElement(dateTrigger.current),
            content: (
              <MonthDayPicker
                calendar={draft.calendar}
                month={draft.month}
                day={draft.day}
                onCancel={() => setPicking(false)}
                onDone={(month, day) => {
                  update({ month, day });
                  setPicking(false);
                }}
              />
            ),
          }
        : null,
    [draft.calendar, draft.day, draft.month, picking, t, update],
  );
  const inWindow = useWindowStep(step);

  const birthYear = birthYearOf(draft);
  const other = otherBirthday(draft);
  const chosen = draft.month !== 0 && draft.day !== 0;
  const preview = [
    chosen ? nextLine(draft.calendar, draft.month, draft.day, birthYear, todayIso) : null,
    draft.alsoOther && other !== null
      ? nextLine(other.calendar, other.month, other.day, other.year, todayIso)
      : null,
  ].filter((line): line is string => line !== null);

  const submit = () => {
    const found = validateBirthday(draft, todayIso);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const timezone = deviceTimeZone();
    setTimeZoneError(timezone === null);
    if (timezone === null) return;
    const choice = fitChoice(choiceFromValue(reminder, alarm), true);
    // Until the labels have loaded, nothing was chosen: leaving them out lets the server add the birthday label.
    const chosenLabels = labelsLoaded || workspace.has(labelsKey) ? labelIds : undefined;
    onSubmit(
      birthdayEvents(
        draft,
        todayIso,
        timezone,
        sameChoice(choice, DEFAULT_REMINDER) ? undefined : choice,
        chosenLabels,
      ),
    );
  };

  const calendars: Array<{ value: BirthdayCalendar; label: string; name: string }> = [
    { value: 'lunar', label: t('form.calendars.lunar'), name: t('form.calendars.lunarName') },
    { value: 'solar', label: t('form.calendars.solar'), name: t('form.calendars.solarName') },
  ];
  const nameError = errors.name ? t('form.errors.name') : undefined;
  const yearError = errors.birthYear
    ? t('form.errors.birthYear', { min: BIRTH_YEAR_MIN })
    : undefined;
  const alsoOtherLabel =
    other === null
      ? ''
      : t(other.calendar === 'solar' ? 'form.alsoOther.solar' : 'form.alsoOther.lunar');
  const textSize = dense ? 'bodySm' : 'body';
  // Content under an icon row starts where that row's text does; a phone also indents rows without an icon.
  const contentInset = dense
    ? activeTheme.layout.desktopControl + activeTheme.spacing[2]
    : ROW_CONTENT_INSET;
  return (
    <Stack gap={0}>
      <DraftNotice />
      <FormRow>
        <TextInput
          autoFocus={focusFieldOnOpen}
          editable={!submitting}
          value={draft.name}
          onChangeText={(name) => update({ name })}
          placeholder={t('form.name')}
          placeholderTextColor={activeTheme.colors.inkMuted}
          style={inputs.title}
          maxLength={NAME_MAX}
          accessibilityLabel={t('form.name')}
          aria-invalid={nameError !== undefined}
          {...(nameError === undefined
            ? {}
            : { 'aria-describedby': nameErrorId, accessibilityHint: nameError })}
        />
      </FormRow>
      {nameError !== undefined ? <RowMessage id={nameErrorId}>{nameError}</RowMessage> : null}
      {people.length ? (
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={t('form.people')}
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: activeTheme.spacing[2],
            paddingLeft: dense ? 0 : ROW_CONTENT_INSET,
            paddingBottom: activeTheme.spacing[3],
          }}
        >
          {people.map((person) => {
            const selected = draft.name.trim() === person;
            return (
              <Pressable
                key={person}
                accessibilityRole="radio"
                accessibilityLabel={person}
                accessibilityState={{ checked: selected }}
                aria-checked={selected}
                disabled={submitting}
                onPress={() => update({ name: person })}
                style={({ pressed }) => ({
                  minHeight: activeTheme.controlSizes.compact,
                  justifyContent: 'center',
                  paddingHorizontal: activeTheme.spacing[3],
                  borderRadius: activeTheme.borderRadii.full,
                  borderWidth: activeTheme.borderWidths.default,
                  borderColor: selected ? activeTheme.colors.primary : activeTheme.colors.outline,
                  backgroundColor: selected
                    ? activeTheme.colors.primary
                    : pressed
                      ? activeTheme.colors.surfaceMuted
                      : activeTheme.colors.surface,
                })}
              >
                <Text variant="bodySm" color={selected ? 'surface' : 'ink'}>
                  {person}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <FormSection>
        <FormRow icon={rowIcon(Cake)}>
          <FilterOptions
            label={t('form.calendar')}
            hideLabel
            value={draft.calendar}
            options={calendars}
            onChange={chooseCalendar}
          />
        </FormRow>
        <SummaryRow
          name={t('form.date')}
          icon={rowIcon(CalendarDays)}
          summary={
            chosen
              ? formatBirthdayDate(draft.calendar, draft.month, draft.day)
              : t('form.chooseDate')
          }
          muted={!chosen}
          open={picking}
          disabled={submitting}
          trigger={dateTrigger}
          onPress={() => setPicking((current) => !current)}
        />
        {!inWindow && step ? (
          <View style={{ paddingLeft: contentInset, paddingBottom: activeTheme.spacing[3] }}>
            {step.content}
          </View>
        ) : null}
        {errors.date ? <RowMessage>{t('form.errors.date')}</RowMessage> : null}
        <FormRow icon={rowIcon(Hash)}>
          <TextInput
            editable={!submitting}
            value={draft.birthYearText}
            onChangeText={(text) =>
              update({
                birthYearText: text.replace(/[^0-9]/g, '').slice(0, 4),
                ...(text === '' ? { alsoOther: false } : {}),
              })
            }
            keyboardType="number-pad"
            maxLength={4}
            placeholder={t(
              draft.calendar === 'lunar'
                ? 'form.birthYearPlaceholder.lunar'
                : 'form.birthYearPlaceholder.solar',
            )}
            placeholderTextColor={activeTheme.colors.inkMuted}
            style={inputs.row}
            accessibilityLabel={t('form.birthYear')}
            aria-invalid={yearError !== undefined}
            {...(yearError === undefined
              ? {}
              : { 'aria-describedby': yearErrorId, accessibilityHint: yearError })}
          />
        </FormRow>
        {yearError !== undefined ? (
          <RowMessage id={yearErrorId}>{yearError}</RowMessage>
        ) : (
          <View style={{ paddingLeft: contentInset, paddingBottom: activeTheme.spacing[1] }}>
            <Text variant="caption" color="inkMuted">
              {t('form.birthYearHint')}
            </Text>
          </View>
        )}
        {other !== null ? (
          <FormRow icon={rowIcon(CalendarPlus)}>
            <View style={{ flex: 1 }}>
              <Text variant={textSize}>{alsoOtherLabel}</Text>
              <Text variant="caption">{other.birthDate}</Text>
            </View>
            <Switch
              disabled={submitting}
              accessibilityLabel={alsoOtherLabel}
              value={draft.alsoOther}
              onValueChange={(alsoOther) => update({ alsoOther })}
              trackColor={{ false: activeTheme.colors.border, true: activeTheme.colors.primary }}
              thumbColor={activeTheme.colors.surface}
              ios_backgroundColor={activeTheme.colors.border}
            />
          </FormRow>
        ) : null}
        <ReminderField
          kind="event"
          own
          dateOnly
          recurring
          value={choiceFromValue(reminder, alarm)}
          disabled={submitting}
          onChange={(choice) => {
            setReminder(choiceValue(choice));
            setAlarm(alarmValue(choice));
          }}
        />
      </FormSection>

      <FormSection>
        <FormRow align="start" icon={rowIcon(Tag)}>
          <View style={{ flex: 1, paddingVertical: activeTheme.spacing[3] }}>
            <LabelPicker
              householdId={householdId}
              selectedLabelIds={labelIds}
              onChange={setLabelIds}
              onLabelsLoaded={chooseBirthdayLabel}
            />
          </View>
        </FormRow>
      </FormSection>

      {preview.length ? (
        <View
          accessibilityLabel={t('form.nextName', { lines: preview.join(t('form.nextSeparator')) })}
          style={{
            marginTop: activeTheme.spacing[4],
            marginLeft: contentInset,
            padding: activeTheme.spacing[3],
            borderRadius: activeTheme.borderRadii.sm,
            backgroundColor: activeTheme.colors.surfaceSubtle,
            gap: activeTheme.spacing[1],
          }}
        >
          <Text variant="caption" color="inkMuted">
            {t('form.next')}
          </Text>
          {preview.map((line) => (
            <Text key={line} variant="bodySm" color="ink">
              {line}
            </Text>
          ))}
        </View>
      ) : null}
      {timeZoneError ? <RowMessage>{t('recurrence:validation.timeZone')}</RowMessage> : null}

      <FormActions
        onCancel={onCancel}
        onSubmit={submit}
        submitting={submitting}
        submitLabel={t('common:save')}
      />
    </Stack>
  );
}
