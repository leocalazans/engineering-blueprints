@extends('layouts.app')

@section('content')
  <main class="shell">
    <header>
      <p class="eyebrow">{{ config('app.name') }}</p>
      <h1>Blueprint Laravel</h1>
      <p class="lede">
        Laravel 12 + Blade, com a interface no AETHER (<code>aether-ds</code>) via Vite.
        Erro no envelope do kernel e health check em <code>/api/healthz</code>.
      </p>
    </header>

    <aet-card elevated>
      <h2 slot="header">Status da API</h2>

      <div aria-live="polite" id="health">
        <p class="status-row">
          <aet-spinner label="Consultando o health check da API" size="sm"></aet-spinner>
          Consultando <code>/api/healthz</code>…
        </p>
      </div>

      <div slot="footer">
        <aet-button variant="secondary" id="health-retry">Consultar de novo</aet-button>
      </div>
    </aet-card>

    <footer class="muted">
      A página é Blade; o estado do health é atualizado por <code>resources/js/app.js</code>,
      único ponto de <code>fetch</code> do front.
    </footer>
  </main>
@endsection
