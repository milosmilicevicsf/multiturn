# 12. toMatchConversationSnapshot() matcher (exact-match)

Status: ready-for-agent

## Parent

[PRD: Production Hardening](../PRD.md)

## What to build

A custom Playwright matcher, `toMatchConversationSnapshot()`, built on
Playwright's own snapshot path resolution and file comparison
primitives — the same low-level mechanism `toMatchSnapshot` itself
uses — per
[ADR-0001](../../../docs/adr/0001-snapshot-matcher-on-playwright-native-snapshots.md).
This issue covers exact-match comparison only; semantic reply
tolerance is issue 13.

```typescript
await expect(convo.snapshot()).toMatchConversationSnapshot();
```

- On first run (no saved snapshot, or `--update-snapshots`), writes the
  snapshot to Playwright's conventional snapshot file location for the
  test.
- On subsequent runs, compares the current `ConversationSnapshot`
  against the saved one field-for-field; a mismatch produces a
  readable diff via Playwright's own diffing/HTML report — no custom
  diff renderer.
- The saved file's `schemaVersion` is checked before comparison; a
  mismatch throws a clear error directing the user to re-record with
  `--update-snapshots`, rather than attempting a best-effort compare
  across format versions.

## Acceptance criteria

- [ ] Test: first run with `--update-snapshots` writes a snapshot file in Playwright's conventional location
- [ ] Test: an identical second run passes
- [ ] Test: a changed reply, event, or tool call produces a failing assertion with a readable diff
- [ ] Test: a saved snapshot with a mismatched `schemaVersion` throws a clear "re-record" error instead of comparing
- [ ] `npm run typecheck` and `npm run test:unit` pass

## Blocked by

- 11 (Conversation.snapshot() serialization)
