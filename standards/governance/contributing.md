# Contributing

## Antes de abrir PR

```bash
npm install
npm run verify
```

## O que aceitamos

- Correção de bug com teste.
- Novo módulo que **já roda** (mesmo que mínimo) com README honesto.
- Melhoria de documentação que remove ambiguidade.
- Template de nova stack seguindo o `.blueprint.json` existente.

## O que não aceitamos

- Scaffold que não builda ("WIP, arrumo depois").
- Segundo jeito de fazer o que o `kernel` já define.
- Feature de IA ligada por padrão em template.
- Dependência pesada sem ADR.

## Processo

1. Abra uma issue descrevendo o problema (não a solução).
2. Branch `feat/<escopo>-<slug>`.
3. Commits convencionais, um por intenção.
4. PR com o template preenchido; descreva o **porquê**.
5. Squash merge após CI verde.

## Estrutura de um PR

- **Problema** — o que dói hoje.
- **Mudança** — o que foi feito, em 3 bullets.
- **Como verificar** — comandos exatos.
- **Risco** — o que pode quebrar e como reverter.

## Código de conduta

Direto, técnico, sem ironia. Critique a decisão, não a pessoa.
