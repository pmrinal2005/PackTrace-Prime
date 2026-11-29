import { NextResponse } from 'next/server';
import { getServerSupabase, isMockMode } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

const ACTIONS = ['ackAlert', 'ackBattery', 'escalate', 'togglePin', 'flag'] as const;
type Action = (typeof ACTIONS)[number];
const ID = /^[A-Za-z0-9_.:-]{1,80}$/;

export async function POST(req: Request) {
  let body: { action?: string; id?: string; value?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid JSON' }, { status: 400 });
  }
  const { action, id, value } = body;
  if (!action || !ACTIONS.includes(action as Action) || !id || !ID.test(id)) return NextResponse.json({ ok: false, error: 'invalid action or id' }, { status: 400 });

  const sb = getServerSupabase();
  if (isMockMode() || !sb) return NextResponse.json({ ok: true, persisted: false });

  const now = new Date().toISOString();
  let error: { message: string } | null = null;
  switch (action as Action) {
    case 'ackAlert':
      ({ error } = await sb.from('thermal_alerts').update({ acked: true }).eq('alert_id', id));
      break;
    case 'ackBattery':
      ({ error } = await sb.from('thermal_alerts').update({ acked: true }).eq('battery_id', id));
      break;
    case 'escalate':
      ({ error } = await sb.from('thermal_alerts').update({ escalated: true, acked: true }).eq('alert_id', id));
      break;
    case 'togglePin': {
      let pinned = value;
      if (pinned === undefined) {
        const cur = await sb.from('operator_state').select('pinned').eq('entity_id', id).maybeSingle();
        pinned = !cur.data?.pinned;
      }
      ({ error } = await sb.from('operator_state').upsert({ entity_id: id, pinned, updated_at: now }, { onConflict: 'entity_id' }));
      break;
    }
    case 'flag':
      ({ error } = await sb.from('operator_state').upsert({ entity_id: id, flagged: value ?? true, updated_at: now }, { onConflict: 'entity_id' }));
      break;
  }
  if (error) {
    console.error('[actions]', action, id, error.message);
    return NextResponse.json({ ok: false, error: 'persist failed' }, { status: 502 });
  }
  return NextResponse.json({ ok: true, persisted: true });
}
