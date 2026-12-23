import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// Config do overlay --with-ai: igual à base, mais o proxy do AI Gateway.
// Sem a regra `/api/ai`, o cliente (src/lib/ai.ts) cairia no proxy `/api`
// da API e nunca chegaria ao gateway.
export default defineConfig(({ mode }) => {
  // Prefixo só de variável de build: evita expor `VITE_*` do navegador no config.
  const env = loadEnv(mode, ".", "API_PROXY_");

  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        // /api/ai/v1/chat -> <gateway>/v1/chat (porta padrão do gateway: 8080).
        // Precisa vir antes de `/api`: a primeira regra que casa vence.
        "/api/ai": {
          target: env.API_PROXY_AI_TARGET ?? "http://localhost:8080",
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/ai/, ""),
        },
        // Proxy para a API local: o front nunca conhece credencial de backend.
        "/api": {
          target: env.API_PROXY_TARGET ?? "http://localhost:3000",
          changeOrigin: true,
        },
      },
    },
  };
});
