/**
 * Demo executável: `npm run demo` neste pacote. Indexa 3 documentos com o
 * embedder default (hash local, custo zero) e responde à recuperação —
 * sem LLM: mostra os trechos e citações que iriam para o prompt.
 */
import { createDefaultEmbedder } from "./embeddings.ts";
import { RagEngine } from "./rag.ts";

const engine = new RagEngine(createDefaultEmbedder());
const tenant = "oficina-demo";
await engine.ingest({
  tenant_id: tenant,
  source_id: "politica-devolucao.md",
  text: "O prazo de devolução do plano Pro é de 30 dias corridos após a compra. O reembolso é feito no mesmo meio de pagamento em até 7 dias úteis.",
});
await engine.ingest({
  tenant_id: tenant,
  source_id: "planos.md",
  text: "A troca de plano no meio do ciclo é proporcional: o valor já pago vira crédito e a diferença é cobrada na hora.",
});
await engine.ingest({
  tenant_id: tenant,
  source_id: "revisao.md",
  text: "A revisão preventiva inclui troca de óleo, filtro de óleo e inspeção de freios a cada 10 mil quilômetros.",
});

const question = process.argv[2] ?? "Qual o prazo de devolução do plano Pro?";
const result = await engine.query(question, { tenant_id: tenant, top_k: 2 });
console.log(`embedder: ${engine.embeddingModel}`);
console.log(`pergunta: ${question}\n`);
for (const hit of result.hits) {
  console.log(
    `- [${hit.chunk.source_id}#${hit.chunk.chunk_index}] score=${hit.score.toFixed(4)} vetor=${hit.vector_score.toFixed(3)} lexical=${hit.lexical_score.toFixed(2)}`,
  );
  console.log(`  ${hit.chunk.text}`);
}
