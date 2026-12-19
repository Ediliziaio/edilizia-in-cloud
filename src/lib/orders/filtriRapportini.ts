/**
 * Filtri dell'elenco dei rapportini della commessa (25/11/2026): stato, lavori o trasporti, mese, testo.
 *
 * «Trasporti» = il rapportino ha una voce di viaggio (chi vede le voci) oppure la descrizione parla di
 * trasporto, viaggio, carico/scarico: molti trasporti sono scritti solo a parole, sulle commesse dei cantieri.
 */
import type { TipoCampo } from "../../../supabase/functions/_shared/moduliCantiere";
import { regoleCampoComplete, rigaPassaRegole, type RegolaCampo, type RigaConCampi } from "@/lib/campo/campiElenco";
import type { StatoRapportino } from "@/lib/campo/rapportinoStato";

export type FiltroStato = "tutti" | StatoRapportino;
export type FiltroTipo = "tutti" | "lavori" | "trasporti";
export interface FiltriRapportini {
  stato: FiltroStato;
  tipo: FiltroTipo;
  mese: string;
  cerca: string;
  /**
   * Le regole sui campi propri dell'azienda (08/12/2026, Lotto 6). Qui ci sta anche una regola
   * a metà, perché è lo stato che il pannello sta scrivendo: chi filtra e chi conta i filtri
   * attivi guardano solo quelle complete, altrimenti l'elenco si direbbe filtrato senza esserlo.
   */
  campi: RegolaCampo[];
}
export const FILTRI_VUOTI: FiltriRapportini = { stato: "tutti", tipo: "tutti", mese: "", cerca: "", campi: [] };

/** Il tipo di un campo proprio per chiave: senza, le regole sui campi non si applicano. */
export type TipoDelCampo = (chiave: string) => TipoCampo | undefined;
const NESSUN_CAMPO: TipoDelCampo = () => undefined;

export interface RigaFiltrabile {
  id: string;
  data_lavoro?: string | null;
  descrizione_lavori?: string | null;
  note?: string | null;
  autore?: { first_name?: string | null; last_name?: string | null } | null;
}

const PAROLE_TRASPORTO = /(^|[^\p{L}])(trasport[oi]|viaggi[oi]|carico|scarico)([^\p{L}]|$)/iu;

export function rapportinoDiTrasporto(r: RigaFiltrabile, conViaggi: ReadonlySet<string>): boolean {
  return conViaggi.has(r.id) || PAROLE_TRASPORTO.test(r.descrizione_lavori ?? "");
}

export function filtriAttivi(f: FiltriRapportini, tipoCampo: TipoDelCampo = NESSUN_CAMPO): boolean {
  return f.stato !== "tutti" || f.tipo !== "tutti" || !!f.mese || !!f.cerca.trim()
    || regoleCampoComplete(f.campi ?? [], tipoCampo).length > 0;
}

export function filtraRapportini<T extends RigaFiltrabile & RigaConCampi>(
  righe: readonly T[],
  f: FiltriRapportini,
  statoDi: (r: T) => string,
  conViaggi: ReadonlySet<string>,
  tipoCampo: TipoDelCampo = NESSUN_CAMPO,
): T[] {
  const regole = regoleCampoComplete(f.campi ?? [], tipoCampo);
  const parole = f.cerca.trim().toLocaleLowerCase("it").split(/\s+/).filter(Boolean);
  return righe.filter((r) => {
    if (f.stato !== "tutti" && statoDi(r) !== f.stato) return false;
    if (f.tipo !== "tutti" && rapportinoDiTrasporto(r, conViaggi) !== (f.tipo === "trasporti")) return false;
    if (f.mese && (r.data_lavoro ?? "").slice(0, 7) !== f.mese) return false;
    if (parole.length) {
      const testo = [r.descrizione_lavori, r.note, r.autore?.first_name, r.autore?.last_name].filter(Boolean).join(" ").toLocaleLowerCase("it");
      if (!parole.every((p) => testo.includes(p))) return false;
    }
    if (regole.length && !rigaPassaRegole(r, regole, tipoCampo)) return false;
    return true;
  });
}
