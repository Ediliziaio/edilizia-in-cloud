/**
 * Sprint C — Catalogo Esteso
 * Import listino da PDF via AI (OpenAI GPT-4o).
 *
 * Flow:
 *  1. Upload PDF in bucket "listini-tmp" (path: <user_id>/<timestamp>-<filename>)
 *  2. Chiama Edge Function "ai-listino-extract" → ritorna righe estratte
 *  3. Mostra tabella editabile per revisione manuale
 *  4. Conferma → catalog-import-batch (come il wizard)
 *
 * Da PDF si importa solo il catalogo articoli o la manodopera e i servizi: i prodotti del Listino (`family`) si
 * importano da foglio Excel o CSV. Il tipo preselezionato resta «Catalogo articoli» (decisione D1 ancora aperta).
 */
import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { disponiPrezzi, type PrezzoLetto } from "@/lib/catalogo/prezziListinoPdf";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { testoErrore } from "@/lib/impostazioni/testoErrore";
import { DESTINAZIONI_IMPORT, contaElementi, fraseConferma } from "@/lib/catalogo/destinazioniImport";
import { useAuth } from "@/contexts/AuthContext";
import { Upload, Sparkles, AlertTriangle, CheckCircle2, Loader2, Trash2 } from "lucide-react";
import type { CatalogObjectType } from "@/hooks/useCompanyCustomFields";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { AvvisiLettura, type RiepilogoLettura } from "@/components/documenti/AvvisiLettura";

const EXTRACT_TIMEOUT_MS = 180_000;

interface AiExtractedRow {
  code?: string | null;
  name: string;
  category?: string | null;
  unit?: string | null;
  base_price?: number | null;
  list_price?: number | null;
  cost?: number | null;
  vat_rate?: number | null;
  notes?: string | null;
  /** Il prezzo è passato da «Base» a «Costo» (vedi `disponiPrezzi`). */
  spostata?: boolean;
  // Per tariffe:
  nome?: string;
  categoria?: string;
  costo_orario?: number | null;
  prezzo_orario?: number | null;
}

interface ExtractResult {
  rows: AiExtractedRow[];
  confidence: number;
  detected_supplier: string | null;
  lettura?: RiepilogoLettura;
  tokens: { input: number; output: number };
  cost_cents: number;
}

export interface ListinoAIImportProps {
  onComplete?: (imported: number) => void;
}

export function ListinoAIImport({ onComplete }: ListinoAIImportProps) {
  const t = useT();
  const { user, effectiveCompany } = useAuth();
  const userId = user?.id;
  const companyId = effectiveCompany?.id;

  const [objectType, setObjectType] = useState<CatalogObjectType>("product");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [result, setResult] = useState<ExtractResult | null>(null);
  const [rows, setRows] = useState<AiExtractedRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);

  const [prezzoLetto, setPrezzoLetto] = useState<PrezzoLetto>("costo");
  const totalCostEur = useMemo(
    () => ((result?.cost_cents ?? 0) / 100).toLocaleString("it-IT", { minimumFractionDigits: 4, maximumFractionDigits: 4 }),
    [result],
  );
  const cambiaPrezzoLetto = (come: PrezzoLetto) => {
    setPrezzoLetto(come);
    setRows((prima) => disponiPrezzi(prima, come));
  };
  const destinazione = DESTINAZIONI_IMPORT[objectType];

  /* ────────────────── Upload + Extract ────────────────── */
  const handleStart = useCallback(async () => {
    if (!file || !userId) {
      toast.error(t("Scegli un file PDF per continuare"));
      return;
    }
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      toast.error(t("Il file deve essere un PDF"));
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      toast.error(t("Il file è troppo grande: il massimo è 50 MB"));
      return;
    }

    setUploading(true);
    setProgress(10);
    const storagePath = `${userId}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9.-]/g, "_")}`;
    try {
      const { error: upErr } = await supabase.storage
        .from("listini-tmp")
        .upload(storagePath, file, { contentType: "application/pdf", upsert: true });
      if (upErr) throw upErr;
      setProgress(40);
      setUploading(false);
      setExtracting(true);

      // M-J (audit): senza timeout un'estrazione appesa lasciava lo spinner
      // all'infinito. 3 minuti copre i PDF grossi; oltre, l'edge è comunque
      // già morta per wall-clock limit.
      const extractTimeout = AbortSignal.timeout(EXTRACT_TIMEOUT_MS);
      const { data, error } = await supabase.functions.invoke("ai-listino-extract", {
        body: { storage_path: storagePath, object_type: objectType },
        signal: extractTimeout,
      });
      setProgress(90);
      if (error) {
        // La fetch abortita arriva come FunctionsFetchError generico:
        // distinguiamo il timeout per dare un messaggio utile.
        if (extractTimeout.aborted) {
          throw new Error(
            "L'estrazione ha superato i 3 minuti ed è stata interrotta. Riprova con un PDF più piccolo o con meno pagine.",
          );
        }
        // M-I (audit): error.message di FunctionsHttpError è il generico
        // "Edge Function returned a non-2xx status code" — il motivo vero
        // (PDF illeggibile, quota AI, ecc.) è nel body via error.context.
        throw new Error(await edgeErrorMessage(error, "Estrazione non riuscita"));
      }
      const res = data as ExtractResult;
      setResult(res);
      setPrezzoLetto("costo");
      setRows(objectType === "product" ? disponiPrezzi(res.rows ?? [], "costo") : res.rows ?? []);
      setProgress(100);
      toast.success(t("{n} righe lette dal PDF (affidabilità {valore}%)", { n: res.rows.length, valore: (res.confidence * 100).toFixed(0) }));
    } catch (e: unknown) {
      toast.error(t("Non sono riuscito a leggere il PDF"), { description: testoErrore(e) });
    } finally {
      // M-K (audit): il PDF temporaneo restava per sempre in listini-tmp.
      // L'edge lo ha già letto durante l'invoke: pulizia best-effort.
      void supabase.storage
        .from("listini-tmp")
        .remove([storagePath])
        .catch(() => {});
      setUploading(false);
      setExtracting(false);
      setTimeout(() => setProgress(0), 1500);
    }
  }, [file, userId, objectType]);

  /* ────────────────── Manual edit of extracted rows ────────────────── */
  const updateRow = useCallback((idx: number, patch: Partial<AiExtractedRow>) => {
    setRows((prev) => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx], ...patch };
      return copy;
    });
  }, []);

  const removeRow = useCallback((idx: number) => {
    setRows((prev) => prev.filter((_, i) => i !== idx));
  }, []);

  /* ────────────────── Import ────────────────── */
  const handleImport = useCallback(async () => {
    if (!companyId) {
      toast.error(t("Azienda non identificata"));
      return;
    }
    const validRows = rows.filter((r) => (r.name ?? r.nome ?? "").trim() !== "");
    if (!validRows.length) {
      toast.error(t("Nessuna riga valida: ogni riga deve avere un nome"));
      return;
    }
    setImporting(true);
    setProgress(10);
    try {
      const payload = {
        company_id: companyId,
        object_type: objectType,
        rows: validRows.map((r) => ({
          ...(objectType === "tariffa"
            ? {
                nome: r.nome ?? r.name,
                categoria: r.categoria ?? r.category,
                costo_orario: r.costo_orario ?? r.cost,
                prezzo_orario: r.prezzo_orario ?? r.list_price,
              }
            : {
                code: r.code,
                name: r.name,
                category: r.category,
                unit: r.unit,
                base_price: r.base_price,
                list_price: r.list_price,
                cost: r.cost,
                vat_rate: r.vat_rate,
                notes: r.notes,
              }),
          custom_field_values: {},
        })),
      };
      setProgress(40);
      const { data, error } = await supabase.functions.invoke("catalog-import-batch", { body: payload });
      setProgress(90);
      if (error) throw new Error(await edgeErrorMessage(error, "Import non riuscito"));
      const importResult = data as { inserted?: number; updated?: number } | null;
      const inserted = importResult?.inserted ?? validRows.length;
      const updated = importResult?.updated ?? 0;
      setProgress(100);
      toast.success(
        updated > 0
          ? t("Importati {elementi} nuovi dal PDF · {updated} aggiornati", { elementi: contaElementi(objectType, inserted), updated })
          : t("Importati {elementi} dal PDF", { elementi: contaElementi(objectType, inserted) }),
      );
      onComplete?.(inserted + updated);
      setResult(null);
      setRows([]);
      setFile(null);
    } catch (e: unknown) {
      toast.error(t("Importazione non riuscita"), { description: testoErrore(e) });
    } finally {
      setImporting(false);
      setTimeout(() => setProgress(0), 1500);
    }
  }, [rows, objectType, companyId, onComplete]);

  /* ────────────────── Render ────────────────── */
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-primary" />
          {t("Importa da un PDF")}
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          {t("Carica il PDF di un listino: l'AI legge le righe e te le mostra. Le controlli e le correggi prima di importare.")}
        </p>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* Controls */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="ai-tipo">{t("Cosa stai importando?")}</Label>
            <Select value={objectType} onValueChange={(v) => setObjectType(v as CatalogObjectType)}>
              <SelectTrigger id="ai-tipo" aria-describedby="ai-tipo-dove">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="product">{DESTINAZIONI_IMPORT.product.nome}</SelectItem>
                <SelectItem value="tariffa">{DESTINAZIONI_IMPORT.tariffa.nome}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="ai-pdf-file">{t("PDF del listino (massimo 50 MB)")}</Label>
            <Input
              id="ai-pdf-file"
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              disabled={uploading || extracting}
            />
          </div>
        </div>

        {/* Dove finiscono i dati dipende dalla scelta: si dice sempre, e si dice cosa il PDF non può riempire. */}
        <div id="ai-tipo-dove" className="space-y-1.5 rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">{destinazione.dove}</p>
          <p>{destinazione.seEsiste}</p>
          {destinazione.pagina && (
            <p><Link to={destinazione.pagina} className="underline">{t("Apri «Materiali e servizi»")}</Link></p>
          )}
          <p>{t("Da PDF non si importano i prodotti del Listino: per quelli serve un foglio Excel o CSV.")}</p>
        </div>

        <div className="flex gap-2">
          <Button
            onClick={handleStart}
            disabled={!file || uploading || extracting || importing}
          >
            {uploading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                {t("Caricamento…")}
              </>
            ) : extracting ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                {t("Lettura del PDF…")}
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4 mr-2" />
                {t("Leggi il PDF con l'AI")}
              </>
            )}
          </Button>
        </div>

        {(uploading || extracting || importing) && <Progress value={progress} />}

        {/* Result summary */}
        {result && (
          <Alert>
            <CheckCircle2 className="h-4 w-4" />
            <AlertTitle>{t("Lettura completata — {n} righe · affidabilità {valore}%", { n: result.rows.length, valore: (result.confidence * 100).toFixed(0) })}</AlertTitle>
            <AlertDescription className="text-xs space-y-1">
              {result.detected_supplier && <div>{t("Fornitore rilevato: {detected_supplier}", { detected_supplier: String(result.detected_supplier ?? "") })}</div>}
              <div>{t("Costo stimato della lettura: €{totalCostEur}", { totalCostEur: String(totalCostEur ?? "") })}</div>
              {result.confidence < 0.6 && (
                <div className="text-orange-700 dark:text-orange-400 flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3" /> {t("Affidabilità bassa: controlla le righe con attenzione prima di importare.")}
                </div>
              )}
            </AlertDescription>
          </Alert>
        )}

        <AvvisiLettura lettura={result?.lettura} />

        {/* Un listino del fornitore porta costi: si chiede prima di importare dove va il prezzo letto. */}
        {objectType === "product" && rows.some((r) => r.spostata || r.base_price != null) && (
          <fieldset className="space-y-1.5 rounded-md border p-3 text-xs">
            <legend className="px-1 font-medium">{t("Il prezzo letto nel PDF è:")}</legend>
            {([
              ["costo", t("quanto lo paghi (va in «Costo»)")],
              ["base", t("il tuo prezzo di vendita (va in «Base»)")],
            ] as const).map(([valore, etichetta]) => (
              <label key={valore} className="flex items-center gap-2">
                <input type="radio" name="prezzo-letto" checked={prezzoLetto === valore} onChange={() => cambiaPrezzoLetto(valore)} />
                {etichetta}
              </label>
            ))}
          </fieldset>
        )}

        {/* Editable rows table */}
        {rows.length > 0 && (
          <div className="border rounded-md max-h-[500px] overflow-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/50 sticky top-0">
                <tr>
                  <th className="p-2 text-left">#</th>
                  {objectType === "product" ? (
                    <>
                      <th className="p-2 text-left">{t("Codice")}</th>
                      <th className="p-2 text-left">{t("Descrizione *")}</th>
                      <th className="p-2 text-left">{t("Cat.")}</th>
                      <th className="p-2 text-left">UM</th>
                      <th className="p-2 text-right">{t("Base")}</th>
                      <th className="p-2 text-right">{t("Listino")}</th>
                      <th className="p-2 text-right">{t("Costo")}</th>
                      <th className="p-2 text-right">{t("IVA %")}</th>
                    </>
                  ) : (
                    <>
                      <th className="p-2 text-left">{t("Nome *")}</th>
                      <th className="p-2 text-left">{t("Categoria")}</th>
                      <th className="p-2 text-right">{t("Costo/h")}</th>
                      <th className="p-2 text-right">{t("Prezzo/h")}</th>
                    </>
                  )}
                  <th className="p-2 w-8"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, idx) => (
                  <tr key={idx} className="border-t">
                    <td className="p-1 text-muted-foreground">{idx + 1}</td>
                    {objectType === "product" ? (
                      <>
                        <td className="p-1">
                          <Input
                            className="h-7 text-xs"
                            aria-label={t("Codice, riga {idx}", { idx: idx + 1 })}
                            value={r.code ?? ""}
                            onChange={(e) => updateRow(idx, { code: e.target.value })}
                          />
                        </td>
                        <td className="p-1">
                          <Input
                            className="h-7 text-xs"
                            aria-label={t("Descrizione, riga {idx}", { idx: idx + 1 })}
                            value={r.name ?? ""}
                            onChange={(e) => updateRow(idx, { name: e.target.value })}
                          />
                        </td>
                        <td className="p-1">
                          <Input
                            className="h-7 text-xs"
                            aria-label={t("Categoria, riga {idx}", { idx: idx + 1 })}
                            value={r.category ?? ""}
                            onChange={(e) => updateRow(idx, { category: e.target.value })}
                          />
                        </td>
                        <td className="p-1">
                          <Input
                            className="h-7 text-xs w-14"
                            aria-label={t("Unità di misura, riga {idx}", { idx: idx + 1 })}
                            value={r.unit ?? ""}
                            onChange={(e) => updateRow(idx, { unit: e.target.value })}
                          />
                        </td>
                        <td className="p-1">
                          <Input
                            className="h-7 text-xs text-right w-20"
                            type="number"
                            step="0.01"
                            aria-label={t("Prezzo base, riga {idx}", { idx: idx + 1 })}
                            value={r.base_price ?? ""}
                            onChange={(e) =>
                              updateRow(idx, { base_price: e.target.value === "" ? null : Number(e.target.value) })
                            }
                          />
                        </td>
                        <td className="p-1">
                          <Input
                            className="h-7 text-xs text-right w-20"
                            type="number"
                            step="0.01"
                            aria-label={t("Prezzo di listino, riga {idx}", { idx: idx + 1 })}
                            value={r.list_price ?? ""}
                            onChange={(e) =>
                              updateRow(idx, { list_price: e.target.value === "" ? null : Number(e.target.value) })
                            }
                          />
                        </td>
                        <td className="p-1">
                          <Input
                            className="h-7 text-xs text-right w-20"
                            type="number"
                            step="0.01"
                            aria-label={t("Costo, riga {idx}", { idx: idx + 1 })}
                            value={r.cost ?? ""}
                            onChange={(e) =>
                              updateRow(idx, { cost: e.target.value === "" ? null : Number(e.target.value) })
                            }
                          />
                        </td>
                        <td className="p-1">
                          <Input
                            className="h-7 text-xs text-right w-16"
                            type="number"
                            step="0.01"
                            aria-label={t("IVA %, riga {idx}", { idx: idx + 1 })}
                            value={r.vat_rate ?? ""}
                            onChange={(e) =>
                              updateRow(idx, { vat_rate: e.target.value === "" ? null : Number(e.target.value) })
                            }
                          />
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="p-1">
                          <Input
                            className="h-7 text-xs"
                            aria-label={t("Nome, riga {idx}", { idx: idx + 1 })}
                            value={r.nome ?? r.name ?? ""}
                            onChange={(e) => updateRow(idx, { nome: e.target.value, name: e.target.value })}
                          />
                        </td>
                        <td className="p-1">
                          <Input
                            className="h-7 text-xs"
                            aria-label={t("Categoria, riga {idx}", { idx: idx + 1 })}
                            value={r.categoria ?? r.category ?? ""}
                            onChange={(e) => updateRow(idx, { categoria: e.target.value, category: e.target.value })}
                          />
                        </td>
                        <td className="p-1">
                          <Input
                            className="h-7 text-xs text-right w-20"
                            type="number"
                            step="0.01"
                            aria-label={t("Costo orario, riga {idx}", { idx: idx + 1 })}
                            value={r.costo_orario ?? r.cost ?? ""}
                            onChange={(e) =>
                              updateRow(idx, {
                                costo_orario: e.target.value === "" ? null : Number(e.target.value),
                              })
                            }
                          />
                        </td>
                        <td className="p-1">
                          <Input
                            className="h-7 text-xs text-right w-20"
                            type="number"
                            step="0.01"
                            aria-label={t("Prezzo orario, riga {idx}", { idx: idx + 1 })}
                            value={r.prezzo_orario ?? r.list_price ?? ""}
                            onChange={(e) =>
                              updateRow(idx, {
                                prezzo_orario: e.target.value === "" ? null : Number(e.target.value),
                              })
                            }
                          />
                        </td>
                      </>
                    )}
                    <td className="p-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 max-sm:h-10 max-sm:w-10"
                        onClick={() => removeRow(idx)}
                        title={t("Rimuovi riga")}
                        aria-label={t("Rimuovi la riga {idx}", { idx: idx + 1 })}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {rows.length > 0 && (
          <div className="flex items-center justify-between pt-2 border-t">
            <div className="space-y-1 text-xs text-muted-foreground">
              <Badge variant="outline">{t("{n} righe", { n: rows.length })}</Badge>
              <p>
                {fraseConferma(objectType, rows.length)} {destinazione.annullare}
              </p>
            </div>
            <Button onClick={handleImport} disabled={importing}>
              {importing ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  {t("Importazione…")}
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4 mr-2" />
                  {t("Importa {elementi}", { elementi: contaElementi(objectType, rows.length) })}
                </>
              )}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
