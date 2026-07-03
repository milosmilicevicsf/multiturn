import { expect as baseExpect } from '@playwright/test';
import { judge, JudgeConfig } from '../judge/judge';

/**
 * Playwright expect, extended with multiturn's semantic matcher.
 *
 *   await expect(convo.lastReply()).toSatisfy('acknowledges frustration and apologizes');
 *
 * Deterministic checks should keep using built-in matchers
 * (toContain, toMatch, toEqual...). Use toSatisfy only where
 * meaning matters more than exact wording.
 */
export const expect = baseExpect.extend({
  async toSatisfy(received: string, rubric: string, config?: JudgeConfig) {
    if (typeof received !== 'string') {
      return {
        pass: false,
        message: () => `toSatisfy expects a string, received ${typeof received}. Did you mean expect(convo.lastReply())?`,
      };
    }
    const verdict = await judge({ rubric, text: received }, config);
    return {
      pass: verdict.pass,
      message: () =>
        [
          `Semantic assertion ${verdict.pass ? 'passed but was negated' : 'failed'}.`,
          `Rubric: ${rubric}`,
          `Judge reason: ${verdict.reason}`,
          `Text: ${received}`,
        ].join('\n'),
    };
  },
});
