# Engineering Blueprints

Uma plataforma de padrões de engenharia — não um catálogo de templates.

Blueprints entregam **arquivos**. Uma plataforma de padrões entrega **decisões, contratos, qualidade e previsibilidade**.
Todo projeto deste repositório compartilha o mesmo *kernel*, as mesmas convenções e o mesmo pipeline de CI.
Quem adota um blueprint adota, junto, o padrão de engenharia do ecossistema.

---

## As seis famílias

| # | Família | Diretório | O que resolve |
|---|---------|-----------|---------------|
| 0 | **Foundation** | [`/standards`](./standards) | Convenções, qualidade, governança (documentos; o CI é o `azure-pipelines.yml` da raiz) |
| 1 | **Application** | [`/templates`](./templates) | React funcional; Vue, Svelte, Angular e Laravel são stubs especificados (📐) |
| 2 | **Architecture** | [`/architecture`](./architecture) | Modular monolith, hexagonal, event-driven, SaaS, serverless, microservices — especificações (📐), sem exemplo executável ainda |
| 3 | **Infrastructure** | [`/infra`](./infra) | AWS: módulo `network` + stack `dev`; GCP, Azure, OCI e Alibaba são 💤 (só a interface de módulo está definida, sem diretório) |
| 4 | **Intelligence** | [`/ai`](./ai) | Gateway funcional; RAG, fine-tuning, multicanal e eval são especificações (📐) |
| 5 | **Design** | [AETHER](https://aether-ten-hazel.vercel.app) | Design system irmão, publicado no npm como [`aether-ds`](https://www.npmjs.com/package/aether-ds) (83 componentes); consumido pelo template React |

## Status

Legenda: `✅` funcional e testado · `🚧` em construção · `📐` especificado (ADR + contrato, sem código) · `💤` stub documentado

| Módulo | Status | Observação |
|---|---|---|
| `packages/kernel` | ✅ | Contratos: erro, health, env, auth, log |
| `packages/ai-sdk` | ✅ | Contrato do gateway + cliente de streaming (SSE) |
| `cli` (`bp new`) | ✅ | Scaffold a partir dos templates |
| `templates/react` | ✅ | Vite + TS + envelope de erro + health + overlay `--with-ai` (streaming via gateway) + AETHER (`aether-ds`) |
| `templates/vue` `svelte` `angular` `laravel` | 📐 | Só `.blueprint.json` + README + AGENTS.md; `bp new` gera esse esqueleto documentado, **não** um app |
| `infra/modules/aws/network` + `infra/stacks/aws/dev` | 🚧 | VPC 2 AZs, subnets, NAT, flow logs; `terraform validate` no CI, sem `apply` em conta real |
| `infra` (GCP/Azure/OCI/Alibaba e demais módulos AWS) | 💤 | Só a interface de módulo está definida; os diretórios nem existem |
| `architecture/*` | 📐 | Um README por padrão (problema, decisão, custo, "quando não usar"); sem exemplo executável e sem ADR por padrão — os ADRs existentes são os 3 de [`docs/adr`](./docs/adr) |
| `ai/gateway` | ✅ | `/v1/chat` + SSE, fallback, orçamento por tenant, usage |
| `ai/rag-engine` `ai/channels` `ai/eval` `ai/fine-tuning-lab` | 📐 | Só README com pipeline/contrato (eval tem ainda um `datasets/example.jsonl` de exemplo); nenhum código |
| AETHER (repo irmão) | ✅ | Publicado: [`aether-ds`](https://www.npmjs.com/package/aether-ds) no npm, 83 componentes, [site](https://aether-ten-hazel.vercel.app) |

> Regra do repositório: **um módulo só entra em `✅` com teste verde.** Stub honesto vale mais que scaffold quebrado.
>
> CI roda em **Azure Pipelines** (1.800 min/mês, sem cartão) — `azure-pipelines.yml`.
> O GitHub Actions está desativado (`.off`) por bloqueio de billing na conta. Detalhes e
> como reativar: [`docs/ci.md`](./docs/ci.md).

## Quick start

```bash
npm install            # node >= 24
npm test               # roda todos os workspaces (node:test, sem framework)
npm run typecheck
npm run bp -- list     # lista templates e features

npm run bp -- new ../meu-saas --template react --with-ai
```

## Como um blueprint se conecta ao ecossistema

```
            AETHER (design tokens)
                      │
  templates/* ────────┼──────── ai/*        (gateway, rag, channels)
        │             │              │
        └──────── packages/kernel ───┘   (contratos: erro, auth, health)
                      │
              infra/* (Terraform)
                      │
              standards/ (regras comuns a todos)
```

O `kernel` é o ponto único de verdade. Um envelope de erro, um formato de health check,
um contrato de claims. Cada template implementa o **adaptador** da sua linguagem — nunca um
formato novo.

## Documentação que importa

- [Convenções](./standards/conventions/naming.md) · [commits](./standards/conventions/commits.md) · [git-flow](./standards/conventions/git-flow.md) · [versionamento](./standards/conventions/versioning.md)
- [Testes](./standards/quality/testing.md) · [segurança](./standards/quality/security.md) · [code review](./standards/quality/code-review.md)
- [ADRs](./docs/adr) — as decisões e, principalmente, **quando não usar** cada abordagem
- [Roadmap](./ROADMAP.md)
- [AGENTS.md](./AGENTS.md) — como agentes de IA navegam e o que não podem quebrar
- [llms.txt](./llms.txt) · [llms-full.txt](./llms-full.txt) — índice e regras completas para IAs
- [skills/engineering-blueprints](./skills/engineering-blueprints/SKILL.md) — skill para agentes usarem os blueprints
- AETHER: [site](https://aether-ten-hazel.vercel.app) · [npm `aether-ds`](https://www.npmjs.com/package/aether-ds)

## Princípios

1. **Contrato antes de código.** Se dois módulos falam, existe um schema versionado em algum lugar.
2. **Tudo é reprodutível.** `npm test` verde e `terraform plan` limpo, ou não entra.
3. **Stub honesto.** Não publicamos o que não roda; documentamos o que falta.
4. **AI-friendly por construção.** Estrutura previsível, comandos verificáveis, limites explícitos.
5. **Sem lock-in de fornecedor.** OpenRouter é *um* adaptador; vLLM local é outro; o contrato é o mesmo.

## Licença

MIT — veja [LICENSE](./LICENSE).
