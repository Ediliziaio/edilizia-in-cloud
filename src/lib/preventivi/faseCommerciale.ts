import { normalizzaStatoPreventivo } from "../../../supabase/functions/_shared/statoPreventivo";
import { mapClassicoStato } from "./statoUnificato";

export const fasi = {
  pronto: "Pronto da inviare",
  inviato: "Inviato al cliente",
  trattativa: "In trattativa",
  attesa: "In attesa di risposta",
};
export type Fase = keyof typeof fasi | "automatico";

/**
 * Lo stato da cui parte la fase «automatica» di un preventivatore (22/12/2026), uno solo per elenco, popup e
 * testata: comanda il documento mandato al cliente; senza, il progetto. «Da consegnare» è pronto, non inviato.
 */
export function statoDocumentoModulo(statoProgetto: string | null | undefined, firma?: { status: string | null; sent_at: string | null } | null): string {
  if (firma?.status && (firma.sent_at || normalizzaStatoPreventivo(firma.status) !== "bozza")) return firma.status;
  switch (statoProgetto) {
    case "da_consegnare":
    case "configurato":
    case "emesso": // fotovoltaico: il PDF è pronto, l'invio è la richiesta di firma
      return "da_consegnare";
    case "consegnato":
    case "in_valutazione":
    case "scaduto":
      return "inviata";
    default:
      return "bozza";
  }
}

export function situazioneCommerciale(status: string, fase?: Fase) {
  if (status === "da_consegnare")
    return { stato_unif: "in_corso" as const, fase: fase && fase !== "automatico" ? fase : ("pronto" as const) };
  // «in_corso»: aperto, ma non si sa se il cliente l'ha già ricevuto.
  if (status === "in_corso")
    return fase && fase !== "automatico" ? { stato_unif: "in_corso" as const, fase } : { stato_unif: "in_corso" as const };
  const stato = mapClassicoStato(status);
  if (stato !== "bozza" && stato !== "in_corso") return { stato_unif: stato };
  const manuale = fase && fase !== "automatico" ? fase : undefined;
  const attiva = stato === "in_corso" && status !== "pending" && (!manuale || manuale === "pronto") ? "inviato" : manuale;
  return attiva ? { stato_unif: "in_corso" as const, fase: attiva } : { stato_unif: stato };
}

/** Il nome della fase automatica, e le fasi che ha già superato (non si propongono a mano). */
export function faseAutomatica(status: string) {
  const { fase, stato_unif } = situazioneCommerciale(status);
  const auto = fase === "pronto" || fase === "inviato" ? fase : undefined;
  return {
    auto,
    nome: auto ? fasi[auto] : stato_unif === "in_corso" ? "In corso" : "Bozza",
    superata: (f?: Fase) => (auto === "inviato" && (f === "pronto" || f === "inviato")) || (auto === "pronto" && f === "pronto"),
  };
}

/** Scaricato il PDF: si chiede se va al cliente solo finché il preventivo è aperto e non risulta già mandato. */
export function daChiedereSeInviato(status: string, fase?: Fase): boolean {
  const s = situazioneCommerciale(status, fase);
  return (s.stato_unif === "bozza" || s.stato_unif === "in_corso") && (!("fase" in s) || s.fase === "pronto");
}
