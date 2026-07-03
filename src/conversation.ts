import { Adapter, AgentEvent, AgentMessage, AgentResponse, ConversationOptions } from './types';

/**
 * A stateful multi-turn conversation against a system under test.
 * Each `user()` call sends the FULL transcript to the adapter,
 * so the agent sees the same context a real user session would produce.
 */
export class Conversation {
  private readonly adapter: Adapter;
  private messages: AgentMessage[] = [];
  private collectedEvents: AgentEvent[] = [];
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

  private lastResponse(): AgentResponse {
    const last = this.responses[this.responses.length - 1];
    if (!last) throw new Error('multiturn: no turns have been sent yet — call convo.user() first.');
    return last;
  }

  /** Full transcript including system prompt and assistant replies. */
  transcript(): AgentMessage[] {
    return [...this.messages];
  }
}

export function conversation(options: ConversationOptions): Conversation {
  return new Conversation(options);
}
