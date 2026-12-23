import { TRANSIZIONI_STATO } from "@/lib/serramenti/statoLabels";
import { mapSerramentiStato, type UnifiedStato } from "./statoUnificato";
import type { SrStatoProgetto } from "@/types/serramenti";
import type { PreventivoTipo, UnifiedRow } from "@/components/marketing/preventivi/UnifiedPreventiviList";

const TABELLE: Partial<Record<PreventivoTipo, string>> = {
  classico: "quotes", serramenti: "sr_progetti", fotovoltaico: "fv_progetti",
  ristrutturazione: "rst_progetti", bagni: "bgn_progetti", tetti: "tet_progetti",
  climatizzazione: "clm_progetti", elettrico: "ele_progetti", termoidraulico: "idr_progetti",
  pavimenti: "pav_progetti", piscine: "pis_progetti",
};

export interface SpostamentoPreventivo {
  tabella: string;
  colonna: "status" | "stato";
  da: string;
  a: string;
  descrizione: string;
}

/** Riaprire un computo chiuso a mano: torna in bozza. «Inviata» rimetterebbe in funzione un link col documento di prima.
 *  Firmato, diventato commessa o rifiutato dal cliente: non si riapre. */
export function pianoRiaperturaComputo(quote: { status: string; signed_at: string | null; refused_at?: string | null } | null): SpostamentoPreventivo | null {
  if (!quote || quote.signed_at || quote.refused_at || !["accettata", "rifiutata"].includes(quote.status)) return null;
  return { tabella: "quotes", colonna: "status", da: quote.status, a: "bozza", descrizione: "Riapri" };
}

/** Solo operazioni già previste dal flusso del modulo o dall'azione «segna come perso».
 * Le firme, gli invii e i contratti si gestiscono nel loro documento. */
export function pianoSpostamentoPreventivo(riga: UnifiedRow, destinazione: UnifiedStato): SpostamentoPreventivo | null {
  if (destinazione === riga.stato_unif || riga.tipo === "computo") return null;
  // Un vinto senza firma si può riaprire (errore, o arriva il contratto da registrare su carta):
  // torna «In corso». Un vinto con la firma no: quello è un contratto.
  if (riga.stato_unif === "vinto") {
    if (!riga.senzaFirma || destinazione !== "in_corso") return null;
    // Già diventato commessa: non si riapre.
    if (riga.stato_raw !== (riga.tipo === "classico" ? "accettata" : "accettato")) return null;
    const tabella = TABELLE[riga.tipo];
    if (!tabella || riga.tipo === "fotovoltaico") return null;
    const classico = riga.tipo === "classico";
    return { tabella, colonna: classico ? "status" : "stato", da: riga.stato_raw, a: classico ? "inviata" : "consegnato", descrizione: "Riapri (togli il vinto senza firma)" };
  }
  const tabella = TABELLE[riga.tipo];
  if (!tabella) return null;
  if (riga.tipo === "serramenti") {
    const possibili = TRANSIZIONI_STATO[riga.stato_raw as SrStatoProgetto] ?? [];
    // La fase generica «In corso» non prova che il documento sia stato consegnato.
    const prossimo = riga.stato_raw === "bozza" && destinazione === "in_corso"
      ? possibili.find(t => t.next === "da_consegnare")
      : possibili.find(t => mapSerramentiStato(t.next) === destinazione);
    if (prossimo) return { tabella, colonna: "stato", da: riga.stato_raw, a: prossimo.next, descrizione: prossimo.label.replace(/^[✅❌]\s*/, "") };
  }
  // Un preventivo si vince anche senza firma nel sistema (accordo a voce, contratto fuori dall'app:
  // decisione del founder, 22/12/2026). Resta riconoscibile perché non ha la data di firma.
  // Il fotovoltaico no: lì «firmato» è il contratto, e va registrato con «Firmato su carta».
  if (destinazione === "vinto") {
    if (!["bozza", "in_corso"].includes(riga.stato_unif) || riga.tipo === "fotovoltaico") return null;
    return {
      tabella, colonna: riga.tipo === "classico" ? "status" : "stato", da: riga.stato_raw,
      a: riga.tipo === "classico" ? "accettata" : "accettato", descrizione: "Segna come vinto senza firma",
    };
  }
  if (destinazione !== "perso" || riga.stato_unif === "perso") return null;
  return {
    tabella, colonna: riga.tipo === "classico" ? "status" : "stato", da: riga.stato_raw,
    a: riga.tipo === "classico" ? "rifiutata" : riga.tipo === "fotovoltaico" ? "annullato" : "rifiutato",
    descrizione: "Segna come perso",
  };
}
