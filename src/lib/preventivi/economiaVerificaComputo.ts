import { calcolaVoce, type BozzaComputo } from "@/lib/computo/editorNativo";
import { analizzaPreventivo, costoCompletoVoce, quoteCostiComuni, soldi, voceInPerdita, type AnalisiCosti } from "./analisiCosti";
import { economiaAnalisiComputo } from "./analisiCostiEditor";
import { applicaVerifica, type RisposteDomande } from "./coordinatore/computo";
import type { EsitoVerifica } from "./coordinatore/coordinatore";
import type { Controllo, VoceRichiesta } from "./coordinatore/tipi";
import { riepilogoProgressivo } from "./progressioneVoce";

export const CODICI_CONTROLLO_ECONOMICO = new Set(["sotto_costo", "margine_sotto_minimo", "margine_sotto_obiettivo"]);

/** Proietta esattamente le scelte dell'utente; le risorse private non entrano mai nelle voci/callback pubblici. */
export function economiaVerificaComputo(input: {
  bozza: BozzaComputo; analisi: AnalisiCosti; analizzate: readonly VoceRichiesta[];
  esito: Pick<EsitoVerifica, "voci" | "profilo">; accettate: ReadonlySet<string>;
  risposte?: RisposteDomande; oggi: string;
}) {
  const applicazione = applicaVerifica(input.bozza.voci, input.analizzate, input.esito.voci, input.accettate,
    { vediCosti: true, oggi: input.oggi, risposte: input.risposte });
  const economia = economiaAnalisiComputo(input.bozza, applicazione.voci);
  const calcolo = analizzaPreventivo(input.analisi, economia.voci, economia.imponibile);
  const incluseIds = new Set(economia.voci.filter(v => v.inclusa).map(v => v.id));
  const vociIncluse = applicazione.voci.filter(v => incluseIds.has(v.id));
  const commerciale = riepilogoProgressivo(vociIncluse.map(v => ({
    id: v.id, quantita: calcolaVoce(v).quantita, prezzo: v.prezzo, progressione: v.progressione_dati, detrazione: v.detrazione,
  })));
  const progressioni = new Map(vociIncluse.map(v => [v.id, v.progressione_dati]));
  const quote = quoteCostiComuni(calcolo);
  const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
  const percentuale = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 1 });
  const controlli: Controllo[] = [];
  const margini = new Map<string, number | null>();
  let vociConCosto = 0;
  for (const riga of calcolo.righe.filter(r => r.voce.inclusa)) {
    const costo = costoCompletoVoce(riga, quote.get(riga.voce.id));
    const indicativoLegacy = !riga.dettaglio.righe.length && riga.voce.costoIndicativo;
    const progressione = progressioni.get(riga.voce.id);
    const venditaIndicativa = progressione?.vendita.stato === "indicativo" ||
      (progressione?.basePrezzo !== "corpo" && progressione?.quantita.stato === "indicativo");
    if (costo !== null && !indicativoLegacy) vociConCosto++;
    const ricavo = riga.voce.vendita;
    const margine = costo !== null && !indicativoLegacy && !venditaIndicativa && ricavo !== null && ricavo > 0
      ? (ricavo - soldi(costo)) / ricavo * 100 : null;
    margini.set(riga.voce.id, margine);
    if (costo === null || indicativoLegacy || venditaIndicativa || ricavo === null) continue;
    const nome = riga.voce.descrizione.trim().split("\n")[0].slice(0, 110);
    if (voceInPerdita(riga, quote.get(riga.voce.id))) controlli.push({ gravita: "avviso", codice: "sotto_costo", voceId: riga.voce.id,
      testo: `${nome}: il ricavo netto della voce (${euro.format(ricavo)}) è sotto il costo completo (${euro.format(soldi(costo))}).` });
    else if (margine !== null && input.esito.profilo.margineMinimoPct !== null && margine < input.esito.profilo.margineMinimoPct)
      controlli.push({ gravita: "avviso", codice: "margine_sotto_minimo", voceId: riga.voce.id,
        testo: `${nome}: margine ${percentuale(margine)}%, sotto il minimo dell'azienda (${percentuale(input.esito.profilo.margineMinimoPct)}%).` });
  }
  const commercialeCompleto = commerciale.totaleCompleto && !economia.errore;
  const marginePct = commercialeCompleto ? calcolo.percentuale : null;
  if (marginePct !== null && marginePct < input.esito.profilo.margineObiettivoPct - 0.05)
    controlli.push({ gravita: "avviso", codice: "margine_sotto_obiettivo", voceId: null,
      testo: `Il preventivo rende il ${percentuale(marginePct)}% sui ricavi netti: l'obiettivo è ${percentuale(input.esito.profilo.margineObiettivoPct)}%.` });
  const incluse = calcolo.righe.filter(r => r.voce.inclusa).length;
  return {
    ricavo: economia.imponibile, costo: soldi(calcolo.costo), marginePct,
    margine: !commercialeCompleto || calcolo.margine === null ? null : soldi(calcolo.margine),
    parziale: calcolo.incompleto || !commercialeCompleto,
    costiParziali: calcolo.costiIncompleti || calcolo.righe.some(r => r.voce.inclusa && !r.dettaglio.righe.length && r.voce.costoIndicativo),
    commercialeCompleto,
    vociConCosto, vociSenzaCosto: incluse - vociConCosto, controlli, margini,
  };
}
