import { test, expect } from '@playwright/test';
import { conversation, mockAgent } from '../src';
import type { AgentMessage } from '../src';

/** An adapter that replies with a fixed text and scripted per-turn events. */
const scriptedAgent = (script: Array<{ reply: string; events?: { type: string; [key: string]: unknown }[] }>) => {
  let turn = 0;
  return mockAgent(() => script[turn++]);
};

test.describe('Conversation transcript building', () => {
  test('carries the full transcript turn by turn', async () => {
    const seen: AgentMessage[][] = [];
    const convo = conversation({
      adapter: mockAgent((messages) => {
        seen.push(messages);
        return `reply ${seen.length}`;
      }),
    });

    await convo.user('first');
    await convo.user('second');

    expect(convo.transcript()).toEqual([
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'reply 1' },
      { role: 'user', content: 'second' },
      { role: 'assistant', content: 'reply 2' },
    ]);
    // the adapter saw the accumulated history on the second turn
    expect(seen[1]).toEqual([
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'reply 1' },
      { role: 'user', content: 'second' },
    ]);
  });

  test('prepends the system prompt when configured', async () => {
    const convo = conversation({ adapter: mockAgent(() => 'hi'), system: 'You are a test agent.' });
    await convo.user('Hello');
    expect(convo.transcript()).toEqual([
      { role: 'system', content: 'You are a test agent.' },
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'hi' },
    ]);
  });

  test('transcript() returns a copy, not a live reference', async () => {
    const convo = conversation({ adapter: mockAgent(() => 'hi') });
    await convo.user('Hello');
    convo.transcript().push({ role: 'user', content: 'injected' });
    expect(convo.transcript()).toHaveLength(2);
  });
});

test.describe('Conversation replies and events', () => {
  test('replies() accumulates in order and lastReply() returns the latest', async () => {
    const convo = conversation({
      adapter: scriptedAgent([{ reply: 'one' }, { reply: 'two' }]),
    });
    await convo.user('a');
    await convo.user('b');
    expect(convo.replies()).toEqual(['one', 'two']);
    expect(convo.lastReply()).toBe('two');
  });

  test('events() accumulates across turns; lastEvents() is the latest turn only', async () => {
    const convo = conversation({
      adapter: scriptedAgent([
        { reply: 'one', events: [{ type: 'escalation' }] },
        { reply: 'two' },
        { reply: 'three', events: [{ type: 'handoff' }, { type: 'audit' }] },
      ]),
    });
    await convo.user('a');
    await convo.user('b');
    await convo.user('c');

    expect(convo.events()).toEqual([{ type: 'escalation' }, { type: 'handoff' }, { type: 'audit' }]);
    expect(convo.lastEvents()).toEqual([{ type: 'handoff' }, { type: 'audit' }]);
  });

  test('lastEvents() returns [] for a turn that emitted no events', async () => {
    const convo = conversation({
      adapter: scriptedAgent([{ reply: 'one', events: [{ type: 'escalation' }] }, { reply: 'two' }]),
    });
    await convo.user('a');
    await convo.user('b');
    expect(convo.lastEvents()).toEqual([]);
  });

  test('lastReply() throws a call-convo.user()-first error before any turn', () => {
    const convo = conversation({ adapter: mockAgent(() => 'hi') });
    expect(() => convo.lastReply()).toThrow(/no turns have been sent yet.*convo\.user\(\)/);
  });

  test('lastEvents() throws the same error as lastReply() before any turn', () => {
    const convo = conversation({ adapter: mockAgent(() => 'hi') });
    expect(() => convo.lastEvents()).toThrow(/no turns have been sent yet.*convo\.user\(\)/);
  });
});

test.describe('Conversation tool calls', () => {
  test('toolCalls() accumulates across turns; lastToolCalls() is the latest turn only', async () => {
    let turn = 0;
    const script = [
      { reply: 'one', toolCalls: [{ name: 'lookup_order', arguments: { id: 42 } }] },
      { reply: 'two' },
      {
        reply: 'three',
        toolCalls: [
          { name: 'issue_refund', arguments: { amount: 10 } },
          { name: 'notify_agent', arguments: {} },
        ],
      },
    ];
    const convo = conversation({ adapter: mockAgent(() => script[turn++]) });
    await convo.user('a');
    await convo.user('b');
    await convo.user('c');

    expect(convo.toolCalls()).toEqual([
      { name: 'lookup_order', arguments: { id: 42 } },
      { name: 'issue_refund', arguments: { amount: 10 } },
      { name: 'notify_agent', arguments: {} },
    ]);
    expect(convo.lastToolCalls()).toEqual([
      { name: 'issue_refund', arguments: { amount: 10 } },
      { name: 'notify_agent', arguments: {} },
    ]);
  });

  test('lastToolCalls() returns [] for a turn that made no tool calls', async () => {
    const convo = conversation({ adapter: mockAgent(() => 'plain reply') });
    await convo.user('a');
    expect(convo.lastToolCalls()).toEqual([]);
    expect(convo.toolCalls()).toEqual([]);
  });

  test('lastToolCalls() throws the same error as lastReply() before any turn', () => {
    const convo = conversation({ adapter: mockAgent(() => 'hi') });
    expect(() => convo.lastToolCalls()).toThrow(/no turns have been sent yet.*convo\.user\(\)/);
  });
});

test.describe('Conversation snapshot serialization', () => {
  test('returns schemaVersion 1 and one turn entry per user() call', async () => {
    let turn = 0;
    const script = [
      { reply: 'first reply', events: [{ type: 'escalation' }] },
      { reply: 'second reply', toolCalls: [{ name: 'lookup_order', arguments: { id: 42 } }] },
    ];
    const convo = conversation({ adapter: mockAgent(() => script[turn++]) });
    await convo.user('question one');
    await convo.user('question two');

    expect(convo.snapshot()).toEqual({
      schemaVersion: 1,
      turns: [
        { user: 'question one', reply: 'first reply', events: [{ type: 'escalation' }], toolCalls: [] },
        {
          user: 'question two',
          reply: 'second reply',
          events: [],
          toolCalls: [{ name: 'lookup_order', arguments: { id: 42 } }],
        },
      ],
    });
  });

  test('never includes meta or raw, even when the adapter returned them', async () => {
    const convo = conversation({
      adapter: mockAgent(() => ({
        reply: 'hi',
        raw: { requestId: 'req_123' },
        meta: { latencyMs: 87, attempts: 2 },
      })),
    });
    await convo.user('hello');

    const serialized = JSON.stringify(convo.snapshot());
    expect(serialized).not.toContain('meta');
    expect(serialized).not.toContain('raw');
    expect(serialized).not.toContain('req_123');
    expect(serialized).not.toContain('latencyMs');
  });

  test('per-turn events and toolCalls match what lastEvents()/lastToolCalls() reported', async () => {
    let turn = 0;
    const script = [
      { reply: 'one', events: [{ type: 'handoff' }], toolCalls: [{ name: 'a_tool', arguments: {} }] },
      { reply: 'two' },
    ];
    const convo = conversation({ adapter: mockAgent(() => script[turn++]) });

    await convo.user('a');
    const firstEvents = convo.lastEvents();
    const firstToolCalls = convo.lastToolCalls();
    await convo.user('b');

    const snapshot = convo.snapshot();
    expect(snapshot.turns[0].events).toEqual(firstEvents);
    expect(snapshot.turns[0].toolCalls).toEqual(firstToolCalls);
    expect(snapshot.turns[1].events).toEqual(convo.lastEvents());
    expect(snapshot.turns[1].toolCalls).toEqual(convo.lastToolCalls());
  });

  test('includes system at the top level only when configured', async () => {
    const withSystem = conversation({ adapter: mockAgent(() => 'hi'), system: 'be terse' });
    await withSystem.user('hello');
    expect(withSystem.snapshot().system).toBe('be terse');

    const withoutSystem = conversation({ adapter: mockAgent(() => 'hi') });
    await withoutSystem.user('hello');
    expect(withoutSystem.snapshot()).not.toHaveProperty('system');
  });
});

test.describe('Conversation turn atomicity', () => {
  /** Fails on the first send, succeeds afterwards. */
  const flakyAgent = () => {
    let calls = 0;
    return mockAgent((messages) => {
      if (++calls === 1) throw new Error('transient adapter failure');
      return `saw ${messages.length} messages`;
    });
  };

  test('a failed turn leaves the transcript exactly as it was', async () => {
    const convo = conversation({ adapter: flakyAgent(), system: 'sys' });
    await expect(convo.user('hello')).rejects.toThrow('transient adapter failure');
    expect(convo.transcript()).toEqual([{ role: 'system', content: 'sys' }]);
    expect(convo.replies()).toEqual([]);
    expect(convo.events()).toEqual([]);
  });

  test('a failed turn can be retried without corrupting the history sent to the agent', async () => {
    const convo = conversation({ adapter: flakyAgent() });
    await expect(convo.user('hello')).rejects.toThrow('transient adapter failure');

    // retry the same turn: the agent must see exactly one user message
    await convo.user('hello');
    expect(convo.lastReply()).toBe('saw 1 messages');
    expect(convo.transcript()).toEqual([
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: 'saw 1 messages' },
    ]);
  });
});
