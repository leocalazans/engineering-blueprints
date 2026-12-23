/**
 * Plataforma: barramento de eventos de domínio + outbox em memória.
 *
 * É a fatia executável do padrão event-driven dentro do monólito: o módulo
 * grava o evento no outbox na mesma "transação" (aqui, mesma operação em
 * memória) e o relay entrega aos assinantes com dedup por `event_id`
 * (at-least-once + consumidor idempotente). Broker de verdade (fila/DLQ)
 * é o passo de extração — ver architecture/event-driven.
 *
 * @module example-modular-monolith/platform/events
 */

export interface DomainEvent<TPayload = Readonly<Record<string, unknown>>> {
  readonly event_id: string;
  readonly event_type: string;
  readonly occurred_at: string;
  readonly tenant_id: string;
  readonly producer: string;
  readonly payload: TPayload;
}

export type EventHandler = (event: DomainEvent) => Promise<void> | void;

let sequence = 0;

export function makeEvent<TPayload>(
  eventType: string,
  tenantId: string,
  producer: string,
  payload: TPayload,
): DomainEvent<TPayload> {
  sequence += 1;
  return {
    event_id: `evt_${Date.now().toString(36)}_${sequence}`,
    event_type: eventType,
    occurred_at: new Date().toISOString(),
    tenant_id: tenantId,
    producer,
    payload,
  };
}

export class EventBus {
  readonly #handlers = new Map<string, EventHandler[]>();
  readonly #outbox: DomainEvent[] = [];
  readonly #delivered = new Set<string>();

  subscribe(eventType: string, handler: EventHandler): void {
    const list = this.#handlers.get(eventType) ?? [];
    list.push(handler);
    this.#handlers.set(eventType, list);
  }

  /** Grava no outbox. Entrega é do relay (`drain`), não do produtor. */
  publish(event: DomainEvent): void {
    this.#outbox.push(event);
  }

  get pending(): number {
    return this.#outbox.length;
  }

  /**
   * Relay: entrega cada evento pendente uma vez por assinante. Reentregar
   * o mesmo `event_id` (retry do relay) não reprocessa: dedup aqui e
   * idempotência no consumidor (billing) são as duas linhas.
   */
  async drain(): Promise<number> {
    let delivered = 0;
    while (this.#outbox.length > 0) {
      const event = this.#outbox.shift() as DomainEvent;
      if (this.#delivered.has(event.event_id)) continue;
      this.#delivered.add(event.event_id);
      for (const handler of this.#handlers.get(event.event_type) ?? []) {
        await handler(event);
      }
      delivered += 1;
    }
    return delivered;
  }

  /** Simula reentrega (relay que caiu depois de entregar, antes de confirmar). */
  async redeliver(event: DomainEvent): Promise<void> {
    this.#delivered.delete(event.event_id);
    this.#outbox.push(event);
    await this.drain();
  }
}
