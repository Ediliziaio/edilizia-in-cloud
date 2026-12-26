/**
 * La riconciliazione di un contratto di subappalto: quanto vale, quanto è stato
 * eseguito (SAL), fatturato, pagato e trattenuto, e cosa non torna.
 *
 * I SAL contestati non contano (né nell'eseguito né nel da pagare); il fatturato
 * è l'imponibile delle fatture ricevute collegate al contratto (nei subappalti
 * edili c'è il reverse charge: l'IVA non è un costo del subappaltatore).
 */

import { imponibileFattura as imponibile, periodoSal } from "./controlloFatturaSubappalto";

export interface ContrattoPerRiepilogo {
  importo_contrattuale: number;
  oneri_sicurezza?: number | null;
  /** Acconto previsto dal contratto (fatture collegate al contratto senza SAL). */
  acconto_importo?: number | null;
}
export interface SalPerRiepilogo {
  id?: string;
  numero_sal?: number | null;
  oneri_quota?: number | null;
  /** Acconto recuperato dal SAL: il netto è già al netto di questo. */
  acconto_recuperato?: number | null;
  pagato_registrato?: number | null;
  importo_lordo: number;
  ritenuta_importo: number;
  importo_netto: number;
  stato: "ricevuto" | "verificato" | "pagato" | "contestato" | string;
}
export interface FatturaPerRiepilogo {
  id?: string;
  stato?: string | null;
  imponibile_totale: number | null;
  totale_documento?: number | null;
  tipo_documento?: string | null;
  sal_subappaltatore_id?: string | null;
  /** Fattura d'acconto dichiarata: la sola che conta come acconto fatturato. */
  subappalto_acconto?: boolean | null;
}
export interface RitenutaPerRiepilogo {
  id?: string;
  importo: number;
  stato: string;
}

export interface RiepilogoContratto {
  valore: number;
  eseguito: number;
  approvato: number;
  maturatoNonFatturato: number;
  residuoSuApprovato: number;
  fatturato: number;
  pagato: number;
  daPagare: number;
  ritenuteTrattenute: number;
  ritenuteSvincolate: number;
  residuo: number;
  avanzamento: number;
  /** Acconto: previsto, fatturato (fatture senza SAL), recuperato nei SAL e ancora da recuperare. */
  acconto: number;
  accontoFatturato: number;
  accontoRecuperato: number;
  accontoDaRecuperare: number;
  avvisi: string[];
}

const n = (v: unknown) => Number(v) || 0;
const euro = (v: number) => v.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const tondo = (v: number) => Math.round(v * 100) / 100;

export function unici<T extends { id?: string }>(righe: T[]) {
  const visti = new Set<string>();
  return righe.filter(r => {
    if (!r.id) return true;
    if (visti.has(r.id)) return false;
    visti.add(r.id);
    return true;
  });
}

export function riepilogoContratto(
  c: ContrattoPerRiepilogo, sal: SalPerRiepilogo[], fatture: FatturaPerRiepilogo[], ritenute: RitenutaPerRiepilogo[],
): RiepilogoContratto {
  ritenute = unici(ritenute);
  fatture = unici(fatture.filter(f => f.stato !== "rifiutata"));
  const validi = unici(sal).filter((s) => s.stato !== "contestato");
  const valore = tondo(n(c.importo_contrattuale) + n(c.oneri_sicurezza));
  const eseguito = tondo(validi.reduce((t, s) => t + periodoSal(s), 0));
  const approvato = tondo(validi.filter((s) => s.stato === "verificato" || s.stato === "pagato").reduce((t, s) => t + periodoSal(s), 0));
  const fatturato = tondo(fatture.reduce((t, f) => t + imponibile(f), 0));
  const pagato = tondo(validi.reduce((t, s) => t + (s.pagato_registrato != null ? n(s.pagato_registrato) : s.stato === "pagato" ? n(s.importo_netto) : 0), 0));
  const daPagare = tondo(Math.max(0, validi.reduce((t,s)=>t+n(s.importo_netto),0)-pagato));
  const ritenuteTrattenute = tondo(ritenute.filter((r) => r.stato === "trattenuta").reduce((t, r) => t + n(r.importo), 0));
  const ritenuteSvincolate = tondo(ritenute.filter((r) => r.stato === "svincolata").reduce((t, r) => t + n(r.importo), 0));

  // L'acconto: le fatture collegate al contratto senza SAL, recuperate nei SAL (il netto lo scala già).
  const acconto = tondo(n(c.acconto_importo));
  // Solo le fatture d'acconto dichiarate: una fattura senza SAL può essere quella di un SAL non ancora verificato.
  const accontoFatturato = acconto > 0 ? tondo(fatture.filter((f) => f.subappalto_acconto).reduce((t, f) => t + imponibile(f), 0)) : 0;
  const accontoRecuperato = tondo(validi.reduce((t, s) => t + n(s.acconto_recuperato), 0));
  const accontoDaRecuperare = tondo(Math.max(0, accontoFatturato - accontoRecuperato));

  // Riconciliazione aggregata per competenza, distinta dalle scadenze nette.
  const recuperoApprovato = tondo(validi.filter(s => s.stato === "verificato" || s.stato === "pagato")
    .reduce((tot, s) => tot + n(s.acconto_recuperato), 0));
  const anticipoAperto = Math.max(0, accontoFatturato - recuperoApprovato);
  // Una fattura su un altro SAL non può chiudere una partita approvata.
  const avvisi: string[] = [];
  const perSal = new Map<string, number>();
  let senzaSal = 0;
  for (const f of fatture) {
    if (f.subappalto_acconto) continue;
    const id = f.sal_subappaltatore_id;
    if (id) perSal.set(id, tondo((perSal.get(id) ?? 0) + imponibile(f)));
    else senzaSal += imponibile(f);
  }
  const approvati = validi.filter(s => s.stato === "verificato" || s.stato === "pagato");
  const identificativi = new Set(approvati.map(s => s.id));
  const sospesi = [...perSal.keys()].filter(id => !identificativi.has(id));
  // Il recupero copre solo un anticipo effettivamente fatturato.
  let disponibile = Math.max(0, accontoFatturato);
  let scoperto = 0;
  for (const s of approvati.slice().sort((a,b) => n(a.numero_sal)-n(b.numero_sal))) {
    const recupero = Math.min(disponibile, Math.max(0,n(s.acconto_recuperato)));
    disponibile = tondo(disponibile - recupero);
    const collegato = s.id ? perSal.get(s.id) ?? 0 : 0;
    scoperto += Math.max(0, periodoSal(s) - recupero - Math.max(0,collegato));
  }
  const maturatoNonFatturato = tondo(Math.max(0, scoperto - senzaSal));
  if (valore > 0 && eseguito > valore + 0.01) avvisi.push(`I SAL (${euro(eseguito)}) superano il valore del contratto (${euro(valore)}): serve un lavoro extra o un SAL va corretto.`);
  if (fatturato > approvato + anticipoAperto + 0.01) avvisi.push(`Fatturato ${euro(fatturato)} più dei SAL approvati (${euro(approvato)})${anticipoAperto > 0 ? ` e dell'acconto da recuperare (${euro(anticipoAperto)})` : ""}: approva i SAL o verifica la fattura.`);
  if (acconto > 0 && accontoFatturato > acconto + 0.01) avvisi.push(`Le fatture d'acconto (${euro(accontoFatturato)}) superano l'acconto del contratto (${euro(acconto)}).`);
  if (accontoDaRecuperare > 0.01 && valore > 0 && accontoDaRecuperare > tondo(Math.max(0, valore - eseguito)) + 0.01) avvisi.push(`Restano da recuperare ${euro(accontoDaRecuperare)} di acconto, più dei lavori che mancano (${euro(tondo(Math.max(0, valore - eseguito)))}).`);
  if (pagato > 0 && fatture.length > 0 && pagato > fatturato + 0.01) avvisi.push(`Pagato ${euro(pagato)} più del fatturato (${euro(fatturato)}): manca una fattura.`);
  if (pagato > 0 && fatture.length === 0) avvisi.push("Ci sono SAL pagati ma nessuna fattura collegata: collega le fatture del subappaltatore.");
  if (sospesi.length) avvisi.push("Documenti su SAL contestati, mancanti o non approvati. Verifica gli abbinamenti prima del saldo.");
  if (senzaSal && perSal.size) avvisi.push("Documenti senza SAL inclusi nel totale del contratto. Verifica la ripartizione tra i SAL.");
  if ([...perSal.values()].some(v => v < 0)) avvisi.push("Note di credito superiori al fatturato del singolo SAL. Verifica le rettifiche.");
  // SAL fatturato oltre il suo importo del periodo (due fatture sullo stesso SAL, o una sul cumulativo).
  for (const s of validi) {
    if (!s.id) continue;
    const fatt = perSal.get(s.id) ?? 0;
    const periodo = periodoSal(s);
    if (fatt > periodo + 0.01) avvisi.push(`Il SAL n. ${s.numero_sal ?? "?"} (${euro(periodo)}) è fatturato per ${euro(fatt)}: una fattura è doppia o è sul cumulativo.`);
  }
  // Le ritenute calcolate sui SAL devono stare nel registro (da lì si svincolano).
  const ritenuteDaSal = tondo(validi.reduce((t, s) => t + n(s.ritenuta_importo), 0));
  const ritenuteRegistrate = tondo(ritenute.filter((r) => r.stato !== "annullata").reduce((t, r) => t + n(r.importo), 0));
  if (ritenuteDaSal > ritenuteRegistrate + 0.01) avvisi.push(`Sui SAL risultano ritenute per ${euro(ritenuteDaSal)}, ma nel registro ne sono segnate ${euro(ritenuteRegistrate)}: alcune ritenute non sono state registrate.`);

  return {
    valore, eseguito, approvato, fatturato, pagato, daPagare, ritenuteTrattenute, ritenuteSvincolate,
    maturatoNonFatturato, residuoSuApprovato: tondo(Math.max(0, valore - approvato)),
    residuo: tondo(Math.max(0, valore - eseguito)),
    avanzamento: valore > 0 ? Math.min(100, Math.round((eseguito / valore) * 100)) : 0,
    acconto, accontoFatturato, accontoRecuperato, accontoDaRecuperare,
    avvisi,
  };
}
