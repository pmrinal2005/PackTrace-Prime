import { NextResponse } from 'next/server';
import { getServerSupabase, isMockMode } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

const SCENARIOS = ['aggressive', 'exonerated', 'swap', 'ooo', 'fastcharge', 'contagion', 'choreography'] as const;

export async function POST(req: Request) {
  const token = process.env.DEMO_ADMIN_TOKEN;
  if (token && req.headers.get('x-demo-token') !== token) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });

  let body: { scenario?: string; batteryId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid JSON' }, { status: 400 });
  }
  const { scenario, batteryId } = body;
  if (!scenario || !(SCENARIOS as readonly string[]).includes(scenario)) return NextResponse.json({ ok: false, error: `scenario must be one of ${SCENARIOS.join(', ')}` }, { status: 400 });
  if (batteryId && !/^PK-\d{4}$/.test(batteryId)) return NextResponse.json({ ok: false, error: 'invalid batteryId' }, { status: 400 });

  const sb = getServerSupabase();
  if (isMockMode() || !sb) return NextResponse.json({ ok: false, error: 'live pipeline is not active (NEXT_PUBLIC_MOCK≠0 or Supabase unconfigured)' }, { status: 409 });

  // guard against a flood of queued commands
  const pending = await sb.from('demo_commands').select('id', { count: 'exact', head: true }).eq('status', 'pending');
  if ((pending.count ?? 0) >= 20) return NextResponse.json({ ok: false, error: 'too many pending commands' }, { status: 429 });

  const { data, error } = await sb.from('demo_commands').insert({ scenario, battery_id: batteryId ?? null, status: 'pending' }).select('id').single();
  if (error) {
    console.error('[demo/scenario]', error.message);
    return NextResponse.json({ ok: false, error: 'could not queue command' }, { status: 502 });
  }
  // packtraceproducer polls demo_commands every second and injects the anomaly into raw Kafka topics
  return NextResponse.json({ ok: true, id: data.id, scenario, batteryId: batteryId ?? null, status: 'pending' }, { status: 202 });
}
