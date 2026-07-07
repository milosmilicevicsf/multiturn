# 10. anthropicAgent: tool-call parsing

Status: resolved

## Parent

[PRD: Production Hardening](../PRD.md)

## What to build

Parse Anthropic's native `tool_use` content blocks into the shared
`ToolCall[]` shape from issue 08. Anthropic's `input` field is already
a parsed object (unlike OpenAI's JSON-string `arguments`), so no
parsing-failure path is needed here — just extraction into the common
shape.

## Acceptance criteria

- [ ] Test: a single `tool_use` block in the fixture's Anthropic-shaped response is parsed into `{ name, arguments }`
- [ ] Test: multiple `tool_use` blocks in one response are all parsed, alongside any `text` blocks (reply text extraction unaffected)
- [ ] Test: a response with no `tool_use` blocks leaves `toolCalls` undefined/empty as appropriate
- [ ] `npm run typecheck` and `npm run test:unit` pass

## Blocked by

- 08 (ToolCall core + Conversation methods)
- 06 (provider adapter retry/timeout)

## Comments

**2026-07-07 (agent):** anthropicAgent extracts tool_use blocks into ToolCall[] (input is already an object, no parse-failure path); text-block reply extraction unaffected; toolCalls omitted when no tool_use blocks. Covered by "anthropicAgent tool-call parsing" in tests/anthropic-agent.spec.ts. All acceptance criteria verified.
