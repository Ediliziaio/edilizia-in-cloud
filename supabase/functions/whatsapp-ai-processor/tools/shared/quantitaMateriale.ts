// Come si scrive una riga di materiale per una persona (07/12/2026): «2 scatole di viti», mai
// «2 scatole scatole di viti» né «3 pz scatole di tasselli» (l'unità è già nella descrizione).

const UNITA_GENERICHE = new Set(["pz", "pz.", "pezzi", "pezzo", "n", "n.", "nr", "nr.", "unita", "unità"]);
const CONTENITORI = /^(?:scatol|sacc|sacch|rotol|secch|bancal|pacc|confezion|barattol|tanich|fust|cartucc|tubett|bobin|lastr|metr|mq|mc|kg|litr)/i;

export function rigaMateriale(m: { descrizione?: unknown; quantita?: unknown; unita_misura?: unknown }): string {
  const descrizione = String(m.descrizione ?? "").replace(/\s+/g, " ").trim();
  const unita = String(m.unita_misura ?? "").replace(/\s+/g, " ").trim();
  const giaDetta = !!unita && (descrizione.toLowerCase().startsWith(unita.toLowerCase()) ||
    (UNITA_GENERICHE.has(unita.toLowerCase()) && CONTENITORI.test(descrizione)));
  const quantita = typeof m.quantita === "number" && Number.isFinite(m.quantita) ? String(m.quantita).replace(".", ",") : "";
  return [quantita, giaDetta ? "" : unita, descrizione].filter(Boolean).join(" ");
}
