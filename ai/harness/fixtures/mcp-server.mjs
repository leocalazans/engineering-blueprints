#!/usr/bin/env node
// Servidor MCP mínimo (stdio, JSON-RPC por linha) para provar o cliente.
// Implementa initialize, tools/list e tools/call com duas tools: add e echo.
import { createInterface } from "node:readline";

const tools = [
  {
    name: "add",
    description: "Soma dois números.",
    inputSchema: {
      type: "object",
      properties: { a: { type: "number" }, b: { type: "number" } },
      required: ["a", "b"],
      additionalProperties: false,
    },
  },
  {
    name: "echo",
    description: "Devolve o texto recebido.",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
      additionalProperties: false,
    },
  },
];

function send(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (line.trim().length === 0) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = message;
  if (method === "initialize") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "fixture-mcp", version: "0.1.0" },
      },
    });
  } else if (method === "tools/list") {
    send({ jsonrpc: "2.0", id, result: { tools } });
  } else if (method === "tools/call") {
    const args = params?.arguments ?? {};
    if (params?.name === "add") {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            { type: "text", text: String(Number(args.a) + Number(args.b)) },
          ],
        },
      });
    } else if (params?.name === "echo") {
      send({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: String(args.text ?? "") }] },
      });
    } else {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            { type: "text", text: `tool desconhecida: ${params?.name}` },
          ],
          isError: true,
        },
      });
    }
  } else if (id !== undefined) {
    send({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `método não suportado: ${method}` },
    });
  }
});
