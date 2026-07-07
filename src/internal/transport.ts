import { errorMessage } from './errors';

/** Default retry attempts beyond the first try. */
export const DEFAULT_RETRIES = 2;
/** Default base delay for exponential backoff, in ms. */
export const DEFAULT_RETRY_DELAY_MS = 250;
const DEFAULT_TIMEOUT_MS = 30_000;
/** Hard cap on any single backoff delay, computed or Retry-After-provided. */
const MAX_BACKOFF_MS = 10_000;

export interface TransportOptions {
  url: string;
  /** Merged over the default `content-type: application/json`. */
  headers?: Record<string, string>;
  /** Request payload; JSON-stringified before sending. */
  body: unknown;
  /** Caller name used to brand error messages, e.g. `httpAgent` → `multiturn httpAgent: ...`. */
  brand: string;
  /** Per-attempt timeout; the budget resets fresh on every retry. Default 30 000. */
  timeoutMs?: number;
  /** Retry attempts beyond the first try. Default 2. */
  retries?: number;
  /** Base delay for full-jitter exponential backoff. Default 250. */
  retryDelayMs?: number;
}

export interface TransportResult {
  /** Parsed JSON response body. */
  body: unknown;
  /** Total tries made; `1` means no retries occurred. */
  attempts: number;
  /** One short entry per failed prior attempt (HTTP status or error name). */
  retriedErrors: string[];
}

/**
 * The single HTTP seam under every network caller in multiturn
 * (httpAgent, openaiAgent, anthropicAgent, judge). Owns fetch,
 * per-attempt timeout, retry/backoff with full jitter, Retry-After
 * handling, and error branding.
 *
 * Retried: HTTP 429, HTTP 5xx, and network-level failures (DNS,
 * connection refused, timeout). Not retried: any other 4xx — those are
 * caller bugs (bad auth, malformed request), not transient failures.
 */
export async function postJson(options: TransportOptions): Promise<TransportResult> {
  const {
    url,
    headers = {},
    body,
    brand,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = DEFAULT_RETRIES,
    retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  } = options;
  const maxAttempts = retries + 1;
  const retriedErrors: string[] = [];

  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (attempt < maxAttempts) {
        retriedErrors.push(error instanceof Error ? error.name : String(error));
        await sleep(backoffDelay(retryDelayMs, attempt - 1));
        continue;
      }
      throw new Error(
        `multiturn ${brand}: request to ${url} failed${attemptsSuffix(attempt, retriedErrors)}: ${errorMessage(error)}`,
        { cause: error }
      );
    }

    if (res.ok) {
      let parsed: unknown;
      try {
        parsed = await res.json();
      } catch (error) {
        throw new Error(
          `multiturn ${brand}: the response from ${url} was not valid JSON: ${errorMessage(error)}`,
          { cause: error }
        );
      }
      return { body: parsed, attempts: attempt, retriedErrors };
    }

    const text = await res.text().catch(() => '');
    const retriable = res.status === 429 || (res.status >= 500 && res.status <= 599);
    if (retriable && attempt < maxAttempts) {
      retriedErrors.push(`HTTP ${res.status}`);
      const retryAfterMs =
        res.status === 429 ? parseRetryAfter(res.headers.get('retry-after')) : undefined;
      await sleep(retryAfterMs ?? backoffDelay(retryDelayMs, attempt - 1));
      continue;
    }
    throw new Error(
      `multiturn ${brand}: ${res.status} ${res.statusText} from ${url}${attemptsSuffix(attempt, retriedErrors)}\n${text}`
    );
  }
}

/** Full jitter: `random(0, retryDelayMs * 2^retryIndex)`, capped at {@link MAX_BACKOFF_MS}. */
function backoffDelay(retryDelayMs: number, retryIndex: number): number {
  return Math.min(Math.random() * retryDelayMs * 2 ** retryIndex, MAX_BACKOFF_MS);
}

/**
 * A `Retry-After` value in ms — integer seconds or an HTTP-date —
 * clamped to [0, {@link MAX_BACKOFF_MS}]. `undefined` when absent or
 * unparseable, so the caller falls back to computed backoff.
 */
function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const ms = /^\d+$/.test(header.trim())
    ? Number(header) * 1_000
    : Date.parse(header) - Date.now();
  if (Number.isNaN(ms)) return undefined;
  return Math.min(Math.max(ms, 0), MAX_BACKOFF_MS);
}

function attemptsSuffix(attempts: number, retriedErrors: string[]): string {
  if (attempts === 1) return '';
  return ` after ${attempts} attempts (retried: ${retriedErrors.join(', ')})`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
