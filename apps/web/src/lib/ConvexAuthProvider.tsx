import { useAuth } from '@clerk/clerk-react';
import { ConvexProvider, ConvexReactClient } from 'convex/react';
import { ConvexProviderWithClerk } from 'convex/react-clerk';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { hasConvexConfig, webEnv } from './env';

export interface ConvexAuthState {
  client: ConvexReactClient | null;
  isAuthed: boolean;
  orgId: string | null;
  orgRole: string | null;
}

const DEFAULT_STATE: ConvexAuthState = {
  client: null,
  isAuthed: false,
  orgId: null,
  orgRole: null,
};

const ConvexAuthContext = createContext<ConvexAuthState>(DEFAULT_STATE);

let sharedClient: ConvexReactClient | null = null;

export function getSharedConvexClient(): ConvexReactClient | null {
  if (!hasConvexConfig || !webEnv.convexUrl) {
    return null;
  }
  if (!sharedClient) {
    sharedClient = new ConvexReactClient(webEnv.convexUrl);
  }
  return sharedClient;
}

export function SandboxConvexProvider({ children }: { children: ReactNode }) {
  const client = getSharedConvexClient();
  const value = useMemo<ConvexAuthState>(
    () => ({
      client,
      isAuthed: false,
      orgId: null,
      orgRole: null,
    }),
    [client],
  );

  const inner = <ConvexAuthContext.Provider value={value}>{children}</ConvexAuthContext.Provider>;
  return client ? <ConvexProvider client={client}>{inner}</ConvexProvider> : inner;
}

function ClerkAuthStateBridge({
  client,
  children,
}: {
  client: ConvexReactClient;
  children: ReactNode;
}) {
  const { isSignedIn, orgId, orgRole } = useAuth();
  const value = useMemo<ConvexAuthState>(
    () => ({
      client,
      isAuthed: Boolean(isSignedIn),
      orgId: orgId ?? null,
      orgRole: orgRole ?? null,
    }),
    [client, isSignedIn, orgId, orgRole],
  );
  return <ConvexAuthContext.Provider value={value}>{children}</ConvexAuthContext.Provider>;
}

export function ClerkConvexProvider({ children }: { children: ReactNode }) {
  const client = getSharedConvexClient();

  if (!client) {
    return <SandboxConvexProvider>{children}</SandboxConvexProvider>;
  }

  return (
    <ConvexProviderWithClerk client={client} useAuth={useAuth}>
      <ClerkAuthStateBridge client={client}>{children}</ClerkAuthStateBridge>
    </ConvexProviderWithClerk>
  );
}

export function useConvexAuthState(): ConvexAuthState {
  return useContext(ConvexAuthContext);
}
