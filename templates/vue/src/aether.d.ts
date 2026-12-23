/**
 * O pacote `aether-ds` publicado não traz declarações TypeScript.
 * Sem isto, os imports de efeito colateral do `src/main.ts` não compilam.
 * Os elementos `aet-*` são tratados como custom elements no vite.config.ts.
 */

declare module "aether-ds";
declare module "aether-ds/css";
declare module "aether-ds/components.css";
