import { useEffect, useState } from "react";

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

export function App(): React.JSX.Element {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ kind: "loading" });

    fetchHealth()
      .then((report) => {
        if (!cancelled) setState({ kind: "ready", report });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError) {
          setState({
            kind: "error",
            message: error.message,
            code: error.code,
            requestId: error.requestId,
          });
          return;
        }
        setState({
          kind: "error",
          message: error instanceof Error ? error.message : "Erro desconhecido",
          code: "network_error",
          requestId: "—",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return (
    <main className="shell">
      <header>
        <p className="eyebrow">{{ project_title }}</p>
        <h1>Blueprint React</h1>
        <p className="lede">
          Vite + React 19 + TypeScript, com a interface no AETHER (
          <code>aether-ds</code>). Erro no envelope do kernel, health check e
          cliente HTTP centralizado.
        </p>
      </header>

      <aet-card elevated>
        <h2 slot="header">Status da API</h2>

        <div aria-live="polite">
          {state.kind === "loading" && (
            <p className="status-row">
              <aet-spinner
                label="Consultando o health check da API"
                size="sm"
              />
              Consultando <code>/healthz</code>…
            </p>
          )}

          {state.kind === "ready" && (
            <>
              <p className="status-row">
                <aet-badge variant={BADGE_VARIANT[state.report.status]} dot>
                  {state.report.status}
                </aet-badge>
                {state.report.service} v{state.report.version} · uptime{" "}
                {state.report.uptime_s}s
              </p>
              <ul className="checks">
                {state.report.checks.map((check) => (
                  <li key={check.name}>
                    <code>{check.name}</code> — {check.status} (
                    {check.duration_ms}ms)
                  </li>
                ))}
              </ul>
            </>
          )}

          {state.kind === "error" && (
            <aet-alert variant="danger" title="API indisponível">
              <p>{state.message}</p>
              <p className="muted">
                <code>{state.code}</code> · request{" "}
                <code>{state.requestId}</code>
              </p>
            </aet-alert>
          )}
        </div>

        <div slot="footer">
          <aet-button
            variant="secondary"
            loading={state.kind === "loading"}
            onClick={() => setAttempt((value) => value + 1)}
          >
            Consultar de novo
          </aet-button>
        </div>
      </aet-card>

      <footer className="muted">
        Nenhum componente monta URL ou lê credencial. Tudo passa por{" "}
        <code>src/lib/api.ts</code>.
      </footer>
    </main>
  );
}
