import { test, expect } from './fixtures';
import { httpAgent } from '../src';
import type { AgentMessage, AgentResponse } from '../src';

const oneUserTurn: AgentMessage[] = [{ role: 'user', content: 'hello' }];

test.describe('httpAgent request building', () => {
  test('POSTs { messages } as JSON by default', async ({ server }) => {
    const agent = httpAgent({ url: server.baseUrl });
    server.respond({ body: { reply: 'hi' } });

    await agent.send(oneUserTurn);

    expect(server.requests[0].method).toBe('POST');
    expect(server.requests[0].headers['content-type']).toBe('application/json');
    expect(server.requests[0].body).toEqual({ messages: [{ role: 'user', content: 'hello' }] });
  });

  test('sends custom headers and a custom buildRequest body', async ({ server }) => {
    const agent = httpAgent({
      url: server.baseUrl,
      headers: { authorization: 'Bearer token-123' },
      buildRequest: (messages) => ({ history: messages, channel: 'test' }),
    });
    server.respond({ body: { reply: 'hi' } });

    await agent.send(oneUserTurn);

    expect(server.requests[0].headers.authorization).toBe('Bearer token-123');
    expect(server.requests[0].body).toEqual({
      history: [{ role: 'user', content: 'hello' }],
      channel: 'test',
    });
  });
});

test.describe('httpAgent response parsing', () => {
  test('returns reply and events from the default response shape', async ({ server }) => {
    const agent = httpAgent({ url: server.baseUrl });
    server.respond({ body: { reply: 'the answer', events: [{ type: 'handoff' }] } });

    const response = await agent.send(oneUserTurn);

    expect(response.reply).toBe('the answer');
    expect(response.events).toEqual([{ type: 'handoff' }]);
  });

  test('maps a custom API shape through parseResponse', async ({ server }) => {
    const agent = httpAgent({
      url: server.baseUrl,
      parseResponse: (body) => {
        const b = body as { answer: string; signals: { type: string }[] };
        return { reply: b.answer, events: b.signals };
      },
    });
    server.respond({ body: { answer: 'mapped', signals: [{ type: 'escalation' }] } });

    const response = await agent.send(oneUserTurn);

    expect(response.reply).toBe('mapped');
    expect(response.events).toEqual([{ type: 'escalation' }]);
  });

  test('keeps the raw body and adds latency meta', async ({ server }) => {
    const agent = httpAgent({ url: server.baseUrl });
    server.respond({ body: { reply: 'hi', extra: 'preserved' } });

    const response: AgentResponse = await agent.send(oneUserTurn);

    expect(response.raw).toEqual({ reply: 'hi', extra: 'preserved' });
    expect(typeof response.meta?.latencyMs).toBe('number');
  });
});

test.describe('httpAgent error paths', () => {
  test('a non-2xx response throws with status and body', async ({ server }) => {
    const agent = httpAgent({ url: server.baseUrl });
    server.respond({ status: 503, body: { error: 'overloaded' } });

    await expect(agent.send(oneUserTurn)).rejects.toThrow(/multiturn httpAgent: 503[\s\S]*overloaded/);
  });

  test('a throwing buildRequest is wrapped with context and cause', async ({ server }) => {
    const original = new Error('bad transcript state');
    const agent = httpAgent({
      url: server.baseUrl,
      buildRequest: () => {
        throw original;
      },
    });

    const failure = await agent.send(oneUserTurn).then(
      () => null,
      (e: unknown) => e as Error
    );

    expect(failure?.message).toMatch(/multiturn httpAgent: buildRequest threw.*bad transcript state/);
    expect(failure?.cause).toBe(original);
    // the request must never have been sent
    expect(server.requests).toHaveLength(0);
  });

  test('a throwing parseResponse is wrapped with the response body and cause', async ({ server }) => {
    const original = new TypeError("Cannot read properties of undefined (reading 'answer')");
    const agent = httpAgent({
      url: server.baseUrl,
      parseResponse: () => {
        throw original;
      },
    });
    server.respond({ body: { unexpected: 'shape' } });

    const failure = await agent.send(oneUserTurn).then(
      () => null,
      (e: unknown) => e as Error
    );

    expect(failure?.message).toMatch(/multiturn httpAgent: parseResponse threw/);
    expect(failure?.message).toContain('"unexpected"');
    expect(failure?.cause).toBe(original);
  });

  test('a parseResponse result without a string reply throws an actionable error', async ({ server }) => {
    const agent = httpAgent({ url: server.baseUrl });
    server.respond({ body: { answer: 'wrong field name' } });

    await expect(agent.send(oneUserTurn)).rejects.toThrow(
      /multiturn httpAgent: .*string "reply".*got undefined.*parseResponse/i
    );
  });

  test('a network failure rejects (current behavior pinned, branding lands with retries)', async () => {
    // nothing listens on this port
    const agent = httpAgent({ url: 'http://127.0.0.1:9' });
    await expect(agent.send(oneUserTurn)).rejects.toThrow();
  });

  test('a response slower than timeoutMs rejects (current behavior pinned)', async ({ server }) => {
    const agent = httpAgent({ url: server.baseUrl, timeoutMs: 100 });
    server.respond({ body: { reply: 'too late' }, delayMs: 1_000 });

    await expect(agent.send(oneUserTurn)).rejects.toThrow();
  });
});
