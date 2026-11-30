<!-- Título do PR no formato convencional: feat(kernel): ... -->

## Problema

O que dói hoje. Se é bug, como reproduzir.

## Mudança

- 
- 

## Como verificar

```bash
npm run verify
```

## Contrato afetado?

- [ ] Não
- [ ] Sim — e o ADR está linkado: <!-- ADR-000X -->

Se toca envelope de erro, claims, `CanonicalMessage` ou `.blueprint.json`, **exige ADR**.

## Checklist

- [ ] `npm run verify` verde
- [ ] teste que falha sem a mudança
- [ ] status atualizado no `README.md` (se o módulo mudou de nível)
- [ ] nenhum segredo no diff
- [ ] `infra/**` com `terraform fmt -check` + `validate`
