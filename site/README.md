# site/ — landing page

Landing estática do Engineering Blueprints, no padrão da landing do
[AETHER](https://aether-ten-hazel.vercel.app): HTML + CSS + JS vanilla, sem build,
consumindo `aether-ds@1.6.0` pelo CDN (jsDelivr) — os mesmos arquivos do pacote npm.

- 4 linguagens AETHER (Glass/Fun/MDL/Minimal) + dark/light por seletor: muda só
  `data-aether-language` / `data-aether-theme` no `<html>`, o markup não se move.
- i18n EN (default) + pt-BR pelo seletor; a cópia EN vive no `index.html`,
  o dicionário pt-BR em `app.js`. A escolha persiste em `localStorage`.
- Layout em `styles.css` só com tokens semânticos `--aet-*` (sem hex literal);
  componentes `aet-*` reais (button, card, badge, alert).
- Capítulo de IA em destaque: ai-sdk, gateway, rag-engine, channels,
  fine-tuning-lab, eval e `ai/harness`, com o caminho gratuito/local/BYOK.

## Rodar local

```bash
python3 -m http.server 8080 --directory site
# http://localhost:8080
```

Os links do rodapé apontam para o GitHub (`leocalazans/engineering-blueprints`).

## Deploy (Vercel)

O `vercel.json` da raiz já aponta `outputDirectory: site` sem build, então
importar o repo na Vercel publica só esta pasta e não toca em mais nada.
Alternativa: criar o projeto com Root Directory = `site` (aí o `vercel.json`
da raiz é ignorado e nenhum ajuste é necessário).
