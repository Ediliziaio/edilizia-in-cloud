/**
 * Sprint C — Catalogo Esteso
 * Wizard di import listini da Excel/CSV in 4 step.
 *
 *  1. Scegli cosa importi (catalogo articoli / prodotti del Listino / manodopera e servizi) e scarica il modello
 *  2. Carica il file → lettura → anteprima, errori e avvisi
 *  3. Controllo delle righe
 *  4. Conferma → chiamata Edge Function catalog-import-batch
 *
 * Parte dai prodotti del Listino visibile; il catalogo legacy resta una scelta esplicita.
 */
import { Link } from "react-router-dom";
import { useMemo, useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Download, Upload, FileSpreadsheet, AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { useAuth } from "@/contexts/AuthContext";
import {
  useCompanyCustomFields,
  type CatalogObjectType,
} from "@/hooks/useCompanyCustomFields";
import {
  downloadListinoTemplateXlsx,
  downloadListinoTemplateCsv,
  FIXED_COLUMNS,
} from "@/lib/catalogo/listinoTemplate";
import {
  DESTINAZIONI_IMPORT,
  contaElementi,
  fraseConferma,
  nomiColonneNonLette,
} from "@/lib/catalogo/destinazioniImport";
import { testoErrore } from "@/lib/impostazioni/testoErrore";
import { prezziPerImport } from '@/lib/catalogo/prezziImport';
import { Checkbox } from '@/components/ui/checkbox';
import { useQueryClient } from '@tanstack/react-query';
import {
  parseListinoFile,
  summarizeParsedRows,
  type ParsedRow,
} from "@/lib/catalogo/listinoParser";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Step = 1 | 2 | 3 | 4;

export interface ListinoImportWizardProps {
  onComplete?: (imported: number) => void;
}

export function ListinoImportWizard({ onComplete }: ListinoImportWizardProps) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;

  const [step, setStep] = useState<Step>(1);
  const [objectType, setObjectType] = useState<CatalogObjectType>("family");
  const [importaVendita, setImportaVendita] = useState(false);
  const [confermoCosti, setConfermoCosti] = useState(false);
  const [soloVendita, setSoloVendita] = useState(false);
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState(0);

  const { data: customFields = [] } = useCompanyCustomFields(objectType);

  const summary = useMemo(() => summarizeParsedRows(rows), [rows]);
  const destinazione = DESTINAZIONI_IMPORT[objectType];
  // Nell'anteprima i campi hanno il nome della colonna del modello, non la chiave interna («Prezzo Listino», non list_price).
  const nomiCampi = useMemo(() => new Map(FIXED_COLUMNS[objectType].map((c) => [c.key, c.label] as const)), [objectType]);

  /* ────────────────── Step 1 — scelta tipo + template ────────────────── */
  const handleDownloadXlsx = useCallback(async () => {
    try {
      await downloadListinoTemplateXlsx({ objectType, customFields });
      toast.success(t("Modello scaricato"));
    } catch (e: unknown) {
      toast.error(t("Non sono riuscito a scaricare il modello"), { description: testoErrore(e) });
    }
  }, [objectType, customFields, t]);

  const handleDownloadCsv = useCallback(() => {
    try {
      downloadListinoTemplateCsv({ objectType, customFields });
      toast.success(t("Modello CSV scaricato"));
    } catch (e: unknown) {
      toast.error(t("Non sono riuscito a scaricare il modello"), { description: testoErrore(e) });
    }
  }, [objectType, customFields, t]);

  /* ────────────────── Step 2 — upload + parse ────────────────── */
  const handleFileChange = useCallback(
    async (f: File | null) => {
      setFile(f);
      setConfermoCosti(false);
      setRows([]);
      if (!f) return;
      setParsing(true);
      try {
        const parsed = await parseListinoFile(f, { objectType, customFields });
        setRows(parsed);
        if (parsed.length === 0) {
          toast.warning(t("Nessuna riga rilevata nel file"));
        } else {
          toast.success(t("{n} righe lette", { n: parsed.length }));
        }
      } catch (e: unknown) {
        toast.error(t("Non riesco a leggere il file"), { description: testoErrore(e) });
      } finally {
        setParsing(false);
      }
    },
    [objectType, customFields, t],
  );

  const valide = rows.filter(r => !r.errors.length);
  const vendite = valide.filter(({normalized:r}) => r.list_price != null || r.base_price != null).length;
  const costi = valide.filter(({normalized:r}) => r.cost != null).length;
  const senzaVendita = soloVendita && !vendite;
  const uguali = objectType === "family" && !soloVendita
    ? valide.filter(({normalized:r}) => Number(r.cost) > 0 && (r.cost === r.list_price || r.cost === r.base_price)).length : 0;
  const bloccato = senzaVendita || (uguali > 0 && !confermoCosti);

  /* ────────────────── Step 4 — submit ────────────────── */
  const handleSubmit = useCallback(async () => {
    if (!companyId) {
      toast.error(t("Azienda non identificata"));
      return;
    }
    if (bloccato) return;
    const validRows = rows.filter((r) => r.errors.length === 0);
    if (!validRows.length) {
      toast.error(t("Nessuna riga valida da importare"));
      return;
    }
    setSubmitting(true);
    setProgress(5);
    try {
      const payload = {
        company_id: companyId,
        object_type: objectType,
        rows: validRows.map((r) => ({
          ...prezziPerImport(r.normalized, importaVendita, soloVendita),
          custom_field_values: r.customFieldValues,
        })),
      };
      setProgress(30);
      const { data, error } = await supabase.functions.invoke("catalog-import-batch", {
        body: payload,
      });
      setProgress(90);
      // M-I (audit): error.message di FunctionsHttpError è il generico
      // "Edge Function returned a non-2xx status code" — il motivo vero
      // è nel body via error.context.
      if (error) throw new Error(await edgeErrorMessage(error, "Import non riuscito"));
      setProgress(100);
      // M-G (audit): l'edge risponde anche con skipped/errors — prima venivano
      // ignorati e l'utente vedeva "Importati N record" anche con metà righe
      // scartate lato server (duplicati, chunk falliti).
      const result = data as {
        inserted?: number;
        updated?: number;
        skipped?: number;
        errors?: Array<{ row: number; error: string }>;
      } | null;
      const inserted = result?.inserted ?? validRows.length;
      const updated = result?.updated ?? 0;
      const skipped = result?.skipped ?? 0;
      const serverErrors = result?.errors ?? [];
      const okLabel =
        updated > 0
          ? t("Importati {elementi} nuovi · {updated} aggiornati", { elementi: contaElementi(objectType, inserted), updated })
          : t("Importati {elementi}", { elementi: contaElementi(objectType, inserted) });
      if (skipped > 0 || serverErrors.length > 0) {
        toast.warning(t("{okLabel} · {skipped} scartati", { okLabel, skipped }), {
          description: serverErrors
            .slice(0, 3)
            .map((e) => t("Riga {n}: {errore}", { n: e.row, errore: testoErrore(e.error) }))
            .join(" — ")
            .concat(serverErrors.length > 3 ? ` ${t("(+{n} altri)", { n: serverErrors.length - 3 })}` : ""),
          duration: 10000,
        });
      } else {
        toast.success(okLabel);
      }
      await queryClient.invalidateQueries({ predicate: q => /famil|articl|listino|tariff/i.test(String(q.queryKey[0])) });
      onComplete?.(inserted + updated);
      // Reset
      setStep(1);
      setImportaVendita(false); setSoloVendita(false); setConfermoCosti(false);
      setFile(null);
      setRows([]);
    } catch (e: unknown) {
      toast.error(t("Importazione non riuscita"), { description: testoErrore(e) });
    } finally {
      setSubmitting(false);
      setTimeout(() => setProgress(0), 1500);
    }
  }, [rows, objectType, companyId, onComplete, importaVendita, soloVendita, bloccato, queryClient, t]);

  /* ────────────────── Navigation guards ────────────────── */
  const canNext =
    (step === 1 && !!objectType) ||
    (step === 2 && rows.length > 0 && !parsing) ||
    (step === 3 && summary.valid > 0 && !bloccato);

  const stepLabel =
    step === 1
      ? "1 · Cosa importi e modello da compilare"
      : step === 2
      ? "2 · Caricamento del file"
      : step === 3
      ? "3 · Controllo delle righe"
      : "4 · Conferma";

  /* ────────────────── render ────────────────── */
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <div>
          <CardTitle className="text-lg">{t("Importa da un foglio Excel o CSV")}</CardTitle>
          <p className="text-xs text-muted-foreground">{stepLabel}</p>
        </div>
        <Badge variant="outline" className="shrink-0 whitespace-nowrap">{t("Passo {step} di 4", { step: String(step ?? "") })}</Badge>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* ════════ STEP 1 ════════ */}
        {(step === 1 || step === 3) && <>
            <label className="flex items-start gap-2 rounded-md border p-3 text-sm">
              <Checkbox checked={importaVendita} onCheckedChange={v => { setImportaVendita(v === true); setSoloVendita(false); setConfermoCosti(false); }} />
              <span>{t("Importa anche i prezzi di vendita dal file")}<span className="block text-xs text-muted-foreground">{t("Disattivato: carico solo i costi d'acquisto. I prezzi di vendita già presenti restano invariati.")}</span></span>
            </label>
            {importaVendita && objectType === "family" && <label className="flex items-center gap-2 rounded-md border p-3 text-sm">
              <Checkbox checked={soloVendita} onCheckedChange={v => { setSoloVendita(v === true); setConfermoCosti(false); }} />
              {t("Solo vendita · ignora la colonna Costo")}
            </label>}
        </>}
        {step === 1 && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="listino-tipo">{t("Cosa stai importando?")}</Label>
              <Select value={objectType} onValueChange={(v) => { setObjectType(v as CatalogObjectType); setRows([]); setFile(null); setImportaVendita(false); setSoloVendita(false); setConfermoCosti(false); }}>
                <SelectTrigger id="listino-tipo" aria-describedby="listino-tipo-dove">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="product">{DESTINAZIONI_IMPORT.product.nome}</SelectItem>
                  <SelectItem value="family">{DESTINAZIONI_IMPORT.family.nome}</SelectItem>
                  <SelectItem value="tariffa">{DESTINAZIONI_IMPORT.tariffa.nome}</SelectItem>
                </SelectContent>
              </Select>
              {/* Dove finiscono i dati dipende da questa scelta: si dice sempre, sotto il menu. */}
              <div id="listino-tipo-dove" className="space-y-1.5 rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground">
                <p className="font-medium text-foreground">{destinazione.dove}</p>
                {destinazione.attenzione.map((frase) => (
                  <p key={frase}>{frase}</p>
                ))}
                <details>
                  <summary className="cursor-pointer py-0.5">{t("Altri dettagli: se c'è già, colonne ignorate")}</summary>
                  <div className="mt-1 space-y-1">
                    <p>{destinazione.seEsiste}</p>
                    {destinazione.pagina && (
                      <p><Link to={destinazione.pagina} className="underline">{t("Apri «Materiali e servizi»")}</Link></p>
                    )}
                    {nomiColonneNonLette(objectType).length > 0 && (
                      <p>{t("Le colonne del modello che l'importazione non legge: {valore}.", { valore: nomiColonneNonLette(objectType).join(", ") })}</p>
                    )}
                  </div>
                </details>
              </div>
              <p className="text-xs text-muted-foreground">
                {t(customFields.length === 1
                  ? "Il modello ha le colonne fisse e i campi personalizzati configurati per questo tipo ({n} campo personalizzato)."
                  : "Il modello ha le colonne fisse e i campi personalizzati configurati per questo tipo ({n} campi personalizzati).", { n: customFields.length })}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button onClick={handleDownloadXlsx}>
                <Download className="h-4 w-4 mr-2" />
                {t("Scarica il modello Excel")}
              </Button>
              <Button variant="outline" onClick={handleDownloadCsv}>
                <Download className="h-4 w-4 mr-2" />
                {t("Modello CSV")}
              </Button>
            </div>

            <Alert>
              <FileSpreadsheet className="h-4 w-4" />
              <AlertTitle>{t("Come compilare")}</AlertTitle>
              <AlertDescription className="text-xs">
                {t("Le colonne con")} <code>*</code> {t("sono obbligatorie. Le date si scrivono AAAA-MM-GG (per esempio 2026-10-31). Nei campi a scelta usa uno dei valori ammessi: li trovi nel foglio «Istruzioni».")}
              </AlertDescription>
            </Alert>
          </div>
        )}

        {/* ════════ STEP 2 ════════ */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="listino-file">{t("File Excel (.xlsx) o CSV")}</Label>
              <Input
                id="listino-file"
                type="file"
                accept=".xlsx,.xls,.csv,text/csv"
                onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
                disabled={parsing}
              />
            </div>

            {parsing && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("Leggo il file…")}
              </div>
            )}

            {file && !parsing && rows.length > 0 && (
              <Alert>
                <CheckCircle2 className="h-4 w-4" />
                <AlertTitle>{t("{name} — {n} righe lette", { name: String(file.name ?? ""), n: rows.length })}</AlertTitle>
                <AlertDescription className="text-xs">{t("Valide: {valid} · Con errori: {withErrors} · Con avvisi: {withWarnings}", { valid: String(summary.valid ?? ""), withErrors: String(summary.withErrors ?? ""), withWarnings: String(summary.withWarnings ?? "") })}</AlertDescription>
              </Alert>
            )}
          </div>
        )}

        {step >= 3 && objectType === "family" && <div role="status" className="rounded-md border bg-muted/40 p-3 text-sm">
          {t("Prezzo Listino")} · {importaVendita ? vendite : 0} / {vendite} · {t("Costo")} · {soloVendita ? 0 : costi} / {costi}
          {step === 3 && uguali > 0 && <label className="flex items-center gap-2 py-2 text-orange-800">
            <Checkbox checked={confermoCosti} onCheckedChange={v => setConfermoCosti(v === true)} />
            {t("Confermo i costi uguali ai prezzi di vendita")} ({uguali})
          </label>}
          {senzaVendita && <p role="alert">{t("Manca il prezzo di vendita. Controlla le colonne del file.")}</p>}
        </div>}
        {/* ════════ STEP 3 ════════ */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <StatCard label={t("Righe totali")} value={summary.total} />
              <StatCard label={t("Valide")} value={summary.valid} tone="success" />
              <StatCard label={t("Con errori")} value={summary.withErrors} tone="danger" />
              <StatCard label={t("Con avvisi")} value={summary.withWarnings} tone="warn" />
            </div>

            <div className="max-h-96 overflow-auto border rounded-md">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 sticky top-0">
                  <tr>
                    <th className="p-2 text-left">#</th>
                    <th className="p-2 text-left">{t("Stato")}</th>
                    <th className="p-2 text-left">{t("Dati")}</th>
                    <th className="p-2 text-left">{t("Note")}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...rows.filter(r => r.errors.length), ...valide].slice(0, 200).map((r) => (
                    <tr key={r.rowIndex} className="border-t">
                      <td className="p-2 align-top text-muted-foreground">{r.rowIndex}</td>
                      <td className="p-2 align-top">
                        {r.errors.length > 0 ? (
                          <Badge variant="destructive">{t("Errore")}</Badge>
                        ) : r.warnings.length > 0 ? (
                          <Badge className="bg-orange-500 text-white">{t("Avviso")}</Badge>
                        ) : (
                          <Badge className="bg-emerald-500 text-white">OK</Badge>
                        )}
                      </td>
                      <td className="p-2 align-top">
                        <code className="text-[10px]">
                          {truncate(
                            Object.entries(prezziPerImport(r.normalized, importaVendita, soloVendita))
                              .filter(([, v]) => v !== null && v !== "")
                              .map(([k, v]) => `${nomiCampi.get(k) ?? k}: ${String(v)}`)
                              .join(" · "),
                            140,
                          )}
                        </code>
                        {Object.entries(r.normalized)
                          .filter(([k,v]) => v != null && v !== "" && prezziPerImport(r.normalized, importaVendita, soloVendita)[k] === null)
                          .map(([k,v]) => <del key={k} className="block text-xs text-muted-foreground">{nomiCampi.get(k) ?? k}: {String(v)}</del>)}

                      </td>
                      <td className="p-2 align-top">
                        {r.errors.map((e, i) => (
                          <div key={i} className="text-destructive">{e}</div>
                        ))}
                        {r.warnings.map((w, i) => (
                          <div key={`w${i}`} className="text-orange-700 dark:text-orange-400">
                            {w}
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))}
                  {rows.length > 200 && (
                    <tr>
                      <td colSpan={4} className="p-2 text-center text-muted-foreground">{t("… e altre {n} righe (non mostrate)", { n: rows.length - 200 })}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {summary.withErrors > 0 && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>{t("Attenzione")}</AlertTitle>
                <AlertDescription>
                  {t("Le righe con errori non verranno importate. Torna indietro per correggere il file.")}
                </AlertDescription>
              </Alert>
            )}
          </div>
        )}

        {/* ════════ STEP 4 ════════ */}
        {step === 4 && (
          <div className="space-y-4">
            <p className="rounded-md border p-3 text-sm font-medium">{soloVendita ? t("Solo vendita · ignora la colonna Costo") : importaVendita ? t("Costi e prezzi di vendita: uso le rispettive colonne del file.") : t("Solo costi d'acquisto: non creo né modifico prezzi di vendita.")}</p>
            <Alert>
              <CheckCircle2 className="h-4 w-4" />
              <AlertTitle>{t("Conferma")}</AlertTitle>
              <AlertDescription>
                <strong>{fraseConferma(objectType, summary.valid)}</strong> {destinazione.annullare}
              </AlertDescription>
            </Alert>

            {submitting && (
              <div className="space-y-2">
                <Progress value={progress} />
                <p className="text-xs text-muted-foreground">{t("Importazione in corso…")}</p>
              </div>
            )}
          </div>
        )}

        {/* ════════ Navigation ════════ */}
        <div className="flex items-center justify-between pt-2 border-t">
          <Button
            variant="ghost"
            disabled={step === 1 || submitting}
            onClick={() => setStep((s) => (s > 1 ? ((s - 1) as Step) : s))}
          >
            {t("Indietro")}
          </Button>
          {step < 4 ? (
            <Button disabled={!canNext} onClick={() => setStep((s) => ((s + 1) as Step))}>
              {t("Avanti")}
            </Button>
          ) : (
            <Button disabled={bloccato || submitting || summary.valid === 0} onClick={handleSubmit}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  {t("Importazione…")}
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4 mr-2" />
                  {t("Importa {elementi}", { elementi: contaElementi(objectType, summary.valid) })}
                </>
              )}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "success" | "danger" | "warn";
}) {
  const cls =
    tone === "success"
      ? "text-emerald-700 dark:text-emerald-300"
      : tone === "danger"
      ? "text-destructive"
      : tone === "warn"
      ? "text-orange-700 dark:text-orange-300"
      : "text-foreground";
  return (
    <div className="border rounded-md p-3">
      <div className="text-[10px] uppercase text-muted-foreground">{label}</div>
      <div className={`text-2xl font-semibold ${cls}`}>{value}</div>
    </div>
  );
}

function truncate(s: string, n: number): string {
  if (s.length <= n) return s;
  return s.slice(0, n - 1) + "…";
}
