/**
 * La coda delle uscite di banca senza documento (01/12/2026).
 *
 * `uscite_senza_documento` restituisce i fatti: per ogni uscita non abbinata il
 * fornitore dedotto dalla causale e i documenti che combaciano al centesimo.
 * Qui si decide cosa dire a chi guarda, e si decide in TypeScript perché la
 * regola si possa provare da sola — su Impresa Vulcano la coda dice, senza che
 * nessuno apra niente: 3 chiudibili in un clic, 2 con più candidati, 104 senza
 * nessun documento.
 *
 * La regola che tiene onesta la coda: **chiudibile in un clic** vuol dire
 * fornitore riconosciuto, un solo candidato e importo uguale al centesimo. Un
 * candidato trovato col solo importo (`origine: "importo"`) non è una proposta:
 * su Vulcano 102,29 € pagati al distributore combaciano con una fattura
 * qualunque, ed è una coincidenza. Si mostra, marcato, ma non si conta.
 */

/** Che genere di uscita è, letto dalla causale. Decide quale via d'uscita offrire. */
export type NaturaUscita =
  | "riba" | "anticipo" | "tributi" | "stipendi" | "giroconto" | "mav"
  | "sdd" | "carta" | "finanziamento" | "spese_banca" | "bonifico" | "altro";

/** Un documento che potrebbe essere quello che quel movimento ha pagato. */
export interface CandidatoUscita {
  /** I tipi che `riconcilia_movimento_su_documenti` accetta per un'uscita. */
  tipo: "scadenza" | "rata_fornitore" | "ricevuta";
  id: string;
  titolo: string;
  sottotitolo: string | null;
  residuo: number;
  fattura_id: string | null;
  /** «fornitore»: nome riconosciuto nella causale. «importo»: solo la cifra combacia. */
  origine: "fornitore" | "importo";
}

/** Le rate di una stessa fattura la cui somma fa, al centesimo, l'importo del movimento. */
export interface SommaRate {
  fattura_id: string;
  totale: number;
  quante: number;
  rate: Array<{ id: string; numero: number | null; residuo: number }>;
}

export interface UscitaSenzaDocumento {
  id: string;
  data: string | null;
  importo: number;
  causale: string | null;
  categoria: string | null;
  conto: string | null;
  natura: NaturaUscita;
  fornitore_id: string | null;
  fornitore: string | null;
  /** Impronta del ricorrente: stesso fornitore (o stessa causale senza cifre) e stesso importo. */
  gruppo: string | null;
  gruppo_quanti: number;
  candidati: CandidatoUscita[];
  somme_rate: SommaRate[];
}

export interface CodaUscite {
  generato_il: string;
  limite: number;
  righe: UscitaSenzaDocumento[];
}

/**
 * In che stato è una riga della coda:
 * - `chiudibile`: fornitore riconosciuto, un candidato, importo esatto. Un clic.
 * - `piu_candidati`: il fornitore è quello, ma i documenti con quell'importo sono più di uno:
 *   sceglie una persona.
 * - `somma_rate`: nessun documento singolo, ma le rate di una fattura sommate fanno l'importo.
 * - `riba`: è una distinta Ri.Ba. o un addebito RID, e non si chiude contro una fattura:
 *   si chiude nel banco delle distinte, con la contabile della banca accanto.
 * - `senza_documento`: nessun documento. O il pagamento non l'abbiamo registrato, o la
 *   fattura non ci è mai arrivata — e allora questo movimento è l'unica traccia che esista.
 */
export type EsitoProposta = "chiudibile" | "piu_candidati" | "somma_rate" | "riba" | "senza_documento";

/** I candidati che valgono come proposta: quelli del fornitore riconosciuto. */
export const candidatiProposti = (r: UscitaSenzaDocumento): CandidatoUscita[] =>
  r.candidati.filter((c) => c.origine === "fornitore");

/** I candidati trovati col solo importo: si mostrano, non si contano. */
export const candidatiPerImporto = (r: UscitaSenzaDocumento): CandidatoUscita[] =>
  r.candidati.filter((c) => c.origine === "importo");

const CENT = (n: number) => Math.round(Number(n) * 100);

/** Un candidato chiude il movimento solo se l'importo torna al centesimo. */
export const importoEsatto = (r: UscitaSenzaDocumento, c: CandidatoUscita): boolean =>
  CENT(c.residuo) === CENT(r.importo);

export function esitoProposta(r: UscitaSenzaDocumento): EsitoProposta {
  // Una distinta Ri.Ba. prima di tutto: ha spesso un importo che combacia con
  // qualcosa per caso, e chiuderla contro un documento solo sarebbe sbagliato
  // anche quando l'aritmetica tornasse.
  if (r.natura === "riba") return "riba";
  const proposti = candidatiProposti(r).filter((c) => importoEsatto(r, c));
  if (proposti.length === 1) return "chiudibile";
  if (proposti.length > 1) return "piu_candidati";
  if (r.somme_rate.some((s) => CENT(s.totale) === CENT(r.importo) && s.quante > 1)) return "somma_rate";
  return "senza_documento";
}

/** La proposta unica, quando c'è: è quella che si chiude in un clic. */
export function propostaUnica(r: UscitaSenzaDocumento): CandidatoUscita | null {
  if (esitoProposta(r) !== "chiudibile") return null;
  return candidatiProposti(r).filter((c) => importoEsatto(r, c))[0] ?? null;
}

export interface RiepilogoCoda {
  righe: number;
  totale: number;
  chiudibili: number;
  totaleChiudibili: number;
  piuCandidati: number;
  sommaRate: number;
  riba: number;
  totaleRiba: number;
  senzaDocumento: number;
  totaleSenzaDocumento: number;
  /** Quante righe stanno in un gruppo ricorrente (almeno due identiche). */
  inGruppo: number;
  /** Quante uscite hanno un fornitore riconosciuto nella causale. */
  conFornitore: number;
}

const somma = (righe: UscitaSenzaDocumento[]) =>
  Math.round(righe.reduce((s, r) => s + Number(r.importo), 0) * 100) / 100;

/**
 * Quello che la coda dice senza che nessuno apra niente. È il numero che prima
 * non c'era: la striscia gialla diceva «109 uscite in banca da abbinare» e si
 * fermava lì.
 */
export function riepilogoCoda(righe: UscitaSenzaDocumento[]): RiepilogoCoda {
  const per = (e: EsitoProposta) => righe.filter((r) => esitoProposta(r) === e);
  const chiudibili = per("chiudibile");
  const riba = per("riba");
  const senza = per("senza_documento");
  return {
    righe: righe.length,
    totale: somma(righe),
    chiudibili: chiudibili.length,
    totaleChiudibili: somma(chiudibili),
    piuCandidati: per("piu_candidati").length,
    sommaRate: per("somma_rate").length,
    riba: riba.length,
    totaleRiba: somma(riba),
    senzaDocumento: senza.length,
    totaleSenzaDocumento: somma(senza),
    inGruppo: righe.filter((r) => (r.gruppo_quanti ?? 0) > 1).length,
    conFornitore: righe.filter((r) => !!r.fornitore).length,
  };
}

export interface GruppoRicorrente {
  chiave: string;
  /** Come si chiama: il fornitore se riconosciuto, altrimenti le prime parole della causale. */
  etichetta: string;
  importo: number;
  righe: UscitaSenzaDocumento[];
  totale: number;
}

/** Le prime parole della causale, per dare un nome a un gruppo senza fornitore. */
export function etichettaCausale(causale: string | null | undefined, parole = 5): string {
  const pulita = (causale ?? "").replace(/\s+/g, " ").trim();
  if (!pulita) return "";
  return pulita.split(" ").slice(0, parole).join(" ");
}

/**
 * I ricorrenti identici: stesso fornitore (o stessa causale a meno delle cifre)
 * e stesso importo, almeno due volte. Sono la rata del leasing, l'F24 mensile,
 * il canone — e si chiudono insieme, con una decisione sola, non uno per volta.
 *
 * Una riga chiudibile in un clic non entra in un gruppo: ha già la sua strada,
 * e il suo documento è suo, non del gruppo. Le distinte Ri.Ba. nemmeno: ognuna
 * è la sua giornata.
 */
export function gruppiRicorrenti(righe: UscitaSenzaDocumento[]): GruppoRicorrente[] {
  const per = new Map<string, UscitaSenzaDocumento[]>();
  for (const r of righe) {
    if (!r.gruppo || (r.gruppo_quanti ?? 0) <= 1) continue;
    const esito = esitoProposta(r);
    if (esito === "chiudibile" || esito === "riba") continue;
    per.set(r.gruppo, [...(per.get(r.gruppo) ?? []), r]);
  }
  return [...per.entries()]
    .filter(([, rs]) => rs.length > 1)
    .map(([chiave, rs]) => ({
      chiave,
      etichetta: rs[0].fornitore ?? etichettaCausale(rs[0].causale) ?? "",
      importo: rs[0].importo,
      righe: [...rs].sort((a, b) => String(a.data ?? "").localeCompare(String(b.data ?? ""))),
      totale: somma(rs),
    }))
    .sort((a, b) => b.totale - a.totale);
}

/**
 * Le righe pronte per `riconcilia_movimento_su_documenti`: un documento, tutto
 * l'importo del movimento. Per la somma di rate sono più righe, una per rata.
 */
export function righeDaAbbinare(
  r: UscitaSenzaDocumento,
  scelta: CandidatoUscita | SommaRate,
): Array<{ tipo: CandidatoUscita["tipo"]; id: string; importo: number }> {
  if ("rate" in scelta) {
    return scelta.rate.map((x) => ({ tipo: "rata_fornitore" as const, id: x.id, importo: x.residuo }));
  }
  return [{ tipo: scelta.tipo, id: scelta.id, importo: Math.min(scelta.residuo, r.importo) }];
}

/** Dove un'uscita di natura Ri.Ba./RID si chiude davvero: nel banco delle distinte. */
export const vaAlBancoDistinte = (r: UscitaSenzaDocumento) => r.natura === "riba";

/**
 * Quelle che non hanno né documento né fornitore riconosciuto: qui non c'è
 * niente da chiedere al fornitore, perché non si sa a chi. Si classifica come
 * costo, o si dichiara giroconto.
 */
export const senzaFornitore = (r: UscitaSenzaDocumento) => !r.fornitore_id;

/**
 * Le uscite per cui chiedere la fattura al fornitore ha senso: il fornitore lo
 * sappiamo, il documento non c'è, e la natura non è una di quelle che una
 * fattura non ce l'avranno mai (tributi, stipendi, giroconti, spese di banca,
 * distinte). Un bonifico uscito è l'unica traccia di una fattura che non ci è
 * mai arrivata.
 */
const NATURE_SENZA_FATTURA: NaturaUscita[] = ["tributi", "stipendi", "giroconto", "spese_banca", "riba", "anticipo"];

export const puoChiedereLaFattura = (r: UscitaSenzaDocumento): boolean =>
  !!r.fornitore_id &&
  esitoProposta(r) === "senza_documento" &&
  !NATURE_SENZA_FATTURA.includes(r.natura);
