# 03. httpAgent: error wrapping + reply-shape validation + tests

Status: resolved

## Parent

[PRD: Production Hardening](../PRD.md)

## What to build

Full unit test coverage for `httpAgent` — request building, response
parsing, and every error path — against the real `node:http` fixture
server from issue 01. Bundled with error-quality fixes:

- Wrap errors thrown inside a caller-supplied `buildRequest` or
  `parseResponse` with a `multiturn httpAgent: ...`-prefixed message
  that names which callback failed and includes the response body (for
  `parseResponse` failures), preserving the original error as `.cause`.
- After `parseResponse` runs (default or custom), validate that the
  result has a string `reply`. Throw a clear, prefixed error naming the
  actual type received if it doesn't — this is boundary validation on
  an external API response, not speculative defensive coding.
- Existing non-2xx handling (status + body in the thrown error) stays,
  now covered by tests.
- Network/timeout errors from the raw `fetch()` call are explicitly
  **not** wrapped in this issue — pin down and test today's raw,
  unwrapped behavior only. Wrapping happens in issue 05, which
  restructures this same code path for retries anyway.

## Acceptance criteria

- [ ] Test: default `buildRequest`/`parseResponse` round-trip against the fixture server
- [ ] Test: custom `buildRequest`/`parseResponse` are actually used to shape the request/response
- [ ] Test: non-2xx response throws with status + body in the message
- [ ] Test: a throwing `buildRequest` is wrapped with a `multiturn httpAgent:` message and `.cause` set to the original error
- [ ] Test: a throwing `parseResponse` is wrapped the same way, including the response body in the message
- [ ] Test: a `parseResponse` result missing a string `reply` throws a clear, prefixed error
- [ ] Test: current (unwrapped) behavior on network/timeout failure is pinned down, not yet polished
- [ ] `npm run typecheck` and `npm run test:unit` pass

## Blocked by

- 01 (test infrastructure)
