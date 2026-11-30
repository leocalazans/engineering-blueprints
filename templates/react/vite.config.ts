import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // Prefixo só de variável de build: evita expor `VITE_*` do navegador no config.
  const env = loadEnv(mode, '.', 'API_PROXY_');

  return {
    plugins: [react()],
    server: {
      port: 5173,
      // Proxy para a API local: o front nunca conhece credencial de backend.
      proxy: {
        '/api': {
          target: env.API_PROXY_TARGET ?? 'http://localhost:3000',
          changeOrigin: true,
        },
      },
    },
  };
});
