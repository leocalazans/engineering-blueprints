# Architecture Blueprints

Arquiteturas de referência: problema, decisão, custo aceito e "quando não usar" por
padrão. **Modular monolith tem exemplo executável provado (✅)**; os demais são guia
(📐) — alguns com fatia executável dentro do exemplo do monólito, declarada em cada
README. Guia não é código pronto para copiar: é a decisão e o custo, para você
implementar sabendo o que está aceitando.

Cada padrão declara: o problema que resolve, o que custa, como falha e **quando não usar**.
Sem isso, "arquitetura" é decoração.

| Padrão                                  | Status                           | Use quando                                  | Não use quando                            |
| --------------------------------------- | -------------------------------- | ------------------------------------------- | ----------------------------------------- |
| [Modular Monolith](./modular-monolith)  | ✅ _default, exemplo executável_ | um time, um deploy, domínios claros         | módulos já precisam escalar separadamente |
| [Hexagonal](./hexagonal)                | 📐 guia (fatia no exemplo)       | domínio rico, muitas integrações            | CRUD sobre uma tabela                     |
| [SaaS Multi-tenant](./saas-multitenant) | 📐 guia (fatia no exemplo)       | um código, N clientes                       | cada cliente tem código próprio           |
| [Event-driven](./event-driven)          | 📐 guia (fatia no exemplo)       | efeitos colaterais, desacoplamento temporal | fluxo síncrono simples                    |
| [Serverless](./serverless)              | 📐                               | carga intermitente, baixo ops               | latência previsível e processamento longo |
| [Microservices](./microservices)        | 📐                               | múltiplos times, escala por domínio         | você tem 1 time e 1 banco                 |

## Como ler isto

1. Comece pelo [modular monolith](./modular-monolith). Ele é o default do ecossistema e o
   ponto de partida de todos os outros: hexagonal é uma forma de organizar **dentro** dele;
   event-driven é como ele se comunica consigo mesmo de forma assíncrona; microservices é o
   que ele vira quando a escala organizacional exige.

2. Extrair serviço é uma decisão **organizacional** antes de ser técnica. Um time pequeno com
   monólito modular entrega mais rápido que o mesmo time com 6 serviços.

## O que todo blueprint de arquitetura precisa entregar

- [x] Estrutura de diretórios real, não pseudocódigo _(modular monolith)_
- [x] 1 fluxo vertical completo (com teste) — catalog reserva → evento → billing cobra
- [x] Checklist de fronteira verificável por teste de arquitetura
- [x] Estratégia de erro (envelope do kernel) e de idempotência (consumidor)
- [ ] Diagrama C4 completo e ADR por padrão _(parcial: mermaid + "quando não usar" em cada README)_
- [ ] Exemplo executável próprio dos demais padrões (hoje: fatias no monólito)
