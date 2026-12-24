/**
 * Focus a host ref (View, Text, or DOM element) when the current platform
 * exposes a `.focus()` method on it, keeping unsafe ref casts out of UI and
 * feature modules.
 */
export function focusElement(target: unknown): void {
  if (target !== null && typeof target === 'object' && 'focus' in target) {
    (target as { focus?: () => void }).focus?.();
  }
}
