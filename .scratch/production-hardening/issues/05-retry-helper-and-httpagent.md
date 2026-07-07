# 05. Shared retry helper + httpAgent retry/backoff

Status: resolved

## Parent

[PRD: Production Hardening](../PRD.md)

## What to build

A new internal (non-exported) retry helper module, and its first
integration into `httpAgent`. This is the module every other adapter
(issues 06, 07) will reuse — get its behavior and tests right once.

- New `HttpAgentOptions` fields: `retries?: number` (default `2`),
  `retryDelayMs?: number` (default `250`).
- Retry trigger conditions: HTTP `429`, HTTP `500`-`599`, and any
  network-level failure (`fetch()` rejecting — DNS, connection
  refused, or the existing `AbortSignal.timeout` firing). Not retried:
  any other `4xx`, and errors thrown by `buildRequest`/`parseResponse`/
  reply-shape validation (issue 03) — those are caller bugs, not
  transient failures.
- Backoff: full jitter, `delay = random(0, retryDelayMs * 2^attempt)`
  (attempt `0` = first retry), hard-capped at 10,000ms. If a `429`
  response has a parseable `Retry-After` header (seconds or HTTP-date),
  use it instead of the computed delay for that attempt, still capped
  at 10s.
- `AgentResponse.meta` gains `attempts` (total tries; `1` = no retries)
  and `retriedErrors` (short string per failed prior attempt).
- As part of this restructuring, network/timeout errors from `fetch()`
  (left unwrapped in issue 03) now get a `multiturn httpAgent: ...`
  branded message.

## Acceptance criteria

- [ ] Test: a `429` then success retries and succeeds, with `meta.attempts === 2`
- [ ] Test: a `500` then success retries; a `400` does NOT retry (fails immediately)
- [ ] Test: exhausting all retries surfaces the final error, with `meta`-equivalent info in the thrown error or response as designed
- [ ] Test: a `Retry-After` header on `429` is honored (assert on actual elapsed delay, using a low `retryDelayMs` to keep the test fast)
- [ ] Test: `retries`/`retryDelayMs` are configurable and default to `2`/`250`
- [ ] Test: network/timeout failures are retried and, on final failure, surface a `multiturn httpAgent:`-branded message
- [ ] Test: `meta.retriedErrors` contains one short entry per failed prior attempt
- [ ] `npm run typecheck` and `npm run test:unit` pass

## Blocked by

- 03 (httpAgent error handling + tests)

## Comments

**2026-07-07 (agent):** Implemented via the approved internal transport module (src/internal/transport.ts): postJson() owns fetch, per-attempt timeout, 429/5xx/network retry with full-jitter backoff (10s cap), Retry-After on 429, error branding, and attempts/retriedErrors. httpAgent rewired on top; retries/retryDelayMs added to HttpAgentOptions. Covered by the "httpAgent retry/backoff" describe in tests/http-agent.spec.ts (429/500/400/exhaustion/Retry-After/configurability/network+timeout branding). All acceptance criteria verified; typecheck + test:unit green.
