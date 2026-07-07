# 13. judgeReplies semantic tolerance for snapshot replies

Status: resolved

## Parent

[PRD: Production Hardening](../PRD.md)

## What to build

An opt-in option on the matcher from issue 12:

```typescript
await expect(convo.snapshot()).toMatchConversationSnapshot({ judgeReplies: true });
```

- Defaults to `false` — every field, including `reply`, exact-matches
  by default, per the project's non-negotiable "deterministic by
  default" rule.
- When `true`: for each turn where the saved and actual `reply` differ
  textually, use a new internal judge mode (temperature 0,
  fail-when-ambiguous, distinct from the rubric-vs-text `toSatisfy`)
  that checks whether the two replies are materially equivalent to an
  end user.
- If judged equivalent, substitute the saved reply text into the actual
  run's copy **before** handing both payloads to Playwright's diff, so
  it disappears from the diff entirely. If judged not equivalent, leave
  the real divergent text in place so it shows up plainly in
  Playwright's own diff output — never just "judge said no" with no
  visible difference.

## Acceptance criteria

- [ ] Test: `judgeReplies: false` (default) fails on any textual reply difference, even a semantically equivalent paraphrase
- [ ] Test: `judgeReplies: true` passes when the judge considers two differently-worded replies equivalent
- [ ] Test: `judgeReplies: true` fails, with the real divergent text visible in the diff, when the judge considers the replies not equivalent
- [ ] Test: non-reply fields (events, toolCalls) still exact-match even when `judgeReplies: true`
- [ ] `npm run typecheck` and `npm run test:unit` pass

## Blocked by

- 12 (toMatchConversationSnapshot matcher, exact-match)

## Comments

**2026-07-07 (agent):** judgeReplies option added; internal judgeReplyEquivalence() mode in src/judge/judge.ts (temperature 0, fail-when-ambiguous, {"equivalent": boolean} verdict). Equivalent replies are substituted with the saved text pre-diff; non-equivalent replies keep the divergent text so Playwright's diff shows it. Non-reply fields always exact-match. Covered by the judgeReplies describe in tests/snapshot-matcher.spec.ts against a scripted judge endpoint. All acceptance criteria verified.
