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

Semantic (LLM-as-judge — use where wording varies but meaning must hold):

```typescript
await expect(convo.lastReply()).toSatisfy('offers a concrete next step to the customer');
```

Judge configuration: `OPENAI_API_KEY`, optional `MULTITURN_JUDGE_MODEL` (default `gpt-4o-mini`) and `MULTITURN_JUDGE_BASE_URL` for any OpenAI-compatible provider. The judge runs at temperature 0 with a fail-when-ambiguous instruction.

## Run

```bash
npx playwright test
```

Works with everything Playwright Test gives you: `--repeat-each` for flakiness analysis of non-deterministic agents, projects for testing multiple environments, HTML reports, CI sharding.

## Roadmap

- [ ] Regression snapshots: record a conversation run, diff future runs against it
- [ ] Tool-call assertions (`convo.toolCalls()`) for agentic frameworks
- [ ] Token/latency/cost budgets as assertions
- [ ] Streaming and WebSocket adapters
- [ ] `--repeat-each` aware semantic assertions (pass-rate thresholds, e.g. "must satisfy in 9/10 runs")

## Status

Early. API may change before 1.0. Built by a QA engineer who spent years regression-testing AI contact-center systems in production and wanted the tool that didn't exist.

## License

MIT
