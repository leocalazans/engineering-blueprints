<script lang="ts">
  import { onMount } from 'svelte';

  import { ApiError, fetchHealth, type HealthReport } from '$lib/api.ts';

  type State =
    | { readonly kind: 'loading' }
    | { readonly kind: 'ready'; readonly report: HealthReport }
    | { readonly kind: 'error'; readonly message: string; readonly code: string; readonly requestId: string };

  const BADGE_VARIANT = {
    ok: 'success',
    degraded: 'warning',
    down: 'danger',
  } as const;

  let state = $state<State>({ kind: 'loading' });

  async function load(): Promise<void> {
    state = { kind: 'loading' };
    try {
      state = { kind: 'ready', report: await fetchHealth() };
    } catch (error: unknown) {
      state =
        error instanceof ApiError
          ? { kind: 'error', message: error.message, code: error.code, requestId: error.requestId }
          : {
              kind: 'error',
              message: error instanceof Error ? error.message : 'Erro desconhecido',
              code: 'network_error',
              requestId: '—',
            };
    }
  }

  onMount(load);
</script>

<svelte:head>
  <title>{{project_title}}</title>
</svelte:head>

<main class="shell">
  <header>
    <p class="eyebrow">{{project_title}}</p>
    <h1>Blueprint Svelte</h1>
    <p class="lede">
      SvelteKit 2 + Svelte 5 + TypeScript, com a interface no AETHER (<code>aether-ds</code>).
      Erro no envelope do kernel, health check e cliente HTTP centralizado.
    </p>
  </header>

  <aet-card elevated>
    <h2 slot="header">Status da API</h2>

    <div aria-live="polite">
      {#if state.kind === 'loading'}
        <p class="status-row">
          <aet-spinner label="Consultando o health check da API" size="sm"></aet-spinner>
          Consultando <code>/healthz</code>…
        </p>
      {:else if state.kind === 'ready'}
        <p class="status-row">
          <aet-badge variant={BADGE_VARIANT[state.report.status]} dot>
            {state.report.status}
          </aet-badge>
          {state.report.service} v{state.report.version} · uptime {state.report.uptime_s}s
        </p>
        <ul class="checks">
          {#each state.report.checks as check (check.name)}
            <li><code>{check.name}</code> — {check.status} ({check.duration_ms}ms)</li>
          {/each}
        </ul>
      {:else}
        <aet-alert variant="danger" title="API indisponível">
          <p>{state.message}</p>
          <p class="muted">
            <code>{state.code}</code> · request <code>{state.requestId}</code>
          </p>
        </aet-alert>
      {/if}
    </div>

    <div slot="footer">
      <!-- aet-button renderiza um <button> real no shadow DOM (teclado ok);
           o svelte-check não conhece o elemento, daí os ignores pontuais. -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <aet-button variant="secondary" loading={state.kind === 'loading'} onclick={load}>
        Consultar de novo
      </aet-button>
    </div>
  </aet-card>

  <footer class="muted">
    Nenhum componente monta URL ou lê credencial. Tudo passa por <code>src/lib/api.ts</code>.
  </footer>
</main>
