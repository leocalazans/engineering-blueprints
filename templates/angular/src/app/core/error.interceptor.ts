import {
  HttpErrorResponse,
  type HttpInterceptorFn,
} from "@angular/common/http";
import { catchError, throwError } from "rxjs";

import { ApiError, isEnvelope } from "./api";

/**
 * Único lugar que traduz resposta de erro em `ApiError` (envelope do kernel).
 * Erro fora do envelope vira `Error` genérico com o status — nunca um formato
 * paralelo inventado no componente.
 */
export const errorInterceptor: HttpInterceptorFn = (request, next) =>
  next(request).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && isEnvelope(error.error)) {
        return throwError(() => new ApiError(error.error));
      }
      if (error instanceof HttpErrorResponse) {
        return throwError(
          () => new Error(`Falha ${error.status} em ${request.url}`),
        );
      }
      return throwError(() => error);
    }),
  );
