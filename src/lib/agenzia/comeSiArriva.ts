/**
 * «Come si arriva a questo numero?» (§7.8 del master prompt): dalla campagna alle richieste, agli
 * appuntamenti, ai preventivi e agli ordini, ogni passo con la sua regola, chi resta fuori e il conto
 * fatto coi numeri veri («3.000 € ÷ 150 lead = 20 €»). Le regole sono le stesse di `agenzia_percorso`
 * (supabase/migrations/20291217190100_agenzia_percorso.sql): se cambiano lì, cambiano qui.
 */
import { formatCount } from "@/lib/formatters";
import { costoPer as costo, euroKpi, percentuale, rapporto, volte, type ModoPercorso, type RigaPercorso } from "./kpi";

export interface PassoSpiegato { nome: string; numero: string; regola: string; fuori: string | null }

const n = (v: number) => formatCount(v);
const soldi = (v: number) => euroKpi({ valore: v, numeratore: null, denominatore: null });

export function comeSiArriva(r: RigaPercorso, ctx: { modo: ModoPercorso; finestra: number; ordiniScollegati?: number; totale?: boolean }): PassoSpiegato[] {
  const dentro = ctx.modo === "coorte" ? ` entro ${ctx.finestra} giorni dall'arrivo del lead` : " nel periodo";
  const spesa = Number(r.spesa ?? 0), riservato = r.valore_ordini === null, valore = Number(r.valore_ordini ?? 0);
  const diviso = (risultati: number, cosa: string) => {
    if (spesa <= 0) return "Nessuna spesa registrata: il costo non si calcola (non è zero)";
    if (risultati <= 0) return `${soldi(spesa)} spesi e nessun ${cosa}: il costo non si calcola`;
    return `${soldi(spesa)} ÷ ${n(risultati)} = ${euroKpi(costo(spesa, risultati))}`;
  };
  const nonSvolti = Math.max(0, r.fissati - r.svolti);

  return [
    { nome: "Spesa", numero: spesa > 0 ? soldi(spesa) : "—",
      regola: `${ctx.totale ? "Spesa di tutte le campagne" : "Spesa della campagna"} nei giorni del periodo, una volta per campagna e giorno: se Meta la dà per inserzione e per campagna, conta una volta sola`,
      fuori: r.spesa === null ? `Nessuna spesa registrata${ctx.totale ? "" : " per questa campagna"}` : null },
    { nome: "Lead", numero: n(r.lead),
      regola: `Persone arrivate nel periodo${ctx.totale ? ", da qualsiasi origine" : " da questa campagna"}, ognuna una volta`,
      fuori: "Contatti importati a freddo e anagrafiche nate da una fattura non sono lead" },
    { nome: "Contattati", numero: n(r.contattati),
      regola: `Lead con una prima azione registrata (chiamata, messaggio, attività)${dentro}`,
      fuori: r.lead > r.contattati && ctx.modo === "coorte" ? `${n(r.lead - r.contattati)} lead senza nessun tentativo registrato` : null },
    { nome: "Appuntamento fissato", numero: n(r.fissati),
      regola: `Lead con almeno un appuntamento prenotato${dentro}, anche se poi annullato`, fuori: "Gli slot bloccati in agenda non sono appuntamenti" },
    { nome: "Appuntamento svolto", numero: n(r.svolti),
      regola: "Lead con almeno un incontro avvenuto, con data già passata",
      fuori: nonSvolti > 0 ? `${n(nonSvolti)} fissati non svolti${r.senza_esito > 0 ? `; ${n(r.senza_esito)} appuntamenti passati senza esito registrato, che non sono assenze` : ""}` : null },
    { nome: "Preventivo", numero: n(r.preventivi),
      regola: `Lead con almeno un preventivo non in bozza${dentro}: le revisioni dello stesso preventivo contano una volta`, fuori: null },
    { nome: "Ordini", numero: n(r.ordini),
      regola: "Ordini non in bozza arrivati al lead attraverso un'opportunità o un preventivo. Si contano per ordine: due ordini della stessa persona sono due",
      fuori: ctx.ordiniScollegati ? `${n(ctx.ordiniScollegati)} ordini del cliente senza opportunità né preventivo: non si possono attribuire a nessuna campagna` : null },
    { nome: "Valore ordini", numero: riservato ? "n.d. · dato non condiviso" : valore > 0 ? soldi(valore) : "—",
      regola: riservato ? "Il cliente non ti ha dato il diritto «Venduto e importi»: gli ordini si contano, il loro valore no"
        : "Somma dei totali degli ordini confermati, una volta per ordine. Non è il fatturato né l'incassato",
      fuori: r.vinte > 0 ? `${n(r.vinte)} opportunità vinte (${soldi(Number(r.valore_vinte))}) sono contate a parte, non sommate agli ordini` : null },
    { nome: "Lead diventati clienti", numero: percentuale(rapporto(r.clienti, r.lead)),
      regola: r.lead > 0 ? `${n(r.clienti)} lead con almeno un ordine ÷ ${n(r.lead)} lead` : "Nessun lead: la percentuale non si calcola", fuori: null },
    { nome: "Costo per lead", numero: euroKpi(costo(spesa, r.lead)).replace(/^n\.d\..*$/, "—"), regola: diviso(r.lead, "lead"), fuori: null },
    { nome: "Costo per appuntamento svolto", numero: euroKpi(costo(spesa, r.svolti)).replace(/^n\.d\..*$/, "—"), regola: diviso(r.svolti, "appuntamento svolto"), fuori: null },
    { nome: "Costo per ordine", numero: euroKpi(costo(spesa, r.ordini)).replace(/^n\.d\..*$/, "—"), regola: diviso(r.ordini, "ordine"), fuori: null },
    { nome: "Ritorno sulla spesa", numero: riservato ? "n.d. · dato non condiviso" : volte(rapporto(valore, spesa)).replace(/^n\.d\..*$/, "—"),
      regola: riservato ? "Senza il valore degli ordini il ritorno non si calcola" : spesa > 0 ? `${soldi(valore)} di ordini ÷ ${soldi(spesa)} di spesa` : "Nessuna spesa registrata: il ritorno non si calcola", fuori: null },
  ];
}
