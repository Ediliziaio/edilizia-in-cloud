/**
 * Sprint C — Catalogo Esteso
 * Parser per file Excel/CSV in fase di import listini.
 *
 * Espone:
 *  - parseListinoFile(file, {objectType, customFields}): Promise<ParsedRow[]>
 *  - normalizeRow: mappa header → keys fisse o cf:<id>
 *  - validateRow: ritorna errori di validazione
 *  - computeFuzzyCategoryMatches: Levenshtein fuzzy match per matching categorie
 */
import Papa from "papaparse";
import type { CompanyCustomFieldDef, CatalogObjectType } from "@/hooks/useCompanyCustomFields";
import { FIXED_COLUMNS } from "./listinoTemplate";
import { normalizeDecimalSeparators } from "@/lib/parseDecimalIT";

export interface ParsedRow {
  rowIndex: number;
  raw: Record<string, string>;
  normalized: Record<string, unknown>;
  customFieldValues: Record<string, unknown>;
  errors: string[];
  warnings: string[];
}

export interface ParseOpts {
  objectType: CatalogObjectType;
  customFields?: CompanyCustomFieldDef[];
}

/** Distanza di Levenshtein fra 2 stringhe (ratio 0..1). */
export function levenshteinRatio(a: string, b: string): number {
  const s = (a ?? "").toLowerCase().trim();
  const t = (b ?? "").toLowerCase().trim();
  if (!s && !t) return 1;
  if (!s || !t) return 0;
  const m = s.length;
  const n = t.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  const dist = dp[m][n];
  const maxLen = Math.max(m, n);
  return maxLen === 0 ? 1 : 1 - dist / maxLen;
}

/** Ritorna le top-3 corrispondenze fuzzy (>= threshold) su una lista. */
export function computeFuzzyCategoryMatches(
  input: string,
  candidates: string[],
  threshold = 0.6,
  topN = 3,
): { value: string; score: number }[] {
  return candidates
    .map((c) => ({ value: c, score: levenshteinRatio(input, c) }))
    .filter((x) => x.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, topN);
}

/** Normalizza header stringa → lookup key case-insensitive, spazi → _. */
function headerKey(h: string): string {
  return (h ?? "").toLowerCase().trim().replace(/\s*\*\s*$/, "").replace(/\s*\(.+?\)\s*$/, "").replace(/\s+/g, "_");
}

/** Costruisce la mappa header → (type=fixed|cf, key|id). */
function buildHeaderMap(
  headers: string[],
  opts: ParseOpts,
): Map<number, { kind: "fixed" | "cf"; key: string; def?: CompanyCustomFieldDef; fixedDef?: { key: string; label: string; required?: boolean } }> {
  const { objectType, customFields = [] } = opts;
  const fixed = FIXED_COLUMNS[objectType];
  const m = new Map<number, { kind: "fixed" | "cf"; key: string; def?: CompanyCustomFieldDef; fixedDef?: { key: string; label: string; required?: boolean } }>();
  headers.forEach((h, idx) => {
    const hk = headerKey(h);
    const fx = fixed.find((c) => headerKey(c.label) === hk || c.key === hk);
    if (fx) {
      m.set(idx, { kind: "fixed", key: fx.key, fixedDef: fx });
      return;
    }
    const cf = customFields.find((f) => headerKey(f.name) === hk);
    if (cf) {
      m.set(idx, { kind: "cf", key: cf.id, def: cf });
    }
  });
  return m;
}

/**
 * Parse numerico per import listini (prezzi in formato italiano).
 * Il vecchio `Number(v.replace(",", "."))` interpretava "1.234" come
 * 1,234 € invece di 1.234 € (errore ×1000 silenzioso) e "1.234,56"
 * come NaN. Qui il punto seguito da gruppi di 3 cifre è separatore
 * delle migliaia (convenzione dei listini IT: i decimali usano la
 * virgola). Ritorna NaN per valori non numerici.
 *
 * 2026-07-25: la normalizzazione dei separatori è condivisa con
 * `parseDecimalIT` (campi a mano del gestionale) — erano due copie
 * divergenti e la stessa cifra valeva 1.5 se digitata e 1500 se
 * importata. Qui resta solo il contratto specifico dell'import:
 * `Number` (severo, "12,34,56" → NaN) e NaN sui non numerici, perché
 * in un import l'errore va MOSTRATO, non assorbito in uno 0.
 */
export function parseListinoNumber(vRaw: string): number {
  let s = (vRaw ?? "").trim().replace(/[\s€$£]|EUR/gi, "");
  if (!s) return NaN;
  const negative = s.startsWith("-");
  if (negative) s = s.slice(1);
  s = normalizeDecimalSeparators(s);
  const n = Number(s);
  return Number.isFinite(n) ? (negative ? -n : n) : NaN;
}

/** Converte un valore stringa al tipo di un custom field. */
function coerceCfValue(raw: string, def: CompanyCustomFieldDef): { value: unknown; error?: string } {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return { value: null };
  switch (def.field_type) {
    case "number": {
      const n = parseListinoNumber(trimmed);
      if (!Number.isFinite(n)) return { value: trimmed, error: `"${def.name}": valore non numerico` };
      return { value: n };
    }
    case "date": {
      // Accetta AAAA-MM-GG
      if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        return { value: trimmed, error: `"${def.name}": data deve essere AAAA-MM-GG` };
      }
      return { value: trimmed };
    }
    case "select": {
      if (def.options && def.options.length && !def.options.includes(trimmed)) {
        return { value: trimmed, error: `"${def.name}": valore "${trimmed}" non ammesso` };
      }
      return { value: trimmed };
    }
    default:
      return { value: trimmed };
  }
}

/** Converte una row raw in row normalizzata+validata. */
function buildRow(
  rowIdx: number,
  headers: string[],
  values: string[],
  hmap: ReturnType<typeof buildHeaderMap>,
  opts: ParseOpts,
): ParsedRow {
  const raw: Record<string, string> = {};
  const normalized: Record<string, unknown> = {};
  const customFieldValues: Record<string, unknown> = {};
  const errors: string[] = [];
  const warnings: string[] = [];
  const fixed = FIXED_COLUMNS[opts.objectType];

  headers.forEach((h, i) => {
    raw[h] = (values[i] ?? "").toString();
  });

  hmap.forEach((mapping, idx) => {
    const vRaw = (values[idx] ?? "").toString().trim();
    if (mapping.kind === "fixed") {
      if (!vRaw && mapping.fixedDef?.required) {
        errors.push(`Campo obbligatorio mancante: "${mapping.fixedDef.label}"`);
      }
      // Number coercion per campi noti
      const numberFields = new Set([
        "base_price",
        "list_price",
        "cost",
        "margin_pct",
        "vat_rate",
        "costo_orario",
        "prezzo_orario",
        "margine_pct",
        "ore_giornaliere",
        "default_margin_pct",
        "default_markup_pct",
      ]);
      if (numberFields.has(mapping.key) && vRaw) {
        const n = parseListinoNumber(mapping.key === "vat_rate" || mapping.key === "margin_pct" ? vRaw.replace(/%\s*$/, "") : vRaw);
        if (!Number.isFinite(n)) {
          errors.push(`"${mapping.fixedDef?.label}": valore non numerico ("${vRaw}")`);
          normalized[mapping.key] = vRaw;
        } else {
          normalized[mapping.key] = n;
        }
      } else {
        normalized[mapping.key] = vRaw || null;
      }
    } else if (mapping.kind === "cf" && mapping.def) {
      const { value, error } = coerceCfValue(vRaw, mapping.def);
      if (error) warnings.push(error);
      if (value !== null && value !== undefined && value !== "") {
        customFieldValues[mapping.def.id] = value;
      }
    }
  });

  // Assicura che tutte le colonne fisse required siano presenti come chiavi anche se mancanti
  fixed.forEach((c) => {
    if (!(c.key in normalized)) normalized[c.key] = null;
  });
  // Compatibilità con i listini prodotti già distribuiti: «Descrizione» era
  // il nome dell'articolo. Non scartare quel file passando al Listino visibile.
  if (opts.objectType === 'family' && !headers.some(h => ['nome_famiglia', 'name'].includes(headerKey(h)))) {
    normalized.name = normalized.description;
    // Nel vecchio file questo è il nome, non una nuova descrizione estesa:
    // non deve sovrascrivere i testi già curati nel Listino.
    normalized.description = null;
    if (!normalized.name) errors.push('Campo obbligatorio mancante: "Descrizione / Nome Famiglia"');
  }

  return {
    rowIndex: rowIdx,
    raw,
    normalized,
    customFieldValues,
    errors,
    warnings,
  };
}

/**
 * M-H (audit): colonne fisse OBBLIGATORIE assenti dall'intestazione del file.
 * Prima il parser le ignorava in silenzio — ogni riga riceveva null sul campo
 * (es. "Codice"/"Descrizione") senza alcun errore, e l'import creava record
 * monchi. I parser lanciano se questa lista non è vuota.
 */
export function findMissingRequiredColumns(headers: string[], opts: ParseOpts): string[] {
  const hmap = buildHeaderMap(headers, opts);
  const mappedFixedKeys = new Set(
    [...hmap.values()].filter((m) => m.kind === "fixed").map((m) => m.key),
  );
  if (opts.objectType === 'family' && mappedFixedKeys.has('description') && !headers.some(h => ['nome_famiglia', 'name'].includes(headerKey(h)))) mappedFixedKeys.add('name');
  return FIXED_COLUMNS[opts.objectType]
    .filter((c) => c.required && !mappedFixedKeys.has(c.key))
    .map((c) => c.label);
}

function assertRequiredColumns(headers: string[], opts: ParseOpts): void {
  if (opts.objectType === "family" && headers.some(h => /^prezzo(_€)?$/.test(headerKey(h)))) {
    throw new Error("La colonna «Prezzo» è ambigua. Rinominala «Prezzo Listino» per la vendita o «Costo» per l’acquisto.");
  }
  const missing = findMissingRequiredColumns(headers, opts);
  if (missing.length > 0) {
    throw new Error(
      `Colonne obbligatorie mancanti nell'intestazione: ${missing.join(", ")}. ` +
        "Scarica il template allo step 1 e riparti da quello.",
    );
  }
}

/** Parser principale: auto-rileva Excel vs CSV dal nome file/MIME. */
export async function parseListinoFile(file: File, opts: ParseOpts): Promise<ParsedRow[]> {
  const lower = file.name.toLowerCase();
  const isCsv = lower.endsWith(".csv") || file.type === "text/csv";
  if (isCsv) return parseCsv(await file.text(), opts);
  return parseExcel(await file.arrayBuffer(), opts);
}

function controllaOmonimi(rows: ParsedRow[], opts: ParseOpts) {
  if (opts.objectType !== "family") return rows;
  const seen = new Map<string,ParsedRow>();
  for (const row of rows) {
    for (const field of ["name","code"]) {
      const key = String(row.normalized[field] ?? "").trim().toLowerCase();
      if (!key) continue;
      const before = seen.get(field+":"+key);
      if (!before) { seen.set(field+":"+key,row); continue; }
      const label = field === "name" ? "Nome Famiglia" : "Codice";
      before.errors.push(label+" duplicato alla riga "+row.rowIndex);
      row.errors.push(label+" duplicato alla riga "+before.rowIndex);
    }
  }
  return rows;
}

export function parseCsv(text: string, opts: ParseOpts): ParsedRow[] {
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: true });
  const rows: string[][] = (parsed.data as string[][]).filter((r) => Array.isArray(r) && r.some((c) => (c ?? "").toString().trim() !== ""));
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => (h ?? "").toString());
  assertRequiredColumns(headers, opts);
  const hmap = buildHeaderMap(headers, opts);
  const out: ParsedRow[] = [];
  for (let i = 1; i < rows.length; i++) {
    out.push(buildRow(i + 1, headers, rows[i], hmap, opts));
  }
  return controllaOmonimi(out, opts);
}

export async function parseExcel(buffer: ArrayBuffer, opts: ParseOpts): Promise<ParsedRow[]> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  // Preferisce foglio "Dati", altrimenti il primo foglio
  const sheet = wb.getWorksheet("Dati") ?? wb.worksheets[0];
  if (!sheet) return [];
  const headerRow = sheet.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber - 1] = (cell.value ?? "").toString();
  });
  assertRequiredColumns(headers, opts);
  const hmap = buildHeaderMap(headers, opts);
  const out: ParsedRow[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const vals: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const raw = cell.value;
      let str: string;
      if (raw === null || raw === undefined) {
        str = "";
      } else if (typeof raw === "object" && "richText" in (raw as object)) {
        str = (raw as { richText: { text: string }[] }).richText.map((r) => r.text).join("");
      } else if (typeof raw === "object" && "result" in (raw as object)) {
        // Formula
        str = ((raw as { result: unknown }).result ?? "").toString();
      } else if (raw instanceof Date) {
        str = raw.toISOString().slice(0, 10);
      } else {
        str = raw.toString();
      }
      const mapped = hmap.get(colNumber - 1);
      const numericValue = typeof raw === "number" ? raw : raw && typeof raw === "object" && "result" in raw ? raw.result : null;
      // Le celle numeriche Excel sono già numeri, non testi italiani:
      // 25.207 è un costo con tre decimali, non 25.207 euro di migliaia.
      if (typeof numericValue === "number") str = String(numericValue).replace(".", ",");
      if (mapped?.kind === "fixed" && ["vat_rate", "margin_pct", "margine_pct", "default_margin_pct", "default_markup_pct"].includes(mapped.key)
        && typeof numericValue === "number" && cell.numFmt?.includes("%")) {
        str = String(Math.round(numericValue * 100 * 1e8) / 1e8);
      }
      vals[colNumber - 1] = str;
    });
    // Scarta righe tutte vuote
    if (vals.every((v) => !v || v.trim() === "")) return;
    out.push(buildRow(rowNumber, headers, vals, hmap, opts));
  });
  return controllaOmonimi(out, opts);
}

/** Aggrega statistiche per la UI di preview. */
export function summarizeParsedRows(rows: ParsedRow[]): {
  total: number;
  valid: number;
  withErrors: number;
  withWarnings: number;
} {
  let valid = 0;
  let withErrors = 0;
  let withWarnings = 0;
  for (const r of rows) {
    if (r.errors.length > 0) withErrors++;
    else valid++;
    if (r.warnings.length > 0) withWarnings++;
  }
  return { total: rows.length, valid, withErrors, withWarnings };
}
