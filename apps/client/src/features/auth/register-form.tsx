import type { ApiClient, RegisterDto } from '@muchakucha/api-client';
import { Controller, useForm } from 'react-hook-form';
import { Platform } from 'react-native';
import { z } from 'zod';

import { useTranslation } from '../../i18n';
import { authErrorKey, type AuthErrorKey } from './auth-error-key';
import type { SessionStateStore } from './session-state';
import type { SessionTransport } from '../../platform/session/session-transport';
import {
  AuthSwitch,
  AuthTitle,
  Banner,
  Button,
  PasswordField,
  Stack,
  TextField,
} from '../../ui/primitives';

const registrationFields = z.object({
  username: z
    .string()
    .trim()
    .transform((value) => value.normalize('NFC'))
    .refine((value) => [...value].length >= 3, 'errors.usernameTooShort')
    .refine((value) => [...value].length <= 32, 'errors.usernameTooLong')
    .refine((value) => /^[\p{L}\p{N}._-]+$/u.test(value), 'errors.usernameCharacters'),
  password: z
    .string()
    .refine((value) => [...value].length >= 8, 'errors.passwordTooShort')
    .refine((value) => [...value].length <= 128, 'errors.passwordTooLong'),
  confirmPassword: z.string().min(1, 'errors.confirmPasswordRequired'),
});
const registrationSchema = registrationFields.refine(
  (values) => values.password === values.confirmPassword,
  { message: 'errors.passwordMismatch', path: ['confirmPassword'] },
);

type RegistrationValues = z.infer<typeof registrationSchema>;

export interface RegisterFormProps {
  apiClient: Pick<ApiClient, 'register'>;
  onAuthenticated(): void;
  onLogin(): void;
  platform: RegisterDto['platform'];
  sessionStateStore: SessionStateStore;
  sessionTransport: Pick<SessionTransport, 'acceptIssuedSession'>;
}

const fieldErrorKeys: Record<keyof RegistrationValues, AuthErrorKey> = {
  username: 'errors.checkUsername',
  password: 'errors.checkPassword',
  confirmPassword: 'errors.passwordMismatch',
};

const isRegistrationField = (value: unknown): value is keyof RegistrationValues =>
  value === 'username' || value === 'password' || value === 'confirmPassword';

const focusFirstInvalidWebField = (): void => {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  let attempts = 0;
  const focus = () => {
    const firstInvalid = document.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (firstInvalid) {
      firstInvalid.focus();
    } else if (attempts < 10) {
      attempts += 1;
      setTimeout(focus, 16);
    }
  };
  setTimeout(focus, 0);
};

const getServerFields = (error: unknown): Array<keyof RegistrationValues> => {
  if (typeof error !== 'object' || error === null || !('body' in error)) return [];
  const body = (error as { body?: unknown }).body;
  if (typeof body !== 'object' || body === null || !('error' in body)) return [];
  const details = (body as { error?: { details?: unknown } }).error?.details;
  if (!Array.isArray(details)) return [];
  return details
    .map((detail) =>
      typeof detail === 'object' && detail !== null && 'field' in detail
        ? (detail as { field?: unknown }).field
        : undefined,
    )
    .filter(isRegistrationField);
};

export const RegisterForm = ({
  apiClient,
  onAuthenticated,
  onLogin,
  platform,
  sessionStateStore,
  sessionTransport,
}: RegisterFormProps) => {
  const { t } = useTranslation(['auth', 'common']);
  const {
    clearErrors,
    control,
    formState: { errors, isSubmitting, submitCount },
    getFieldState,
    getValues,
    handleSubmit,
    setError,
    setFocus,
  } = useForm<RegistrationValues>({
    defaultValues: { username: '', password: '', confirmPassword: '' },
  });
  const formError = errors.root?.server?.message;
  const errorText = (key: string) => t(authErrorKey(key));

  const validateField = (field: keyof RegistrationValues) => {
    const result = registrationSchema.safeParse(getValues());
    const issue = result.success
      ? undefined
      : result.error.issues.find((entry) => entry.path[0] === field);
    if (issue === undefined) clearErrors(field);
    else setError(field, { message: issue.message });
  };
  // A filled field is checked when the user leaves it and an empty one only on
  // submit; an error already shown follows the input as the user corrects it.
  const validateOnBlur = (field: keyof RegistrationValues) => {
    if (getValues(field).trim() === '' && getFieldState(field).error === undefined) return;
    validateField(field);
  };
  const revalidateOnChange = (field: keyof RegistrationValues) => {
    if (getFieldState(field).error !== undefined) validateField(field);
  };

  const submitRegistration = handleSubmit(async (values) => {
    clearErrors();
    const parsed = registrationSchema.safeParse(values);
    if (!parsed.success) {
      const firstField = parsed.error.issues
        .map((issue) => issue.path[0])
        .find(isRegistrationField);
      const handled = new Set<keyof RegistrationValues>();
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (isRegistrationField(field) && !handled.has(field)) {
          setError(field, { message: issue.message }, { shouldFocus: field === firstField });
          handled.add(field);
        }
      }
      return;
    }

    try {
      const accepted = await apiClient.register(
        { ...parsed.data, platform },
        new AbortController().signal,
      );
      const session = await sessionTransport.acceptIssuedSession({
        accessToken: accepted.accessToken ?? '',
        ...(accepted.refreshToken === undefined ? {} : { refreshToken: accepted.refreshToken }),
      });
      sessionStateStore.enterAuthenticated(session);
      onAuthenticated();
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'status' in error &&
        error.status === 409
      ) {
        setError('username', { message: 'errors.usernameTaken' }, { shouldFocus: true });
        return;
      }
      const fields = getServerFields(error);
      if (fields.length > 0) {
        for (const field of fields) setError(field, { message: fieldErrorKeys[field] });
      } else {
        setError('root.server', { message: 'common:genericError' });
      }
    }
  });

  return (
    <Stack gap={5}>
      <AuthTitle title={t('register.title')}>{t('register.intro')}</AuthTitle>
      {formError ? <Banner title={t('register.failed')}>{errorText(formError)}</Banner> : null}
      <Controller
        control={control}
        name="username"
        render={({ field: { onBlur, onChange, ref, value } }) => (
          <TextField
            submitAttempt={submitCount}
            disabled={isSubmitting}
            autoCapitalize="none"
            autoComplete="username"
            autoCorrect={false}
            {...(errors.username?.message === undefined
              ? {}
              : { error: errorText(errors.username.message) })}
            label={t('username')}
            hint={t('register.usernameHint')}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => setFocus('password')}
            onBlur={() => {
              onBlur();
              validateOnBlur('username');
            }}
            onChangeText={(text) => {
              onChange(text);
              revalidateOnChange('username');
            }}
            ref={ref}
            textContentType="username"
            value={value}
          />
        )}
      />
      <Controller
        control={control}
        name="password"
        render={({ field: { onBlur, onChange, ref, value } }) => (
          <PasswordField
            submitAttempt={submitCount}
            disabled={isSubmitting}
            autoCapitalize="none"
            autoComplete="new-password"
            {...(errors.password?.message === undefined
              ? {}
              : { error: errorText(errors.password.message) })}
            label={t('password')}
            hint={t('register.passwordHint')}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => setFocus('confirmPassword')}
            onBlur={() => {
              onBlur();
              validateOnBlur('password');
              if (getValues('confirmPassword')) validateField('confirmPassword');
            }}
            onChangeText={(text) => {
              onChange(text);
              revalidateOnChange('password');
              revalidateOnChange('confirmPassword');
            }}
            ref={ref}
            textContentType="newPassword"
            value={value}
          />
        )}
      />
      <Controller
        control={control}
        name="confirmPassword"
        render={({ field: { onBlur, onChange, ref, value } }) => (
          <PasswordField
            submitAttempt={submitCount}
            disabled={isSubmitting}
            autoCapitalize="none"
            autoComplete="new-password"
            {...(errors.confirmPassword?.message === undefined
              ? {}
              : { error: errorText(errors.confirmPassword.message) })}
            label={t('register.confirmPassword')}
            onBlur={() => {
              onBlur();
              validateOnBlur('confirmPassword');
            }}
            onChangeText={(text) => {
              onChange(text);
              revalidateOnChange('confirmPassword');
            }}
            returnKeyType="go"
            onSubmitEditing={() => void submitRegistration()}
            ref={ref}
            textContentType="newPassword"
            value={value}
          />
        )}
      />
      <Button
        disabled={isSubmitting}
        label={t('register.action')}
        loading={isSubmitting}
        onPress={() => {
          void submitRegistration();
          focusFirstInvalidWebField();
        }}
      />
      <AuthSwitch prompt={t('register.loginPrompt')} label={t('login.action')} onPress={onLogin} />
    </Stack>
  );
};
