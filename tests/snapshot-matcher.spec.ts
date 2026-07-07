import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test, expect } from './fixtures';
import { conversation, mockAgent, expect as multiturnExpect } from '../src';
import type { AgentResponse, ConversationSnapshot } from '../src';

/** Drives a scripted conversation, one user turn per scripted response. */
async function recordedRun(script: Array<Partial<AgentResponse> & { reply: string }>) {
  let turn = 0;
  const convo = conversation({ adapter: mockAgent(() => script[turn++] as AgentResponse) });
  for (let n = 1; n <= script.length; n++) {
    await convo.user(`turn ${n}`);
  }
  return convo;
}

/** Writes a saved snapshot to this test's conventional Playwright snapshot location. */
function seedSnapshot(snapshot: unknown): string {
  const file = test.info().snapshotPath('conversation-1.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(snapshot, null, 2)}\n`);
  return file;
}

/** Runs an assertion and captures its failure message, or null if it passed. */
async function failureOf(assertion: Promise<void>): Promise<string | null> {
  try {
    await assertion;
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

// seeded-file tests assume snapshots are compared, not rewritten
function skipWhenUpdatingSnapshots(): void {
  const mode = test.info().config.updateSnapshots;
  test.skip(mode === 'all' || mode === 'changed', 'not meaningful under --update-snapshots');
}

test.afterEach(() => {
  const seeded = test.info().snapshotPath('conversation-1.json');
  if (fs.existsSync(seeded)) fs.rmSync(seeded);
});

test.describe('toMatchConversationSnapshot: recording via native --update-snapshots', () => {
  test('a run with --update-snapshots writes the snapshot file; an identical second run passes', async () => {
    test.slow();
    const repoRoot = path.resolve(__dirname, '..');
    const dir = test.info().outputPath('nested');
    fs.mkdirSync(path.join(dir, 'specs'), { recursive: true });
    // explicit outputDir is load-bearing: without it the nested run resolves its
    // outputDir to the REPO's test-results and tries to clear the parent run's output
    fs.writeFileSync(
      path.join(dir, 'playwright.config.ts'),
      "import { defineConfig } from '@playwright/test';\n" +
        "export default defineConfig({ testDir: './specs', outputDir: './results', reporter: [['list']] });\n"
    );
    const srcImport = path.join(repoRoot, 'src', 'index.ts').replace(/\\/g, '/');
    fs.writeFileSync(
      path.join(dir, 'specs', 'record.spec.ts'),
      `
import { test } from '@playwright/test';
import { conversation, mockAgent, expect } from '${srcImport}';

test('conversation regression', async () => {
  const convo = conversation({
    adapter: mockAgent(() => ({
      reply: 'Your order has shipped.',
      events: [{ type: 'notification' }],
      toolCalls: [{ name: 'lookup_order', arguments: { id: 7 } }],
    })),
  });
  await convo.user('Where is my order?');
  await expect(convo.snapshot()).toMatchConversationSnapshot();
});
`
    );

    // a worker environment leaks into child runs; strip it so the nested runner starts clean
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && !/^(PLAYWRIGHT|PW_|TEST_)/.test(key)) env[key] = value;
    }
    const run = (...args: string[]) =>
      spawnSync(
        process.execPath,
        [path.join(repoRoot, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', ...args],
        { cwd: dir, encoding: 'utf8', env, timeout: 120_000 }
      );

    const recording = run('--update-snapshots');
    expect(recording.status, `recording run failed:\n${recording.stdout}\n${recording.stderr}`).toBe(0);

    const snapshotsDir = path.join(dir, 'specs', 'record.spec.ts-snapshots');
    const files = fs.readdirSync(snapshotsDir).filter((f) => /^conversation-1.*\.json$/.test(f));
    expect(files).toHaveLength(1);
    const saved = JSON.parse(
      fs.readFileSync(path.join(snapshotsDir, files[0]), 'utf8')
    ) as ConversationSnapshot;
    expect(saved.schemaVersion).toBe(1);
    expect(saved.turns).toEqual([
      {
        user: 'Where is my order?',
        reply: 'Your order has shipped.',
        events: [{ type: 'notification' }],
        toolCalls: [{ name: 'lookup_order', arguments: { id: 7 } }],
      },
    ]);

    const verification = run();
    expect(verification.status, `verification run failed:\n${verification.stdout}\n${verification.stderr}`).toBe(0);
  });
});

test.describe('toMatchConversationSnapshot: exact match', () => {
  test('passes when the current run matches the saved snapshot exactly', async () => {
    const convo = await recordedRun([
      { reply: 'Hello!', events: [{ type: 'greeting' }] },
      { reply: 'Goodbye.', toolCalls: [{ name: 'close_ticket', arguments: { id: 1 } }] },
    ]);
    seedSnapshot(convo.snapshot());

    await multiturnExpect(convo.snapshot()).toMatchConversationSnapshot();
  });

  test('fails on a changed reply, with both wordings visible in the diff', async () => {
    skipWhenUpdatingSnapshots();
    const convo = await recordedRun([{ reply: 'Current wording.' }]);
    const saved = convo.snapshot();
    saved.turns[0].reply = 'Recorded wording.';
    seedSnapshot(saved);

    const message = await failureOf(
      multiturnExpect(convo.snapshot()).toMatchConversationSnapshot()
    );

    expect(message).not.toBeNull();
    expect(message).toContain('Current wording.');
    expect(message).toContain('Recorded wording.');
  });

  test('fails on a changed event', async () => {
    skipWhenUpdatingSnapshots();
    const convo = await recordedRun([{ reply: 'ok', events: [{ type: 'escalation' }] }]);
    const saved = convo.snapshot();
    saved.turns[0].events = [{ type: 'handoff' }];
    seedSnapshot(saved);

    const message = await failureOf(
      multiturnExpect(convo.snapshot()).toMatchConversationSnapshot()
    );

    expect(message).not.toBeNull();
    expect(message).toContain('escalation');
    expect(message).toContain('handoff');
  });

  test('fails on a changed tool call', async () => {
    skipWhenUpdatingSnapshots();
    const convo = await recordedRun([
      { reply: 'ok', toolCalls: [{ name: 'issue_refund', arguments: { amount: 100 } }] },
    ]);
    const saved = convo.snapshot();
    saved.turns[0].toolCalls = [{ name: 'issue_refund', arguments: { amount: 10 } }];
    seedSnapshot(saved);

    const message = await failureOf(
      multiturnExpect(convo.snapshot()).toMatchConversationSnapshot()
    );

    expect(message).not.toBeNull();
    expect(message).toContain('issue_refund');
  });

  test('a saved snapshot with a mismatched schemaVersion throws a re-record error instead of comparing', async () => {
    skipWhenUpdatingSnapshots();
    const convo = await recordedRun([{ reply: 'hi' }]);
    seedSnapshot({ ...convo.snapshot(), schemaVersion: 2 });

    const message = await failureOf(
      multiturnExpect(convo.snapshot()).toMatchConversationSnapshot()
    );

    expect(message).toMatch(/schemaVersion 2/);
    expect(message).toContain('--update-snapshots');
  });
});

test.describe('toMatchConversationSnapshot: judgeReplies', () => {
  /** Points the judge at the fixture server for the duration of one callback. */
  async function withJudgeEnv(baseUrl: string, run: () => Promise<void>): Promise<void> {
    const savedKey = process.env.OPENAI_API_KEY;
    const savedBaseUrl = process.env.MULTITURN_JUDGE_BASE_URL;
    process.env.OPENAI_API_KEY = 'test-key';
    process.env.MULTITURN_JUDGE_BASE_URL = baseUrl;
    try {
      await run();
    } finally {
      if (savedKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = savedKey;
      if (savedBaseUrl === undefined) delete process.env.MULTITURN_JUDGE_BASE_URL;
      else process.env.MULTITURN_JUDGE_BASE_URL = savedBaseUrl;
    }
  }

  const equivalenceVerdict = (equivalent: boolean) => ({
    choices: [{ message: { content: `{"equivalent": ${equivalent}}` } }],
  });

  test('off by default: a semantically equivalent paraphrase still fails, without consulting any judge', async ({
    server,
  }) => {
    skipWhenUpdatingSnapshots();
    const convo = await recordedRun([{ reply: 'Your parcel is on its way.' }]);
    const saved = convo.snapshot();
    saved.turns[0].reply = 'Your package is on the way.';
    seedSnapshot(saved);

    const message = await failureOf(
      multiturnExpect(convo.snapshot()).toMatchConversationSnapshot()
    );

    expect(message).not.toBeNull();
    expect(server.requests).toHaveLength(0);
  });

  test('passes when the judge deems differently-worded replies equivalent', async ({ server }) => {
    skipWhenUpdatingSnapshots();
    const convo = await recordedRun([{ reply: 'Your parcel is on its way.' }]);
    const saved = convo.snapshot();
    saved.turns[0].reply = 'Your package is on the way.';
    seedSnapshot(saved);
    server.respond({ body: equivalenceVerdict(true) });

    await withJudgeEnv(server.baseUrl, async () => {
      await multiturnExpect(convo.snapshot()).toMatchConversationSnapshot({ judgeReplies: true });
    });

    // exactly one judge call: only the one differing reply was judged
    expect(server.requests).toHaveLength(1);
  });

  test('fails with the real divergent text visible when the judge deems replies not equivalent', async ({
    server,
  }) => {
    skipWhenUpdatingSnapshots();
    const convo = await recordedRun([{ reply: 'Your order was cancelled.' }]);
    const saved = convo.snapshot();
    saved.turns[0].reply = 'Your order has shipped.';
    seedSnapshot(saved);
    server.respond({ body: equivalenceVerdict(false) });

    let message: string | null = null;
    await withJudgeEnv(server.baseUrl, async () => {
      message = await failureOf(
        multiturnExpect(convo.snapshot()).toMatchConversationSnapshot({ judgeReplies: true })
      );
    });

    expect(message).not.toBeNull();
    expect(message).toContain('Your order was cancelled.');
    expect(message).toContain('Your order has shipped.');
  });

  test('non-reply fields still exact-match even when judgeReplies is on', async ({ server }) => {
    skipWhenUpdatingSnapshots();
    const convo = await recordedRun([
      { reply: 'Your parcel is on its way.', events: [{ type: 'notification' }] },
    ]);
    const saved = convo.snapshot();
    saved.turns[0].reply = 'Your package is on the way.'; // equivalent per the judge
    saved.turns[0].events = [{ type: 'escalation' }]; // but the event changed
    seedSnapshot(saved);
    server.respond({ body: equivalenceVerdict(true) });

    let message: string | null = null;
    await withJudgeEnv(server.baseUrl, async () => {
      message = await failureOf(
        multiturnExpect(convo.snapshot()).toMatchConversationSnapshot({ judgeReplies: true })
      );
    });

    expect(message).not.toBeNull();
    expect(message).toContain('escalation');
    expect(message).toContain('notification');
  });
});