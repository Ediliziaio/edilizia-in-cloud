/**
 * Fine giornata guidata del caposquadra (24/11/2026): i passi che restano, nell'ordine in cui si fanno.
 * Si adatta a come lavora l'azienda: chi non timbra dall'app non ha il passo «uscita»; il rapportino
 * compare per i cantieri di oggi dove è caposquadra o capocantiere.
 */
export interface CantiereOggi { order_id: string; codice: string | null; capo: boolean; scopeKey?: string; squadraId?: string | null }
export type StatoMaterialiFineGiornata = "non_risposto" | "nessuna_necessita_dichiarata";

/** Dichiarazione del responsabile, non identità di squadra dedotta dal nome. */
export const chiaveMaterialeFineGiornata = (c: { companyId: string; userId: string; giorno: string; orderId: string }) =>
  `fine-giornata-materiale:v2:${JSON.stringify([c.companyId, c.userId, c.giorno, c.orderId])}`;

export interface PassoFineGiornata {
  tipo?: "materiale";
  orderId?: string;
  scopeKey?: string;
  squadraId?: string | null;
  statoMateriale?: StatoMaterialiFineGiornata;
  chiave: string;
  testo: string;
  dettaglio?: string;
  fatto: boolean;
  link: string;
}

export function passiFineGiornata(input: {
  giorno: string;
  cantieri: CantiereOggi[];
  rapportiniInviati: Set<string>;
  timbra: boolean;
  dentro: boolean;
  haTimbratoOggi: boolean;
  /** Risposte esplicite locali, una per commessa: non confermano acquisti o consegne. */
  materialiDichiarati?: ReadonlySet<string>;
}): PassoFineGiornata[] {
  const passi: PassoFineGiornata[] = [];
  const miei = input.cantieri.filter(c => c.capo);
  for (const c of [...new Map(miei.map(c=>[c.order_id,c])).values()]) {
    passi.push({
      chiave: `rapportino:${c.order_id}`,
      testo: "Rapportino della squadra",
      dettaglio: c.codice ?? undefined,
      fatto: input.rapportiniInviati.has(c.order_id),
      link: `/campo/lavoro/${c.order_id}/rapportino?data=${input.giorno}`,
    });
  }
  for (const c of miei) {
    const dichiarato = input.materialiDichiarati?.has(c.scopeKey ?? c.order_id) === true;
    passi.push({
      chiave: `materiale:${c.scopeKey ?? c.order_id}`,
      tipo: "materiale", orderId: c.order_id, scopeKey: c.scopeKey ?? c.order_id, squadraId: c.squadraId,
      statoMateriale: dichiarato ? "nessuna_necessita_dichiarata" : "non_risposto",
      testo: "Materiali per domani",
      dettaglio: c.codice ?? undefined,
      fatto: dichiarato,
      link: `/campo/ticket/nuovo/${c.order_id}?tipo=materiale`,
    });
  }
  if (input.timbra && (input.dentro || input.haTimbratoOggi)) {
    passi.push({ chiave: "uscita", testo: "Timbra l'uscita", fatto: !input.dentro, link: "/campo/timbratura" });
  }
  return passi;
}
