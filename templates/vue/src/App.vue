<script setup lang="ts">
import { onMounted, ref } from "vue";

import { ApiError, fetchHealth, type HealthReport } from "./lib/api.ts";

type State =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly report: HealthReport }
  | {
      readonly kind: "error";
      readonly message: string;
      readonly code: string;
      readonly requestId: string;
    };

const BADGE_VARIANT = {
  ok: "success",
  degraded: "warning",
  down: "danger",
} as const;

const state = ref<State>({ kind: "loading" });

async function load(): Promise<void> {
  state.value = { kind: "loading" };
  try {
    state.value = { kind: "ready", report: await fetchHealth() };
  } catch (error: unknown) {
    state.value =
      error instanceof ApiError
        ? {
            kind: "error",
            message: error.message,
            code: error.code,
            requestId: error.requestId,
          }
        : {
            kind: "error",
            message:
              error instanceof Error ? error.message : "Erro desconhecido",
            code: "network_error",
            requestId: "—",
          };
  }
}

onMounted(load);
</script>

<template>
  <main class="shell">
    <header>
      <p class="eyebrow">{{ project_title }}</p>
      <h1>Blueprint Vue</h1>
      <p class="lede">
        Vite + Vue 3 + TypeScript, com a interface no AETHER
        (<code>aether-ds</code>). Erro no envelope do kernel, health check e
        cliente HTTP centralizado.
      </p>
    </header>

    <aet-card elevated>
      <h2 slot="header">Status da API</h2>

      <div aria-live="polite">
        <p v-if="state.kind === 'loading'" class="status-row">
          <aet-spinner label="Consultando o health check da API" size="sm" />
          Consultando <code>/healthz</code>…
        </p>

        <template v-else-if="state.kind === 'ready'">
          <p class="status-row">
            <aet-badge :variant="BADGE_VARIANT[state.report.status]" dot>
              {{ state.report.status }}
            </aet-badge>
            {{ state.report.service }} v{{ state.report.version }} · uptime
            {{ state.report.uptime_s }}s
          </p>
          <ul class="checks">
            <li v-for="check in state.report.checks" :key="check.name">
              <code>{{ check.name }}</code> — {{ check.status }} ({{
                check.duration_ms
              }}ms)
            </li>
          </ul>
        </template>

        <aet-alert v-else variant="danger" title="API indisponível">
          <p>{{ state.message }}</p>
          <p class="muted">
            <code>{{ state.code }}</code> · request
            <code>{{ state.requestId }}</code>
          </p>
        </aet-alert>
      </div>

      <div slot="footer">
        <aet-button
          variant="secondary"
          :loading="state.kind === 'loading'"
          @click="load"
        >
          Consultar de novo
        </aet-button>
      </div>
    </aet-card>

    <footer class="muted">
      Nenhum componente monta URL ou lê credencial. Tudo passa por
      <code>src/lib/api.ts</code>.
    </footer>
  </main>
</template>
