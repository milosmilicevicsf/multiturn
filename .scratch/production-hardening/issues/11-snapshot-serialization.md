# 11. Conversation.snapshot() serialization

Status: resolved

## Parent

[PRD: Production Hardening](../PRD.md)

## What to build

A new, synchronous, pure serialization method on `Conversation`. See
[ADR-0001](../../../docs/adr/0001-snapshot-matcher-on-playwright-native-snapshots.md)
for the surrounding architectural decision (this issue only covers the
serialization step, not the matcher — that's issue 12).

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

- `meta` and `raw` are permanently excluded from every turn — both vary
  run-to-run (latency, retry attempts, provider request IDs, token
  usage) independent of actual agent behavior; including them would
  make every snapshot fail on every run.
- `schemaVersion` starts at `1`. No matcher/file logic in this issue —
  `snapshot()` just returns the plain object.

## Acceptance criteria

- [ ] Test: `convo.snapshot()` returns `{ schemaVersion: 1, system?, turns }` with one entry per turn sent
- [ ] Test: `meta` and `raw` never appear anywhere in the snapshot output, even if the adapter's `AgentResponse` included them
- [ ] Test: `events` and `toolCalls` on each turn match what `lastEvents()`/`lastToolCalls()` would have returned for that turn
- [ ] Test: `system` is present at the top level only when the conversation was constructed with a `system` prompt, and is absent otherwise
- [ ] `npm run typecheck` and `npm run test:unit` pass

## Blocked by

- 08 (ToolCall core + Conversation methods)

## Comments

**2026-07-07 (agent):** Conversation.snapshot() added (pure, synchronous); ConversationSnapshot/ConversationSnapshotTurn exported from src/types.ts; SNAPSHOT_SCHEMA_VERSION = 1 in src/conversation.ts; meta/raw excluded by construction. Covered by "Conversation snapshot serialization" in tests/conversation.spec.ts. All acceptance criteria verified.
