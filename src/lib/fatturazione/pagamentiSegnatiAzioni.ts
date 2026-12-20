/**
 * Le chiamate al database dei «pagamenti da sistemare», in un posto solo (11/12/2026): le usano
 * il popup dell'elenco e il pannello della singola fattura, così non esistono due modi di fare
 * la stessa cosa. Niente testi per l'utente qui.
 */
import { supabase } from "@/integrations/supabase/client";
import { argomentiRiapri, type MovimentoCandidato, type RigaDaSistemare } from "@/lib/fatturazione/pagamentiSegnatiLogica";

export const NOTA_ABBINAMENTO = "Abbinato dall'elenco dei pagamenti da sistemare";

export async function chiamataRpc(fn: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  const request = supabase.rpc(fn as never, args as never);
  const { data, error } = await (signal && request.abortSignal ? request.abortSignal(signal) : request);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data;
}

/** Il movimento diventa la prova del pagamento; la fattura resta com'è. */
export const abbinaMovimento = (fatturaId: string, movimento: MovimentoCandidato) =>
  chiamataRpc("riconcilia_movimento_su_documenti", {
    p_transazione: movimento.movimento_id,
    p_righe: [{ tipo: "prova_ricevuta", id: fatturaId, importo: movimento.importo }],
    p_nota: NOTA_ABBINAMENTO,
  });

/** Toglie la dichiarazione senza prova: le righe tornano fra quelle da pagare. Torna quante. */
export async function riapriPagamenti(companyId: string, righe: readonly RigaDaSistemare[]): Promise<number> {
  if (!companyId || !righe.length || righe.some(r => !r.costo_id && !r.rata_id)) {
    throw new Error("Selezione non valida");
  }
  const a = argomentiRiapri(righe);
  return (await chiamataRpc("riapri_pagamenti_segnati", {
    p_company: companyId,
    p_costi: a.costi,
    ...(a.rate.length > 0 ? { p_rate: a.rate } : {}),
  })) as number;
}

/** Le query da rinfrescare dopo qualunque di queste azioni. */
export const CHIAVI_DA_RINFRESCARE = [
  "pagamenti-segnati-da-sistemare", "pagamenti-segnati-candidati", "pagamenti-segnati-dettagli",
  "fatture-ricevute", "fatture-ricevute-pagamento", "fattura-ricevuta-riepilogo",
];
