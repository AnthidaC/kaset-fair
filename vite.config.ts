import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function normalizeDevBase(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed === '/') return '';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const cleaned = withLeading.replace(/\/+$/, '');
  return cleaned === '/' ? '' : cleaned;
}

export default defineConfig(({ command }) => {
  const devBase = normalizeDevBase(process.env.URL_BASE ?? process.env.BASE_PATH);
  const proxy: Record<string, { target: string; changeOrigin: boolean }> = {
    '/api': {
      target: 'http://localhost:3001',
      changeOrigin: true,
    },
  };
  if (devBase) {
    proxy[`${devBase}/api`] = {
      target: 'http://localhost:3001',
      changeOrigin: true,
    };
  }

  return {
    base: command === 'build' ? './' : devBase ? `${devBase}/` : '/',
    plugins: [react(), tailwindcss()],
    server: {
      host: true,
      port: 3000,
      proxy,
    },
  };
});
