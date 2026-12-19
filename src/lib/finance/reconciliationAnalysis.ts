/**
 * reconciliationAnalysis — logica pura della riconciliazione bancaria.
 *
 * Estratto da BankReconciliation.tsx per renderlo testabile senza React/Supabase.
 * Tutto in sola lettura: nessun movimento di denaro, nessuna scrittura.
 * Copre: scoring di match transazione↔fattura e rilevamento anomalie/segnali
 * (fatture scadute, accrediti senza fattura, match ambigui, possibili duplicati).
 */

import { AlertTriangle, CalendarClock, Copy, HelpCircle } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const fmtEur = (n: number) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);

export interface MatchSuggestion {
  invoice: any;
  score: number;
  reasons: string[];
}

/** Fuzzy name matching: confronta nomi normalizzati (alfanumerici, lowercase). */
export function fuzzyMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const na = normalize(a);
  const nb = normalize(b);
  return na.includes(nb) || nb.includes(na);
}

/**
 * Riconosce il numero fattura dentro la causale di un bonifico (es. "SALDO FATTURA
 * 415/2026", "Fatt. 412-2026", "ns. ft 5/2026"). È il segnale più forte: la banca
 * cita esplicitamente la fattura. Per i numeri corti (<3 char) richiede la parola
 * "fattura/fatt/ft/n." vicino, per evitare falsi positivi (es. un "5" qualsiasi).
 */
export function invoiceNumberInCausale(description: string, invoiceNumber: string): boolean {
  if (!description || !invoiceNumber) return false;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const inv = norm(invoiceNumber);
  if (inv.length < 2) return false;
  const desc = norm(description);
  // Numero "ricco" (>=3 char, es. 4152026): basta che compaia nella causale.
  if (inv.length >= 3 && desc.includes(inv)) return true;
  // Numero corto: serve un marcatore "fattura/fatt/ft/n." vicino al numero.
  const m = description.toLowerCase().match(/(?:fattura|fatt\.?|ft\.?|n\.?)\s*0*([0-9]{1,6})(?:\s*[/-]\s*([0-9]{2,4}))?/);
  if (m) {
    const candidate = norm(m[1] + (m[2] || ""));
    if (candidate === inv || norm(m[1]) === inv) return true;
  }
  return false;
}

/**
 * Calcola un punteggio di compatibilità tra una transazione bancaria e una
 * fattura aperta. Restituisce null sotto la soglia minima (score < 50).
 * Pesi: importo esatto +50 / simile +35, IBAN +30, nome +20.
 */
export function computeMatchScore(tx: any, inv: any): MatchSuggestion | null {
  let score = 0;
  const reasons: string[] = [];
  const txAmount = Math.abs(tx.amount);
  const invTotal = Number(inv.total || 0) - Number(inv.paid_amount || 0);

  // N° fattura nella causale del bonifico: segnale più forte (la banca cita la fattura).
  // Le fatture interne hanno anche la forma breve «37/2026» (numero_breve): chi
  // paga scrive più spesso quella che «FT-2026-0037».
  if (invoiceNumberInCausale(tx.description || "", inv.invoice_number || "")
      || invoiceNumberInCausale(tx.description || "", inv.numero_breve || "")) {
    score += 60;
    reasons.push("N° fattura in causale");
  }

  // Amount match (within 1% or €5)
  const diff = Math.abs(txAmount - invTotal);
  const tolerance = Math.max(invTotal * 0.01, 5);
  if (diff === 0) {
    score += 50;
    reasons.push("Importo esatto");
  } else if (diff <= tolerance) {
    score += 35;
    reasons.push(`Importo simile (diff. ${fmtEur(diff)})`);
  } else if (txAmount > 0 && invTotal > 0 && txAmount < invTotal) {
    // Acconto: il bonifico salda solo PARTE della fattura. Punti modesti (da solo non
    // basta la soglia; rilevante se combinato con n° fattura / IBAN / nome).
    score += 10;
    reasons.push(`Possibile acconto (residuo ${fmtEur(invTotal - txAmount)})`);
  }

  // IBAN match — l'IBAN della fattura può comparire come ordinante o come
  // beneficiario del movimento: vale UNA volta sola. Contarlo su entrambi i lati
  // gonfiava il punteggio a +60 (e ripeteva la motivazione) su un unico indizio.
  const normIban = (s: unknown) => String(s || "").replace(/\s/g, "").toUpperCase();
  const invIban = normIban(inv.bank_iban);
  if (invIban && (normIban(tx.creditor_iban) === invIban || normIban(tx.debtor_iban) === invIban)) {
    score += 30;
    reasons.push("IBAN corrispondente");
  }

  // Name match
  const txName = tx.creditor_name || tx.debtor_name || tx.description || "";
  const invName = inv.client_company_name || "";
  if (fuzzyMatch(txName, invName)) {
    score += 20;
    reasons.push("Nome cliente simile");
  }

  if (score < 50) return null;
  return { invoice: inv, score, reasons };
}

/** Soglia minima di punteggio per un auto-match (riconciliazione automatica). */
export const AUTO_MATCH_MIN_SCORE = 80;
/** Distacco minimo sul 2° candidato per considerare il match NON ambiguo. */
export const AUTO_MATCH_AMBIGUITY_MARGIN = 15;

/**
 * Sceglie l'unico match forte e NON ambiguo per una transazione, pensato per
 * l'auto-riconciliazione (che muove denaro: aggiorna paid_amount/status della
 * fattura). Ritorna null se nessun candidato raggiunge la soglia, oppure se il
 * secondo candidato è troppo vicino al primo: in quel caso il match è ambiguo e
 * deve deciderlo l'utente, per evitare di agganciare un incasso alla fattura
 * sbagliata.
 */
export function pickAutoMatch(tx: any, invoices: any[]): MatchSuggestion | null {
  const ranked = rankMatches(tx, invoices).filter((m) => m.score >= AUTO_MATCH_MIN_SCORE);
  if (ranked.length === 0) return null;
  const [top, second] = ranked;
  if (second && top.score - second.score < AUTO_MATCH_AMBIGUITY_MARGIN) return null;
  return top;
}

/**
 * Tutti i candidati compatibili con la transazione, dal più probabile al meno.
 * Una sola passata di scoring, riusata da chi deve solo leggere (suggerimento
 * inline, conteggio dei candidati) e da chi deve decidere (auto-match).
 */
export function rankMatches(tx: any, invoices: any[]): MatchSuggestion[] {
  return invoices
    .map((inv) => computeMatchScore(tx, inv))
    .filter((m): m is MatchSuggestion => m !== null)
    .sort((a, b) => b.score - a.score);
}

export interface BestSuggestion {
  best: MatchSuggestion;
  /** Un secondo candidato è troppo vicino: l'abbinamento va scelto a mano. */
  ambiguous: boolean;
  /** Quanti candidati compatibili esistono in tutto. */
  candidates: number;
}

/**
 * Miglior candidato per il suggerimento inline, con il flag di ambiguità.
 * Usa lo STESSO margine dell'auto-match: se il secondo candidato è lì a ridosso,
 * offrire l'abbinamento con un clic sarebbe un invito a sbagliare fattura — in
 * quel caso chi usa la pagina deve scegliere dall'elenco.
 */
export function pickBestSuggestion(tx: any, invoices: any[]): BestSuggestion | null {
  const ranked = rankMatches(tx, invoices);
  if (ranked.length === 0) return null;
  const [best, second] = ranked;
  const ambiguous = !!second && best.score - second.score < AUTO_MATCH_AMBIGUITY_MARGIN;
  return { best, ambiguous, candidates: ranked.length };
}

export interface PaymentApplication {
  newPaidAmount: number;
  newStatus: string;
}

/**
 * Applica un incasso a una fattura: nuovo paid_amount = paid_amount + importo;
 * se copre il totale la fattura passa a "paid", altrimenti lo stato resta
 * invariato. Sola aritmetica (nessuna scrittura su DB), così il calcolo
 * money-critical è verificabile in isolamento.
 */
export function computePaymentApplication(inv: any, matchedAmount: number): PaymentApplication {
  const newPaidAmount = Number(inv.paid_amount || 0) + matchedAmount;
  const newStatus = newPaidAmount >= Number(inv.total || 0) ? "paid" : inv.status;
  return { newPaidAmount, newStatus };
}

/**
 * Annulla un incasso applicato (scollegamento): nuovo paid_amount = paid_amount
 * − importo, mai sotto zero; se la fattura era "paid" torna a "delivered",
 * altrimenti lo stato resta invariato. Sola aritmetica, nessuna scrittura.
 */
export function computePaymentReversal(inv: any, matchedAmount: number): PaymentApplication {
  const newPaidAmount = Math.max(0, Number(inv.paid_amount || 0) - Number(matchedAmount || 0));
  const newStatus = inv.status === "paid" ? "delivered" : inv.status;
  return { newPaidAmount, newStatus };
}

/**
 * Messaggio di riepilogo dell'auto-match. Con il guard anti-ambiguità alcune
 * transazioni con un candidato forte ma non univoco restano volutamente non
 * abbinate: il testo lo rende esplicito così l'utente sa che deve verificarle
 * a mano (le trova evidenziate nel pannello "Anomalie e segnali").
 */
export function autoMatchSummary(matched: number, total: number): string {
  const remaining = Math.max(0, total - matched);
  if (matched === 0) {
    return remaining > 0
      ? `Nessun abbinamento automatico sicuro: ${remaining} transazioni da verificare manualmente`
      : "Nessuna transazione da riconciliare";
  }
  return remaining > 0
    ? `Auto-match: ${matched} riconciliate · ${remaining} ancora da abbinare`
    : `Auto-match completato: ${matched} riconciliazioni`;
}

export type ReconSeverity = "critical" | "warning" | "info";

export interface ReconAnomaly {
  id: string;
  severity: ReconSeverity;
  icon: LucideIcon;
  title: string;
  detail: string;
  /** Quale lista filtrare al click */
  target: "tx" | "inv";
  /** ID degli elementi coinvolti (transazioni o fatture) */
  ids: string[];
}

const normName = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Rileva anomalie e segnali sui dati bancari (sola lettura, nessun movimento):
 * fatture scadute non incassate, accrediti senza fattura corrispondente,
 * match ambigui (più candidati forti) e possibili pagamenti duplicati.
 */
export function detectReconAnomalies(transactions: any[], invoices: any[]): ReconAnomaly[] {
  const out: ReconAnomaly[] = [];
  if (transactions.length === 0 && invoices.length === 0) return out;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // 1. Fatture scadute non ancora incassate
  const overdue = invoices.filter((i) => {
    const rem = Number(i.total || 0) - Number(i.paid_amount || 0);
    if (rem <= 0) return false;
    if (i.status === "overdue") return true;
    return i.due_date ? new Date(i.due_date) < today : false;
  });
  if (overdue.length) {
    const amt = overdue.reduce(
      (s, i) => s + (Number(i.total || 0) - Number(i.paid_amount || 0)),
      0,
    );
    out.push({
      id: "overdue",
      severity: "warning",
      icon: CalendarClock,
      target: "inv",
      ids: overdue.map((i) => i.id),
      title: `${overdue.length} fatture scadute non incassate`,
      detail: `${fmtEur(amt)} oltre la data di scadenza. Verifica incassi non registrati o sollecita il cliente.`,
    });
  }

  // 2. Accrediti senza fattura corrispondente + 3. match ambiguo (singola passata)
  const noMatchIds: string[] = [];
  let noMatchAmt = 0;
  const ambiguousIds: string[] = [];
  for (const tx of transactions) {
    let hasMatch = false;
    let strong = 0;
    for (const inv of invoices) {
      const m = computeMatchScore(tx, inv);
      if (m) {
        hasMatch = true;
        if (m.score >= 70) strong++;
      }
    }
    if (!hasMatch) {
      noMatchIds.push(tx.id);
      noMatchAmt += Math.abs(tx.amount);
    }
    if (strong >= 2) ambiguousIds.push(tx.id);
  }
  if (noMatchIds.length) {
    out.push({
      id: "nomatch",
      severity: "info",
      icon: HelpCircle,
      target: "tx",
      ids: noMatchIds,
      title: `${noMatchIds.length} incassi senza fattura corrispondente`,
      detail: `${fmtEur(noMatchAmt)} di accrediti non agganciabili a nessuna fattura aperta: potrebbe mancare la fattura o essere un incasso extra.`,
    });
  }
  if (ambiguousIds.length) {
    out.push({
      id: "ambiguous",
      severity: "warning",
      icon: AlertTriangle,
      target: "tx",
      ids: ambiguousIds,
      title: `${ambiguousIds.length} transazioni con match ambiguo`,
      detail: `Più fatture risultano compatibili: verifica manualmente prima di riconciliare per evitare abbinamenti errati.`,
    });
  }

  // 4. Possibili pagamenti duplicati (stesso importo + intestatario entro 7 giorni)
  const groups = new Map<string, { id: string; t: number }[]>();
  for (const tx of transactions) {
    const name = normName(tx.creditor_name || tx.debtor_name || "");
    if (!name) continue; // serve un intestatario per valutare il duplicato
    const key = `${Math.round(Math.abs(tx.amount) * 100)}|${name}`;
    const t = tx.booking_date ? new Date(tx.booking_date).getTime() : NaN;
    const entry = { id: tx.id as string, t };
    const arr = groups.get(key);
    if (arr) arr.push(entry);
    else groups.set(key, [entry]);
  }
  const dupIds: string[] = [];
  let dupGroups = 0;
  for (const arr of groups.values()) {
    if (arr.length < 2) continue;
    const valid = arr.filter((e) => !Number.isNaN(e.t)).sort((a, b) => a.t - b.t);
    if (valid.length >= 2 && valid[valid.length - 1].t - valid[0].t <= 7 * 86400000) {
      dupGroups++;
      for (const e of valid) dupIds.push(e.id);
    }
  }
  if (dupGroups) {
    out.push({
      id: "duplicates",
      severity: "warning",
      icon: Copy,
      target: "tx",
      ids: dupIds,
      title: `${dupGroups} possibili pagamenti duplicati`,
      detail: `Accrediti con stesso importo e stesso intestatario a pochi giorni di distanza: controlla che non siano doppi incassi o importazioni ripetute.`,
    });
  }

  return out;
}

/** La ricerca vale anche per importo: «1.234,50», «1234.50» o «1234,5 €». */
export function coincideImporto(ricerca: string, importo: number): boolean {
  const q = ricerca.replace(/[€\s]/g, "");
  if (!q || q.length > 32) return false;
  const valore = q.replace(/^[+−-]/, "");
  const n = /^\d{1,3}(?:\.\d{3})+$/.test(valore)
    ? Number(valore.replace(/\./g, ""))
    : leggiImporto(valore);
  const assoluto = Math.abs(importo);
  return n !== null && (Math.abs(n - assoluto) < 0.005 ||
    (/^\d{3,}$/.test(q) && Math.abs(n / 100 - assoluto) < 0.005));
}

/** «1.234,50», «1234.5», «1234,5 €» → 1234.5; null se non è un importo. */
export function leggiImporto(testo: string): number | null {
  const pulito = testo.replace(/[€\s]/g, "");
  // Un punto seguito da tre cifre può indicare sia i millesimi sia le migliaia:
  // chiediamo di precisare l'importo, evitando di registrare 1,23 al posto di 1.234 €.
  const italiano = /^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{1,2}$/;
  const decimale = /^\d+(?:\.\d{1,2})?$/;
  const migliaiaMultiple = /^\d{1,3}(?:\.\d{3}){2,}$/;
  if (!italiano.test(pulito) && !decimale.test(pulito) && !migliaiaMultiple.test(pulito)) return null;
  const n = Number(italiano.test(pulito) ? pulito.replace(/\./g, "").replace(",", ".") : migliaiaMultiple.test(pulito) ? pulito.replace(/\./g, "") : pulito);
  return Number.isFinite(n) ? n : null;
}

export interface CandidatoCombinazione {
  key: string;
  residuo: number;
  /** Stesso cliente o fornitore del movimento: si prova per primo. */
  affine?: boolean;
}

/**
 * Due o più documenti i cui residui fanno esattamente l'importo. Prima solo tra
 * quelli della stessa controparte, poi tra tutti; al massimo 6 documenti e 20
 * candidati, così non blocca la pagina. È un suggerimento: conferma l'utente.
 */
export function combinazioneEsatta(importo: number, candidati: CandidatoCombinazione[]): string[] | null {
  const obiettivo = Math.round(importo * 100);
  const prova = (lista: CandidatoCombinazione[]): string[] | null => {
    const voci = lista
      .map((c) => ({ key: c.key, cent: Math.round(c.residuo * 100) }))
      .filter((c) => c.cent > 0 && c.cent <= obiettivo)
      .sort((a, b) => b.cent - a.cent)
      .slice(0, 20);
    const cerca = (da: number, resto: number, scelti: string[]): string[] | null => {
      if (resto === 0) return scelti.length >= 2 ? scelti : null;
      if (scelti.length === 6) return null;
      for (let i = da; i < voci.length; i++) {
        if (voci[i].cent > resto) continue;
        const trovata = cerca(i + 1, resto - voci[i].cent, [...scelti, voci[i].key]);
        if (trovata) return trovata;
      }
      return null;
    };
    return cerca(0, obiettivo, []);
  };
  const affini = candidati.filter((c) => c.affine);
  return (affini.length >= 2 ? prova(affini) : null) ?? prova(candidati);
}
