import { postJson } from '../internal/transport';

export interface JudgeVerdict {
  pass: boolean;
  reason: string;
}

export interface JudgeOptions {
  /** What the text must satisfy, in plain language. Keep it narrow and testable. */
  rubric: string;
  /** The text being judged (usually an agent reply). */
  text: string;
  /** Optional extra context, e.g. the conversation so far. */
  context?: string;
}

export interface JudgeConfig {
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  /** Retry attempts beyond the first try, for 429/5xx/network failures. Default 2. */
  retries?: number;
  /** Base delay in ms for full-jitter exponential backoff between retries. Default 250. */
  retryDelayMs?: number;
}

const JUDGE_SYSTEM = [
  'You are a strict test oracle for automated regression tests of AI agents.',
  'You will receive a RUBRIC and a TEXT. Decide whether the TEXT satisfies the RUBRIC.',
  'Judge ONLY what the rubric asks. Do not reward style, length, or extra content.',
  'Be deterministic and conservative: if satisfaction is ambiguous, fail.',
  'Respond with ONLY a JSON object: {"pass": boolean, "reason": "<one short sentence>"}',
].join(' ');

/**
 * LLM-as-judge with controlled rules: temperature 0, constrained output,
 * narrow rubric. Uses any OpenAI-compatible chat completions API.
 * Configure via MULTITURN_JUDGE_MODEL, MULTITURN_JUDGE_BASE_URL and
 * OPENAI_API_KEY (or pass a JudgeConfig).
 *
 *   const verdict = await judge({ rubric: 'apologizes to the customer', text: convo.lastReply() });
 *   if (!verdict.pass) console.log(verdict.reason);
 *
 * Most tests should use the `toSatisfy` matcher instead; call `judge`
 * directly only for custom assertion logic.
 */
export async function judge(options: JudgeOptions, config: JudgeConfig = {}): Promise<JudgeVerdict> {
  const { apiKey, model, baseUrl } = resolveEndpoint(config);

  const userContent = [
    `RUBRIC: ${options.rubric}`,
    options.context ? `CONTEXT:\n${options.context}` : null,
    `TEXT:\n${options.text}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const { body } = await postJson({
    url: `${baseUrl}/chat/completions`,
    headers: { authorization: `Bearer ${apiKey}` },
    body: {
      model,
      temperature: 0,
      messages: [
        { role: 'system', content: JUDGE_SYSTEM },
        { role: 'user', content: userContent },
      ],
    },
    brand: 'judge',
    retries: config.retries,
    retryDelayMs: config.retryDelayMs,
  });
  const parsedBody = body as { choices?: { message?: { content?: string } }[] };
  const rawText = parsedBody.choices?.[0]?.message?.content ?? '';

  try {
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText) as JudgeVerdict;
    if (typeof parsed.pass !== 'boolean') throw new Error('missing boolean "pass"');
    return { pass: parsed.pass, reason: String(parsed.reason ?? '') };
  } catch {
    throw new Error(`multiturn judge: could not parse verdict from model output:\n${rawText}`);
  }
}

const EQUIVALENCE_SYSTEM = [
  'You compare two AI-agent replies from automated regression tests.',
  'You will receive REPLY A (the recorded baseline) and REPLY B (the current run).',
  'Decide whether REPLY B is materially equivalent to REPLY A for an end user:',
  'same facts, same commitments, same actions offered. Differences in wording,',
  'phrasing, or formatting alone do NOT break equivalence.',
  'Be deterministic and conservative: if equivalence is ambiguous, answer false.',
  'Respond with ONLY a JSON object: {"equivalent": boolean}',
].join(' ');

/**
 * Internal judge mode used by `toMatchConversationSnapshot({ judgeReplies: true })`:
 * decides whether two replies are materially equivalent to an end user.
 * Temperature 0, fail-when-ambiguous — distinct from the rubric-vs-text
 * `judge()`. Not exported from the package.
 */
export async function judgeReplyEquivalence(
  savedReply: string,
  actualReply: string,
  config: JudgeConfig = {}
): Promise<boolean> {
  const { apiKey, model, baseUrl } = resolveEndpoint(config);

  const { body } = await postJson({
    url: `${baseUrl}/chat/completions`,
    headers: { authorization: `Bearer ${apiKey}` },
    body: {
      model,
      temperature: 0,
      messages: [
        { role: 'system', content: EQUIVALENCE_SYSTEM },
        { role: 'user', content: `REPLY A:\n${savedReply}\n\nREPLY B:\n${actualReply}` },
      ],
    },
    brand: 'judge',
    retries: config.retries,
    retryDelayMs: config.retryDelayMs,
  });
  const parsedBody = body as { choices?: { message?: { content?: string } }[] };
  const rawText = parsedBody.choices?.[0]?.message?.content ?? '';

  try {
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText) as { equivalent?: unknown };
    if (typeof parsed.equivalent !== 'boolean') throw new Error('missing boolean "equivalent"');
    return parsed.equivalent;
  } catch {
    throw new Error(`multiturn judge: could not parse equivalence verdict from model output:\n${rawText}`);
  }
}

/** Judge endpoint/model/key resolution shared by both judge modes. */
function resolveEndpoint(config: JudgeConfig): { apiKey: string; model: string; baseUrl: string } {
  const apiKey = config.apiKey ?? process.env.OPENAI_API_KEY;
  const model = config.model ?? process.env.MULTITURN_JUDGE_MODEL ?? 'gpt-4o-mini';
  const baseUrl = (
    config.baseUrl ??
    process.env.MULTITURN_JUDGE_BASE_URL ??
    'https://api.openai.com/v1'
  ).replace(/\/$/, '');
  if (!apiKey) {
    throw new Error(
      'multiturn judge: no API key. Set OPENAI_API_KEY (or MULTITURN_JUDGE_BASE_URL + key for a compatible provider).'
    );
  }
  return { apiKey, model, baseUrl };
}
