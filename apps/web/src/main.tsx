import { ClerkProvider } from '@clerk/clerk-react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import './index.css';
import { ClerkConvexProvider } from './lib/ConvexAuthProvider';
import { hasClerkConfig, webEnv } from './lib/env';

const appTree = (
  <BrowserRouter>
    <App />
  </BrowserRouter>
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {hasClerkConfig && webEnv.clerkPublishableKey ? (
      <ClerkProvider publishableKey={webEnv.clerkPublishableKey}>
        <ClerkConvexProvider>{appTree}</ClerkConvexProvider>
      </ClerkProvider>
    ) : (
      appTree
    )}
  </StrictMode>,
);
