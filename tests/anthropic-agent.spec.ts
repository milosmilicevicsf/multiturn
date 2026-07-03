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
    const agent = anthropicAgent({ model: 'claude-test', apiKey: 'ak-test', baseUrl: server.baseUrl });
    server.respond({ status: 529, body: { error: { message: 'overloaded' } } });

    await expect(agent.send(turns)).rejects.toThrow(/multiturn anthropicAgent: 529[\s\S]*overloaded/);
  });

  test('a response without a content array throws instead of a bare TypeError', async ({ server }) => {
    const agent = anthropicAgent({ model: 'claude-test', apiKey: 'ak-test', baseUrl: server.baseUrl });
    server.respond({ body: { message: 'not the messages API shape' } });

    await expect(agent.send(turns)).rejects.toThrow(/multiturn anthropicAgent: .*content.*array/i);
  });
});
