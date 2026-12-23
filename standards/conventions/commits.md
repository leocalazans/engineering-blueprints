# Commits

Formato: **Conventional Commits**, escopo = diretório de topo ou módulo.

```
<tipo>(<escopo>): <descrição no imperativo>

[corpo opcional: por quê, não o quê]

[BREAKING CHANGE: ...]
[Refs: #123]
```

## Tipos

| Tipo           | Uso                     | Gera  |
| -------------- | ----------------------- | ----- |
| `feat`         | nova capacidade         | minor |
| `fix`          | correção                | patch |
| `docs`         | só documentação         | —     |
| `refactor`     | sem mudar comportamento | —     |
| `test`         | testes                  | —     |
| `build` / `ci` | toolchain, pipeline     | —     |
| `perf`         | performance             | patch |
| `chore`        | manutenção              | —     |
| `revert`       | reversão                | patch |

Escopos válidos: `kernel`, `ai-sdk`, `cli`, `react`, `vue`, `svelte`, `angular`, `laravel`,
`infra/aws`, `ai/gateway`, `standards`, `docs`.

## Exemplos

```
feat(kernel): adiciona probe com timeout no health report
fix(ai-sdk): preserva request_id no erro de streaming
docs(adr): registra decisão de gateway agnóstico a provider
feat(templates/react)!: troca fetch por client do ai-sdk no chat

BREAKING CHANGE: o template agora exige @blueprints/ai-sdk >= 0.2
```

## Regras

- Descrição no **imperativo, minúscula, sem ponto final** (`add`, não `added`/`adds`).
- Um commit = uma intenção revisável. Se o título precisa de "e", provavelmente são dois.
- Nunca `wip`, `fix`, `update`, `changes`, `.`.
- Nunca commitar segredo, `.env`, state do Terraform.
- O PR faz squash usando o título do commit principal — então o título do PR segue o mesmo formato.
