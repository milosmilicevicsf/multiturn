import { Adapter, AgentMessage, AgentResponse, ToolCall } from '../types';
import { describeBody, errorMessage } from '../internal/errors';
import { postJson } from '../internal/transport';

/** Boundary check for tool calls passed through from a user's parseResponse. */
function isToolCallArray(value: unknown): value is ToolCall[] {
  return (
    Array.isArray(value) &&
    value.every(
      (call: unknown) =>
        typeof call === 'object' &&
        call !== null &&
        typeof (call as ToolCall).name === 'string' &&
        typeof (call as ToolCall).arguments === 'object' &&
        (call as ToolCall).arguments !== null &&
        !Array.isArray((call as ToolCall).arguments)
    )
  );
}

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
  /** Per-attempt request timeout in ms; resets fresh on every retry. Default 30 000. */
  timeoutMs?: number;
  /** Retry attempts beyond the first try, for 429/5xx/network failures. Default 2. */
  retries?: number;
  /** Base delay in ms for full-jitter exponential backoff between retries. Default 250. */
  retryDelayMs?: number;
}

/**
 * Tests a real agent behind an HTTP endpoint — a chatbot API,
 * a contact-center bot, an internal agent service. This is the
 * primary adapter: multiturn tests YOUR agent, not just a model.
 *
 *   const adapter = httpAgent({
 *     url: 'https://staging.example.com/api/chat',
 *     buildRequest: (messages) => ({ history: messages }),
 *     parseResponse: (body) => ({ reply: (body as MyShape).answer }),
 *     retries: 3,
 *   });
 */
export function httpAgent(options: HttpAgentOptions): Adapter {
  const {
    url,
    headers = {},
    buildRequest = (messages) => ({ messages }),
    parseResponse = (body) => body as AgentResponse,
    timeoutMs,
    retries,
    retryDelayMs,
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

      const { body, attempts, retriedErrors } = await postJson({
        url,
        headers,
        body: requestBody,
        brand: 'httpAgent',
        timeoutMs,
        retries,
        retryDelayMs,
      });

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
      if (parsed.toolCalls !== undefined && !isToolCallArray(parsed.toolCalls)) {
        throw new Error(
          'multiturn httpAgent: expected "toolCalls" from parseResponse to be an array of ' +
            `{ name: string, arguments: object }, got ${describeBody(parsed.toolCalls)}. ` +
            `Adjust your parseResponse, or omit toolCalls. Actual body: ${describeBody(body)}`
        );
      }

      return {
        ...parsed,
        raw: body,
        meta: { latencyMs: Date.now() - started, attempts, retriedErrors, ...parsed.meta },
      };
    },
  };
}
