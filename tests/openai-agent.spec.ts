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
