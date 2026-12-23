# Roadmap

Regra: **uma fase só fecha quando o CI dela está verde e a matriz de status do README foi atualizada.**

## Fase 1 — Fundação (fechada, exceto o que está aberto abaixo)

- [x] Estrutura do monorepo (workspaces, tsconfig base, editorconfig)
- [x] `standards/` — convenções, qualidade, governança
- [x] ADR 0001 (monorepo + kernel), ADR 0002 (gateway de IA agnóstico) e ADR 0003 (mensagem canônica multicanal)
- [x] AETHER (design system irmão) publicado — npm `aether-ds`, 83 componentes, https://aether-ten-hazel.vercel.app — e consumido pelo template React
- [x] Camada para IAs: `llms.txt`, `llms-full.txt` e `skills/engineering-blueprints/SKILL.md`
- [x] `packages/kernel` — erro, health, env, auth, log, result (com testes)
- [x] `packages/ai-sdk` — contrato do gateway + cliente de streaming
- [x] `cli` — `bp new` / `bp list`
- [x] `templates/react` funcional
- [x] `templates/react` com `--with-ai` (overlay com cliente de streaming via gateway)
- [x] `infra/modules/aws/network` validado com `terraform validate` (job `infra` do CI; nenhum `apply` em conta real ainda)
- [ ] `infra/modules/aws/network` aplicado uma vez em conta real (dev) e destruído — prova além do `validate`

## Fase 2 — Frameworks

Hoje os quatro são stubs honestos (📐): só `.blueprint.json` + README + AGENTS.md com as
decisões tomadas e o checklist do que falta. `bp new` gera esse esqueleto, não um app.

Ordem por custo/benefício (não por popularidade):

- [ ] `templates/vue` (Vue 3 + Pinia + Vite)
- [ ] `templates/svelte` (SvelteKit)
- [ ] `templates/laravel` (Laravel 12 + Pest + PostgreSQL)
- [ ] `templates/angular` (Angular 20 + signals)

Cada um entrega: auth, env, erro no envelope, health, log estruturado, teste, Docker, CI.
Depois disso o gerador ganha `--features auth,ai,obs`.

## Fase 3 — Arquiteturas (documento + exemplo executável)

- [ ] `modular-monolith` (prioridade máxima — é o default recomendado)
- [ ] `hexagonal`
- [ ] `saas-multitenant` (isolamento por schema + RBAC + limites por plano)
- [ ] `event-driven` (outbox, idempotência, DLQ)
- [ ] `serverless`
- [ ] `microservices` (por último — só depois que o monólito modular doer de verdade)

## Fase 4 — Cloud

- [ ] AWS `foundation` + `application` (VPC, IAM, RDS, S3, ECS)
- [ ] GCP (VPC, Cloud Run, Cloud SQL, GCS)
- [ ] Azure (VNet, Container Apps, Azure SQL, Blob)
- [ ] OCI (VCN, OKE, Autonomous DB, Object Storage)
- [ ] Alibaba (VPC, ACK, RDS, OSS)

Cada cloud expõe **a mesma interface de módulo** (`network`, `database`, `object_storage`,
`container_runtime`) para que os stacks sejam portáveis.

## Fase 5 — Inteligência

- [x] `ai/gateway` — OpenRouter + fallback + custo por tenant + `/v1` local (`/v1/chat` + SSE, `/v1/models`, `/v1/usage`, health; provider OpenAI-compatible cobre OpenRouter e vLLM/Ollama local)
- [ ] `ai/gateway` endurecido: ledger persistente (hoje em memória), rate limit por chave, `/v1/embeddings`, retry com backoff no mesmo provider, `tool_calls` em streaming
- [ ] `ai/rag-engine` — pgvector + hybrid search + rerank + eval
- [ ] `ai/channels` — `CanonicalMessage` + WhatsApp/Telegram/Web
- [ ] `ai/fine-tuning-lab` — LoRA/QLoRA → vLLM → endpoint OpenAI-compatible no gateway
- [ ] `ai/eval` — dataset dourado em JSONL rodando no CI

## Fase 6 — Cartão de visita

- [ ] `bp new` com `--arch` e `--cloud`
- [ ] Site de documentação (Astro) gerado a partir dos READMEs
- [ ] RELEASE 1.0.0 com SemVer e changelog

## Fora de escopo (por enquanto)

Implementação completa de NVIDIA/IBM clouds, data engineering, mobile nativo.
Se aparecer demanda, entra como `💤` documentado — nunca como scaffold quebrado.
