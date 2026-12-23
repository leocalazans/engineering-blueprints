# Versionamento

**SemVer 2.0.0** por pacote/módulo, com tags `vX.Y.Z` no monorepo (sem npm publish por enquanto).

## O que é "público" (e portanto versionado)

| Artefato                                  | É contrato público?         |
| ----------------------------------------- | --------------------------- |
| Envelope de erro (`kernel/errors`)        | **Sim** — quebra = major    |
| Claims de auth                            | **Sim** — quebra = major    |
| `CanonicalMessage` (ai/channels)          | **Sim** — quebra = major    |
| Contrato do gateway (`ai-sdk`)            | **Sim** — quebra = major    |
| Formato do health report                  | Sim (quem monitora consome) |
| `.blueprint.json` (manifesto do template) | Sim (o CLI lê)              |
| Estrutura interna de `src/`               | Não — refactor livre        |

## Regras

- `major`: mudança que exige ação de quem consome (rename de campo, remoção, semântica nova).
- `minor`: campo opcional novo, endpoint novo, feature opt-in (`--with-ai`).
- `patch`: correção, doc, performance.
- Antes de 1.0.0, `minor` pode quebrar — mas o CHANGELOG **precisa** dizer o quê.

## Depreciação (mínimo 1 minor antes de remover)

```ts
/** @deprecated desde 0.4.0 — use `subject`. Remoção em 1.0.0. */
export type user_id = string;
```

## CHANGELOG

`Keep a Changelog`, gerado a partir dos commits convencionais. Seções:
`Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, `Security`.

## Tags e releases

- `v0.1.0` — estrutura + kernel
- `v0.2.0` — ai-sdk + gateway funcional
- `v0.3.0` — templates vue/svelte/laravel
- `v1.0.0` — contratos congelados + docs site

Cada tag aponta para um commit com CI verde e `verify` executado.
