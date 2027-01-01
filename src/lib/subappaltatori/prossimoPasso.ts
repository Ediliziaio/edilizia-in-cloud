import { riepilogoOfferta } from "./prezziOfferta";
import { nonPartecipa, type RichiestaDaLavorazioni } from "./richiesteDaLavorazioni";

/** Cosa fare adesso nel subappalto: una cosa sola, la più avanti nel percorso offerta → contratto → SAL. */
export type PassoSubappalto =
  | { tipo: "prepara-contratto" | "completa-offerta" | "invia" | "attendi"; n: number; ditta: string; richiestaId: string }
  | { tipo: "firma" | "sal"; n: number; numero: string; contrattoId: string };

export interface ContrattoPasso { id: string; stato: string; firmato_il: string | null; numero_contratto?: string | null }

/**
 * `residui`: quanto resta da affidare per ogni lavorazione. Un'offerta su lavori già dati a un'altra ditta non chiede
 * più niente: senza questo controllo le offerte perse resterebbero «da fare» per sempre.
 */
export function prossimoPassoSubappalto(
  richieste: readonly RichiestaDaLavorazioni[], contratti: readonly ContrattoPasso[], residui: ReadonlyMap<string, number>,
): PassoSubappalto | null {
  const aperte = richieste.filter((r) => !r.contrattoId && !r.offerta?.contrattoId && !nonPartecipa(r)
    && r.righe.some((v) => (residui.get(v.ambito) ?? 0) > 0));
  const conto = (r: RichiestaDaLavorazioni) => r.offerta ? riepilogoOfferta(r.righe, r.offerta.prezzi) : null;
  const passo = (tipo: "prepara-contratto" | "completa-offerta" | "invia" | "attendi", elenco: RichiestaDaLavorazioni[]): PassoSubappalto | null =>
    elenco.length ? { tipo, n: elenco.length, ditta: elenco[0].ditta, richiestaId: elenco[0].id } : null;
  const contratto = (tipo: "firma" | "sal", elenco: ContrattoPasso[]): PassoSubappalto | null =>
    elenco.length ? { tipo, n: elenco.length, numero: elenco[0].numero_contratto || "", contrattoId: elenco[0].id } : null;

  return passo("prepara-contratto", aperte.filter((r) => { const c = conto(r); return !!c && !c.parziale; }))
    ?? contratto("firma", contratti.filter((c) => !c.firmato_il && c.stato !== "risolto" && c.stato !== "completato"))
    ?? passo("completa-offerta", aperte.filter((r) => !!conto(r)?.parziale))
    ?? passo("invia", aperte.filter((r) => !r.inviataIl && !r.offerta))
    ?? passo("attendi", aperte.filter((r) => !!r.inviataIl && !r.offerta))
    ?? contratto("sal", contratti.filter((c) => !!c.firmato_il && !["risolto", "completato", "sospeso"].includes(c.stato)));
}
