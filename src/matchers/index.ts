import * as fs from 'node:fs';
import { expect as baseExpect, test } from '@playwright/test';
import type { TestInfo } from '@playwright/test';
import { judge, judgeReplyEquivalence, JudgeConfig } from '../judge/judge';
import { SNAPSHOT_SCHEMA_VERSION } from '../conversation';
import { ConversationSnapshot } from '../types';
import { errorMessage } from '../internal/errors';

export interface ConversationSnapshotOptions {
  /**
   * When `true`, replies that differ textually from the recorded run are
   * compared semantically by an LLM judge (temperature 0,
   * fail-when-ambiguous) instead of exact-matching. Every other field
   * still exact-matches. Default `false` — deterministic by default.
   */
  judgeReplies?: boolean;
}

/** Per-test counter so multiple snapshots in one test get distinct file names. */
const snapshotCounters = new WeakMap<TestInfo, number>();

function currentTestInfo(): TestInfo {
  try {
    return test.info();
  } catch {
    throw new Error(
      'multiturn: toMatchConversationSnapshot must be called from inside a running Playwright test.'
    );
  }
}

/**
 * Reads and version-checks the saved snapshot file. Returns `undefined`
 * when there is no saved file yet (first run / after deletion).
 */
function readSavedSnapshot(filePath: string): ConversationSnapshot | undefined {
  if (!fs.existsSync(filePath)) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    throw new Error(
      `multiturn: the saved conversation snapshot at ${filePath} is not valid JSON. ` +
        'Re-record it with --update-snapshots.'
    );
  }
  const savedVersion = (parsed as ConversationSnapshot).schemaVersion;
  if (savedVersion !== SNAPSHOT_SCHEMA_VERSION) {
    throw new Error(
      `multiturn: the saved conversation snapshot at ${filePath} has schemaVersion ${String(savedVersion)}, ` +
        `but this version of multiturn uses schemaVersion ${SNAPSHOT_SCHEMA_VERSION}. ` +
        'Re-record it with --update-snapshots.'
    );
  }
  return parsed as ConversationSnapshot;
}

/**
 * For each turn whose reply differs textually from the recorded one, asks
 * the equivalence judge; judged-equivalent replies are substituted with the
 * saved text so they disappear from the diff, while genuinely divergent
 * replies keep the actual text so Playwright's diff shows what changed.
 */
async function reconcileEquivalentReplies(
  actual: ConversationSnapshot,
  saved: ConversationSnapshot,
  config?: JudgeConfig
): Promise<ConversationSnapshot> {
  const turns = [...actual.turns];
  for (let i = 0; i < turns.length; i++) {
    const actualTurn = turns[i];
    const savedTurn = saved.turns[i];
    if (!actualTurn || !savedTurn || savedTurn.reply === actualTurn.reply) continue;
    if (await judgeReplyEquivalence(savedTurn.reply, actualTurn.reply, config)) {
      turns[i] = { ...actualTurn, reply: savedTurn.reply };
    }
  }
  return { ...actual, turns };
}

/**
 * Playwright expect, extended with multiturn's semantic matcher and the
 * conversation snapshot matcher.
 *
 *   await expect(convo.lastReply()).toSatisfy('acknowledges frustration and apologizes');
 *   await expect(convo.snapshot()).toMatchConversationSnapshot();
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

  /**
   * Compares a `convo.snapshot()` against the snapshot recorded for this
   * test, on Playwright's own snapshot machinery: conventional file
   * location, `--update-snapshots` recording, and report diffs all behave
   * exactly like `toMatchSnapshot`.
   */
  async toMatchConversationSnapshot(
    received: ConversationSnapshot,
    options: ConversationSnapshotOptions = {}
  ) {
    if (received?.schemaVersion !== SNAPSHOT_SCHEMA_VERSION || !Array.isArray(received?.turns)) {
      return {
        pass: false,
        message: () =>
          'toMatchConversationSnapshot expects the result of convo.snapshot(). ' +
          `Received: ${JSON.stringify(received)}`,
      };
    }

    const info = currentTestInfo();
    const count = (snapshotCounters.get(info) ?? 0) + 1;
    snapshotCounters.set(info, count);
    const name = `conversation-${count}.json`;

    // when snapshots are being (re)written there is nothing to version-check or judge against
    const updating = info.config.updateSnapshots === 'all' || info.config.updateSnapshots === 'changed';
    const saved = updating ? undefined : readSavedSnapshot(info.snapshotPath(name));

    const payload =
      options.judgeReplies && saved ? await reconcileEquivalentReplies(received, saved) : received;

    try {
      baseExpect(`${JSON.stringify(payload, null, 2)}\n`).toMatchSnapshot(name);
      return { pass: true, message: () => `conversation snapshot ${name} matched` };
    } catch (error) {
      return { pass: false, message: () => errorMessage(error) };
    }
  },
});