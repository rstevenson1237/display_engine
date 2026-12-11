import { defineConfig } from 'vite';
import { contentPlugin } from 'display-engine/content/vite';
import config from './content.config.ts';

// The content plugin compiles content/ at build start and, in development, sends changed content to the page.
// BASE_PATH is set by the Pages workflow, which serves the game under /<repo>/.
export default defineConfig({
  base: process.env['BASE_PATH'] ?? '/',
  build: { target: 'es2022', chunkSizeWarningLimit: 4096 },
  plugins: [contentPlugin(config)],
});
