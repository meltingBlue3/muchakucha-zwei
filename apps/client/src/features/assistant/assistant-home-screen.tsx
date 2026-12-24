import { useTranslation } from '../../i18n';
import { useCallback, useState } from 'react';
import { ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import Sparkles from 'lucide-react-native/icons/sparkles';
import { sessionApiClient } from '../auth/session-runtime';
import { Banner, Button, Heading, LoadError, LoadingState, Stack, Text } from '../../ui/primitives';
import { rememberRouteTrigger } from '../../platform/overlays/route-trigger';
import { theme } from '../../ui/theme';
import {
  AssistantBoundary,
  assistantPath,
  type AssistantHouseholdProps,
} from './assistant-boundary';
import {
  chatProviders,
  transcriptionProvider,
  useAssistantOperation,
  useAssistantQuery,
} from './assistant-runtime';
import { AssistantWorkspace } from './assistant-workspace';
import { AssistantComposer, PromptSuggestions } from './assistant-composer';
import { queueFirstMessage } from './first-message';
import { AssistantModelPicker } from './model-picker';
import { useAssistantVoiceInput } from './use-assistant-voice-input';

function AssistantHome({ householdId, householdName, writable }: AssistantHouseholdProps) {
  const router = useRouter();
  const { t } = useTranslation('assistant');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const load = useCallback(
    async (token: string) => {
      const [providers, conversations] = await Promise.all([
        sessionApiClient.listAssistantProviders(token, householdId),
        sessionApiClient.listAssistantConversations(token, householdId),
      ]);
      return { providers: providers.providers, conversations: conversations.conversations };
    },
    [householdId],
  );
  const query = useAssistantQuery(load);
  const operation = useAssistantOperation();
  const providers = chatProviders(query.data?.providers ?? []);
  const transcription = transcriptionProvider(query.data?.providers ?? []);
  const selected =
    providers.find((item) => item.id === selectedId) ??
    providers.find((item) => item.hasCredential);
  const blocked = operation.busy || !writable || query.loading || !selected?.hasCredential;
  const voice = useAssistantVoiceInput({
    householdId,
    providerId: transcription?.id ?? null,
    value: message,
    onChangeText: setMessage,
    blocked,
  });
  // The conversation exists only once there is something to say; the conversation screen sends this first message.
  const start = async () => {
    const text = message.trim();
    if (blocked || voice.engaged || !selected || !text) return;
    const result = await operation.run((token) =>
      sessionApiClient.createAssistantConversation(token, householdId, { providerId: selected.id }),
    );
    if (!result) return;
    queueFirstMessage(result.value.id, text);
    setMessage('');
    router.push(
      `${assistantPath(householdId)}/conversations/${encodeURIComponent(result.value.id)}`,
    );
  };
  return (
    <AssistantWorkspace
      householdId={householdId}
      householdName={householdName}
      title={t('home.familyAssistant')}
      conversations={query.data?.conversations ?? []}
      busy={operation.busy}
      onRefresh={() => {
        void query.reload();
      }}
    >
      {/* The same left edge as the title row above. */}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          paddingHorizontal: theme.spacing[5],
          paddingVertical: theme.spacing[6],
          gap: theme.spacing[5],
          maxWidth: theme.layout.assistantReadingWidth,
          width: '100%',
          alignSelf: 'center',
        }}
      >
        {!writable ? <Banner>{t('home.offline')}</Banner> : null}
        {operation.error ? <Banner>{operation.error}</Banner> : null}
        {query.error ? (
          <LoadError
            message={query.error}
            onRetry={() => {
              void query.reload();
            }}
            retrying={query.loading}
            disabled={operation.busy}
          />
        ) : null}
        {query.loading && !query.data ? <LoadingState label={t('home.loading')} /> : null}
        <Stack gap={5}>
          <Sparkles
            size={theme.spacing[8]}
            color={theme.colors.ink}
            strokeWidth={theme.controlSizes.iconStroke}
          />
          <Heading variant="display" level={2}>
            {t('home.intro')}
          </Heading>
          <Text color="inkMuted">{t('home.description')}</Text>
          {query.data ? (
            selected ? (
              <Stack gap={3}>
                <AssistantComposer
                  label={t('home.start')}
                  value={message}
                  onChangeText={setMessage}
                  onSend={() => {
                    void start();
                  }}
                  busy={operation.busy}
                  blocked={blocked}
                  voice={voice}
                  modelControl={
                    <AssistantModelPicker
                      householdId={householdId}
                      providers={providers}
                      selectedId={selected.id}
                      busy={operation.busy}
                      onSelect={setSelectedId}
                    />
                  }
                />
                <PromptSuggestions
                  disabled={operation.busy || !writable || voice.engaged}
                  onPick={setMessage}
                />
              </Stack>
            ) : (
              <Stack gap={3}>
                <Text variant="bodySm">{t('home.needModel')}</Text>
                <Button
                  label={t('home.addModel')}
                  disabled={!writable}
                  onPress={() => {
                    rememberRouteTrigger();
                    router.push(`${assistantPath(householdId)}/providers/new`);
                  }}
                  style={{ alignSelf: 'flex-start' }}
                />
              </Stack>
            )
          ) : null}
        </Stack>
      </ScrollView>
    </AssistantWorkspace>
  );
}

export default function AssistantHomeScreen() {
  return (
    <AssistantBoundary>
      {(props) => <AssistantHome key={props.householdId} {...props} />}
    </AssistantBoundary>
  );
}
