import { useAuth } from '@clerk/clerk-react';
import { ConvexReactClient, useConvexAuth } from 'convex/react';
import { ConvexProviderWithClerk } from 'convex/react-clerk';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { convexApi, userMessage } from './convexApi';
import { webEnv } from './env';
import { useLiveQuery } from './useLiveQuery';

export interface ConvexAuthState {
  client: ConvexReactClient | null;
  /** True once Convex has accepted the login token, which is later than Clerk's isSignedIn. */
  isAuthed: boolean;
  orgRole: string | null;
  /** Why a signed-in user cannot see their data yet, if there is a reason. */
  workspaceNotice: string | null;
}

const sharedClient = webEnv.convexUrl ? new ConvexReactClient(webEnv.convexUrl) : null;

const VISITOR: ConvexAuthState = {
  client: sharedClient,
  isAuthed: false,
  orgRole: null,
  workspaceNotice: null,
};

const ConvexAuthContext = createContext<ConvexAuthState>(VISITOR);

function ClerkAuthStateBridge({
  client,
  children,
}: {
  client: ConvexReactClient;
  children: ReactNode;
}) {
  const { isSignedIn, orgRole } = useAuth();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const { data: status } = useLiveQuery(client, isAuthenticated ? convexApi.workspaceStatus : null, {});
  const [setupError, setSetupError] = useState<string | null>(null);

  // First visit with this Clerk organization: create its Tracer counterpart
  useEffect(() => {
    if (status !== 'needs_setup') return;
    setSetupError(null);
    client.mutation(convexApi.syncCurrent, {}).catch((err: unknown) => setSetupError(userMessage(err)));
  }, [client, status]);

  const value = useMemo<ConvexAuthState>(() => {
    let workspaceNotice: string | null = null;
    if (isSignedIn && !isLoading && !isAuthenticated) {
      workspaceNotice =
        'You are signed in, but the backend did not accept your login. Check the Clerk and Convex setup.';
    } else if (isAuthenticated && status === 'no_org') {
      workspaceNotice = 'Create or select an organization to see your projects.';
    } else if (status === 'needs_setup' && setupError) {
      workspaceNotice = `Could not set up your organization. ${setupError}`;
    }
    return { client, isAuthed: isAuthenticated, orgRole: orgRole ?? null, workspaceNotice };
  }, [client, isSignedIn, isLoading, isAuthenticated, orgRole, status, setupError]);

  return <ConvexAuthContext.Provider value={value}>{children}</ConvexAuthContext.Provider>;
}

export function ClerkConvexProvider({ children }: { children: ReactNode }) {
  if (!sharedClient) return children;
  return (
    <ConvexProviderWithClerk client={sharedClient} useAuth={useAuth}>
      <ClerkAuthStateBridge client={sharedClient}>{children}</ClerkAuthStateBridge>
    </ConvexProviderWithClerk>
  );
}

export function useConvexAuthState(): ConvexAuthState {
  return useContext(ConvexAuthContext);
}
