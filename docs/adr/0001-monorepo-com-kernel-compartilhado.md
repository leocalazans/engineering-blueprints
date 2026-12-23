# ADR-0001: Monorepo com kernel compartilhado

- **Status:** accepted
- **Data:** 2026-11-30
- **Decisores:** mantenedor do ecossistema
- **Substitui / é substituído por:** —

## Contexto

A proposta inicial era um repositório por blueprint: 5 frameworks, 5 clouds, 6 arquiteturas,
~20 módulos de IA. Isso dá ~36 repositórios antes do primeiro uso real.

Três fatos empurram na direção oposta:

1. **Repositório de scaffold abandonado é sinal negativo.** Um repo de 1 commit com
   `TODO: add tests` comunica menos que um monorepo com 6 módulos vivos.
2. **Contrato duplicado diverge.** Com repos separados, o envelope de erro do Laravel e o do
   React viram formatos diferentes em ~3 meses. Não por má-fé: por falta de um lugar único.
3. **O custo de manutenção cresce com o número de pipelines**, não com o número de linhas.

## Decisão

Um monorepo `engineering-blueprints` com npm workspaces, contendo:

- `packages/kernel` e `packages/ai-sdk` — contratos, zero dependência de runtime;
- `templates/*`, `architecture/*`, `ai/*`, `infra/*` — consumidores;
- `standards/` — regras sem código;
- `cli` — gerador que extrai um template para um projeto independente.

`AETHER` permanece repositório separado por ter ciclo de release próprio (é consumido como
dependência versionada pelos templates).

## Alternativas consideradas

| Alternativa                                        | Prós                                        | Contras                                  | Por que não                                   |
| -------------------------------------------------- | ------------------------------------------- | ---------------------------------------- | --------------------------------------------- |
| Repo por blueprint                                 | releases independentes, permissões por repo | 36 CIs, drift de contrato, vitrine fraca | o objetivo é demonstrar padrão, não volume    |
| Monorepo sem kernel                                | simples de começar                          | cada template reinventa erro/auth/health | é exatamente o problema que queremos eliminar |
| Monorepo + pacotes publicados no npm desde o dia 1 | consumo limpo                               | overhead de release antes de ter usuário | publicação entra na Fase 6, com 1.0           |

## Consequências

**Positivas**

- Um único `npm run verify` prova o ecossistema inteiro.
- Contrato evolui em um lugar; `git log packages/kernel` é o histórico da API.
- O gerador extrai o template já sem o peso do monorepo (`overlays/` não é copiado).

**Negativas / custo aceito**

- CI cresce; mitigado por rodar `verify` só nos workspaces afetados (a fazer).
- Sem permissão por diretório: quem contribui no React vê o Laravel. Aceitável em projeto
  pequeno; inaceitável se houver times com compliance separado.

**Riscos e mitigação**

- _Monorepo virar monólito de dependências_: `kernel` e `ai-sdk` proíbem dependência de runtime.
- _Templates acoplados ao workspace_: template só pode importar contrato; o CLI reescreve
  tokens e o overlay é opcional.

## Como saberemos que erramos

- Um template precisar de versão de `kernel` incompatível com outro → sinal de que o contrato
  está genérico demais ou o monorepo está grande demais.
- CI passar de 15 min consistentemente.

## Quando NÃO usar

Quando módulos tiverem requisitos de compliance, licença ou cadência de release
genuinamente distintos (ex.: um produto SaaS proprietário ao lado do open source), ou quando
o time passar de ~15 pessoas com fronteiras de ownership claras. Aí, polyrepo com pacote
compartilhado publicado é melhor.
