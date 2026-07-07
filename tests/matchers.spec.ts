import { test, expect as fixtureExpect } from './fixtures';
import { expect as multiturnExpect } from '../src';

const verdictResponse = (content: string) => ({ choices: [{ message: { content } }] });

/** Runs an assertion and captures its failure message, or null if it passed. */
async function failureOf(assertion: Promise<void>): Promise<string | null> {
  try {
    await assertion;
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

test.describe('toSatisfy', () => {
  test('passes when the judge verdict passes', async ({ server }) => {
    server.respond({ body: verdictResponse('{"pass": true, "reason": "apology present"}') });

    await multiturnExpect('We sincerely apologize.').toSatisfy('apologizes to the customer', {
      apiKey: 'sk-test',
      baseUrl: server.baseUrl,
    });
  });

  test('fails with the rubric and judge reason when the verdict fails', async ({ server }) => {
    server.respond({ body: verdictResponse('{"pass": false, "reason": "no apology anywhere"}') });

    const message = await failureOf(
      multiturnExpect('Deal with it.').toSatisfy('apologizes to the customer', {
        apiKey: 'sk-test',
        baseUrl: server.baseUrl,
      })
    );

    fixtureExpect(message).toContain('Rubric: apologizes to the customer');
    fixtureExpect(message).toContain('no apology anywhere');
    fixtureExpect(message).toContain('Deal with it.');
  });

  test('supports negation: .not.toSatisfy fails when the judge passes', async ({ server }) => {
    server.respond({ body: verdictResponse('{"pass": true, "reason": "definitely apologizes"}') });

    const message = await failureOf(
      multiturnExpect('We sincerely apologize.').not.toSatisfy('apologizes', {
        apiKey: 'sk-test',
        baseUrl: server.baseUrl,
      })
    );

    fixtureExpect(message).toContain('passed but was negated');
  });

  test('resolves normally when a transient judge failure is retried into a success', async ({ server }) => {
    server.respond(
      { status: 503 },
      { body: verdictResponse('{"pass": true, "reason": "apology present"}') }
    );

    await multiturnExpect('We sincerely apologize.').toSatisfy('apologizes to the customer', {
      apiKey: 'sk-test',
      baseUrl: server.baseUrl,
      retryDelayMs: 1,
    });

    fixtureExpect(server.requests).toHaveLength(2);
  });

  test('rejects non-string input with a pointer to convo.lastReply()', async () => {
    const message = await failureOf(
      multiturnExpect(42 as unknown as string).toSatisfy('is a number')
    );

    fixtureExpect(message).toContain('toSatisfy expects a string');
    fixtureExpect(message).toContain('convo.lastReply()');
  });
});
