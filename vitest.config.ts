import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'src/shared'),
      '@server': path.resolve(__dirname, 'src/server'),
      '@client': path.resolve(__dirname, 'src/client'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Hermetic AI: a BEDROCK_PROXY_* or GEMINI_API_KEY exported in the shell must never make the
    // suite call a real (billed) model. Tests that need a model mock IAiProvider / aiRouter.
    env: { AI_PROVIDER: 'fallback' },
  },
});
