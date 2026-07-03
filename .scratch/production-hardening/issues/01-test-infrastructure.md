# 01. Test infrastructure: unit test project, tsconfig split, shared HTTP fixture

Status: resolved

## Parent

[PRD: Production Hardening](../PRD.md)

## What to build

Scaffold the infrastructure every subsequent test-writing issue depends
on. No new library behavior — this is pure prefactoring.

- A new `tests/` directory, added to `playwright.config.ts` as a second
  project (`unit`, `testDir: './tests'`) alongside the existing
  `examples` project (`testDir: './examples'`). `npm test` runs both
  projects. A new `npm run test:unit` script runs only `unit`
  (`playwright test --project=unit`).
- `tsconfig.json` becomes the repo-wide typecheck config:
  `include: ["src", "tests", "examples"]`, used by `npm run typecheck`
  (`tsc --noEmit`). A new `tsconfig.build.json` extends it, adding
  `rootDir: "src"`, `include: ["src"]`, `outDir: "dist"`; `npm run
  build` uses this file instead. `package.json`'s `files: ["dist"]`
  is unaffected.
- A shared Playwright fixture at `tests/fixtures.ts` (`test.extend`,
  not exported from the package) that starts an ephemeral `node:http`
  server (`listen(0)`) before each test and closes it after, exposing
  a `baseUrl` and a way for the test to script the next response
  (status, headers, body) or a sequence of responses. No mocking
  libraries — this is a real server.

## Acceptance criteria

- [ ] `npm test` runs both the `unit` and `examples` Playwright projects
- [ ] `npm run test:unit` runs only the `unit` project
- [ ] `npm run typecheck` type-checks `src/`, `tests/`, and `examples/`
- [ ] `npm run build` still produces `dist/` correctly via `tsconfig.build.json`
- [ ] The shared fixture in `tests/fixtures.ts` starts a real `node:http` server per test and tears it down afterward, with no test-to-test port conflicts
- [ ] A trivial smoke test in `tests/` using the fixture passes, proving the scaffold works end-to-end

## Blocked by

None - can start immediately
