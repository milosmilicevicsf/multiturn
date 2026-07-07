import {
  Adapter,
  AgentEvent,
  AgentMessage,
  AgentResponse,
  ConversationOptions,
  ConversationSnapshot,
  ToolCall,
} from './types';

/** Version written into every snapshot file; bumped on breaking format changes. */
export const SNAPSHOT_SCHEMA_VERSION = 1;

/**
 * A stateful multi-turn conversation against a system under test.
 * Each `user()` call sends the FULL transcript to the adapter,
 * so the agent sees the same context a real user session would produce.
 */
export class Conversation {
  private readonly adapter: Adapter;
  private messages: AgentMessage[] = [];
  private collectedEvents: AgentEvent[] = [];
  private collectedToolCalls: ToolCall[] = [];
  private responses: AgentResponse[] = [];

  constructor(options: ConversationOptions) {
    this.adapter = options.adapter;
    if (options.system) {
      this.messages.push({ role: 'system', content: options.system });
    }
  }

  /**
   * Send a user turn and record the agent's reply and events.
   * A turn is atomic: if the adapter fails, the transcript is rolled
   * back to its state before the call, so a failed turn can be retried.
   */
  async user(content: string): Promise<AgentResponse> {
    this.messages.push({ role: 'user', content });
    let response: AgentResponse;
    try {
      response = await this.adapter.send([...this.messages]);
    } catch (error) {
      this.messages.pop();
      throw error;
    }
    this.messages.push({ role: 'assistant', content: response.reply });
    if (response.events?.length) {
      this.collectedEvents.push(...response.events);
    }
    if (response.toolCalls?.length) {
      this.collectedToolCalls.push(...response.toolCalls);
    }
    this.responses.push(response);
    return response;
  }

  /** The agent's most recent reply text. */
  lastReply(): string {
    return this.lastResponse().reply;
  }

  /** All replies so far, in order. */
  replies(): string[] {
    return this.responses.map((r) => r.reply);
  }

  /** All events emitted by the agent so far, across every turn. */
  events(): AgentEvent[] {
    return [...this.collectedEvents];
  }

  /** Events emitted on the most recent turn only. Empty if that turn emitted none. */
  lastEvents(): AgentEvent[] {
    const last = this.lastResponse();
    return last.events ? [...last.events] : [];
  }

  /** All tool calls the agent made so far, across every turn. */
  toolCalls(): ToolCall[] {
    return [...this.collectedToolCalls];
  }

  /** Tool calls made on the most recent turn only. Empty if that turn made none. */
  lastToolCalls(): ToolCall[] {
    const last = this.lastResponse();
    return last.toolCalls ? [...last.toolCalls] : [];
  }

  private lastResponse(): AgentResponse {
    const last = this.responses[this.responses.length - 1];
    if (!last) throw new Error('multiturn: no turns have been sent yet — call convo.user() first.');
    return last;
  }

  /** Full transcript including system prompt and assistant replies. */
  transcript(): AgentMessage[] {
    return [...this.messages];
  }

  /**
   * A deterministic serialization of this run so far — pure and
   * synchronous, no file/diff/judge knowledge. `meta` and `raw` are
   * excluded by construction: both vary run-to-run (latency, retry
   * attempts, provider request IDs) independent of agent behavior.
   * Compare against a recorded run with `toMatchConversationSnapshot()`.
   */
  snapshot(): ConversationSnapshot {
    const system = this.messages.find((m) => m.role === 'system')?.content;
    const userMessages = this.messages.filter((m) => m.role === 'user');
    return {
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
      ...(system !== undefined ? { system } : {}),
      turns: this.responses.map((response, i) => ({
        user: userMessages[i]?.content ?? '',
        reply: response.reply,
        events: response.events ? [...response.events] : [],
        toolCalls: response.toolCalls ? [...response.toolCalls] : [],
      })),
    };
  }
}

/**
 * Starts a stateful multi-turn conversation against an adapter.
 *
 *   const convo = conversation({ adapter: httpAgent({ url: process.env.AGENT_URL! }) });
 *   await convo.user('I want to cancel my order.');
 *   pwExpect(convo.lastReply()).toContain('order');
 */
export function conversation(options: ConversationOptions): Conversation {
  return new Conversation(options);
}
