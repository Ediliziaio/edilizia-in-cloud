/**
 * Conti PURI dei contratti di servizio: ricorrente, arretrati, stato di un
 * incasso, contratti annuali e provvigioni. Niente React, niente database:
 * li usano la pagina Clienti Servizi, la chiusura del mese, il registro
 * incassi e la scheda Servizi del fatturato, che così danno gli stessi numeri.
 */
import { aliquotaEffettiva, provvigioneAScaglioni, type Scaglione } from "@/components/admin/clienti-marketing/provvigioni";

export interface ProvRiga { line_id: string; etichetta: string; base: string; base_valore: number; percentuale: number; importo: number }

/** La riga «a scaglioni» di un cliente Marketing Edile: una sola, sul venduto del mese. */
export const RIGA_SCAGLIONI = "scaglioni";

export const rigaScaglioniVuota = (): ProvRiga =>
  ({ line_id: RIGA_SCAGLIONI, etichetta: "Provvigione a scaglioni", base: "fatturato", base_valore: 0, percentuale: 0, importo: 0 });

/** L'importo di una riga di provvigione a partire dalla sua base. */
export function importoRiga(rg: ProvRiga, base_valore: number, scaglioni: Scaglione[]): ProvRiga {
  if (rg.line_id === RIGA_SCAGLIONI) {
    return { ...rg, base_valore, percentuale: aliquotaEffettiva(base_valore, scaglioni), importo: provvigioneAScaglioni(base_valore, scaglioni) };
  }
  return { ...rg, base_valore, importo: Math.round((base_valore * rg.percentuale) / 100) };
}

export interface ContrattoConti {
  id: string;
  billing_model: string;
  ricorrenza: string | null;
  importo: number | null;
  stato: string;
  data_inizio: string | null;
  /** ultimo giorno se non si rinnova; senza, il contratto va avanti */
  scadenza?: string | null;
}
export interface IncassoConti {
  service_client_id: string;
  /** primo giorno del mese di competenza, YYYY-MM-DD */
  periodo: string;
  importo_dovuto: number;
  importo_incassato: number;
  data_incasso?: string | null;
}

const num = (v: unknown) => Number(v) || 0;
const mese = (d: string) => d.slice(0, 7);
/** I mesi da gennaio dell'anno zero: per fare differenze tra mesi. */
const indiceMese = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;

export const unaTantum = (c: Pick<ContrattoConti, "billing_model" | "ricorrenza">) =>
  c.billing_model === "una_tantum" || c.ricorrenza === "una_tantum";

/** Quanto vale al mese un contratto attivo (stima: per le provvigioni è l'importo medio). */
export function ricorrenteMese(c: Pick<ContrattoConti, "billing_model" | "ricorrenza" | "importo" | "stato">): number {
  if (c.stato !== "attivo" || unaTantum(c)) return 0;
  if (c.ricorrenza === "annuale" && c.billing_model !== "provvigione") return num(c.importo) / 12;
  return num(c.importo);
}

export type StatoIncasso = "dovuto" | "parziale" | "incassato";
export function statoIncasso(dovuto: number, incassato: number): StatoIncasso {
  if (incassato <= 0 && dovuto > 0) return "dovuto";
  return incassato >= dovuto ? "incassato" : "parziale";
}

/**
 * Il contratto va proposto nella chiusura di questo mese?
 * Una-tantum: una volta sola. Annuale: una volta per anno contrattuale, contato
 * dal mese di inizio. Mai prima dell'inizio. Un mese già registrato si
 * ripresenta sempre, per poterlo correggere. Le provvigioni si calcolano ogni mese, qualunque sia la ricorrenza.
 */
export function daProporreNelMese(c: ContrattoConti, periodo: string, periodiRegistrati: string[]): boolean {
  if (periodiRegistrati.some((p) => mese(p) === mese(periodo))) return true;
  if (c.data_inizio && mese(periodo) < mese(c.data_inizio)) return false;
  if (unaTantum(c)) return periodiRegistrati.length === 0;
  if (c.ricorrenza !== "annuale" || c.billing_model === "provvigione" || !c.data_inizio) return true;
  const inizio = indiceMese(c.data_inizio);
  const anno = Math.floor((indiceMese(periodo) - inizio) / 12);
  return !periodiRegistrati.some((p) => Math.floor((indiceMese(p) - inizio) / 12) === anno);
}

export interface ContoContratto {
  incassatoTot: number;
  /** quanto manca, sommando ogni mese fino a quello corrente */
  daIncassare: number;
  /** la parte di `daIncassare` dei mesi già finiti */
  inRitardo: number;
  /** il mese più vecchio non saldato, YYYY-MM-DD */
  scopertoDa: string | null;
  registrati: number;
}
export const CONTO_VUOTO: ContoContratto = { incassatoTot: 0, daIncassare: 0, inRitardo: 0, scopertoDa: null, registrati: 0 };

/** Gli incassi riassunti contratto per contratto. `meseCorrente` = YYYY-MM. */
export function contiPerContratto(incassi: IncassoConti[], meseCorrente: string): Map<string, ContoContratto> {
  const out = new Map<string, ContoContratto>();
  for (const b of incassi) {
    const c = out.get(b.service_client_id) ?? { ...CONTO_VUOTO };
    const incassato = num(b.importo_incassato);
    const manca = Math.max(0, num(b.importo_dovuto) - incassato);
    c.registrati += 1;
    c.incassatoTot += incassato;
    if (manca > 0 && mese(b.periodo) <= meseCorrente) {
      c.daIncassare += manca;
      if (mese(b.periodo) < meseCorrente) c.inRitardo += manca;
      if (!c.scopertoDa || b.periodo < c.scopertoDa) c.scopertoDa = b.periodo;
    }
    out.set(b.service_client_id, c);
  }
  return out;
}

/** Un pagamento entrato davvero, con la sua data (aedix_service_payments). */
export interface Pagamento { billing_id: string; importo: number; data: string }

/** Quanto è entrato nel mese (YYYY-MM), pagamento per pagamento: un mese pagato in due volte conta nei due mesi giusti. */
export const incassatoNelMese = (pagamenti: Pick<Pagamento, "importo" | "data">[], meseCorrente: string): number =>
  pagamenti.reduce((t, p) => (mese(p.data) === meseCorrente ? t + num(p.importo) : t), 0);

export function sommaConti(conti: ContoContratto[]): ContoContratto {
  return conti.reduce((t, c) => ({
    incassatoTot: t.incassatoTot + c.incassatoTot,
    daIncassare: t.daIncassare + c.daIncassare,
    inRitardo: t.inRitardo + c.inRitardo,
    scopertoDa: !t.scopertoDa ? c.scopertoDa : !c.scopertoDa ? t.scopertoDa : c.scopertoDa < t.scopertoDa ? c.scopertoDa : t.scopertoDa,
    registrati: t.registrati + c.registrati,
  }), { ...CONTO_VUOTO });
}

/** Giorni passati dall'ultimo giorno del mese più vecchio non saldato; 0 se non è ancora finito. */
export function giorniRitardo(scopertoDa: string | null, oggi: string): number {
  if (!scopertoDa) return 0;
  const [a, m] = scopertoDa.split("-").map(Number);
  // `m` parte da 1: il giorno zero del mese dopo è l'ultimo di quello scoperto.
  return Math.max(0, Math.round((Date.parse(`${oggi.slice(0, 10)}T00:00:00Z`) - Date.UTC(a, m, 0)) / 86_400_000));
}

/** Un sollecito preparato o una data promessa (aedix_service_followups): sono del cliente, non del contratto. */
export interface EventoCliente {
  id: string;
  contact_id: string;
  tipo: "sollecito" | "promessa";
  giorno: string;
  /** gli incassi non saldati a cui si riferisce */
  incassi: string[];
  /** il primo e l'ultimo mese di quegli incassi, per scriverlo */
  da: string;
  fino: string;
  importo: number | null;
  canale: "whatsapp" | "email" | "copia" | null;
  /** null su una promessa: la data è stata tolta */
  promessa_data: string | null;
  nota: string | null;
  created_at: string;
}

/** Gli id degli incassi non saldati, fino al mese corrente. */
export const incassiScoperti = (incassi: (IncassoConti & { id: string })[], meseCorrente: string): string[] =>
  incassi.filter((b) => mese(b.periodo) <= meseCorrente && num(b.importo_dovuto) > num(b.importo_incassato)).map((b) => b.id);
export interface Promessa { id: string; data: string; nota: string | null; /** la data è passata e i soldi non sono arrivati */ mancata: boolean }

/** L'ultima promessa e l'ultimo sollecito ancora validi: contano finché manca uno degli incassi a cui si riferivano. */
export function seguitoCliente(eventi: EventoCliente[], scoperti: string[], oggi: string): { promessa: Promessa | null; sollecitato: string | null } {
  const vale = (e: EventoCliente) => e.incassi.some((id) => scoperti.includes(id));
  // Conta solo l'ultima: cambiata o tolta, quella di prima non torna.
  const p = eventi.filter((e) => e.tipo === "promessa").sort((a, b) => a.created_at.localeCompare(b.created_at)).at(-1);
  return {
    promessa: p?.promessa_data && vale(p) ? { id: p.id, data: p.promessa_data, nota: p.nota, mancata: p.promessa_data < oggi } : null,
    sollecitato: eventi.filter((e) => e.tipo === "sollecito" && vale(e)).map((e) => e.giorno).sort().at(-1) ?? null,
  };
}

const giorniTra = (da: string, a: string) => Math.round((Date.parse(`${a.slice(0, 10)}T00:00:00Z`) - Date.parse(`${da.slice(0, 10)}T00:00:00Z`)) / 86_400_000);

/** Si può sollecitare chi ha mesi già finiti da pagare, o ha mancato la data promessa. */
export const sollecitabile = (inRitardo: number, promessa: Promessa | null) => inRitardo > 0 || !!promessa?.mancata;

/** Ogni quanti giorni ha senso risentire chi non paga. */
export const GIORNI_TRA_SOLLECITI = 7;

/** Da sentire oggi: non chi ha promesso una data che deve ancora venire, né chi è stato appena sollecitato. */
export function daSollecitareOggi(inRitardo: number, promessa: Promessa | null, sollecitato: string | null, oggi: string): boolean {
  if (!sollecitabile(inRitardo, promessa) || (promessa && !promessa.mancata)) return false;
  // La promessa mancata riapre il discorso: il sollecito di prima non conta più.
  if (!sollecitato || (promessa && sollecitato <= promessa.data)) return true;
  return giorniTra(sollecitato, oggi) >= GIORNI_TRA_SOLLECITI;
}

/** Da quanti giorni prima si avvisa che un contratto scade. */
export const PREAVVISO_SCADENZA = 30;
/** I giorni che mancano alla scadenza (negativi: già passata), solo per i contratti attivi da guardare adesso. */
export function giorniAllaScadenza(c: Pick<ContrattoConti, "stato" | "scadenza">, oggi: string): number | null {
  if (c.stato !== "attivo" || !c.scadenza) return null;
  const giorni = giorniTra(oggi, c.scadenza);
  return giorni <= PREAVVISO_SCADENZA ? giorni : null;
}

/** La scadenza spostata di un anno, o di più se è passata da tempo: una appena rinnovata non deve risultare già in scadenza. */
export function scadenzaRinnovata(scadenza: string, oggi: string): string {
  const [a, m, g] = scadenza.slice(0, 10).split("-").map(Number);
  for (let anno = a + 1; ; anno++) {
    // Il 29 febbraio diventa 28 negli anni che non ce l'hanno.
    const giorno = Math.min(g, new Date(Date.UTC(anno, m, 0)).getUTCDate());
    const data = `${anno}-${String(m).padStart(2, "0")}-${String(giorno).padStart(2, "0")}`;
    if (giorniTra(oggi, data) > PREAVVISO_SCADENZA) return data;
  }
}

/** Chi va guardato prima: promessa mancata, ritardo, promessa in attesa, il resto. */
export const urgenza = (ritardo: number, promessa: Promessa | null): number =>
  promessa ? (promessa.mancata ? 3 : 1) : ritardo > 0 ? 2 : 0;

/* ── Registro dei pagamenti: un cliente per riga, un mese per colonna ── */

/** Un incasso registrato, con quello che serve a segnarlo pagato. */
export interface IncassoRegistro extends IncassoConti {
  id: string;
  provvigione_pct?: number | null;
  provvigione_importo?: number | null;
  provvigione_stato?: string | null;
  /** i pagamenti che compongono l'incassato, dal più vecchio */
  pagamenti?: Pagamento[];
}

/** `quanti` mesi (YYYY-MM-01) che finiscono `indietro` mesi prima di quello corrente (YYYY-MM). */
export function finestraMesi(meseCorrente: string, quanti: number, indietro = 0): string[] {
  const ultimo = indiceMese(`${meseCorrente}-01`) - indietro;
  return Array.from({ length: quanti }, (_, i) => {
    const m = ultimo - quanti + 1 + i;
    return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}-01`;
  });
}

/**
 * In questo mese ci si aspettava un importo che nessuno ha registrato?
 * Diverso da `daProporreNelMese`: un annuale o una una-tantum mancano nel loro
 * mese soltanto, non in tutti quelli che seguono.
 */
export function mancaRegistrazione(c: ContrattoConti, periodo: string, periodiRegistrati: string[], meseCorrente: string): boolean {
  if (c.stato !== "attivo" || !c.data_inizio) return false;
  if (mese(periodo) > meseCorrente || mese(periodo) < mese(c.data_inizio)) return false;
  if (periodiRegistrati.some((p) => mese(p) === mese(periodo))) return false;
  if (unaTantum(c)) return mese(periodo) === mese(c.data_inizio) && periodiRegistrati.length === 0;
  if (c.ricorrenza === "annuale" && c.billing_model !== "provvigione" && periodo.slice(5, 7) !== c.data_inizio.slice(5, 7)) return false;
  return daProporreNelMese(c, periodo, periodiRegistrati);
}

/** Tutti i mesi mai registrati di un contratto attivo, dal suo inizio a oggi. */
export function mesiDaRegistrare(c: ContrattoConti, periodiRegistrati: string[], meseCorrente: string): string[] {
  if (!c.data_inizio) return [];
  const quanti = indiceMese(`${meseCorrente}-01`) - indiceMese(c.data_inizio) + 1;
  return quanti > 0 ? finestraMesi(meseCorrente, quanti).filter((m) => mancaRegistrazione(c, m, periodiRegistrati, meseCorrente)) : [];
}

/** «esente»: il mese è registrato, ma non si doveva niente. */
export type StatoCasella = "vuoto" | "manca" | "esente" | StatoIncasso;
export interface VoceCasella<C> { contratto: C; incasso: IncassoRegistro | null }
export interface Casella<C> { periodo: string; stato: StatoCasella; dovuto: number; incassato: number; /** quanto manca, servizio per servizio */ manca: number; voci: VoceCasella<C>[] }

/** Le caselle di uno o più contratti per i mesi chiesti. */
export function caselleMesi<C extends ContrattoConti>(contratti: C[], incassi: Map<string, IncassoRegistro[]>, mesi: string[], meseCorrente: string): Casella<C>[] {
  return mesi.map((periodo) => {
    const voci: VoceCasella<C>[] = [];
    for (const contratto of contratti) {
      const suoi = incassi.get(contratto.id) ?? [];
      const incasso = suoi.find((b) => mese(b.periodo) === mese(periodo)) ?? null;
      if (incasso || mancaRegistrazione(contratto, periodo, suoi.map((b) => b.periodo), meseCorrente)) voci.push({ contratto, incasso });
    }
    const registrate = voci.flatMap((v) => (v.incasso ? [v.incasso] : []));
    const dovuto = registrate.reduce((t, b) => t + num(b.importo_dovuto), 0);
    const incassato = registrate.reduce((t, b) => t + num(b.importo_incassato), 0);
    // Un incasso in più su un servizio non copre quello che manca su un altro.
    const manca = registrate.reduce((t, b) => t + Math.max(0, num(b.importo_dovuto) - num(b.importo_incassato)), 0);
    const stato: StatoCasella = !voci.length ? "vuoto"
      : manca > 0 ? (incassato > 0 ? "parziale" : "dovuto")
      : registrate.length < voci.length ? "manca"
      : dovuto === 0 && incassato === 0 ? "esente" : "incassato";
    return { periodo, stato, dovuto, incassato, manca, voci };
  });
}

/** Un mese che aspetta soldi: registrato e non saldato, oppure mai registrato ma di importo noto. */
export interface MeseAperto<C> { contratto: C; periodo: string; incasso: IncassoRegistro | null; manca: number }

/** I mesi aperti di un cliente fino a quello corrente, dal più vecchio. */
export function mesiAperti<C extends ContrattoConti>(contratti: C[], incassi: Map<string, IncassoRegistro[]>, meseCorrente: string): MeseAperto<C>[] {
  return contratti.flatMap((contratto): MeseAperto<C>[] => {
    const suoi = incassi.get(contratto.id) ?? [];
    const registrati = suoi.filter((b) => mese(b.periodo) <= meseCorrente).map((incasso) => ({ contratto, periodo: incasso.periodo, incasso, manca: Math.round((num(incasso.importo_dovuto) - num(incasso.importo_incassato)) * 100) / 100 }));
    // Provvigioni e importi variabili non registrati: quanto è dovuto non si sa ancora.
    const mancanti = contratto.billing_model === "provvigione" ? [] : mesiDaRegistrare(contratto, suoi.map((b) => b.periodo), meseCorrente).map((periodo): MeseAperto<C> => ({ contratto, periodo, incasso: null, manca: num(contratto.importo) }));
    return [...registrati, ...mancanti].filter((m) => m.manca > 0);
  }).sort((a, b) => a.periodo.localeCompare(b.periodo));
}

/** Divide un pagamento tra i mesi, saldando prima i più vecchi. Quello che avanza non viene assegnato. */
export function ripartisci<M extends { manca: number }>(mesi: M[], entrato: number): { mese: M; importo: number }[] {
  let resto = Math.round(entrato * 100);
  return mesi.flatMap((m) => {
    const quota = Math.min(resto, Math.round(m.manca * 100));
    resto -= quota;
    return quota > 0 ? [{ mese: m, importo: quota / 100 }] : [];
  });
}

/** I campi da scrivere quando entra un pagamento su un mese già registrato. */
export function conPagamento(b: IncassoRegistro, entrato: number, data: string) {
  const prima = num(b.importo_incassato);
  const importo_incassato = Math.round((prima + entrato) * 100) / 100;
  const pct = b.provvigione_pct;
  // La provvigione del commerciale è una % sull'incassato: segue il pagamento,
  // salvo che sia già pagata o che qualcuno l'abbia corretta a mano.
  const segue = pct != null && b.provvigione_stato !== "pagata" && Math.round((prima * pct) / 100) === Math.round(num(b.provvigione_importo));
  return {
    importo_incassato,
    data_incasso: data,
    stato: statoIncasso(num(b.importo_dovuto), importo_incassato),
    ...(segue ? { provvigione_importo: Math.round((importo_incassato * pct) / 100) } : {}),
  };
}
