import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // .env lives at the repository root; only VITE_* variables are exposed to the browser
  envDir: '../..',
  server: {
    port: 5173,
  },
});
