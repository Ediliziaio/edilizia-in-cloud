import type { RigaCosto } from "./righeCostoVoce";
import type { PrevisioneAFinire } from "./previsioneAFinire";

export function controlliProspetto(
  righe: RigaCosto[],
  fasi: ReadonlyMap<string, string>,
) {
  const quote = new Map<
    string,
    { somma: number; limite: number; numero: string; n: number }
  >();
  let fase = 0,
    fornitore = 0;
  for (const r of righe) {
    if (!r.cent || r.voce.startsWith("Reso ·")) continue;
    if (!r.fase || !fasi.has(r.fase)) fase++;
    if (
      (!r.soggetto?.trim() ||
        /^(senza fornitore|fornitore (da verificare|non disponibile|non indicato)|ditta non indicata)$/i.test(
          r.soggetto,
        )) &&
      !r.fatture?.some((f) => f.fornitore?.trim())
    )
      fornitore++;
    const docs = new Map(r.fatture?.map((d) => [d.id, d]));
    if (docs.size !== 1) continue;
    const [d] = docs.values();
    if (d.quota == null || !(Number(d.quota) > 0)) continue;
    const q = quote.get(d.id) ?? {
      somma: 0,
      limite: Math.round(Number(d.quota) * 100),
      numero: d.numero || "Senza numero",
      n: 0,
    };
    q.somma += r.cent;
    q.n++;
    quote.set(d.id, q);
  }
  return {
    fase,
    fornitore,
    eccessi: [...quote.values()].filter((q) => q.n > 1 && q.somma > q.limite),
  };
}

export function impattiMargine(
  p: PrevisioneAFinire,
  periodo: "consuntivo" | "finale",
) {
  const ricavo = p.ricavi[periodo];
  if (
    ricavo == null ||
    p.ricavi.budget == null ||
    p.margineDiretto.budget == null ||
    p.margineDiretto[periodo] == null
  )
    return [];
  const cent = (v: number) => Math.round(v * 100);
  const righe = [
    {
      key: "totale-ricavi",
      label: "Ricavi",
      cent: cent(ricavo) - cent(p.ricavi.budget),
    },
    ...p.voci.map((v) => ({
      key: v.key,
      label: v.label,
      cent: cent(v.budget ?? 0) - cent(v[periodo] ?? 0),
    })),
  ];
  return righe
    .filter((r) => r.cent !== 0)
    .sort((a, b) => Math.abs(b.cent) - Math.abs(a.cent));
}
