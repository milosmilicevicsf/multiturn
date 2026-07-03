import { Adapter, AgentMessage, AgentResponse } from '../types';
import { describeBody, errorMessage } from '../internal/errors';

export interface HttpAgentOptions {
  /** Endpoint of the agent under test. */
  url: string;
  headers?: Record<string, string>;
  /**
   * Map the transcript to your API's request body.
   * Default: `{ messages }`.
   */
  buildRequest?: (messages: AgentMessage[]) => unknown;
  /**
   * Map your API's response body to { reply, events }.
   * Default: expects `{ reply: string, events?: AgentEvent[] }`.
   */
  parseResponse?: (body: unknown) => AgentResponse;
  timeoutMs?: number;
}

/**
 * Tests a real agent behind an HTTP endpoint — a chatbot API,
 * a contact-center bot, an internal agent service. This is the
 * primary adapter: multiturn tests YOUR agent, not just a model.
 */
export function httpAgent(options: HttpAgentOptions): Adapter {
  const {
    url,
    headers = {},
    buildRequest = (messages) => ({ messages }),
    parseResponse = (body) => body as AgentResponse,
    timeoutMs = 30_000,
  } = options;

  return {
    name: 'http',
    async send(messages: AgentMessage[]): Promise<AgentResponse> {
      const started = Date.now();

      let requestBody: unknown;
      try {
        requestBody = buildRequest(messages);
      } catch (error) {
        throw new Error(
          `multiturn httpAgent: buildRequest threw before the request to ${url} was sent: ${errorMessage(error)}\n` +
            'Check your buildRequest implementation.',
          { cause: error }
        );
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`multiturn httpAgent: ${res.status} ${res.statusText} from ${url}\n${text}`);
      }
      const body = await res.json();

      let parsed: AgentResponse;
      try {
        parsed = parseResponse(body);
      } catch (error) {
        throw new Error(
          `multiturn httpAgent: parseResponse threw for the response from ${url}: ${errorMessage(error)}\n` +
            `Check your parseResponse implementation against the actual body: ${describeBody(body)}`,
          { cause: error }
        );
      }
      if (typeof parsed?.reply !== 'string') {
        throw new Error(
          `multiturn httpAgent: expected a string "reply" from parseResponse, got ${typeof parsed?.reply}. ` +
            `Adjust your parseResponse to map the API's body to { reply, events }. Actual body: ${describeBody(body)}`
        );
      }

      return { ...parsed, raw: body, meta: { latencyMs: Date.now() - started, ...parsed.meta } };
    },
  };
}
