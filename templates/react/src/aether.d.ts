/**
 * O pacote `aether-ds` publicado não traz declarações TypeScript.
 * Sem isto, os imports de efeito colateral do `src/main.tsx` não compilam.
 * Os tipos JSX dos elementos `aet-*` ficam em `aether-jsx.d.ts` (precisa ser
 * um módulo para *aumentar* o `react`, não substituí-lo).
 */

declare module 'aether-ds';
declare module 'aether-ds/css';
declare module 'aether-ds/components.css';
