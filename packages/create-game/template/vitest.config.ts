import { defineConfig } from 'vitest/config';

// Tests run in Node with no browser: the game's rules, played with the commands the page sends.
export default defineConfig({
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
