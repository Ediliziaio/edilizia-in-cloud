/**
 * Listino fornitore — la logica pura: prezzi netti, abbinamento voce↔riga
 * ordine, e la lettura dell'incolla-da-Excel.
 *
 * L'abbinamento e' volutamente SOLO ESATTO (codice o descrizione normalizzata):
 * un suggerimento di prezzo sbagliato su un ordine costa denaro vero, quindi
 * niente somiglianze — se non c'e' un match esatto, non si suggerisce niente.
 */

import { unitaCompatibili } from "@/lib/prezzario/confronto";
import { round2 } from "@/lib/listino/analisiPrezzo";

export interface VoceListinoFornitore {
  id: string;
  codice: string | null;
  descrizione: string;
  unita: string | null;
  prezzo: number;
  sconto_pct: number;
  /**
   * La data in cui e' scaduto il listino da cui viene questa voce, quando e'
   * scaduto. Il prezzo si propone lo stesso — meglio un prezzo vecchio, detto
   * chiaramente, che nessun prezzo — ma chi lo usa deve sapere che non e'
   * aggiornato.
   */
  listinoScadutoIl?: string | null;
}

/**
 * Mette insieme le voci di piu' listini dello stesso fornitore facendo vincere
 * quelle in vigore: se lo stesso articolo c'e' sia nel listino buono sia in uno
 * scaduto, la voce scaduta non deve entrare, altrimenti `trovaVoce` le vede
 * tutte e due, le chiama ambigue e non suggerisce piu' niente.
 *
 * Fra due voci ugualmente valide non sceglie: l'ambiguita' vera resta tale.
 * Nemmeno fra due voci entrambe scadute si preferisce la meno vecchia —
 * nessuna delle due e' un prezzo pattuito, e indovinare quale sia «meno
 * sbagliata» e' peggio che non suggerire niente.
 */
export function preferisciVociInVigore(voci: VoceListinoFornitore[]): VoceListinoFornitore[] {
  const inVigore = voci.filter((v) => !v.listinoScadutoIl);
  const chiavi = new Set<string>();
  for (const v of inVigore) {
    if (normalizza(v.codice)) chiavi.add(`c:${normalizza(v.codice)}`);
    chiavi.add(`d:${normalizza(v.descrizione)}`);
  }
  const scadute = voci.filter((v) =>
    v.listinoScadutoIl
    && !chiavi.has(`d:${normalizza(v.descrizione)}`)
    && !(normalizza(v.codice) && chiavi.has(`c:${normalizza(v.codice)}`)));
  return [...inVigore, ...scadute];
}

/** minuscole, spazi collassati: quanto basta per l'uguaglianza esatta. */
export function normalizza(s: string | null | undefined): string {
  return (s ?? "").toLowerCase().trim().replace(/\s+/g, " ");
}

/** Il netto e' sempre prezzo × (1 − sconto voce). Nessuna composizione. */
export function prezzoNetto(prezzo: number, scontoPct: number): number {
  return round2((prezzo || 0) * (1 - (scontoPct || 0) / 100));
}

/**
 * Trova la voce per una riga d'ordine. Prima il codice (se entrambi lo
 * hanno), poi la descrizione. Match multipli sulla descrizione = ambiguita'
 * = nessun suggerimento.
 */
export function trovaVoce(
  voci: VoceListinoFornitore[],
  riga: { codice?: string | null; descrizione: string; unita?: string | null },
): VoceListinoFornitore | null {
  const compatibili = voci.filter(v => !riga.unita || !v.unita || unitaCompatibili(riga.unita, v.unita));
  const cod = normalizza(riga.codice);
  if (cod) {
    const perCodice = compatibili.filter((v) => normalizza(v.codice) === cod);
    if (perCodice.length === 1) return perCodice[0];
    if (perCodice.length > 1 || voci.some(v => normalizza(v.codice) === cod)) return null;
  }
  const desc = normalizza(riga.descrizione);
  if (!desc) return null;
  const perDescrizione = compatibili.filter((v) => normalizza(v.descrizione) === desc);
  return perDescrizione.length === 1 ? perDescrizione[0] : null;
}

/** "1.234,56" → 1234.56 · "12,5" → 12.5 · "€ 12.50" → 12.5 · robaccia → NaN */
export function parseImporto(s: string): number {
  const pulito = (s ?? "").replace(/[€\s]/g, "");
  if (!pulito) return NaN;
  if (!/^[+-]?(?:\d+(?:[.,]\d+)?|\d{1,3}(?:\.\d{3})+,\d+|\d{1,3}(?:,\d{3})+\.\d+)$/.test(pulito)) return NaN;
  let normalizzato = pulito;
  const virgola = pulito.lastIndexOf(",");
  const punto = pulito.lastIndexOf(".");
  if (virgola >= 0 && punto >= 0) {
    // Entrambi presenti: l'ultimo e' il separatore decimale.
    normalizzato = virgola > punto
      ? pulito.replace(/\./g, "").replace(",", ".")
      : pulito.replace(/,/g, "");
  } else if (virgola >= 0) {
    normalizzato = pulito.replace(/\./g, "").replace(",", ".");
  }
  const n = Number(normalizzato);
  return Number.isFinite(n) ? n : NaN;
}

export interface VoceIncollata {
  codice: string | null;
  descrizione: string;
  unita: string | null;
  prezzo: number;
  sconto_pct: number;
}

export interface RisultatoIncolla {
  voci: VoceIncollata[];
  /** Righe che non si sono potute leggere, col motivo: si mostrano, non si perdono in silenzio. */
  scartate: Array<{ riga: string; motivo: string }>;
}

/**
 * Legge righe incollate da Excel (tab) o da CSV italiano (punto e virgola).
 * Colonne accettate, in quest'ordine:
 *   2 → descrizione · prezzo
 *   3 → codice · descrizione · prezzo
 *   4 → codice · descrizione · unita · prezzo
 *   5 → codice · descrizione · unita · prezzo · sconto%
 * La virgola NON e' mai un separatore di colonna: in Italia e' il decimale.
 */
export function parseVociIncollate(testo: string): RisultatoIncolla {
  const voci: VoceIncollata[] = [];
  const scartate: RisultatoIncolla["scartate"] = [];

  // Niente trim sulla riga intera: una tab iniziale e' un codice vuoto
  // (colonna A vuota in Excel) e va conservata, altrimenti le colonne slittano.
  const righe = (testo ?? "").split(/\r?\n/).filter((r) => r.trim());
  for (const riga of righe) {
    const sep = riga.includes("\t") ? "\t" : riga.includes(";") ? ";" : null;
    const celle = (sep ? riga.split(sep) : [riga.trim()]).map((c) => c.trim());
    // Le celle vuote in coda invece sono solo tab di troppo copiati da Excel.
    while (celle.length > 0 && celle[celle.length - 1] === "") celle.pop();

    // Riga d'intestazione: la si riconosce e la si salta senza segnalarla.
    const testa = normalizza(celle.join(" "));
    if (/\bdescrizione\b/.test(testa) && /\bprezzo\b/.test(testa)) continue;

    let voce: VoceIncollata;
    if (celle.length === 2) {
      voce = { codice: null, descrizione: celle[0], unita: null, prezzo: parseImporto(celle[1]), sconto_pct: 0 };
    } else if (celle.length === 3) {
      voce = { codice: celle[0] || null, descrizione: celle[1], unita: null, prezzo: parseImporto(celle[2]), sconto_pct: 0 };
    } else if (celle.length === 4) {
      voce = { codice: celle[0] || null, descrizione: celle[1], unita: celle[2] || null, prezzo: parseImporto(celle[3]), sconto_pct: 0 };
    } else if (celle.length > 5) {
      scartate.push({ riga, motivo: "Più di cinque colonne. Controlla il formato." });
      continue;
    } else if (celle.length === 5) {
      const sconto = parseImporto(celle[4].replace(/%$/, ""));
      if (!Number.isFinite(sconto) || sconto < 0 || sconto > 100) {
        scartate.push({ riga, motivo: "Sconto non valido. Usa un valore da 0 a 100%." });
        continue;
      }
      voce = {
        codice: celle[0] || null, descrizione: celle[1], unita: celle[2] || null,
        prezzo: parseImporto(celle[3]),
        sconto_pct: sconto,
      };
    } else {
      scartate.push({ riga, motivo: "Servono almeno due colonne: descrizione e prezzo." });
      continue;
    }

    if (!voce.descrizione.trim()) {
      scartate.push({ riga, motivo: "Descrizione vuota." });
    } else if (!Number.isFinite(voce.prezzo) || voce.prezzo < 0) {
      scartate.push({ riga, motivo: "Prezzo non leggibile." });
    } else {
      voci.push({ ...voce, prezzo: round2(voce.prezzo) });
    }
  }
  return { voci, scartate };
}
