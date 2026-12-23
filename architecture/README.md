# Architecture Blueprints

Arquiteturas de referência — hoje **só documento** (📐): problema, decisão, custo aceito e
"quando não usar" por padrão. O exemplo executável de cada um ainda não existe; é o que
separa 📐 de ✅ aqui (ver o checklist no fim). Não trate nenhum destes como código pronto
para copiar.

Cada padrão declara: o problema que resolve, o que custa, como falha e **quando não usar**.
Sem isso, "arquitetura" é decoração.

| Padrão | Status | Use quando | Não use quando |
|---|---|---|---|
| [Modular Monolith](./modular-monolith) | 📐 *default* | um time, um deploy, domínios claros | módulos já precisam escalar separadamente |
| [Hexagonal](./hexagonal) | 📐 | domínio rico, muitas integrações | CRUD sobre uma tabela |
| [SaaS Multi-tenant](./saas-multitenant) | 📐 | um código, N clientes | cada cliente tem código próprio |
| [Event-driven](./event-driven) | 📐 | efeitos colaterais, desacoplamento temporal | fluxo síncrono simples |
| [Serverless](./serverless) | 📐 | carga intermitente, baixo ops | latência previsível e processamento longo |
| [Microservices](./microservices) | 📐 | múltiplos times, escala por domínio | você tem 1 time e 1 banco |

## Como ler isto

1. Comece pelo [modular monolith](./modular-monolith). Ele é o default do ecossistema e o
   ponto de partida de todos os outros: hexagonal é uma forma de organizar **dentro** dele;
   event-driven é como ele se comunica consigo mesmo de forma assíncrona; microservices é o
   que ele vira quando a escala organizacional exige.

2. Extrair serviço é uma decisão **organizacional** antes de ser técnica. Um time pequeno com
   monólito modular entrega mais rápido que o mesmo time com 6 serviços.

## O que todo blueprint de arquitetura precisa entregar

- [ ] Diagrama de contexto e de containers (C4, via mermaid)
- [ ] Estrutura de diretórios real, não pseudocódigo
- [ ] 1 fluxo vertical completo (com teste) — ex.: criar pedido → evento → projeção
- [ ] ADR com o "quando não usar"
- [ ] Checklist de fronteira: o que pode importar o quê
- [ ] Estratégia de erro e de idempotência
