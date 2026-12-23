/**
 * Normalização e tokenização compartilhadas por embedding e busca lexical.
 * Sem acento, minúsculas, stopwords PT/EN fora — é o que faz "devolução"
 * casar com "devolucao" e a pergunta não dominar o vetor com "qual/o/a".
 *
 * @module @blueprints/ai-rag-engine/text
 */

const STOPWORDS = new Set([
  "a",
  "ao",
  "aos",
  "as",
  "com",
  "como",
  "da",
  "das",
  "de",
  "do",
  "dos",
  "e",
  "em",
  "eu",
  "foi",
  "meu",
  "minha",
  "na",
  "nas",
  "no",
  "nos",
  "o",
  "os",
  "ou",
  "para",
  "pelo",
  "pela",
  "por",
  "qual",
  "quais",
  "que",
  "se",
  "ser",
  "seu",
  "sua",
  "um",
  "uma",
  "você",
  "voce",
  "the",
  "and",
  "for",
  "with",
  "what",
  "how",
  "is",
  "are",
]);

export function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Tokens significativos (sem stopword, >= 2 chars). Mantém códigos tipo `abc1d23`. */
export function tokenize(text: string): readonly string[] {
  return normalizeText(text)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token));
}

/** Hash FNV-1a determinístico — mesma entrada, mesmo vetor, em qualquer máquina. */
export function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
