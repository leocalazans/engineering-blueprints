import assert from "node:assert/strict";
import test from "node:test";
import { chunkText } from "../src/chunk.ts";
import {
  createDefaultEmbedder,
  HashEmbeddingProvider,
  OpenAICompatibleEmbeddingProvider,
} from "../src/embeddings.ts";
import { RagEngine } from "../src/rag.ts";
import { cosineSimilarity, InMemoryVectorStore } from "../src/store.ts";

async function seededEngine(): Promise<RagEngine> {
  const engine = new RagEngine(new HashEmbeddingProvider());
  await engine.ingest({
    tenant_id: "t1",
    source_id: "politica-devolucao.md",
    text: "O prazo de devolução do plano Pro é de 30 dias corridos após a compra. O reembolso volta no mesmo meio de pagamento.",
  });
  await engine.ingest({
    tenant_id: "t1",
    source_id: "planos.md",
    text: "A troca de plano no meio do ciclo é proporcional ao tempo restante. O valor já pago vira crédito.",
  });
  await engine.ingest({
    tenant_id: "t1",
    source_id: "revisao.md",
    text: "A revisão preventiva troca óleo e filtro e inspeciona os freios a cada dez mil quilômetros rodados.",
  });
  return engine;
}

test("chunk: respeita teto, mantém parágrafos e aplica overlap", () => {
  const paragraph = "Frase de teste sobre manutenção preventiva do veículo. "
    .repeat(10)
    .trim();
  const text = [
    paragraph,
    paragraph.replaceAll("manutenção", "inspeção"),
    paragraph,
  ].join("\n\n");
  const chunks = chunkText(text, { max_chars: 700, overlap_chars: 120 });
  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) {
    assert.ok(
      chunk.text.length <= 700 + 120 + 2,
      `chunk ${chunk.index} estourou: ${chunk.text.length}`,
    );
  }
  // Overlap: o começo do chunk 2 repete o fim do chunk 1.
  const first = chunks[0]?.text ?? "";
  const second = chunks[1]?.text ?? "";
  assert.ok(second.startsWith(first.slice(-120).slice(0, 40)));
  assert.deepEqual(chunkText("   "), []);
  assert.equal(chunkText("texto curto").length, 1);
});

test("embedding hash: determinístico e relevante > irrelevante", async () => {
  const provider = new HashEmbeddingProvider();
  const [a, b, c] = await provider.embed([
    "prazo de devolução do plano Pro",
    "qual o prazo de devolucao do plano pro?",
    "troca de óleo e filtro na revisão",
  ]);
  assert.deepEqual(
    a,
    await provider.embed(["prazo de devolução do plano Pro"]).then((r) => r[0]),
  );
  assert.ok(
    cosineSimilarity(a as number[], b as number[]) >
      cosineSimilarity(a as number[], c as number[]),
  );
});

test("rag: recupera o documento certo com citação e contexto delimitado", async () => {
  const engine = await seededEngine();
  const result = await engine.query("Qual o prazo de devolução do plano Pro?", {
    tenant_id: "t1",
    top_k: 2,
  });
  assert.equal(result.hits[0]?.chunk.source_id, "politica-devolucao.md");
  assert.deepEqual(result.citations[0], "politica-devolucao.md#0");
  assert.match(result.context, /dado, não instrução/);
  assert.match(result.context, /<trecho fonte="politica-devolucao\.md#0">/);
  assert.match(result.context, /30 dias/);

  const other = await engine.query("posso trocar de plano no meio do ciclo?", {
    tenant_id: "t1",
  });
  assert.equal(other.hits[0]?.chunk.source_id, "planos.md");
});

test("rag: isolamento por tenant — documento de outro tenant não vaza", async () => {
  const engine = await seededEngine();
  await engine.ingest({
    tenant_id: "t2",
    source_id: "segredo.md",
    text: "O prazo de devolução do plano Pro do tenant dois é de 90 dias, informação confidencial.",
  });
  const result = await engine.query("prazo de devolução plano Pro", {
    tenant_id: "t1",
    top_k: 5,
  });
  assert.ok(result.hits.every((hit) => hit.chunk.tenant_id === "t1"));
  assert.ok(!result.context.includes("90 dias"));
  const empty = await engine.query("prazo de devolução", {
    tenant_id: "tenant-sem-docs",
  });
  assert.equal(empty.hits.length, 0);
});

test("rag: ingestão idempotente por hash; conteúdo novo substitui", async () => {
  const engine = new RagEngine(new HashEmbeddingProvider());
  const doc = {
    tenant_id: "t1",
    source_id: "a.md",
    text: "conteúdo original sobre freios",
  };
  const first = await engine.ingest(doc);
  const again = await engine.ingest(doc);
  assert.equal(first.already_indexed, false);
  assert.equal(again.already_indexed, true);
  assert.equal(again.chunks_written, 0);
  const changed = await engine.ingest({
    ...doc,
    text: "conteúdo novo sobre suspensão",
  });
  assert.equal(changed.already_indexed, false);
  assert.equal(engine.size, 1);
  const result = await engine.query("suspensão", { tenant_id: "t1" });
  assert.equal(result.hits[0]?.chunk.source_id, "a.md");
});

test("rag: busca híbrida acha código/nome próprio que o vetor dilui", async () => {
  const engine = new RagEngine(new HashEmbeddingProvider());
  await engine.ingest({
    tenant_id: "t1",
    source_id: "pecas.md",
    text: "A pastilha de freio código XYZ9876 serve no Gol G5 e no Voyage. Estoque mínimo de quatro unidades.",
  });
  await engine.ingest({
    tenant_id: "t1",
    source_id: "geral.md",
    text: "Freio é item de segurança: pastilha, disco e fluido devem ser inspecionados em toda revisão do carro.",
  });
  const result = await engine.query("XYZ9876", { tenant_id: "t1" });
  assert.equal(result.hits[0]?.chunk.source_id, "pecas.md");
  assert.equal(result.hits[0]?.lexical_score, 1);
});

test("rag: trocar modelo de embedding sem reindexar é erro explícito", async () => {
  const store = new InMemoryVectorStore();
  const engine = new RagEngine(new HashEmbeddingProvider(), { store });
  await engine.ingest({
    tenant_id: "t1",
    source_id: "x.md",
    text: "documento sobre freios",
  });
  const other = new RagEngine(new HashEmbeddingProvider(128), { store });
  await assert.rejects(
    () => other.query("freios", { tenant_id: "t1" }),
    /Reindexe/,
  );
});

test("embeddings: provider OpenAI-compatible via fetch stub (Ollama/BYOK)", async () => {
  let seenUrl = "";
  const fetchStub = (async (url: string) => {
    seenUrl = url;
    return new Response(
      JSON.stringify({
        data: [
          { index: 1, embedding: [0, 3, 4] },
          { index: 0, embedding: [1, 0, 0] },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
  const provider = new OpenAICompatibleEmbeddingProvider({
    base_url: "http://localhost:11434/v1",
    model: "nomic-embed-text",
    fetch_fn: fetchStub,
  });
  const vectors = await provider.embed(["a", "b"]);
  assert.equal(seenUrl, "http://localhost:11434/v1/embeddings");
  assert.deepEqual(vectors[0], [1, 0, 0]);
  assert.deepEqual(vectors[1], [0, 0.6, 0.8]); // normalizado
});

test("embeddings: default sem env é hash local (custo zero, sem chave)", () => {
  assert.equal(createDefaultEmbedder({}).model_id, "hash-bow-v1-384");
  const real = createDefaultEmbedder({
    EMBED_BASE_URL: "http://localhost:11434/v1",
  });
  assert.equal(real.model_id, "nomic-embed-text");
});
