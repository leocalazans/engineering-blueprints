<?php

namespace App\Support;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

/**
 * Envelope de erro do kernel (`packages/kernel/src/errors.ts`):
 * { error: { code, message, request_id, retryable, details[] }, meta }.
 * É o único formato de erro de API deste template.
 */
class ApiExceptionRenderer
{
    public static function render(Throwable $e, Request $request): JsonResponse
    {
        $status = $e instanceof HttpExceptionInterface ? $e->getStatusCode() : 500;

        if ($e instanceof ValidationException) {
            $status = 422;
        }

        $details = [];
        if ($e instanceof ValidationException) {
            foreach ($e->errors() as $field => $messages) {
                foreach ($messages as $message) {
                    $details[] = ['field' => $field, 'issue' => $message];
                }
            }
        }

        // Em produção, erro 500 não vaza mensagem interna.
        $message = $status >= 500 && ! config('app.debug')
            ? 'Erro interno.'
            : ($e->getMessage() !== '' ? $e->getMessage() : 'Erro inesperado.');

        return response()->json([
            'error' => [
                'code' => self::codeFor($status),
                'message' => $message,
                'request_id' => $request->header('X-Request-Id') ?? (string) Str::uuid(),
                'retryable' => $status >= 500,
                'details' => $details,
            ],
            'meta' => [
                'service' => config('app.name'),
                'version' => config('app.version', '0.0.0'),
                'at' => now()->toIso8601String(),
            ],
        ], $status);
    }

    private static function codeFor(int $status): string
    {
        return match ($status) {
            400 => 'bad_request',
            401 => 'unauthorized',
            403 => 'forbidden',
            404 => 'not_found',
            409 => 'conflict',
            422 => 'validation_failed',
            429 => 'rate_limited',
            default => $status >= 500 ? 'internal_error' : 'http_error',
        };
    }
}
