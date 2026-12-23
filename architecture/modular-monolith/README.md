# Modular Monolith

> **Status: 📐** — especificação (documento, sem app de referência ainda). Este é o **padrão default** do ecossistema.

## Problema

Microservices cedo demais custam caro: rede no lugar de chamada de função, consistência
eventual onde bastava transação, N deploys para 1 feature. Mas um monólito "camadas +
controllers gordos" apodrece: não há fronteira, então tudo importa tudo.

## Decisão

Um artefato de deploy, **módulos por domínio com fronteira explícita**, comunicação interna
por interface pública do módulo (não por import direto de tabela/repositório alheio).

```
apps/api/
├── modules/
│   ├── billing/
│   │   ├── api/            # público: o que outros módulos podem usar
│   │   ├── domain/         # entidades, invariantes, eventos
│   │   ├── infra/          # repositório, adaptadores
│   │   └── module.ts       # composition root do módulo
│   ├── catalog/
│   └── identity/
└── platform/               # kernel, observabilidade, config
```

```mermaid
flowchart LR
  subgraph billing
    B1[api] --> B2[domain]
    B3[infra] --> B2
  end
  subgraph catalog
    C1[api] --> C2[domain]
  end
  C1 -- "BillingPort (interface)" --> B1
  C1 -. "proibido" .-> B3
```

## Regras de fronteira (testáveis)

1. `modules/X/domain` não importa `modules/Y/**` — só `modules/Y/api`.
2. Nenhum módulo importa `modules/Y/infra` — nunca. Isso é o que permite extrair o módulo
   depois sem reescrever o consumidor.
3. Transação não atravessa módulo. Precisa? Ou é um módulo só, ou é evento + outbox.
4. Banco: schema por módulo (`billing.*`, `catalog.*`), sem `JOIN` entre módulos.
5. Comunicação assíncrona via eventos de domínio; efeito externo via outbox.

O item 2 e o 3 são verificáveis por lint de import (`eslint-plugin-boundaries` ou equivalente),
não por revisão manual.

## Custo aceito

- Mais arquivos e indireção do que um CRUD direto.
- Alguma duplicação de modelo de leitura entre módulos (de propósito: acoplamento menor).
- `JOIN` entre módulos vira duas queries ou uma projeção.

## Quando NÃO usar

- CRUD de um domínio só, < 10 tabelas: camadas simples bastam.
- Time de 1 pessoa validando ideia: qualquer fronteira aqui é cerimônia.

## Critério de extração para serviço

Extraia um módulo quando **três** destes forem verdade:

1. Precisa escalar com perfil diferente (CPU vs memória vs conexões).
2. Precisa de cadência de deploy própria por razão organizacional.
3. Tem time dono distinto.
4. Já fala com o resto apenas por evento/interface (o lint já permite cortar).

## O que falta para `✅`

- [ ] App de referência (Fastify ou Nest) com 3 módulos e lint de fronteira no CI
- [ ] Fluxo vertical: `catalog` reserva item → evento → `billing` cria cobrança
- [ ] Migrações por schema
- [ ] Teste de arquitetura que falha se a fronteira for violada
