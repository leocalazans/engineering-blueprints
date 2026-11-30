/**
 * Vocabulário único de identidade e autorização.
 *
 * `sub`, `tenant_id`, `scopes`, `exp`, `iss` — sem sinônimos em nenhum serviço.
 *
 * @module @blueprints/kernel/auth
 */

import { AppError, forbidden, unauthorized } from './errors.ts';

export interface Claims {
  /** Identificador do sujeito (usuário, serviço). */
  readonly sub: string;
  /** Inquilino. Obrigatório: todo recurso é multi-tenant até prova em contrário. */
  readonly tenant_id: string;
  /** Permissões. `*` concede tudo; `reports:*` concede `reports:read`, `reports:write`, etc. */
  readonly scopes: readonly string[];
  /** Expiração, em segundos desde a época. */
  readonly exp: number;
  readonly iss: string;
  readonly iat?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Valida um payload (JWT decodificado ou contexto interno) e devolve `Claims`.
 * Lança `AppError` `unauthorized` — nunca `TypeError`.
 */
export function parseClaims(payload: unknown): Claims {
  if (!isRecord(payload)) throw unauthorized('Claims ausentes ou malformadas.');

  const { sub, tenant_id, scopes, exp, iss, iat } = payload;

  if (typeof sub !== 'string' || sub.length === 0) {
    throw unauthorized('Claim `sub` inválida.');
  }
  if (typeof tenant_id !== 'string' || tenant_id.length === 0) {
    throw unauthorized('Claim `tenant_id` inválida.');
  }
  if (typeof exp !== 'number' || !Number.isFinite(exp)) {
    throw unauthorized('Claim `exp` inválida.');
  }
  if (typeof iss !== 'string' || iss.length === 0) {
    throw unauthorized('Claim `iss` inválida.');
  }

  let parsedScopes: readonly string[];
  if (scopes === undefined) {
    parsedScopes = [];
  } else if (Array.isArray(scopes) && scopes.every((s): s is string => typeof s === 'string')) {
    parsedScopes = scopes;
  } else {
    throw unauthorized('Claim `scopes` deve ser uma lista de strings.');
  }

  const claims: Claims = {
    sub,
    tenant_id,
    scopes: parsedScopes,
    exp,
    iss,
    ...(typeof iat === 'number' ? { iat } : {}),
  };
  return claims;
}

/** `nowSeconds` injetável para teste. */
export function isExpired(claims: Claims, nowSeconds: number = Math.floor(Date.now() / 1000)): boolean {
  return claims.exp <= nowSeconds;
}

/** Lança `unauthorized` se expirado (com 30s de tolerância de relógio). */
export function assertNotExpired(claims: Claims, nowSeconds?: number): void {
  const now = nowSeconds ?? Math.floor(Date.now() / 1000);
  if (isExpired(claims, now - 30)) {
    throw unauthorized('Sessão expirada.', { publicMessage: 'Sessão expirada. Faça login novamente.' });
  }
}

/** Um scope concedido cobre o exigido? `*` cobre tudo; `a:*` cobre `a:*`, `a:b`, `a:b:c`. */
export function scopeMatches(granted: string, required: string): boolean {
  if (granted === '*') return true;
  if (granted === required) return true;
  if (granted.endsWith(':*')) {
    const prefix = granted.slice(0, -1); // mantém o ':'
    return required.startsWith(prefix);
  }
  return false;
}

export function hasScope(claims: Claims, required: string | readonly string[], mode: 'any' | 'all' = 'all'): boolean {
  const list = typeof required === 'string' ? [required] : required;
  if (list.length === 0) return true;
  const check = (r: string): boolean => claims.scopes.some((g) => scopeMatches(g, r));
  return mode === 'all' ? list.every(check) : list.some(check);
}

/** Lança `forbidden` com o scope faltante no detalhe — sem revelar a lista completa. */
export function assertScope(
  claims: Claims,
  required: string | readonly string[],
  mode: 'any' | 'all' = 'all',
): void {
  if (hasScope(claims, required, mode)) return;
  const list = typeof required === 'string' ? [required] : required;
  const missing = list.filter((r) => !claims.scopes.some((g) => scopeMatches(g, r)));
  throw new AppError('forbidden', `Scope ausente: ${missing.join(', ')}`, {
    publicMessage: 'Você não tem permissão para esta ação.',
    details: missing.map((scope) => ({ field: 'scope', issue: 'ausente', meta: { scope } })),
  });
}

/**
 * Garante que o recurso pertence ao tenant das claims.
 * Chame isto em **toda** leitura por id — é a defesa contra IDOR.
 */
export function assertTenant(claims: Claims, resourceTenantId: string): void {
  if (claims.tenant_id !== resourceTenantId) {
    throw forbidden('Acesso a recurso de outro tenant.', {
      publicMessage: 'Recurso não encontrado.',
    });
  }
}
