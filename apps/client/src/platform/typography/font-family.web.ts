export const systemFontFamily =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
// The browser falls through to the system stack for characters Inter lacks.
export const numericFontFamily = `Inter_500Medium, ${systemFontFamily}`;
export const numericStrongFontFamily = `Inter_600SemiBold, ${systemFontFamily}`;
