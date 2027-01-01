/**
 * Leggere un documento della distinta: Excel, CSV, PDF o foto (12/12/2026).
 *
 * Prima viveva dentro `DistintaDocumentiArea`, ma il PDF della banca è il primo
 * passo di chi chiude una distinta, e si carica anche dall'elenco degli addebiti
 * (`DistinteAddebitiCard`), prima di sapere a quale addebito appartiene: è la
 * somma dei suoi effetti a dirlo. Quindi la lettura sta qui, in un posto solo.
 *
 * Chi legge cosa, nell'ordine della regola «prima il testo, poi la vista»:
 *   · Excel e CSV li legge il browser, senza AI e senza spedire niente;
 *   · i PDF e le foto passano da `distinta-leggi-documento`, che usa il testo
 *     dentro il PDF se c'è, e la visione solo sulle scansioni.
 * L'aritmetica non la fa mai l'AI: si trascrive una tabella, i conti sono SQL.
 */
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import {
  grigliaDaCsv, leggiEffettiDaGriglia, type EffettoLetto, type GrigliaDocumento,
} from "@/lib/finance/distintaRibaTabella";

export const MAX_FILE = 18 * 1024 * 1024;

type Traduci = (chiave: string, parametri?: Record<string, string>) => string;

export async function impronta(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Base64 a blocchi. Un byte per volta con `reduce` e la concatenazione di
 * stringhe, su un PDF da qualche megabyte, blocca la pagina per minuti: è
 * quadratico. 32 KB per volta è lineare e non supera il limite di argomenti di
 * `String.fromCharCode`.
 */
export function base64Da(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const pezzi: string[] = [];
  const PASSO = 32 * 1024;
  for (let i = 0; i < bytes.length; i += PASSO) {
    pezzi.push(String.fromCharCode(...bytes.subarray(i, i + PASSO)));
  }
  return btoa(pezzi.join(""));
}

/** Che documento è, dal nome del file: un insoluto si legge al contrario. */
export function genereDalNome(nome: string): "distinta" | "contabile" | "insoluto" {
  const n = nome.toLowerCase();
  if (n.includes("insolut")) return "insoluto";
  if (n.includes("contabil")) return "contabile";
  return "distinta";
}

async function grigliaDaExcel(file: File): Promise<GrigliaDocumento> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const griglia: GrigliaDocumento = [];
  ws.eachRow({ includeEmpty: true }, (row, rn) => {
    const r: GrigliaDocumento[number] = [];
    row.eachCell({ includeEmpty: true }, (c, ci) => {
      const v = c.value;
      if (v && typeof v === "object") {
        const o = v as { result?: unknown; richText?: Array<{ text: string }> };
        if (o.result !== undefined) r[ci - 1] = o.result as string | number;
        else if (o.richText) r[ci - 1] = o.richText.map((t) => t.text).join("");
        else if (v instanceof Date) r[ci - 1] = v;
        else r[ci - 1] = null;
      } else r[ci - 1] = v as string | number | boolean | null;
    });
    griglia[rn - 1] = r;
  });
  for (let i = 0; i < griglia.length; i++) if (!griglia[i]) griglia[i] = [];
  return griglia;
}


export type ViaLettura = "excel" | "csv" | "pdf_testo" | "pdf_visione";

export interface LetturaDocumento {
  effetti: EffettoLetto[];
  via: ViaLettura;
  avviso: string | null;
}

/**
 * Gli effetti scritti in un file. `movimentoId` è facoltativo: dal riquadro degli
 * addebiti non si sa ancora di quale si tratta.
 */
export async function leggiEffettiDaFile(
  file: File, companyId: string, movimentoId: string | null, t: Traduci, verso: "credit" | "debit" = "debit",
): Promise<LetturaDocumento> {
  if (file.size > MAX_FILE) throw new Error(t("Il file supera i 18 MB."));
  const basso = file.name.toLowerCase();

  if (basso.endsWith(".xlsx") || basso.endsWith(".xlsm") || basso.endsWith(".xls")) {
    const lettura = leggiEffettiDaGriglia(await grigliaDaExcel(file), verso === "credit");
    if (lettura.motivo) throw new Error(lettura.motivo);
    return {
      effetti: lettura.effetti, via: "excel",
      avviso: lettura.scartate > 0 ? t("{n} righe senza importo non sono state lette.", { n: String(lettura.scartate) }) : null,
    };
  }
  if (basso.endsWith(".csv") || basso.endsWith(".txt") || basso.endsWith(".tsv")) {
    const lettura = leggiEffettiDaGriglia(grigliaDaCsv(await file.text()), verso === "credit");
    if (lettura.motivo) throw new Error(lettura.motivo);
    return { effetti: lettura.effetti, via: "csv", avviso: lettura.scartate > 0 ? t("{n} righe senza importo non sono state lette.", { n: String(lettura.scartate) }) : null };
  }
  // PDF e immagini: prima il testo dentro il PDF, la visione solo se è una
  // scansione. Decide la funzione edge, e lo dice.
  const b64 = base64Da(await file.arrayBuffer());
  const { data, error } = await supabase.functions.invoke("distinta-leggi-documento", {
    body: {
      company_id: companyId,
      movimento_id: movimentoId,
      verso,
      file_name: file.name,
      mime_type: file.type || "application/pdf",
      document_base64: b64,
    },
  });
  if (error) throw new Error(await edgeErrorMessage(error, t("Lettura del documento non riuscita")));
  if (data?.error) throw new Error(String(data.error));
  const effetti = (data?.effetti ?? []) as EffettoLetto[];
  if (!effetti.length) throw new Error(t("Nel documento non ho trovato nessun effetto con un importo."));
  return { effetti, via: data?.via === "visione" ? "pdf_visione" : "pdf_testo", avviso: null };
}
