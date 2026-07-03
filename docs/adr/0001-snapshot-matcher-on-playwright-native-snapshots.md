# 0001. Conversation snapshots integrate with Playwright's native snapshot machinery

## Status

Accepted

## Context

Task 4 (roadmap: "regression snapshots") needs to record a run
(transcript + events + tool calls) and diff future runs against a
saved file, with a readable diff on mismatch.

Playwright Test already has a complete snapshot workflow:
`toMatchSnapshot()`, automatic snapshot file paths per test,
`--update-snapshots`, and diffs in the HTML report. multiturn's
non-negotiable design rule is "built ON TOP of Playwright Test
(fixtures/matchers), never a custom test runner."

The alternative — a fully bespoke `compareSnapshot(convo, path)`
helper with its own file naming, its own update-mode flag, and its
own diff renderer — would duplicate all three of those, and would
almost certainly behave subtly differently from every other snapshot
already in the same suite (different path convention, different
`--update` trigger, no HTML report integration).

## Decision

Conversation snapshots are exposed as a custom matcher,
`expect(convo.snapshot()).toMatchConversationSnapshot(options?)`,
built on Playwright's own snapshot path resolution and file
comparison primitives — the same low-level mechanism `toMatchSnapshot`
itself uses. `npx playwright test --update-snapshots` records/updates
conversation snapshots exactly as it does any other Playwright
snapshot; files land in Playwright's conventional snapshot directory
next to the test; diffs appear in the standard HTML report.

`convo.snapshot()` stays a separate, synchronous, pure serialization
step (no file/diff/judge knowledge) so the matcher only ever compares
two plain snapshot-shaped objects.

## Consequences

- Snapshot update workflow, file location, and CI diff rendering are
  free and consistent with the rest of a Playwright suite — no
  separate mental model for "multiturn snapshots" vs. "Playwright
  snapshots."
- Semantic reply tolerance (`judgeReplies: true`, see the domain
  glossary's Snapshot entry) requires a reconciliation step —
  substituting judge-equivalent reply text before handing the payload
  to Playwright's textual diff — since Playwright's own diffing has
  no concept of semantic equivalence. This is contained entirely
  inside the matcher implementation.
- The snapshot file format is versioned (`schemaVersion`) since these
  files are committed to git and outlive any single library version.
