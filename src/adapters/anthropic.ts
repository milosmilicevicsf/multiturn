import { Adapter, AgentMessage, AgentResponse, ToolCall } from '../types';
import { describeBody } from '../internal/errors';
import { postJson } from '../internal/transport';

export interface AnthropicAgentOptions {
  model: string;
  apiKey?: string;
  baseUrl?: string;
  maxTokens?: number;
  /** Per-attempt request timeout in ms; resets fresh on every retry. Default 30 000. */
  timeoutMs?: number;
  /** Retry attempts beyond the first try, for 429/5xx/network failures. Default 2. */
  retries?: number;
  /** Base delay in ms for full-jitter exponential backoff between retries. Default 250. */
  retryDelayMs?: number;
}

/**
 * Tests against the Anthropic Messages API.
 *
 *   const convo = conversation({ adapter: anthropicAgent({ model: 'claude-sonnet-4-6' }) });
 *   await convo.user('What can you help with?');
 *
 * Native `tool_use` blocks are normalized onto `AgentResponse.toolCalls`.
 */
export function anthropicAgent(options: AnthropicAgentOptions): Adapter {
  const apiKey = options.apiKey ?? process.env.ANTHROPIC_API_KEY;
  const baseUrl = (options.baseUrl ?? 'https://api.anthropic.com').replace(/\/$/, '');

  return {
    name: 'anthropic',
    async send(messages: AgentMessage[]): Promise<AgentResponse> {
      if (!apiKey) throw new Error('multiturn anthropicAgent: set ANTHROPIC_API_KEY or pass apiKey.');
      const system = messages.find((m) => m.role === 'system')?.content;
      const turns = messages.filter((m) => m.role !== 'system');
      const started = Date.now();
      const { body, attempts, retriedErrors } = await postJson({
        url: `${baseUrl}/v1/messages`,
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: {
          model: options.model,
          max_tokens: options.maxTokens ?? 1024,
          ...(system ? { system } : {}),
          messages: turns,
        },
        brand: 'anthropicAgent',
        timeoutMs: options.timeoutMs,
        retries: options.retries,
        retryDelayMs: options.retryDelayMs,
      });
      const parsed = body as {
        content?: { type: string; text?: string; name?: unknown; input?: unknown }[];
        usage?: unknown;
      };
      if (!Array.isArray(parsed.content)) {
        throw new Error(
          `multiturn anthropicAgent: expected the response "content" to be an array of blocks, got ${typeof parsed.content}. ` +
            `The endpoint may not implement the Anthropic Messages API. Actual body: ${describeBody(parsed)}`
        );
      }
      const reply = parsed.content
        .filter((c) => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join('');
      // Anthropic's tool_use input is natively a parsed object — extraction only, no parse-failure path
      const toolCalls: ToolCall[] = parsed.content
        .filter((c) => c.type === 'tool_use' && typeof c.name === 'string')
        .map((c) => ({
          name: c.name as string,
          arguments:
            typeof c.input === 'object' && c.input !== null && !Array.isArray(c.input)
              ? (c.input as Record<string, unknown>)
              : {},
        }));
      return {
        reply,
        ...(toolCalls.length > 0 ? { toolCalls } : {}),
        raw: parsed,
        meta: { latencyMs: Date.now() - started, attempts, retriedErrors, usage: parsed.usage },
      };
    },
  };
}
