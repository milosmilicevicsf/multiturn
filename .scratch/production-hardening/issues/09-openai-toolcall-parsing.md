# 09. openaiAgent: tool-call parsing

Status: resolved

## Parent

[PRD: Production Hardening](../PRD.md)

## What to build

Parse OpenAI's native `tool_calls` format (including parallel calls)
into the shared `ToolCall[]` shape from issue 08.

- OpenAI's `function.arguments` is a JSON-encoded **string** — parse it
  into `Record<string, unknown>` so `ToolCall.arguments` is always a
  parsed object regardless of provider (matching issue 10's Anthropic
  behavior, which is natively already an object).
- If the model returns invalid JSON in `arguments` (a real, known LLM
  failure mode), throw a clear error naming the tool and including the
  raw string — this is a model-output problem the test author needs to
  see, not silently swallow.

## Acceptance criteria

- [ ] Test: a single tool call in the fixture's OpenAI-shaped response is parsed into `{ name, arguments }` with `arguments` as a real object
- [ ] Test: multiple parallel tool calls in one response are all parsed
- [ ] Test: malformed JSON in a tool call's `arguments` throws a clear error naming the tool and containing the raw string
- [ ] Test: a response with no tool calls leaves `toolCalls` undefined/empty as appropriate
- [ ] `npm run typecheck` and `npm run test:unit` pass

## Blocked by

- 08 (ToolCall core + Conversation methods)
- 06 (provider adapter retry/timeout)

## Comments

**2026-07-07 (agent):** openaiAgent parses native tool_calls (parallel supported) via parseToolCalls() in src/adapters/openai.ts, JSON-parsing arguments into objects; malformed JSON throws naming the tool and including the raw string; null content on a pure tool-call turn yields reply "" instead of a shape error. Covered by "openaiAgent tool-call parsing" in tests/openai-agent.spec.ts. All acceptance criteria verified.
