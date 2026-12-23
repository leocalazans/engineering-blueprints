/**
 * Servidor MCP (stdio) expondo tools do harness.
 *
 * O outro sentido do MCP: um runtime existente (ex.: tools de um SaaS)
 * expõe suas tools para clientes MCP externos com o mesmo contrato —
 * schema declarado, erro tratado, nada de tenant vindo de argumento
 * (tenant é do contexto de quem sobe o servidor, nunca do payload).
 *
 * Autenticação/transporte HTTP não estão aqui: stdio é processo local,
 * quem pode executar o processo já tem acesso. Servidor remoto exige
 * auth por token com escopo na borda — declarado, não fingido.
 *
 * @module @blueprints/ai-harness/mcp-server
 */

import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { validateArguments } from "./schema.ts";
import type { Tool } from "./types.ts";

export interface McpServerOptions {
  readonly tools: readonly Tool[];
  readonly name?: string;
  readonly version?: string;
  /** Tools acima deste nível não são expostas (default 1: só leitura). */
  readonly max_level?: 1 | 2 | 3;
}

interface JsonRpcRequest {
  readonly id?: number | string;
  readonly method?: string;
  readonly params?: Record<string, unknown>;
}

/** Handler puro (testável sem processo): request JSON-RPC → response ou undefined. */
export function createMcpServerHandler(
  options: McpServerOptions,
): (request: JsonRpcRequest) => Promise<Record<string, unknown> | undefined> {
  const maxLevel = options.max_level ?? 1;
  const exposed = options.tools.filter((tool) => (tool.level ?? 3) <= maxLevel);
  const byName = new Map(exposed.map((tool) => [tool.name, tool]));

  return async (request) => {
    const { id, method, params } = request;
    const reply = (result: unknown): Record<string, unknown> => ({
      jsonrpc: "2.0",
      id: id ?? null,
      result,
    });
    if (method === "initialize") {
      return reply({
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: {
          name: options.name ?? "blueprints-ai-harness",
          version: options.version ?? "0.1.0",
        },
      });
    }
    if (method === "notifications/initialized" || method === "ping") {
      return id === undefined ? undefined : reply({});
    }
    if (method === "tools/list") {
      return reply({
        tools: exposed.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.parameters,
        })),
      });
    }
    if (method === "tools/call") {
      const name = params?.["name"];
      const args =
        typeof params?.["arguments"] === "object" &&
        params["arguments"] !== null
          ? (params["arguments"] as Record<string, unknown>)
          : {};
      const tool = typeof name === "string" ? byName.get(name) : undefined;
      if (tool === undefined) {
        return reply({
          content: [
            { type: "text", text: `tool não exposta: ${String(name)}` },
          ],
          isError: true,
        });
      }
      const errors = validateArguments(tool.parameters, args);
      if (errors.length > 0) {
        return reply({
          content: [
            {
              type: "text",
              text: `argumentos inválidos: ${errors.join("; ")}`,
            },
          ],
          isError: true,
        });
      }
      try {
        const value = await tool.execute(args, {
          signal: new AbortController().signal,
        });
        return reply({
          content: [
            {
              type: "text",
              text: typeof value === "string" ? value : JSON.stringify(value),
            },
          ],
        });
      } catch (error) {
        return reply({
          content: [
            {
              type: "text",
              text: error instanceof Error ? error.message : "erro na tool",
            },
          ],
          isError: true,
        });
      }
    }
    if (id === undefined) return undefined;
    return {
      jsonrpc: "2.0",
      id,
      error: {
        code: -32601,
        message: `método não suportado: ${String(method)}`,
      },
    };
  };
}

/** Serve MCP sobre stdio (uma mensagem JSON por linha). */
export function serveMcpStdio(
  options: McpServerOptions & {
    readonly input?: Readable;
    readonly output?: Writable;
  },
): void {
  const handler = createMcpServerHandler(options);
  const output = options.output ?? process.stdout;
  const rl = createInterface({ input: options.input ?? process.stdin });
  rl.on("line", (line) => {
    if (line.trim().length === 0) return;
    let request: JsonRpcRequest;
    try {
      request = JSON.parse(line) as JsonRpcRequest;
    } catch {
      return;
    }
    void handler(request).then((response) => {
      if (response !== undefined) output.write(`${JSON.stringify(response)}\n`);
    });
  });
}
