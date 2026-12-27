import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Loader2, FileText, Settings2, Download, Check, Calendar as CalendarIcon } from "lucide-react";
import { toast } from "sonner";
import { logger } from "@/utils/logger";
import { Progress } from "@/components/ui/progress";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface FormListStepProps {
  hook: any;
  onMapFields: (formId: string, nome: string) => void;
  onScegliPagine: () => void;
}

export function FormListStep({ hook, onMapFields, onScegliPagine }: FormListStepProps) {
  const t = useT();
  const { selectedPages, callProxy, forms, mappings, updateFormStatus } = hook;
  const [metaForms, setMetaForms] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [backfillFormId, setBackfillFormId] = useState<string | null>(null);
  const [backfillMode, setBackfillMode] = useState<"all" | "since_date">("all");
  const [backfillDate, setBackfillDate] = useState<Date | undefined>(undefined);
  const [backfillProgress, setBackfillProgress] = useState<{ running: boolean; imported: number; total: number } | null>(null);
  // Con anni di campagne i moduli sono centinaia: senza una ricerca, trovarne
  // uno del 2024 vuol dire scorrere a mano.
  const [cerca, setCerca] = useState("");
  const [soloAttivi, setSoloAttivi] = useState(false);
  const [erroreMeta, setErroreMeta] = useState<string | null>(null);
  /** Pagine di cui l'elenco non è arrivato: diverso da «nessun modulo». */
  const [pagineSaltate, setPagineSaltate] = useState<string[]>([]);
  // Resta montato mentre si cambiano le pagine: vale solo l'ultimo elenco chiesto.
  const richiesta = useRef(0);

  const selectedPageIds = selectedPages.map((p: any) => p.id).sort().join(",");

  useEffect(() => {
    loadForms();
  }, [selectedPageIds]);

  const loadForms = async () => {
    const mia = ++richiesta.current;
    if (selectedPages.length === 0) { setMetaForms([]); setLoading(false); return; }
    setLoading(true);
    setErroreMeta(null);
    try {
      const allForms: any[] = [];
      const saltate: string[] = [];
      for (const page of selectedPages) {
        try {
          const result = await callProxy("get-forms", { page_asset_id: page.id });
          if (mia !== richiesta.current) return;
          if (result.errore) setErroreMeta(String(result.errore));
          const pageForms = (result.forms || []).map((f: any) => ({
            ...f,
            page_name: page.asset_name,
            page_asset_id: page.id,
          }));
          allForms.push(...pageForms);
        } catch (e: any) {
          saltate.push(page.asset_name);
          logger.error(`Error loading forms for page ${page.asset_name}:`, e);
        }
      }
      if (mia !== richiesta.current) return;
      setMetaForms(allForms);
      setPagineSaltate(saltate);
    } catch (error: any) {
      toast.error(t("Errore caricamento moduli: {message}", { message: String(error.message ?? "") }));
    } finally {
      if (mia === richiesta.current) setLoading(false);
    }
  };

  const chiave = cerca.trim().toLowerCase();
  const accesi = new Set(forms.filter((f: any) => f.status === "active").map((f: any) => f.form_id));
  const nAccesi = metaForms.filter((f: any) => accesi.has(f.id)).length;
  const daMostrare = soloAttivi ? metaForms.filter((f: any) => accesi.has(f.id)) : metaForms;
  const mostrati = chiave
    ? daMostrare.filter((f: any) =>
        String(f.name ?? "").toLowerCase().includes(chiave) ||
        String(f.id ?? "").includes(chiave) ||
        String(f.created_time ?? "").includes(chiave))
    : daMostrare;

  // Raggruppa i moduli per pagina: con più pagine collegate sulla stessa
  // integrazione (es. Green SOS ed Energia Più) l'elenco piatto mescolava i
  // moduli di tutte. Ogni pagina ha la sua intestazione col numero di moduli.
  const gruppiPagina = useMemo(() => {
    const perPagina = new Map<string, { nome: string; moduli: any[] }>();
    for (const f of mostrati) {
      const chiavePagina = String(f.page_asset_id ?? f.page_name ?? "—");
      const g = perPagina.get(chiavePagina);
      if (g) g.moduli.push(f);
      else perPagina.set(chiavePagina, { nome: f.page_name || "Pagina", moduli: [f] });
    }
    return Array.from(perPagina.values()).sort((a, b) => a.nome.localeCompare(b.nome, "it"));
  }, [mostrati]);
  const raggruppaPerPagina = gruppiPagina.length > 1;

  const isFormActive = (formId: string) => {
    return forms.some((f: any) => f.form_id === formId && f.status === "active");
  };

  const handleToggle = (form: any) => {
    const currentActive = isFormActive(form.id);
    updateFormStatus.mutate({
      formId: form.id,
      formName: form.name,
      pageAssetId: form.page_asset_id,
      status: currentActive ? "inactive" : "active",
      syncMode: "new_only",
    });
  };

  const handleBackfill = useCallback(async (formId: string) => {
    setBackfillProgress({ running: true, imported: 0, total: 0 });
    try {
      const params: any = { form_id: formId, mode: backfillMode };
      if (backfillMode === "since_date" && backfillDate) {
        params.since_date = format(backfillDate, "yyyy-MM-dd");
      }
      const result = await callProxy("backfill-leads", params);
      const imported = result.imported || 0;
      setBackfillProgress({ running: false, imported, total: imported });
      toast.success(t("{imported} lead importati con successo", { imported: String(imported ?? "") }));
    } catch (error: any) {
      toast.error(t("Errore backfill: {message}", { message: String(error.message ?? "") }));
      setBackfillProgress(null);
    } finally {
      setBackfillFormId(null);
    }
  }, [backfillMode, backfillDate, callProxy]);

  if (loading) {
    return (
      <div className="text-center py-8">
        <Loader2 className="h-5 w-5 animate-spin mx-auto mb-2" />
        <p className="text-sm text-muted-foreground">{t("Caricamento moduli Lead Ads...")}</p>
      </div>
    );
  }

  if (selectedPages.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <p className="text-sm">{t("Prima scegli da quale pagina ricevere i lead.")}</p>
        <Button type="button" size="sm" className="mt-3" onClick={onScegliPagine}>{t("Scegli le pagine")}</Button>
      </div>
    );
  }

  const avvisoSaltate = pagineSaltate.length > 0 && (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <span>{t("L'elenco dei moduli non è arrivato per: {pagine}.", { pagine: pagineSaltate.join(", ") })}</span>
      <Button type="button" size="sm" variant="outline" onClick={() => void loadForms()}>{t("Riprova")}</Button>
    </div>
  );

  if (metaForms.length === 0 && avvisoSaltate) return avvisoSaltate;

  if (metaForms.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <FileText className="h-8 w-8 mx-auto mb-2 opacity-50" />
        <p className="text-sm">{t("Nessun modulo Lead Ads trovato sulle pagine selezionate.")}</p>
        <p className="text-xs mt-1">{t("Crea un modulo Lead Ads su Facebook Ads Manager.")}</p>
      </div>
    );
  }

  const renderForm = (form: any) => {
    const active = isFormActive(form.id);
    const mappato = mappings.some((m: any) => m.form_id === form.id);
    const isBackfillTarget = backfillFormId === form.id;
    // Sotto il nome del modulo: la pagina (solo quando NON è già l'intestazione
    // del gruppo), la data di creazione e l'eventuale stato non attivo.
    const sottotitolo: string[] = [];
    if (!raggruppaPerPagina && form.page_name) sottotitolo.push(form.page_name);
    if (form.created_time) {
      sottotitolo.push(t("creato il {data}", { data: format(new Date(form.created_time), "d MMM yyyy", { locale: dateFnsCampo() }) }));
    }
    if (form.status && form.status !== "ACTIVE") sottotitolo.push(String(form.status).toLowerCase());
    return (
      <div key={form.id} className="px-4 py-3 space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:flex-nowrap">
          <Switch
            checked={active}
            data-guide-id={mostrati.length === 1 && active ? "integrazioni-meta-disattiva" : undefined}
            onCheckedChange={() => handleToggle(form)}
            disabled={updateFormStatus.isPending}
            aria-label={form.name}
          />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium truncate">{form.name}</p>
            {sottotitolo.length > 0 && (
              <p className="text-xs text-muted-foreground truncate">{sottotitolo.join(" · ")}</p>
            )}
          </div>
          <div className="flex items-center gap-1 max-sm:w-full max-sm:pl-12">
            {form.questions && (
              <span className="hidden text-xs text-muted-foreground sm:inline">{t("{n} campi", { n: form.questions.length })}</span>
            )}
            <Button
              variant="ghost"
              size="sm"
              data-guide-id={mostrati.length === 1 ? "integrazioni-meta-importa" : undefined}
              onClick={() => setBackfillFormId(isBackfillTarget ? null : form.id)}
              className="h-7 px-2 text-xs"
              title={t("Importa lead storici")}
              aria-label={t("Importa lead storici")}
            >
              <Download className="h-3 w-3" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              data-guide-id={mostrati.length === 1 ? "integrazioni-meta-mappa" : undefined}
              onClick={() => onMapFields(form.id, form.name)}
              className="h-7 px-2 text-xs"
            >
              {mappato ? <Check className="h-3 w-3 mr-1 text-emerald-600" /> : <Settings2 className="h-3 w-3 mr-1" />}
              {mappato ? t("Mappato") : t("Mappa i campi")}
            </Button>
          </div>
        </div>

        {/* Backfill panel */}
        {isBackfillTarget && (
          <div className="border rounded-lg p-3 bg-muted/30 space-y-3 ml-8">
            <p className="text-xs font-medium">{t("Importa lead storici")}</p>
            <div className="flex items-center gap-2">
              <Select value={backfillMode} onValueChange={(v) => setBackfillMode(v as any)}>
                <SelectTrigger data-guide-id="integrazioni-meta-intervallo" className="h-8 text-xs w-[160px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("Tutti i lead")}</SelectItem>
                  <SelectItem value="since_date">{t("Da una data")}</SelectItem>
                </SelectContent>
              </Select>

              {backfillMode === "since_date" && (
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm" className="h-8 text-xs gap-1">
                      <CalendarIcon className="h-3 w-3" />
                      {backfillDate ? format(backfillDate, "dd/MM/yyyy", { locale: dateFnsCampo() }) : t("Seleziona data")}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar mode="single" selected={backfillDate} onSelect={setBackfillDate} locale={it} />
                  </PopoverContent>
                </Popover>
              )}
            </div>
            <div className="flex gap-2">
              <Button size="sm" className="h-7 text-xs" data-guide-id="integrazioni-meta-avvia-importazione" onClick={() => handleBackfill(form.id)} disabled={backfillProgress?.running || (backfillMode === "since_date" && !backfillDate)}>
                {t("Avvia importazione")}
              </Button>
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setBackfillFormId(null)}>
                {t("Annulla")}
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {t("Accendi i moduli da cui vuoi ricevere i lead. Con «Mappa i campi» decidi in quale campo del CRM finisce ogni risposta: nome, email e telefono entrano comunque.")}
      </p>

      {avvisoSaltate}

      {erroreMeta && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{t("Meta ha interrotto l'elenco: {erroreMeta}. Quelli qui sotto potrebbero non essere tutti.", { erroreMeta: String(erroreMeta ?? "") })}</p>
      )}

      <div data-guide-id="integrazioni-meta-filtro-moduli" className="flex flex-wrap items-center gap-2">
        <Input
          data-guide-id="integrazioni-meta-cerca-modulo"
          value={cerca}
          onChange={(e) => setCerca(e.target.value)}
          placeholder={t("Cerca per nome, identificativo o anno (es. 2024)")}
          className="h-8 max-w-sm text-sm"
        />
        <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs font-medium">
          {[false, true].map((attivi) => (
            <button key={String(attivi)} type="button" data-guide-id={attivi ? "integrazioni-meta-attivi" : undefined} aria-pressed={soloAttivi === attivi} onClick={() => setSoloAttivi(attivi)}
              className={`rounded-md px-2.5 py-1 ${soloAttivi === attivi ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}>
              {attivi ? t("Attivi") : t("Tutti")} {attivi ? nAccesi : metaForms.length}
            </button>
          ))}
        </div>
        {chiave && <span className="text-xs text-muted-foreground">
          {t("{n} di {n2} moduli", { n: mostrati.length, n2: metaForms.length })}
        </span>}
      </div>

      {/* Backfill progress */}
      {backfillProgress?.running && (
        <div className="border rounded-lg p-3 space-y-2 bg-muted/30">
          <div className="flex items-center gap-2 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{t("Importazione lead storici in corso...")}</span>
          </div>
          <Progress value={backfillProgress.total > 0 ? (backfillProgress.imported / backfillProgress.total) * 100 : undefined} className="h-2" />
          <p className="text-xs text-muted-foreground">{t("{imported} lead importati", { imported: String(backfillProgress.imported ?? "") })}</p>
        </div>
      )}

      {backfillProgress && !backfillProgress.running && (
        <div className="border rounded-lg p-3 bg-accent/50 text-sm text-primary">{t("✓ Importazione completata: {imported} lead importati.", { imported: String(backfillProgress.imported ?? "") })}</div>
      )}

      <div className="border rounded-lg">
        {mostrati.length === 0 && !chiave && (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">{t("Nessun modulo attivo.")}</p>
        )}
        {mostrati.length === 0 && chiave && (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">{t("Nessun modulo con «{cerca}».", { cerca: String(cerca ?? "") })}</p>
        )}
        {raggruppaPerPagina
          ? gruppiPagina.map((g) => (
              <div key={g.nome}>
                <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-muted/80 px-4 py-2 text-xs font-semibold text-muted-foreground backdrop-blur">
                  <span className="truncate">{g.nome}</span>
                  <span className="shrink-0 font-normal">{t("{n} moduli", { n: g.moduli.length })}</span>
                </div>
                <div className="divide-y">{g.moduli.map(renderForm)}</div>
              </div>
            ))
          : <div className="divide-y">{mostrati.map(renderForm)}</div>}
      </div>
    </div>
  );
}
