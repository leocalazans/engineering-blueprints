/**
 * Chunking por estrutura: parágrafos primeiro, frases depois, corte duro só
 * como último recurso. Overlap em caracteres entre chunks vizinhos para não
 * perder a frase que cruza a fronteira.
 *
 * Tamanhos em caracteres (aprox. 4 chars/token em PT): default 2.400 chars
 * ≈ 600 tokens, na faixa da decisão do README (600–900 tokens).
 *
 * @module @blueprints/ai-rag-engine/chunk
 */

export interface ChunkOptions {
  readonly max_chars?: number;
  readonly overlap_chars?: number;
}

export interface TextChunk {
  readonly index: number;
  readonly text: string;
  /** Offset no documento original (proveniência para citação). */
  readonly start: number;
  readonly end: number;
}

function splitLongBlock(block: string, maxChars: number): string[] {
  if (block.length <= maxChars) return [block];
  const sentences = block.match(/[^.!?\n]+[.!?]+["')\]]*\s*|\S[^.!?\n]*$/g) ?? [
    block,
  ];
  const parts: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      if (current.length > 0) parts.push(current.trim());
      current = "";
      for (let i = 0; i < sentence.length; i += maxChars) {
        parts.push(sentence.slice(i, i + maxChars).trim());
      }
      continue;
    }
    if (current.length + sentence.length > maxChars && current.length > 0) {
      parts.push(current.trim());
      current = sentence;
    } else {
      current += sentence;
    }
  }
  if (current.trim().length > 0) parts.push(current.trim());
  return parts.filter((part) => part.length > 0);
}

export function chunkText(
  text: string,
  options: ChunkOptions = {},
): readonly TextChunk[] {
  const maxChars = options.max_chars ?? 2_400;
  const overlap = Math.min(
    options.overlap_chars ?? 360,
    Math.floor(maxChars / 2),
  );
  if (maxChars < 100) throw new Error("max_chars deve ser >= 100");
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (normalized.length === 0) return [];

  // Agrupa parágrafos até o teto; parágrafo gigante é fatiado por frase.
  const blocks: string[] = [];
  let current = "";
  for (const paragraph of normalized.split(/\n\s*\n/)) {
    const trimmed = paragraph.trim();
    if (trimmed.length === 0) continue;
    for (const piece of splitLongBlock(trimmed, maxChars)) {
      if (current.length === 0) {
        current = piece;
      } else if (current.length + 2 + piece.length <= maxChars) {
        current = `${current}\n\n${piece}`;
      } else {
        blocks.push(current);
        current = piece;
      }
    }
  }
  if (current.length > 0) blocks.push(current);

  const chunks: TextChunk[] = [];
  let searchFrom = 0;
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i] as string;
    const previous = i > 0 ? (blocks[i - 1] as string) : "";
    const prefix =
      overlap > 0 && previous.length > 0 ? previous.slice(-overlap) : "";
    const chunkBody = prefix.length > 0 ? `${prefix}\n\n${block}` : block;
    const start = normalized.indexOf(block.slice(0, 60), searchFrom);
    const resolvedStart = start >= 0 ? start : searchFrom;
    searchFrom = resolvedStart + Math.min(block.length, 60);
    chunks.push({
      index: i,
      text: chunkBody,
      start: resolvedStart,
      end: resolvedStart + block.length,
    });
  }
  return chunks;
}
