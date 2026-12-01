/**
 * quadraturaAllarmeTesti — le parole dell'avviso «lo scadenzario non torna con
 * la banca»: quale azienda, cosa non torna, di quanto. Logica pura (niente
 * Deno, niente rete): la usano il controllo del canarino, il rapporto del
 * mattino e i test.
 *
 * PERCHÉ ESISTE. Il 31/08/2026 la banca ha ritirato 49.287,74 € di Ri.Ba. e
 * nello scadenzario di Impresa Vulcano ne risultavano 24.616. Il titolare
 * l'ha scoperto da solo a fine novembre, guardando l'estratto conto. Il
 * confronto con la banca ora c'è, ma è una pagina: bisogna andarla a guardare.
 * Qui diventa una riga per azienda nel rapporto del mattino e un'email quando
 * una distinta nuova non quadra.
 *
 * L'oggetto si deve capire dalla lista della posta, senza aprirlo:
 * «URGENTE — Impresa Vulcano S.r.l.: lo scadenzario non torna con la banca per
 * 19.087,40 €».
 */

/** Nell'email si elencano le prime, poi «e altre N»: cinquanta righe non si leggono. */
export const RIGHE_IN_EMAIL = 12;
/** Quante righe per azienda: le quattro più grosse, il resto si conta. */
export const RIGHE_PER_AZIENDA = 4;

/** Un addebito della banca (distinta Ri.Ba. o RID) che non torna con le nostre rate. */
export interface DistintaFuoriSoglia {
  data: string | null;
  /** 'riba' o 'rid': il titolare va a cercare due cose diverse. */
  strumento?: string | null;
  /**
   * La descrizione del movimento come l'ha scritta la banca. NON è il nome del
   * fornitore: a volte lo contiene («Wind Tre S.p.A.»), a volte no («SEPA 21015
   * LONATE POZZOLO», che è un paese). Si cita, non si interpreta.
   */
  causale?: string | null;
  banca: number | null;
  nostre: number | null;
  riba: number | null;
  scarto: number | null;
  scarto_pct: number | null;
}

/** Gli altri numeri dello scadenzario, come li dà `scadenzario_quadratura`. */
export interface AltriNumeri {
  [chiave: string]: { quante?: number; importo?: number; scarto_massimo?: number } | undefined;
}

/** Un'azienda che non quadra, come la dà `ops_quadratura_aziende()`. */
export interface AziendaCheNonQuadra {
  company_id: string;
  azienda: string;
  distinte: number;
  distinte_riba?: number | null;
  distinte_rid?: number | null;
  scarto_massimo: number | null;
  banca: number | null;
  nostre: number | null;
  dalla: string | null;
  elenco: DistintaFuoriSoglia[] | null;
  soglia_pct: number | null;
  soglia_euro: number | null;
  impronta: string;
  altro: AltriNumeri | null;
}

export interface EsitoControlloQuadratura {
  azione: "niente" | "avvisa" | "aspetta" | "risolto";
  /** Perché si avvisa: primo allarme, una distinta nuova non quadra, promemoria. */
  motivo?: "primo" | "nuova" | "promemoria";
  allarme?: string;
  aziende?: number;
  distinte?: number;
  scarto_massimo?: number | null;
  elenco?: AziendaCheNonQuadra[];
  avviso_numero?: number;
  aperto_il?: string;
  ore_aperto?: number;
  aziende_prima?: AziendaCheNonQuadra[];
  avvisi_mandati?: number;
  prossimo_avviso?: string;
}

export interface EsitoQuadratura {
  azione: EsitoControlloQuadratura["azione"];
  motivo: EsitoControlloQuadratura["motivo"] | null;
  aziende: number;
  distinte: number;
  scarto_massimo: number | null;
  avviso_inviato: boolean;
  oggetto: string | null;
  errori: string[];
  /** Solo con `anteprima`: l'avviso che sarebbe partito. */
  anteprima?: Avviso;
}

export interface Avviso {
  oggetto: string;
  sommario: string;
  dettagli: Array<[string, string]>;
}

export const motivoErrore = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * «19.087,40 €», «1.223,22 €» — i soldi si leggono come li scrive un
 * commercialista. `useGrouping: "always"` perché in italiano, per difetto, i
 * numeri di quattro cifre non vengono raggruppati («1223,22»): in una colonna
 * di importi è il modo più rapido per leggere mille al posto di diecimila.
 */
export function euro(v: number | null | undefined): string {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return "—";
  return `${n.toLocaleString("it-IT", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: "always",
  })} €`;
}

/** «-38,7%», «+725,2%» — col segno, e la virgola dei decimali. */
export function percento(v: number | null | undefined): string {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return "—";
  const segno = n > 0 ? "+" : "";
  return `${segno}${n.toLocaleString("it-IT", { maximumFractionDigits: 1 })}%`;
}

/** «31/08/2026» dalla data ISO che arriva dal database. */
export function giorno(iso: string | null | undefined): string {
  if (!iso) return "senza data";
  const [a, m, g] = String(iso).slice(0, 10).split("-");
  return g && m && a ? `${g}/${m}/${a}` : String(iso);
}

/** Le etichette degli altri numeri dello scadenzario, nell'ordine di gravità. */
const ALTRO: Array<[string, string]> = [
  ["distinte_non_riconciliate", "distinte Ri.Ba. da abbinare"],
  // Dal lotto dei RID (20290707810000): gli addebiti SDD si contano a parte.
  ["rid_non_abbinati", "addebiti RID da abbinare"],
  ["note_credito_scollegate", "note di credito da collegare"],
  ["fatture_non_registrate", "fatture ricevute da registrare"],
  ["rate_senza_data", "rate senza scadenza"],
  ["uscite_banca_non_abbinate", "uscite in banca da abbinare"],
];

/** «40 fatture ricevute da registrare (123.340,62 €) · 98 rate senza scadenza (…)». */
export function contorno(altro: AltriNumeri | null | undefined): string {
  if (!altro) return "";
  return ALTRO
    .map(([chiave, etichetta]) => ({ voce: altro[chiave], etichetta }))
    .filter((v) => (v.voce?.quante ?? 0) > 0)
    .map((v) => `${v.voce!.quante} ${v.etichetta}${v.voce!.importo ? ` (${euro(v.voce!.importo)})` : ""}`)
    .join(" · ");
}

/**
 * La causale della banca, ridotta a quello che si legge (30/11/2026).
 *
 * Le descrizioni arrivano con la frase ripetuta due volte e con la coda dei
 * numeri di contratto: «RITIRO DISPOSIZIONE ELETTRONICA RIBA RITIRO
 * DISPOSIZIONE ELETTRONICA RIBA PER N. 0015 DEL 31/08/26», «ADDEBITO SDD
 * FINANZIAMENTI MercedesBenzFiSerIT S.p. N: 1171090510/18 ID:740714…». Qui si
 * tolgono la ripetizione e la coda, e si taglia a 80 caratteri: resta la riga
 * che il titolare riconosce sull'estratto conto. Non si estrae nessun «nome del
 * fornitore»: un dato che sembra preciso e non lo è è peggio di nessun dato.
 */
export function causaleBreve(causale: string | null | undefined): string | null {
  if (!causale) return null;
  let testo = String(causale).replace(/\s+/g, " ").trim();
  // La coda tecnica: numero di contratto, identificativo del mandato, debitore.
  testo = testo.split(/\s(?:N:|ID:|DEB:)/)[0].trim();
  // La frase ripetuta: le prime m parole uguali alle m successive.
  const parole = testo.split(" ");
  for (let m = Math.floor(parole.length / 2); m >= 2; m--) {
    if (parole.slice(0, m).join(" ") === parole.slice(m, 2 * m).join(" ")) {
      testo = parole.slice(m).join(" ");
      break;
    }
  }
  return testo.length > 80 ? `${testo.slice(0, 79).trimEnd()}…` : testo;
}

/** «distinta Ri.Ba. del 31/08/2026», «addebiti RID del 02/11/2026». */
export function etichettaAddebito(d: DistintaFuoriSoglia): string {
  const che = d.strumento === "rid" ? "addebiti RID" : "distinta Ri.Ba.";
  return `${che} del ${giorno(d.data)}`;
}

/**
 * La riga di un addebito: la banca da una parte, noi dall'altra, lo scarto in
 * mezzo. È la frase che il titolare può confrontare con l'estratto conto.
 *
 * Il caso senza NESSUNA rata si dice con altre parole (30/11/2026): «scarto
 * -1.593,87 € (-100%)» su zero rate è un giro di parole per dire che quel
 * costo in piattaforma non c'è. Sui RID è il caso più frequente — la banca
 * addebita un leasing o una bolletta che nessuno ha registrato — ed è il
 * risultato utile, non un errore di confronto.
 */
export function rigaDistinta(d: DistintaFuoriSoglia): string {
  const nostre = d.strumento === "rid" ? "RID" : "Ri.Ba.";
  const inBanca = causaleBreve(d.causale);
  const citazione = inBanca ? ` — in banca: «${inBanca}»` : "";
  if (Number(d.riba ?? 0) === 0 && Number(d.nostre ?? 0) === 0) {
    return `la banca ha addebitato ${euro(d.banca)} e in piattaforma non c'è nessuna rata ${nostre}:` +
      ` è un costo che manca${citazione}`;
  }
  const pct = d.scarto_pct == null ? "" : ` (${percento(d.scarto_pct)})`;
  return `la banca ha ritirato ${euro(d.banca)}, a noi risultano ${euro(d.nostre)}` +
    ` su ${d.riba ?? 0} ${nostre} — scarto ${euro(d.scarto)}${pct}${citazione}`;
}

/**
 * Quanti e di quale strumento: «15 addebiti (3 distinte Ri.Ba. e 12 RID)».
 * Il titolare va a cercare due cose diverse, quindi si dice quale.
 */
export function quantiAddebiti(a: AziendaCheNonQuadra): string {
  const riba = Number(a.distinte_riba ?? 0);
  const rid = Number(a.distinte_rid ?? 0);
  const pezzi = [
    riba > 0 ? `${riba} ${riba === 1 ? "distinta Ri.Ba." : "distinte Ri.Ba."}` : "",
    rid > 0 ? `${rid} RID` : "",
  ].filter(Boolean);
  if (pezzi.length === 0) return `${a.distinte} ${a.distinte === 1 ? "addebito" : "addebiti"}`;
  if (pezzi.length === 1) return pezzi[0];
  return `${a.distinte} addebiti (${pezzi.join(" e ")})`;
}

/**
 * Le righe di un'azienda, dalla più grossa: nell'email ne stanno quattro, e
 * devono essere i soldi che contano. Per data si sarebbe letto per primo un
 * RID da 1.954 € e si sarebbe perso lo scarto Ri.Ba. da 19.087 €.
 */
export function perGravita(elenco: DistintaFuoriSoglia[] | null | undefined): DistintaFuoriSoglia[] {
  return [...(elenco ?? [])].sort((a, b) => Math.abs(Number(b.scarto ?? 0)) - Math.abs(Number(a.scarto ?? 0)));
}

/** Una voce dell'email: un addebito, oppure più addebiti uguali messi insieme. */
export interface VoceAvviso {
  etichetta: string;
  testo: string;
  /** Quanto pesa in euro: serve a ordinare, e per un gruppo è il totale. */
  peso: number;
}

const senzaRata = (d: DistintaFuoriSoglia) =>
  Number(d.riba ?? 0) === 0 && Number(d.nostre ?? 0) === 0;

/**
 * Le voci di un'azienda per l'email, dalla più pesante in euro.
 *
 * Gli addebiti senza nessuna rata e dello STESSO importo si raggruppano
 * (30/11/2026): su Vulcano sono tre canoni Mercedes da 1.593,87 € (31/08,
 * 30/09, 30/11) che la banca ha pagato e che in piattaforma non esistono. Non
 * sono tre problemi, è uno — un fornitore le cui fatture non entrano — e come
 * tre righe uguali occupava tre dei quattro posti dell'email.
 */
export function vociAvviso(a: AziendaCheNonQuadra): VoceAvviso[] {
  const gruppi = new Map<string, DistintaFuoriSoglia[]>();
  const voci: VoceAvviso[] = [];
  for (const d of a.elenco ?? []) {
    if (!senzaRata(d)) {
      voci.push({ etichetta: etichettaAddebito(d), testo: rigaDistinta(d), peso: Math.abs(Number(d.scarto ?? 0)) });
      continue;
    }
    const chiave = `${d.strumento ?? "riba"}|${Number(d.banca ?? 0).toFixed(2)}`;
    gruppi.set(chiave, [...(gruppi.get(chiave) ?? []), d]);
  }
  for (const righe of gruppi.values()) {
    if (righe.length === 1) {
      const d = righe[0];
      voci.push({ etichetta: etichettaAddebito(d), testo: rigaDistinta(d), peso: Math.abs(Number(d.scarto ?? 0)) });
      continue;
    }
    const che = righe[0].strumento === "rid" ? "RID" : "Ri.Ba.";
    const totale = righe.reduce((t, d) => t + Math.abs(Number(d.banca ?? 0)), 0);
    // La causale si cita solo se è la stessa su tutte: con due descrizioni
    // diverse una sola sarebbe una mezza verità.
    const causali = new Set(righe.map((d) => causaleBreve(d.causale) ?? ""));
    const comune = causali.size === 1 ? [...causali][0] : "";
    voci.push({
      etichetta: `addebiti ${che} da ${euro(righe[0].banca)}, sempre uguali`,
      testo: `${righe.length} volte (${righe.map((d) => giorno(d.data)).join(", ")}): ${euro(totale)}` +
        ` usciti dal conto e in piattaforma non c'è nessuna rata ${che}. Un importo che si ripete` +
        " è un costo fisso: è un fornitore le cui fatture non entrano, non più problemi diversi" +
        (comune ? ` — in banca: «${comune}»` : ""),
      peso: totale,
    });
  }
  return voci.sort((x, y) => y.peso - x.peso);
}

/** La riga per azienda del rapporto del mattino: cosa non torna e di quanto. */
export function righeMattino(elenco: AziendaCheNonQuadra[]): Array<Record<string, unknown>> {
  return elenco.map((a) => {
    const peggiore = perGravita(a.elenco)[0];
    const riga: Record<string, unknown> = {
      azienda: a.azienda,
      "non torna per": euro(a.scarto_massimo) + (peggiore ? ` sulla ${etichettaAddebito(peggiore)}` : ""),
      "fuori soglia": `${quantiAddebiti(a)} dal ${giorno(a.dalla)}`,
      "banca contro noi": `${euro(a.banca)} contro ${euro(a.nostre)}`,
    };
    const resto = contorno(a.altro);
    if (resto) riga["nello scadenzario"] = resto;
    return riga;
  });
}

/** L'avviso da spedire: oggetto che si legge dalla lista della posta, senza aprirlo. */
export function componiAvvisoQuadratura(
  elenco: AziendaCheNonQuadra[],
  opzioni: { motivo?: EsitoControlloQuadratura["motivo"]; avvisoNumero?: number } = {},
): Avviso {
  const n = elenco.length;
  const peggiore = elenco.reduce<AziendaCheNonQuadra | null>(
    (m, a) => (m == null || Number(a.scarto_massimo ?? 0) > Number(m.scarto_massimo ?? 0) ? a : m),
    null,
  );
  const quanto = euro(peggiore?.scarto_massimo);
  const oggetto = n === 1
    ? `URGENTE — ${elenco[0].azienda}: lo scadenzario non torna con la banca per ${quanto}`
    : `URGENTE — ${n} aziende: lo scadenzario non torna con la banca, fino a ${quanto}`;

  const distinte = elenco.reduce((t, a) => t + Number(a.distinte ?? 0), 0);
  const quali = n === 1
    ? quantiAddebiti(elenco[0])
    : `${distinte} ${distinte === 1 ? "addebito" : "addebiti"}`;
  const sommario = `${quali} che la banca ha fatto` +
    ` non corrispondono a quello che risulta nello scadenzario` +
    `${n === 1 ? ` di ${elenco[0].azienda}` : ` di ${n} aziende`}${n === 1 && elenco[0].azienda.endsWith(".") ? "" : "."}` +
    " La banca è l'unica prova di quello che è uscito davvero: se non torna, nello scadenzario manca o avanza qualcosa.";

  const dettagli: Array<[string, string]> = [];
  for (const a of elenco.slice(0, RIGHE_IN_EMAIL)) {
    // Le più grosse prima, e solo quattro voci per azienda: un elenco lungo di
    // righe da duemila euro nasconde quella da diciannovemila.
    const voci = vociAvviso(a);
    for (const v of voci.slice(0, RIGHE_PER_AZIENDA)) {
      dettagli.push([`${a.azienda} — ${v.etichetta}`, v.testo]);
    }
    if (voci.length > RIGHE_PER_AZIENDA) {
      dettagli.push([`${a.azienda} — e altro`, `altri ${voci.length - RIGHE_PER_AZIENDA} addebiti oltre soglia, più piccoli`]);
    }
    const resto = contorno(a.altro);
    if (resto) dettagli.push([`${a.azienda} — nello scadenzario`, resto]);
  }
  if (n > RIGHE_IN_EMAIL) dettagli.push(["e altre", `${n - RIGHE_IN_EMAIL} aziende`]);

  if (opzioni.motivo === "nuova") {
    dettagli.push(["Cos'è cambiato", "una distinta che prima quadrava (o che prima non c'era) adesso non torna"]);
  }
  if (opzioni.motivo === "promemoria" && opzioni.avvisoNumero && opzioni.avvisoNumero > 1) {
    dettagli.push(["Promemoria", `${opzioni.avvisoNumero}° avviso: non è ancora sistemato`]);
  }
  const soglia = peggiore?.soglia_euro != null && peggiore?.soglia_pct != null
    ? `si avvisa oltre ${Number(peggiore.soglia_pct).toLocaleString("it-IT")}%` +
      ` E oltre ${euro(peggiore.soglia_euro)} sullo stesso addebito`
    : null;
  dettagli.push([
    "Cosa fare",
    "Scadenzario → «Confronto con la banca»: ogni riga dice quali rate risultano a noi per quel" +
    " giorno di addebito. Se mancano, la fattura non è registrata o la rata non ha scadenza." +
    (soglia ? ` La soglia è tarabile in Impostazioni → Acquisti (${soglia}).` : ""),
  ]);
  return { oggetto, sommario, dettagli };
}

/** Quando torna a posto si dice: il silenzio non prova niente. */
export function componiRipristinoQuadratura(esito: EsitoControlloQuadratura): Avviso {
  const prima = esito.aziende_prima ?? [];
  const dettagli: Array<[string, string]> = [
    ["Aziende rimesse a posto", String(prima.length)],
    ["Allarme aperto per", esito.ore_aperto != null ? `${esito.ore_aperto} ore` : "poco"],
    ["Avvisi mandati", String(esito.avvisi_mandati ?? 0)],
  ];
  if (prima.length > 0) {
    dettagli.push(["Erano", prima.slice(0, RIGHE_IN_EMAIL).map((a) => a.azienda).join(", ")]);
  }
  return {
    oggetto: "Risolto — lo scadenzario torna con la banca",
    sommario: "Nessuna distinta Ri.Ba. fuori soglia: l'allarme si chiude.",
    dettagli,
  };
}
