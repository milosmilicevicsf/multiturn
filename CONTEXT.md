# multiturn — Domain Glossary

## Turn

One call to `convo.user(content)`. A turn is **atomic**: it either fully
completes (user message + assistant reply recorded in the transcript,
any events accumulated) or, if the adapter rejects, it is fully rolled
back — the transcript is left exactly as it was before the call. There
is no partial/dangling turn state. Callers may safely retry a failed
`convo.user()` call without corrupting the transcript.

## Event

A side effect an agent reports alongside its reply for one turn (e.g.
`escalation`, `handoff`, a guardrail trigger). Carried on
`AgentResponse.events`. Distinct from a **Tool Call** — events are a
fully generic, adapter-defined bag (used by `httpAgent` for
domain-specific signals); tool calls are a first-class, structured
concept the built-in `openaiAgent`/`anthropicAgent` adapters populate
directly from native tool-use formats. `httpAgent` never derives one
from the other; a custom `parseResponse` may still choose to report
tool-call-like data as an event, but that's a user choice, not
something the framework does.

## Tool Call

A structured request the agent made to invoke a named tool during a
turn: `{ name: string, arguments: Record<string, unknown> }`.
`arguments` is always a parsed object regardless of provider — even
though OpenAI's native format encodes it as a JSON string, adapters
normalize it before exposing it on `AgentResponse.toolCalls`. Carried
per-turn on `AgentResponse.toolCalls` and accumulated across a
`Conversation` via `toolCalls()`/`lastToolCalls()`, mirroring
`events()`/`lastEvents()`.

## Run

The full lifecycle of one `Conversation` instance, from construction
through all turns sent so far — the unit that a Snapshot captures and
compares.

## Snapshot

A deterministic, git-committable serialization of a Run:
`{ schemaVersion, system?, turns: [{ user, reply, events, toolCalls }] }`.
Deliberately excludes `meta` and `raw` — both vary run-to-run
(latency, retry attempts, provider request IDs) even when agent
behavior hasn't regressed, so including them would make every
snapshot fail on every run. Produced by `convo.snapshot()` (a pure,
synchronous step with no file/diff/judge knowledge) and compared via
the `toMatchConversationSnapshot()` matcher, which is built on
Playwright's own snapshot file/diff machinery rather than a bespoke
one — see [ADR-0001](docs/adr/0001-snapshot-matcher-on-playwright-native-snapshots.md).
Reply-text comparison is exact by default; passing `judgeReplies: true`
switches replies to semantic equivalence judging (still fail-when-
ambiguous, still temperature 0) while keeping every other field exact.
