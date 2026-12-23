# Bundle do template React × exports do `aether-ds`

Diagnóstico: **sim, a causa é o desenho de exports do `aether-ds`** — não o template, não o
React. Este documento registra a medição e a correção proposta. A correção é no repo AETHER;
nada aqui altera aquele repositório.

## Medição (2026-12-23, nesta máquina)

Projeto gerado com `bp new --template react --with-ai`, `npm install`, `npm run build`
(Vite 6, `aether-ds@1.6.0` resolvido do `^1.4.0` do template):

```
dist/assets/index-*.css   87,18 kB │ gzip:   9,84 kB
dist/assets/index-*.js   798,33 kB │ gzip: 193,30 kB
(!) Some chunks are larger than 500 kB after minification.
```

O mesmo projeto com os três imports do AETHER removidos de `src/main.tsx`
(`aether-ds/css`, `aether-ds/components.css`, `aether-ds`) e nada mais mudado:

```
dist/assets/index-*.css    1,00 kB │ gzip:   0,40 kB
dist/assets/index-*.js   227,18 kB │ gzip:  70,91 kB
```

Ou seja: **≈571 kB de JS minificado (≈122 kB gzip) e ≈86 kB de CSS são o AETHER**. O
template usa 5 elementos (`aet-card`, `aet-spinner`, `aet-badge`, `aet-alert`, `aet-button`)
e paga pelos 83. (A estimativa anterior de ~614 kB era de uma versão mais antiga do pacote;
com 1.6.0 o total já é ~798 kB — cresce a cada componente novo.)

## Por que o bundler não consegue cortar

Três fatos do pacote publicado (`aether-ds@1.6.0`), conferidos no tarball do npm:

1. **`exports` só expõe a entrada monolítica.** O mapa é `.` → `src/index.js`, `./css`,
   `./components.css`, `./tokens`, `./tokens.css`, `./toast`, `./manifest`. Não há
   `./components/*` nem export por componente — e com `exports` presente, o Node/Vite
   **proíbe** deep import (`aether-ds/src/components/aet-button.js` não resolve). Os arquivos
   por componente existem no tarball (`src/components/aet-*.js`, 83 arquivos), mas são
   inalcançáveis pela API pública.
2. **`src/index.js` registra tudo por efeito colateral.** São 83 `import './components/…'`
   nus; cada um chama `define()`/`customElements.define`. Registro de custom element é efeito
   colateral por natureza: mesmo com tree-shaking perfeito, o bundler não pode provar que
   descartar um import é seguro — e o pacote não declara `sideEffects`, então o padrão
   conservador mantém tudo.
3. **O CSS de tokens é um arquivo só.** `tokens/aether.css` tem 91.459 bytes (4 linguagens ×
   dark/light × densidades) e entra inteiro via `aether-ds/css`; `components.css` soma mais
   8.842 bytes. Minificado, é os ≈87 kB de CSS do build (9,84 kB gzip — o gzip perdoa, o
   parse nem tanto).

Nada disso é defeito de implementação dos componentes: é a **superfície de exports**. O
desenho atual otimiza para “um import e tudo funciona” (ótimo para CDN/HTML puro, que é como
a landing em `site/` consome) e cobra o preço em app bundleado.

## Correção proposta (repo AETHER, aditiva — sem quebrar quem já importa tudo)

```jsonc
// package.json do aether-ds
{
  "sideEffects": ["./src/index.js", "./src/components/*.js", "*.css"],
  "exports": {
    ".": "./src/index.js",
    "./css": "./tokens/aether.css",
    "./components.css": "./src/components.css",
    "./components/*": "./src/components/*.js", // ← novo: import 'aether-ds/components/aet-button'
    "./toast": "./src/toast.js",
    "./manifest": "./src/manifest.json",
  },
}
```

- Com `./components/*`, o template importa só o que usa
  (`aet-button`, `aet-card`, `aet-badge`, `aet-alert`, `aet-spinner` + `base.js` compartilhado)
  e o JS do AETHER cai de ≈571 kB para a soma desses módulos — ordem de dezenas de kB.
- `sideEffects` explícito documenta o contrato (registrar elemento é efeito) e evita que um
  bundler agressivo descarte registro em quem importa o índice.
- Opcional, depois: tokens por linguagem (`./css/glass`, `./css/fun`, …) para quem fixa uma
  linguagem em produção cortar o CSS proporcionalmente.
- Semver: export novo é `minor`. Quem importa `aether-ds` inteiro não muda nada.

## Mitigações possíveis hoje, sem tocar no AETHER

| Mitigação                                                                  | Efeito                                         | Custo                                               |
| -------------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------- |
| `manualChunks` separando `aether-ds`                                       | Cache de longo prazo; o chunk continua ~571 kB | Não reduz download inicial                          |
| Carregar via CDN (`<script type="module">`) fora do bundle, como a landing | Sai do bundle; cache compartilhado do jsDelivr | Perde pin por lockfile; depende de rede de terceiro |
| `import()` dinâmico do AETHER após o primeiro paint                        | Tira do caminho crítico                        | Flash de elemento não registrado (FOUC de `aet-*`)  |
| Subir `chunkSizeWarningLimit`                                              | Silencia o aviso                               | Esconde o problema — não recomendado                |

Nenhuma substitui o export por componente. Até ele existir, o aviso de chunk > 500 kB no
template é esperado e está explicado aqui — não é regressão de quem gera o projeto.
