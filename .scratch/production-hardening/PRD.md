# Production Hardening: Unit Tests, Retry/Backoff, Tool Calls, Snapshots, Docs

Status: resolved (all 15 issues shipped and verified, 2026-07-07)

## Problem Statement

`multiturn` has a working public API (`Conversation`, four adapters, the
`toSatisfy` judge matcher) but almost none of it is covered by the
library's own test suite — `examples/` exercises the happy path against
a scripted `mockAgent`, but transcript-building edge cases, event
accumulation, error paths, and the HTTP-calling adapters have no
dedicated tests. On top of that gap, three roadmap items are still
unbuilt: the library has no resilience story for the flaky networks
real staging agents live behind (no retries), no way to assert on
structured tool calls for agentic systems, and no way to catch
conversational regressions over time (no snapshotting). Until these
land, `multiturn` can't be called production-grade test tooling — it's
still a well-designed prototype.

## Solution

Close the gap in five ordered steps: (1) build a real unit test suite
for the library itself, against a local `node:http` server rather than
mocks, covering every public code path; (2) add configurable
retry/backoff to every HTTP-calling surface (`httpAgent`, `openaiAgent`,
`anthropicAgent`, `judge`) for transient 429/5xx/network failures; (3)
add first-class `ToolCall` support, normalized across providers; (4)
add Conversation snapshots as a Playwright-native matcher
(`toMatchConversationSnapshot`), reusing Playwright's own snapshot
file/diff/update-mode machinery rather than building a bespoke one; (5)
document all of it, with the four non-negotiable design rules stated
explicitly in `CONTRIBUTING.md` so they survive contact with future
contributors.

Each step ships and is reviewed before the next begins — this PRD
describes the fully-specified target state for all five combined; see
Out of Scope for sequencing notes.

## User Stories

1. As a maintainer of `multiturn`, I want a unit test suite for the library itself, so that I can refactor internals with confidence instead of relying only on `examples/`.
2. As a maintainer, I want the unit tests to run against a real `node:http` server rather than mocked `fetch`, so that the tests catch real request/response wiring bugs, not just mock-satisfying behavior.
3. As a maintainer, I want unit tests kept in a separate Playwright project from `examples/`, so that `npm test` still demonstrates real usage while `npm run test:unit` gives a fast, fully offline, deterministic CI gate.
4. As a contributor, I want `npm run typecheck` to cover `tests/` and `examples/` as well as `src/`, so that test code is held to the same strict-TypeScript bar as library code.
5. As a test author, I want `Conversation.user()` to be atomic, so that a failed turn (network error, bad `parseResponse`) never leaves the transcript in a corrupted, half-committed state that breaks a subsequent retry.
6. As a test author, I want `lastEvents()` to throw the same "no turns sent" error as `lastReply()` when no turn has happened yet, so that the two methods behave consistently and I don't silently misread "no turns yet" as "turn happened, zero events."
7. As a test author, I want `httpAgent` to wrap errors thrown inside my own `buildRequest`/`parseResponse` callbacks with context (including the response body that broke it), so that a misconfigured adapter tells me exactly what to fix instead of surfacing a bare `TypeError`.
8. As a test author, I want `httpAgent`/`openaiAgent`/`anthropicAgent` to validate that a parsed response actually has a string `reply`, so that a malformed API response fails loudly at the boundary instead of silently corrupting the transcript.
9. As an SDET testing a real chatbot API, I want `httpAgent` to retry on `429`/`5xx`/network/timeout failures with exponential backoff, so that a single transient blip in staging doesn't fail my regression suite.
10. As an SDET, I want retries configurable (`retries`, `retryDelayMs`, default 2 and 250ms) per adapter, so that I can tune resilience per environment or speed up tests that intentionally exercise the retry path.
11. As an SDET, I want `4xx` errors other than `429` to fail immediately without retrying, so that a broken auth token or malformed request doesn't waste time retrying something that will never succeed.
12. As an SDET, I want the response `meta.attempts` and `meta.retriedErrors` populated, so that I can assert on and debug flaky-but-passing runs instead of only seeing the final success.
13. As an SDET, I want a `429` response's `Retry-After` header honored when present, so that my tests cooperate with the real rate limits of the API under test instead of guessing at backoff.
14. As an SDET using `openaiAgent`/`anthropicAgent` against real providers, I want a configurable `timeoutMs` on those adapters (matching `httpAgent`), so that a hung provider connection doesn't hang my test suite indefinitely.
15. As a maintainer, I want a shared internal retry helper reused by `httpAgent`, `openaiAgent`, `anthropicAgent`, and `judge`, so that backoff logic and its tests exist in one place, not duplicated four times.
16. As a test author working with an agentic framework, I want `convo.toolCalls()` (accumulated) and `lastToolCalls()` (most recent turn), so that I can assert on which tools the agent invoked, mirroring the existing `events()`/`lastEvents()` pattern.
17. As a test author, I want `ToolCall.arguments` always normalized to a parsed object regardless of provider, so that my assertions don't need to special-case OpenAI's JSON-string vs. Anthropic's already-parsed object.
18. As a test author, I want a clear, actionable error when a model hallucinates invalid JSON in a tool call's arguments, so that I know immediately that it's a model output problem, not a bug in my test.
19. As a test author using `httpAgent` against my own agent's tool-calling convention, I want `toolCalls` on `AgentResponse` to pass through untouched from my own `parseResponse`, so that I'm not forced into a schema that doesn't match my API.
20. As a maintainer, I want `AgentEvent`'s JSDoc corrected to stop citing "a tool call" as an example event, so that the docs don't contradict the new, distinct `ToolCall` concept.
21. As an SDET running regression tests over time, I want to record a conversation run as a snapshot and diff future runs against it, so that I can catch conversational regressions (wording drift, missing events, changed tool calls) the same way Playwright catches visual regressions.
22. As an SDET, I want conversation snapshots to integrate with Playwright's native `--update-snapshots` workflow and HTML report, so that recording/updating/reviewing a conversation snapshot feels identical to any other Playwright snapshot in my suite.
23. As an SDET, I want the snapshot format to exclude non-deterministic fields (`meta`, `raw`) by construction, so that latency, retry counts, and provider request IDs never cause a false-positive snapshot failure.
24. As an SDET, I want reply text to exact-match by default in a snapshot comparison, so that wording regressions are caught unless I explicitly opt out.
25. As an SDET testing a non-deterministic real-model agent, I want an opt-in `judgeReplies: true` option that semantically compares reply text instead of exact-matching it, so that paraphrasing alone doesn't fail my snapshot while still catching real behavioral drift.
26. As an SDET using `judgeReplies: true`, I want the diff to still be readable when a reply fails semantic comparison, so that I can see exactly what changed instead of just "judge said no."
27. As a maintainer, I want the snapshot file format versioned (`schemaVersion`), so that a future format change fails loudly with a clear "re-record with --update-snapshots" message instead of silently mis-comparing old files.
28. As a new adopter of `multiturn`, I want a README recipe for testing a real chatbot API end-to-end (retries, tool calls, snapshots included), so that I can see the full, current feature set applied to the library's primary use case.
29. As a contributor, I want `CONTRIBUTING.md` to state the project's four non-negotiable design rules up front, so that I don't propose a change (a new dependency, a custom test runner, a defaults-to-semantic matcher) that violates project intent without realizing it.
30. As a library user reading generated docs, I want JSDoc examples on every public function, so that I can understand usage without leaving my editor.

## Implementation Decisions

### Task 1 — Unit test suite

- New `tests/` directory, separate from `examples/`. Playwright config gains two projects: `unit` (testDir `tests/`) and `examples` (testDir `examples/`). `npm test` runs both; a new `npm run test:unit` script runs only `unit`.
- `tsconfig.json` becomes the repo-wide typecheck config (`include: ["src", "tests", "examples"]`, no `rootDir`/`outDir` concerns — `typecheck` is `--noEmit`). A new `tsconfig.build.json` extends it with `rootDir: "src"`, `include: ["src"]`, `outDir: "dist"`, and is what `npm run build` uses. `files: ["dist"]` in `package.json` is unaffected.
- A shared Playwright fixture (`tests/fixtures.ts`, local `test.extend`, not exported from the package) spins up an ephemeral `node:http` server (`listen(0)`) per test, exposing a `baseUrl` and a way to script the next response/status/headers. Used by every httpAgent/openaiAgent/anthropicAgent/judge test — no mocking libraries.
- Scope covers every public export from `src/index.ts`: `Conversation`/`conversation`, all four adapters, `judge`/`toSatisfy` — not only the subset originally named.
- Behavioral fixes bundled into this task (all covered by new tests):
  - `Conversation.user()` becomes atomic: if `adapter.send()` rejects, the just-pushed user message is rolled back so the transcript is left exactly as it was before the call.
  - `lastEvents()` throws the same "no turns have been sent yet" error as `lastReply()` when `responses.length === 0`; it still returns `[]` for a turn that legitimately had zero events.
  - `httpAgent` catches errors thrown by user-supplied `buildRequest`/`parseResponse` and rethrows with a `multiturn httpAgent: ...` prefixed message including the response body that broke it, preserving the original error as `.cause`.
  - `httpAgent`/`openaiAgent`/`anthropicAgent` validate that the parsed response has a string `reply` (and, once Task 3 lands, a well-shaped `toolCalls` array when present), throwing a clear, adapter-prefixed error otherwise. This is boundary validation on the external API response, consistent with "only validate at system boundaries."
- Explicitly deferred to Task 2: wrapping/branding of network and timeout errors thrown by the raw `fetch()` call in `httpAgent` (no try/catch exists around it today). Task 1 only pins down and tests the current, unwrapped behavior, since Task 2 restructures this exact code path for retries anyway.

### Task 2 — Retry/backoff

- New optional fields, added to `HttpAgentOptions`, `OpenAIAgentOptions`, `AnthropicAgentOptions`, and `JudgeConfig`:
  - `retries?: number` — retry attempts beyond the first try. Default `2`.
  - `retryDelayMs?: number` — base delay for backoff. Default `250`.
  - `timeoutMs?: number` — added to `OpenAIAgentOptions`/`AnthropicAgentOptions` (previously only on `HttpAgentOptions`), default `30_000`, matching `httpAgent`. Resets fresh on every retry attempt (no cross-attempt overall deadline).
- A new internal (non-exported) retry helper module, shared by all four call sites, is the single place backoff logic and its tests live.
- Retry trigger conditions (exact boundary):
  - Retried: HTTP `429`, HTTP `500`–`599`, and any network-level failure (`fetch()` rejecting — DNS, connection refused, or `AbortSignal.timeout` firing).
  - Not retried: any other `4xx` status; errors thrown by user callbacks (`buildRequest`/`parseResponse`); the reply/toolCalls-shape validation errors from Task 1; the judge's "could not parse verdict" error. All of these are treated as non-transient (config/caller bugs or model-output problems), not network flakiness.
- Backoff formula: full jitter — `delay = random(0, retryDelayMs * 2^attempt)` (attempt `0` = first retry). Hard-capped at 10,000ms regardless of computed value. If a `429` response includes a parseable `Retry-After` header (seconds or HTTP-date), it's used instead of the computed delay for that attempt, still subject to the 10s cap.
- `AgentResponse.meta` gains `attempts` (total tries made; `1` means no retries occurred) and `retriedErrors` (short string per failed prior attempt — status or error type, not a full stack trace).
- Network/timeout errors thrown by `httpAgent`'s `fetch()` call (previously unwrapped, per Task 1's deferral) are now branded with a `multiturn httpAgent: ...` prefix as part of this same restructuring.

### Task 3 — Tool calls

- New exported type:
  ```typescript
  export interface ToolCall {
    name: string;
    arguments: Record<string, unknown>;
  }
  ```
- `AgentResponse` gains `toolCalls?: ToolCall[]`.
- `Conversation` gains `toolCalls(): ToolCall[]` (accumulated across all turns) and `lastToolCalls(): ToolCall[]` (most recent turn only), mirroring `events()`/`lastEvents()` exactly, including `lastToolCalls()` throwing the same "no turns sent" error as `lastEvents()`/`lastReply()` when called before any turn.
- `openaiAgent` parses native `tool_calls` (parallel calls supported), JSON-parsing each `function.arguments` string; a malformed-JSON argument throws a clear error naming the tool and including the raw string.
- `anthropicAgent` parses native `tool_use` content blocks (already-parsed `input` objects) into the same `ToolCall` shape — no parsing-failure path needed here since Anthropic's format is already structured.
- `httpAgent` does no built-in tool-call extraction — `toolCalls` flows through from the user's own `parseResponse` untouched, subject to the same boundary shape validation as `reply` (Task 1).
- `AgentEvent`'s JSDoc is corrected to remove "a tool call" from its list of example event types, since it's now a distinct, first-class concept — no runtime behavior change to `events`.

### Task 4 — Conversation snapshots

See [ADR-0001](../../docs/adr/0001-snapshot-matcher-on-playwright-native-snapshots.md) for the core architectural decision.

- `Conversation.snapshot()` — new, synchronous, pure serialization method, no file/diff/judge knowledge:
  ```typescript
  interface ConversationSnapshot {
    schemaVersion: number; // starts at 1
    system?: string;
    turns: Array<{
      user: string;
      reply: string;
      events: AgentEvent[];
      toolCalls: ToolCall[];
    }>;
  }
  ```
  Permanently excludes `meta` and `raw` from every turn — both vary run-to-run (latency, retry attempts, provider request IDs, token usage) independent of actual agent behavior, and including them would make every snapshot fail on every run.
- A new custom Playwright matcher, `toMatchConversationSnapshot(options?: { judgeReplies?: boolean })`, called as `expect(convo.snapshot()).toMatchConversationSnapshot()`. Built on Playwright's own snapshot path resolution and file comparison primitives (the same low-level mechanism `toMatchSnapshot` uses), so `--update-snapshots`, conventional snapshot file location, and HTML report diff rendering all work without reimplementation.
- `judgeReplies` defaults to `false` (every field, including `reply`, exact-matches — deterministic by default, per the project's non-negotiable rule). When `true`: for each turn where the saved and actual `reply` differ textually, a new internal judge mode (temperature 0, fail-when-ambiguous, distinct from the rubric-vs-text `toSatisfy`) checks whether the two replies are materially equivalent. If equivalent, the actual run's copy is substituted with the saved text before handing both payloads to Playwright's diff (so it disappears from the diff); if not equivalent, the real divergent text is left in place so it shows up plainly in Playwright's own diff output.
- The snapshot file's `schemaVersion` is checked on load; a mismatch throws a clear error directing the user to re-record with `--update-snapshots`, rather than attempting a best-effort comparison across format versions.

### Task 5 — Docs

- README gains a "Testing a real chatbot API" recipe demonstrating the full, current feature set together: `httpAgent` with retries configured, tool-call assertions, and a snapshot-based regression test.
- New `CONTRIBUTING.md`, opening with the four non-negotiable design rules stated explicitly (Playwright-native only; deterministic-by-default with LLM-as-judge as an explicit escape hatch; HTTP-agent-first; zero runtime dependencies beyond the `@playwright/test` peer), each with a one-line "why," before any dev-setup instructions.
- JSDoc examples added to every public function exported from `src/index.ts`.

## Testing Decisions

- Tests only assert on external behavior (return values, thrown errors, transcript/event/tool-call state, response `meta`, snapshot file contents) — never on internal implementation details like which internal helper function ran.
- Two seams, reused throughout:
  1. `Conversation` and its transcript/event/tool-call accumulation logic is tested through the existing `Adapter` interface via `mockAgent` — no HTTP involved, since `Conversation` has no transport knowledge.
  2. Every HTTP-calling surface (`httpAgent`, `openaiAgent`, `anthropicAgent`, `judge`, and by extension the shared retry helper and provider-specific tool-call parsing) is tested against a real `node:http` server via a shared Playwright fixture — no mocking libraries, per explicit instruction. The fixture is scripted per test to return specific statuses/bodies/headers, including sequences that fail N times before succeeding (for retry tests) and provider-shaped JSON (for tool-call parsing tests).
- The snapshot matcher is tested against real Playwright snapshot file mechanics (a real temp snapshot directory), not a mocked filesystem, since its entire value proposition is behaving identically to native Playwright snapshots.
- Prior art: `examples/basic.spec.ts` establishes the existing test style (Playwright `test`/`expect`, `test.describe` grouping, `test.skip` for environment-gated tests) to follow for consistency, even though unit tests live in a separate `tests/` project.

## Out of Scope

- Tasks are implemented and reviewed one at a time, in the fixed order above (1 → 2 → 3 → 4 → 5); this PRD specifies the fully-realized target state of all five but does not imply they ship as one PR or one sitting.
- Any other roadmap item not covered by these five tasks (token/latency/cost budget assertions, streaming/WebSocket adapters, `--repeat-each`-aware pass-rate assertions) is out of scope here.
- Changing the `Adapter` interface itself (`send(messages): Promise<AgentResponse>`) is out of scope — retries and tool calls are implemented entirely inside each adapter factory function, invisible to `Conversation`.
- Configurable backoff factor/jitter strategy beyond the fixed full-jitter/2x/10s-cap scheme is out of scope — can be added later without breaking existing callers if a real need arises.
- An overall (cross-attempt) request deadline distinct from per-attempt `timeoutMs` is out of scope.

## Further Notes

- This PRD synthesizes a `/grill-with-docs` interview that resolved 25 distinct design questions across all five tasks; see [CONTEXT.md](../../CONTEXT.md) for the resulting domain glossary (Turn, Event, Tool Call, Run, Snapshot) and [ADR-0001](../../docs/adr/0001-snapshot-matcher-on-playwright-native-snapshots.md) for the snapshot architecture decision.
- The project is pre-1.0 ("API may change before 1.0" per the README's Status section), but every API addition described here is additive (new optional fields, new methods, new exports) — nothing existing is removed or renamed.
