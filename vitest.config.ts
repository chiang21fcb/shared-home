import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // Tests always run with the isolated empty envDir and OFFLINE_APP_ prefix, matching test:local.
  envDir: path.resolve(__dirname, 'config/offline-env'),
  envPrefix: 'OFFLINE_APP_',
  define: {
    __OFFLINE_APP__: JSON.stringify(mode === 'offline' || mode === 'test'),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx'],
  },
}));
