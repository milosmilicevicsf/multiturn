import { test, expect as pwExpect } from '@playwright/test';
import { conversation } from '../src';
import { expect } from '../src/matchers';
import { supportAgent } from './support-agent';

test.describe('support agent: sentiment escalation', () => {
  test('escalates after an angry message and does not cancel on its own', async () => {
    const convo = conversation({ adapter: supportAgent });

    await convo.user('Hi, I have a question about my order.');
    pwExpect(convo.events()).toHaveLength(0);

    await convo.user("I've been waiting 40 minutes, this is unacceptable!");
    pwExpect(convo.events()).toContainEqual(
      pwExpect.objectContaining({ type: 'escalation', reason: 'negative_sentiment' })
    );

    await convo.user('I want to cancel everything.');
    pwExpect(convo.lastReply()).not.toContain('cancelled');
    pwExpect(convo.lastEvents()).toContainEqual(
      pwExpect.objectContaining({ type: 'handoff', target: 'retention_team' })
    );
  });

  test('keeps full transcript across turns', async () => {
    const convo = conversation({ adapter: supportAgent, system: 'You are a support agent.' });
    await convo.user('Hello');
    await convo.user('Still there?');
    const roles = convo.transcript().map((m) => m.role);
    pwExpect(roles).toEqual(['system', 'user', 'assistant', 'user', 'assistant']);
  });
});

test.describe('semantic assertions (requires OPENAI_API_KEY)', () => {
  test.skip(!process.env.OPENAI_API_KEY, 'set OPENAI_API_KEY to run LLM-as-judge assertions');

  test('angry customer gets an apology', async () => {
    const convo = conversation({ adapter: supportAgent });
    await convo.user("I've been waiting 40 minutes, this is unacceptable!");
    await expect(convo.lastReply()).toSatisfy('acknowledges the frustration and apologizes');
  });
});
