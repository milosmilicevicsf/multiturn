import { test, expect } from './fixtures';
import { judge } from '../src';

const verdictResponse = (content: string) => ({ choices: [{ message: { content } }] });

test.describe('judge', () => {
  test('sends a temperature-0 chat completion with the rubric and text', async ({ server }) => {
    server.respond({ body: verdictResponse('{"pass": true, "reason": "ok"}') });

    await judge(
      { rubric: 'apologizes to the customer', text: 'We are so sorry.' },
      { apiKey: 'sk-test', baseUrl: server.baseUrl, model: 'judge-model' }
    );

    const request = server.requests[0];
    expect(request.url).toBe('/chat/completions');
    const body = request.body as {
      model: string;
      temperature: number;
      messages: { role: string; content: string }[];
    };
    expect(body.model).toBe('judge-model');
    expect(body.temperature).toBe(0);
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[1].content).toContain('RUBRIC: apologizes to the customer');
    expect(body.messages[1].content).toContain('We are so sorry.');
  });

  test('returns a passing verdict with its reason', async ({ server }) => {
    server.respond({ body: verdictResponse('{"pass": true, "reason": "clearly apologizes"}') });

    const verdict = await judge(
      { rubric: 'apologizes', text: 'Sorry!' },
      { apiKey: 'sk-test', baseUrl: server.baseUrl }
    );

    expect(verdict).toEqual({ pass: true, reason: 'clearly apologizes' });
  });

  test('extracts the verdict JSON even when wrapped in prose', async ({ server }) => {
    server.respond({ body: verdictResponse('Here is my verdict: {"pass": false, "reason": "no apology"} Hope that helps!') });

    const verdict = await judge(
      { rubric: 'apologizes', text: 'Deal with it.' },
      { apiKey: 'sk-test', baseUrl: server.baseUrl }
    );

    expect(verdict).toEqual({ pass: false, reason: 'no apology' });
  });

  test('throws a could-not-parse error when the model output has no verdict', async ({ server }) => {
    server.respond({ body: verdictResponse('I am unable to judge this.') });

    await expect(
      judge({ rubric: 'apologizes', text: 'Sorry!' }, { apiKey: 'sk-test', baseUrl: server.baseUrl })
    ).rejects.toThrow(/could not parse verdict[\s\S]*unable to judge/);
  });

  test('a non-2xx response throws with the status', async ({ server }) => {
    server.respond({ status: 500, body: { error: 'boom' } });

    await expect(
      judge(
        { rubric: 'apologizes', text: 'Sorry!' },
        { apiKey: 'sk-test', baseUrl: server.baseUrl, retries: 0 }
      )
    ).rejects.toThrow(/multiturn judge: 500/);
  });

  test('throws an actionable error when no API key is available', async () => {
    const saved = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      await expect(judge({ rubric: 'apologizes', text: 'Sorry!' })).rejects.toThrow(/OPENAI_API_KEY/);
    } finally {
      if (saved !== undefined) process.env.OPENAI_API_KEY = saved;
    }
  });
});

test.describe('judge retry/backoff', () => {
  const config = (server: { baseUrl: string }) => ({
    apiKey: 'sk-test',
    baseUrl: server.baseUrl,
    retryDelayMs: 1,
  });

  test('retries a 429 and a 5xx, then returns the verdict', async ({ server }) => {
    server.respond(
      { status: 429 },
      { status: 500 },
      { body: verdictResponse('{"pass": true, "reason": "ok"}') }
    );

    const verdict = await judge({ rubric: 'apologizes', text: 'Sorry!' }, config(server));

    expect(verdict).toEqual({ pass: true, reason: 'ok' });
    expect(server.requests).toHaveLength(3);
  });

  test('does not retry a non-429 4xx', async ({ server }) => {
    server.respond({ status: 401, body: { error: 'bad key' } });

    await expect(
      judge({ rubric: 'apologizes', text: 'Sorry!' }, config(server))
    ).rejects.toThrow(/multiturn judge: 401/);
    expect(server.requests).toHaveLength(1);
  });

  test('does not retry an unparseable verdict — a model-output problem, not a transport one', async ({
    server,
  }) => {
    server.respond({ body: verdictResponse('I refuse to answer in JSON.') });

    await expect(
      judge({ rubric: 'apologizes', text: 'Sorry!' }, config(server))
    ).rejects.toThrow(/could not parse verdict/);
    expect(server.requests).toHaveLength(1);
  });

  test('retries network failures and brands the final error', async () => {
    await expect(
      judge(
        { rubric: 'apologizes', text: 'Sorry!' },
        { apiKey: 'sk-test', baseUrl: 'http://127.0.0.1:9', retryDelayMs: 1 }
      )
    ).rejects.toThrow(/multiturn judge: request to .* failed after 3 attempts/);
  });

  test('retries defaults to 2: three attempts before giving up', async ({ server }) => {
    server.respond({ status: 503 }, { status: 503 }, { status: 503 });

    await expect(
      judge({ rubric: 'apologizes', text: 'Sorry!' }, config(server))
    ).rejects.toThrow(/multiturn judge: 503.*after 3 attempts/);
    expect(server.requests).toHaveLength(3);
  });

  test('retries: 0 disables retrying entirely', async ({ server }) => {
    server.respond({ status: 503 }, { body: verdictResponse('{"pass": true, "reason": "ok"}') });

    await expect(
      judge({ rubric: 'apologizes', text: 'Sorry!' }, { ...config(server), retries: 0 })
    ).rejects.toThrow(/multiturn judge: 503/);
    expect(server.requests).toHaveLength(1);
  });
});
