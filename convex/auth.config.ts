import type { AuthConfig } from 'convex/server';

export default {
  providers: [
    {
      // Set with `npx convex env set CLERK_JWT_ISSUER_DOMAIN ...`; deploys fail without it
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: 'convex',
    },
  ],
} satisfies AuthConfig;
