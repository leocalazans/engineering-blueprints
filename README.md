# Engineering Blueprints

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Node >= 24](https://img.shields.io/badge/node-%3E%3D24-brightgreen.svg)](https://nodejs.org)
[![aether-ds on npm](https://img.shields.io/npm/v/aether-ds?label=aether-ds)](https://www.npmjs.com/package/aether-ds)
[![AETHER site](https://img.shields.io/badge/AETHER-site-6e56cf.svg)](https://aether-ten-hazel.vercel.app)
[![CI: Azure Pipelines](https://img.shields.io/badge/CI-Azure%20Pipelines-0078d4.svg)](./docs/ci.md)

Uma plataforma de padrões de engenharia — não um catálogo de templates.

Blueprints entregam **arquivos**. Uma plataforma de padrões entrega **decisões, contratos,
qualidade e previsibilidade**. Todo projeto deste repositório compartilha o mesmo _kernel_, as
mesmas convenções e o mesmo pipeline de CI — e a mesma **camada de IA**, que é família de
primeira classe aqui, não rodapé: gateway, RAG, canais, fine-tuning, eval e harness de agente,
rodando com **custo zero por padrão** (OpenRouter free, Ollama local, BYOK).

Quem adota um blueprint adota, junto, o padrão de engenharia do ecossistema.

**Landing:** [`site/`](./site) (estática, no padrão AETHER — 4 linguagens, dark/light,
EN/pt-BR; deploy Vercel pelo `vercel.json` da raiz) ·
**Design system irmão:** [AETHER](https://aether-ten-hazel.vercel.app) ·
[`aether-ds` no npm](https://www.npmjs.com/package/aether-ds)

---

## Quick start

```bash
npm install            # node >= 24
npm run verify         # typecheck + testes de todos os workspaces
npm run bp -- list     # lista templates, status, stacks e features

npm run bp -- new ../meu-saas --template react --with-ai   # IA é opt-in, nunca padrão
npm run bp -- new ../minha-api --template laravel
cd ../meu-saas && cp .env.example .env && npm install && npm run dev
```

## A camada de IA (capítulo principal)

“Chamar uma API de modelo” não é engenharia de IA. Roteamento, custo, conhecimento, canais,
comportamento, medição e agentes são problemas diferentes — por isso são módulos diferentes,
todos falando um contrato canônico e nenhum prendendo você a um provider.

| Módulo               | Resolve                                                                                                                                                                                                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/ai-sdk`    | O contrato: `CanonicalMessage`, `ChatRequest`/`ChatResponse`, eventos de streaming (`delta`, `tool_call`, `usage`, `done`, `error`) e o cliente do gateway (`chat`, `chatStream` SSE). Zero dependência de runtime                                                                   |
| `ai/gateway`         | A única porta para modelos: `POST /v1/chat` (JSON + SSE), `POST /v1/embeddings`, `GET /v1/models`, `GET /v1/usage`, health. Fallback entre providers, retry com backoff, rate limit por chave, **ledger de uso persistente**, orçamento mensal por tenant, `tool_calls` em streaming |
| `ai/rag-engine`      | Conhecimento externo recuperável: ingestão, chunking, embeddings pelo gateway, busca híbrida em memória (vetorial + lexical, RRF) e citações; pgvector é schema opcional documentado, rerank é roadmap. Conteúdo recuperado é **dado, nunca instrução**                              |
| `ai/channels`        | Webhook genérico e WhatsApp-like (formato Meta) sobre uma `CanonicalMessage`: o mesmo contrato de conversa independente de onde o usuário digitou                                                                                                                                    |
| `ai/fine-tuning-lab` | Comportamento, não conhecimento: curadoria de dataset executável (PII barrada, split sem vazamento) + receita QLoRA documentada para Colab/GPU local e serving OpenAI-compatible. Ordem de tentativa: **prompt → RAG → fine-tuning**                                                 |
| `ai/eval`            | Medição em vez de “testei na mão”: datasets dourados em JSONL, runner com checks determinísticos e por juiz, gate de score mínimo no CI                                                                                                                                              |
| `ai/harness`         | O harness de agente (capítulo abaixo)                                                                                                                                                                                                                                                |

### `ai/harness` — agentes, com engenharia

Um harness de agente com guardrails, não um `while` e esperança. O harness roda o loop do
agente sobre o gateway:

- **Loop** planejar → chamar tool → observar → refletir, com tool use de schemas tipados e
  tetos de passos/tempo/custo por execução;
- **Memória** de conversa com teto/resumo, escopada por
  tenant — nunca entre tenants);
- **Guardrails** duros: tools e modelos em allowlist, regras anti-indução, aprovação para ação
  sensível, conteúdo recuperado tratado como dado e comportamento _fail-closed_ quando modelo
  ou tool se comporta mal;
- **MCP**: servidores Model Context Protocol conectados como tools, sob a mesma allowlist e
  auditoria;
- **Evals do harness**: tarefas douradas rodando no CI — sucesso de tarefa, precisão de tool
  call e violações de guardrail medidos; regressão bloqueia o merge.

### Custo zero por padrão (gratuito, local ou BYOK)

| Modo                 | Como                                                                                                                  | Custo                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| **Tier gratuito**    | Modelos free do OpenRouter atrás do gateway, teto de orçamento ligado                                                 | US$ 0                         |
| **Totalmente local** | Ollama / vLLM na sua máquina via preset `PROVIDER_PRESET=ollama`                                                      | US$ 0                         |
| **BYOK**             | Sua chave de provider fica só no gateway; apps seguram chave de aplicação escopada, com orçamento por tenant e ledger | Preço do provider, sem markup |

```bash
cd ai/gateway && cp .env.example .env
#   OPENROUTER_API_KEY=<sua chave do tier gratuito>     # BYOK
#   …ou PROVIDER_PRESET=ollama        # Ollama, 100% local
npm run dev        # POST /v1/chat · /v1/embeddings · /v1/usage · /healthz
```

O orçamento por tenant é imposto **antes** de chamar o provider: “grátis” não vira fatura em
silêncio. Chave de provider nunca vai para o front; custo vem do `usage` do provider e é
registrado no ledger — não estimado por tabela própria.

## As seis famílias

| #   | Família            | Diretório                                     | O que resolve                                                                                                                                                     |
| --- | ------------------ | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0   | **Foundation**     | [`/standards`](./standards)                   | Convenções, qualidade, governança (o CI é o `azure-pipelines.yml` da raiz)                                                                                        |
| 1   | **Application**    | [`/templates`](./templates)                   | React, Vue, Svelte, Angular e Laravel — apps que rodam, gerados pelo `bp new`                                                                                     |
| 2   | **Architecture**   | [`/architecture`](./architecture)             | Modular monolith, hexagonal, SaaS, event-driven, serverless, microservices — decisão, custo e “quando não usar”; modular-monolith executável, demais guia honesto |
| 3   | **Infrastructure** | [`/infra`](./infra)                           | Terraform atrás de uma interface portável de módulo; AWS real, demais clouds no roadmap                                                                           |
| 4   | **Intelligence**   | [`/ai`](./ai)                                 | Gateway, RAG, canais, fine-tuning, eval e harness (capítulo acima)                                                                                                |
| 5   | **Design**         | [AETHER](https://aether-ten-hazel.vercel.app) | Design system irmão, [`aether-ds`](https://www.npmjs.com/package/aether-ds) no npm (83 componentes, 4 linguagens); consumido pelos templates e pela landing       |

## Status honesto

Legenda: `✅` funcional e testado · `🚧` código real, prova incompleta · `📐` especificado
(documento/contrato, sem código) · `💤` só a interface está definida

| Módulo                                                       | Status | Observação                                                                                                                                                 |
| ------------------------------------------------------------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/kernel`                                            | ✅     | Contratos: envelope de erro, health, env tipado, claims de auth, logger, Result. Zero dependência de runtime                                               |
| `packages/ai-sdk`                                            | ✅     | Contrato do gateway + cliente de streaming (SSE)                                                                                                           |
| `cli` (`bp new` / `bp list`)                                 | ✅     | Scaffold a partir dos templates; IA opt-in com `--with-ai`                                                                                                 |
| `templates/react` `vue` `svelte` `angular` `laravel`         | ✅     | Vue/Svelte/Angular buildam e rodam; Laravel 🚧 (assets provados, boot PHP pendente — checklist no template); AETHER em todos                               |
| `architecture/*`                                             | ✅     | Modular-monolith executável com testes de fronteira; demais padrões são guia honesto com fatia executável declarada                                        |
| `ai/gateway`                                                 | ✅     | `/v1/chat` + SSE, `/v1/embeddings`, fallback, retry com backoff, rate limit por chave, ledger persistente, orçamento por tenant, `tool_calls` em streaming |
| `ai/rag-engine` `ai/channels` `ai/fine-tuning-lab` `ai/eval` | ✅     | Pipeline e código de cada módulo; eval runner com gate por exit code (13 casos)                                                                            |
| `ai/harness`                                                 | ✅     | Loop de agente com tool use, memória, guardrails, MCP e evals do harness                                                                                   |
| `infra/modules/aws/network` + `infra/stacks/aws/dev`         | 🚧     | VPC 2 AZs, subnets, NAT, flow logs; `terraform validate` no CI, sem `apply` em conta real ainda                                                            |
| `infra` (GCP/Azure/OCI/Alibaba e demais módulos AWS)         | 💤     | Interface de módulo definida; implementação no [roadmap](./ROADMAP.md)                                                                                     |
| `site/` (landing)                                            | ✅     | Estática, AETHER via CDN, 4 linguagens, dark/light, EN/pt-BR; `vercel.json` pronto                                                                         |
| AETHER (repo irmão)                                          | ✅     | Publicado: [`aether-ds`](https://www.npmjs.com/package/aether-ds) no npm, 83 componentes, [site](https://aether-ten-hazel.vercel.app)                      |

> Regra do repositório: **um módulo só entra em `✅` com teste verde.** Stub honesto vale mais
> que scaffold quebrado — e documento que promete o que não existe é bug, corrija a promessa.
>
> CI roda em **Azure Pipelines** (1.800 min/mês, sem cartão) — `azure-pipelines.yml`.
> O GitHub Actions está desativado (`.off`) por bloqueio de billing na conta. Detalhes e como
> reativar: [`docs/ci.md`](./docs/ci.md).

## Como um blueprint se conecta ao ecossistema

```
            AETHER (design tokens, aether-ds)
                      │
  templates/* ────────┼──────── ai/*        gateway · rag · channels · harness
        │             │              │
        └──────── packages/kernel ───┘   (contratos: erro, auth, health)
                      │
              infra/* (Terraform)
                      │
              standards/ (regras comuns a todos)
```

O `kernel` é o ponto único de verdade. Um envelope de erro, um formato de health check, um
contrato de claims. Cada template implementa o **adaptador** da sua linguagem — nunca um
formato novo.

## Documentação que importa

- [Landing](./site) · [Roadmap](./ROADMAP.md) · [Changelog](./CHANGELOG.md)
- [Convenções](./standards/conventions/naming.md) · [commits](./standards/conventions/commits.md) · [git-flow](./standards/conventions/git-flow.md) · [versionamento](./standards/conventions/versioning.md)
- [Testes](./standards/quality/testing.md) · [segurança](./standards/quality/security.md) · [code review](./standards/quality/code-review.md)
- [ADRs](./docs/adr) — as decisões e, principalmente, **quando não usar** cada abordagem
- [Bundle do template × exports do AETHER](./docs/bundle-aether.md) — por que o JS passa de 500 kB e o que resolve
- [AGENTS.md](./AGENTS.md) — como agentes de IA navegam e o que não podem quebrar
- [llms.txt](./llms.txt) · [llms-full.txt](./llms-full.txt) — índice e regras completas para IAs
- [skills/engineering-blueprints](./skills/engineering-blueprints/SKILL.md) — skill para agentes usarem os blueprints
- AETHER: [site](https://aether-ten-hazel.vercel.app) · [npm `aether-ds`](https://www.npmjs.com/package/aether-ds)

## Princípios

1. **Contrato antes de código.** Se dois módulos falam, existe um schema versionado em algum lugar.
2. **Tudo é reprodutível.** `npm run verify` verde e `terraform plan` limpo, ou não entra.
3. **Stub honesto.** Não publicamos o que não roda; documentamos o que falta.
4. **AI-friendly por construção.** Estrutura previsível, comandos verificáveis, limites explícitos — e IA com custo zero por padrão.
5. **Sem lock-in de fornecedor.** OpenRouter é _um_ adaptador; Ollama/vLLM local é outro; o contrato é o mesmo.

## Licença

MIT — veja [LICENSE](./LICENSE).
