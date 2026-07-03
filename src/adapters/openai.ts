import { Adapter, AgentMessage, AgentResponse } from '../types';
import { describeBody } from '../internal/errors';

export interface OpenAIAgentOptions {
  model: string;
  apiKey?: string;
  /** Override for OpenAI-compatible providers (Azure OpenAI, local models, gateways). */
  baseUrl?: string;
  temperature?: number;
}

/** Tests against any OpenAI-compatible chat completions API. */
export function openaiAgent(options: OpenAIAgentOptions): Adapter {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  const baseUrl = (options.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, '');

  return {
    name: 'openai',
    async send(messages: AgentMessage[]): Promise<AgentResponse> {
      if (!apiKey) throw new Error('multiturn openaiAgent: set OPENAI_API_KEY or pass apiKey.');
      const started = Date.now();
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model: options.model,
          temperature: options.temperature ?? 0,
          messages,
        }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`multiturn openaiAgent: ${res.status} ${res.statusText}\n${text}`);
      }
      const body = (await res.json()) as {
        choices?: { message?: { content?: unknown } }[];
        usage?: unknown;
      };
      const content = body.choices?.[0]?.message?.content;
      if (typeof content !== 'string') {
        throw new Error(
          `multiturn openaiAgent: expected a string message content in the response, got ${typeof content}. ` +
            `The endpoint may not be OpenAI-compatible. Actual body: ${describeBody(body)}`
        );
      }
      return {
        reply: content,
        raw: body,
        meta: { latencyMs: Date.now() - started, usage: body.usage },
      };
    },
  };
}
