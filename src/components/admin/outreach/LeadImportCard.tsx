import { useMemo, useRef, useState } from "react";
import Papa from "papaparse";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { outreachRpc } from "./outreachRpc";
import { abbinaColonne, decodificaTesto, preparaContatti, type CampoLead as Field, type ContattoDaImportare, type Mappa as Mapping, type Preparati, type RigaFile as CsvRow } from "./leadListe";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Upload, FileSpreadsheet, CheckCircle2, AlertTriangle, RotateCcw, ArrowRight, Tag, Loader2 } from "lucide-react";

/**
 * Importatore liste lead (CSV o Excel) → marketing_contacts.
 * Mappatura colonne con riconoscimento automatico, anteprima di cosa entra
 * prima di importare, dedup nel file e contro il DB (email e telefono) dentro
 * la RPC outreach_importa_contatti. La logica pura sta in leadListe.ts.
 */

const NONE = "__none__";
const BATCH = 200;

const FIELDS: { key: Field; label: string }[] = [
  { key: "first_name", label: "Nome" },
  { key: "last_name", label: "Cognome" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Telefono" },
  { key: "company_name", label: "Azienda" },
  { key: "city", label: "Città" },
  { key: "province", label: "Provincia" },
  { key: "website", label: "Sito web" },
  { key: "vat_number", label: "Partita IVA" },
  { key: "notes", label: "Note" },
];

type Result = {
  total: number; imported: number; reused: number; conflicts: number; invalid: number;
  skippedNoContact: number; skippedDupFile: number; badEmail: number;
};

/** Il primo foglio di un Excel come righe con intestazione. */
async function leggiExcel(dati: ArrayBuffer): Promise<{ intestazioni: string[]; righe: CsvRow[] }> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(dati);
  const foglio = wb.worksheets.find((f) => f.actualRowCount > 1) ?? wb.worksheets[0];
  if (!foglio) return { intestazioni: [], righe: [] };
  const tabella: string[][] = [];
  foglio.eachRow((riga) => {
    const celle: string[] = [];
    riga.eachCell({ includeEmpty: true }, (cella, i) => { celle[i - 1] = cella.text?.trim() ?? ""; });
    tabella.push(Array.from(celle, (c) => c ?? ""));
  });
  const viste = new Map<string, number>();
  const nomi = (tabella.shift() ?? []).map((h) => {
    const n = viste.get(h) ?? 0;
    viste.set(h, n + 1);
    return h && n ? `${h} (${n + 1})` : h;
  });
  return {
    intestazioni: nomi.filter(Boolean),
    righe: tabella.map((r) => Object.fromEntries(nomi.flatMap((h, i) => (h ? [[h, r[i] ?? ""]] : [])))),
  };
}

export function LeadImportCard({ companyId, onImported }: { companyId: string; onImported?: () => void }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<"idle" | "mapping" | "importing" | "done">("idle");
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [mapping, setMapping] = useState<Mapping>({});
  const [listTag, setListTag] = useState(() => `import-${new Date().toISOString().slice(0, 10)}`);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  // Dal 15/09/2026 il titolare scrive anche a info@: i generici entrano di serie.
  const [escludiGenerici, setEscludiGenerici] = useState(false);
  /** Le righe dei blocchi non salvati, per riprovare solo quelle. */
  const [daRiprovare, setDaRiprovare] = useState<ContattoDaImportare[]>([]);
  const [motivoErrore, setMotivoErrore] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [parsing, setParsing] = useState(false);

  function reset() {
    setPhase("idle"); setFileName(""); setHeaders([]); setRows([]); setMapping({});
    setProgress(0); setResult(null); setParsing(false); setDaRiprovare([]); setMotivoErrore("");
    if (fileRef.current) fileRef.current.value = "";
  }

  async function parseFile(file: File) {
    const excel = /\.xlsx$/i.test(file.name);
    if (!excel && !/\.(csv|txt|tsv)$/i.test(file.name)) {
      toast.error(/\.xls$/i.test(file.name) ? "È un Excel vecchio (.xls): salvalo come .xlsx o CSV." : "Carica un file CSV o Excel (.xlsx).");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setFileName(file.name);
    setParsing(true);
    try {
      const dati = await file.arrayBuffer();
      let letto: { intestazioni: string[]; righe: CsvRow[] };
      if (excel) letto = await leggiExcel(dati);
      else {
        const res = Papa.parse<CsvRow>(decodificaTesto(dati), { header: true, skipEmptyLines: "greedy", transformHeader: (h) => h.trim() });
        letto = { intestazioni: (res.meta.fields ?? []).filter(Boolean), righe: res.data ?? [] };
      }
      const data = letto.righe.filter((r) => Object.values(r).some((v) => String(v ?? "").trim()));
      if (!letto.intestazioni.length || !data.length) {
        toast.error("Il file non contiene righe valide o un'intestazione leggibile.");
        reset();
        return;
      }
      setHeaders(letto.intestazioni);
      setRows(data);
      setMapping(abbinaColonne(letto.intestazioni));
      setParsing(false);
      setPhase("mapping");
    } catch (e) {
      toast.error(`File non leggibile: ${e instanceof Error ? e.message : "formato non riconosciuto"}`);
      reset();
    }
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) void parseFile(file);
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    if (phase !== "idle" || parsing) return;
    const file = e.dataTransfer.files?.[0];
    if (file) void parseFile(file);
  }

  function setField(field: Field, value: string) {
    setMapping((prev) => ({ ...prev, [field]: value === NONE ? undefined : value }));
  }

  const preparati = useMemo(
    () => (phase === "mapping" ? preparaContatti(rows, mapping, { escludiGenerici }) : null),
    [phase, rows, mapping, escludiGenerici],
  );

  async function salva(contatti: ContattoDaImportare[], report: Result) {
    setPhase("importing");
    setProgress(0);
    const tag = listTag.trim() || "import";
    const falliti: ContattoDaImportare[] = [];
    let motivo = "";
    for (let i = 0; i < contatti.length; i += BATCH) {
      const batch = contatti.slice(i, i + BATCH);
      try {
        const saved = await outreachRpc<{ importati: number; riusati: number; conflitti: number; non_validi: number }>(
          "outreach_importa_contatti", { p_company: companyId, p_tag: tag, p_rows: batch },
        );
        report.imported += saved.importati;
        report.reused += saved.riusati;
        report.conflicts += saved.conflitti;
        report.invalid += saved.non_validi;
      } catch (e) {
        falliti.push(...batch);
        motivo ||= e instanceof Error ? e.message : "";
      }
      setProgress(Math.round(((i + batch.length) / contatti.length) * 100));
    }
    setDaRiprovare(falliti);
    setMotivoErrore(motivo);
    setResult({ ...report });
    setPhase("done");
    if (report.imported > 0 || report.reused > 0) {
      void qc.invalidateQueries({ queryKey: ["outreach-lists", companyId] });
      void qc.invalidateQueries({ queryKey: ["outreach-list-contacts", companyId] });
      void qc.invalidateQueries({ queryKey: ["outreach-count"] });
      void qc.invalidateQueries({ queryKey: ["enroll-facets", companyId] });
      onImported?.();
    }
  }

  function runImport() {
    if (!preparati) return;
    void salva(preparati.contatti, {
      total: rows.length, imported: 0, reused: 0, invalid: 0, conflicts: preparati.conflitti,
      skippedNoContact: preparati.senzaRecapito, skippedDupFile: preparati.doppi, badEmail: preparati.emailScartate,
    });
  }

  const hasContactCol = !!mapping.email || !!mapping.phone;
  const STEPS = ["File", "Mappatura", "Esito"] as const;
  const stepIdx = phase === "idle" ? 0 : phase === "done" ? 2 : 1;

  return (
    <section className="rounded-xl border border-border bg-card shadow-sm">
      {/* header */}
      <header className="flex items-center gap-2.5 border-b border-border px-4 py-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <FileSpreadsheet className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold leading-tight">Importa lista (CSV o Excel)</h3>
          <p className="text-xs text-muted-foreground">I doppioni vengono riconosciuti da soli</p>
        </div>
        {/* stepper */}
        <div className="hidden shrink-0 items-center gap-1.5 sm:flex xl:hidden">
          {STEPS.map((s, i) => (
            <div key={s} className="flex items-center gap-1.5">
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold ${
                  i < stepIdx ? "bg-primary/15 text-primary" : i === stepIdx ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                }`}
              >
                {i < stepIdx ? "✓" : i + 1}
              </span>
              <span className={`text-[11px] ${i === stepIdx ? "font-medium text-foreground" : "text-muted-foreground"}`}>{s}</span>
              {i < STEPS.length - 1 && <span className="h-px w-4 bg-border" />}
            </div>
          ))}
        </div>
      </header>

      <div className="space-y-4 p-4">
        {/* IDLE — dropzone */}
        {phase === "idle" && (
          <>
            <input ref={fileRef} type="file" accept=".csv,.txt,.tsv,.xlsx,text/csv" onChange={onFile} className="hidden" id="lead-csv" />
            <button
              type="button"
              onClick={() => !parsing && fileRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); if (!parsing) setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              className={`flex w-full flex-col items-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
                dragOver ? "border-primary bg-primary/5" : "border-border hover:border-primary/40 hover:bg-muted/30"
              }`}
            >
              <span className={`mb-2 flex h-10 w-10 items-center justify-center rounded-full transition-colors ${dragOver ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>
                {parsing ? <Loader2 className="h-6 w-6 animate-spin" /> : <Upload className="h-6 w-6" />}
              </span>
              <p className="text-sm font-medium">
                {parsing ? "Lettura del file…" : dragOver ? "Rilascia per caricare" : "Trascina un CSV o un Excel, oppure clicca"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Intestazione nella prima riga. Prima di importare vedi cosa entra.
              </p>
            </button>
          </>
        )}

        {/* MAPPING */}
        {phase === "mapping" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="gap-1 font-normal"><FileSpreadsheet className="h-3 w-3" />{fileName}</Badge>
              <span className="text-xs text-muted-foreground tabular-nums">{rows.length.toLocaleString("it-IT")} righe · {headers.length} colonne</span>
            </div>

            <div>
              <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Mappa le colonne</p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                {FIELDS.map(({ key, label }) => {
                  const mapped = !!mapping[key];
                  return (
                    <div key={key} className="space-y-1">
                      <Label className="flex items-center gap-1.5 text-xs">
                        <span className={`h-1.5 w-1.5 rounded-full ${mapped ? "bg-primary" : "bg-muted-foreground/30"}`} />
                        {label}
                      </Label>
                      <Select value={mapping[key] ?? NONE} onValueChange={(v) => setField(key, v)}>
                        <SelectTrigger className="h-9" aria-label={`Colonna per ${label}`}><SelectValue placeholder="— ignora —" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>— ignora —</SelectItem>
                          {headers.map((h) => <SelectItem key={h} value={h}>{h}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              <Label className="flex items-center gap-1.5 text-xs" htmlFor="list-tag">
                <Tag className="h-3 w-3 text-muted-foreground" /> Nome della lista
              </Label>
              <Input id="list-tag" value={listTag} maxLength={200} onChange={(e) => setListTag(e.target.value)} className="h-9" placeholder="es. import-fiere-2026" />
            </div>

            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border bg-muted/30 p-2.5 text-xs text-muted-foreground">
              <input type="checkbox" checked={escludiGenerici} onChange={(e) => setEscludiGenerici(e.target.checked)} className="mt-0.5 accent-primary" />
              <span>
                Togli gli indirizzi generici (info@, commerciale@…){preparati && preparati.generici > 0 && <> — {preparati.generici.toLocaleString("it-IT")} nel file</>}
              </span>
            </label>

            {!hasContactCol && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Mappa almeno <strong>Email</strong> o <strong>Telefono</strong>: i contatti senza recapito vengono scartati.</span>
              </div>
            )}

            {preparati && hasContactCol && <Anteprima p={preparati} />}

            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              <Button onClick={runImport} disabled={!hasContactCol || !preparati?.contatti.length} className="gap-2">
                Importa {(preparati?.contatti.length ?? 0).toLocaleString("it-IT")} contatti <ArrowRight className="h-4 w-4" />
              </Button>
              <Button variant="ghost" onClick={reset} className="gap-2"><RotateCcw className="h-4 w-4" /> Annulla</Button>
            </div>
          </div>
        )}

        {/* IMPORTING */}
        {phase === "importing" && (
          <div className="space-y-3 py-6">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary" /> Importazione in corso…
            </p>
            <Progress value={progress} />
            <p className="text-xs text-muted-foreground">Non chiudere la pagina finché non ha finito.</p>
            <p className="text-right text-xs text-muted-foreground tabular-nums">{progress}%</p>
          </div>
        )}

        {/* DONE */}
        {phase === "done" && result && (
          <div className="space-y-4">
            {result.imported + result.reused > 0 && <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 dark:border-emerald-900 dark:bg-emerald-950">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                <CheckCircle2 className="h-5 w-5" />
              </span>
              <div>
                <div className="text-sm font-semibold text-emerald-700">{result.imported.toLocaleString("it-IT")} nuovi · {result.reused.toLocaleString("it-IT")} dalla rubrica</div>
                <div className="text-xs text-emerald-600/80">nella lista "{listTag.trim() || "import"}"</div>
              </div>
            </div>}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Stat label="Righe nel file" value={result.total} />
              <Stat label="Nuovi" value={result.imported} tone="good" />
              <Stat label="Già in rubrica" value={result.reused} />
              <Stat label="Non salvate" value={daRiprovare.length + result.invalid} tone={daRiprovare.length + result.invalid ? "bad" : "default"} />
              <Stat label="Senza recapito" value={result.skippedNoContact} />
              <Stat label="Email sbagliate" value={result.badEmail} />
              <Stat label="Doppioni nel file" value={result.skippedDupFile} />
              <Stat label="Recapiti in conflitto" value={result.conflicts} tone={result.conflicts ? "bad" : "default"} />
            </div>
            {daRiprovare.length > 0 && <div role="alert" className="space-y-2 text-sm text-destructive">
              <p>{daRiprovare.length.toLocaleString("it-IT")} righe non salvate{motivoErrore && `: ${motivoErrore}`}.</p>
              <Button size="sm" variant="outline" onClick={() => void salva(daRiprovare, result)}>Riprova solo queste</Button>
            </div>}
            {result.conflicts > 0 && <p className="text-sm text-muted-foreground">In conflitto: email o telefono che in rubrica (o nel file) appartengono a persone diverse. Non sono state toccate.</p>}
            <Button onClick={reset} variant="outline" className="gap-2"><RotateCcw className="h-4 w-4" /> Importa un'altra lista</Button>
          </div>
        )}
      </div>
    </section>
  );
}

function Anteprima({ p }: { p: Preparati }) {
  const fuori = ([[p.senzaRecapito, "senza recapito"], [p.doppi, "doppioni"], [p.conflitti, "recapiti in conflitto"]] as const).filter(([n]) => n > 0);
  return (
    <div className="space-y-2 rounded-lg border border-border p-2.5 text-xs">
      <p><strong className="tabular-nums">{p.contatti.length.toLocaleString("it-IT")}</strong> contatti pronti
        {fuori.length > 0 && <span className="text-muted-foreground"> · restano fuori {fuori.map(([n, t]) => `${n.toLocaleString("it-IT")} ${t}`).join(", ")}</span>}
        {p.emailScartate > 0 && <span className="text-muted-foreground"> · {p.emailScartate.toLocaleString("it-IT")} email sbagliate tolte</span>}
      </p>
      <ul className="space-y-1">
        {p.contatti.slice(0, 3).map((c, i) => (
          <li key={i} className="truncate text-muted-foreground">
            <span className="font-medium text-foreground">{[c.first_name, c.last_name].filter(Boolean).join(" ")}</span>
            {[c.company_name, c.email, c.phone, c.city].filter(Boolean).map((x) => ` · ${x}`)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Stat({ label, value, tone = "default" }: { label: string; value: number; tone?: "default" | "good" | "bad" }) {
  const cls = tone === "good" ? "text-emerald-600" : tone === "bad" && value > 0 ? "text-red-600" : "text-foreground";
  return (
    <div className="rounded-lg border border-border bg-muted/20 px-2.5 py-2">
      <div className={`text-lg font-bold tabular-nums ${cls}`}>{value.toLocaleString("it-IT")}</div>
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
    </div>
  );
}
