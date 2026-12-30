/**
 * Chi ha lavorato su un cantiere in un giorno, letto dai rapportini: per la
 * testata della pagina del giornale. Stessa regola di `orePersoneRapportino`:
 * se il rapportino ha le presenze contano quelle (ditte escluse), se no
 * conta l'autore con le sue ore (straordinario compreso).
 */
export interface RapportinoPresenze {
  id: string;
  user_id?: string | null;
  dipendente_autore?: string;
  stato?: string | null;
  ore_lavorate?: unknown;
  ore_straordinario?: unknown;
  presenze?: unknown;
}

export interface PersonaDelGiorno {
  /** `dip:<employee_id>` oppure `utente:<user_id>`: la stessa persona in due rapportini si somma. */
  chiave: string;
  nome: string;
  ore: number;
  rapportiniIds: string[];
}

const numero = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** I rapportini rifiutati non dicono chi c'era. */
const contaRapportino = (r: RapportinoPresenze) => r.stato == null || r.stato === "inviato" || r.stato === "approvato";

export function personeDelGiorno(
  rapportini: RapportinoPresenze[],
  nomiAutori: Record<string, string> = {},
): PersonaDelGiorno[] {
  const persone = new Map<string, PersonaDelGiorno>();
  const aggiungi = (chiave: string, nome: string, ore: number, rapportinoId: string) => {
    const p = persone.get(chiave) ?? { chiave, nome, ore: 0, rapportiniIds: [] };
    p.ore += ore;
    if (!p.rapportiniIds.includes(rapportinoId)) p.rapportiniIds.push(rapportinoId);
    if (p.nome === "Senza nome" && nome !== "Senza nome") p.nome = nome;
    persone.set(chiave, p);
  };

  for (const r of rapportini) {
    if (!contaRapportino(r)) continue;
    const presenze = Array.isArray(r.presenze) ? (r.presenze as Array<Record<string, unknown>>) : [];
    if (presenze.length > 0) {
      for (const [indice,p] of presenze.entries()) {
        if (!p || (!p.employee_id && p.subappaltatore_id)) continue;
        // Gli omonimi senza anagrafica rimangono distinti, anche fra due rapporti.
        if (!p.employee_id && !String(p.nome ?? "").trim() && !numero(p.ore)) continue;
        const nome = typeof p.nome === "string" && p.nome.trim() ? p.nome.trim() : "Senza nome";
        aggiungi(p.employee_id ? `dip:${p.employee_id}` : `manuale:${r.id}:${indice}`, nome, numero(p.ore), r.id);
      }
      continue;
    }
    if (!r.user_id) continue;
    aggiungi(r.dipendente_autore ? `dip:${r.dipendente_autore}` : `utente:${r.user_id}`, nomiAutori[r.user_id]?.trim() || "Senza nome",
      numero(r.ore_lavorate) + numero(r.ore_straordinario), r.id);
  }

  return [...persone.values()]
    .map((p) => ({ ...p, ore: Math.round(p.ore * 100) / 100 }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "it"));
}

/** «8 h», «2,5 h». */
export function oreLeggibili(ore: number): string {
  return `${ore.toLocaleString("it-IT", { maximumFractionDigits: 2 })} h`;
}

/** Collega soltanto identità univoche, già limitate all’azienda dal chiamante. */
export function collegaAutori<T extends RapportinoPresenze>(righe: T[], dipendenti: {id:string; user_id:string|null}[]): T[] {
  const indice = new Map<string,string | undefined>();
  for (const d of dipendenti) if (d.user_id) indice.set(d.user_id, indice.has(d.user_id) ? undefined : d.id);
  return righe.map(r => ({...r, dipendente_autore: r.user_id ? indice.get(r.user_id) : undefined}));
}
