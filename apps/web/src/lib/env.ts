export interface WebEnv {
  convexUrl: string | undefined;
  clerkPublishableKey: string | undefined;
}

export const webEnv: WebEnv = {
  convexUrl: import.meta.env.VITE_CONVEX_URL || undefined,
  clerkPublishableKey: import.meta.env.VITE_CLERK_PUBLISHABLE_KEY || undefined,
};

export const hasConvexConfig = Boolean(webEnv.convexUrl);
export const hasClerkConfig = Boolean(
  webEnv.clerkPublishableKey && !webEnv.clerkPublishableKey.includes('pk_test_...'),
);
