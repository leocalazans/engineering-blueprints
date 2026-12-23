<?php

use App\Http\Controllers\HealthController;
use Illuminate\Support\Facades\Route;

// Prefixo /api é automático: GET /api/healthz
Route::get('/healthz', HealthController::class)->name('healthz');
Route::get('/readyz', HealthController::class)->name('readyz');
