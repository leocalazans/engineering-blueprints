<!--
Template de README para qualquer módulo deste monorepo.
Copie, apague os comentários e preencha. Não deixe seção vazia: remova-a.
-->

# <nome-do-módulo>

> Uma frase: o que é e para quem.

|             |                                                |
| ----------- | ---------------------------------------------- |
| **Família** | template / architecture / infra / ai / package |
| **Nível**   | core / template / reference / iac / stub       |
| **Status**  | ✅ / 🚧 / 📐 / 💤                              |
| **Stack**   | ex.: Vite 6, React 19, TypeScript 5.8          |
| **Node**    | >= 24                                          |

## Problema que resolve

2–4 linhas. Qual dor existe sem este módulo.

## Como usar

```bash
# caminho mais curto possível até algo rodando
```

## O que vem pronto

- [ ] Auth (claims do kernel)
- [ ] Envelope de erro único
- [ ] `GET /healthz` e `GET /readyz`
- [ ] Log estruturado com `request_id`
- [ ] Testes (`node --test` / runner da stack)
- [ ] Docker + compose de desenvolvimento
- [ ] CI (reaproveita `azure-pipelines.yml`)

## Arquitetura

```mermaid
flowchart LR
  A[cliente] --> B[app] --> C[(banco)]
```

Decisões relevantes: link para o ADR.

## Configuração

| Variável | Obrigatória | Default | Descrição  |
| -------- | ----------- | ------- | ---------- |
| `PORT`   | não         | `3000`  | porta HTTP |

Segredos nunca entram aqui — só em `.env.example`.

## Contratos consumidos

- `@blueprints/kernel` — erro, health, env, auth
- `@blueprints/ai-sdk` — quando `--with-ai`

## Verificação

```bash
npm run verify
```

## Limitações conhecidas

Seja honesto. Um "não faz X" explícito economiza o tempo de quem adota.

## Quando NÃO usar

O parágrafo mais valioso do README.
