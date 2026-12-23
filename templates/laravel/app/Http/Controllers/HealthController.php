<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;

/**
 * Health no formato do kernel (`packages/kernel/src/health.ts`):
 * { status, service, version, uptime_s, checks[] }.
 * `uptime_s` é 0: processo PHP-FPM/CLI não tem uptime de aplicação honesto
 * para reportar por request — não invente um número.
 */
class HealthController extends Controller
{
    public function __invoke(): JsonResponse
    {
        return response()->json([
            'status' => 'ok',
            'service' => config('app.name'),
            'version' => config('app.version', '0.0.0'),
            'uptime_s' => 0,
            'checks' => [
                ['name' => 'app', 'status' => 'ok', 'duration_ms' => 0],
            ],
        ]);
    }
}
