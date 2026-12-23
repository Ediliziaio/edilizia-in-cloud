/**
 * L'«Excel leggibile»: un foglio per elenco, colonne in italiano, nomi al posto
 * dei codici, date e importi veri (si ordinano e si sommano), niente colonne
 * vuote. Il primo foglio, «Leggimi», dice cosa c'è e cosa no.
 */
import { supabase } from "@/integrations/supabase/client";
import { neutralizeXlsxCell } from "@/lib/csvExport";
import { COLONNE_LEGGIBILI, RIFERIMENTI, voceLeggibile, type ColonnaLeggibile } from "./colonneEsportazione";

type Riga = Record<string, unknown>;
type Cella = string | number | Date | null;

export interface FoglioLeggibile {
  nome: string;
  titoli: string[];
  tipi: ColonnaLeggibile["tipo"][];
  righe: Cella[][];
  /** Testi più lunghi di quanto una cella Excel possa tenere. */
  accorciati: number;
}

/** Il limite di Excel: oltre, il file si apre come «danneggiato». */
const MAX_CELLA = 32_767;
const ID_PER_RICHIESTA = 100;
const RICHIESTE_INSIEME = 4;
export const NOME_NON_TROVATO = "(non disponibile)";

/** tabella → id → nome. */
export type Nomi = Map<string, Map<string, string>>;

/**
 * Aggiunge a `nomi` quelli degli id citati dalle righe e non ancora letti.
 * Restituisce le tabelle dei nomi che non si sono potute leggere.
 */
export async function risolviNomi(tabella: string, righe: Riga[], companyId: string, nomi: Nomi): Promise<string[]> {
  const daLeggere: Array<{ tabella: string; ids: string[] }> = [];
  for (const rif of new Set(COLONNE_LEGGIBILI[tabella].flatMap((c) => (c.rif ? [c.rif] : [])))) {
    const noti = nomi.get(rif) ?? new Map<string, string>();
    nomi.set(rif, noti);
    const ids = new Set<string>();
    for (const c of COLONNE_LEGGIBILI[tabella]) {
      if (c.rif !== rif) continue;
      for (const r of righe) {
        const id = r[c.da];
        if (typeof id === "string" && !noti.has(id)) ids.add(id);
      }
    }
    const elenco = [...ids];
    for (let i = 0; i < elenco.length; i += ID_PER_RICHIESTA) daLeggere.push({ tabella: rif, ids: elenco.slice(i, i + ID_PER_RICHIESTA) });
  }
  const mancate = new Set<string>();
  const leggi = async () => {
    for (let pezzo = daLeggere.shift(); pezzo; pezzo = daLeggere.shift()) {
      const { colonne, nome } = RIFERIMENTI[pezzo.tabella];
      const { data, error } = await supabase
        .from(pezzo.tabella as never)
        .select(colonne)
        .eq("company_id", companyId)
        .in("id", pezzo.ids);
      if (error) { mancate.add(pezzo.tabella); continue; }
      const noti = nomi.get(pezzo.tabella)!;
      for (const r of (data ?? []) as unknown as Riga[]) {
        const n = nome(r);
        if (n) noti.set(String(r.id), n);
      }
    }
  };
  await Promise.all(Array.from({ length: RICHIESTE_INSIEME }, leggi));
  return [...mancate];
}

function istante(valore: unknown): Date | string {
  const d = new Date(String(valore));
  if (Number.isNaN(d.getTime())) return String(valore);
  // ExcelJS scrive l'ora UTC: si passa l'ora dell'orologio di chi scarica.
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()));
}

function giorno(valore: unknown): Date | string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(valore));
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : String(valore);
}

export function cellaLeggibile(c: ColonnaLeggibile, riga: Riga, nomi: Nomi): Cella {
  const grezzo = c.leggi ? c.leggi(riga[c.da]) : riga[c.da];
  if (grezzo === null || grezzo === undefined || grezzo === "") return null;
  if (c.rif) return nomi.get(c.rif)?.get(String(grezzo)) ?? NOME_NON_TROVATO;
  switch (c.tipo) {
    case "euro":
    case "numero": {
      const n = Number(grezzo);
      return Number.isFinite(n) ? n : String(grezzo);
    }
    case "data": return giorno(grezzo);
    case "dataora": return istante(grezzo);
    case "siNo": return grezzo ? "Sì" : "No";
    case "voce": return voceLeggibile(grezzo);
    default:
      if (Array.isArray(grezzo)) return grezzo.map(String).join(", ") || null;
      return typeof grezzo === "object" ? JSON.stringify(grezzo) : String(grezzo);
  }
}

/** Le righe di un elenco pronte per il foglio, senza le colonne tutte vuote. */
export function foglioLeggibile(nome: string, tabella: string, righe: Riga[], nomi: Nomi): FoglioLeggibile {
  const colonne = COLONNE_LEGGIBILI[tabella];
  let accorciati = 0;
  const tutte = righe.map((r) => colonne.map((c) => {
    const v = neutralizeXlsxCell(cellaLeggibile(c, r, nomi));
    if (typeof v === "string" && v.length > MAX_CELLA) {
      accorciati += 1;
      return v.slice(0, MAX_CELLA);
    }
    return v;
  }));
  const piene = colonne.map((_, i) => i).filter((i) => tutte.some((r) => r[i] !== null));
  return {
    nome,
    titoli: piene.map((i) => colonne[i].titolo),
    tipi: piene.map((i) => colonne[i].tipo),
    righe: tutte.map((r) => piene.map((i) => r[i])),
    accorciati,
  };
}

const FORMATI: Partial<Record<ColonnaLeggibile["tipo"], string>> = {
  euro: '#,##0.00 "€"',
  data: "dd/mm/yyyy",
  dataora: "dd/mm/yyyy hh:mm",
};

/** Excel accetta 31 caratteri e non vuole : \ / ? * [ ] */
export function nomeFoglio(etichetta: string): string {
  return etichetta.replace(/\s*\(.*\)$/, "").replace(/[:\\/?*[\]]/g, " ").slice(0, 31).trim();
}

export async function creaExcel(leggimi: string, fogli: FoglioLeggibile[]): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const libro = new ExcelJS.Workbook();
  const primo = libro.addWorksheet("Leggimi");
  primo.getColumn(1).width = 110;
  for (const riga of leggimi.split("\n")) {
    // Le voci dell'elenco iniziano con «- »: l'apice anti-formula qui si vedrebbe.
    primo.addRow([riga.replace(/^- /, "• ")]).getCell(1).alignment = { wrapText: true, vertical: "top" };
  }
  primo.getRow(1).font = { bold: true, size: 14 };

  for (const f of fogli) {
    if (f.righe.length === 0) continue;
    const foglio = libro.addWorksheet(f.nome, { views: [{ state: "frozen", ySplit: 1 }] });
    f.titoli.forEach((titolo, i) => {
      const colonna = foglio.getColumn(i + 1);
      const lungo = f.righe.slice(0, 200).reduce((m, r) => (typeof r[i] === "string" ? Math.max(m, (r[i] as string).length) : m), titolo.length);
      colonna.width = Math.max(12, Math.min(48, lungo + 2));
      const formato = FORMATI[f.tipi[i]];
      if (formato) colonna.numFmt = formato;
    });
    const testata = foglio.addRow(f.titoli);
    testata.font = { bold: true };
    testata.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EDF3" } };
    for (const r of f.righe) foglio.addRow(r);
    foglio.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: f.titoli.length } };
  }
  const buffer = await libro.xlsx.writeBuffer();
  return new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
