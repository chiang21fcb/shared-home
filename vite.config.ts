import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// Base path supports both local dev ('/'), custom domain ('/'), and GitHub Pages ('/shared-home/')
const base = process.env.VITE_BASE_PATH || './';

export default defineConfig({
  base,
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    watch: {
      ignored: ['**/work/**', '**/.venv/**', '**/.tools/**', '**/previews/**'],
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          state: ['zustand', 'idb', 'suncalc'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
});
