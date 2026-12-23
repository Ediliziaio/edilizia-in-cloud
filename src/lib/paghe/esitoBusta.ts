import type { MensilitaBusta } from "./mensilita";

/** Un cedolino già registrato, con lo stato del pagamento e della consegna. */
export interface CedolinoPresente {
  id?: string;
  employee_id: string;
  anno: number;
  mese: number;
  mensilita: string | null;
  netto: number | null;
  stato: string;
  scadenza: { status: string; paid_amount: number | null } | null;
  documento: { pubblicato_at: string | null } | null;
}

export const chiaveBusta = (persona: string, anno: number | null, mese: number | null, mensilita?: string | null) =>
  [persona, anno, mese, (mensilita ?? "ordinaria") satisfies MensilitaBusta | string].join("|");

/**
 * Cosa succede a una busta ricaricata, con la stessa regola del database (paghe_correzione_su_pagato):
 * il netto già pagato non cambia, e la busta consegnata resta finché la nuova non viene pubblicata.
 */
export function esitoBusta(presente: CedolinoPresente, netto: number | null): "pagata" | "consegnata" | null {
  const pagata = presente.stato === "pagato" || Number(presente.scadenza?.paid_amount ?? 0) > 0
    || ["pagata", "parziale"].includes(presente.scadenza?.status ?? "");
  if (pagata && nettoDiverso(presente, netto)) return "pagata";
  return presente.documento?.pubblicato_at ? "consegnata" : null;
}

/** La busta nuova dice un netto diverso da quella già caricata: è una correzione, o un'altra mensilità letta male. */
export function nettoDiverso(presente: CedolinoPresente, netto: number | null): boolean {
  if (netto == null || presente.netto == null) return netto != presente.netto;
  return Math.abs(netto - Number(presente.netto)) >= 0.005;
}

/** L'altra mensilità che si paga in quel mese: dicembre la tredicesima, a metà anno la quattordicesima. */
export const mensilitaDelMese = (mese: number | null | undefined): MensilitaBusta =>
  mese === 12 ? "tredicesima" : mese === 6 || mese === 7 ? "quattordicesima" : "aggiuntiva";
