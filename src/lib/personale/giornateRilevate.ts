import type { GiornataWithProfilo } from "@/hooks/useGiornate";
import type { RigaMensile } from "./hrMensile";

/**
 * Le giornate che il sistema ha RILEVATO, non solo quelle consolidate in `hr_giornate`.
 *
 * Fino al 12/12/2026 «Giornate HR» leggeva soltanto `hr_giornate`, che si riempie da
 * timbrature, orario teorico e registrazioni manuali. Le ore dei rapportini di cantiere
 * non ci arrivano mai: Alex Casagranda aveva 16 ore su O-0050, visibili nel cantiere e in
 * «Ore per cantiere», e zero giornate nel riepilogo del personale e nell'export per il
 * consulente. Qui le due fonti si incontrano, senza sommarsi: una giornata resta una
 * giornata, con le sue evidenze.
 */
export interface GiornataRilevata extends GiornataWithProfilo {
  /** true se esiste la riga in `hr_giornate`. Altrimenti la giornata è solo rilevata. */
  consolidata: boolean;
  /** Ore di cantiere approvate attribuite alla persona in quel giorno. */
  oreCantiere: number;
  /** Ore di cantiere ancora da approvare. */
  oreCantiereAttesa: number;
  /** Quanti rapportini compongono la giornata. */
  rapportini: number;
}

export const STATO_DA_CONSOLIDARE = "da_consolidare";

const somma = (valori: number[]) => valori.reduce((n, v) => (Math.round(n * 100) + Math.round(v * 100)) / 100, 0);

/**
 * Una riga per persona e giornata. Le giornate consolidate conservano i loro valori HR e
 * guadagnano le ore di cantiere; quelle solo rilevate nascono con stato «da_consolidare»
 * e zero ore HR, perché nessuna ora viene inventata.
 */
export function giornateRilevate(righe: readonly RigaMensile[]): GiornataRilevata[] {
  const fuori: GiornataRilevata[] = [];
  for (const { persona, celle } of righe) {
    for (const [data, cella] of celle) {
      const approvate = somma(cella.oreCantiere.filter(r => !r.pending).map(r => r.hours));
      const attesa = somma(cella.oreCantiere.filter(r => r.pending).map(r => r.hours));
      const rapportini = new Set(cella.oreCantiere.map(r => r.reportId)).size;
      const comune = { consolidata: !!cella.giornata, oreCantiere: approvate, oreCantiereAttesa: attesa, rapportini };
      if (cella.giornata) {
        fuori.push({ ...cella.giornata, ...comune });
        continue;
      }
      if (!cella.oreCantiere.length) continue;
      fuori.push({
        ...comune,
        id: `rilevata:${persona.id}:${data}`,
        company_id: "",
        profilo_id: persona.id,
        data,
        stato: STATO_DA_CONSOLIDARE as GiornataWithProfilo["stato"],
        ore_previste: 0,
        ore_lavorate: 0,
        ore_straordinario: 0,
        ore_pausa: 0,
        ore_mancanti: 0,
        ore_assenza: null,
        prima_entrata: null,
        ultima_uscita: null,
        note: null,
        anomalia: false,
        anomalia_motivo: null,
        bloccata: false,
        created_at: "",
        updated_at: "",
        profilo_nome: persona.nome,
        profilo_cognome: persona.cognome,
        profilo_colore: "#0EA5E9",
        profilo_mansione: persona.mansione ?? null,
        profilo_reparto: persona.reparto,
      });
    }
  }
  return fuori.sort((a, b) => a.data.localeCompare(b.data) ||
    `${a.profilo_cognome} ${a.profilo_nome}`.localeCompare(`${b.profilo_cognome} ${b.profilo_nome}`, "it"));
}

/** Da dove arriva la giornata, detto come lo direbbe il titolare. */
export function fonteGiornata(row: GiornataRilevata, source?: string | null): string {
  if (!row.consolidata) {
    return row.oreCantiere > 0 && row.oreCantiereAttesa > 0 ? "Rapportino · in parte da approvare"
      : row.oreCantiereAttesa > 0 ? "Rapportino · da approvare" : "Rapportino · approvato";
  }
  const base = source === "orario" ? "Orario contrattuale"
    : source === "hr_richiesta" ? "Richiesta HR"
    : source === "manual" ? "Registrazione manuale"
    : row.prima_entrata || row.ultima_uscita ? "Timbrature" : "Giornata HR";
  return row.rapportini > 0 ? `${base} · con rapportino` : base;
}
