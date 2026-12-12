import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['tests/**/*.spec.ts'],
    testTimeout: 15000,
    coverage: {
      provider: 'v8',
      thresholds: { lines: 95, functions: 95, branches: 95, statements: 95 },
      include: ['lib/**/*.ts'],
      reporter: ['text', 'json-summary'],
    },
  },
});
