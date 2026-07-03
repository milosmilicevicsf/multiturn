import { Adapter, AgentMessage, AgentResponse } from '../types';
import { describeBody } from '../internal/errors';

export interface AnthropicAgentOptions {
  model: string;
  apiKey?: string;
  baseUrl?: string;
  maxTokens?: number;
}

/** Tests against the Anthropic Messages API. */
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
      const res = await fetch(`${baseUrl}/v1/messages`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: options.model,
          max_tokens: options.maxTokens ?? 1024,
          ...(system ? { system } : {}),
          messages: turns,
        }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`multiturn anthropicAgent: ${res.status} ${res.statusText}\n${text}`);
      }
      const body = (await res.json()) as {
        content?: { type: string; text?: string }[];
        usage?: unknown;
      };
      if (!Array.isArray(body.content)) {
        throw new Error(
          `multiturn anthropicAgent: expected the response "content" to be an array of blocks, got ${typeof body.content}. ` +
            `The endpoint may not implement the Anthropic Messages API. Actual body: ${describeBody(body)}`
        );
      }
      const reply = body.content
        .filter((c) => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join('');
      return { reply, raw: body, meta: { latencyMs: Date.now() - started, usage: body.usage } };
    },
  };
}
