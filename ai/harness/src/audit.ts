/**
 * Auditoria persistida de cada execução do agente.
 *
 * Responde "quem respondeu isso, com qual modelo, chamou quais tools,
 * custou quanto, algum guardrail barrou?" — a trilha que um piloto pago
 * precisa. Entrada do usuário entra como hash+tamanho por padrão (PII fora
 * do log); quem precisa do texto guarda na conversa, não na auditoria.
 *
 * Sinks: memória (teste) e JSONL em arquivo (persistido, append-only).
 * Produção implementa a mesma interface sobre tabela do banco.
 *
 * @module @blueprints/ai-harness/audit
 */

import { createHash } from "node:crypto";
import { appendFile } from "node:fs/promises";
import type { ToolExecutionRecord } from "./agent.ts";
import type { ModelUsage } from "./types.ts";

export interface AuditRecord {
  readonly run_id: string;
  readonly at: string;
  readonly tenant_id: string | undefined;
  readonly actor: string | undefined;
  readonly provider: string;
  readonly model_id: string | undefined;
  readonly input_hash: string;
  readonly input_chars: number;
  readonly steps: number;
  readonly stopped_reason: string;
  readonly usage: ModelUsage;
  readonly latency_ms: number;
  readonly tool_executions: readonly ToolExecutionRecord[];
  /** Decisões de guardrail derivadas das execuções (recusas, suspeitas). */
  readonly guardrail_decisions: readonly string[];
  readonly output_validation_failures: readonly string[];
}

export interface AuditSink {
  readonly append: (record: AuditRecord) => Promise<void> | void;
}

export class InMemoryAuditSink implements AuditSink {
  readonly records: AuditRecord[] = [];

  append(record: AuditRecord): void {
    this.records.push(record);
  }

  forTenant(tenantId: string): readonly AuditRecord[] {
    return this.records.filter((record) => record.tenant_id === tenantId);
  }
}

/** Append-only JSONL: uma execução por linha, sobrevive a restart. */
export class JsonlFileAuditSink implements AuditSink {
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  async append(record: AuditRecord): Promise<void> {
    await appendFile(this.#path, `${JSON.stringify(record)}\n`, "utf8");
  }
}

export function hashInput(input: string): string {
  return createHash("sha256").update(input).digest("hex").slice(0, 16);
}

export function guardrailDecisionsOf(
  executions: readonly ToolExecutionRecord[],
): readonly string[] {
  const decisions: string[] = [];
  for (const execution of executions) {
    if (execution.status !== "executed") {
      decisions.push(`${execution.name}: ${execution.status}`);
    }
    if (execution.suspicious_output) {
      decisions.push(
        `${execution.name}: saída suspeita de indução (tratada como dado)`,
      );
    }
  }
  return decisions;
}
