import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { log, sleep } from './util';

let client: SupabaseClient | null | undefined;

/** Service-role Supabase client, or null when env vars are absent. */
export function getSupabase(): SupabaseClient | null {
  if (client !== undefined) return client;
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_KEY;
  client = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
  return client;
}

/** run a PostgREST call with retry-on-transient-failure; returns data or null (non-fatal). */
export async function sbRun<T>(service: string, label: string, fn: (sb: SupabaseClient) => PromiseLike<{ data: T | null; error: { message: string } | null }>, attempts = 3): Promise<T | null> {
  const sb = getSupabase();
  if (!sb) return null;
  for (let i = 0; i < attempts; i++) {
    try {
      const { data, error } = await fn(sb);
      if (!error) return data;
      if (i === attempts - 1) log(service, `supabase ${label} failed: ${error.message}`);
    } catch (e) {
      if (i === attempts - 1) log(service, `supabase ${label} threw: ${(e as Error).message}`);
    }
    await sleep(250 * 2 ** i);
  }
  return null;
}

export async function upsertRows(service: string, table: string, rows: object[], onConflict: string, ignoreDuplicates = false): Promise<boolean> {
  if (!rows.length) return true;
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const r = await sbRun(service, `upsert ${table}`, (sb) => sb.from(table).upsert(chunk, { onConflict, ignoreDuplicates }).then((x) => ({ data: x.data as unknown, error: x.error })));
    if (r === null && !getSupabase()) return false;
  }
  return true;
}

export async function insertRows(service: string, table: string, rows: object[]): Promise<boolean> {
  if (!rows.length) return true;
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    await sbRun(service, `insert ${table}`, (sb) => sb.from(table).insert(chunk).then((x) => ({ data: x.data as unknown, error: x.error })));
  }
  return true;
}
