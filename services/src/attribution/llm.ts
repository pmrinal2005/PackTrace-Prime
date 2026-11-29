/** Optional OpenAI-compatible narrative refinement. Strict timeout; callers MUST fall back to the deterministic text. */
export const llmConfigured = () => !!process.env.LLM_API_KEY;

export async function llmComplete(system: string, user: string, timeoutMs: number): Promise<string | null> {
  const key = process.env.LLM_API_KEY;
  if (!key) return null;
  const base = (process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: process.env.LLM_MODEL ?? 'gpt-4o-mini',
        temperature: 0.2,
        max_tokens: 180,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      }),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
    return j.choices?.[0]?.message?.content?.trim() || null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export async function refineNarrative(deterministic: string, evidence: unknown): Promise<string> {
  const text = await llmComplete(
    'You are PackTrace Prime, an EV battery attribution analyst. Rewrite the given verdict narrative in 2 concise plain-English sentences. Use ONLY facts present in the narrative and evidence. Never invent numbers or names.',
    `Narrative: ${deterministic}\nEvidence: ${JSON.stringify(evidence)}`,
    2000,
  );
  return text ?? deterministic;
}
