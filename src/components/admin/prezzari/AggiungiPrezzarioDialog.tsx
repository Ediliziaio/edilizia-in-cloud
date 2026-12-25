/**
 * Aggiunge un prezzario: dati della fonte → file Excel/CSV (o testo letto con l'AI)
 * → anteprima → import come BOZZA con l'edge `prezzario-import`. Si pubblica dopo,
 * dalla scheda della regione.
 *
 * Solo prezzari ufficiali, con fonte e anno: mai aggregati commerciali (DEI, ecc.).
 */
import { useMemo, useState } from "react";
import Papa from "papaparse";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, FileSpreadsheet, Loader2, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { matricePuc, puc } from "@/lib/prezzario/puc";
import { REGIONI_ITALIANE } from "@/lib/prezzario/tipi";
import { pickAdapter } from "@/lib/prezzario/adapters";
import {
  parsePrezzarioRegionale, summarizePrezzario,
  type ParsePrezzarioResult, type ParsedVoceImport, type ParsedCapitoloImport, type PrezzarioField,
} from "@/lib/prezzario/import";
import { readInvokeError } from "@/lib/readInvokeError";
import { controlloUnitaMisura, messaggioUnitaMancanti } from "../../../../supabase/functions/_shared/prezzarioUnita";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Stato } from "@/components/admin/ai-shared/Pezzi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

const ANNO_CORRENTE = new Date().getFullYear();
const PREVIEW_LIMIT = 20;

// Etichette umane per le colonne rilevate nell'anteprima.
const FIELD_LABEL: Record<PrezzarioField, string> = {
  codice: "Codice",
  descrizione: "Descrizione",
  unita_misura: "Unità di misura",
  prezzo: "Prezzo",
  incidenza_manodopera: "Incidenza manodopera",
  incidenza_sicurezza: "Incidenza sicurezza",
  capitolo: "Capitolo",
};

// ─── Estrazione matrice da file (replica wrapper di prezziarioImport.ts) ──────

/** CSV → matrice grezza (righe non vuote). */
function csvToMatrix(text: string): string[][] {
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: true });
  return (parsed.data as string[][]).filter(
    (r) => Array.isArray(r) && r.some((c) => String(c ?? "").trim() !== ""),
  );
}

/** Excel → matrice grezza. Gestisce richText / formule (result) / date come i wrapper esistenti. */
async function excelToMatrix(buffer: ArrayBuffer): Promise<string[][]> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const sheet = wb.getWorksheet("Dati") ?? wb.worksheets[0];
  if (!sheet) return [];

  const matrix: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const vals: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const raw = cell.value;
      let str: string;
      if (raw === null || raw === undefined) {
        str = "";
      } else if (typeof raw === "object" && "richText" in (raw as object)) {
        str = (raw as { richText: { text: string }[] }).richText.map((r) => r.text).join("");
      } else if (typeof raw === "object" && "result" in (raw as object)) {
        str = ((raw as { result: unknown }).result ?? "").toString();
      } else if (raw instanceof Date) {
        str = raw.toISOString().slice(0, 10);
      } else {
        str = raw.toString();
      }
      vals[colNumber - 1] = str;
    });
    matrix.push(vals);
  });
  return matrix;
}

/** Auto-rileva CSV vs Excel dal nome/MIME ed estrae la matrice grezza. */
async function fileToMatrix(file: File): Promise<string[][]> {
  const lower = file.name.toLowerCase();
  const isCsv = lower.endsWith(".csv") || file.type === "text/csv";
  if (isCsv) return csvToMatrix(await file.text());
  return excelToMatrix(await file.arrayBuffer());
}

// ─── Form fonte ──────────────────────────────────────────────────────────────

interface FonteForm {
  regione: string;
  anno: string;
  versione: string;
  nome: string;
  url_fonte: string;
  licenza: string;
}

const EMPTY_FORM: FonteForm = {
  regione: "",
  anno: String(ANNO_CORRENTE),
  versione: "",
  nome: "",
  url_fonte: "",
  licenza: "",
};

interface ImportResponse {
  fonte_id: string;
  capitoli_inseriti: number;
  voci_inserite: number;
  voci_scartate: number;
}

/** Risposta dell'edge `prezzario-extract-ai` (estrazione AI da testo). */
interface AiExtractResponse {
  voci: ParsedVoceImport[];
  capitoli: ParsedCapitoloImport[];
  troncato: boolean;
  voci_totali: number;
}

/** Si monta quando si apre: ogni apertura riparte pulita. `regione` precompila il modulo. */
export function AggiungiPrezzarioDialog({ regione, onChiudi }: { regione?: string; onChiudi: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<FonteForm>(() => regione === puc.regione ? puc : { ...EMPTY_FORM, regione: regione ?? "" });
  const [modo, setModo] = useState<"file" | "testo">("file");
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [result, setResult] = useState<ParsePrezzarioResult | null>(null);
  // Estrazione AI (PDF/testo): testo incollato + flag "risultato troncato".
  const [aiText, setAiText] = useState("");
  const [aiTroncato, setAiTroncato] = useState(false);

  const summary = useMemo(
    () => (result ? summarizePrezzario(result.voci) : null),
    [result],
  );

  // Unità di misura (05/11/2026): 16 prezzari sono entrati senza, perché il
  // parser la considerava facoltativa. Sotto il 90% l'import si ferma, salvo una
  // conferma esplicita che vale solo per l'anteprima corrente.
  const controlloUnita = useMemo(() => (result ? controlloUnitaMisura(result.voci) : null), [result]);
  // La conferma è legata all'anteprima a cui è stata data: un altro file la fa decadere da sola.
  const [confermaPer, setConfermaPer] = useState<ParsePrezzarioResult | null>(null);
  const consentiSenzaUnita = result !== null && confermaPer === result;

  const detectedFields = useMemo(() => {
    if (!result) return [];
    return (Object.keys(result.detectedColumns) as PrezzarioField[]).filter(
      (f) => result.detectedColumns[f] !== undefined,
    );
  }, [result]);

  const set = <K extends keyof FonteForm>(key: K, value: FonteForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  // ── Upload + parse ─────────────────────────────────────────────────────────
  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // consenti il re-upload dello stesso file
    if (!file) return;
    if (!form.regione) {
      toast.error("Seleziona prima la regione: serve per gli alias colonne.");
      return;
    }
    setParsing(true);
    setParseError(null);
    setResult(null);
    setAiTroncato(false); // l'anteprima ora proviene da un file, non dall'AI
    setFileName(file.name);
    try {
      const testoPuc = file.name.toLowerCase().endsWith(".txt");
      if (testoPuc !== (form.regione === puc.regione)) throw new Error("Per il PUC seleziona la fonte dedicata e carica il testo AT-RU-PR con layout.");
      const matrix = testoPuc ? matricePuc(await file.text()) : await fileToMatrix(file);
      // Adapter regionale: alias header AGGIUNTIVI oltre all'autodetect generico.
      const preset = pickAdapter(form.regione);
      const parsed = parsePrezzarioRegionale(matrix, {
        regione: form.regione,
        columnAliases: preset.columnAliases,
      });
      setResult(parsed);
      // Auto-compila il nome se vuoto, con un default sensato.
      if (!form.nome.trim()) {
        set("nome", `Prezzario ${form.regione} ${form.anno}`);
      }
    } catch (err) {
      setParseError(err instanceof Error ? err.message : "Errore nella lettura del file.");
      setFileName(null);
    } finally {
      setParsing(false);
    }
  }

  // ── Estrai con AI (PDF/testo) via edge `prezzario-extract-ai` ───────────────
  // L'output (voci/capitoli, già nel CONTRATTO di import.ts) confluisce nella
  // STESSA anteprima dell'Excel: costruiamo un ParsePrezzarioResult e lo
  // mettiamo nello stesso `result`. Da lì si rivede e si importa (riuso totale).
  const aiExtractMutation = useMutation({
    mutationFn: async (): Promise<AiExtractResponse> => {
      if (!form.regione) throw new Error("Seleziona prima la regione.");
      if (!aiText.trim()) throw new Error("Incolla il testo del prezzario.");
      const { data, error } = await supabase.functions.invoke<AiExtractResponse>(
        "prezzario-extract-ai",
        { body: { testo: aiText, regione: form.regione } },
      );
      if (error) throw new Error(error.message);
      if (!data) throw new Error("Risposta vuota dalla funzione di estrazione AI.");
      return data;
    },
    onSuccess: (data) => {
      // Inietta l'output AI nello stato di anteprima condiviso con l'Excel.
      const voci = Array.isArray(data.voci) ? data.voci : [];
      const capitoli = Array.isArray(data.capitoli) ? data.capitoli : [];
      // detectedColumns: segnala i campi presenti così l'anteprima li mostra
      // come "rilevati" (indice 0 — convenzionale, non c'è una matrice colonne).
      const detectedColumns: ParsePrezzarioResult["detectedColumns"] = {};
      if (voci.length > 0) {
        detectedColumns.descrizione = 0;
        detectedColumns.prezzo = 0;
        if (voci.some((v) => v.codice)) detectedColumns.codice = 0;
        if (voci.some((v) => v.unita_misura)) detectedColumns.unita_misura = 0;
        if (voci.some((v) => v.incidenza_manodopera_pct != null)) detectedColumns.incidenza_manodopera = 0;
        if (voci.some((v) => v.incidenza_sicurezza_pct != null)) detectedColumns.incidenza_sicurezza = 0;
        if (capitoli.length > 0) detectedColumns.capitolo = 0;
      }
      setResult({ capitoli, voci, detectedColumns, globalErrors: [] });
      setAiTroncato(Boolean(data.troncato));
      setFileName(null); // l'anteprima ora proviene dall'AI, non da un file
      if (!form.nome.trim()) {
        set("nome", `Prezzario ${form.regione} ${form.anno}`);
      }
      const valide = voci.filter((v) => v.errors.length === 0).length;
      toast.success("Estrazione AI completata", {
        description: `${voci.length} voci estratte · ${valide} valide${data.troncato ? " · testo troncato a 30k caratteri" : ""}`,
      });
    },
    onError: (err) => {
      toast.error("Estrazione AI fallita", {
        description: err instanceof Error ? err.message : "Errore sconosciuto.",
      });
    },
  });

  // ── Importa (bozza) via edge function ──────────────────────────────────────
  const importMutation = useMutation({
    mutationFn: async (): Promise<ImportResponse> => {
      if (!result) throw new Error("Nessun file analizzato.");
      const anno = Number(form.anno);
      if (!form.regione) throw new Error("Regione obbligatoria.");
      if (!Number.isFinite(anno) || anno <= 0) throw new Error("Anno non valido.");
      if (form.regione === puc.regione && (!form.licenza.trim() || anno !== 2026 || !form.versione.trim() || form.url_fonte !== puc.url_fonte)) throw new Error("Verifica edizione PUC 2026, fonte, versione e autorizzazione al riuso.");
      if (!form.nome.trim()) throw new Error("Nome fonte obbligatorio.");

      const { data, error } = await supabase.functions.invoke<ImportResponse>("prezzario-import", {
        body: {
          fonte: {
            regione: form.regione,
            anno,
            versione: form.versione.trim() || null,
            nome: form.nome.trim(),
            url_fonte: form.url_fonte.trim() || null,
            licenza: form.licenza.trim() || null,
          },
          capitoli: result.capitoli,
          // Scarta in import le righe-voce non valide (es. header di capitolo
          // senza prezzo): l'edge accetta solo voci con descrizione+prezzo>0.
          voci: result.voci.filter((v) => v.errors.length === 0),
          consenti_senza_unita: consentiSenzaUnita,
        },
      });
      // Il motivo vero (es. «Import fermato: … senza unità») sta nel corpo della risposta.
      if (error) throw new Error(await readInvokeError(error));
      if (!data) throw new Error("Risposta vuota dalla funzione di import.");
      return data;
    },
    onSuccess: (data) => {
      toast.success("Prezzario importato come bozza", {
        description:
          `Fonte ${data.fonte_id.slice(0, 8)}… · ${data.capitoli_inseriti} capitoli · ` +
          `${data.voci_inserite} voci inserite · ${data.voci_scartate} scartate`,
      });
      void qc.invalidateQueries({ queryKey: ["prezzario", "fonti", "admin"] });
      onChiudi();
    },
    onError: (err) => {
      toast.error("Import fallito", {
        description: err instanceof Error ? err.message : "Errore sconosciuto.",
      });
    },
  });

  const bloccoUnita = Boolean(controlloUnita?.bloccante) && !consentiSenzaUnita;
  const canImport = Boolean(result) && (summary?.valid ?? 0) > 0 && !bloccoUnita && !importMutation.isPending;

  return (
    <Dialog open onOpenChange={(aperto) => { if (!aperto && !importMutation.isPending) onChiudi(); }}>
      <DialogContent className="max-h-[90dvh] max-w-3xl overflow-y-auto" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Aggiungi prezzario</DialogTitle>
          <DialogDescription>
            Solo prezzari ufficiali che si possono riusare, con fonte e anno. Niente listini commerciali come DEI. Entra come bozza: le aziende lo vedono quando lo pubblichi.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="regione">Regione *</Label>
              <Select value={form.regione} onValueChange={(v) => {setResult(null); setFileName(null); setForm(v === puc.regione ? puc : {...(form.regione === puc.regione ? EMPTY_FORM : form), regione:v});}}>
                <SelectTrigger id="regione">
                  <SelectValue placeholder="Seleziona regione" />
                </SelectTrigger>
                <SelectContent>
                  {[...REGIONI_ITALIANE,puc.regione].map((r) => (
                    <SelectItem key={r} value={r}>{r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="anno">Anno *</Label>
              <Input
                id="anno"
                type="number"
                inputMode="numeric"
                value={form.anno}
                onChange={(e) => set("anno", e.target.value)}
                placeholder={String(ANNO_CORRENTE)}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="nome">Nome fonte *</Label>
              <Input
                id="nome"
                value={form.nome}
                onChange={(e) => set("nome", e.target.value)}
                placeholder="es. Prezzario Regione Lombardia 2026"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="url_fonte">URL fonte</Label>
              <Input
                id="url_fonte"
                type="url"
                value={form.url_fonte}
                onChange={(e) => set("url_fonte", e.target.value)}
                placeholder="https://…"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="versione">Versione</Label>
              <Input
                id="versione"
                value={form.versione}
                onChange={(e) => set("versione", e.target.value)}
                placeholder="es. agg. 2 / rev. B"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="licenza">Licenza</Label>
              <Input
                id="licenza"
                value={form.licenza}
                onChange={(e) => set("licenza", e.target.value)}
                placeholder="es. CC-BY / uso pubblico"
              />
            </div>
          </div>

          <div className="flex gap-5 border-b">
            {([["file", "Da file"], ["testo", "Da testo o PDF, con l'AI"]] as const).map(([v, etichetta]) => (
              <button key={v} type="button" aria-pressed={modo === v} onClick={() => setModo(v)}
                className={`-mb-px border-b-2 pb-2 pt-1 text-sm transition-colors ${modo === v ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
                {etichetta}
              </button>
            ))}
          </div>

          {modo === "file" ? (<>
          {form.regione === puc.regione && (
            <p className="text-sm text-muted-foreground">
              Esporta il PDF delle risorse PUC in testo UTF-8 con <code>pdftotext -layout</code>, poi carica il file TXT.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild variant="outline" disabled={parsing}>
              <label className="cursor-pointer">
                {parsing ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <FileSpreadsheet className="mr-2 h-4 w-4" />
                )}
                {parsing ? "Analisi in corso…" : form.regione === puc.regione ? "Carica TXT PUC" : "Carica Excel/CSV"}
                <input
                  type="file"
                  accept=".txt,.csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="hidden"
                  onChange={handleFile}
                  disabled={parsing}
                />
              </label>
            </Button>
            {fileName && (
              <span className="text-sm text-muted-foreground">
                File: <span className="font-medium text-foreground">{fileName}</span>
              </span>
            )}
          </div>

          {parseError && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{parseError}</AlertDescription>
            </Alert>
          )}
          </>) : (<>
          <div className="space-y-1.5">
            <Label htmlFor="ai-text">Testo del prezzario</Label>
            <Textarea
              id="ai-text"
              value={aiText}
              onChange={(e) => setAiText(e.target.value)}
              placeholder="Incolla qui il testo del PDF/prezzario (codice, descrizione, U.M., prezzo, eventuale % manodopera)…"
              rows={10}
              className="font-mono text-xs"
              disabled={aiExtractMutation.isPending}
            />
            <p className="text-xs text-muted-foreground">
              Verranno usati al massimo 30.000 caratteri per chiamata; per prezzari lunghi estrai una sezione alla volta.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              onClick={() => aiExtractMutation.mutate()}
              disabled={!form.regione || !aiText.trim() || aiExtractMutation.isPending}
            >
              {aiExtractMutation.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="mr-2 h-4 w-4" />
              )}
              {aiExtractMutation.isPending ? "Estrazione in corso…" : "Estrai"}
            </Button>
            {!form.regione && (
              <span className="text-sm text-muted-foreground">Seleziona prima la regione.</span>
            )}
          </div>
          </>)}

          {result && (
            <section className="space-y-4 border-t pt-4">
              <h3 className="font-semibold">Anteprima</h3>
            {/* Errori globali (colonne mancanti, file vuoto) */}
            {result.globalErrors.length > 0 && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>Problemi nel file</AlertTitle>
                <AlertDescription>
                  <ul className="list-disc pl-5">
                    {result.globalErrors.map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            )}

            {/* Unità di misura mancanti: blocca l'import salvo conferma esplicita */}
            {controlloUnita?.bloccante && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>Manca l&apos;unità di misura</AlertTitle>
                <AlertDescription className="space-y-3">
                  <p>{messaggioUnitaMancanti(controlloUnita)}</p>
                  <label className="flex items-start gap-2 text-sm">
                    <Checkbox
                      checked={consentiSenzaUnita}
                      onCheckedChange={(v) => setConfermaPer(v === true ? result : null)}
                      aria-label="Importa comunque le voci senza unità di misura"
                      className="mt-0.5"
                    />
                    <span>
                      Importa comunque: so che queste voci non hanno l&apos;unità e che chi le userà dovrà ricavarla dalla descrizione.
                    </span>
                  </label>
                </AlertDescription>
              </Alert>
            )}

            {/* Avviso troncamento estrazione AI (testo oltre 30k caratteri) */}
            {aiTroncato && (
              <Alert>
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>Testo troncato</AlertTitle>
                <AlertDescription>
                  Il testo superava i 30.000 caratteri ed è stato troncato: alcune voci potrebbero mancare.
                  Estrai le sezioni rimanenti separatamente.
                </AlertDescription>
              </Alert>
            )}

            {/* Colonne rilevate */}
            <div>
              <p className="mb-2 text-sm font-medium">Colonne rilevate</p>
              <div className="flex flex-wrap gap-2">
                {detectedFields.length === 0 ? (
                  <span className="text-sm text-muted-foreground">Nessuna colonna riconosciuta.</span>
                ) : (
                  detectedFields.map((f) => (
                    <Badge key={f} variant="outline">
                      {FIELD_LABEL[f]} · col {(result.detectedColumns[f] ?? 0) + 1}
                    </Badge>
                  ))
                )}
              </div>
            </div>

            {/* Conteggi */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatBox label="Capitoli" value={result.capitoli.length} />
              <StatBox label="Voci totali" value={summary?.total ?? 0} />
              <StatBox label="Voci valide" value={summary?.valid ?? 0} tone="ok" />
              <StatBox
                label="Voci con errori"
                value={summary?.withErrors ?? 0}
                tone={(summary?.withErrors ?? 0) > 0 ? "warn" : "default"}
              />
            </div>

            {/* Tabella campione voci */}
            {result.voci.length > 0 && (
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[120px]">Codice</TableHead>
                      <TableHead>Descrizione</TableHead>
                      <TableHead className="w-[70px]">UM</TableHead>
                      <TableHead className="w-[110px] text-right">Prezzo</TableHead>
                      <TableHead className="w-[90px] text-right">Man. %</TableHead>
                      <TableHead className="w-[160px]">Stato</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.voci.slice(0, PREVIEW_LIMIT).map((v, i) => {
                      const hasErr = v.errors.length > 0;
                      const hasWarn = v.warnings.length > 0;
                      return (
                        <TableRow key={i} className={hasErr ? "bg-destructive/5" : undefined}>
                          <TableCell className="font-mono text-xs">{v.codice ?? "—"}</TableCell>
                          <TableCell className="max-w-[420px] truncate" title={v.descrizione}>
                            {v.descrizione || <span className="text-muted-foreground">—</span>}
                          </TableCell>
                          <TableCell className="text-xs">{v.unita_misura ?? "—"}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {v.prezzo > 0 ? `€ ${v.prezzo.toFixed(2)}` : "—"}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {v.incidenza_manodopera_pct != null
                              ? `${Math.round(v.incidenza_manodopera_pct * 100)}%`
                              : "—"}
                          </TableCell>
                          <TableCell>
                            {hasErr ? (
                              <Stato tono="critico" title={v.errors.join(" ")}>Errore</Stato>
                            ) : hasWarn ? (
                              <Stato tono="attenzione" title={v.warnings.join(" ")}>Avviso</Stato>
                            ) : (
                              <Stato tono="buono">OK</Stato>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                {result.voci.length > PREVIEW_LIMIT && (
                  <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                    Mostrate {PREVIEW_LIMIT} di {result.voci.length} voci.
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => importMutation.mutate()} disabled={!canImport}>
                {importMutation.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Send className="mr-2 h-4 w-4" />
                )}
                Importa come bozza
              </Button>
              {(summary?.valid ?? 0) === 0 && (
                <span className="text-sm text-muted-foreground">
                  Nessuna voce valida da importare.
                </span>
              )}
              {bloccoUnita && (summary?.valid ?? 0) > 0 && (
                <span className="text-sm text-muted-foreground">
                  Import fermo: manca l&apos;unità di misura (vedi sopra).
                </span>
              )}
            </div>
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Piccolo box statistica per l'anteprima ──────────────────────────────────
function StatBox({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: number;
  tone?: "default" | "ok" | "warn";
}) {
  const valueClass =
    tone === "ok"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "warn"
        ? "text-orange-700 dark:text-orange-400"
        : "text-foreground";
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className={`text-2xl font-bold tabular-nums ${valueClass}`}>{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}
