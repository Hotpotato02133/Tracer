import type { ConvexReactClient } from 'convex/react';
import type { FunctionReference } from 'convex/server';
import { useEffect, useState } from 'react';
import { userMessage } from './convexApi';

export interface LiveQueryState<T> {
  data: T | undefined;
  error: string | null;
}

/**
 * Subscribes to a Convex query and re-renders when its result changes, including after signing in
 * or switching organization. Unlike convex/react's useQuery, it works without a client (sandbox
 * mode) and returns errors instead of throwing. Pass a null query to skip it.
 */
export function useLiveQuery<Args extends Record<string, unknown>, T>(
  client: ConvexReactClient | null,
  query: FunctionReference<'query', 'public', Args, T> | null,
  args: Args,
): LiveQueryState<T> {
  const [state, setState] = useState<LiveQueryState<T>>({ data: undefined, error: null });
  const argsKey = JSON.stringify(args);

  useEffect(() => {
    setState({ data: undefined, error: null });
    if (!client || !query) return;

    const watch = client.watchQuery(
      query as FunctionReference<'query'>,
      JSON.parse(argsKey) as Record<string, unknown>,
    );
    const read = () => {
      try {
        setState({ data: watch.localQueryResult() as T | undefined, error: null });
      } catch (err) {
        setState({ data: undefined, error: userMessage(err) });
      }
    };
    const unsubscribe = watch.onUpdate(read);
    read();
    return unsubscribe;
  }, [client, query, argsKey]);

  return state;
}
