# 04. openaiAgent/anthropicAgent/judge: reply-shape validation + tests

Status: resolved

## Parent

[PRD: Production Hardening](../PRD.md)

## What to build

Full unit test coverage for `openaiAgent`, `anthropicAgent`, and
`judge`/`toSatisfy`, against the real `node:http` fixture server from
issue 01, scripted to return provider-shaped JSON (OpenAI chat
completion shape, Anthropic messages shape, and the judge's
OpenAI-compatible chat completion shape). These three are grouped
because each gets the same small, parallel fix: boundary validation
that the parsed reply is actually a string, mirroring issue 03's fix
for `httpAgent`.

- `openaiAgent`/`anthropicAgent`: after extracting `reply` from the
  provider response, validate it's a string; throw a clear,
  adapter-prefixed error otherwise.
- `judge`: cover the existing "could not parse verdict from model
  output" error path, and the missing-API-key error path, against the
  fixture server rather than a real OpenAI endpoint.
- `toSatisfy`: cover the non-string-input rejection path and a
  pass/fail round trip against the fixture-backed judge.

## Acceptance criteria

- [ ] Test: `openaiAgent` request building + response parsing + non-2xx error, against the fixture server
- [ ] Test: `anthropicAgent` request building (system prompt extraction, message filtering) + response parsing + non-2xx error
- [ ] Test: both adapters throw a clear error if the extracted reply isn't a string
- [ ] Test: `judge` happy path, missing-API-key error, and unparseable-verdict error, all against the fixture server
- [ ] Test: `toSatisfy` rejects non-string input with a clear message, and both passes and fails correctly against a scripted judge response
- [ ] `npm run typecheck` and `npm run test:unit` pass

## Blocked by

- 01 (test infrastructure)
