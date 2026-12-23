// AETHER (aether-ds): registra os elementos aet-*. Tokens e estilos dos
// hosts entram via @import em resources/css/app.css; linguagem/tema/densidade
// são os atributos data-aether-* do layouts/app.blade.php.
import "aether-ds";

/**
 * Único ponto de fetch do front. Erro do backend chega no envelope do kernel:
 * { error: { code, message, request_id, ... }, meta }.
 */
async function fetchHealth() {
  const response = await fetch("/api/healthz", {
    headers: { accept: "application/json" },
  });
  const body = await response.json().catch(() => null);

  if (!response.ok) {
    const error = body?.error;
    throw {
      message: error?.message ?? `Falha ${response.status} em /api/healthz`,
      code: error?.code ?? "http_error",
      requestId: error?.request_id ?? "—",
    };
  }
  return body;
}

const BADGE_VARIANT = { ok: "success", degraded: "warning", down: "danger" };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function load() {
  const container = document.getElementById("health");
  const retry = document.getElementById("health-retry");
  if (!container) return;

  retry?.setAttribute("loading", "");
  container.replaceChildren(el("p", "status-row", "Consultando /api/healthz…"));

  try {
    const report = await fetchHealth();
    const row = el("p", "status-row");
    const badge = el("aet-badge", "", report.status);
    badge.setAttribute("variant", BADGE_VARIANT[report.status] ?? "neutral");
    badge.setAttribute("dot", "");
    row.append(
      badge,
      document.createTextNode(
        `${report.service} v${report.version} · uptime ${report.uptime_s}s`,
      ),
    );

    const checks = el("ul", "checks");
    for (const check of report.checks ?? []) {
      const item = el("li");
      item.append(
        el("code", "", check.name),
        document.createTextNode(` — ${check.status} (${check.duration_ms}ms)`),
      );
      checks.append(item);
    }
    container.replaceChildren(row, checks);
  } catch (error) {
    const alert = el("aet-alert");
    alert.setAttribute("variant", "danger");
    alert.setAttribute("title", "API indisponível");
    const meta = el("p", "muted");
    meta.append(
      el("code", "", error.code),
      document.createTextNode(" · request "),
      el("code", "", error.requestId),
    );
    alert.append(el("p", "", error.message), meta);
    container.replaceChildren(alert);
  } finally {
    retry?.removeAttribute("loading");
  }
}

document.getElementById("health-retry")?.addEventListener("click", load);
load();
