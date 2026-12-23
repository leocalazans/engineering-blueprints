import { defineConfig, loadEnv } from "vite";
import vue from "@vitejs/plugin-vue";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "API_PROXY_");

  return {
    plugins: [
      vue({
        template: {
          compilerOptions: {
            // Elementos do AETHER são Web Components, não componentes Vue.
            isCustomElement: (tag) => tag.startsWith("aet-"),
          },
        },
      }),
    ],
    server: {
      port: 5173,
      proxy: {
        "/api": {
          target: env.API_PROXY_TARGET ?? "http://localhost:3000",
          changeOrigin: true,
        },
      },
    },
  };
});
