import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** Optional LLM-enhanced Q&A for the Attribution Agent. Without LLM_API_KEY → `{ fallback: true }` (UI keeps its instant deterministic answer). */
export async function POST(req: Request) {
  const key = process.env.LLM_API_KEY;
  if (!key) return NextResponse.json({ fallback: true });
  let body: { question?: string; batteryId?: string; verdictContext?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ fallback: true });
  }
  const question = String(body.question ?? '').slice(0, 400);
  if (!question) return NextResponse.json({ fallback: true });
  const base = (process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const r = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: process.env.LLM_MODEL ?? 'gpt-4o-mini',
        temperature: 0.2,
        max_tokens: 220,
        messages: [
          { role: 'system', content: 'You are PackTrace Prime, an EV battery-swap attribution analyst. Answer in at most 3 concise plain-English sentences, grounded STRICTLY in the supplied evidence rules and numbers. If the evidence does not answer the question, say so. Never invent numbers, drivers or vehicles.' },
          { role: 'user', content: `Battery: ${String(body.batteryId ?? '').slice(0, 20)}\nEvidence context: ${JSON.stringify(body.verdictContext ?? {}).slice(0, 3000)}\nQuestion: ${question}` },
        ],
      }),
    });
    if (!r.ok) return NextResponse.json({ fallback: true });
    const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
    const answer = j.choices?.[0]?.message?.content?.trim();
    return answer ? NextResponse.json({ fallback: false, answer }) : NextResponse.json({ fallback: true });
  } catch {
    return NextResponse.json({ fallback: true });
  } finally {
    clearTimeout(timer);
  }
}
