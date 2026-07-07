import { Adapter, AgentMessage, AgentResponse, ToolCall } from '../types';
import { describeBody } from '../internal/errors';
import { postJson } from '../internal/transport';

/**
 * Normalizes OpenAI's native `tool_calls` (parallel calls included) into
 * `ToolCall[]`, JSON-parsing each `function.arguments` string.
 * Returns `undefined` when the message made no tool calls.
 */
function parseToolCalls(
  rawCalls: { function?: { name?: unknown; arguments?: unknown } }[] | undefined,
  responseBody: unknown
): ToolCall[] | undefined {
  if (!Array.isArray(rawCalls) || rawCalls.length === 0) return undefined;
  return rawCalls.map((call) => {
    const name = call.function?.name;
    if (typeof name !== 'string') {
      throw new Error(
        `multiturn openaiAgent: a tool call in the response has no function name. ` +
          `Actual body: ${describeBody(responseBody)}`
      );
    }
    const rawArguments = call.function?.arguments;
    if (typeof rawArguments !== 'string') {
      throw new Error(
        `multiturn openaiAgent: tool call "${name}" has non-string arguments (got ${typeof rawArguments}). ` +
          `The endpoint may not be OpenAI-compatible. Actual body: ${describeBody(responseBody)}`
      );
    }
    let parsedArguments: unknown;
    try {
      parsedArguments = JSON.parse(rawArguments);
    } catch {
      throw new Error(
        `multiturn openaiAgent: tool call "${name}" has invalid JSON in its arguments — ` +
          `the model produced malformed output, this is not a multiturn or test bug. Raw arguments: ${rawArguments}`
      );
    }
    if (typeof parsedArguments !== 'object' || parsedArguments === null || Array.isArray(parsedArguments)) {
      throw new Error(
        `multiturn openaiAgent: tool call "${name}" has JSON arguments that are not an object. ` +
          `Raw arguments: ${rawArguments}`
      );
    }
    return { name, arguments: parsedArguments as Record<string, unknown> };
  });
}

export interface OpenAIAgentOptions {
  model: string;
  apiKey?: string;
  /** Override for OpenAI-compatible providers (Azure OpenAI, local models, gateways). */
  baseUrl?: string;
  temperature?: number;
  /** Per-attempt request timeout in ms; resets fresh on every retry. Default 30 000. */
  timeoutMs?: number;
  /** Retry attempts beyond the first try, for 429/5xx/network failures. Default 2. */
  retries?: number;
  /** Base delay in ms for full-jitter exponential backoff between retries. Default 250. */
  retryDelayMs?: number;
}

/**
 * Tests against any OpenAI-compatible chat completions API.
 *
 *   const convo = conversation({ adapter: openaiAgent({ model: 'gpt-4o-mini' }) });
 *   await convo.user('What can you help with?');
 *
 * Native `tool_calls` are normalized onto `AgentResponse.toolCalls` with
 * `arguments` JSON-parsed into an object.
 */
export function openaiAgent(options: OpenAIAgentOptions): Adapter {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  const baseUrl = (options.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, '');

  return {
    name: 'openai',
    async send(messages: AgentMessage[]): Promise<AgentResponse> {
      if (!apiKey) throw new Error('multiturn openaiAgent: set OPENAI_API_KEY or pass apiKey.');
      const started = Date.now();
      const { body, attempts, retriedErrors } = await postJson({
        url: `${baseUrl}/chat/completions`,
        headers: { authorization: `Bearer ${apiKey}` },
        body: {
          model: options.model,
          temperature: options.temperature ?? 0,
          messages,
        },
        brand: 'openaiAgent',
        timeoutMs: options.timeoutMs,
        retries: options.retries,
        retryDelayMs: options.retryDelayMs,
      });
      const parsed = body as {
        choices?: {
          message?: {
            content?: unknown;
            tool_calls?: { function?: { name?: unknown; arguments?: unknown } }[];
          };
        }[];
        usage?: unknown;
      };
      const message = parsed.choices?.[0]?.message;
      const toolCalls = parseToolCalls(message?.tool_calls, parsed);
      const content = message?.content;
      // with native tool calls, content is legitimately null — the turn IS the tool call
      if (typeof content !== 'string' && !toolCalls) {
        throw new Error(
          `multiturn openaiAgent: expected a string message content in the response, got ${typeof content}. ` +
            `The endpoint may not be OpenAI-compatible. Actual body: ${describeBody(parsed)}`
        );
      }
      return {
        reply: typeof content === 'string' ? content : '',
        ...(toolCalls ? { toolCalls } : {}),
        raw: parsed,
        meta: { latencyMs: Date.now() - started, attempts, retriedErrors, usage: parsed.usage },
      };
    },
  };
}
