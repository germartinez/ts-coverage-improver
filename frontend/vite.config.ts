import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

const DEFAULT_BACKEND_URL = 'http://127.0.0.1:3000';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'BACKEND_');
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': new URL('./src', import.meta.url).pathname },
    },
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': env.BACKEND_URL || DEFAULT_BACKEND_URL },
    },
    test: {
      include: ['src/**/*.spec.ts'],
      environment: 'node',
    },
  };
});
