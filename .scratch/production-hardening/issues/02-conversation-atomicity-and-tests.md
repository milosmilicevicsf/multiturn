# 02. Conversation: turn atomicity + lastEvents/lastReply parity + tests

Status: resolved

## Parent

[PRD: Production Hardening](../PRD.md)

## What to build

Full unit test coverage for `Conversation`'s transcript building and
event accumulation, using `mockAgent` (no HTTP needed — `Conversation`
has no transport knowledge). Bundled with two behavioral fixes the
tests are written to enforce:

- **Turn atomicity**: if `adapter.send()` rejects inside
  `Conversation.user()`, the user message that was optimistically
  pushed to the transcript must be rolled back, leaving the transcript
  exactly as it was before the call. A failed turn must never leave a
  dangling, unanswered user message — callers need to be able to retry
  `user()` safely after a failure.
- **`lastEvents()`/`lastReply()` parity**: `lastEvents()` currently
  returns `[]` both when no turn has been sent yet and when a turn
  happened with zero events — those are different situations. It must
  throw the same "no turns have been sent yet — call convo.user()
  first" error as `lastReply()` when no turn has been sent, while still
  returning `[]` for a turn that legitimately had no events.

Test coverage should include: transcript building across multiple
turns (with and without a system prompt), event accumulation across
turns, `events()` vs `lastEvents()` semantics, `replies()` accumulation,
and the atomicity/error-parity behavior above.

## Acceptance criteria

- [ ] A test proves a rejected `adapter.send()` leaves the transcript unchanged (no dangling user message), and a subsequent `user()` call succeeds normally
- [ ] `lastEvents()` throws the same error message shape as `lastReply()` when called with zero turns sent
- [ ] `lastEvents()` still returns `[]` for a turn that had no events (distinguished from the throw case)
- [ ] Transcript building, `events()`, `lastEvents()`, `replies()`, and `transcript()` are covered for single-turn, multi-turn, and system-prompt-present/absent cases
- [ ] `npm run typecheck` and `npm run test:unit` pass

## Blocked by

- 01 (test infrastructure)
