/**
 * Quando un piano sposta una fase, le sue sottofasi non ancora iniziate la
 * seguono degli stessi giorni LAVORATIVI (calendario dell'azienda), e restano
 * dentro le nuove date della fase (07/12/2026, «applica piano» del bot).
 * Le sottofasi già iniziate o fatte non si toccano. Funzione pura.
 */
import { lavorativiTra, spostaLavorativi, type CalendarioCantiere } from "../silvio-commessa/calendario.ts";

export interface FaseSpostata { id: string; prima: string | null; dal: string; al: string }
export interface SottofaseDaSpostare { id: string; fase: string; inizio: string | null; fine: string | null; iniziata: boolean }
export interface SottofaseSpostata { id: string; inizio: string; fine: string }

export function sottofasiSpostate(
  fasi: FaseSpostata[],
  sottofasi: SottofaseDaSpostare[],
  cal: CalendarioCantiere,
): SottofaseSpostata[] {
  const perFase = new Map(fasi.map((f) => [f.id, f]));
  const out: SottofaseSpostata[] = [];
  for (const s of sottofasi) {
    const f = perFase.get(s.fase);
    if (!f || s.iniziata || !s.inizio || !s.fine) continue;
    const passo = f.prima ? lavorativiTra(f.prima, f.dal, cal) : 0;
    let inizio = passo ? spostaLavorativi(s.inizio, passo, cal) : s.inizio;
    let fine = passo ? spostaLavorativi(s.fine, passo, cal) : s.fine;
    // Dentro la fase: mai prima del suo inizio, mai dopo la sua fine.
    if (inizio < f.dal) inizio = f.dal;
    if (inizio > f.al) inizio = f.al;
    if (fine > f.al) fine = f.al;
    if (fine < inizio) fine = inizio;
    if (inizio !== s.inizio || fine !== s.fine) out.push({ id: s.id, inizio, fine });
  }
  return out;
}
