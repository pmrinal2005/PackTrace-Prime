import { NextResponse } from 'next/server';
import { createSim } from '@/lib/mock';

export async function GET() {
  const sim = createSim();
  return NextResponse.json(sim.snapshot());
}
