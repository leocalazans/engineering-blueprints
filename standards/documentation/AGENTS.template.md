<!--
Template de AGENTS.md para um módulo/template.
O objetivo é que um agente consiga trabalhar sem quebrar contrato e sem adivinhar comandos.
-->

# AGENTS.md — <nome-do-módulo>

## Contexto em 5 linhas

O que este módulo faz, de quem depende, o que ele **não** é.

## Comandos

```bash
npm install
npm run verify     # typecheck + testes — obrigatório antes de concluir
npm run dev
```

## Invariantes

1. Contratos vêm de `@blueprints/kernel`; não redefina envelope de erro nem claims.
2. <regra específica do módulo>
3. <borda de integração que não pode ser trocada sem ADR>

## Mapa de arquivos

| Caminho | Responsabilidade |
| ------- | ---------------- |
| `src/`  | …                |
| `test/` | …                |

## Fluxo esperado de uma mudança

1. Leia o ADR relevante em `../../docs/adr`.
2. Escreva o teste que falha.
3. Implemente.
4. `npm run verify`.
5. Atualize o status no `README.md` se mudou de nível.

## Proibido

- Editar contrato público sem ADR.
- Adicionar dependência de runtime em `kernel`/`ai-sdk`.
- Marcar `✅` sem teste verde.
- Deixar `TODO` sem `issue:` no comentário.

## Como pedir ajuda

Se faltar informação, pare e pergunte em vez de inventar API. Liste o que assumiu.
