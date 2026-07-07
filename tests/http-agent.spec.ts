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
    const agent = httpAgent({ url: server.baseUrl, retries: 0 });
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

  test('a network failure rejects with a branded message and the cause preserved', async () => {
    // nothing listens on this port
    const agent = httpAgent({ url: 'http://127.0.0.1:9', retries: 0 });

    const failure = await agent.send(oneUserTurn).then(
      () => null,
      (e: unknown) => e as Error
    );

    expect(failure?.message).toMatch(/multiturn httpAgent: request to http:\/\/127\.0\.0\.1:9 failed/);
    expect(failure?.cause).toBeInstanceOf(Error);
  });

  test('a response slower than timeoutMs rejects with a branded message', async ({ server }) => {
    const agent = httpAgent({ url: server.baseUrl, timeoutMs: 100, retries: 0 });
    server.respond({ body: { reply: 'too late' }, delayMs: 1_000 });

    await expect(agent.send(oneUserTurn)).rejects.toThrow(/multiturn httpAgent: request to .* failed/);
  });
});

test.describe('httpAgent tool-call passthrough', () => {
  test('passes a toolCalls array from a custom parseResponse through untouched', async ({ server }) => {
    const agent = httpAgent({
      url: server.baseUrl,
      parseResponse: (body) => {
        const b = body as { answer: string; tools: { tool: string; args: Record<string, unknown> }[] };
        return {
          reply: b.answer,
          toolCalls: b.tools.map((t) => ({ name: t.tool, arguments: t.args })),
        };
      },
    });
    server.respond({
      body: { answer: 'done', tools: [{ tool: 'lookup_order', args: { id: 42 } }] },
    });

    const response = await agent.send(oneUserTurn);

    expect(response.toolCalls).toEqual([{ name: 'lookup_order', arguments: { id: 42 } }]);
  });

  test('leaves toolCalls undefined when parseResponse reports none', async ({ server }) => {
    const agent = httpAgent({ url: server.baseUrl });
    server.respond({ body: { reply: 'no tools here' } });

    const response = await agent.send(oneUserTurn);

    expect(response.toolCalls).toBeUndefined();
  });

  test('a malformed toolCalls shape from parseResponse throws an actionable error', async ({ server }) => {
    const agent = httpAgent({
      url: server.baseUrl,
      parseResponse: () => ({
        reply: 'ok',
        toolCalls: [{ name: 'lookup_order', arguments: 'not-an-object' }],
      }) as never,
    });
    server.respond({ body: { reply: 'ignored' } });

    await expect(agent.send(oneUserTurn)).rejects.toThrow(
      /multiturn httpAgent: expected "toolCalls".*array of \{ name: string, arguments: object \}/
    );
  });

  test('a non-array toolCalls value from parseResponse throws the same error', async ({ server }) => {
    const agent = httpAgent({
      url: server.baseUrl,
      parseResponse: () => ({ reply: 'ok', toolCalls: 'lookup_order' }) as never,
    });
    server.respond({ body: { reply: 'ignored' } });

    await expect(agent.send(oneUserTurn)).rejects.toThrow(/multiturn httpAgent: expected "toolCalls"/);
  });
});

test.describe('httpAgent retry/backoff', () => {
  test('retries a 429 and succeeds, reporting attempts and retried errors in meta', async ({ server }) => {
    const agent = httpAgent({ url: server.baseUrl, retryDelayMs: 1 });
    server.respond({ status: 429, body: { error: 'rate limited' } }, { body: { reply: 'recovered' } });

    const response = await agent.send(oneUserTurn);

    expect(response.reply).toBe('recovered');
    expect(response.meta?.attempts).toBe(2);
    expect(response.meta?.retriedErrors).toEqual(['HTTP 429']);
  });

  test('retries a 500 and succeeds', async ({ server }) => {
    const agent = httpAgent({ url: server.baseUrl, retryDelayMs: 1 });
    server.respond({ status: 500, body: { error: 'boom' } }, { body: { reply: 'recovered' } });

    const response = await agent.send(oneUserTurn);

    expect(response.reply).toBe('recovered');
    expect(response.meta?.attempts).toBe(2);
    expect(server.requests).toHaveLength(2);
  });

  test('does not retry a non-429 4xx: fails immediately on the first attempt', async ({ server }) => {
    const agent = httpAgent({ url: server.baseUrl, retryDelayMs: 1 });
    server.respond({ status: 400, body: { error: 'bad request' } }, { body: { reply: 'never reached' } });

    await expect(agent.send(oneUserTurn)).rejects.toThrow(/multiturn httpAgent: 400[\s\S]*bad request/);
    expect(server.requests).toHaveLength(1);
  });

  test('exhausting all retries surfaces the final error with attempt info (default retries = 2)', async ({
    server,
  }) => {
    const agent = httpAgent({ url: server.baseUrl, retryDelayMs: 1 });
    server.respond(
      { status: 503, body: { error: 'one' } },
      { status: 503, body: { error: 'two' } },
      { status: 503, body: { error: 'three' } }
    );

    const failure = await agent.send(oneUserTurn).then(
      () => null,
      (e: unknown) => e as Error
    );

    expect(failure?.message).toMatch(/multiturn httpAgent: 503/);
    expect(failure?.message).toContain('after 3 attempts');
    expect(failure?.message).toContain('HTTP 503, HTTP 503');
    expect(server.requests).toHaveLength(3);
  });

  test('retries is configurable: retries: 4 makes five attempts before succeeding', async ({ server }) => {
    const agent = httpAgent({ url: server.baseUrl, retries: 4, retryDelayMs: 1 });
    server.respond(
      { status: 500 },
      { status: 500 },
      { status: 500 },
      { status: 500 },
      { body: { reply: 'finally' } }
    );

    const response = await agent.send(oneUserTurn);

    expect(response.reply).toBe('finally');
    expect(response.meta?.attempts).toBe(5);
    expect(response.meta?.retriedErrors).toEqual(['HTTP 500', 'HTTP 500', 'HTTP 500', 'HTTP 500']);
  });

  test('honors a Retry-After header on 429 instead of the computed backoff', async ({ server }) => {
    const agent = httpAgent({ url: server.baseUrl, retryDelayMs: 1 });
    server.respond(
      { status: 429, headers: { 'retry-after': '1' }, body: { error: 'rate limited' } },
      { body: { reply: 'recovered' } }
    );

    const started = Date.now();
    const response = await agent.send(oneUserTurn);
    const elapsed = Date.now() - started;

    expect(response.meta?.attempts).toBe(2);
    // retryDelayMs of 1 would retry near-instantly; the 1s Retry-After must dominate
    expect(elapsed).toBeGreaterThanOrEqual(900);
  });

  test('retries network failures and brands the final error with attempt info', async () => {
    // nothing listens on this port
    const agent = httpAgent({ url: 'http://127.0.0.1:9', retryDelayMs: 1 });

    const failure = await agent.send(oneUserTurn).then(
      () => null,
      (e: unknown) => e as Error
    );

    expect(failure?.message).toMatch(/multiturn httpAgent: request to .* failed after 3 attempts/);
    expect(failure?.cause).toBeInstanceOf(Error);
  });

  test('retries timeouts, with a fresh timeout budget per attempt', async ({ server }) => {
    const agent = httpAgent({ url: server.baseUrl, timeoutMs: 150, retryDelayMs: 1 });
    server.respond({ body: { reply: 'too late' }, delayMs: 600 }, { body: { reply: 'fast enough' } });

    const response = await agent.send(oneUserTurn);

    expect(response.reply).toBe('fast enough');
    expect(response.meta?.attempts).toBe(2);
    expect(response.meta?.retriedErrors).toEqual(['TimeoutError']);
  });
});
