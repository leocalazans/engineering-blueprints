/**
 * O pacote `aether-ds` publicado não traz declarações TypeScript.
 * Sem isto, o import de efeito colateral do `src/main.ts` não compila.
 * Os elementos `aet-*` são liberados no template via CUSTOM_ELEMENTS_SCHEMA.
 */

declare module "aether-ds";
