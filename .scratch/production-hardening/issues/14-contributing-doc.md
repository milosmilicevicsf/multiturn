# 14. CONTRIBUTING.md with non-negotiable design rules

Status: resolved

## Parent

[PRD: Production Hardening](../PRD.md)

## What to build

A new `CONTRIBUTING.md`, opening with the project's four non-negotiable
design rules stated explicitly, each with a one-line "why," before any
dev-setup instructions:

1. Built ON TOP of Playwright Test (fixtures/matchers) — never a
   custom test runner.
2. Deterministic assertions are the default; LLM-as-judge (`toSatisfy`)
   is the escape hatch, always temperature 0, always fail-when-
   ambiguous.
3. The primary use case is testing a real agent behind an HTTP API,
   not calling model providers directly.
4. Zero runtime dependencies beyond the `@playwright/test` peer dep.
   Native `fetch` only.

Follow with standard dev-setup content: install, `npm run typecheck`,
`npm test` / `npm run test:unit`, and where unit tests (`tests/`) vs.
example tests (`examples/`) each belong.

This issue has no dependency on the feature work in other issues and
can be written in parallel with all of them, since the four rules are
already fully known.

## Acceptance criteria

- [ ] `CONTRIBUTING.md` exists and leads with the four rules, each with a one-line rationale
- [ ] Dev-setup section covers install, typecheck, and both test commands, and explains the `tests/` vs `examples/` split from issue 01
- [ ] No other file changes required

## Blocked by

None - can start immediately

## Comments

**2026-07-07 (agent):** CONTRIBUTING.md added: opens with the four non-negotiable design rules each with a one-line why, then dev setup, the three check commands, and the tests/ vs examples/ split. No other files changed for this issue.
