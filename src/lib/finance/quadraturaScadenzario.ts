/**
 * La quadratura dello scadenzario: i numeri che devono stare a zero (30/11/2026).
 *
 * Logica pura, separata dal componente perché si possa provare da sola. Le due
 * fonti sono `scadenzario_quadratura` (i contatori) e `riba_quadratura_distinte`
 * (ogni distinta Ri.Ba. della banca accanto alle Ri.Ba. che risultano a noi).
 */

/** Un numero della quadratura: quante cose e quanto valgono. */
export interface VoceQuadratura {
  quante: number;
  importo?: number;
  /** Solo per le distinte che non quadrano: lo scarto più grosso. */
  scarto_massimo?: number;
}

export interface Quadratura {
  fatture_non_registrate: VoceQuadratura;
  rate_senza_data: VoceQuadratura;
  note_credito_scollegate: VoceQuadratura;
  distinte_non_riconciliate: VoceQuadratura;
  /** I RID contati a parte dalle Ri.Ba.: si chiudono in un altro posto (30/11/2026). */
  rid_non_abbinati: VoceQuadratura;
  distinte_con_scarto: VoceQuadratura;
  uscite_banca_non_abbinate: VoceQuadratura;
}

/** Una riga del confronto con la banca: una distinta, oppure futura / senza distinta / senza data. */
export interface RigaDistinta {
  riga: string;
  /** Ri.Ba. o RID: due strumenti, due righe, mai sommati insieme. */
  strumento: "riba" | "rid";
  data_distinta: string | null;
  /** C'è solo quando quel giorno l'addebito è uno: è da lì che si abbina. */
  movimento_id: string | null;
  importo_banca: number | null;
  riconciliata: boolean | null;
  riba_nostre: number;
  importo_nostro: number;
  scarto: number | null;
  scarto_pct: number | null;
  /**
   * La causale della banca, parola per parola. C'è solo quando la riga è un
   * movimento solo. Non è il nome del fornitore e non va spacciata per tale:
   * sugli addebiti SDD `creditor_name` è vuoto, e nella descrizione il nome a
   * volte c'è («ADDEBITO SDD FINANZIAMENTI MercedesBenzFiSerIT S.p.A.») e a
   * volte è un numero di contratto o un paese («SEPA 21015 LONATE POZZOLO»).
   */
  causale: string | null;
}

export type ChiaveQuadratura = keyof Quadratura;

/**
 * Le voci da mostrare, in ordine di gravità: prima le distinte che non quadrano
 * (la banca ha addebitato una cifra diversa), poi quello che si chiude con un
 * clic, per ultimo il lavoro di riconciliazione. Le voci a zero non si mostrano.
 */
/**
 * Dove si va a sistemare ogni voce: null quando non c'è una pagina sua (va solo detta).
 *
 * «Fatture ricevute da registrare» e «Note di credito da collegare» aprono le Fatture
 * ricevute con un filtro: il valore deve essere quello che `FattureRicevutePage` sa
 * leggere, non il nome della voce di `scadenzario_quadratura`. Un valore sbagliato non
 * dà errore — apre la pagina con l'elenco intero, e sembra un link che funziona.
 */
export const DOVE_QUADRATURA: Record<ChiaveQuadratura, string | null> = {
  distinte_con_scarto: null,
  distinte_non_riconciliate: "/azienda/tesoreria",
  rid_non_abbinati: "/azienda/tesoreria",
  // Il filtro «tipo» confronta l'etichetta mostrata (etichettaTipoRicevuta), non il
  // codice SDI: va passata la parola, non «TD04» (18/01/2027).
  note_credito_scollegate: `/azienda/documenti/fatture-ricevute?tipo=${encodeURIComponent("Nota di credito")}`,
  // Il filtro «contab» conosce solo «all» e «da_contabilizzare»: «non» non è un valore
  // valido e non filtra niente (18/01/2027).
  fatture_non_registrate: "/azienda/documenti/fatture-ricevute?contab=da_contabilizzare",
  rate_senza_data: null,
  // La coda vera di quelle uscite sta in Tesoreria, nella panoramica, accanto al saldo (01/12/2026).
  uscite_banca_non_abbinate: "/azienda/tesoreria?tab=overview#uscite-senza-documento",
};

export function vociDaMostrare(q: Quadratura | undefined): { chiave: ChiaveQuadratura; voce: VoceQuadratura }[] {
  if (!q) return [];
  const ordine: ChiaveQuadratura[] = [
    "distinte_con_scarto", "distinte_non_riconciliate", "rid_non_abbinati",
    "note_credito_scollegate", "fatture_non_registrate", "rate_senza_data",
    "uscite_banca_non_abbinate",
  ];
  return ordine.map((chiave) => ({ chiave, voce: q[chiave] })).filter((v) => (v.voce?.quante ?? 0) > 0);
}

/** Uno scarto sotto l'euro è arrotondamento, non un problema. */
export function scartoGrave(scarto: number | null | undefined): boolean {
  return Math.abs(Number(scarto ?? 0)) > 1;
}

export interface GruppiDistinte {
  /** Scarto grave, o non abbinata: quello per cui si è aperto il riquadro. */
  daVerificare: RigaDistinta[];
  /** Abbinata e scarto nella norma: non c'è niente da fare. */
  aPosto: RigaDistinta[];
  /** Nessuna data di addebito (future, scadute senza distinta, senza scadenza): non è un confronto, è un riepilogo. */
  senzaAddebito: RigaDistinta[];
}

/**
 * Separa le righe del confronto banca in tre gruppi, così la tabella non
 * mescola quello che va controllato con quello che quadra già. L'ordine
 * (daVerificare, aPosto, senzaAddebito) è l'ordine in cui si mostrano.
 */
export function raggruppaDistinte(righe: RigaDistinta[]): GruppiDistinte {
  const daVerificare: RigaDistinta[] = [];
  const aPosto: RigaDistinta[] = [];
  const senzaAddebito: RigaDistinta[] = [];
  for (const r of righe) {
    if (r.data_distinta == null) senzaAddebito.push(r);
    else if (scartoGrave(r.scarto) || r.riconciliata !== true) daVerificare.push(r);
    else aPosto.push(r);
  }
  return { daVerificare, aPosto, senzaAddebito };
}
