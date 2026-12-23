import {
  provideHttpClient,
  withFetch,
  withInterceptors,
} from "@angular/common/http";
import { bootstrapApplication } from "@angular/platform-browser";

// AETHER (aether-ds): registra os elementos aet-*. Tokens e estilos dos hosts
// entram via @import em src/styles.css; linguagem/tema/densidade são os
// atributos data-aether-* do src/index.html.
import "aether-ds";

import { AppComponent } from "./app/app.component";
import { errorInterceptor } from "./app/core/error.interceptor";

bootstrapApplication(AppComponent, {
  providers: [
    provideHttpClient(withFetch(), withInterceptors([errorInterceptor])),
  ],
}).catch((error: unknown) => {
  console.error(error);
});
