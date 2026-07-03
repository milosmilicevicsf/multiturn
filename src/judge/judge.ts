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
 */
export async function judge(options: JudgeOptions, config: JudgeConfig = {}): Promise<JudgeVerdict> {
  const apiKey = config.apiKey ?? process.env.OPENAI_API_KEY;
  const model = config.model ?? process.env.MULTITURN_JUDGE_MODEL ?? 'gpt-4o-mini';
  const baseUrl = (config.baseUrl ?? process.env.MULTITURN_JUDGE_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '');
  if (!apiKey) {
    throw new Error(
      'multiturn judge: no API key. Set OPENAI_API_KEY (or MULTITURN_JUDGE_BASE_URL + key for a compatible provider).'
    );
  }

  const userContent = [
    `RUBRIC: ${options.rubric}`,
    options.context ? `CONTEXT:\n${options.context}` : null,
    `TEXT:\n${options.text}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        { role: 'system', content: JUDGE_SYSTEM },
        { role: 'user', content: userContent },
      ],
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`multiturn judge: ${res.status} ${res.statusText}\n${text}`);
  }
  const body = (await res.json()) as { choices: { message: { content: string } }[] };
  const rawText = body.choices[0]?.message?.content ?? '';

  try {
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText) as JudgeVerdict;
    if (typeof parsed.pass !== 'boolean') throw new Error('missing boolean "pass"');
    return { pass: parsed.pass, reason: String(parsed.reason ?? '') };
  } catch {
    throw new Error(`multiturn judge: could not parse verdict from model output:\n${rawText}`);
  }
}
