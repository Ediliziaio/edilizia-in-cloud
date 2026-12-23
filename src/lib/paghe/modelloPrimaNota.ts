/**
 * Prima nota paghe da un programma che non è STPRIM: il modello Excel (o CSV) del consulente.
 *
 * Il server legge la prima nota sempre nella stessa forma, quella che `leggiPrimaNota` ricava dal PDF
 * STPRIM (contabilità, dettaglio contributivo, codici F24, Cassa Edile, netto). Il modello chiede
 * esattamente quei numeri, con il nome che hanno sul prospetto di qualunque programma; da lì si
 * costruisce lo stesso oggetto, e il server applica gli stessi controlli di quadratura e di F24.
 *
 * Il file compilato è l'originale del mese: si archivia al posto del PDF, con la sua impronta.
 */
import type { leggiPrimaNota } from "./primaNotaConsulente";
import { CREDITI_ERARIO } from "./riepilogoF24";

export type NotaPaghe = ReturnType<typeof leggiPrimaNota> & { formato?: "modello" };

type Campo = {
  chiave: string;
  voce: string;
  /** Vuoto = 0, salvo i campi obbligatori. */
  obbligatorio?: boolean;
  /** Il modello chiede il credito in positivo; nella prima nota è negativo. */
  credito?: boolean;
  /** Ammette il segno meno (arrotondamenti). */
  conSegno?: boolean;
};

export const SEZIONI_MODELLO: { titolo: string; campi: Campo[] }[] = [
  {
    titolo: "Retribuzioni e trattenute",
    campi: [
      { chiave: "contabilita.stipendi", voce: "Retribuzioni lorde (salari e stipendi)", obbligatorio: true },
      { chiave: "contabilita.competenze", voce: "Altre competenze" },
      { chiave: "contabilita.anticipi", voce: "di cui eccedenze / anticipi Cassa Edile" },
      { chiave: "contabilita.compensi", voce: "Compensi collaboratori e amministratori" },
      { chiave: "contabilita.inps", voce: "Contributi INPS a carico dei dipendenti" },
      { chiave: "contabilita.trattenute", voce: "Altre trattenute" },
      { chiave: "contabilita.erogazioni", voce: "Erogazioni per conto INPS" },
      { chiave: "contabilita.quotaCxx", voce: "Contributi INPS a carico dei collaboratori" },
      { chiave: "contabilita.quotaInail", voce: "INAIL a carico dei collaboratori" },
      { chiave: "netto", voce: "Netto in busta", obbligatorio: true },
    ],
  },
  {
    titolo: "Contributi",
    campi: [
      { chiave: "dettaglio.azienda", voce: "Contributi INPS a carico dell’azienda" },
      { chiave: "dettaglio.solidarieta", voce: "Contributo di solidarietà 10% INPS" },
      { chiave: "dettaglio.incentivi", voce: "Incentivi e altre somme a credito INPS" },
      { chiave: "dettaglio.cxx", voce: "Contributi INPS collaboratori a carico dell’azienda" },
      { chiave: "dettaglio.collaboratori", voce: "Totale trattenute collaboratori" },
      { chiave: "dettaglio.rettifica", voce: "Arrotondamento INPS (con il segno)", conSegno: true },
    ],
  },
  {
    titolo: "Cassa Edile",
    campi: [
      { chiave: "cassa", voce: "Totale da versare alla Cassa Edile" },
      { chiave: "cassaAzienda", voce: "Contributi Cassa Edile a carico dell’azienda" },
      { chiave: "cassaDipendenti", voce: "Contributi Cassa Edile a carico dei dipendenti" },
      { chiave: "accantonamento", voce: "Accantonamento Cassa Edile" },
    ],
  },
  {
    titolo: "Ratei e INAIL del mese (solo per il controllo)",
    campi: [
      { chiave: "ratei", voce: "Totale ratei del mese (TFR, ferie, mensilità)" },
      { chiave: "inail", voce: "Totale INAIL del mese" },
    ],
  },
  {
    titolo: "F24 del mese, per codice",
    campi: [
      { chiave: "F24.1001", voce: "Ritenute IRPEF dipendenti (1001)" },
      { chiave: "F24.1075", voce: "Ritenute collaboratori e amministratori (1075)" },
      { chiave: "F24.3802", voce: "Addizionale regionale (3802)" },
      { chiave: "F24.3847", voce: "Addizionale comunale, acconto (3847)" },
      { chiave: "F24.3848", voce: "Addizionale comunale, saldo (3848)" },
      { chiave: "F24.1701", voce: "Credito compensato 1701 (in positivo)", credito: true },
      { chiave: "F24.1704", voce: "Credito compensato 1704 (in positivo)", credito: true },
      { chiave: "F24.DM10", voce: "INPS dipendenti, DM10", obbligatorio: true },
      { chiave: "F24.CXX", voce: "INPS collaboratori, CXX (euro interi)" },
    ],
  },
];

const CAMPI = SEZIONI_MODELLO.flatMap((s) => s.campi);
/**
 * Un tributo del personale che il modello non elenca (730, arretrati, TFR): il consulente aggiunge una riga con
 * chiave «F24.» e il codice. L'importo va sempre in positivo: quali sono crediti lo dice il codice.
 */
function campoAggiunto(chiave: string): Campo | null {
  const codice = /^F24\.(\d{4})$/.exec(chiave)?.[1];
  return codice ? { chiave, voce: "Tributo " + codice, credito: CREDITI_ERARIO.has(codice) } : null;
}
const CASSA = ["cassa", "cassaAzienda", "cassaDipendenti", "accantonamento"];
const INTESTAZIONE = ["Chiave", "Voce del prospetto", "Importo", "Note"];
const TITOLO = "Prima nota paghe";
const periodo = (anno: number, mese: number) => String(mese).padStart(2, "0") + "/" + anno;

/** I codici F24 della nota che il modello non elenca. */
const campiAggiunti = (n: NotaPaghe): Campo[] =>
  Object.keys(n.attesi ?? {}).map((k) => "F24." + k).filter((k) => !CAMPI.some((c) => c.chiave === k))
    .map(campoAggiunto).filter((c): c is Campo => !!c);

/** Importi in centesimi della nota, per chiave del modello (per precompilare). */
function valoriDaNota(n: NotaPaghe): Record<string, number> {
  const v: Record<string, number> = {};
  for (const c of [...CAMPI, ...campiAggiunti(n)]) {
    const [a, b] = c.chiave.split(".");
    const x =
      a === "F24"
        ? n.attesi?.[b]
        : b
          ? (n as unknown as Record<string, Record<string, number> | null>)[a]?.[b]
          : (n as unknown as Record<string, number | null>)[a];
    if (x != null) v[c.chiave] = c.credito ? -x : x;
  }
  return v;
}

/** Il modello Excel del mese; con una prima nota già letta, precompilato con i suoi importi. */
export async function modelloPrimaNota(
  cf: string,
  anno: number,
  mese: number,
  nota?: NotaPaghe | null,
) {
  const { Workbook } = await import("exceljs");
  const libro = new Workbook();
  const foglio = libro.addWorksheet("Prima nota", {
    views: [{ state: "frozen", ySplit: 2 }],
  });
  foglio.addRow([TITOLO, periodo(anno, mese), "CF", cf.trim().toUpperCase()]);
  foglio.addRow(INTESTAZIONE);
  const valori = nota ? valoriDaNota(nota) : {};
  for (const s of SEZIONI_MODELLO) {
    foglio.addRow(["", s.titolo]).font = { bold: true };
    for (const c of s.campi)
      foglio.addRow([
        c.chiave,
        c.voce,
        valori[c.chiave] == null ? null : valori[c.chiave] / 100,
        c.obbligatorio ? "Obbligatorio" : "",
      ]);
  }
  // L'ultima sezione è quella dei codici F24: qui sotto si aggiungono gli altri tributi del personale.
  for (const c of nota ? campiAggiunti(nota) : []) foglio.addRow([c.chiave, c.voce, valori[c.chiave] / 100, ""]);
  foglio.addRow(["", "Altri tributi del personale: una riga per codice, con chiave F24.codice (esempio F24.4731) e importo in positivo"]).font = { italic: true };
  [24, 52, 16, 40].forEach((w, i) => (foglio.getColumn(i + 1).width = w));
  foglio.getRow(2).font = { bold: true };
  foglio.getColumn(3).numFmt = "#,##0.00";
  foglio.getColumn(4).numFmt = "@";
  return libro.xlsx.writeBuffer();
}

const errore = (testo: string) => new Error(testo);

/** «1.234,56», «1234,56», «1234.56», «-0,83» → centesimi. */
export function centesimi(valore: unknown, riga: number): number | null {
  if (valore == null || valore === "") return null;
  if (typeof valore === "number") {
    if (!Number.isFinite(valore)) throw errore("Riga " + riga + ": importo non valido.");
    return Math.round(valore * 100);
  }
  if (typeof valore !== "string") throw errore("Riga " + riga + ": scrivi l’importo come numero, senza formule.");
  const s = valore.trim().replace(/\s|€/g, "");
  if (!s) return null;
  const m = s.match(/^(-)?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/) ?? s.match(/^(-)?(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) throw errore("Riga " + riga + ": importo non leggibile «" + valore + "».");
  const n = Number(m[2].replaceAll(".", "")) * 100 + Number((m[3] ?? "0").padEnd(2, "0"));
  return m[1] ? -n : n;
}

/** Il file originale archiviato può essere il PDF, il modello Excel o la sua versione CSV: lo dicono i primi byte. */
export function tipoOriginale(b: Uint8Array): { tipo: string; estensione: string } {
  if (b[0] === 0x25 && b[1] === 0x50) return { tipo: "application/pdf", estensione: ".pdf" };
  if (b[0] === 0x50 && b[1] === 0x4b)
    return { tipo: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", estensione: ".xlsx" };
  return { tipo: "text/csv", estensione: ".csv" };
}

/** Celle di una riga CSV; fra virgolette il separatore è testo («1.234,56» in un CSV con la virgola). */
function celleCsv(riga: string, separatore: string): string[] {
  const celle = [""];
  let dentro = false;
  for (let i = 0; i < riga.length; i++) {
    const c = riga[i];
    if (c === '"') {
      if (dentro && riga[i + 1] === '"') celle[celle.length - 1] += riga[++i];
      else dentro = !dentro;
    } else if (c === separatore && !dentro) celle.push("");
    else celle[celle.length - 1] += c;
  }
  return celle.map((c) => c.trim());
}

type Riga = { n: number; celle: unknown[] };

async function righeDelFile(bytes: ArrayBuffer, nome: string): Promise<Riga[]> {
  const testa = new Uint8Array(bytes.slice(0, 4));
  if (testa[0] === 0x50 && testa[1] === 0x4b) {
    const { Workbook } = await import("exceljs");
    const libro = new Workbook();
    await libro.xlsx.load(bytes);
    const f = libro.worksheets[0];
    if (!f || libro.worksheets.length !== 1) throw errore("Usa il modello con un solo foglio.");
    const righe: Riga[] = [];
    f.eachRow({ includeEmpty: false }, (r, n) => {
      const celle = [1, 2, 3, 4].map((i) => {
        const v = r.getCell(i).value;
        if (v && typeof v === "object") {
          if ("formula" in v || "sharedFormula" in v) throw errore("Riga " + n + ": niente formule, solo valori.");
          if ("richText" in v) return (v.richText as { text: string }[]).map((t) => t.text).join("");
        }
        return v;
      });
      righe.push({ n, celle });
    });
    return righe;
  }
  if (!/\.csv$/i.test(nome)) throw errore("Carica il modello Excel (.xlsx) o la sua versione CSV.");
  const testo = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  const separatore = testo.split(/\r?\n/, 1)[0].includes(";") ? ";" : ",";
  return testo
    .split(/\r?\n/)
    .map((l, i) => ({ n: i + 1, celle: celleCsv(l, separatore) }))
    .filter((r) => r.celle.some((c) => c));
}

/** Legge il modello compilato e restituisce la prima nota nella forma che il server conosce. */
export async function leggiModelloPrimaNota(
  bytes: ArrayBuffer,
  nome: string,
  cf: string,
  anno: number,
  mese: number,
): Promise<NotaPaghe> {
  if (bytes.byteLength > 1048576) throw errore("Il modello supera 1 MB.");
  const righe = await righeDelFile(bytes, nome);
  const [prima, seconda] = righe;
  if (prima?.celle[0] !== TITOLO || INTESTAZIONE.some((v, i) => seconda?.celle[i] !== v))
    throw errore("Non è il modello della prima nota paghe: scaricalo da questa pagina e compila la colonna Importo.");
  if (String(prima.celle[1]).trim() !== periodo(anno, mese))
    throw errore("Il modello è del mese " + String(prima.celle[1]) + ", non di " + periodo(anno, mese) + ".");
  if (String(prima.celle[3] ?? "").trim().toUpperCase() !== cf.trim().toUpperCase())
    throw errore("Il modello è di un’altra azienda (codice fiscale diverso).");
  const valori: Record<string, number | null> = {};
  for (const r of righe.slice(2)) {
    const chiave = String(r.celle[0] ?? "").trim();
    if (!chiave) continue;
    const campo = CAMPI.find((c) => c.chiave === chiave) ?? campoAggiunto(chiave);
    if (!campo) throw errore("Riga " + r.n + ": chiave «" + chiave + "» sconosciuta. Non modificare la colonna Chiave.");
    if (Object.hasOwn(valori, chiave)) throw errore("Riga " + r.n + ": «" + campo.voce + "» ripetuta.");
    const v = centesimi(r.celle[2], r.n);
    if (v != null && v < 0 && !campo.conSegno)
      throw errore("Riga " + r.n + ": «" + campo.voce + "» va scritto senza segno meno.");
    valori[chiave] = v;
  }
  for (const c of CAMPI) {
    if (!Object.hasOwn(valori, c.chiave)) throw errore("Manca la riga «" + c.voce + "». Usa il modello senza togliere righe.");
    if (c.obbligatorio && !valori[c.chiave]) throw errore("Compila «" + c.voce + "».");
  }
  const z = (k: string) => valori[k] ?? 0;
  const attesi: Record<string, number> = {};
  for (const chiave of Object.keys(valori).filter((k) => k.startsWith("F24."))) {
    const c = CAMPI.find((x) => x.chiave === chiave) ?? campoAggiunto(chiave)!;
    if (valori[chiave]) attesi[chiave.slice(4)] = c.credito ? -z(chiave) : z(chiave);
  }
  // Il totale a debito, come sul prospetto: i rimborsi restano nei codici col segno meno.
  const ritenute = Object.entries(attesi)
    .filter(([k]) => !["1701", "1704", "DM10", "CXX"].includes(k))
    .reduce((a, [, v]) => a + Math.max(0, v), 0);
  const conCassa = CASSA.some((k) => valori[k] != null);
  const cassa = (k: string) => (conCassa ? z(k) : null);
  return {
    formato: "modello",
    anno,
    mese,
    attesi,
    contabilita: {
      stipendi: z("contabilita.stipendi"),
      competenze: z("contabilita.competenze"),
      anticipi: z("contabilita.anticipi"),
      compensi: z("contabilita.compensi"),
      inps: z("contabilita.inps"),
      trattenute: z("contabilita.trattenute"),
      erogazioni: z("contabilita.erogazioni"),
      quotaInail: z("contabilita.quotaInail"),
      quotaCxx: z("contabilita.quotaCxx"),
    },
    dettaglio: {
      azienda: z("dettaglio.azienda"),
      solidarieta: z("dettaglio.solidarieta"),
      incentivi: z("dettaglio.incentivi"),
      cxx: z("dettaglio.cxx"),
      collaboratori: z("dettaglio.collaboratori"),
      ritenute,
      rettifica: z("dettaglio.rettifica"),
    },
    cassa: cassa("cassa"),
    cassaAzienda: cassa("cassaAzienda"),
    cassaDipendenti: cassa("cassaDipendenti"),
    accantonamento: cassa("accantonamento"),
    netto: z("netto"),
    ratei: z("ratei"),
    inail: z("inail"),
  };
}

export type Quadratura = { nome: string; ok: boolean; atteso: number; trovato: number };

/**
 * Le stesse uguaglianze che il server controlla prima di accettare la prima nota (`private.paghe_voci`),
 * calcolate qui per dire subito QUALE non torna. Il server resta il giudice: questa è una guida.
 */
export function quadratureModello(n: NotaPaghe): Quadratura[] {
  const h = n.contabilita!;
  const d = n.dettaglio;
  const a = n.attesi;
  const q = (nome: string, atteso: number, trovato: number): Quadratura => ({ nome, ok: atteso === trovato, atteso, trovato });
  const cassaOk = (n.cassa ?? 0) === (n.cassaAzienda ?? 0) + (n.cassaDipendenti ?? 0) + (n.accantonamento ?? 0);
  // Il debito verso l'Erario è al netto dei rimborsi; l'imposta sul TFR (1712 e 1713) non è una voce del mese.
  const t = Object.entries(a).filter(([k]) => !["1701", "1704", "DM10", "CXX", "1712", "1713"].includes(k)).reduce((s, [, v]) => s + v, 0);
  // Le altre trattenute oltre l'accantonamento: fino a 5 € arrotondamento del netto, oltre un debito.
  const b = (n.accantonamento ?? 0) - h.trattenute;
  const arr = Math.abs(b) <= 500 ? b : 0;
  const altre = Math.abs(b) <= 500 ? 0 : b < 0 ? b : 0;
  const voci = [
    h.stipendi, d.azienda ?? 0, h.compensi, d.cxx, h.competenze, n.cassaAzienda ?? 0, d.solidarieta, -d.incentivi,
    -(a["1704"] ?? 0), -(a["1701"] ?? 0), -t, -(a.DM10 ?? 0), -d.collaboratori, -(n.cassa ?? 0), -n.netto,
    d.rettifica, arr, altre,
  ];
  return [
    q("DM10 = contributi azienda + solidarietà + INPS dipendenti − erogazioni − incentivi + arrotondamento",
      a.DM10 ?? 0, (d.azienda ?? 0) + d.solidarieta + h.inps - h.erogazioni - d.incentivi + d.rettifica),
    q("Trattenute collaboratori = CXX azienda + quota collaboratori + INAIL collaboratori",
      d.collaboratori, d.cxx + h.quotaCxx + h.quotaInail),
    q("CXX dell’F24 = contributi collaboratori arrotondati all’euro",
      a.CXX ?? 0, Math.round((d.cxx + h.quotaCxx) / 100) * 100),
    q("Cassa Edile = azienda + dipendenti + accantonamento",
      n.cassa ?? 0, cassaOk ? (n.cassa ?? 0) : (n.cassaAzienda ?? 0) + (n.cassaDipendenti ?? 0) + (n.accantonamento ?? 0)),
    q("Altre trattenute non inferiori all’accantonamento di oltre 5 €", 0, b > 500 ? b : 0),
    q("Dare = Avere", 0, voci.reduce((s, v) => s + v, 0)),
  ];
}
