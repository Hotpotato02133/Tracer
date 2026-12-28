import { useAuth } from '@clerk/clerk-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { createAuthedSupabaseClient, getPublicSupabaseClient } from './supabase';

export interface SupabaseAuthState {
  client: SupabaseClient | null;
  isAuthed: boolean;
  orgId: string | null;
  orgRole: string | null;
  getToken: () => Promise<string | null>;
}

const DEFAULT_STATE: SupabaseAuthState = {
  client: getPublicSupabaseClient(),
  isAuthed: false,
  orgId: null,
  orgRole: null,
  getToken: async () => null,
};

const SupabaseAuthContext = createContext<SupabaseAuthState>(DEFAULT_STATE);

export function PublicSupabaseProvider({ children }: { children: ReactNode }) {
  const value = useMemo<SupabaseAuthState>(
    () => ({
      client: getPublicSupabaseClient(),
      isAuthed: false,
      orgId: null,
      orgRole: null,
      getToken: async () => null,
    }),
    [],
  );

  return <SupabaseAuthContext.Provider value={value}>{children}</SupabaseAuthContext.Provider>;
}

export function ClerkSupabaseProvider({ children }: { children: ReactNode }) {
  const { isSignedIn, orgId, orgRole, getToken } = useAuth();

  const value = useMemo<SupabaseAuthState>(() => {
    const fetchSupabaseToken = async () => {
      if (!isSignedIn) return null;
      return getToken({ template: 'supabase' });
    };

    const client = isSignedIn
      ? createAuthedSupabaseClient(fetchSupabaseToken)
      : getPublicSupabaseClient();

    return {
      client,
      isAuthed: Boolean(isSignedIn),
      orgId: orgId ?? null,
      orgRole: orgRole ?? null,
      getToken: fetchSupabaseToken,
    };
  }, [isSignedIn, orgId, orgRole, getToken]);

  return <SupabaseAuthContext.Provider value={value}>{children}</SupabaseAuthContext.Provider>;
}

export function useSupabaseAuth(): SupabaseAuthState {
  return useContext(SupabaseAuthContext);
}
