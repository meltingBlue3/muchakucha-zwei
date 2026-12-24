export const ASSISTANT_LANGUAGES = ['zh', 'ja'] as const;
export type AssistantLanguage = (typeof ASSISTANT_LANGUAGES)[number];

/** The app sends one interface language. Only the supported languages can affect the prompt. */
export function assistantLanguage(header: string | undefined): AssistantLanguage {
  return /^ja(?:-[a-z0-9]{1,8})*$/i.test(header?.trim() ?? '') ? 'ja' : 'zh';
}

export const assistantCopy = {
  interrupted: {
    zh: '上次处理已中断，部分操作可能已完成。请先查询实际数据再决定下一步；系统不会自动重试修改。',
    ja: '前回の処理が中断されました。一部の操作は完了している可能性があります。実際のデータを確認してから次に進んでください。変更は自動で再試行されません。',
  },
  cancelledMany: {
    zh: '已取消这些操作，没有执行任何修改。',
    ja: '操作を取り消しました。変更は行われていません。',
  },
  cancelledOne: {
    zh: '已取消这项操作，没有执行该项修改。',
    ja: 'この操作を取り消しました。変更は行われていません。',
  },
  emptyAnswer: {
    zh: '模型没有返回回答，请补充问题后重试。',
    ja: 'モデルから回答がありませんでした。質問に情報を追加してお試しください。',
  },
  truncatedAnswer: {
    zh: '（回答达到模型输出上限，后面的内容被截断。可以让助手接着说，或缩小问题范围。）',
    ja: '（モデルの出力上限に達しました。続きを尋ねるか、質問の範囲を絞ってください。）',
  },
  contextLimit: {
    zh: '本轮查询到的内容太多，超出了可以发给模型的长度。已执行的结果保留在对话中；请缩小查询范围，或开始新对话继续。',
    ja: '検索結果がモデルに送れる長さを超えました。実行済みの結果は会話に残っています。検索範囲を絞るか、新しい会話を始めてください。',
  },
  runLimit: {
    zh: '已达到本轮查询或时间上限。已执行操作的结果保留在对话中；请缩小问题范围或开始新对话继续。',
    ja: '検索回数または処理時間が上限に達しました。実行済みの結果は会話に残っています。質問の範囲を絞るか、新しい会話を始めてください。',
  },
  runFailed: {
    zh: '本轮处理未能完成，请稍后重试。',
    ja: '処理を完了できませんでした。しばらくしてからお試しください。',
  },
  checkResults: {
    zh: '已返回的执行结果保留在对话中；中断时的修改不会自动重试，请先查询实际数据。',
    ja: '実行結果は会話に残っています。中断した変更は自動で再試行されないため、実際のデータを確認してください。',
  },
};

export const runFailures: Readonly<Partial<Record<string, Record<AssistantLanguage, string>>>> = {
  ASSISTANT_PROVIDER_AUTH_FAILED: {
    zh: '模型服务拒绝了 API 密钥。请配置创建者检查或更新密钥。',
    ja: 'モデルサービスが API キーを拒否しました。設定を作成した人にキーの確認や更新を依頼してください。',
  },
  ASSISTANT_PROVIDER_QUOTA_EXCEEDED: {
    zh: '模型服务账户额度不足。请配置创建者检查余额或套餐。',
    ja: 'モデルサービスの利用枠が不足しています。設定を作成した人に残高やプランの確認を依頼してください。',
  },
  ASSISTANT_PROVIDER_RATE_LIMITED: {
    zh: '模型服务请求过于频繁，请稍后重试。',
    ja: 'モデルサービスへのリクエストが集中しています。しばらくしてからお試しください。',
  },
  ASSISTANT_PROVIDER_ENDPOINT_NOT_FOUND: {
    zh: '模型服务找不到这个地址或模型。请检查服务地址（API 基础目录）和模型名称。',
    ja: 'モデルサービスに接続先またはモデルが見つかりません。API のベース URL とモデル名を確認してください。',
  },
  ASSISTANT_PROVIDER_CONTEXT_TOO_LONG: {
    zh: '对话内容超出了模型能处理的长度。请开始新对话，或缩小问题范围。',
    ja: '会話がモデルの処理できる長さを超えました。新しい会話を始めるか、質問の範囲を絞ってください。',
  },
  ASSISTANT_CONTEXT_TOO_LARGE: {
    zh: '对话内容超出了模型能处理的长度。请开始新对话，或缩小问题范围。',
    ja: '会話がモデルの処理できる長さを超えました。新しい会話を始めるか、質問の範囲を絞ってください。',
  },
  ASSISTANT_PROVIDER_TOOLS_UNSUPPORTED: {
    zh: '这个模型不支持工具调用，助手无法查询家庭数据。请换用支持工具调用的模型。',
    ja: 'このモデルはツール呼び出しに対応していないため、家族のデータを検索できません。対応するモデルに切り替えてください。',
  },
  ASSISTANT_PROVIDER_REJECTED: {
    zh: '模型服务拒绝了这次请求。请确认模型名称正确且支持工具调用。',
    ja: 'モデルサービスがリクエストを拒否しました。モデル名とツール呼び出しへの対応を確認してください。',
  },
  ASSISTANT_PROVIDER_FOLLOW_UP_REJECTED: {
    zh: '模型调用了工具，但模型服务拒绝了带回查询结果的后续请求。这个模型的多轮工具调用方式可能与助手不兼容，可以换用同一服务的其他模型再试。',
    ja: 'モデルはツールを呼び出しましたが、モデルサービスが検索結果を受け取るリクエストを拒否しました。同じサービスの別のモデルをお試しください。',
  },
  ASSISTANT_PROVIDER_REASONING_REQUIRED: {
    zh: '这个模型要求带回它之前的思考内容，但这段对话中有回复没有保存它，例如助手更新前开始的对话。请开始新对话；仍然出错时，请换用同一服务的非思考模型。',
    ja: 'このモデルは以前の推論内容を必要としますが、この会話には推論内容を保存していない返信があります。新しい会話を始めてください。それでもエラーが出る場合は、同じサービスの推論を行わないモデルをお試しください。',
  },
  ASSISTANT_PROVIDER_UNAVAILABLE: {
    zh: '模型服务暂时不可用，请稍后重试。',
    ja: 'モデルサービスを利用できません。しばらくしてからお試しください。',
  },
  ASSISTANT_PROVIDER_TIMEOUT: {
    zh: '模型服务响应超时，请稍后重试或缩小问题范围。',
    ja: 'モデルサービスから時間内に応答がありませんでした。後で試すか、質問の範囲を絞ってください。',
  },
  ASSISTANT_PROVIDER_FAILED: {
    zh: '无法连接模型服务。请确认服务地址能从服务器访问，或稍后重试。',
    ja: 'モデルサービスに接続できません。サーバーから接続先にアクセスできるか確認するか、後でお試しください。',
  },
  ASSISTANT_PROVIDER_RESPONSE_INVALID: {
    zh: '模型返回了无法识别的结果，这个服务可能与所选协议不完全兼容。',
    ja: 'モデルの応答を読み取れませんでした。選択したプロトコルとサービスに互換性がない可能性があります。',
  },
  ASSISTANT_PROVIDER_OUTPUT_TRUNCATED: {
    zh: '模型输出达到长度上限，没能完成这一步。请缩小问题范围后重试。',
    ja: 'モデルの出力が上限に達したため、この処理を完了できませんでした。質問の範囲を絞ってお試しください。',
  },
  ASSISTANT_PROVIDER_REFUSED: {
    zh: '模型拒绝处理这个请求。',
    ja: 'モデルがリクエストの処理を拒否しました。',
  },
  ASSISTANT_PROVIDER_CHANGED: {
    zh: '模型配置已变更。请查看最新配置后开始新对话。',
    ja: 'モデル設定が変更されました。最新の設定を確認して、新しい会話を始めてください。',
  },
  ASSISTANT_PROVIDER_NOT_FOUND: {
    zh: '这项模型配置已删除或不再共享，无法继续调用。',
    ja: 'モデル設定が削除されたか、共有が解除されたため、利用できません。',
  },
  HOUSEHOLD_NOT_FOUND: {
    zh: '你已无法访问这个家庭。',
    ja: 'この家族にアクセスできなくなりました。',
  },
  ASSISTANT_CREDENTIAL_UNAVAILABLE: {
    zh: '无法读取模型凭证。请配置创建者重新填写 API 密钥。',
    ja: 'API キーを読み取れません。設定を作成した人にキーの再入力を依頼してください。',
  },
  ASSISTANT_NOT_CONFIGURED: {
    zh: '服务器尚未启用助手凭证加密，请联系服务管理员。',
    ja: 'サーバーでアシスタントの認証情報の暗号化が有効になっていません。管理者にお問い合わせください。',
  },
  ASSISTANT_ENDPOINT_INVALID: {
    zh: '服务地址不可用：只支持公网 HTTP 或 HTTPS 地址。',
    ja: '接続先を利用できません。インターネットからアクセスできる HTTP または HTTPS の URL を指定してください。',
  },
};
