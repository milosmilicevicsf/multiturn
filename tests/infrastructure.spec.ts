import { test, expect } from './fixtures';

test.describe('test infrastructure smoke', () => {
  test('fixture server serves a scripted response and records the request', async ({ server }) => {
    server.respond({ status: 200, body: { reply: 'scripted' } });

    const res = await fetch(server.baseUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hello: 'world' }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reply: 'scripted' });
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0].method).toBe('POST');
    expect(server.requests[0].body).toEqual({ hello: 'world' });
  });

  test('fixture server serves queued responses in order', async ({ server }) => {
    server.respond({ status: 500, body: { error: 'boom' } }, { status: 200, body: { reply: 'recovered' } });

    const first = await fetch(server.baseUrl, { method: 'POST' });
    const second = await fetch(server.baseUrl, { method: 'POST' });

    expect(first.status).toBe(500);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ reply: 'recovered' });
  });
});
