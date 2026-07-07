import { test, expect } from './fixtures';
import { openaiAgent } from '../src';
import type { AgentMessage } from '../src';

const turns: AgentMessage[] = [
  { role: 'system', content: 'be terse' },
  { role: 'user', content: 'hello' },
];

const completion = (content: string) => ({
  choices: [{ message: { content } }],
  usage: { total_tokens: 7 },
});

test.describe('openaiAgent request building', () => {
  test('POSTs a chat completion request with auth, model, and full transcript', async ({ server }) => {
    const agent = openaiAgent({ model: 'gpt-test', apiKey: 'sk-test', baseUrl: server.baseUrl });
    server.respond({ body: completion('hi') });

    await agent.send(turns);

    const request = server.requests[0];
    expect(request.url).toBe('/chat/completions');
    expect(request.headers.authorization).toBe('Bearer sk-test');
    expect(request.body).toEqual({
      model: 'gpt-test',
      temperature: 0,
      messages: turns,
    });
  });

  test('throws an actionable error when no API key is available', async () => {
    const saved = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      const agent = openaiAgent({ model: 'gpt-test' });
      await expect(agent.send(turns)).rejects.toThrow(/OPENAI_API_KEY|apiKey/);
    } finally {
      if (saved !== undefined) process.env.OPENAI_API_KEY = saved;
    }
  });
});

test.describe('openaiAgent response parsing', () => {
  test('extracts the reply and surfaces usage in meta', async ({ server }) => {
    const agent = openaiAgent({ model: 'gpt-test', apiKey: 'sk-test', baseUrl: server.baseUrl });
    server.respond({ body: completion('the reply') });

    const response = await agent.send(turns);

    expect(response.reply).toBe('the reply');
    expect(response.meta?.usage).toEqual({ total_tokens: 7 });
    expect(typeof response.meta?.latencyMs).toBe('number');
  });

  test('a non-2xx response throws with the status and body', async ({ server }) => {
    const agent = openaiAgent({ model: 'gpt-test', apiKey: 'sk-test', baseUrl: server.baseUrl });
    server.respond({ status: 401, body: { error: { message: 'bad key' } } });

    await expect(agent.send(turns)).rejects.toThrow(/multiturn openaiAgent: 401[\s\S]*bad key/);
  });

  test('a response without string message content throws instead of yielding a silent empty reply', async ({
    server,
  }) => {
    const agent = openaiAgent({ model: 'gpt-test', apiKey: 'sk-test', baseUrl: server.baseUrl });
    server.respond({ body: { choices: [] } });

    await expect(agent.send(turns)).rejects.toThrow(/multiturn openaiAgent: .*string.*content.*got undefined/i);
  });
});

test.describe('openaiAgent tool-call parsing', () => {
  const toolCallResponse = (calls: { name: string; arguments: string }[], content: string | null = null) => ({
    choices: [
      {
        message: {
          content,
          tool_calls: calls.map((c, i) => ({
            id: `call_${i}`,
            type: 'function',
            function: c,
          })),
        },
      },
    ],
  });

  test('parses a single native tool call into { name, arguments } with arguments as an object', async ({
    server,
  }) => {
    const agent = openaiAgent({ model: 'gpt-test', apiKey: 'sk-test', baseUrl: server.baseUrl });
    server.respond({
      body: toolCallResponse([{ name: 'lookup_order', arguments: '{"id": 42, "expand": true}' }]),
    });

    const response = await agent.send(turns);

    expect(response.toolCalls).toEqual([{ name: 'lookup_order', arguments: { id: 42, expand: true } }]);
    // content is null on a pure tool-call turn; the reply is empty, not an error
    expect(response.reply).toBe('');
  });

  test('parses multiple parallel tool calls', async ({ server }) => {
    const agent = openaiAgent({ model: 'gpt-test', apiKey: 'sk-test', baseUrl: server.baseUrl });
    server.respond({
      body: toolCallResponse(
        [
          { name: 'lookup_order', arguments: '{"id": 1}' },
          { name: 'lookup_customer', arguments: '{"email": "a@b.c"}' },
        ],
        'Checking both now.'
      ),
    });

    const response = await agent.send(turns);

    expect(response.toolCalls).toEqual([
      { name: 'lookup_order', arguments: { id: 1 } },
      { name: 'lookup_customer', arguments: { email: 'a@b.c' } },
    ]);
    expect(response.reply).toBe('Checking both now.');
  });

  test('malformed JSON in tool-call arguments throws an error naming the tool and the raw string', async ({
    server,
  }) => {
    const agent = openaiAgent({ model: 'gpt-test', apiKey: 'sk-test', baseUrl: server.baseUrl });
    server.respond({
      body: toolCallResponse([{ name: 'lookup_order', arguments: '{"id": 42,,}' }]),
    });

    const failure = await agent.send(turns).then(
      () => null,
      (e: unknown) => e as Error
    );

    expect(failure?.message).toMatch(/multiturn openaiAgent: tool call "lookup_order" has invalid JSON/);
    expect(failure?.message).toContain('{"id": 42,,}');
  });

  test('a response without tool calls leaves toolCalls undefined', async ({ server }) => {
    const agent = openaiAgent({ model: 'gpt-test', apiKey: 'sk-test', baseUrl: server.baseUrl });
    server.respond({ body: completion('plain text reply') });

    const response = await agent.send(turns);

    expect(response.toolCalls).toBeUndefined();
  });
});

test.describe('openaiAgent retry/backoff/timeout', () => {
  const options = (server: { baseUrl: string }) => ({
    model: 'gpt-test',
    apiKey: 'sk-test',
    baseUrl: server.baseUrl,
    retryDelayMs: 1,
  });

  test('retries a 429 and a 5xx, reporting attempts in meta', async ({ server }) => {
    const agent = openaiAgent(options(server));
    server.respond({ status: 429 }, { status: 503 }, { body: completion('recovered') });

    const response = await agent.send(turns);

    expect(response.reply).toBe('recovered');
    expect(response.meta?.attempts).toBe(3);
    expect(response.meta?.retriedErrors).toEqual(['HTTP 429', 'HTTP 503']);
  });

  test('does not retry a non-429 4xx', async ({ server }) => {
    const agent = openaiAgent(options(server));
    server.respond({ status: 401, body: { error: { message: 'bad key' } } });

    await expect(agent.send(turns)).rejects.toThrow(/multiturn openaiAgent: 401/);
    expect(server.requests).toHaveLength(1);
  });

  test('retries network failures and brands the final error', async () => {
    const agent = openaiAgent({
      model: 'gpt-test',
      apiKey: 'sk-test',
      baseUrl: 'http://127.0.0.1:9',
      retryDelayMs: 1,
    });

    await expect(agent.send(turns)).rejects.toThrow(
      /multiturn openaiAgent: request to .* failed after 3 attempts/
    );
  });

  test('timeoutMs is configurable and aborts a slow response', async ({ server }) => {
    const agent = openaiAgent({ ...options(server), timeoutMs: 100, retries: 0 });
    server.respond({ body: completion('too late'), delayMs: 1_000 });

    await expect(agent.send(turns)).rejects.toThrow(/multiturn openaiAgent: request to .* failed/);
  });

  test('the timeout budget resets on every retry attempt', async ({ server }) => {
    const agent = openaiAgent({ ...options(server), timeoutMs: 150 });
    server.respond({ body: completion('too late'), delayMs: 600 }, { body: completion('fast enough') });

    const response = await agent.send(turns);

    expect(response.reply).toBe('fast enough');
    expect(response.meta?.attempts).toBe(2);
    expect(response.meta?.retriedErrors).toEqual(['TimeoutError']);
  });
});
