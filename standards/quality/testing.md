# Testes

Padrão do ecossistema: **`node:test`** + `node:assert/strict`. Sem Jest, sem Vitest nos pacotes
e no CLI. Templates de front podem usar o runner da própria stack (Vitest/Playwright), declarado no
`README.md` do template.

## Pirâmide (e o que testar em cada nível)

| Nível      | O que cobre                                    | Onde                          |
| ---------- | ---------------------------------------------- | ----------------------------- |
| Unitário   | função pura, contrato, validação, envelope     | `*.test.ts` ao lado do código |
| Integração | módulo + banco/fila reais (ou container)       | `test/integration/`           |
| Contrato   | schema do envelope, claims, `CanonicalMessage` | `packages/*/test/contract`    |
| E2E        | fluxo do usuário                               | no template, Playwright       |
| Eval (IA)  | qualidade de resposta com dataset dourado      | `ai/eval/datasets/*.jsonl`    |

## Regras

1. Todo bug corrigido entra com teste que falha antes e passa depois.
2. Teste não depende de ordem nem de relógio real: injete `now()`.
3. Nada de `sleep`. Se precisa esperar, use `AbortSignal.timeout` ou fake timers.
4. Um `describe` por comportamento; nome do teste descreve o **resultado esperado**:

```ts
test('env: agrega todos os erros em vez de parar no primeiro', () => { ... });
```

5. Cobertura não é meta. **Contrato coberto é meta.** 100% de linha em `kernel` e `ai-sdk` é
   exigência razoável; em template, não.

## Comandos

```bash
npm test                    # raiz: roda todos os workspaces
cd packages/kernel && node --test
node --test --test-name-pattern="env" test/env.test.ts
```

## O que nunca é aceito

- Teste comentado ou `test.skip` sem issue vinculada.
- Snapshot gigante como única asserção.
- Teste que só verifica `toBeTruthy()` em objeto de contrato.
- Mock de módulo interno do próprio pacote (mocke a borda: HTTP, banco, relógio).
