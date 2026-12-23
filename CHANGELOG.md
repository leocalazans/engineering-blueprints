# Changelog

Todas as mudanças relevantes deste repositório são registradas aqui, no formato
[Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/), com versionamento
[SemVer](https://semver.org/lang/pt-BR/) (ver
[`standards/conventions/versioning.md`](./standards/conventions/versioning.md): antes de
1.0.0, `minor` pode quebrar — e este arquivo precisa dizer o quê).

## [Unreleased]

### Added

- **Landing page** estática em `site/`, no padrão da landing do AETHER: consome
  `aether-ds@1.6.0` via CDN, seletor das 4 linguagens (Glass/Fun/MDL/Minimal), dark/light e
  i18n EN (default) + pt-BR. Capítulo de IA em destaque e tabela de status honesta.
  `vercel.json` na raiz publica só `site/`, sem build.
- **Camada de IA completa**: `ai/rag-engine`, `ai/channels`, `ai/fine-tuning-lab` e `ai/eval`
  saem de especificação (📐) para código testado; novo módulo **`ai/harness`** — loop de
  agente com tool use, memória, guardrails, suporte a MCP e evals do harness. Caminho de uso
  gratuito/local (OpenRouter free, Ollama) e BYOK documentado como padrão de custo zero.
- **Gateway endurecido**: ledger de uso persistente, rate limit por chave, retry com backoff,
  `POST /v1/embeddings` e `tool_calls` em streaming.
- **Templates reais**: `templates/vue`, `templates/svelte`, `templates/angular` e
  `templates/laravel` deixam de ser stubs — apps que buildam e rodam, com envelope do kernel,
  health, env tipado e testes.
- **Arquiteturas executáveis**: modular-monolith que roda + testes de fronteira; demais padrões como guia honesto em
  `architecture/*` (modular monolith, hexagonal, SaaS multi-tenant, event-driven, serverless,
  microservices).
- `docs/bundle-aether.md`: diagnóstico do bundle do template React (~800 kB de JS com
  `aether-ds@1.6.0`) — a causa são os exports do pacote, e a correção proposta é export por
  componente no repo AETHER.
- Este `CHANGELOG.md`.

### Changed

- README raiz reescrito como vitrine: badges, quickstart, **capítulo de IA em destaque**
  (incl. `ai/harness` e custo zero/BYOK), tabela honesta do que existe (real/provado vs
  roadmap) e links do AETHER.
- `ROADMAP.md` atualizado para o estado real: Fases 2, 3 e 5 fechadas; Fase 4 (cloud) e
  Fase 6 (cartão de visita) abertas com o que falta, sem inflar.
- `llms.txt`, `llms-full.txt` e `skills/engineering-blueprints/SKILL.md` sincronizados com o
  novo estado (IA como capítulo, harness, templates e arquiteturas reais).
- Formatação Prettier aplicada fora de `templates/`, `ai/` e do gateway (áreas em edição
  paralela nesta rodada); ver o commit de formatação para o escopo exato.

### Fixed

- Promessas desatualizadas de status (templates/arquiteturas/IA como 📐) corrigidas em todos
  os documentos de vitrine — status divergente entre arquivos é bug neste repo.

## [0.1.0] - 2026-12-23

### Added

- Fundação do ecossistema: `packages/kernel` (erro, health, env, auth, log, Result),
  `packages/ai-sdk` (contrato + cliente SSE), `cli` (`bp list` / `bp new`),
  `templates/react` consumindo `aether-ds` com overlay `--with-ai`, `ai/gateway` funcional
  (`/v1/chat` + SSE, fallback, orçamento por tenant, usage), `standards/`, ADRs 0001/0002/0003
  e 0005, infra AWS `network` + stack `dev`, camada para IAs (`llms.txt`, `llms-full.txt`,
  skill) e CI em Azure Pipelines (GitHub Actions desativado por billing — `docs/ci.md`).
