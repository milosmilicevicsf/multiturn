/** A single message in the conversation transcript. */
export interface AgentMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * A side-effect emitted by the agent alongside its reply:
 * an escalation, a handoff, a guardrail trigger, etc.
 * Distinct from a {@link ToolCall}, which is a first-class,
 * structured concept of its own.
 */
export interface AgentEvent {
  type: string;
  [key: string]: unknown;
}

/**
 * A structured request the agent made to invoke a named tool during a
 * turn. `arguments` is always a parsed object regardless of provider —
 * adapters normalize OpenAI's JSON-string encoding before exposing it.
 */
export interface ToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

/** What an adapter returns for one turn. */
export interface AgentResponse {
  reply: string;
  events?: AgentEvent[];
  /** Tool calls the agent made on this turn, normalized across providers. */
  toolCalls?: ToolCall[];
  /** Raw provider response, kept for debugging and custom assertions. */
  raw?: unknown;
  /** Optional metadata (latency ms, token usage, model id...). */
  meta?: Record<string, unknown>;
}

/**
 * An Adapter knows how to send the running transcript to a system
 * under test and get the next reply back. Implementations: HTTP
 * endpoint, OpenAI-compatible API, Anthropic API, mock.
 */
export interface Adapter {
  readonly name: string;
  send(messages: AgentMessage[]): Promise<AgentResponse>;
}

/** One turn of a {@link ConversationSnapshot}. */
export interface ConversationSnapshotTurn {
  user: string;
  reply: string;
  events: AgentEvent[];
  toolCalls: ToolCall[];
}

/**
 * A deterministic, git-committable serialization of a conversation run,
 * produced by `Conversation.snapshot()` and compared by the
 * `toMatchConversationSnapshot()` matcher. Excludes `meta` and `raw`
 * by construction — both vary run-to-run (latency, retry attempts,
 * provider request IDs) independent of agent behavior.
 */
export interface ConversationSnapshot {
  schemaVersion: number;
  system?: string;
  turns: ConversationSnapshotTurn[];
}

export interface ConversationOptions {
  adapter: Adapter;
  /** Optional system prompt prepended to the transcript. */
  system?: string;
}
