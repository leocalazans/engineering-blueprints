import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Lê todos os templates com `.blueprint.json` válido.
 * O manifesto é o contrato do template com o CLI.
 */
export async function loadCatalog(templatesDir) {
  let entries;
  try {
    entries = await readdir(templatesDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const catalog = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(templatesDir, entry.name);
    try {
      const raw = await readFile(path.join(dir, ".blueprint.json"), "utf8");
      const manifest = JSON.parse(raw);
      catalog.push({
        name: manifest.name ?? entry.name,
        dir,
        status: manifest.status,
        stack: manifest.stack,
        features: manifest.features ?? [],
        overlays: manifest.overlays ?? {},
        // Passos pós-geração próprios do template (ex.: Laravel precisa de
        // composer/artisan, não só npm). Sem isto, o bp usa o padrão npm.
        nextSteps: Array.isArray(manifest.next_steps)
          ? manifest.next_steps
          : [],
      });
    } catch {
      // diretório sem manifesto: ignorado de propósito
    }
  }

  return catalog.sort((a, b) => a.name.localeCompare(b.name));
}
