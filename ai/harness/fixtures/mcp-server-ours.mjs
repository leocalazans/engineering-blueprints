#!/usr/bin/env node
// Servidor MCP usando a implementação do próprio harness (src/mcp-server.ts),
// para provar cliente ↔ servidor nossos de ponta a ponta via stdio.
import { serveMcpStdio } from "../src/mcp-server.ts";

serveMcpStdio({
  name: "fixture-harness-mcp",
  tools: [
    {
      name: "add",
      level: 1,
      description: "Soma dois números.",
      parameters: {
        type: "object",
        properties: { a: { type: "number" }, b: { type: "number" } },
        required: ["a", "b"],
        additionalProperties: false,
      },
      execute: (args) => Number(args.a) + Number(args.b),
    },
    {
      name: "delete_all",
      level: 3,
      description: "Nunca exposta com max_level default (1).",
      parameters: { type: "object", properties: {} },
      execute: () => "apagado",
    },
  ],
});
