import { defineConfig } from 'vite';
import { contentPlugin } from 'display-engine/content/vite';
import config from './content.config.ts';

// The content plugin compiles content/ at build start and, in development, sends changed content to the page.
export default defineConfig({
  build: { target: 'es2022' },
  plugins: [contentPlugin(config)],
});
