/** Native preflight and native plan warnings are authoritative. No HR hour/cost or medical inference. */
import { avvisi, type Giornata } from "@/lib/programmazione/giornata";
import type { ProblemaGiornate } from "@/lib/programmazione/salvataggi";
import type { OperationalMaterialCoverage } from "./materialCoverage";
import type { MotivoProntezza } from "./readiness";
export interface StatoMezzoOperativo { id: string; stato: string }
const programUrl = (day: string) => `/azienda/ordini?tab=programmazione&giorno=${day}`;
export function motiviRisorseNative(orderId: string, giornata: Giornata, problemi: readonly ProblemaGiornate[], mezzi: readonly StatoMezzoOperativo[], piani: readonly {order_id:string;mezzo_id:string}[] = []): MotivoProntezza[] {
  const own = giornata.interventi.filter(i => i.orderId === orderId);
  const ownIds = new Set(own.map(i => i.id));
  const persone = new Set(own.flatMap(i => i.persone));
  const out: MotivoProntezza[] = [];
  for (const p of problemi) {
    if (p.giorno !== giornata.giorno || !(p.interventoId && ownIds.has(p.interventoId) || p.personaId && persone.has(p.personaId))) continue;
    const text = ({ assenza: "Una risorsa programmata non è disponibile nel giorno scelto.", persona_non_disponibile: "Una risorsa programmata richiede una nuova assegnazione.", assenza_oraria: "Disponibilità parziale: verifica la fascia di lavoro.", cantiere_non_operativo: "Il cantiere non è operativo per questa programmazione.", sovrapposizione: "La programmazione presenta orari sovrapposti.", orario_non_valido: "Un orario del programma deve essere corretto." } as Record<string, string>)[p.tipo] ?? "Il preflight nativo richiede una verifica della programmazione.";
    out.push({ codice: `preflight_${p.tipo}`, fonte: "risorse", livello: p.bloccante ? "blocco" : "verifica", testo: text, azioneUrl: programUrl(giornata.giorno) });
  }
  for (const warning of avvisi(giornata, new Set())) {
    const applies = "interventoId" in warning ? ownIds.has(warning.interventoId)
      : "interventi" in warning && warning.interventi.some(id => ownIds.has(id));
    // Assenze e orari sbagliati li porta già il preflight qui sopra.
    if (!applies || warning.tipo === "assente" || warning.tipo === "documenti" || warning.tipo === "da_completare" || warning.tipo === "orario") continue;
    const presunto = "presunto" in warning && !!warning.presunto;
    // Un codice a parte: con lo stesso, un doppio impegno solo possibile coprirebbe quello certo.
    out.push({ codice: `piano_${warning.tipo}${presunto ? "_presunto" : ""}`, fonte: "risorse", livello: (warning.tipo === "doppio_mezzo" || warning.tipo === "doppio_persona") && !presunto ? "blocco" : "verifica",
      testo: warning.tipo === "vuoto" ? "Il programma non indica ancora la squadra per questo intervento."
        : warning.tipo === "mancano" ? "La squadra non copre ancora il fabbisogno dichiarato."
          : presunto ? "Orari forse sovrapposti: manca un’ora di fine."
            : "Il programma contiene un conflitto di assegnazione da risolvere.", azioneUrl: programUrl(giornata.giorno) });
  }
  const requested = new Set([...own.flatMap(i => i.mezzi),...piani.filter(p=>p.order_id===orderId).map(p=>p.mezzo_id)]);
  for (const mezzo of mezzi) if (requested.has(mezzo.id) && ["fuori_servizio", "in_officina"].includes(mezzo.stato)) {
    out.push({ codice: "mezzo_non_disponibile", fonte: "risorse", livello: "blocco", testo: "Un mezzo programmato risulta fuori servizio o in officina.", azioneUrl: "/azienda/manodopera?tab=mezzi" });
  }
  return [...new Map(out.map(r => [r.codice, r])).values()];
}
export function motiviMaterialiNativi(orderId: string, items: readonly OperationalMaterialCoverage[]): MotivoProntezza[] {
  const out: MotivoProntezza[] = [];
  const add = (codice: string, livello: MotivoProntezza["livello"], testo: string) => out.push({ codice, fonte: "materiali", livello, testo, azioneUrl: `/azienda/ordini/${orderId}` });
  for (const item of items) {
    if (item.state !== "verified" || !item.quantities) { add("materiali_da_verificare", "verifica", "La copertura di almeno un materiale richiede verifica."); continue; }
    if (item.quantities.procurementRemaining > 0) add("materiali_residuo", "rischio", "Una parte del fabbisogno materiali resta da ordinare.");
    if (item.quantities.purchaseDrafted > 0) add("materiali_bozza", "verifica", "Un acquisto è ancora in bozza: non prova una consegna confermata.");
    if (item.reasons.includes("delivery_late")) add("materiali_ritardo", "rischio", "Un arrivo previsto supera il termine utile o risulta in ritardo.");
    if (item.reasons.includes("delivery_date_unknown")) add("materiali_data_ignota", "verifica", "La data di arrivo di un materiale è ancora da confermare.");
    if (item.quantities.stockOutsideReservation > 0) add("materiali_movimenti", "verifica", "La quota da scorta richiede riscontro fra prelievi e riserve.");
    if (item.quantities.supplierReceived > 0) add("materiali_consegna", "verifica", "La ricezione fornitore non certifica la consegna in cantiere.");
  }
  return [...new Map(out.map(r => [r.codice, r])).values()];
}
