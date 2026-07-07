import { test, expect } from './fixtures';
import { anthropicAgent } from '../src';
import type { AgentMessage } from '../src';

const turns: AgentMessage[] = [
  { role: 'system', content: 'be terse' },
  { role: 'user', content: 'hello' },
];

test.describe('anthropicAgent request building', () => {
  test('POSTs a messages request with auth headers, extracted system prompt, and filtered turns', async ({
    server,
  }) => {
    const agent = anthropicAgent({ model: 'claude-test', apiKey: 'ak-test', baseUrl: server.baseUrl });
    server.respond({ body: { content: [{ type: 'text', text: 'hi' }] } });

    await agent.send(turns);

    const request = server.requests[0];
    expect(request.url).toBe('/v1/messages');
    expect(request.headers['x-api-key']).toBe('ak-test');
    expect(request.headers['anthropic-version']).toBe('2023-06-01');
    expect(request.body).toEqual({
      model: 'claude-test',
      max_tokens: 1024,
      system: 'be terse',
      messages: [{ role: 'user', content: 'hello' }],
    });
  });

  test('omits the system field when the transcript has no system message', async ({ server }) => {
    const agent = anthropicAgent({ model: 'claude-test', apiKey: 'ak-test', baseUrl: server.baseUrl });
    server.respond({ body: { content: [{ type: 'text', text: 'hi' }] } });

    await agent.send([{ role: 'user', content: 'hello' }]);

    expect(server.requests[0].body).not.toHaveProperty('system');
  });

  test('throws an actionable error when no API key is available', async () => {
    const saved = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    try {
      const agent = anthropicAgent({ model: 'claude-test' });
      await expect(agent.send(turns)).rejects.toThrow(/ANTHROPIC_API_KEY|apiKey/);
    } finally {
      if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved;
    }
  });
});

test.describe('anthropicAgent response parsing', () => {
  test('joins text blocks into the reply and surfaces usage in meta', async ({ server }) => {
    const agent = anthropicAgent({ model: 'claude-test', apiKey: 'ak-test', baseUrl: server.baseUrl });
    server.respond({
      body: {
        content: [
          { type: 'text', text: 'part one, ' },
          { type: 'thinking', thinking: 'ignored' },
          { type: 'text', text: 'part two' },
        ],
        usage: { output_tokens: 9 },
      },
    });

    const response = await agent.send(turns);

    expect(response.reply).toBe('part one, part two');
    expect(response.meta?.usage).toEqual({ output_tokens: 9 });
  });

  test('a non-2xx response throws with the status and body', async ({ server }) => {
    const agent = anthropicAgent({
      model: 'claude-test',
      apiKey: 'ak-test',
      baseUrl: server.baseUrl,
      retries: 0,
    });
    server.respond({ status: 529, body: { error: { message: 'overloaded' } } });

    await expect(agent.send(turns)).rejects.toThrow(/multiturn anthropicAgent: 529[\s\S]*overloaded/);
  });

  test('a response without a content array throws instead of a bare TypeError', async ({ server }) => {
    const agent = anthropicAgent({ model: 'claude-test', apiKey: 'ak-test', baseUrl: server.baseUrl });
    server.respond({ body: { message: 'not the messages API shape' } });

    await expect(agent.send(turns)).rejects.toThrow(/multiturn anthropicAgent: .*content.*array/i);
  });
});

test.describe('anthropicAgent tool-call parsing', () => {
  test('parses a single tool_use block into { name, arguments }', async ({ server }) => {
    const agent = anthropicAgent({ model: 'claude-test', apiKey: 'ak-test', baseUrl: server.baseUrl });
    server.respond({
      body: {
        content: [{ type: 'tool_use', id: 'toolu_1', name: 'lookup_order', input: { id: 42 } }],
      },
    });

    const response = await agent.send(turns);

    expect(response.toolCalls).toEqual([{ name: 'lookup_order', arguments: { id: 42 } }]);
    expect(response.reply).toBe('');
  });

  test('parses multiple tool_use blocks alongside text blocks, leaving the reply intact', async ({
    server,
  }) => {
    const agent = anthropicAgent({ model: 'claude-test', apiKey: 'ak-test', baseUrl: server.baseUrl });
    server.respond({
      body: {
        content: [
          { type: 'text', text: 'Let me check both.' },
          { type: 'tool_use', id: 'toolu_1', name: 'lookup_order', input: { id: 1 } },
          { type: 'tool_use', id: 'toolu_2', name: 'lookup_customer', input: { email: 'a@b.c' } },
        ],
      },
    });

    const response = await agent.send(turns);

    expect(response.reply).toBe('Let me check both.');
    expect(response.toolCalls).toEqual([
      { name: 'lookup_order', arguments: { id: 1 } },
      { name: 'lookup_customer', arguments: { email: 'a@b.c' } },
    ]);
  });

  test('a response without tool_use blocks leaves toolCalls undefined', async ({ server }) => {
    const agent = anthropicAgent({ model: 'claude-test', apiKey: 'ak-test', baseUrl: server.baseUrl });
    server.respond({ body: { content: [{ type: 'text', text: 'plain reply' }] } });

    const response = await agent.send(turns);

    expect(response.toolCalls).toBeUndefined();
  });
});

test.describe('anthropicAgent retry/backoff/timeout', () => {
  const textResponse = (text: string) => ({ content: [{ type: 'text', text }] });
  const options = (server: { baseUrl: string }) => ({
    model: 'claude-test',
    apiKey: 'ak-test',
    baseUrl: server.baseUrl,
    retryDelayMs: 1,
  });

  test('retries a 429 and a 5xx, reporting attempts in meta', async ({ server }) => {
    const agent = anthropicAgent(options(server));
    server.respond({ status: 429 }, { status: 529 }, { body: textResponse('recovered') });

    const response = await agent.send(turns);

    expect(response.reply).toBe('recovered');
    expect(response.meta?.attempts).toBe(3);
    expect(response.meta?.retriedErrors).toEqual(['HTTP 429', 'HTTP 529']);
  });

  test('does not retry a non-429 4xx', async ({ server }) => {
    const agent = anthropicAgent(options(server));
    server.respond({ status: 403, body: { error: { message: 'forbidden' } } });

    await expect(agent.send(turns)).rejects.toThrow(/multiturn anthropicAgent: 403/);
    expect(server.requests).toHaveLength(1);
  });

  test('retries network failures and brands the final error', async () => {
    const agent = anthropicAgent({
      model: 'claude-test',
      apiKey: 'ak-test',
      baseUrl: 'http://127.0.0.1:9',
      retryDelayMs: 1,
    });

    await expect(agent.send(turns)).rejects.toThrow(
      /multiturn anthropicAgent: request to .* failed after 3 attempts/
    );
  });

  test('timeoutMs is configurable and aborts a slow response', async ({ server }) => {
    const agent = anthropicAgent({ ...options(server), timeoutMs: 100, retries: 0 });
    server.respond({ body: textResponse('too late'), delayMs: 1_000 });

    await expect(agent.send(turns)).rejects.toThrow(/multiturn anthropicAgent: request to .* failed/);
  });

  test('the timeout budget resets on every retry attempt', async ({ server }) => {
    const agent = anthropicAgent({ ...options(server), timeoutMs: 150 });
    server.respond({ body: textResponse('too late'), delayMs: 600 }, { body: textResponse('fast enough') });

    const response = await agent.send(turns);

    expect(response.reply).toBe('fast enough');
    expect(response.meta?.attempts).toBe(2);
    expect(response.meta?.retriedErrors).toEqual(['TimeoutError']);
  });
});
