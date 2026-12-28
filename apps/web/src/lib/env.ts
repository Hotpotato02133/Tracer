export interface WebEnv {
  supabaseUrl: string | undefined;
  supabaseAnonKey: string | undefined;
  clerkPublishableKey: string | undefined;
}

export const webEnv: WebEnv = {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL || undefined,
  supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY || undefined,
  clerkPublishableKey: import.meta.env.VITE_CLERK_PUBLISHABLE_KEY || undefined,
};

export const hasSupabaseConfig = Boolean(webEnv.supabaseUrl && webEnv.supabaseAnonKey);
export const hasClerkConfig = Boolean(
  webEnv.clerkPublishableKey && !webEnv.clerkPublishableKey.includes('pk_test_...'),
);
