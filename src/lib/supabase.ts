import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL ?? '';
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '';

export const isConfigured = Boolean(url && key);

// Bez Supabase Auth: tim se prepoznaje svojim tokenom (vidi session.ts), a baza
// dozvoljava samo citanje javnih tabela i pozive th_* funkcija.
export const supabase = createClient(url || 'http://localhost', key || 'missing-key', {
  auth: { persistSession: false, autoRefreshToken: false },
});

export const FUNCTIONS_URL = `${url}/functions/v1`;
export const PUBLISHABLE_KEY = key;
