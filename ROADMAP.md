# Roadmap

Regra: **uma fase só fecha quando o CI dela está verde e a matriz de status do README foi atualizada.**

## Fase 1 — Fundação (atual)

- [x] Estrutura do monorepo (workspaces, tsconfig base, editorconfig)
- [x] `standards/` — convenções, qualidade, governança
- [x] ADR 0001 (monorepo + kernel) e ADR 0002 (gateway de IA agnóstico)
- [x] `packages/kernel` — erro, health, env, auth, log, result (com testes)
- [x] `packages/ai-sdk` — contrato do gateway + cliente de streaming
- [x] `cli` — `bp new` / `bp list`
- [x] `templates/react` funcional
- [ ] `templates/react` com `--with-ai` (chat streaming via gateway)
- [ ] `infra/modules/aws/network` validado com `terraform validate`

## Fase 2 — Frameworks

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

- [ ] `ai/gateway` — OpenRouter + fallback + custo por tenant + `/v1` local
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
