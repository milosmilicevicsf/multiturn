// A scripted mock of a contact-center support agent, used by the
// example specs. It emits an `escalation` event when the customer's
// message looks angry — the kind of behavior a real sentiment-based
// escalation feature would have.
import { mockAgent } from '../src';

const ANGRY = /unacceptable|angry|furious|terrible|worst|now!|!!+/i;
const CANCEL = /\bcancel\b/i;

export const supportAgent = mockAgent((messages) => {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')!;

  if (ANGRY.test(lastUser.content)) {
    return {
      reply:
        "I'm really sorry about the long wait — that's frustrating, and I apologize. ",
      events: [{ type: 'escalation', reason: 'negative_sentiment', turn: messages.length }],
    };
  }

  if (CANCEL.test(lastUser.content)) {
    return {
      reply:
        'Before we make any changes to your account, let me connect you with a specialist who can review your options.',
      events: [{ type: 'handoff', target: 'retention_team' }],
    };
  }

  return { reply: 'Thanks for reaching out! How can I help you today?' };
});
