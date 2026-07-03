# 08. ToolCall type + Conversation.toolCalls()/lastToolCalls() + httpAgent passthrough

Status: ready-for-agent

## Parent

[PRD: Production Hardening](../PRD.md)

## What to build

The core `ToolCall` concept and its accumulation on `Conversation`,
usable immediately via `mockAgent` and `httpAgent` (provider-specific
parsing follows in issues 09/10).

```typescript
export interface ToolCall {
  name: string;
  arguments: Record<string, unknown>;
}
```

- `AgentResponse` gains `toolCalls?: ToolCall[]`.
- `Conversation` gains `toolCalls(): ToolCall[]` (accumulated across all
  turns) and `lastToolCalls(): ToolCall[]` (most recent turn only),
  mirroring `events()`/`lastEvents()` exactly — including
  `lastToolCalls()` throwing the same "no turns sent" error as
  `lastEvents()`/`lastReply()` when called before any turn.
- `httpAgent` does no extraction of its own — `toolCalls` passes
  through from the user's `parseResponse` untouched, validated for
  shape (an array of `{ name: string, arguments: object }`) when
  present, using the same boundary-validation pattern as the `reply`
  check from issue 03.
- `AgentEvent`'s JSDoc is corrected to remove "a tool call" from its
  example event list, since it's now a distinct, first-class concept —
  no runtime behavior change to `events`.

## Acceptance criteria

- [ ] Test: `Conversation.toolCalls()` accumulates across multiple turns; `lastToolCalls()` returns only the most recent turn's calls
- [ ] Test: `lastToolCalls()` throws the same error as `lastEvents()`/`lastReply()` when no turns have been sent
- [ ] Test: `httpAgent` passes through a `toolCalls` array from a custom `parseResponse` untouched
- [ ] Test: `httpAgent` throws a clear error if `parseResponse` returns a malformed `toolCalls` shape (present but not an array of `{name, arguments}`)
- [ ] `AgentEvent` JSDoc no longer lists "a tool call" as an example event
- [ ] `npm run typecheck` and `npm run test:unit` pass

## Blocked by

- 02 (Conversation atomicity + tests)
- 03 (httpAgent error handling + tests)
