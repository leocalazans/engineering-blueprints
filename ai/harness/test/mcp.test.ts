import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runAgent } from "../src/agent.ts";
import { McpStdioClient, mcpTools } from "../src/mcp.ts";
import { FakeModel } from "../src/providers.ts";

const serverPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "fixtures",
  "mcp-server.mjs",
);

test("mcp: handshake, tools/list e tools/call contra servidor stdio real", async () => {
  const client = await McpStdioClient.connect({
    command: process.execPath,
    args: [serverPath],
  });
  try {
    const tools = await client.listTools();
    assert.deepEqual(
      tools.map((t) => t.name),
      ["add", "echo"],
    );
    const sum = await client.callTool("add", { a: 20, b: 22 });
    assert.equal(sum.text, "42");
    assert.equal(sum.is_error, false);
    const missing = await client.callTool("nao_existe", {});
    assert.equal(missing.is_error, true);
  } finally {
    await client.close();
  }
});

test("mcp: tools MCP rodam dentro do harness com os mesmos guardrails", async () => {
  const client = await McpStdioClient.connect({
    command: process.execPath,
    args: [serverPath],
  });
  try {
    const tools = await mcpTools(client, { prefix: "mcp_", level: 1 });
    const model = new FakeModel([
      {
        tool_calls: [{ id: "c1", name: "mcp_add", arguments: { a: 1, b: 2 } }],
      },
      // Argumento inválido contra o schema vindo do MCP: não chama o servidor.
      {
        tool_calls: [
          { id: "c2", name: "mcp_add", arguments: { a: "um", b: 2 } },
        ],
      },
      { text: "3" },
    ]);
    const result = await runAgent(
      {
        model,
        system: "Use as ferramentas.",
        tools,
        allowlist: ["mcp_add", "mcp_echo"],
      },
      "some 1+2 via MCP",
    );
    assert.equal(result.text, "3");
    assert.deepEqual(
      result.tool_executions.map((e) => e.status),
      ["executed", "invalid_arguments"],
    );
    const toolMessage = result.messages.find((m) => m.role === "tool");
    assert.match(toolMessage?.content ?? "", /3/);
  } finally {
    await client.close();
  }
});

test("mcp servidor nosso: cliente conecta, lista só nível permitido e chama", async () => {
  const oursPath = join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "mcp-server-ours.mjs",
  );
  const client = await McpStdioClient.connect({
    command: process.execPath,
    args: [oursPath],
  });
  try {
    const tools = await client.listTools();
    // delete_all (nível 3) não é exposta com max_level default (1).
    assert.deepEqual(
      tools.map((t) => t.name),
      ["add"],
    );
    const sum = await client.callTool("add", { a: 40, b: 2 });
    assert.equal(sum.text, "42");
    const invalid = await client.callTool("add", { a: "quarenta" });
    assert.equal(invalid.is_error, true);
    const hidden = await client.callTool("delete_all", {});
    assert.equal(hidden.is_error, true);
  } finally {
    await client.close();
  }
});
