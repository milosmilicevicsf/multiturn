# 07. judge: retry/backoff

Status: resolved

## Parent

[PRD: Production Hardening](../PRD.md)

## What to build

Wire the shared retry helper from issue 05 into `judge()`. `judge()`
calls an OpenAI-compatible endpoint exactly like `openaiAgent`, and is
just as exposed to transient failures — without this, a flaky judge
call fails the whole `toSatisfy` assertion immediately, which is a
worse failure mode for a semantic assertion than for a deterministic
one.

- New fields on the exported `JudgeConfig`: `retries?: number`
  (default `2`), `retryDelayMs?: number` (default `250`).
- Same retry trigger conditions and backoff formula as issues 05/06.
  Not retried: the "could not parse verdict from model output" error
  (a model-output problem, not a transport problem).

## Acceptance criteria

- [ ] Test: `judge()` retries on 429/5xx/network failure, not on other 4xx, not on an unparseable verdict
- [ ] Test: `retries`/`retryDelayMs` configurable via `JudgeConfig`, defaulting to `2`/`250`
- [ ] Test: `toSatisfy` surfaces retry behavior correctly (a transient judge failure followed by success still resolves the assertion normally)
- [ ] `npm run typecheck` and `npm run test:unit` pass

## Blocked by

- 05 (shared retry helper + httpAgent retry)
- 04 (provider adapter validation + tests)

## Comments

**2026-07-07 (agent):** judge() rewired onto src/internal/transport.ts; JudgeConfig gains retries/retryDelayMs (judge also gains the transport's default 30s per-attempt timeout). Unparseable-verdict errors are thrown after transport succeeds, so they are never retried. Covered by the "judge retry/backoff" describe in tests/judge.spec.ts and the transient-failure toSatisfy test in tests/matchers.spec.ts. All acceptance criteria verified.
