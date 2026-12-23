import {
  ChangeDetectionStrategy,
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";

import { ApiError, ApiService, type HealthReport } from "./core/api";

type State =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly report: HealthReport }
  | {
      readonly kind: "error";
      readonly message: string;
      readonly code: string;
      readonly requestId: string;
    };

@Component({
  selector: "app-root",
  standalone: true,
  // Elementos aet-* do AETHER são Web Components, não componentes Angular.
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: "./app.component.html",
})
export class AppComponent {
  private readonly api = inject(ApiService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly state = signal<State>({ kind: "loading" });
  protected readonly report = computed<HealthReport | null>(() => {
    const current = this.state();
    return current.kind === "ready" ? current.report : null;
  });
  protected readonly failure = computed(() => {
    const current = this.state();
    return current.kind === "error" ? current : null;
  });

  constructor() {
    this.load();
  }

  protected badgeVariant(status: HealthReport["status"]): string {
    return { ok: "success", degraded: "warning", down: "danger" }[status];
  }

  protected load(): void {
    this.state.set({ kind: "loading" });
    this.api
      .fetchHealth()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (report) => this.state.set({ kind: "ready", report }),
        error: (error: unknown) => {
          this.state.set(
            error instanceof ApiError
              ? {
                  kind: "error",
                  message: error.message,
                  code: error.code,
                  requestId: error.requestId,
                }
              : {
                  kind: "error",
                  message:
                    error instanceof Error
                      ? error.message
                      : "Erro desconhecido",
                  code: "network_error",
                  requestId: "—",
                },
          );
        },
      });
  }
}
