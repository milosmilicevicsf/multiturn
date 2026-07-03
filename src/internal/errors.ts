const MAX_BODY_IN_ERROR = 2_000;

/** Compact, truncated rendering of a response body for error messages. */
export function describeBody(body: unknown): string {
  let text: string;
  try {
    text = JSON.stringify(body);
  } catch {
    text = String(body);
  }
  return text.length > MAX_BODY_IN_ERROR ? `${text.slice(0, MAX_BODY_IN_ERROR)}… (truncated)` : text;
}

/** The message of an unknown thrown value. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
