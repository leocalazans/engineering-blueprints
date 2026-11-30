import { useEffect, useState } from 'react';

import { ApiError, fetchHealth, type HealthReport } from './lib/api.ts';

type State =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly report: HealthReport }
  | { readonly kind: 'error'; readonly message: string; readonly code: string; readonly requestId: string };

export function App(): React.JSX.Element {
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;

    fetchHealth()
      .then((report) => {
        if (!cancelled) setState({ kind: 'ready', report });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError) {
          setState({
            kind: 'error',
            message: error.message,
            code: error.code,
            requestId: error.requestId,
          });
          return;
        }
        setState({
          kind: 'error',
          message: error instanceof Error ? error.message : 'Erro desconhecido',
          code: 'network_error',
          requestId: '—',
        });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="shell">
      <header>
        <p className="eyebrow">{{project_title}}</p>
        <h1>Blueprint React</h1>
        <p className="lede">
          Vite + React 19 + TypeScript. Erro no envelope do kernel, health check e cliente HTTP
          centralizado.
        </p>
      </header>

      <section className="card" aria-live="polite">
        <h2>Status da API</h2>
        {state.kind === 'loading' && <p>Consultando <code>/healthz</code>…</p>}

        {state.kind === 'ready' && (
          <>
            <p>
              <span className={`badge badge--${state.report.status}`}>{state.report.status}</span>{' '}
              {state.report.service} v{state.report.version} · uptime {state.report.uptime_s}s
            </p>
            <ul className="checks">
              {state.report.checks.map((check) => (
                <li key={check.name}>
                  <code>{check.name}</code> — {check.status} ({check.duration_ms}ms)
                </li>
              ))}
            </ul>
          </>
        )}

        {state.kind === 'error' && (
          <div className="alert" role="alert">
            <p>{state.message}</p>
            <p className="muted">
              <code>{state.code}</code> · request <code>{state.requestId}</code>
            </p>
          </div>
        )}
      </section>

      <footer className="muted">
        Nenhum componente monta URL ou lê credencial. Tudo passa por <code>src/lib/api.ts</code>.
      </footer>
    </main>
  );
}
