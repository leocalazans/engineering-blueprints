/**
 * Cliente MCP (Model Context Protocol) sobre stdio.
 *
 * Implementação mínima e honesta do protocolo: JSON-RPC 2.0, uma mensagem
 * por linha, handshake `initialize` → `notifications/initialized`,
 * `tools/list` e `tools/call`. É o transporte que servidores MCP locais
 * usam (processo filho). Transporte HTTP/SSE não está implementado — está
 * declarado como limite no README, não fingido.
 *
 * Tools MCP viram `Tool` do harness via `mcpTools()`, então allowlist,
 * validação, timeout e budget valem igual para tool local e tool MCP.
 *
 * @module @blueprints/ai-harness/mcp
 */

import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { upstreamError } from "@blueprints/kernel/errors";
import type { AutonomyLevel, JsonSchema, Tool } from "./types.ts";

export interface McpToolInfo {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonSchema;
}

export interface McpClientOptions {
  readonly command: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly cwd?: string;
  readonly timeout_ms?: number;
  readonly client_name?: string;
}

interface Pending {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

export class McpStdioClient {
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #timeoutMs: number;
  readonly #pending = new Map<number, Pending>();
  #nextId = 1;
  #buffer = "";
  #closed = false;
  #stderrTail = "";

  private constructor(
    child: ChildProcessWithoutNullStreams,
    timeoutMs: number,
  ) {
    this.#child = child;
    this.#timeoutMs = timeoutMs;
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => this.#onData(chunk));
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      this.#stderrTail = (this.#stderrTail + chunk).slice(-2_000);
    });
    child.on("exit", (code) => {
      this.#closed = true;
      const error = upstreamError(
        `Servidor MCP encerrou (código ${code ?? "sinal"}). stderr: ${this.#stderrTail.trim().slice(-500)}`,
      );
      for (const pending of this.#pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(error);
      }
      this.#pending.clear();
    });
  }

  /** Sobe o processo, faz o handshake e devolve o cliente pronto. */
  static async connect(options: McpClientOptions): Promise<McpStdioClient> {
    const child = spawn(options.command, [...(options.args ?? [])], {
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      env: { ...process.env, ...options.env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const client = new McpStdioClient(child, options.timeout_ms ?? 10_000);
    try {
      await client.#request("initialize", {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: {
          name: options.client_name ?? "blueprints-ai-harness",
          version: "0.1.0",
        },
      });
      client.#notify("notifications/initialized", {});
    } catch (error) {
      await client.close().catch(() => undefined);
      throw error;
    }
    return client;
  }

  async listTools(): Promise<readonly McpToolInfo[]> {
    const result = await this.#request("tools/list", {});
    if (typeof result !== "object" || result === null) {
      throw upstreamError("MCP tools/list: resultado inválido.");
    }
    const tools = (result as Record<string, unknown>)["tools"];
    if (!Array.isArray(tools))
      throw upstreamError("MCP tools/list: sem lista de tools.");
    return tools.flatMap((entry): McpToolInfo[] => {
      if (typeof entry !== "object" || entry === null) return [];
      const record = entry as Record<string, unknown>;
      if (typeof record["name"] !== "string") return [];
      const schema = record["inputSchema"];
      return [
        {
          name: record["name"],
          description:
            typeof record["description"] === "string"
              ? record["description"]
              : "",
          inputSchema:
            typeof schema === "object" && schema !== null
              ? (schema as JsonSchema)
              : { type: "object", properties: {} },
        },
      ];
    });
  }

  /** Chama uma tool MCP e devolve o texto concatenado dos content parts. */
  async callTool(
    name: string,
    args: Readonly<Record<string, unknown>>,
  ): Promise<{ readonly text: string; readonly is_error: boolean }> {
    const result = await this.#request("tools/call", { name, arguments: args });
    if (typeof result !== "object" || result === null) {
      throw upstreamError(`MCP tools/call ${name}: resultado inválido.`);
    }
    const record = result as Record<string, unknown>;
    const content = record["content"];
    const parts: string[] = [];
    if (Array.isArray(content)) {
      for (const part of content) {
        if (typeof part !== "object" || part === null) continue;
        const partRecord = part as Record<string, unknown>;
        if (
          partRecord["type"] === "text" &&
          typeof partRecord["text"] === "string"
        ) {
          parts.push(partRecord["text"]);
        } else {
          parts.push(JSON.stringify(partRecord));
        }
      }
    }
    return { text: parts.join("\n"), is_error: record["isError"] === true };
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    this.#child.stdin.end();
    await Promise.race([
      new Promise<void>((resolve) => this.#child.once("exit", () => resolve())),
      new Promise<void>((resolve) =>
        setTimeout(() => {
          this.#child.kill("SIGKILL");
          resolve();
        }, 2_000).unref?.(),
      ),
    ]);
  }

  #onData(chunk: string): void {
    this.#buffer += chunk;
    let newline = this.#buffer.indexOf("\n");
    while (newline >= 0) {
      const line = this.#buffer.slice(0, newline).trim();
      this.#buffer = this.#buffer.slice(newline + 1);
      newline = this.#buffer.indexOf("\n");
      if (line.length === 0) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue; // linha não-JSON do servidor: ignora, não derruba o cliente
      }
      if (typeof parsed !== "object" || parsed === null) continue;
      const record = parsed as Record<string, unknown>;
      const id = record["id"];
      if (typeof id !== "number") continue; // notificação do servidor
      const pending = this.#pending.get(id);
      if (pending === undefined) continue;
      this.#pending.delete(id);
      clearTimeout(pending.timer);
      const error = record["error"];
      if (typeof error === "object" && error !== null) {
        const message = (error as Record<string, unknown>)["message"];
        pending.reject(
          upstreamError(
            `MCP erro: ${typeof message === "string" ? message : "desconhecido"}`,
          ),
        );
      } else {
        pending.resolve(record["result"]);
      }
    }
  }

  #send(payload: Record<string, unknown>): void {
    if (this.#closed) throw upstreamError("Cliente MCP já encerrado.");
    this.#child.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  #notify(method: string, params: Record<string, unknown>): void {
    this.#send({ jsonrpc: "2.0", method, params });
  }

  #request(method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = this.#nextId;
    this.#nextId += 1;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(
          upstreamError(`MCP ${method}: timeout após ${this.#timeoutMs}ms.`),
        );
      }, this.#timeoutMs);
      timer.unref?.();
      this.#pending.set(id, { resolve, reject, timer });
      try {
        this.#send({ jsonrpc: "2.0", id, method, params });
      } catch (error) {
        this.#pending.delete(id);
        clearTimeout(timer);
        reject(
          error instanceof Error
            ? error
            : upstreamError("Falha ao enviar ao MCP."),
        );
      }
    });
  }
}

/**
 * Converte as tools de um servidor MCP em `Tool` do harness.
 * `prefix` evita colisão com tools locais (ex.: `mcp_`).
 */
export async function mcpTools(
  client: McpStdioClient,
  options: { readonly prefix?: string; readonly level?: AutonomyLevel } = {},
): Promise<readonly Tool[]> {
  const prefix = options.prefix ?? "";
  const infos = await client.listTools();
  return infos.map((info) => ({
    name: `${prefix}${info.name}`,
    // Servidor MCP é código de terceiro: nível 3 até você declarar confiança.
    level: options.level ?? 3,
    description: info.description,
    parameters: info.inputSchema,
    execute: async (
      args: Readonly<Record<string, unknown>>,
    ): Promise<string> => {
      const result = await client.callTool(info.name, args);
      if (result.is_error)
        throw new Error(result.text || `tool MCP ${info.name} falhou`);
      return result.text;
    },
  }));
}
