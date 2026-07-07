# multiturn

**Playwright-style regression testing for AI agents and conversational flows.**

Most LLM eval tools test *models* with single prompts, in Python. `multiturn` tests *your agent* — the chatbot, voice bot, or agentic feature living behind your API — across full multi-turn conversations, in TypeScript, using the Playwright Test runner you already know.

```typescript
import { test, expect as pwExpect } from '@playwright/test';
import { conversation, httpAgent, expect } from 'multiturn';

test('escalates after negative sentiment', async () => {
  const convo = conversation({
    adapter: httpAgent({ url: process.env.AGENT_URL! }),
  });

  await convo.user("I've been waiting 40 minutes, this is unacceptable!");
  await expect(convo.lastReply()).toSatisfy('acknowledges frustration and apologizes');

  await convo.user('I want to cancel everything. Now.');
  pwExpect(convo.events()).toContainEqual(
    pwExpect.objectContaining({ type: 'escalation', reason: 'negative_sentiment' })
  );
});
```

If you know Playwright, you already know multiturn.

## Why

Teams shipping AI features hit the same wall: how do you put *conversational behavior* into a regression suite? Does the bot still escalate on the third angry message after last week's prompt change? Does it still refuse to cancel an order on its own? Exact-string assertions are too brittle; "run it and eyeball it" doesn't scale; existing eval tools speak data-science, not QA.

`multiturn` treats conversations the way Playwright treats pages:

- **Multi-turn first** — a `Conversation` carries the full transcript turn by turn, so you test flows, not prompts.
- **Deterministic where possible** — events, tool calls, transcripts, and replies are plain data; assert on them with normal Playwright matchers.
- **Semantic where necessary** — `toSatisfy(rubric)` uses a temperature-0 LLM-as-judge with a strict, conservative verdict format. Use it sparingly, where meaning matters more than wording.
- **Tests your system, not a model** — the primary adapter is a plain HTTP endpoint. OpenAI-compatible and Anthropic adapters are included for prompt-level tests.
- **Runs on Playwright Test** — parallelism, retries, HTML reports, traces, and CI integration for free.

## Install

```bash
npm install -D multiturn @playwright/test
```

## Adapters

```typescript
// Your agent behind an API (primary use case)
httpAgent({
  url: 'https://staging.example.com/api/chat',
  headers: { authorization: `Bearer ${process.env.TOKEN}` },
  buildRequest: (messages) => ({ history: messages }),          // match your API shape
  parseResponse: (body: any) => ({ reply: body.answer, events: body.signals }),
});

// Every HTTP-calling adapter retries transient failures (429/5xx/network/timeout)
// with full-jitter exponential backoff, honoring Retry-After. Tune per adapter:
httpAgent({ url, retries: 2, retryDelayMs: 250, timeoutMs: 30_000 }); // the defaults
// response.meta.attempts / meta.retriedErrors record what happened.

// OpenAI-compatible (OpenAI, Azure OpenAI, local models, gateways)
openaiAgent({ model: 'gpt-4o-mini' });

// Anthropic
anthropicAgent({ model: 'claude-sonnet-4-6' });

// Scripted mock — for examples and testing your assertions
mockAgent((messages) => ({ reply: 'Hi!', events: [] }));
```

## Assertions

Deterministic (plain Playwright — use these by default):

```typescript
pwExpect(convo.lastReply()).toContain('order #');
pwExpect(convo.lastReply()).not.toMatch(/refund issued/i);
pwExpect(convo.events()).toContainEqual(pwExpect.objectContaining({ type: 'handoff' }));
pwExpect(convo.transcript().map(m => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
```

Tool calls (normalized across providers — OpenAI's JSON-string arguments and
Anthropic's `tool_use` blocks both come out as `{ name, arguments: object }`):

```typescript
pwExpect(convo.lastToolCalls()).toEqual([{ name: 'lookup_order', arguments: { id: 42 } }]);
pwExpect(convo.toolCalls().map(t => t.name)).not.toContain('issue_refund'); // across all turns
```

Conversation snapshots (record a run, diff future runs against it — on
Playwright's own snapshot machinery, so `--update-snapshots` and HTML-report
diffs work exactly like `toMatchSnapshot`):

```typescript
await expect(convo.snapshot()).toMatchConversationSnapshot();
// non-deterministic agent? judge paraphrases semantically, keep everything else exact:
await expect(convo.snapshot()).toMatchConversationSnapshot({ judgeReplies: true });
```

Semantic (LLM-as-judge — use where wording varies but meaning must hold):

```typescript
await expect(convo.lastReply()).toSatisfy('offers a concrete next step to the customer');
```

Judge configuration: `OPENAI_API_KEY`, optional `MULTITURN_JUDGE_MODEL` (default `gpt-4o-mini`) and `MULTITURN_JUDGE_BASE_URL` for any OpenAI-compatible provider. The judge runs at temperature 0 with a fail-when-ambiguous instruction.

## Testing a real chatbot API

The primary use case, end to end: your staging agent behind an HTTP API,
with retries for flaky staging networks, tool-call assertions, and a
snapshot guarding the whole conversation against regressions.

```typescript
import { test, expect as pwExpect } from '@playwright/test';
import { conversation, httpAgent, expect } from 'multiturn';

test('order lookup flow', async () => {
  const convo = conversation({
    adapter: httpAgent({
      url: process.env.AGENT_URL!,
      headers: { authorization: `Bearer ${process.env.AGENT_TOKEN}` },
      buildRequest: (messages) => ({ history: messages }),
      parseResponse: (body: any) => ({
        reply: body.answer,
        events: body.signals,
        toolCalls: body.invocations, // [{ name, arguments }] — or map your own shape
      }),
      retries: 3,          // staging networks flake; a blip shouldn't fail the suite
      retryDelayMs: 500,
      timeoutMs: 15_000,
    }),
  });

  await convo.user('Where is order #4471?');

  // deterministic: the agent must have looked the order up, not guessed
  pwExpect(convo.lastToolCalls()).toContainEqual(
    pwExpect.objectContaining({ name: 'lookup_order', arguments: { id: 4471 } })
  );

  // semantic, where wording varies but meaning must hold
  await expect(convo.lastReply()).toSatisfy('states the current delivery status of the order');

  await convo.user('Cancel it.');
  pwExpect(convo.events()).toContainEqual(pwExpect.objectContaining({ type: 'human_confirmation' }));

  // regression snapshot: record once with --update-snapshots, diff every run after
  await expect(convo.snapshot()).toMatchConversationSnapshot({ judgeReplies: true });
});
```

Record the snapshot with `npx playwright test --update-snapshots`; it lands in
Playwright's conventional `*-snapshots/` folder next to the test and diffs show
up in the HTML report like any other snapshot. Snapshots exclude `meta` and
`raw` by construction, so latency, retry counts, and provider request IDs never
cause false positives.

## Run

```bash
npx playwright test
```

Works with everything Playwright Test gives you: `--repeat-each` for flakiness analysis of non-deterministic agents, projects for testing multiple environments, HTML reports, CI sharding.

## Roadmap

- [x] Retry/backoff for flaky staging networks (`retries`, `retryDelayMs`, `timeoutMs` on every HTTP adapter)
- [x] Tool-call assertions (`convo.toolCalls()`) for agentic frameworks
- [x] Regression snapshots: record a conversation run, diff future runs against it (`toMatchConversationSnapshot`)
- [ ] Token/latency/cost budgets as assertions
- [ ] Streaming and WebSocket adapters
- [ ] `--repeat-each` aware semantic assertions (pass-rate thresholds, e.g. "must satisfy in 9/10 runs")

## Status

Early. API may change before 1.0. Built by a QA engineer who spent years regression-testing AI contact-center systems in production and wanted the tool that didn't exist.

## License

MIT
