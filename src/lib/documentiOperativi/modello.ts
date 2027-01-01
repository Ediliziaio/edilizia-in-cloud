import { riepilogoIva } from "../rendiconti/decimali";
import type { Company } from "@/types/auth";
import { dicituraAllaData, type FattispecieIva } from "../../../shared/fiscale/riferimentiNormativiIva";
import type { SceltaClausola, TipoModelloPdf } from "../../../supabase/functions/_shared/modelliPdfOperativi";
import { unitaChilometro } from "../campo/viaggiRapportino";
export type { SceltaClausola };
export type TipoDocumentoOperativo =
  "richiesta" | "materiali" | "servizi" | "trasporti" | "economia";
export const TITOLI: Record<TipoDocumentoOperativo, string> = {
  richiesta: "Richiesta di offerta",
  materiali: "Ordine fornitore materiali",
  servizi: "Ordine di servizi e lavori",
  trasporti: "Rapporto trasporti mensile",
  economia: "Rapporto lavori in economia",
};
export interface RigaDocumentoOperativo {
  /** Metadati della versione inviata: non alterano il testo o il PDF. */
  origineId?: string;
  specifiche?: {
    riferimento?: string | null;
    sku?: string | null;
    misure?: Record<string, unknown> | null;
    colore?: string | null;
    apertura?: string | null;
    dettagli?: string | null;
  };
  nota?: string | null;
  descrizione: string;
  unita: string;
  quantita: number;
  prezzo: number | null;
  sconto?: number;
  iva?: number | null;
  importo?: number;
  /** Percentuale già dentro l'importo di un viaggio: si scrive accanto alla tariffa, altrimenti il conto non torna. */
  maggiorazione?: number;
  gruppo?: string;
  lavorazione?: string;
  categoriaRendiconto?: string;
  data?: string;
  carico?: string;
  scarico?: string;
  mezzo?: string;
  km?: number;
  oreUomo?: number;
  oreMezzo?: number;
  ddt?: string;
}
export interface DocumentoOperativo {
  /** Il rendiconto dei viaggi approvati è intestato al cliente della commessa. */
  rendicontoTrasporti?: boolean;
  /** Compilato anche con rapportini non ancora approvati: il PDF lo dichiara in testata (27/11/2026). */
  bozza?: boolean;
  /** Rendiconto giornaliero per il committente (27/11/2026): titolo e scritta di bozza suoi. */
  rendicontoGiornaliero?: boolean;
  /**
   * L'IVA scelta sulla commessa per i rendiconti (28/11/2026, `commessa_rendiconto_iva`):
   * `compresa` = i prezzi delle righe la comprendono già, altrimenti si aggiunge al totale.
   * Senza questo campo il rendiconto resta come prima: importi IVA esclusa.
   */
  ivaRendiconto?: { pct: number; compresa: boolean };
  prezziDaConfermare?: boolean;
  riguardaLavori?: boolean;
  fornitoreId?: string;
  referenteEmail?: string | null;
  referenteTelefono?: string | null;
  referentiFornitore?: import("@/lib/suppliers/anagraficaFornitore").ReferenteFornitore[];
  indirizzoCantiere?: string | null;
  destinazioneTipo?: "cantiere" | "magazzino" | "ritiro" | "altro";
  magazzinoId?: string | null;
  ritiroIndirizzo?: string | null;
  ritiroNote?: string | null;
  referenteConsegna?: string | null;

  tipo: TipoDocumentoOperativo;
  /**
   * Quale modello dei Modelli PDF personalizza questo documento, quando non è quello del suo
   * `tipo` (08/12/2026). I rendiconti al committente sono documenti di tipo `economia` — titolo,
   * tabella e totali sono quelli —, ma l'azienda li personalizza sotto «Rendiconto giornaliero» e
   * «Rendiconto di periodo», non sotto «Lavori in economia».
   */
  modelloPdf?: TipoModelloPdf;
  numero: string;
  data?: string | null;
  destinatario: {
    nome: string;
    indirizzo?: string | null;
    partitaIva?: string | null;
    email?: string | null;
  };
  commessa?: string | null;
  codiceCliente?: string | null;
  luogo?: string | null;
  periodo?: string | null;
  riferimento?: string | null;
  consegna?: string | null;
  scadenzaOfferta?: string | null;
  referente?: string | null;
  inizioLavori?: string | null;
  fineLavori?: string | null;
  pagamento?: string | null;
  banca?: string | null;
  iban?: string | null;
  note?: string | null;
  noteConsegna?: string | null;
  noteNelMessaggio?: boolean;
  condizioni?: string | null;
  /**
   * Le scelte dell'azienda sulle clausole standard (Modelli PDF): le copia
   * `applicaModelloAlDocumento`, non si salvano sul singolo documento.
   */
  clausole?: Record<string, SceltaClausola>;
  /** Le condizioni generali d'acquisto dell'azienda, già compilate. Assente = il PDF le legge da sé; null = nessuna. */
  condizioniContratto?: string | null;
  inversioneContabile?: boolean;
  /** Quale lettera dell'art. 17 c. 6 cita il documento; senza, la dicitura generica. */
  clausolaInversione?: ClausolaInversione | null;
  righe: RigaDocumentoOperativo[];
  totali?: { imponibile: number; iva: number; totale: number };
  riepilogoSconti?: {lordo:number;scontiRiga:number;subtotale:number;scontoFinale:number;risparmio:number};
}
/** Il tipo di modello PDF da leggere per questo documento: unico punto per PDF, email e anteprima. */
export const tipoModelloDocumento = (d: Pick<DocumentoOperativo, "tipo" | "modelloPdf">): TipoModelloPdf =>
  d.modelloPdf ?? d.tipo;
export const TITOLO_CONDIZIONI_ACQUISTO = "Condizioni generali d’acquisto";
export const TESTO_BOZZA_NON_APPROVATI = "BOZZA – contiene rapportini non approvati";
export const TESTO_BOZZA_RENDICONTO = "BOZZA – rendiconto non ancora confermato";
export const testoBozza = (d: Pick<DocumentoOperativo, "rendicontoGiornaliero">) =>
  d.rendicontoGiornaliero ? TESTO_BOZZA_RENDICONTO : TESTO_BOZZA_NON_APPROVATI;
export const titoloDocumento = (d: Pick<DocumentoOperativo, "tipo" | "rendicontoTrasporti" | "rendicontoGiornaliero">) =>
  d.rendicontoTrasporti ? "Rendiconto trasporti" : d.rendicontoGiornaliero ? "Rendiconto giornaliero" : TITOLI[d.tipo];
export const importiIvaEsclusa = (d: DocumentoOperativo) => d.tipo === "economia" || !!d.rendicontoTrasporti;
export type ClausolaInversione = "a" | "a-ter";
export const CLAUSOLE_INVERSIONE: { value: ClausolaInversione; label: string; fattispecie: FattispecieIva }[] = [
  { value: "a", label: "Subappalto edile (lett. a)", fattispecie: "rc_subappalto_edile" },
  { value: "a-ter", label: "Pulizia, demolizione, impianti, completamento (lett. a-ter)", fattispecie: "rc_completamento_edifici" },
];
/**
 * La frase stampata su PDF: una sola, per PDF e anteprime. La norma è quella in vigore
 * alla data del documento (DPR 633/72 fino al 2026, Testo unico IVA dal 2027).
 */
export function testoInversioneContabile(d: Pick<DocumentoOperativo, "clausolaInversione" | "data">): string {
  const f = CLAUSOLE_INVERSIONE.find((c) => c.value === d.clausolaInversione)?.fattispecie ?? "rc_settore_edile_generico";
  return dicituraAllaData(f, d.data || new Date(), (n) => `Inversione contabile, ${n}: fattura senza IVA.`, "Inversione contabile: fattura senza IVA.");
}
export type AziendaDocumento = Pick<Company, "id" | "name"> & Partial<Company> & {
  /** I dati societari, per il piè di pagina: li carica `generaPdfOperativo`. */
  righeSocietarie?: string[];
  /** Il carattere del piè, in base64, per le aziende che ne hanno uno proprio: lo carica `generaPdfOperativo`. */
  fontPiede?: string | null;
};
export const testo = (v: unknown) => String(v ?? "").trim();
export const esc = (v: unknown) =>
  testo(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
export const dataIt = (v?: string | null) =>
  v && /^\d{4}-\d{2}-\d{2}/.test(v)
    ? v.slice(0, 10).split("-").reverse().join("/")
    : testo(v);
export const quantitaDocumento = (d: DocumentoOperativo, n: number) =>
  n.toLocaleString("it-IT", { maximumFractionDigits: d.riguardaLavori ? 3 : 2 });
export const numeroIt = (v: number) =>
  v.toLocaleString("it-IT", { maximumFractionDigits: 2 });
/** Le ore di un viaggio: «—» se non ci sono, non «0» (10/11/2026). */
export const oreIt = (v?: number | null) =>
  v != null && Number.isFinite(v) && v > 0 ? numeroIt(v) : "—";
/**
 * 1.234,56 sempre col separatore delle migliaia: l'it-IT di ICU non lo mette sotto le 5 cifre («4570,24»),
 * mentre gli altri documenti scrivono «4.570,24» (10/11/2026, stile unico).
 */
export const importoIt = (v: number) => {
  const [intero, decimali] = Math.abs(v).toFixed(2).split(".");
  return `${v < 0 ? "-" : ""}${intero.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${decimali}`;
};
export const euro = (v: number) => `${importoIt(v)} €`;
export const importoRiga = (r: RigaDocumentoOperativo) =>
  r.importo ??
  Math.round(r.quantita * (r.prezzo ?? 0) * (1 - (r.sconto ?? 0) / 100) * 100) /
    100;
/** Cambiare quantità o prezzo ricalcola anche una riga con importo già valorizzato. */
export function modificaNumeroRigaDocumento(r: RigaDocumentoOperativo, key: string, value: string): RigaDocumentoOperativo {
  if (!["quantita", "prezzo", "sconto", "iva", "km", "oreUomo", "oreMezzo"].includes(key)) throw new Error("Campo numerico non valido");
  return { ...r, ...(["quantita", "prezzo", "sconto"].includes(key) ? { importo: undefined } : {}), [key]: value === "" ? null : Number(value) };
}
/**
 * Cosa conta il totale dei lavori in economia (11/11/2026), scritto sotto il totale in 8 pt.
 * Il rendiconto d'appalto sullo stesso periodo dà un altro numero (vedi RendicontoAppaltoPDF):
 * finché il titolare non decide se unirli, ciascuno dice cosa comprende.
 *   · manodopera: le ore delle presenze, straordinari compresi (campo_presenze_effettive);
 *   · voci extra del rapportino (quadro.voci), col loro prezzo di vendita;
 *   · materiali e mezzi: righe con le quantità e prezzo «Da definire» → nel totale solo se
 *     qualcuno ci scrive un prezzo (importoRiga con prezzo null vale 0).
 */
export const NOTA_TOTALE_ECONOMIA =
  "Comprende manodopera, straordinari e voci extra dei rapportini; materiali e mezzi sono elencati con le quantità e contano nel totale solo se hanno un prezzo.";

export function totaliDocumento(d: DocumentoOperativo) {
  // La scelta fatta sulla commessa vale più della regola «in economia si conta IVA esclusa»:
  // è lei che dice se i prezzi la comprendono o se si aggiunge. L'inversione contabile le passa
  // davanti a entrambe: lì l'IVA non si applica.
  if (d.ivaRendiconto && !d.inversioneContabile) {
    const somma = d.righe.reduce((s, r) => s + importoRiga(r), 0);
    return riepilogoIva(somma, d.ivaRendiconto.pct, d.ivaRendiconto.compresa);
  }
  if (importiIvaEsclusa(d)) {
    // Rapporto delle quantità e tariffe IVA escluse, come il modello approvato.
    const imponibile =
      Math.round(d.righe.reduce((sum, r) => sum + importoRiga(r), 0) * 100) /
      100;
    return { imponibile, iva: 0, totale: imponibile };
  }
  if (d.totali) return d.totali;
  const imponibile = d.righe.reduce((s, r) => s + importoRiga(r), 0);
  const iva = d.inversioneContabile
    ? 0
    : d.righe.reduce(
        (s, r) => s + Math.round(importoRiga(r) * (r.iva ?? 0)) / 100,
        0,
      );
  return {
    imponibile: Math.round(imponibile * 100) / 100,
    iva: Math.round(iva * 100) / 100,
    totale: Math.round((imponibile + iva) * 100) / 100,
  };
}
export function footerAzienda(a: AziendaDocumento): [string, string] {
  const sede = [
    a.legal_address,
    a.legal_postal_code,
    a.legal_city,
    a.legal_province,
  ]
    .filter(Boolean)
    .join(" ");
  const operativa = [
    a.operational_address,
    a.operational_postal_code,
    a.operational_city,
    a.operational_province,
  ]
    .filter(Boolean)
    .join(" ");
  return [
    [
      a.business_name || a.name,
      sede && `Sede legale: ${sede}`,
      a.vat_number && `P.IVA ${a.vat_number}`,
      a.fiscal_code && `C.F. ${a.fiscal_code}`,
    ]
      .filter(Boolean)
      .join(" · "),
    [
      operativa && operativa !== sede && `Sede operativa: ${operativa}`,
      a.phone,
      a.email,
      a.pec && `PEC ${a.pec}`,
      a.website,
    ]
      .filter(Boolean)
      .join(" · "),
  ];
}
export const senzaPrezzi = (d: DocumentoOperativo) =>
  !!d.prezziDaConfermare && (d.tipo === "materiali" || d.tipo === "servizi");
export const TESTO_PREZZI_DA_CONFERMARE =
  "Prezzi da confermare dal fornitore. Vi chiediamo di inviare la vostra conferma d’ordine originale con prezzi, importi e condizioni economiche.";
/** Una riga delle condizioni standard: l'azienda può toglierla o riscriverla nei Modelli PDF. */
export interface ClausolaStandard {
  id: string;
  etichetta: string;
  testo: string;
  /** Vale solo sui documenti inviati senza prezzi (la dicitura sui prezzi da confermare). */
  soloSenzaPrezzi?: boolean;
}
/** I segnaposto ammessi nel testo di una clausola, mostrati anche nell'editor. */
export const SEGNAPOSTO_CLAUSOLE = ["{riferimento}", "{numero}", "{commessa}"] as const;
export const riferimentoDocumento = (
  d: Pick<DocumentoOperativo, "numero" | "commessa">,
) => `${testo(d.numero)}${d.commessa ? ` - Commessa ${testo(d.commessa)}` : ""}`;
export function compilaClausola(
  valore: string,
  d: Pick<DocumentoOperativo, "numero" | "commessa">,
): string {
  return valore
    .replace(/\{riferimento\}/g, riferimentoDocumento(d))
    .replace(/\{numero\}/g, testo(d.numero))
    .replace(/\{commessa\}/g, testo(d.commessa));
}
/** Le clausole standard del tipo di documento, col testo originale e i segnaposto non compilati. */
export function clausoleStandard(
  tipo: TipoDocumentoOperativo,
): ClausolaStandard[] {
  const prezzi: ClausolaStandard = {
    id: "prezzi",
    etichetta: "Dicitura sui prezzi da confermare",
    testo: TESTO_PREZZI_DA_CONFERMARE,
    soloSenzaPrezzi: true,
  };
  if (tipo === "richiesta")
    return [
      { id: "risposta", etichetta: "Come rispondere", testo: "Rispondete alla email con cui avete ricevuto questa richiesta, lasciando il riferimento {numero} nell'oggetto." },
      { id: "non-disponibili", etichetta: "Voci non disponibili", testo: "Le voci che non fornite lasciatele vuote o segnatele come «non disponibile»." },
      { id: "non-impegna", etichetta: "Non è un ordine", testo: "Questa è una richiesta di prezzo: non è un ordine e non ci impegna all'acquisto." },
    ];
  if (tipo === "materiali")
    return [
      prezzi,
      { id: "conferma", etichetta: "Conferma di data e prezzi", testo: "Confermateci data di consegna e prezzi rispondendo alla email con cui ricevete questo ordine." },
      { id: "riferimento", etichetta: "Riferimento su DDT e fattura", testo: "Riportate «Ordine {riferimento}» su DDT e fattura: così li abbiniamo subito all'ordine." },
      { id: "preavviso", etichetta: "Preavviso dello scarico", testo: "Avvisateci almeno il giorno prima dello scarico. Merce diversa dall'ordine o prezzi diversi vanno concordati prima della consegna." },
    ];
  if (tipo === "servizi")
    return [
      prezzi,
      { id: "prezzo-compreso", etichetta: "Che cosa comprende il prezzo", testo: "Il prezzo comprende quanto descritto in questo ordine e nel preventivo richiamato." },
      { id: "varianti", etichetta: "Lavori extra", testo: "I lavori extra si eseguono e si pagano solo se approvati da noi per iscritto prima di farli." },
      { id: "riferimento", etichetta: "Riferimento in fattura", testo: "In fattura riportate «Ordine {riferimento}»." },
    ];
  if (tipo === "trasporti")
    return [
      { id: "conferma", etichetta: "Conferma del rapporto", testo: "Riepilogo dei trasporti eseguiti: non è una fattura. Verificate i DDT citati e allegateli prima dell'invio. Si richiede conferma delle quantità e degli importi prima della fatturazione." },
    ];
  return [
    { id: "firma", etichetta: "Valore della firma", testo: "La firma vale come conferma delle quantità eseguite in economia. Il rapporto non è una fattura." },
  ];
}
/** La richiesta a una ditta per dei lavori: stesse clausole, senza le parole della merce. Il testo scritto dall'azienda vince. */
const RICHIESTA_LAVORI: Record<string, string> = {
  "non-disponibili": "Le lavorazioni che non fate lasciatele vuote o segnatele come «non disponibile».",
  "non-impegna": "Questa è una richiesta di prezzo: non è un contratto e non ci impegna ad affidare i lavori.",
};
/** Le clausole del documento con la scelta dell'azienda già applicata (testo compilato). */
export function clausoleDocumento(
  d: DocumentoOperativo,
): (ClausolaStandard & { attiva: boolean })[] {
  if (d.rendicontoTrasporti) return [{
    id: "conferma-viaggi",
    etichetta: "Conferma del rendiconto",
    testo: "Vi chiediamo di confermare le quantità e gli importi dei viaggi elencati.",
    attiva: true,
  }];
  return clausoleStandard(d.tipo)
    .filter((c) => !c.soloSenzaPrezzi || senzaPrezzi(d))
    .map((c) => {
      const scelta = d.clausole?.[c.id];
      return {
        ...c,
        attiva: scelta?.attiva !== false,
        testo: compilaClausola(scelta?.testo?.trim() || (d.tipo === "richiesta" && d.riguardaLavori && RICHIESTA_LAVORI[c.id]) || c.testo, d),
      };
    });
}
export function condizioniDocumento(d: DocumentoOperativo): string {
  const clausole = clausoleDocumento(d);
  const rigaPrezzi = clausole.find((c) => c.soloSenzaPrezzi && c.attiva)?.testo;
  const corpo =
    d.condizioni ??
    clausole
      .filter((c) => !c.soloSenzaPrezzi && c.attiva)
      .map((c) => c.testo)
      .join("\n");
  return [
    rigaPrezzi && !(corpo ?? "").startsWith(rigaPrezzi) ? rigaPrezzi : null,
    corpo,
  ]
    .filter(Boolean)
    .join("\n");
}
/**
 * Applica al documento il modello PDF dell'azienda: le condizioni scritte a mano sul
 * documento vincono, poi quelle del modello, altrimenti restano le clausole standard
 * con le scelte dell'azienda. Unico punto per PDF, email e anteprima.
 */
export function applicaModelloAlDocumento<T extends DocumentoOperativo>(
  d: T,
  modello?: { condizioni?: string; clausole?: Record<string, SceltaClausola> },
): T {
  if (d.rendicontoTrasporti) return d;
  return {
    ...d,
    clausole: d.clausole ?? modello?.clausole,
    condizioni: d.condizioni?.trim() || modello?.condizioni || d.condizioni,
  };
}
export function dettagliDocumento(d: DocumentoOperativo): [string, string][] {
  return (
    [
      ["Stato", d.bozza ? testoBozza(d) : null],
      ["Commessa", d.commessa],
      ["Nostro codice cliente", d.codiceCliente],
      [
        d.tipo === "servizi"
          ? "Luogo dei lavori"
          : "Luogo di consegna / intervento",
        d.luogo,
      ],
      ["Periodo", d.periodo],
      ["Riferimento", d.riferimento],
      ["Consegna richiesta", dataIt(d.consegna)],
      ["Rispondere entro", dataIt(d.scadenzaOfferta)],
      [
        d.riguardaLavori ? "Referente della ditta" : "Referente fornitore",
        [d.referente, d.referenteEmail, d.referenteTelefono]
          .filter(Boolean)
          .join(" · "),
      ],
      ["Referente consegna", d.referenteConsegna],
      ["Inizio lavori", dataIt(d.inizioLavori)],
      ["Fine lavori", dataIt(d.fineLavori)],
      ["Pagamento", d.pagamento],
      ["Istruzioni di consegna / accesso", d.noteConsegna],
      ["Banca", d.banca],
      ["IBAN", d.iban],
    ] as [string, string | null | undefined][]
  ).filter((v): v is [string, string] => !!testo(v[1]));
}
export function colonneDocumento(d: DocumentoOperativo): string[] {
  if (senzaPrezzi(d)) return ["N.", "Descrizione", "U.M.", "Q.tà"];
  if (d.tipo === "economia")
    return ["Voce", "U.M.", "Q.tà", "Prezzo", "Importo"];
  if (d.tipo === "trasporti")
    return [
      "Data",
      "Carico / scarico",
      ...(d.rendicontoTrasporti ? ["Km", "Quantità e tariffa"] : []),
      "Mezzo",
      "Ore uomo",
      "Ore mezzo",
      "DDT",
      "Importo",
    ];
  return [
    "N.",
    "Descrizione",
    "U.M.",
    "Q.tà",
    "Prezzo unit.",
    "Sc. %",
    "Importo",
    ...(d.tipo === "richiesta" ? [] : ["IVA"]),
  ];
}
export function celleRiga(
  d: DocumentoOperativo,
  r: RigaDocumentoOperativo,
  i: number,
): string[] {
  if (d.tipo === "economia")
    return [
      [r.descrizione, r.nota].filter(Boolean).join("\n"),
      r.unita,
      numeroIt(r.quantita),
      r.prezzo == null ? "Da definire" : euro(r.prezzo),
      r.prezzo == null && r.importo == null
        ? "Da definire"
        : euro(importoRiga(r)),
    ];
  if (d.tipo === "trasporti")
    return [
      dataIt(r.data),
      [r.carico, r.scarico].filter(Boolean).join(" → ") || r.descrizione,
      ...(d.rendicontoTrasporti ? [kmRigaTrasporto(r) == null ? "—" : numeroIt(kmRigaTrasporto(r)!), quantitaETariffaTrasporto(r)] : []),
      r.mezzo || "—",
      oreIt(r.oreUomo),
      oreIt(r.oreMezzo),
      r.ddt || "—",
      r.prezzo == null && r.importo == null
        ? "Da definire"
        : euro(importoRiga(r)),
    ];
  if (senzaPrezzi(d))
    return [
      String(i + 1),
      [r.descrizione, r.nota].filter(Boolean).join("\n"),
      r.unita,
      numeroIt(r.quantita),
    ];
  const richiesta = d.tipo === "richiesta";
  return [
    String(i + 1),
    [r.descrizione, r.nota].filter(Boolean).join("\n"),
    r.unita,
    quantitaDocumento(d, r.quantita),
    richiesta ? "" : r.prezzo == null ? "Da definire" : euro(r.prezzo),
    richiesta ? "" : numeroIt(r.sconto ?? 0),
    richiesta
      ? ""
      : r.prezzo == null && r.importo == null
        ? "Da definire"
        : euro(importoRiga(r)),
    ...(richiesta
      ? []
      : [
          d.inversioneContabile
            ? "Inv. cont."
            : r.iva == null
              ? "Da definire"
              : `${numeroIt(r.iva)}%`,
        ]),
  ];
}
export const kmRigaTrasporto = (r: RigaDocumentoOperativo) => unitaChilometro(r.unita) ? r.quantita : r.km;
export const quantitaETariffaTrasporto = (r: RigaDocumentoOperativo, separatore = " ") =>
  `${numeroIt(r.quantita)} ${r.unita === "viaggio" && r.quantita !== 1 ? "viaggi" : r.unita}${r.prezzo == null ? "" : `${separatore}× ${euro(r.prezzo)}${r.maggiorazione ? `${separatore}+${numeroIt(r.maggiorazione)}%` : ""}`}`;
export function documentoIncompleto(d: DocumentoOperativo): boolean {
  return (
    d.tipo !== "richiesta" &&
    d.righe.some(
      (r) =>
        (r.prezzo == null && r.importo == null) ||
        (!importiIvaEsclusa(d) && !d.inversioneContabile && r.iva == null),
    )
  );
}
export const haImportiDocumento = (d: DocumentoOperativo): boolean => d.righe.some((r) => r.prezzo != null || r.importo != null);
export function corpoDocumento(
  d: DocumentoOperativo,
  a: AziendaDocumento,
  allegato = false,
  /** Una frase in più prima della richiesta di riscontro: testo semplice, non HTML.
   *  Serve a chi allega qualcosa oltre al documento (il foglio Excel della richiesta
   *  d'offerta, 29/11/2026): aggiunta in coda finiva dopo «Cordiali saluti». */
  primaDellaChiusura?: string | null,
  /** Dove rispondere online. L'indirizzo si legge per intero: resta usabile anche in solo testo. */
  rispostaOnline?: { frase: string; url: string } | null,
): string {
  if (allegato)
    return `<p>Spett.le ${esc(d.destinatario.nome)},</p><p>in allegato ${esc(titoloDocumento(d).toLowerCase())} <strong>${esc(d.numero)}</strong>${d.commessa ? `, commessa ${esc(d.commessa)}` : ""}.</p>${senzaPrezzi(d) ? `<p><strong>${esc(TESTO_PREZZI_DA_CONFERMARE)}</strong></p>` : ""}${d.noteNelMessaggio && d.note ? `<p style="white-space:pre-line"><strong>Note:</strong> ${esc(d.note)}</p>` : ""}${rispostaOnline ? `<p><strong>${esc(rispostaOnline.frase)}</strong><br><a href="${esc(rispostaOnline.url)}">${esc(rispostaOnline.url)}</a></p>` : ""}${primaDellaChiusura?.trim() ? `<p>${esc(primaDellaChiusura.trim())}</p>` : ""}<p>Vi chiediamo cortese riscontro rispondendo a questa email e mantenendo il riferimento nell’oggetto.</p><p>Cordiali saluti,<br>${esc(a.business_name || a.name)}</p>`;
  const head = colonneDocumento(d)
    .map(
      (v) =>
        `<th style="padding:6px;border:1px solid #ddd;text-align:left">${esc(v)}</th>`,
    )
    .join("");
  const rows = d.righe
    .map(
      (r, i) =>
        `${r.gruppo && r.gruppo !== d.righe[i - 1]?.gruppo ? `<tr><td colspan="${colonneDocumento(d).length}" style="padding:8px;background:#f1f5f9"><strong>${esc(r.gruppo)}</strong></td></tr>` : ""}<tr>${celleRiga(
          d,
          r,
          i,
        )
          .map(
            (v) =>
              `<td style="padding:6px;border:1px solid #ddd;white-space:pre-line">${esc(v)}</td>`,
          )
          .join("")}</tr>`,
    )
    .join("");
  const t = totaliDocumento(d);
  const sconti = d.riepilogoSconti && !senzaPrezzi(d)
    ? `<p>Totale lordo righe: ${euro(d.riepilogoSconti.lordo)}<br>Sconti sulle righe: ${euro(d.riepilogoSconti.scontiRiga)}<br>Subtotale: ${euro(d.riepilogoSconti.subtotale)}<br>Sconto complessivo ordine: ${euro(d.riepilogoSconti.scontoFinale)}</p>` : "";
  return `${sconti}<p>Spett.le ${esc(d.destinatario.nome)},</p><h2>${esc(titoloDocumento(d))}</h2><p><strong>${esc(d.numero)}</strong> ${dataIt(d.data) ? `del ${esc(dataIt(d.data))}` : ""}</p>${d.destinatario.indirizzo ? `<p>${esc(d.destinatario.indirizzo)}</p>` : ""}${d.destinatario.partitaIva ? `<p>P.IVA ${esc(d.destinatario.partitaIva)}</p>` : ""}<ul>${dettagliDocumento(
    d,
  )
    .map(([k, v]) => `<li><strong>${esc(k)}:</strong> ${esc(v)}</li>`)
    .join(
    "",
    )}</ul><table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>${d.tipo === "richiesta" || senzaPrezzi(d) ? "" : `<p>${documentoIncompleto(d) ? `<strong>Riepilogo da completare: ${importiIvaEsclusa(d) ? "prezzi mancanti" : "prezzi o IVA mancanti"}. Gli importi seguenti riguardano solo le voci valorizzate.</strong><br>` : ""}${importiIvaEsclusa(d) && (!d.ivaRendiconto || d.inversioneContabile || !haImportiDocumento(d)) ? `Totale IVA esclusa: ${haImportiDocumento(d) ? euro(t.imponibile) : "Da definire"}` : `Imponibile: ${euro(t.imponibile)}<br>IVA: ${d.inversioneContabile ? "Inversione contabile" : euro(t.iva)}<br><strong>Totale: ${euro(t.totale)}</strong>`}</p>`}${d.note ? `<p style="white-space:pre-line"><strong>Note:</strong> ${esc(d.note)}</p>` : ""}<p>${esc(condizioniDocumento(d))}</p>${d.condizioniContratto ? `<p style="white-space:pre-line;font-size:12px"><strong>${TITOLO_CONDIZIONI_ACQUISTO}</strong>\n${esc(d.condizioniContratto)}</p>` : ""}<p>Cordiali saluti,<br>${esc(a.business_name || a.name)}</p>`;
}
export const nomeFileDocumento = (d: DocumentoOperativo) =>
  `${d.numero}-${d.tipo}`.replace(/[^a-zA-Z0-9_-]/g, "_") + ".pdf";

/** Controlli prima dell'email: l'anteprima può mostrare una bozza incompleta. */
export function erroriDocumento(d: DocumentoOperativo): string[] {
  const errors: string[] = [];
  if (!testo(d.numero)) errors.push("Indica il numero del documento.");
  if (!testo(d.destinatario.nome)) errors.push("Indica il destinatario.");
  if (!d.righe.length) errors.push("Aggiungi almeno una voce.");
  d.righe.forEach((r, i) => {
    const n = i + 1;
    if (d.tipo === "trasporti") {
      if (d.rendicontoTrasporti ? !r.data : !r.data || !testo(r.carico) || !testo(r.scarico) || !testo(r.mezzo))
        errors.push(d.rendicontoTrasporti ? `Viaggio ${n}: indica la data.` : `Viaggio ${n}: completa data, carico, scarico e mezzo.`);
      if (
        [r.oreUomo, r.oreMezzo].some(
          (v) => v != null && (!Number.isFinite(v) || v < 0),
        )
      )
        errors.push(`Viaggio ${n}: le ore devono essere positive o zero.`);
      if (r.km != null && (!Number.isFinite(r.km) || r.km < 0))
        errors.push(`Viaggio ${n}: controlla i chilometri percorsi.`);
    } else if (!testo(r.descrizione))
      errors.push(`Voce ${n}: indica la descrizione.`);
    if (!Number.isFinite(r.quantita) || r.quantita <= 0)
      errors.push(`Voce ${n}: indica una quantità maggiore di zero.`);
    if (senzaPrezzi(d)) return;
    if (d.tipo !== "richiesta" && r.prezzo == null && r.importo == null)
      errors.push(`Voce ${n}: indica il prezzo concordato.`);
    if (r.prezzo != null && (!Number.isFinite(r.prezzo) || r.prezzo < 0))
      errors.push(`Voce ${n}: il prezzo non può essere negativo.`);
    if (
      r.sconto != null &&
      (!Number.isFinite(r.sconto) || r.sconto < 0 || r.sconto > 100)
    )
      errors.push(`Voce ${n}: lo sconto deve essere tra 0 e 100.`);
    if (
      d.tipo !== "richiesta" &&
      !importiIvaEsclusa(d) &&
      !d.inversioneContabile &&
      (r.iva == null || !Number.isFinite(r.iva) || r.iva < 0 || r.iva > 100)
    )
      errors.push(
        `Voce ${n}: indica l’aliquota IVA, anche zero se applicabile.`,
      );
  });
  return errors;
}
