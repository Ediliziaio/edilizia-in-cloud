/**
 * La scala unica dello stato di un materiale della commessa.
 *
 * Prima la stessa riga aveva tre stati con nomi diversi: lo stato scritto
 * sulla riga (order_items.status), lo stato dell'ordine collegato e lo stato
 * d'acquisto calcolato. La testata contava uno, i filtri un altro, le righe un
 * terzo: «0 da ordinare» in alto e «6 Da Ordinare» nel filtro, sulla stessa
 * commessa. Qui c'è UNA scala, calcolata da tutti i dati insieme, e testata,
 * fasi, filtri e righe la leggono da questa funzione.
 *
 *   Da ordinare → In offerta → In bozza d'ordine → Ordinato → Consegnato → Installato
 *
 * Regole, dalla più avanzata:
 *   - Installato: la riga è segnata «installato».
 *   - Consegnato: la quantità prevista è arrivata tutta, con gli ordini o senza
 *     (la bolla si carica anche senza ordine), o l'ha coperta la scorta del
 *     magazzino (copertoSenzaOrdine); oppure la riga è segnata in magazzino,
 *     disponibile, prenotata o in cantiere. Se l'unità dell'ordine è diversa da
 *     quella della riga le quantità non si confrontano: conta che ogni riga
 *     d'ordine emessa sia arrivata per intero.
 *   - Ordinato: c'è almeno un ordine emesso (inviato, confermato, parziale,
 *     ricevuto in parte) o la riga è segnata ordinata / in produzione / in arrivo.
 *     Se è arrivato qualcosa ma non tutto, il dettaglio lo dice.
 *   - In bozza d'ordine: c'è un ordine collegato ancora in bozza.
 *   - In offerta: la riga è in una richiesta d'offerta.
 *   - Da ordinare: niente di tutto questo.
 * Gli ordini annullati non contano.
 */
import { ODA_STATI_EMESSI } from "@/lib/odaStatus";
import { copertoSenzaOrdine, type RigaCoperta } from "@/lib/orders/copertoSenzaOrdine";
import { normalizzaUnita } from "./generaDistinta";

export type StatoMateriale = "da_ordinare" | "in_offerta" | "in_bozza_oda" | "ordinato" | "consegnato" | "installato";

export const SCALA_STATI: StatoMateriale[] = ["da_ordinare", "in_offerta", "in_bozza_oda", "ordinato", "consegnato", "installato"];

export const ETICHETTA_STATO_MATERIALE: Record<StatoMateriale, string> = {
  da_ordinare: "Da ordinare",
  in_offerta: "In offerta",
  in_bozza_oda: "In bozza d'ordine",
  ordinato: "Ordinato",
  consegnato: "Consegnato",
  installato: "Installato",
};

/** Dove al plurale cambia: «3 consegnati», non «3 consegnato». */
const PLURALE_STATO: Partial<Record<StatoMateriale, string>> = {
  ordinato: "Ordinati", consegnato: "Consegnati", installato: "Installati",
};

/** Gli stati in cui il materiale aspetta ancora un ordine emesso. */
export const STATI_DA_ORDINARE: StatoMateriale[] = ["da_ordinare", "in_offerta"];
/** Gli stati in cui il materiale è arrivato. */
export const STATI_ARRIVATI: StatoMateriale[] = ["consegnato", "installato"];

export interface RigaOrdineCollegata {
  order_item_id: string | null;
  quantity: number;
  quantity_received: number;
  unit_of_measure?: string | null;
  purchase_orders: {
    id?: string;
    oda_number: string;
    status: string;
    issue_date?: string | null;
    expected_delivery_date?: string | null;
    actual_delivery_date?: string | null;
  };
}

export interface OrdineDellaRiga {
  numero: string;
  stato: string;
  /** Data dell'ordine (emissione). */
  data: string | null;
  /** Arrivo: effettivo se c'è, altrimenti previsto. */
  arrivo: string | null;
  arrivato: boolean;
}

export interface InfoStatoMateriale {
  stato: StatoMateriale;
  /** «Arrivati 3 di 10», «Arrivo parziale»: solo quando serve. */
  dettaglio: string | null;
  ordini: OrdineDellaRiga[];
  /** L'ordine usa un'unità diversa dalla riga: le quantità non si confrontano. */
  unitaDaVerificare: { unitaRiga: string; unitaOrdine: string[] } | null;
  /**
   * La differenza si sistema senza rischi: la riga vale 1 pezzo (o non ha
   * unità) e ogni riga d'ordine è 1 «a corpo». Allineare vuol dire scrivere
   * «a corpo» sulla riga della commessa; l'ordine non si tocca.
   */
  allineaA: string | null;
  /** È arrivato tutto, e lo dicono le quantità: non lo stato scritto sulla riga. */
  arrivato?: boolean;
}

export interface RigaPerStato extends RigaCoperta {
  id?: string;
  quantity: number;
  status?: string | null;
  supplier_rfq_item_id?: string | null;
  unita_misura?: string | null;
}

/** Gli stati scritti sulla riga che vogliono dire «la merce c'è» e «è ordinata». */
export const STATI_RIGA_ARRIVATI = ["in_magazzino", "disponibile", "prenotato", "in_cantiere"];
export const STATI_RIGA_ORDINATI = ["ordinato", "in_arrivo", "in_produzione", "in_lavorazione"];

/** Come la confronta planMaterial: minuscole, vuota = pezzi. */
const unitaGrezza = (u: string | null | undefined) => (u ?? "").trim().toLowerCase();
const unitaRigaDi = (r: { unita_misura?: string | null }) => unitaGrezza(r.unita_misura) || "pz";

export const eACorpo = (u: string | null | undefined) => normalizzaUnita(u) === "a corpo";

const arrotonda = (n: number) => Math.round(n * 1_000_000) / 1_000_000;
const num = (n: unknown) => (Number.isFinite(Number(n)) ? Number(n) : 0);
const numero = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2, useGrouping: true });

export function statoMateriale(riga: RigaPerStato, copertura: RigaOrdineCollegata[]): InfoStatoMateriale {
  const q = num(riga.quantity);
  const attive = copertura.filter((c) => (riga.id == null || c.order_item_id === riga.id) && c.purchase_orders?.status !== "annullato");
  const emesse = attive.filter((c) => (ODA_STATI_EMESSI as string[]).includes(c.purchase_orders.status));
  const bozze = attive.filter((c) => c.purchase_orders.status === "bozza");

  const unitaRiga = unitaRigaDi(riga);
  const diverse = [...new Set(attive.map((c) => unitaGrezza(c.unit_of_measure)).filter((u) => u && u !== unitaRiga))];
  const unitaDaVerificare = diverse.length ? { unitaRiga, unitaOrdine: diverse } : null;
  const allineaA = unitaDaVerificare
    && unitaRiga === "pz"
    && q === 1 && diverse.length === 1 && eACorpo(diverse[0])
    && attive.every((c) => num(c.quantity) === 1 && unitaGrezza(c.unit_of_measure) === diverse[0])
    ? diverse[0] : null;

  const ordini = new Map<string, OrdineDellaRiga>();
  for (const c of attive) {
    const po = c.purchase_orders;
    const prima = ordini.get(po.oda_number);
    const arrivata = num(c.quantity_received) >= num(c.quantity) && num(c.quantity) > 0;
    ordini.set(po.oda_number, {
      numero: po.oda_number,
      stato: po.status,
      data: po.issue_date ?? null,
      arrivo: po.actual_delivery_date ?? po.expected_delivery_date ?? null,
      arrivato: (prima?.arrivato ?? true) && (arrivata || po.status === "ricevuto"),
    });
  }

  const ordinata = arrotonda(emesse.reduce((n, c) => n + num(c.quantity), 0));
  const ricevuta = arrotonda(emesse.reduce((n, c) => n + num(c.quantity_received), 0));
  const senzaOrdine = copertoSenzaOrdine(riga, ricevuta, !!unitaDaVerificare);
  const arrivata = arrotonda(ricevuta + senzaOrdine.arrivato);
  // La parte messa da parte dalla scorta è già nostra: deve arrivare il resto.
  const serve = arrotonda(Math.max(0, q - senzaOrdine.daScorta));
  const tuttoArrivato = unitaDaVerificare
    ? emesse.length > 0 && emesse.every((c) => c.purchase_orders.status === "ricevuto" || (num(c.quantity) > 0 && num(c.quantity_received) >= num(c.quantity)))
    : q > 0 && arrivata >= serve;

  const info = (stato: StatoMateriale, dettaglio: string | null = null): InfoStatoMateriale => ({
    stato, dettaglio, ordini: [...ordini.values()], unitaDaVerificare, allineaA, arrivato: tuttoArrivato,
  });
  const parziale = arrivata <= 0 ? null : unitaDaVerificare ? "Arrivo parziale" : `Arrivati ${numero(arrivata)} di ${numero(serve)}`;

  if (riga.status === "installato") return info("installato");
  if (tuttoArrivato || STATI_RIGA_ARRIVATI.includes(riga.status ?? "")) return info("consegnato");
  if (emesse.length > 0 || STATI_RIGA_ORDINATI.includes(riga.status ?? "")) {
    const inParte = !unitaDaVerificare && emesse.length > 0 && ordinata < serve;
    return info("ordinato", parziale ?? (inParte ? `Ordinati ${numero(ordinata)} di ${numero(serve)}` : null));
  }
  if (bozze.length > 0) return info("in_bozza_oda", parziale);
  if (riga.supplier_rfq_item_id) return info("in_offerta", parziale);
  return info("da_ordinare", parziale);
}

/** Lo stato d'acquisto di prima (5 valori) portato sulla scala: per le righe che non hanno la copertura. */
export function scalaDaStatoAcquisto(stato: string, status?: string | null): StatoMateriale {
  if (status === "installato") return "installato";
  return (SCALA_STATI as string[]).includes(stato) ? (stato as StatoMateriale) : "da_ordinare";
}

/** Lo stato sulla scala unica di una riga; quelle senza copertura calcolata passano dallo stato d'acquisto. */
export function infoStato(m: { scala?: InfoStatoMateriale; stato: string; status?: string | null; oda?: string[] }): InfoStatoMateriale {
  return m.scala ?? {
    stato: scalaDaStatoAcquisto(m.stato, m.status),
    dettaglio: null,
    ordini: (m.oda ?? []).map((n): OrdineDellaRiga => ({ numero: n, stato: "", data: null, arrivo: null, arrivato: false })),
    unitaDaVerificare: null,
    allineaA: null,
  };
}

export type ConteggioStati = Record<StatoMateriale, number> & { totale: number };

/** Quanti materiali per stato: lo stesso conto per testata, fasi e filtri. */
export function contaStati(stati: StatoMateriale[]): ConteggioStati {
  const c = { totale: stati.length } as ConteggioStati;
  for (const s of SCALA_STATI) c[s] = 0;
  for (const s of stati) c[s]++;
  return c;
}

/** «2 da ordinare · 1 ordinato»: solo gli stati presenti, nell'ordine della scala. */
export function riassuntoStati(c: ConteggioStati, t: (frase: string) => string = (frase) => frase): string {
  return SCALA_STATI.filter((s) => c[s] > 0)
    .map((s) => `${c[s]} ${t((c[s] > 1 && PLURALE_STATO[s]) || ETICHETTA_STATO_MATERIALE[s]).toLowerCase()}`).join(" · ");
}

/** Una fase è completa quando tutti i suoi materiali sono arrivati. */
export function faseCompleta(c: ConteggioStati): boolean {
  return c.totale > 0 && STATI_ARRIVATI.reduce((n, s) => n + c[s], 0) === c.totale;
}

/**
 * La descrizione da mostrare sotto il nome: senza le etichette tecniche tra
 * parentesi quadre («[DEMO HISTORY 2026 v1]»), e solo se dice qualcosa in più
 * del nome.
 */
export function descrizioneVisibile(nome: string, descrizione: string | null | undefined): string | null {
  const pulita = (descrizione ?? "").replace(/\[[^[\]]*\]/g, " ").replace(/\s+/g, " ").trim();
  if (!pulita) return null;
  const n = (s: string) => s.toLowerCase().replace(/[^a-z0-9àèéìòù]+/g, " ").trim();
  if (n(pulita) === n(nome) || n(nome).includes(n(pulita))) return null;
  return pulita;
}

/** Quantità leggibile: «a corpo» per le voci a corpo, altrimenti «37 pz». */
export function quantitaLeggibile(quantita: number, unita: string | null | undefined, unitaOrdine?: string[] | null): { numero: string; unita: string } {
  const aCorpo = eACorpo(unita) || (!unitaGrezza(unita) && (unitaOrdine ?? []).some(eACorpo));
  if (aCorpo) return { numero: quantita === 1 ? "" : numero(quantita), unita: "a corpo" };
  return { numero: numero(quantita), unita: unitaGrezza(unita) || "pz" };
}

/** «62,5 mq» in un testo solo. */
export function quantitaConUnita(quantita: number, unita: string | null | undefined): string {
  const q = quantitaLeggibile(quantita, unita);
  return [q.numero, q.unita].filter(Boolean).join(" ");
}

/**
 * Lo stato si cambia a mano solo per i passi che nessun documento decide.
 * «In offerta» e «In bozza d'ordine» li scrive la richiesta d'offerta o
 * l'ordine, quindi non si scelgono; e sotto il passo che i documenti
 * dimostrano non si scende: con un ordine emesso la riga non torna «Da
 * ordinare», qualunque cosa dica il campo. Ogni passo scelto si scrive sulla
 * riga con lo stato qui accanto.
 */
export const STATUS_DEL_PASSO: Partial<Record<StatoMateriale, string>> = {
  da_ordinare: "da_ordinare",
  ordinato: "ordinato",
  consegnato: "in_magazzino",
  installato: "installato",
};

/** Il passo più avanzato che ordini, arrivi e offerte dimostrano da soli. */
export function passoDaiDocumenti(info: Pick<InfoStatoMateriale, "ordini" | "arrivato">, inOfferta: boolean): StatoMateriale {
  if (info.arrivato) return "consegnato";
  const emessi = info.ordini.filter((o) => (ODA_STATI_EMESSI as string[]).includes(o.stato));
  if (emessi.length > 0) return emessi.every((o) => o.arrivato) ? "consegnato" : "ordinato";
  if (info.ordini.some((o) => o.stato === "bozza")) return "in_bozza_oda";
  return inOfferta ? "in_offerta" : "da_ordinare";
}

export interface PassoScegliibile {
  stato: StatoMateriale;
  /** Lo stato da scrivere sulla riga; null = il passo lo decide un documento. */
  status: string | null;
  attuale: boolean;
  /** Perché non si sceglie, se non si sceglie. */
  motivo: string | null;
}

export function passiScegliibili(info: Pick<InfoStatoMateriale, "stato" | "ordini" | "arrivato">, inOfferta: boolean): PassoScegliibile[] {
  const minimo = SCALA_STATI.indexOf(passoDaiDocumenti(info, inOfferta));
  // Arrivata senza un ordine emesso: non c'è un ordine da citare.
  const senzaOrdine = !!info.arrivato && !info.ordini.some((o) => (ODA_STATI_EMESSI as string[]).includes(o.stato));
  const numeri = info.ordini.map((o) => o.numero).join(", ");
  return SCALA_STATI.map((stato, i) => {
    const status = STATUS_DEL_PASSO[stato] ?? null;
    const motivo = !status
      ? stato === "in_offerta" ? "Lo decide la richiesta d'offerta" : "Lo decide l'ordine in bozza"
      : i < minimo && senzaOrdine ? "La merce c'è già"
      : i < minimo ? `L'ordine ${numeri || "collegato"} dice già «${ETICHETTA_STATO_MATERIALE[SCALA_STATI[minimo]].toLowerCase()}»` : null;
    return { stato, status: motivo ? null : status, attuale: stato === info.stato, motivo };
  });
}

export type StatoInCantiere = "posato" | "arrivato" | "arrivato_in_parte" | "non_arrivato";

export const ETICHETTA_IN_CANTIERE: Record<StatoInCantiere, string> = {
  posato: "Posato",
  arrivato: "Arrivato",
  arrivato_in_parte: "Arrivato in parte",
  non_arrivato: "Non ancora arrivato",
};

/**
 * Lo stato che serve a chi va in cantiere: c'è o non c'è. Dal telefono non si
 * leggono gli ordini al fornitore, solo le righe d'ordine con il ricevuto:
 * «arrivato» quando ogni riga d'ordine è arrivata per intero, quando il
 * previsto è arrivato senza ordine o c'è già a magazzino, o la riga è segnata
 * così; «in parte» se è arrivato qualcosa.
 */
export function statoInCantiere(
  riga: RigaCoperta & { status?: string | null; quantity?: number | null },
  righeOrdine: ReadonlyArray<{ quantity: number | null; quantity_received: number | null }>,
): StatoInCantiere {
  if (riga.status === "installato") return "posato";
  if (STATI_RIGA_ARRIVATI.includes(riga.status ?? "")) return "arrivato";
  const conQuantita = righeOrdine.filter((r) => num(r.quantity) > 0);
  if (conQuantita.length && conQuantita.every((r) => num(r.quantity_received) >= num(r.quantity))) return "arrivato";
  const { arrivato, daScorta } = copertoSenzaOrdine(riga, 0, false);
  if (num(riga.quantity) > 0 && arrotonda(arrivato + daScorta) >= num(riga.quantity)) return "arrivato";
  if (arrivato + daScorta > 0 || righeOrdine.some((r) => num(r.quantity_received) > 0)) return "arrivato_in_parte";
  return "non_arrivato";
}
