# 15. README "Testing a real chatbot API" recipe + JSDoc on every public function

Status: ready-for-agent

## Parent

[PRD: Production Hardening](../PRD.md)

## What to build

Documentation covering the fully-shipped feature set from all prior
issues.

- A new README section/recipe, "Testing a real chatbot API," showing
  the primary use case end-to-end with the current full feature set
  together: `httpAgent` with `retries`/`retryDelayMs` configured, a
  tool-call assertion via `convo.toolCalls()`, and a
  `toMatchConversationSnapshot()` regression test.
- JSDoc examples added to every function exported from `src/index.ts`
  that doesn't already have one, following the existing style already
  present on e.g. `httpAgent`, `Conversation`, and `expect`/`toSatisfy`.

## Acceptance criteria

- [ ] README has a "Testing a real chatbot API" recipe demonstrating retries, tool-call assertions, and a snapshot test together
- [ ] Every function exported from `src/index.ts` has a JSDoc comment including a runnable usage example
- [ ] Existing README sections (Adapters, Assertions, Roadmap) are updated to reflect that retries, tool calls, and snapshots have shipped (moved out of Roadmap into their relevant sections)
- [ ] `npm run typecheck` passes (JSDoc examples are illustrative text, not type-checked, but any accompanying code changes must still typecheck)

## Blocked by

- 09 (openaiAgent tool-call parsing)
- 10 (anthropicAgent tool-call parsing)
- 13 (judgeReplies semantic tolerance)
