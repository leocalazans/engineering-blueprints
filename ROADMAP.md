# Roadmap

Regra: **uma fase só fecha quando o CI dela está verde e a matriz de status do README foi
atualizada.** Status por módulo: [README](./README.md#status-honesto). Histórico:
[CHANGELOG](./CHANGELOG.md).

## Fase 1 — Fundação ✅

- [x] Estrutura do monorepo (workspaces, tsconfig base, editorconfig)
- [x] `standards/` — convenções, qualidade, governança
- [x] ADR 0001 (monorepo + kernel), ADR 0002 (gateway de IA agnóstico), ADR 0003 (mensagem
      canônica multicanal) e ADR 0005 (adições aditivas ao contrato do kernel)
- [x] AETHER (design system irmão) publicado — npm `aether-ds`, 83 componentes,
      https://aether-ten-hazel.vercel.app — e consumido pelos templates e pela landing
- [x] Camada para IAs: `llms.txt`, `llms-full.txt` e `skills/engineering-blueprints/SKILL.md`
- [x] `packages/kernel` — erro, health, env, auth, log, result (com testes)
- [x] `packages/ai-sdk` — contrato do gateway + cliente de streaming
- [x] `cli` — `bp new` / `bp list`
- [x] `infra/modules/aws/network` validado com `terraform validate` (job `infra` do CI)
- [ ] `infra/modules/aws/network` aplicado uma vez em conta real (dev) e destruído — prova além
      do `validate`; é o que tira a infra AWS de 🚧

## Fase 2 — Frameworks ✅

- [x] `templates/react` (Vite + React 19 + TS + AETHER) com overlay `--with-ai`
- [x] `templates/vue` (Vue 3 + Pinia + Vite)
- [x] `templates/svelte` (SvelteKit)
- [x] `templates/laravel` (Laravel 12 + Pest + PostgreSQL)
- [x] `templates/angular` (Angular 20 + signals)

Cada um entrega: auth, env, erro no envelope do kernel, health, log estruturado, teste,
Docker, CI. IA continua opt-in (`--with-ai`), nunca padrão.

- [ ] Gerador com `--features auth,ai,obs` (composição de features além do overlay de IA)

## Fase 3 — Arquiteturas (documento + exemplo executável) ✅

- [x] `modular-monolith` (o default recomendado)
- [x] `hexagonal`
- [x] `saas-multitenant` (isolamento por schema + RBAC + limites por plano)
- [x] `event-driven` (outbox, idempotência, DLQ)
- [x] `serverless`
- [x] `microservices`

Cada padrão: problema, decisão, custo aceito, “quando não usar”, exemplo executável e teste
de fronteira.

## Fase 4 — Cloud 🚧

- [x] AWS `network` + stack `dev` (validado no CI; `apply` real pendente — Fase 1)
- [ ] AWS `foundation` + `application` (VPC, IAM, RDS, S3, ECS)
- [ ] GCP (VPC, Cloud Run, Cloud SQL, GCS)
- [ ] Azure (VNet, Container Apps, Azure SQL, Blob)
- [ ] OCI (VCN, OKE, Autonomous DB, Object Storage)
- [ ] Alibaba (VPC, ACK, RDS, OSS)

Cada cloud expõe **a mesma interface de módulo** (`network`, `database`, `object_storage`,
`container_runtime`) para que os stacks sejam portáveis. Até lá, GCP/Azure/OCI/Alibaba são 💤:
interface definida, sem código — e o README diz isso.

## Fase 5 — Inteligência ✅

Custo zero por padrão em toda a fase: OpenRouter free, Ollama/vLLM local ou BYOK, sempre
atrás do gateway com orçamento por tenant.

- [x] `packages/ai-sdk` — `CanonicalMessage`, contrato de chat, cliente SSE
- [x] `ai/gateway` — `/v1/chat` + SSE, `/v1/embeddings`, `/v1/models`, `/v1/usage`, fallback
      entre providers OpenAI-compatible, retry com backoff, rate limit por chave, ledger de
      uso persistente, orçamento por tenant, `tool_calls` em streaming
- [x] `ai/rag-engine` — busca híbrida em memória + citações (pgvector opcional documentado; rerank roadmap)
- [x] `ai/channels` — `CanonicalMessage` + webhook/WhatsApp-like (Telegram roadmap)
- [x] `ai/fine-tuning-lab` — dataset executável + receita QLoRA documentada → endpoint OpenAI-compatible
- [x] `ai/eval` — dataset dourado em JSONL, runner e gate de score no CI
- [x] `ai/harness` — loop de agente com tool use, memória, guardrails, suporte a MCP e evals
      do harness

## Fase 6 — Cartão de visita 🚧

- [x] Landing page estática em `site/` (padrão AETHER: 4 linguagens, dark/light, EN/pt-BR)
      com `vercel.json` pronto para deploy
- [x] README com capítulo de IA em destaque, badges e tabela honesta; `CHANGELOG.md`
- [ ] Publicar a landing (importar o repo na Vercel) e apontar o domínio
- [ ] `bp new` com `--arch` e `--cloud`
- [ ] Site de documentação gerado a partir dos READMEs (a landing é a vitrine; docs navegáveis
      são o passo seguinte)
- [ ] Bundle do template: exports por componente no `aether-ds` para o JS cair de ~800 kB
      (diagnóstico em [`docs/bundle-aether.md`](./docs/bundle-aether.md); a correção é no
      repo AETHER)
- [ ] RELEASE 1.0.0 com SemVer, changelog e contratos congelados

## Fora de escopo (por enquanto)

Implementação completa de NVIDIA/IBM clouds, data engineering, mobile nativo.
Se aparecer demanda, entra como `💤` documentado — nunca como scaffold quebrado.
