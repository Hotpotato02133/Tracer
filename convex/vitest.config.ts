import { defineConfig } from 'vitest/config';

// Kept out of the repository root: packages without their own config would inherit it
export default defineConfig({
  test: { include: ['**/*.test.ts'] },
});
