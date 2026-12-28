import { ClerkProvider } from '@clerk/clerk-react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import './index.css';
import { hasClerkConfig, webEnv } from './lib/env';
import { ClerkSupabaseProvider, PublicSupabaseProvider } from './lib/SupabaseAuthProvider';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

const appTree = (
  <QueryClientProvider client={queryClient}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </QueryClientProvider>
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {hasClerkConfig && webEnv.clerkPublishableKey ? (
      <ClerkProvider publishableKey={webEnv.clerkPublishableKey}>
        <ClerkSupabaseProvider>{appTree}</ClerkSupabaseProvider>
      </ClerkProvider>
    ) : (
      <PublicSupabaseProvider>{appTree}</PublicSupabaseProvider>
    )}
  </StrictMode>,
);
