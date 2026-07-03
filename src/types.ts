/** A single message in the conversation transcript. */
export interface AgentMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * A side-effect emitted by the agent alongside its reply:
 * an escalation, a tool call, a handoff, a guardrail trigger, etc.
 */
export interface AgentEvent {
  type: string;
  [key: string]: unknown;
}

/** What an adapter returns for one turn. */
export interface AgentResponse {
  reply: string;
  events?: AgentEvent[];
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

export interface ConversationOptions {
  adapter: Adapter;
  /** Optional system prompt prepended to the transcript. */
  system?: string;
}
