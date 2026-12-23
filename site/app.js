/**
 * Landing controls: AETHER language (glass/fun/mdl/minimal), theme
 * (dark/light) and locale (EN default, pt-BR). No framework, no build.
 * English copy lives in index.html; this file only carries pt-BR and
 * restores the original text when switching back.
 */

const PT_BR = {
  skip: "Pular para o conteúdo",
  "nav.platform": "Plataforma",
  "nav.ai": "Camada de IA",
  "nav.start": "Como começar",
  "nav.status": "Status honesto",
  "theme.dark": "Escuro",
  "theme.light": "Claro",
  "hero.eyebrow": "Código aberto · MIT · Node ≥ 24 · AI-native",
  "hero.title": "Blueprints entregam arquivos. Isto entrega decisões.",
  "hero.lede":
    "Engineering Blueprints é uma plataforma de padrões de engenharia: um kernel de contratos compartilhado, templates de aplicação reais, arquitetura modular-monolith executável e guias honestos dos demais padrões, Terraform — e uma camada de IA completa (gateway, RAG, canais, fine-tuning, eval, harness de agente) que roda com custo zero por padrão. Todo projeto gerado compartilha os mesmos contratos, convenções e CI.",
  "hero.cta1": "Gerar um projeto",
  "hero.cta2": "Explorar a camada de IA",
  "hero.proof1": "só com teste verde — a regra do repo",
  "hero.proof2": "OpenRouter free · Ollama local · BYOK",
  "hero.proof3": "83 componentes, quatro linguagens de design",
  "platform.eyebrow": "A plataforma",
  "platform.title": "Seis famílias, um kernel",
  "platform.lede":
    "O kernel é o ponto único de verdade: um envelope de erro, um formato de health, um vocabulário de claims de auth. Templates e serviços implementam adaptadores — nunca um formato novo.",
  "platform.kernel":
    "Contratos compartilhados com zero dependência de runtime: envelope de erro, health (/healthz, /readyz), env tipado, claims de auth (sub, tenant_id, scopes, exp, iss), logger estruturado, Result.",
  "platform.cli":
    "O gerador. bp list inspeciona o catálogo; bp new cria um projeto real a partir de um template, com IA como overlay opt-in explícito (--with-ai), nunca padrão.",
  "platform.templates.h": "Templates",
  "platform.templates":
    "React, Vue, Svelte, Angular e Laravel — cada um um app que roda, com o envelope do kernel, tela de health, env tipado, testes e AETHER como design system onde a stack é UI web.",
  "platform.arch.h": "Arquiteturas",
  "platform.arch":
    "Monólito modular (o default), hexagonal, SaaS multi-tenant, event-driven, serverless e microservices — cada padrão com problema, decisão, custo aceito, “quando não usar” e um exemplo executável com testes de fronteira.",
  "platform.infra.h": "Infraestrutura",
  "platform.infra":
    "Módulos Terraform atrás de uma interface portável (network, database, object storage, container runtime). Network AWS + stack dev são reais e validados no CI; as demais clouds seguem a mesma interface.",
  "platform.standards":
    "Convenções, qualidade e governança como documentos que o CI impõe — naming, commits, git-flow, versionamento, testes, segurança, code review — mais ADRs que registram quando não usar cada abordagem.",
  "ai.eyebrow": "Inteligência — família de primeira classe",
  "ai.title": "A camada de IA não é rodapé. É capítulo.",
  "ai.lede":
    "“Chamar uma API de modelo” não é engenharia de IA. Roteamento, custo, conhecimento, canais, comportamento, medição e agentes são problemas diferentes — por isso são módulos diferentes, todos falando um contrato canônico, nenhum prendendo você a um provider.",
  "ai.zero.title": "Custo zero por padrão",
  "ai.zero":
    "Comece de graça: modelos free do OpenRouter ou um endpoint local Ollama/vLLM, com a sua própria chave (BYOK) quando passar do tier gratuito. O gateway impõe um orçamento mensal por tenant antes de chamar qualquer provider, então “grátis” não vira fatura em silêncio.",
  "ai.sdk":
    "O contrato contra o qual todo app programa: CanonicalMessage, ChatRequest/ChatResponse, eventos de streaming (delta, tool_call, usage, done, error) e um cliente do gateway com chat + chatStream SSE. Zero dependência de runtime.",
  "ai.gateway":
    "A única porta para modelos: POST /v1/chat (JSON + SSE), /v1/embeddings, /v1/models, /v1/usage. Fallback entre providers, retry com backoff, rate limit por chave, ledger de uso persistente, orçamento por tenant, tool_calls em streaming. A chave do provider nunca sai do gateway; apps seguram chaves de aplicação com escopo.",
  "ai.rag":
    "Conhecimento externo recuperável: ingestão, chunking, embeddings pelo gateway, busca híbrida em memória (vetorial + lexical, RRF) e citações; pgvector é schema opcional documentado, rerank é roadmap. Conteúdo recuperado é dado, nunca instrução.",
  "ai.channels":
    "Adaptadores webhook genérico e WhatsApp-like sobre uma CanonicalMessage: o mesmo contrato de conversa independente de onde o usuário digitou, com transcrição/extração roteadas para o módulo certo em vez de gambiarra no gateway.",
  "ai.finetuning":
    "Comportamento, não conhecimento: curadoria de dataset executável e receita QLoRA documentada (treino em Colab/GPU local, não executado aqui) com serving OpenAI-compatible. Prompt → RAG → fine-tuning, nessa ordem.",
  "ai.eval":
    "Medição em vez de “testei na mão e pareceu bom”: datasets dourados em JSONL, runner com checks determinísticos e por juiz, e gate de score mínimo no CI para prompts, RAG e o harness.",
  "ai.harness.eyebrow": "ai/harness — agentes, com engenharia",
  "ai.harness.title":
    "Um harness de agente com guardrails, não um while e esperança",
  "ai.harness.lede":
    "O harness roda o loop do agente sobre o gateway: tool use com schemas tipados, memória de conversa, guardrails duros (tools/modelos em allowlist, tetos de orçamento e de passos, aprovação para ação sensível, conteúdo recuperado tratado como dado), suporte a MCP para tools externas e evals do próprio harness — sucesso de tarefa, precisão de tool call e violações de guardrail medidos no CI, não no feeling.",
  "ai.harness.1":
    "Loop: planejar → chamar tool → observar → refletir, com tetos de passos/tempo/custo por execução.",
  "ai.harness.2":
    "Memória: estado da conversa mais recall durável e escopado por tenant — nunca entre tenants.",
  "ai.harness.3":
    "Guardrails: allowlists, regras anti-indução e comportamento fail-closed quando modelo ou tool se comporta mal.",
  "ai.harness.4":
    "MCP: conecte servidores Model Context Protocol como tools, sob a mesma allowlist e auditoria.",
  "ai.harness.5":
    "Evals: tarefas douradas rodam contra o harness no CI; regressão bloqueia o merge.",
  "ai.cost.caption": "Três formas de rodar — todas pelo mesmo contrato /v1",
  "ai.cost.mode": "Modo",
  "ai.cost.how": "Como",
  "ai.cost.cost": "Custo",
  "ai.cost.free": "Tier gratuito",
  "ai.cost.free.how":
    "Modelos free do OpenRouter atrás do gateway, com teto de orçamento ligado",
  "ai.cost.local": "Totalmente local",
  "ai.cost.local.how":
    "Ollama / vLLM na sua máquina via PROVIDER_PRESET=ollama",
  "ai.cost.byok.how":
    "Sua chave de provider no gateway; orçamento por tenant + ledger",
  "ai.cost.byok.cost": "Preço do provider, sem markup",
  "start.eyebrow": "Como começar",
  "start.title": "Do clone a um app rodando",
  "start.1.h": "Instale e verifique o monorepo",
  "start.2.h": "Gere um projeto (IA é opt-in)",
  "start.3.h": "Aponte para o gateway — grátis primeiro",
  "start.3":
    "O app gerado fala só com o /v1 do ai/gateway, via ai-sdk. Comece no OpenRouter free ou no Ollama, traga a sua chave quando precisar de mais, e deixe o orçamento por tenant manter a conta em zero até você decidir o contrário.",
  "status.eyebrow": "Status honesto",
  "status.title": "O que é real, o que é roadmap",
  "status.lede":
    "✅ funcional e testado · 🚧 código real, prova incompleta · 📐 especificado · 💤 só interface. Um módulo só ganha ✅ com teste verde; stub honesto vale mais que scaffold quebrado.",
  "status.module": "Módulo",
  "status.note": "Observação",
  "status.kernel": "Contratos, cliente do gateway, gerador — testados",
  "status.templates":
    "Apps que rodam, envelope do kernel, health, overlay --with-ai",
  "status.arch": "Exemplos executáveis com testes de fronteira",
  "status.ai": "Camada de IA completa; free/local/BYOK, com teto de orçamento",
  "status.infra": "Terraform validado no CI; nenhum apply em conta real ainda",
  "status.clouds": "Módulos GCP · Azure · OCI · Alibaba",
  "status.clouds.note": "Mesma interface de módulo; implementação no roadmap",
  "status.aether":
    "Publicado no npm, 83 componentes, consumido pelos templates e por esta página",
  "aether.eyebrow": "Família Design",
  "aether.title": "Esta página está vestindo AETHER. Troque a filosofia dela.",
  "aether.lede":
    "AETHER é o design system irmão: 83 Web Components e tokens DTCG em quatro linguagens de design — Glass, Fun, MDL, Minimal — sobre um único Core. O seletor no topo muda um atributo (data-aether-language); o markup não se move. O mesmo vale para dark/light.",
  "aether.site": "Site do AETHER ↗",
  footer:
    "Engineering Blueprints — MIT. Contrato antes de código · tudo reproduzível · stub honesto · AI-friendly por construção · sem lock-in de fornecedor.",
};

const originals = new Map();
for (const el of document.querySelectorAll("[data-i18n]")) {
  originals.set(el, el.textContent);
}
const originalTitles = new Map();
for (const el of document.querySelectorAll("[data-i18n-title]")) {
  originalTitles.set(el, el.getAttribute("title"));
}

function press(selector, value, attr) {
  for (const button of document.querySelectorAll(selector)) {
    button.setAttribute("aria-pressed", String(button.dataset[attr] === value));
  }
}

function setLocale(locale) {
  document.documentElement.lang = locale;
  for (const [el, english] of originals) {
    const key = el.dataset.i18n;
    el.textContent = locale === "pt-BR" ? (PT_BR[key] ?? english) : english;
  }
  for (const [el, english] of originalTitles) {
    const key = el.dataset.i18nTitle;
    el.setAttribute(
      "title",
      locale === "pt-BR" ? (PT_BR[key] ?? english) : english,
    );
  }
  press("[data-set-locale]", locale, "setLocale");
  try {
    localStorage.setItem("bp-locale", locale);
  } catch {
    /* private mode: locale just does not persist */
  }
}

for (const button of document.querySelectorAll("[data-set-language]")) {
  button.addEventListener("click", () => {
    document.documentElement.dataset.aetherLanguage =
      button.dataset.setLanguage;
    press("[data-set-language]", button.dataset.setLanguage, "setLanguage");
  });
}

for (const button of document.querySelectorAll("[data-set-theme]")) {
  button.addEventListener("click", () => {
    document.documentElement.dataset.aetherTheme = button.dataset.setTheme;
    press("[data-set-theme]", button.dataset.setTheme, "setTheme");
  });
}

for (const button of document.querySelectorAll("[data-set-locale]")) {
  button.addEventListener("click", () => setLocale(button.dataset.setLocale));
}

const saved = (() => {
  try {
    return localStorage.getItem("bp-locale");
  } catch {
    return null;
  }
})();
// English is the default; pt-BR only via the selector (then remembered).
if (saved === "pt-BR") {
  setLocale("pt-BR");
}
