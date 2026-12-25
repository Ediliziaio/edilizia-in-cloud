/**
 * #39 — Dialog "Importa prezziario da file".
 *
 * Carica un CSV/Excel (es. prezziario regionale, listino fornitore, computo),
 * riconosce le colonne, mostra un'anteprima con validazione riga-per-riga e
 * inserisce le voci selezionate in `tariffe_aziendali`. Le tariffe importate
 * sono poi usate automaticamente dal preventivatore e dal matching del computo
 * metrico (stesso listino).
 *
 * Logica di parsing/validazione = `src/lib/tariffe/prezziarioImport.ts` (pura,
 * testata). Qui solo lo stato UI + l'insert (mirror di StandardTariffeDialog).
 */
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Upload, FileSpreadsheet, Download, CheckCircle2, AlertTriangle,
  Loader2, Info, RefreshCw,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  parsePrezziarioFile,
  buildPrezziarioTemplateCsv,
  summarizePrezziario,
  toImportPayload,
  type PrezziarioParseResult,
  type ParsedPrezziarioRow,
} from "@/lib/tariffe/prezziarioImport";
import type { Tariffa } from "./types";
import { testoErrore } from "@/lib/impostazioni/testoErrore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const INSERT_CHUNK = 100;
const MAX_PREVIEW_ROWS = 400;

function downloadTemplate() {
  const csv = buildPrezziarioTemplateCsv();
  // BOM per far aprire correttamente i caratteri accentati in Excel.
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "modello-prezziario.csv";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function ImportPrezziarioDialog({
  open, onClose, existing, companyId, isAdmin, onImported,
}: {
  open: boolean;
  onClose: () => void;
  existing: Tariffa[];
  companyId: string;
  isAdmin: boolean;
  onImported: () => void;
}) {
  const tr = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [result, setResult] = useState<PrezziarioParseResult | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [importing, setImporting] = useState(false);

  const existingNames = useMemo(
    () => new Set(existing.map((t) => t.nome.trim().toLowerCase())),
    [existing],
  );
  const isDuplicate = (r: ParsedPrezziarioRow) =>
    existingNames.has(r.nome.trim().toLowerCase());

  const summary = result ? summarizePrezziario(result.rows) : null;
  const nDuplicate = useMemo(
    () => (result ? result.rows.filter((r) => r.errors.length === 0 && isDuplicate(r)).length : 0),
    [result, existingNames], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Una riga è importabile se non ha errori. I duplicati sono importabili ma
   *  deselezionati di default (creerebbero un doppione). */
  const isSelectable = (r: ParsedPrezziarioRow) => r.errors.length === 0;

  const resetState = () => {
    setFileName(null);
    setResult(null);
    setSelected(new Set());
  };

  const handleFile = async (file: File) => {
    setParsing(true);
    resetState();
    setFileName(file.name);
    try {
      const res = await parsePrezziarioFile(file);
      setResult(res);
      // Pre-seleziona le righe valide e non duplicate.
      const pre = new Set<number>();
      for (const r of res.rows) {
        if (isSelectable(r) && !isDuplicate(r)) pre.add(r.rowIndex);
      }
      setSelected(pre);
    } catch (err) {
      toast.error(testoErrore(err, tr("Non riesco a leggere il file.")));
      setResult(null);
    } finally {
      setParsing(false);
    }
  };

  const onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) void handleFile(f);
    // reset input value così ricaricare lo stesso file ri-triggera onChange
    e.target.value = "";
  };

  const toggleRow = (rowIndex: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(rowIndex)) next.delete(rowIndex);
      else next.add(rowIndex);
      return next;
    });
  };

  const selectableRows = result?.rows.filter(isSelectable) ?? [];
  const allSelected = selectableRows.length > 0 && selectableRows.every((r) => selected.has(r.rowIndex));
  const toggleAll = () => {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(selectableRows.map((r) => r.rowIndex)));
  };

  const handleImport = async () => {
    if (!companyId) {
      toast.error(tr("Azienda non disponibile"));
      return;
    }
    const toCreate = (result?.rows ?? []).filter(
      (r) => selected.has(r.rowIndex) && r.errors.length === 0,
    );
    if (toCreate.length === 0) {
      toast.info(tr("Nessuna voce selezionata"));
      return;
    }
    setImporting(true);
    let nuove = 0, aggiornate = 0;
    try {
      const payloads = toCreate.map((r) =>
        toImportPayload(r, { companyId, includeCosto: isAdmin }),
      );
      // Una voce con un codice già nel listino si aggiorna (prezzi, nome, descrizione) invece di duplicarsi:
      // così il giro esporta → correggi → reimporta funziona.
      const codici = [...new Set(payloads.map((p) => p.codice?.trim()).filter((c): c is string => !!c))];
      const esistenti = new Map<string, string>();
      for (let i = 0; i < codici.length; i += 200) {
        const { data, error } = await supabase.from("tariffe_aziendali").select("id, codice")
          .eq("company_id", companyId).in("codice", codici.slice(i, i + 200));
        if (error) throw error;
        for (const t of (data ?? []) as Array<{ id: string; codice: string | null }>) if (t.codice && !esistenti.has(t.codice)) esistenti.set(t.codice, t.id);
      }
      const daAggiornare = payloads.filter((p) => p.codice && esistenti.has(p.codice.trim()));
      const daCreare = payloads.filter((p) => !(p.codice && esistenti.has(p.codice.trim())));
      for (const p of daAggiornare) {
        const patch: Record<string, unknown> = { nome: p.nome, descrizione: p.descrizione, prezzo_vendita: p.prezzo_vendita };
        if (p.costo_interno !== undefined) { patch.costo_interno = p.costo_interno; patch.prezzo_costo = p.prezzo_costo; }
        const { data, error } = await supabase.from("tariffe_aziendali").update(patch as never)
          .eq("id", esistenti.get(p.codice!.trim())!).eq("company_id", companyId).select("id");
        if (error) throw error;
        if (data?.length) aggiornate += 1;
      }
      // Insert a blocchi per non superare i limiti di payload.
      for (let i = 0; i < daCreare.length; i += INSERT_CHUNK) {
        const chunk = daCreare.slice(i, i + INSERT_CHUNK);
        const { error } = await supabase.from("tariffe_aziendali").insert(chunk as never);
        if (error) throw error;
        nuove += chunk.length;
      }
      toast.success(aggiornate
        ? tr("{nuove} voci nuove e {aggiornate} aggiornate (stesso codice)", { nuove: String(nuove ?? ""), aggiornate: String(aggiornate ?? "") })
        : tr("{nuove} voci importate nel listino", { nuove: String(nuove ?? "") }));
      onImported();
      onClose();
    } catch (err) {
      // Quello che è già entrato resta: lo si dice, così non si reimporta tutto creando doppioni.
      const fatte = nuove + aggiornate;
      toast.error(fatte
        ? `${tr("Importazione interrotta: {nuove} voci create e {aggiornate} aggiornate prima dell'errore.", { nuove, aggiornate })} ${testoErrore(err, "")}`.trim()
        : testoErrore(err, tr("Voci non importate.")));
      if (fatte) onImported();
    } finally {
      setImporting(false);
    }
  };

  const selectedCount = useMemo(
    () => (result?.rows ?? []).filter((r) => selected.has(r.rowIndex) && r.errors.length === 0).length,
    [result, selected],
  );

  const hasHeaderError = !!result && result.missingRequired.length > 0;
  const previewRows = (result?.rows ?? []).slice(0, MAX_PREVIEW_ROWS);

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-orange-600" />
            {tr("Importa prezziario da file")}
          </DialogTitle>
          <DialogDescription>
            {tr("Carica un prezziario o listino in CSV o Excel (.xlsx). Riconosco automaticamente le colonne")} <em>{tr("Nome")}</em>, <em>{tr("Prezzo")}</em>{tr(", e se presenti")}
            <em> {tr("Tipo")}</em>, <em>{tr("Unità")}</em>, <em>{tr("Costo")}</em> e <em>{tr("Descrizione")}</em>{tr(". Le voci importate entrano nel listino e vengono usate dal preventivatore e dal computo metrico.")}
          </DialogDescription>
        </DialogHeader>

        {/* ─── Upload + template ──────────────────────────────────────────── */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx,.xls,text/csv"
            className="hidden"
            onChange={onInputChange}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => inputRef.current?.click()}
            disabled={parsing || importing}
            className="border-orange-200 hover:bg-orange-50 hover:text-orange-700"
          >
            {parsing ? (
              <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
            ) : (
              <Upload className="h-4 w-4 mr-1.5" />
            )}
            {fileName ? tr("Cambia file") : tr("Scegli file")}
          </Button>
          {fileName && (
            <span className="text-sm text-muted-foreground truncate max-w-[260px]">
              {fileName}
            </span>
          )}
          <div className="ml-auto">
            <Button type="button" variant="ghost" size="sm" onClick={downloadTemplate}>
              <Download className="h-4 w-4 mr-1.5" />{tr("Scarica modello CSV")}
            </Button>
          </div>
        </div>

        {/* ─── Errori intestazione ────────────────────────────────────────── */}
        {hasHeaderError && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>{tr("Intestazione non riconosciuta")}</AlertTitle>
            <AlertDescription className="space-y-1">
              {result!.globalErrors.map((e, i) => <div key={i}>{e}</div>)}
              <div className="text-xs">
                {tr("Suggerimento: scarica il modello CSV qui sopra per vedere le colonne attese.")}
              </div>
            </AlertDescription>
          </Alert>
        )}

        {/* ─── Riepilogo ──────────────────────────────────────────────────── */}
        {result && !hasHeaderError && summary && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/20 px-4 py-2.5 text-sm">
            <span className="flex items-center gap-1.5 text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              {summary.valid} {tr("valide")}
            </span>
            {summary.withErrors > 0 && (
              <span className="flex items-center gap-1.5 text-rose-600">
                <AlertTriangle className="h-4 w-4" />
                {summary.withErrors} {tr("con errori")}
              </span>
            )}
            {nDuplicate > 0 && (
              <span className="text-orange-600">{tr("{duplicate} già presenti", { duplicate: String(nDuplicate ?? "") })}</span>
            )}
            {summary.withWarnings > 0 && (
              <span className="text-muted-foreground">{tr("{withWarnings} con avvisi", { withWarnings: String(summary.withWarnings ?? "") })}</span>
            )}
            <span className="ml-auto font-medium">{tr("{n} selezionate", { n: String(selectedCount ?? "") })}</span>
          </div>
        )}

        {/* ─── Anteprima ──────────────────────────────────────────────────── */}
        {result && !hasHeaderError && result.rows.length > 0 && (
          <div className="rounded-lg border overflow-hidden">
            <div className="max-h-[42vh] overflow-y-auto">
              <Table>
                <TableHeader className="sticky top-0 bg-background z-10">
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox
                        checked={allSelected}
                        onCheckedChange={toggleAll}
                        aria-label={tr("Seleziona tutte")}
                      />
                    </TableHead>
                    <TableHead>{tr("Nome")}</TableHead>
                    <TableHead className="w-28">{tr("Tipo")}</TableHead>
                    <TableHead className="w-16">UM</TableHead>
                    <TableHead className="w-24 text-right">{tr("Prezzo")}</TableHead>
                    {isAdmin && <TableHead className="w-24 text-right">{tr("Costo")}</TableHead>}
                    <TableHead className="w-24">{tr("Stato")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {previewRows.map((r) => {
                    const dup = r.errors.length === 0 && isDuplicate(r);
                    const selectable = isSelectable(r);
                    return (
                      <TableRow
                        key={r.rowIndex}
                        className={r.errors.length > 0 ? "bg-rose-50/40" : dup ? "bg-orange-50/40" : ""}
                      >
                        <TableCell>
                          <Checkbox
                            checked={selected.has(r.rowIndex)}
                            disabled={!selectable}
                            onCheckedChange={() => toggleRow(r.rowIndex)}
                            aria-label={tr("Seleziona {nome}", { nome: String(r.nome ?? "") })}
                          />
                        </TableCell>
                        <TableCell className="max-w-[260px]">
                          <div className="truncate font-medium">{r.nome || <span className="text-muted-foreground italic">—</span>}</div>
                          {(r.errors.length > 0 || r.warnings.length > 0) && (
                            <div className="mt-0.5 space-y-0.5">
                              {r.errors.map((e, i) => (
                                <div key={`e${i}`} className="text-[11px] text-rose-600 flex items-center gap-1">
                                  <AlertTriangle className="h-3 w-3 shrink-0" />{e}
                                </div>
                              ))}
                              {r.warnings.map((w, i) => (
                                <div key={`w${i}`} className="text-[11px] text-orange-600">{w}</div>
                              ))}
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary" className="text-[11px] font-normal">{r.tipo}</Badge>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{r.unitaFatturazione}</TableCell>
                        <TableCell className="text-right">{formatCurrency(r.prezzoVendita)}</TableCell>
                        {isAdmin && (
                          <TableCell className="text-right text-muted-foreground">
                            {r.costoInterno !== null ? formatCurrency(r.costoInterno) : "—"}
                          </TableCell>
                        )}
                        <TableCell>
                          {r.errors.length > 0 ? (
                            <Badge variant="destructive" className="text-[11px]">{tr("Errore")}</Badge>
                          ) : dup ? (
                            <Badge className="text-[11px] bg-orange-100 text-orange-800 border border-orange-200">{tr("Già presente")}</Badge>
                          ) : (
                            <Badge className="text-[11px] bg-emerald-100 text-emerald-800 border border-emerald-200">OK</Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            {result.rows.length > MAX_PREVIEW_ROWS && (
              <div className="px-3 py-2 text-xs text-muted-foreground border-t bg-muted/10">{tr("Mostrate le prime {MAX_PREVIEW_ROWS} di {n} righe. L'import elaborerà comunque tutte le righe selezionate.", { MAX_PREVIEW_ROWS: String(MAX_PREVIEW_ROWS ?? ""), n: result.rows.length })}</div>
            )}
          </div>
        )}

        {/* ─── Hint computo ───────────────────────────────────────────────── */}
        {!result && !parsing && (
          <div className="flex items-start gap-2 rounded-lg border bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
            <Info className="h-4 w-4 mt-0.5 shrink-0" />
            <div>
              <strong>{tr("Come funziona:")}</strong> {tr("dopo l'import le voci finiscono nel listino «Manodopera e servizi». Quando carichi un")} <strong>{tr("computo metrico")}</strong>{tr(", le lavorazioni vengono abbinate a queste voci per valorizzare automaticamente il preventivo. Non hai un file? Usa il")}
              {" "}<strong>{tr("Catalogo standard")}</strong> {tr("dal menu «Importa / Esporta».")}
            </div>
          </div>
        )}

        <DialogFooter className="gap-2">
          {result && !hasHeaderError && (
            <Button
              variant="ghost"
              onClick={() => inputRef.current?.click()}
              disabled={importing}
              className="mr-auto"
            >
              <RefreshCw className="h-4 w-4 mr-1.5" />{tr("Carica un altro file")}
            </Button>
          )}
          <Button variant="outline" onClick={onClose} disabled={importing}>{tr("Annulla")}</Button>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <Button
                    onClick={handleImport}
                    disabled={importing || selectedCount === 0}
                    className="bg-gradient-to-br from-orange-500 to-eic-amber hover:from-orange-600 hover:to-amber-500 text-white"
                  >
                    {importing ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Upload className="h-4 w-4 mr-1.5" />}
                    {tr("Importa")} {selectedCount > 0 ? tr("{n} voci", { n: String(selectedCount ?? "") }) : ""}
                  </Button>
                </span>
              </TooltipTrigger>
              {selectedCount === 0 && (
                <TooltipContent>{tr("Seleziona almeno una voce valida da importare.")}</TooltipContent>
              )}
            </Tooltip>
          </TooltipProvider>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
