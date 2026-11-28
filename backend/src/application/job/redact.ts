export const REDACTED = '[redacted]';
const MIN_REDACTED_LENGTH = 4;

export function redact(text: string, values: readonly string[]): string {
  return values
    .filter((value) => value.length >= MIN_REDACTED_LENGTH)
    .sort((a, b) => b.length - a.length)
    .reduce((redacted, value) => redacted.split(value).join(REDACTED), text);
}

export function redactError(error: unknown, values: readonly string[]): void {
  if (!(error instanceof Error) || values.length === 0) return;
  error.message = redact(error.message, values);
  if (error.stack) error.stack = redact(error.stack, values);
}
