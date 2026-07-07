# Contributing to multiturn

Thanks for considering a contribution. Before anything else, read the
four non-negotiable design rules below — they define what multiturn is,
and proposals that violate them will be declined regardless of how well
they're built.

## The four non-negotiable design rules

1. **Built ON TOP of Playwright Test (fixtures/matchers) — never a
   custom test runner.**
   Why: teams adopt multiturn precisely because it rides the runner,
   reporting, parallelism, and CI story they already have; a bespoke
   runner would throw that away.

2. **Deterministic assertions are the default; LLM-as-judge
   (`toSatisfy`) is the escape hatch — always temperature 0, always
   fail-when-ambiguous.**
   Why: a regression suite must be trustworthy first; semantic judging
   is allowed only where exact matching can't work, and must be biased
   toward failing rather than silently passing.

3. **The primary use case is testing a real agent behind an HTTP API,
   not calling model providers directly.**
   Why: multiturn tests *your system* (chatbot, voice bot, agentic
   feature) — `openaiAgent`/`anthropicAgent` exist for prompt-level
   tests, but `httpAgent` is the front door and design decisions favor
   it.

4. **Zero runtime dependencies beyond the `@playwright/test` peer
   dependency. Native `fetch` only.**
   Why: a test tool must not bring supply-chain weight or version
   conflicts into the suites that consume it.

## Dev setup

```bash
git clone https://github.com/milosmilicevicsf/multiturn
cd multiturn
npm install
```

Everything is plain TypeScript; there is no build step needed during
development (`npm run build` compiles `src/` to `dist/` for
publishing).

## Checks

| Command             | What it does                                                    |
| ------------------- | --------------------------------------------------------------- |
| `npm run typecheck` | Strict TypeScript over `src/`, `tests/`, and `examples/`        |
| `npm run test:unit` | The library's own unit suite (`tests/`) — fast, fully offline   |
| `npm test`          | Both Playwright projects: `unit` plus the runnable `examples/`  |

Run `npm run typecheck` and `npm run test:unit` before pushing; both
must pass.

## Where tests go

- **`tests/`** — the library's own unit tests (the `unit` Playwright
  project). Fully offline and deterministic: HTTP-calling code is
  tested against a real `node:http` server via the shared fixture in
  `tests/fixtures.ts` — no mocking libraries. Every public export needs
  coverage here.
- **`examples/`** — runnable documentation (the `examples` Playwright
  project). These demonstrate real usage against `mockAgent` (plus
  environment-gated tests against real providers) and double as smoke
  tests. Add an example when you ship a user-facing feature; don't use
  `examples/` to test edge cases.

Test style: assert on external behavior only (return values, thrown
errors, transcript/event/tool-call state, snapshot files) — never on
internal implementation details.
