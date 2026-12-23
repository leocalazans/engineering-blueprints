# Architecture Decision Records

Uma decisão por arquivo. Numeração imutável. O que importa não é o diagrama: é o
**contexto**, o **custo aceito** e o parágrafo **"quando NÃO usar"**.

| #                                                        | Título                                                | Status                                   |
| -------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------- |
| [0001](./0001-monorepo-com-kernel-compartilhado.md)      | Monorepo com kernel compartilhado                     | accepted                                 |
| [0002](./0002-ai-gateway-agnostico-de-provider.md)       | AI Gateway agnóstico de provider                      | accepted                                 |
| [0003](./0003-mensagem-canonica-multicanal.md)           | Mensagem canônica para multicanal                     | accepted                                 |
| 0004                                                     | Estratégia de multi-tenancy (schema por tenant × RLS) | proposed — **arquivo ainda não escrito** |
| [0005](./0005-adicoes-aditivas-ao-contrato-do-kernel.md) | Adições aditivas ao contrato do kernel e do ai-sdk    | accepted                                 |

Template: [`standards/documentation/ADR.template.md`](../../standards/documentation/ADR.template.md)

Regra de ouro: **um ADR sem critério de revisão é propaganda**. Todo registro aqui diz como
saberemos que erramos.
