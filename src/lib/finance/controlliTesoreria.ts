import type { BankMovement } from "./bankWorkspace";
import type { CandidatoRipartizione as Doc } from "@/components/tesoreria/RipartizioneMovimento";
import type { EffettoLetto } from "./distintaRibaTabella";
import { nomeDelDocumento } from "./avvisiAbbinamento";

const cent = (x: number) => Math.round(x * 100);
const norm = (x?: string | null) =>
  (x ?? "").normalize("NFKC").toUpperCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const numero = (x: string) =>
  x.toUpperCase().trim().replace(/^(?:FATTURA|FT|FATT|N)\.?\s+(?:N\.?\s+)?/i, "").split(
    /\s+(?:—|·|DEL|-)\s+/,
  )[0].trim();
const indicazioni = [
  [
    /\b(insolut[oa]|storno|revoca)\b/i,
    "Insoluto o storno",
    "Controlla il pagamento originale e l’eventuale riapertura del credito prima di registrare altro denaro.",
  ],
  [
    /\b(factoring|cessione (del )?credito|anticipo (su )?fatture|sbf)\b/i,
    "Anticipo o factoring",
    "Separa anticipo, commissioni e saldo del cliente. Verifica l’estratto del factor.",
  ],
  [
    /\b(ri[ .]?ba|distinta|effetti)\b/i,
    "Distinta",
    "Controlla ogni effetto e confronta il totale con la distinta bancaria.",
  ],
  [
    /\b(parlante|detrazion[ei]|ristrutturazion[ei]|ecobonus)\b/i,
    "Bonifico parlante",
    "Confronta lordo, ritenuta documentata e netto bancario. Usa il percorso dedicato per la ritenuta.",
  ],
  [
    /\b(ritenuta|trattenuta|garanzia)\b/i,
    "Trattenuta",
    "Verifica il contratto e la data di svincolo. Lascia aperto il credito non incassato.",
  ],
  [
    /\b(s\.?a\.?l|stato avanzamento|stato di avanzamento)\b/i,
    "Stato di avanzamento",
    "Verifica il numero del SAL, la fattura e la commessa. Controlla gli acconti già imputati.",
  ],
  [/\b(acconto|anticipo)\b/i, "Acconto", "Imputa solo la quota effettiva. Lascia aperto il saldo."],
  [
    /\b(condominio|amministratore|per conto di)\b/i,
    "Possibile pagante terzo",
    "Verifica il mandato e il rapporto con l’intestatario della fattura.",
  ],
  [
    /\b(nota di credito|nota credito|compensazione)\b/i,
    "Compensazione",
    "Controlla la nota di credito e il residuo aggiornato prima di abbinare il netto.",
  ],
  [
    /\b(commission[ei]|spese bancarie)\b/i,
    "Spese bancarie",
    "Controlla l’addebito separato prima di attribuire la differenza a una commissione.",
  ],
] as const;

export function casiEdili(m: BankMovement) {
  const testo = [m.description, m.reference].join(" ");
  return indicazioni.filter(([regola]) => regola.test(testo)).map(([, tipo, guida]) => ({ tipo, guida }));
}

export function confronto(m: BankMovement, doc: Doc) {
  const chi = norm(m.amount > 0 ? m.debtor_name : m.creditor_name);
  const intestatario = norm(nomeDelDocumento(doc));
  const n = numero(doc.titolo);
  const citato = /\d/.test(n) &&
    [m.description, m.reference].some((s) => (s ?? "").toUpperCase().split(/[\s,;:]+/).includes(n));
  const soggetto = !chi || !intestatario ? "assente" : chi === intestatario ? "uguale" : "diverso";
  return { citato, soggetto, importo: cent(m.links.remaining) === cent(doc.residuo) };
}

// Ogni riferimento deve identificare una sola partita. Mai accettare soltanto la somma.
export function distintaControllata(effetti: EffettoLetto[], docs: Doc[], residuo: number) {
  const visti = new Set<string>();
  const righe = effetti.map((e) => {
    const n = numero(e.numero ?? "");
    const clienti = docs.filter((d) => d.tipo !== "prova_fattura" && !!n && numero(d.titolo) === n);
    const d = clienti.length === 1 ? clienti[0] : undefined;
    const euro = Number(e.importo);
    const motivo = !d
      ? (clienti.length ? "Numero ambiguo" : "Documento non trovato")
      : visti.has(d.key)
      ? "Documento ripetuto"
      : !Number.isFinite(euro) || euro <= 0 || !Number.isFinite(d.residuo) ||
          Math.abs(euro * 100 - cent(euro)) > 1e-6 || cent(euro) > cent(d.residuo)
      ? "Importo incompatibile"
      : !norm(e.fornitore) || norm(e.fornitore) !== norm(nomeDelDocumento(d))
      ? "Intestatario da verificare"
      : "";
    if (d) visti.add(d.key);
    return { e, d, motivo };
  });
  const totale = righe.reduce((s, r) => s + cent(Number(r.e.importo)), 0);
  return {
    righe,
    totale: totale / 100,
    pronta: righe.length > 0 && righe.length <= 100 && totale === cent(residuo) &&
      righe.every((r) => !r.motivo),
  };
}

export function simula(saldo: number, quote: { importo: number; residuo: number; prova: boolean }[]) {
  let pagamenti = 0, prove = 0, aperto = 0;
  for (const q of quote) {
    if (
      !Number.isFinite(q.importo) || !Number.isFinite(q.residuo) || cent(q.importo) <= 0 ||
      cent(q.importo) > cent(q.residuo)
    ) return null;
    if (q.prova) prove += cent(q.importo);
    else {
      pagamenti += cent(q.importo);
      aperto += cent(q.residuo) - cent(q.importo);
    }
  }
  const banca = cent(saldo) - pagamenti - prove;
  return !Number.isFinite(banca) || banca < 0
    ? null
    : { banca: banca / 100, pagamenti: pagamenti / 100, prove: prove / 100, aperto: aperto / 100 };
}

export function suggerimentoSilvio(m: BankMovement, numeroDocumenti: number) {
  const tipi = casiEdili(m).map((c) => c.tipo).join(", ");
  return [
    "Aiutami a verificare una riconciliazione bancaria edilizia senza eseguire operazioni.",
    m.amount > 0 ? "Entrata." : "Uscita.",
    tipi,
    "Documenti selezionati",
    String(numeroDocumenti),
    "Elenca le prove da controllare, le possibili differenze, l’effetto sul residuo e i rischi per la commessa. Non dedurre dati mancanti.",
  ].join(" ");
}

// Proposta cumulativa senza registrazione automatica. Solo riferimenti completi e univoci.
export function cumulativo(m: BankMovement, docs: Doc[]) {
  if (casiEdili(m).length || m.status !== "booked" || m.currency !== "EUR") return [];
  const candidati = docs.filter((d) =>
    ["invoice", "documento", "ricevuta"].includes(d.tipo) && confronto(m, d).citato
  );
  if (
    candidati.length < 2 || candidati.length > 100 ||
    new Set(candidati.map((d) => numero(d.titolo))).size !== candidati.length
  ) return [];
  if (
    candidati.some((d) =>
      confronto(m, d).soggetto !== "uguale" || !Number.isFinite(d.residuo) || d.residuo <= 0
    )
  ) return [];
  if (candidati.reduce((s, d) => s + cent(d.residuo), 0) !== cent(m.links.remaining)) return [];
  return candidati.map((d) => ({ tipo: d.tipo, id: d.id, importo: d.residuo }));
}
