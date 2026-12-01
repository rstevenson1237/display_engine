import { defineConfig } from 'vite';

// main.ts awaits at the top level, which needs ES2022. Every browser the engine targets supports it.
export default defineConfig({
  build: { target: 'es2022', chunkSizeWarningLimit: 1024 },
});
