import type { AvvioSicurezza } from "@/hooks/useAvvioSicurezza";
import type { IterPos } from "@/hooks/usePos";
import { oggiSicurezza } from "./fascicolo";
import { stessaFontePsc, stessoRiferimentoPsc, type FontePsc, type RiferimentoPsc } from "../../../supabase/functions/_shared/posPsc";

/**
 * Art. 101 comma 3 del D.Lgs 81/2008: l'impresa esecutrice consegna il POS all'affidataria, che lo verifica e lo
 * trasmette al CSE; con una verifica negativa i lavori non possono iniziare, anche se nell'app il POS risulta
 * approvato (l'approvazione dell'app è del datore di lavoro, non sostituisce l'esito di chi verifica).
 * Conta solo la verifica che si applica: quella dell'affidataria in subappalto, quella del CSE con il PSC.
 *
 * @deprecated Regola di prima: guarda solo il contenuto del POS e non l'Avvio sicurezza, quindi può tacere un esito
 * negativo registrato. Le schermate usano `statoPosCommessa`; questa resta solo per chi la chiama ancora da fuori.
 */
export function verificaIterNegativa(
  contenuto: { impresa?: { ruolo?: string | null } | null; procedure_psc?: { psc_presente?: boolean | null } | null } | null | undefined,
  iter: { affidataria_esito?: string | null; cse_esito?: string | null } | null | undefined,
): boolean {
  if (!iter) return false;
  const inSubappalto = contenuto?.impresa?.ruolo === "esecutrice_subappalto";
  const conCse = contenuto?.procedure_psc?.psc_presente === true;
  return (inSubappalto && iter.affidataria_esito === "negativo") || (conCse && iter.cse_esito === "negativo");
}

export function errorePscAvvio(contenuto: { psc_presente: boolean; documento?: RiferimentoPsc }, avvio?: AvvioSicurezza | null) {
  if (!avvio || avvio.stato === "da_valutare") return "Conferma l’applicabilità del PSC in Avvio sicurezza.";
  if (avvio.stato === "non_previsto") return contenuto.psc_presente ? "Allinea il POS alla decisione PSC della commessa." : null;
  if (!avvio.psc) return "Collega il PSC vigente in Avvio sicurezza.";
  return contenuto.psc_presente && stessoRiferimentoPsc(avvio.psc, contenuto.documento)
    ? null : "Allinea il POS alla revisione vigente del PSC e riesamina le procedure.";
}

type FontiIter = {
  status: string | null | undefined;
  contenuto: {
    impresa?: { ruolo?: string | null } | null;
    procedure_psc?: { psc_presente?: boolean | null; documento?: RiferimentoPsc } | null;
  } | null | undefined;
  iter: IterPos | null | undefined;
};

/** Il colore del bollino: una sola scala per elenco, editor e scheda commessa. */
export type LivelloPos = "bozza" | "da_fare" | "negativo" | "a_posto" | "archiviato";

export interface StatoPosCommessa {
  livello: LivelloPos;
  /** Un esito negativo scritto nell'iter (affidataria o CSE): vale sempre, qualunque cosa dica oggi il POS sul PSC. */
  esitoNegativo: boolean;
  /** Che cosa resta da fare, in parole; `null` quando firma e verifiche applicabili sono registrate. */
  prossimoPasso: string | null;
  /** La verifica riguarda questo POS, oppure ha già un esito negativo scritto: il suo riquadro va mostrato. */
  verificaAffidataria: boolean;
  verificaCse: boolean;
}

const EMESSO = ["approvato", "firmato", "consegnato"];

/**
 * Lo stato del POS rispetto alla commessa: l'UNICA regola per elenco, editor e scheda commessa.
 *
 * Art. 101 comma 3 del D.Lgs 81/2008: l'impresa esecutrice consegna il POS all'affidataria, che lo verifica e lo
 * trasmette al CSE; con una verifica negativa i lavori non possono iniziare, anche se nell'app il POS risulta
 * approvato (l'approvazione dell'app è del datore di lavoro, non sostituisce l'esito di chi verifica).
 *
 * - Un esito negativo REGISTRATO è sempre negativo: non dipende da `psc_presente` né dal ruolo scritto oggi.
 * - «Serve il CSE» lo decide l'Avvio sicurezza della commessa (`previsto`), non il contenuto del POS.
 * - Un termine scaduto senza esito resta «da fare»: il silenzio non diventa mai esito positivo.
 *
 * Pura: non legge niente da sola. `avvio` è la decisione della commessa già caricata (con `psc: null` se il file
 * del PSC non è più disponibile, vedi `avvioConPscDisponibile`).
 */
export function statoPosCommessa(pos: FontiIter, avvio?: AvvioSicurezza | null, oggi: string = oggiSicurezza()): StatoPosCommessa {
  const iter = pos.iter ?? {};
  const inSubappalto = pos.contenuto?.impresa?.ruolo === "esecutrice_subappalto";
  const psc = pos.contenuto?.procedure_psc;
  const negativoAffidataria = iter.affidataria_esito === "negativo";
  const negativoCse = iter.cse_esito === "negativo";
  const esitoNegativo = negativoAffidataria || negativoCse;
  const emesso = EMESSO.includes(pos.status ?? "");

  const passo = (): string | null => {
    if (!emesso) return "Completa e approva la bozza.";
    if (esitoNegativo) return "Verifica negativa. Prepara una revisione.";
    const errorePsc = errorePscAvvio({ psc_presente: psc?.psc_presente === true, documento: psc?.documento }, avvio);
    if (errorePsc) return errorePsc;
    if (!iter.firma_datore_il || iter.firma_datore_il > oggi) return "Registra la firma effettiva del datore di lavoro.";
    if (inSubappalto && (
      !dateIterCoerenti(oggi, iter.affidataria_inviato_il, iter.affidataria_ricevuto_il, iter.affidataria_esito_il) ||
      iter.affidataria_esito !== "positivo"
    )) return "Completa ricezione ed esito dell’impresa affidataria.";
    if (avvio?.stato === "previsto" && (
      !dateIterCoerenti(oggi, iter.cse_inviato_il, iter.cse_ricevuto_il, iter.cse_esito_il) || iter.cse_esito !== "positivo"
    )) return "Completa ricezione ed esito del CSE.";
    return null;
  };
  const prossimoPasso = passo();
  const livello: LivelloPos = esitoNegativo ? "negativo"
    : pos.status === "archiviato" ? "archiviato"
    : !emesso ? "bozza"
    : prossimoPasso ? "da_fare" : "a_posto";
  return {
    livello, esitoNegativo, prossimoPasso,
    verificaAffidataria: inSubappalto || negativoAffidataria,
    verificaCse: avvio?.stato === "previsto" || psc?.psc_presente === true || negativoCse,
  };
}

/** Il PSC dichiarato in Avvio vale solo se il suo file è ancora fra quelli della commessa (come fa l'editor). */
export function avvioConPscDisponibile(avvio: AvvioSicurezza | null | undefined, fonti: FontePsc[] | null | undefined) {
  if (!avvio?.psc) return avvio ?? null;
  const psc = avvio.psc;
  return fonti?.some((f) => stessaFontePsc(psc, f)) ? avvio : { ...avvio, psc: null };
}

/** Il solo testo del passo: stessa regola di `statoPosCommessa`. */
export function prossimoPassoPos(pos: FontiIter, avvio?: AvvioSicurezza | null) {
  return statoPosCommessa(pos, avvio).prossimoPasso;
}

function dateIterCoerenti(oggi: string, invio?: string | null, ricezione?: string | null, esito?: string | null) {
  return !!invio && !!ricezione && !!esito && invio <= ricezione && ricezione <= esito && esito <= oggi;
}
