/**
 * Gli effetti scritti nel TESTO di una contabile bancaria (01/12/2026).
 *
 * Primo gradino della regola «prima il testo, poi la vista» per il banco di
 * lavoro delle distinte Ri.Ba.: se il PDF ha lo strato di testo, la tabella si
 * legge da qui e nessuna chiamata AI parte. Modulo a sé, senza niente di Deno
 * dentro, perché si possa provare con `vitest` — la lettura di un documento che
 * nessuno controlla è peggio di una lettura in più.
 *
 * Deliberatamente prudente: un effetto per riga, l'ULTIMO importo con i
 * centesimi (nelle contabili la colonna dell'importo è l'ultima), il nome è
 * quello che lo precede. Le righe di totale, spese, commissioni e intestazione
 * si saltano per parola. Quello che resta lo rilegge una persona nel confronto
 * a tre colonne: su questa lettura non si chiude nessun pagamento.
 */
export interface EffettoLetto {
  numero: string | null;
  fornitore: string | null;
  importo: number;
  riga: number | null;
}

/** Sotto questi effetti il testo non si è capito, e si guarda il documento. */
export const MINIMO_EFFETTI_DAL_TESTO = 3;

const PAROLE_DA_SALTARE = [
  "totale", "totali", "importo totale", "numero effetti", "n. effetti", "commissioni",
  "spese", "pagina", "iban", "codice", "data valuta", "saldo", "riepilogo",
];

/** «1.234,56» → 1234.56. Il separatore decimale è l'ultimo che compare. */
export function importoIt(testo: string): number | null {
  const s = testo.replace(/ /g, " ").trim().replace(/\s/g, "");
  if (!/^[\d.,]+$/.test(s)) return null;
  const punto = s.lastIndexOf(".");
  const virgola = s.lastIndexOf(",");
  let n: string;
  if (punto >= 0 && virgola >= 0) {
    const dec = Math.max(punto, virgola);
    n = s.slice(0, dec).replace(/[.,]/g, "") + "." + s.slice(dec + 1).replace(/[.,]/g, "");
  } else if (virgola >= 0) {
    n = s.replace(/,/g, ".");
    if ((n.match(/\./g) ?? []).length > 1) n = n.replace(/\./g, "");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    n = s.replace(/\./g, "");
  } else {
    n = s;
  }
  const v = Number(n);
  return Number.isFinite(v) ? v : null;
}

/**
 * Gli effetti scritti nel testo di una contabile: una riga, un importo.
 *
 * Deliberatamente prudente. Si prende l'ULTIMO importo con i centesimi della
 * riga (nelle contabili la colonna dell'importo è l'ultima), e come nome tutto
 * quello che lo precede, con il primo gruppo di cifre come numero di fattura.
 * Le righe di totale, di spese e di intestazione si saltano per parola. Quello
 * che resta lo rilegge una persona nel confronto a tre colonne: non si chiude
 * nessun pagamento su questa lettura.
 */
export function effettiDalTesto(testo: string): EffettoLetto[] {
  const effetti: EffettoLetto[] = [];
  const righe = testo.split(/\r?\n/);
  righe.forEach((riga, i) => {
    const pulita = riga.replace(/ /g, " ").trim();
    if (pulita.length < 6) return;
    const basso = pulita.toLowerCase();
    if (PAROLE_DA_SALTARE.some((w) => basso.includes(w))) return;
    // Solo importi con i centesimi: «31/10/26» e «n. 0043» non sono soldi.
    const trovati = [...pulita.matchAll(/(?<![\d/.,-])\d{1,3}(?:[.\s]\d{3})*,\d{2}(?![\d/])/g)];
    if (!trovati.length) return;
    const ultimo = trovati[trovati.length - 1];
    const importo = importoIt(ultimo[0]);
    if (importo === null || importo === 0) return;
    const prima = pulita.slice(0, ultimo.index ?? 0).trim().replace(/[.,;:|]+$/, "");
    if (!prima) return;
    // «123», «808/A», «FTV/00862», «1/1476»: la sigla davanti fa parte del
    // numero, e tagliarla cambia fattura.
    const numero = prima.match(/\b([A-Za-z]{1,6}\/\d{1,10}(?:\/[A-Za-z0-9]{1,6})?|\d{1,10}(?:\/[A-Za-z0-9]{1,6})?)\b/)?.[1] ?? null;
    // Il numero in prima colonna non fa parte della ragione sociale.
    const nome = numero && prima.split(/\s+/,1)[0] === numero ? prima.slice(numero.length).trim() : prima;
    const fornitore = nome.replace(/\s{2,}/g, " ").slice(0, 200) || null;
    effetti.push({ numero, fornitore, importo, riga: i + 1 });
  });
  return effetti;
}
