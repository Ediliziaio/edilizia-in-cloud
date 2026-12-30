import type { RigaRendiconto } from "./rendicontiGiornalieri";

const righe = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : [];

/** Non attribuire la quantità di una riga arbitraria se ci sono più corrispondenze. */
export function datoDichiarato(
  r: Pick<RigaRendiconto, "categoria" | "employee_id" | "subappaltatore_id" | "mezzo_id" | "fase_id" | "descrizione" | "unita">,
  fonte: {
    presenze: unknown;
    mezzi_usati: unknown;
    materiali_usati: unknown;
    ore_lavorate: unknown;
    ore_straordinario: unknown;
  },
) {
  const ora = (v: unknown) =>
    v != null && String(v).trim() !== "" && Number.isFinite(Number(v)) ? Number(v).toLocaleString("it-IT") + " h" : null;
  if (r.categoria === "manodopera") {
    const presenti = righe(fonte.presenze);
    if (!presenti.length && !r.subappaltatore_id) {
      // La tariffa può generare due righe. Mostra le componenti, senza imputare il totale a ciascuna.
      const ordinarie = ora(fonte.ore_lavorate);
      const extra = ora(fonte.ore_straordinario);
      if (Number(fonte.ore_straordinario) > 0) {
        if (!extra) return null;
        return ordinarie ? ordinarie + " + " + extra : extra;
      }
      return ordinarie;
    }
    // I nominativi manuali non hanno ID. Evita di attribuire le ore di un omonimo
    // o di una persona già collegata all'anagrafica.
    const nome = r.descrizione.trim();
    const persone = presenti.filter((p) => {
      if (r.employee_id) return p.employee_id === r.employee_id;
      if (r.subappaltatore_id) return !p.employee_id && p.subappaltatore_id === r.subappaltatore_id;
      return nome !== "" && typeof p.nome === "string" && p.nome.trim() === nome;
    });
    if (!r.employee_id && !r.subappaltatore_id && (persone[0]?.employee_id || persone[0]?.subappaltatore_id))
      return null;
    if (persone.length === 1) return ora(persone[0].ore);
  }
  if (r.categoria === "mezzo" && r.mezzo_id) {
    const mezzi = righe(fonte.mezzi_usati).filter((m) => (m.mezzo_id ?? m.id) === r.mezzo_id);
    if (mezzi.length === 1) return ora(mezzi[0].ore);
  }
  if (r.categoria === "materiale") {
    const voci = righe(fonte.materiali_usati).filter(
      (m) => m.nome === r.descrizione && m.unita === r.unita && (!r.fase_id || m.fase_id === r.fase_id),
    );
    if (voci.length === 1 && voci[0].quantita != null) return String(voci[0].quantita) + " " + r.unita;
  }
  return null;
}
