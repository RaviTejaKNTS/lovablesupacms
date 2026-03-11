import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;
let sessionCache: Session | null = null;
const appSupabaseUrl = process.env.NEXT_PUBLIC_APP_SUPABASE_URL ?? '';
const appSupabaseAnonKey = process.env.NEXT_PUBLIC_APP_SUPABASE_ANON_KEY ?? '';

export function isAppAuthConfigured() {
  return Boolean(appSupabaseUrl && appSupabaseAnonKey);
}

export function getAppClient() {
  if (!isAppAuthConfigured()) {
    throw new Error('App auth is not configured. Set NEXT_PUBLIC_APP_SUPABASE_URL and NEXT_PUBLIC_APP_SUPABASE_ANON_KEY.');
  }
  if (client) return client;
  client = createClient(appSupabaseUrl, appSupabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true },
  });
  client.auth.onAuthStateChange((_event, session) => {
    sessionCache = session;
  });
  return client;
}

export async function getAppAccessToken() {
  if (!isAppAuthConfigured()) return '';
  if (sessionCache?.access_token) return sessionCache.access_token;
  const client = getAppClient();
  const { data } = await client.auth.getSession();
  if (data.session?.access_token) {
    sessionCache = data.session;
    return data.session.access_token;
  }
  const refreshed = await client.auth.refreshSession();
  if (refreshed.data.session?.access_token) {
    sessionCache = refreshed.data.session;
    return refreshed.data.session.access_token;
  }
  return '';
}

export async function getAppSession(): Promise<Session | null> {
  if (!isAppAuthConfigured()) return null;
  if (sessionCache) return sessionCache;
  const { data } = await getAppClient().auth.getSession();
  sessionCache = data.session ?? null;
  return sessionCache;
}

export async function getAppUser(): Promise<User | null> {
  if (!isAppAuthConfigured()) return null;
  const { data } = await getAppClient().auth.getUser();
  return data.user ?? null;
}
