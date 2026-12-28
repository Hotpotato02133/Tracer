import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { useMemo } from 'react';
import { hasSupabaseConfig, webEnv } from './env';

let publicClient: SupabaseClient | null = null;

export function getPublicSupabaseClient(): SupabaseClient | null {
  if (!hasSupabaseConfig || !webEnv.supabaseUrl || !webEnv.supabaseAnonKey) {
    return null;
  }
  if (!publicClient) {
    publicClient = createClient(webEnv.supabaseUrl, webEnv.supabaseAnonKey);
  }
  return publicClient;
}

export function createAuthedSupabaseClient(
  getToken: () => Promise<string | null>,
): SupabaseClient | null {
  if (!hasSupabaseConfig || !webEnv.supabaseUrl || !webEnv.supabaseAnonKey) {
    return null;
  }

  return createClient(webEnv.supabaseUrl, webEnv.supabaseAnonKey, {
    global: {
      fetch: async (url, options = {}) => {
        const token = await getToken();
        const headers = new Headers(options.headers);
        if (token) {
          headers.set('Authorization', `Bearer ${token}`);
        }
        return fetch(url, { ...options, headers });
      },
    },
  });
}

export function usePublicSupabase(): SupabaseClient | null {
  return useMemo(() => getPublicSupabaseClient(), []);
}
