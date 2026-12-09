/**
 * L'Excel dei rapportini di una commessa: una riga per rapportino.
 *
 * Fino al 08/12/2026 le colonne erano cinque fisse (Data, Autore, Stato, Ore, Descrizione)
 * più una per ogni campo proprio, senza che si potesse scegliere. Dal Lotto 6 si scelgono:
 * `colonneEsportabili` dice cosa c'è, `righeEsportazione(rapportini, scelta)` ne prende quelle
 * chieste nell'ordine chiesto. **Senza scelta esce esattamente il foglio di prima**: la terza
 * invariante del piano dice che chi non decide niente lavora come oggi.
 *
 * I campi di fase restano una colonna per campo E per fase, com'erano: un foglio si legge in
 * verticale, e là la colonna vuota non dà fastidio come in un elenco (nell'elenco un campo di
 * fase è una colonna sola, vedi `campiElenco.ts`).
 *
 * `destinatario: "committente"` tiene solo i campi con `stampa = "cliente"`: la seconda
 * invariante del piano vale anche su un foglio di calcolo, che è il modo più facile di far
 * uscire dal gestionale un campo che non doveva uscire.
 *
 * Secondo foglio «Materiali» (08/12/2026, Lotto 4): una riga per materiale dichiarato, con la fase, la
 * provenienza e i campi propri che l'azienda chiede sulla riga di materiale (`livello: "riga_materiale"`).
 * C'è solo se c'è un materiale, e obbedisce allo stesso `destinatario`: al committente escono solo i campi
 * di riga con `stampa = "cliente"`. Senza quel filtro l'unione dei due lotti avrebbe aperto, sul secondo
 * foglio, la falla che il primo chiude.
 */
import { neutralizeCsvFormula } from "@/lib/csvExport";
import { chiaveValore, leggiValori, sorgenteDellaRiga, valoreInTesto, type Stampa } from "../../../supabase/functions/_shared/moduliCantiere";
import { orePersoneRapportino } from "@/lib/campo/orePersone";

export interface RigaRapportino {
  data_lavoro: string;
  stato?: string | null;
  ore_lavorate?: number | null;
  ore_straordinario?: number | null;
  presenze?: unknown;
  descrizione_lavori?: string | null;
  note?: string | null;
  percentuale_avanzamento?: number | string | null;
  foto_urls?: unknown;
  autore?: { first_name?: string | null; last_name?: string | null } | null;
  campi_extra?: unknown;
  materiali_usati?: unknown;
  fasi_lavorate?: unknown;
}
type Cella = string | number;

const STATI: Record<string, string> = { inviato: "Da approvare", approvato: "Approvato", rifiutato: "Rimandato indietro", bozza: "Bozza" };
const dataIt = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso);
const testo = (v: string | null | undefined) => neutralizeCsvFormula(v ?? "");

/** Una colonna del foglio. `campo` c'è solo sulle colonne dei campi propri. */
export interface ColonnaEsportabile {
  chiave: string;
  etichetta: string;
  /** Vero sulle colonne dei campi propri dell'azienda. */
  campo?: boolean;
  /** Dei campi propri: dove può finire il valore. */
  stampa?: Stampa;
  /** La larghezza suggerita nel foglio. */
  larga?: boolean;
}

/** Le colonne che non vengono dai campi propri; `di_serie` sono le cinque di sempre. */
const FISSE: Array<ColonnaEsportabile & { di_serie?: boolean; valore: (r: RigaRapportino) => Cella }> = [
  { chiave: "data", etichetta: "Data", di_serie: true, valore: (r) => dataIt(r.data_lavoro) },
  { chiave: "autore", etichetta: "Autore", di_serie: true, valore: (r) => testo([r.autore?.first_name, r.autore?.last_name].filter(Boolean).join(" ")) },
  { chiave: "stato", etichetta: "Stato", di_serie: true, valore: (r) => STATI[r.stato ?? ""] ?? "" },
  { chiave: "ore", etichetta: "Ore", di_serie: true, valore: (r) => (r.stato === "rifiutato" ? 0 : orePersoneRapportino(r)) },
  { chiave: "descrizione", etichetta: "Descrizione", di_serie: true, larga: true, valore: (r) => testo(r.descrizione_lavori) },
  { chiave: "straordinario", etichetta: "Straordinario", valore: (r) => Number(r.ore_straordinario ?? 0) || 0 },
  { chiave: "avanzamento", etichetta: "Avanzamento %", valore: (r) => (r.percentuale_avanzamento == null ? "" : Number(r.percentuale_avanzamento) || 0) },
  { chiave: "allegati", etichetta: "Foto", valore: (r) => (Array.isArray(r.foto_urls) ? r.foto_urls.length : 0) },
  { chiave: "note", etichetta: "Note", larga: true, valore: (r) => testo(r.note) },
];

export const CHIAVI_DI_SERIE: string[] = FISSE.filter((c) => c.di_serie).map((c) => c.chiave);

/** La chiave di una colonna di campo proprio: `campo:<chiave>` o `campo:<chiave>@<fase>`. */
const chiaveColonnaCampo = (chiave: string, phaseId?: string) => `campo:${chiaveValore(chiave, phaseId)}`;

/**
 * Tutto ciò che si può esportare da questi rapportini: le colonne fisse, poi una colonna per
 * ogni campo proprio e fase trovata nei documenti, col nome più recente (l'elenco arriva dal
 * più recente al più vecchio).
 */
export function colonneEsportabili(rapportini: readonly RigaRapportino[]): ColonnaEsportabile[] {
  const campi = new Map<string, ColonnaEsportabile>();
  for (const r of rapportini) {
    for (const v of leggiValori(r.campi_extra)) {
      const chiave = chiaveColonnaCampo(v.chiave, v.phase_id);
      if (campi.has(chiave)) continue;
      campi.set(chiave, {
        chiave,
        etichetta: testo(`${v.etichetta}${v.fase_nome ? ` (${v.fase_nome})` : v.unita ? ` (${v.unita})` : ""}`),
        campo: true,
        stampa: v.stampa,
      });
    }
  }
  return [...FISSE.map(({ valore: _valore, di_serie: _diSerie, ...resto }) => resto), ...campi.values()];
}

/** Le colonne di serie: le cinque di sempre più ogni campo proprio, nell'ordine di sempre. */
export function sceltaDiSerie(rapportini: readonly RigaRapportino[]): string[] {
  return [...CHIAVI_DI_SERIE, ...colonneEsportabili(rapportini).filter((c) => c.campo).map((c) => c.chiave)];
}

export interface SceltaEsportazione {
  /** Le chiavi da esportare, nell'ordine voluto. Senza, esce il foglio di sempre. */
  colonne?: readonly string[];
  /** «committente»: escono solo i campi propri con `stampa = "cliente"`. */
  destinatario?: "noi" | "committente";
}

export function righeEsportazione(
  rapportini: RigaRapportino[],
  scelta: SceltaEsportazione = {},
): { colonne: string[]; righe: Cella[][]; larghe: Set<number> } {
  const disponibili = colonneEsportabili(rapportini);
  const perChiave = new Map(disponibili.map((c) => [c.chiave, c]));
  const fisse = new Map(FISSE.map((c) => [c.chiave, c]));
  const chieste = scelta.colonne ?? sceltaDiSerie(rapportini);

  const usate = chieste
    .map((k) => perChiave.get(k))
    .filter((c): c is ColonnaEsportabile => !!c)
    // Al committente va solo ciò che il modulo manda al cliente: `mai` e `interno` restano dentro.
    .filter((c) => scelta.destinatario !== "committente" || !c.campo || c.stampa === "cliente");

  const righe = rapportini.map((r) => {
    const valori = new Map(leggiValori(r.campi_extra).map((v) => [chiaveColonnaCampo(v.chiave, v.phase_id), v]));
    return usate.map((c): Cella => {
      if (!c.campo) return fisse.get(c.chiave)!.valore(r);
      const v = valori.get(c.chiave);
      if (!v) return "";
      return typeof v.valore === "number" ? v.valore : testo(valoreInTesto(v));
    });
  });

  return {
    colonne: usate.map((c) => c.etichetta),
    righe,
    larghe: new Set(usate.map((c, i) => (c.larga ? i : -1)).filter((i) => i >= 0)),
  };
}

const PROVENIENZA: Record<string, string> = { computo: "Articolo della commessa", magazzino: "Dal magazzino", libero: "Dichiarato" };

interface RigaMateriale { nome?: unknown; quantita?: unknown; unita?: unknown; fase_id?: unknown; order_item_id?: unknown; stock_item_id?: unknown; campi?: unknown }
const righe = (v: unknown): RigaMateriale[] => (Array.isArray(v) ? v.filter((x): x is RigaMateriale => !!x && typeof x === "object") : []);

/** Il foglio «Materiali»: una riga per materiale, con i campi propri della riga in colonna. */
export function righeMaterialiEsportazione(
  rapportini: RigaRapportino[],
  scelta: SceltaEsportazione = {},
): { colonne: string[]; righe: Cella[][] } {
  // Al committente esce solo ciò che il modulo manda al cliente, come sul primo foglio: un campo di riga
  // con `stampa` «mai» o «interno» non deve uscire dal gestionale solo perché vive dentro un materiale.
  const soloCliente = scelta.destinatario === "committente";
  const esceFuori = (v: { stampa?: Stampa }) => !soloCliente || v.stampa === "cliente";
  // Una colonna per ogni campo che compare, col nome più recente: l'elenco arriva dal più recente al più vecchio.
  const colonneCampi = new Map<string, string>();
  for (const r of rapportini) {
    for (const m of righe(r.materiali_usati)) {
      for (const v of leggiValori(m.campi)) {
        if (!esceFuori(v)) continue;
        if (!colonneCampi.has(v.chiave)) colonneCampi.set(v.chiave, testo(`${v.etichetta}${v.unita ? ` (${v.unita})` : ""}`));
      }
    }
  }
  const chiavi = [...colonneCampi.keys()];
  const corpo: Cella[][] = [];
  for (const r of rapportini) {
    // Il nome della fase com'era al momento del rapportino: sta dentro `fasi_lavorate`.
    const nomiFasi = new Map<string, string>();
    for (const f of Array.isArray(r.fasi_lavorate) ? r.fasi_lavorate as Array<Record<string, unknown>> : []) {
      if (typeof f.phase_id === "string" && f.phase_id) nomiFasi.set(f.phase_id, typeof f.nome === "string" ? f.nome : "");
    }
    for (const m of righe(r.materiali_usati)) {
      const valori = new Map(leggiValori(m.campi).map(v => [v.chiave, v]));
      const fase = typeof m.fase_id === "string" ? m.fase_id : "";
      corpo.push([
        dataIt(r.data_lavoro),
        testo(typeof m.nome === "string" ? m.nome : ""),
        Number.isFinite(Number(m.quantita)) ? Number(m.quantita) : "",
        testo(typeof m.unita === "string" ? m.unita : ""),
        testo(fase ? nomiFasi.get(fase) || fase : ""),
        PROVENIENZA[sorgenteDellaRiga({
          stock_item_id: typeof m.stock_item_id === "string" ? m.stock_item_id : null,
          order_item_id: typeof m.order_item_id === "string" ? m.order_item_id : null,
        })],
        ...chiavi.map((k): Cella => {
          const v = valori.get(k);
          if (!v) return "";
          return typeof v.valore === "number" ? v.valore : testo(valoreInTesto(v));
        }),
      ]);
    }
  }
  return { colonne: ["Data", "Materiale", "Quantità", "Unità", "Fase", "Provenienza", ...colonneCampi.values()], righe: corpo };
}

export async function esportaRapportini(
  rapportini: RigaRapportino[],
  nomeFile: string,
  scelta: SceltaEsportazione = {},
): Promise<void> {
  const { colonne, righe, larghe } = righeEsportazione(rapportini, scelta);
  const ExcelJS = (await import("exceljs")).default;
  const libro = new ExcelJS.Workbook();
  const foglio = libro.addWorksheet("Rapportini");
  foglio.addRow(colonne).font = { bold: true };
  righe.forEach((r) => foglio.addRow(r));
  colonne.forEach((c, i) => { foglio.getColumn(i + 1).width = larghe.has(i) ? 60 : Math.max(12, Math.min(30, c.length + 2)); });
  const materiali = righeMaterialiEsportazione(rapportini, scelta);
  if (materiali.righe.length > 0) {
    const secondo = libro.addWorksheet("Materiali");
    secondo.addRow(materiali.colonne).font = { bold: true };
    materiali.righe.forEach((r) => secondo.addRow(r));
    materiali.colonne.forEach((c, i) => { secondo.getColumn(i + 1).width = c === "Materiale" ? 40 : Math.max(12, Math.min(30, c.length + 2)); });
  }
  const buffer = await libro.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nomeFile;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
