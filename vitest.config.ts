import { defineConfig } from 'vitest/config';

// Unit and simulation tests run in Node with no browser. Browser checks are Playwright's, under tests/accept.
export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'examples/*/src/**/*.test.ts', 'tools/**/*.test.ts'],
    environment: 'node',
  },
});
