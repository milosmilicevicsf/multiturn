# 06. openaiAgent/anthropicAgent: retry/backoff + timeoutMs

Status: ready-for-agent

## Parent

[PRD: Production Hardening](../PRD.md)

## What to build

Wire the shared retry helper from issue 05 into `openaiAgent` and
`anthropicAgent`. Grouped together since both are near-identical
wiring jobs once the helper exists.

- New fields on `OpenAIAgentOptions`/`AnthropicAgentOptions`:
  `retries?: number` (default `2`), `retryDelayMs?: number` (default
  `250`), `timeoutMs?: number` (default `30_000` — new to these two
  adapters; previously only `httpAgent` had it). Timeout resets fresh
  on every retry attempt.
- Same retry trigger conditions and backoff formula as issue 05
  (429/5xx/network/timeout retried; other 4xx and callback/validation
  errors not retried; full jitter, 10s cap, `Retry-After` honored).
- `AgentResponse.meta` gains `attempts`/`retriedErrors` for both
  adapters, matching `httpAgent`.

## Acceptance criteria

- [ ] Test: `openaiAgent` retries on 429/5xx/network/timeout, not on other 4xx, with `meta.attempts` reflecting the real count
- [ ] Test: `anthropicAgent` — same coverage as above
- [ ] Test: `timeoutMs` is configurable on both adapters and actually aborts a slow fixture response
- [ ] Test: timeout budget resets per retry attempt (a slow-then-fast fixture sequence succeeds within expected total time)
- [ ] `npm run typecheck` and `npm run test:unit` pass

## Blocked by

- 05 (shared retry helper + httpAgent retry)
- 04 (provider adapter validation + tests)
