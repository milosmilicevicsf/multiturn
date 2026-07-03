import { Adapter, AgentMessage, AgentResponse } from '../types';

export type MockHandler = (messages: AgentMessage[]) => AgentResponse | string;

/**
 * A scripted agent for testing multiturn itself, writing examples,
 * and prototyping assertions before pointing tests at a real system.
 */
export function mockAgent(handler: MockHandler): Adapter {
  return {
    name: 'mock',
    async send(messages: AgentMessage[]): Promise<AgentResponse> {
      const result = handler(messages);
      return typeof result === 'string' ? { reply: result } : result;
    },
  };
}
