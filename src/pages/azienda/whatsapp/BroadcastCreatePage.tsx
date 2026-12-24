// MP-FINAL — Wizard creazione broadcast 4 step.
// Step 1: nome + selezione numero commerciale (purpose=marketing)
// Step 2: template approvato + mapping variabili → campi contatto
// Step 3: segmento destinatari (tipo + stato + exclude_opt_out) con preview count
// Step 4: schedulazione (now / data/ora) + finestra oraria + riepilogo

import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { Fragment, useState, useMemo, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ArrowLeft, ArrowRight, Eye, Info, Loader2, Send, Sparkles } from "lucide-react";
import { useWhatsAppNumbers } from "@/hooks/whatsapp/useWhatsAppNumbers";
import { useWAMetaTemplates } from "@/hooks/whatsapp/useWAMetaTemplates";
import { useCreateBroadcast } from "@/hooks/whatsapp/useWABroadcasts";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useQuery } from "@tanstack/react-query";
import { useWhatsAppBase } from "./useWhatsAppBase";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** Mette pezzi di interfaccia (grassetti, numeri) al posto dei segnaposto di una frase già tradotta. */
function conPezzi(frase: string, pezzi: Record<string, ReactNode>): ReactNode[] {
  return frase.split(/(\{\w+\})/).map((p, i) => {
    const nome = /^\{(\w+)\}$/.exec(p)?.[1];
    return <Fragment key={i}>{nome && nome in pezzi ? pezzi[nome] : p}</Fragment>;
  });
}

type Step = 1 | 2 | 3 | 4;

const CONTACT_FIELD_OPTIONS = [
  { value: "nome", label: "Nome" },
  { value: "cognome", label: "Cognome" },
  { value: "telefono", label: "Telefono" },
];

export default function BroadcastCreatePage() {
  const tr = useT();
  const telefono = useIsMobile();
  const navigate = useNavigate();
  const { base: waBase } = useWhatsAppBase();
  const companyId = useEffectiveCompanyId();
  const create = useCreateBroadcast();

  const [step, setStep] = useState<Step>(1);
  const [nome, setNome] = useState("");
  const [waNumberId, setWaNumberId] = useState<string>("");
  const [templateName, setTemplateName] = useState<string>("");
  const [variableMapping, setVariableMapping] = useState<Record<string, string>>({});
  const [tipoFilter, setTipoFilter] = useState<string>("all");
  const [statoFilter, setStatoFilter] = useState<string>("");
  const [excludeOptOut, setExcludeOptOut] = useState(true);
  const [scheduleMode, setScheduleMode] = useState<"now" | "later">("now");
  const [scheduledDate, setScheduledDate] = useState<string>(() => {
    // datetime-local vuole l'ora LOCALE: toISOString() è UTC e precompilava
    // un orario 1-2 ore nel passato (broadcast "programmato" già scaduto).
    const d = new Date(Date.now() + 10 * 60_000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  });
  const [windowStart, setWindowStart] = useState("09:00");
  const [windowEnd, setWindowEnd] = useState("18:00");

  const { data: numbers, isError: numbersError } = useWhatsAppNumbers();
  const eligibleNumbers = (numbers ?? []).filter(
    (n) => n.purpose === "marketing",
  );

  const { data: templates, isError: templatesError } = useWAMetaTemplates(waNumberId || undefined, true);
  const selectedTemplate = useMemo(
    () => (templates ?? []).find((t) => t.template_name === templateName),
    [templates, templateName],
  );

  const variableIds = useMemo(() => {
    const n = selectedTemplate?.variables_count ?? 0;
    return Array.from({ length: n }, (_, i) => String(i + 1));
  }, [selectedTemplate]);

  // Preview count contatti del segmento (TUTTI quelli con telefono)
  const { data: previewCount } = useQuery({
    queryKey: ["wa", "broadcast", "preview", companyId, tipoFilter, statoFilter, excludeOptOut],
    enabled: !!companyId && step >= 3,
    queryFn: async () => {
      let q = supabase
        .from("marketing_contacts")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId!)
        .not("phone", "is", null);
      if (tipoFilter && tipoFilter !== "all") q = q.eq("tipo", tipoFilter);
      if (statoFilter) q = q.eq("stato", statoFilter);
      if (excludeOptOut) q = q.eq("opt_out", false);
      const { count, error } = await q;
      if (error) throw error;
      return count ?? 0;
    },
  });

  // FIX P1 + schema drift: conta i contatti con telefono_normalized (E.164) —
  // la STESSA condizione usata dalla RPC populate_broadcast_recipients: il
  // numero mostrato coincide con quanto verrà davvero accodato. (Prima si
  // interrogava la colonna inesistente `telefono` → 400 e wizard bloccato allo step 3.)
  const { data: previewE164Count } = useQuery({
    queryKey: ["wa", "broadcast", "preview-e164", companyId, tipoFilter, statoFilter, excludeOptOut],
    enabled: !!companyId && step >= 3,
    queryFn: async () => {
      let q = supabase
        .from("marketing_contacts")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId!)
        .not("telefono_normalized", "is", null);
      if (tipoFilter && tipoFilter !== "all") q = q.eq("tipo", tipoFilter);
      if (statoFilter) q = q.eq("stato", statoFilter);
      if (excludeOptOut) q = q.eq("opt_out", false);
      const { count, error } = await q;
      if (error) throw error;
      return count ?? 0;
    },
  });
  const phonesInvalidCount = Math.max(0, (previewCount ?? 0) - (previewE164Count ?? 0));

  const canAdvance = (): boolean => {
    if (step === 1) return !!nome.trim() && !!waNumberId;
    if (step === 2) {
      if (!templateName) return false;
      const missing = variableIds.some((v) => !variableMapping[v]);
      return !missing;
    }
    if (step === 3) return (previewE164Count ?? 0) > 0;
    if (step === 4) {
      if (scheduleMode === "later" && Number.isNaN(new Date(scheduledDate).getTime())) return false;
      return windowStart < windowEnd;
    }
    return true;
  };

  const submit = () => {
    const scheduled_at =
      scheduleMode === "now"
        ? new Date(Date.now() + 60_000).toISOString()
        : new Date(scheduledDate).toISOString();

    create.mutate(
      {
        nome,
        wa_number_id: waNumberId,
        template_name: templateName,
        template_variables: variableMapping,
        segment_filter: {
          tipo: tipoFilter === "all" ? undefined : tipoFilter,
          stato: statoFilter || undefined,
          exclude_opt_out: excludeOptOut,
        },
        scheduled_at,
        window_start: windowStart,
        window_end: windowEnd,
      },
      {
        onSuccess: () => navigate(`${waBase}?tab=broadcast`),
      },
    );
  };

  const headerSteps = [
    tr("Info base"),
    tr("Template"),
    tr("Destinatari"),
    tr("Schedulazione"),
  ];

  return (
    <div className="max-w-3xl mx-auto space-y-6 max-md:space-y-3 md:p-6">
      {telefono ? <TestataScheda titolo={tr("Nuova campagna broadcast")} icona={Send} sotto={tr("Step {step} di 4 — {nome}", { step, nome: headerSteps[step - 1] })} /> : <div>
        <h1 className="text-2xl font-semibold">{tr("Nuova campagna broadcast")}</h1>
        <p className="text-sm text-muted-foreground">{tr("Step {step} di 4 — {nome}", { step, nome: headerSteps[step - 1] })}</p>
      </div>}

      <div className="flex gap-2">
        {headerSteps.map((label, i) => {
          const idx = (i + 1) as Step;
          const state = step === idx ? "active" : step > idx ? "done" : "pending";
          return (
            <div
              key={label}
              className={`flex-1 h-2 rounded-full transition-colors ${
                state === "active"
                  ? "bg-primary"
                  : state === "done"
                  ? "bg-primary/60"
                  : "bg-muted"
              }`}
              aria-label={tr("Step {idx}: {label} — {state}", { idx, label, state })}
            />
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{headerSteps[step - 1]}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* STEP 1 */}
          {step === 1 && (
            <>
              <div className="space-y-1">
                <Label htmlFor="bc-nome">{tr("Nome campagna")}</Label>
                <Input
                  id="bc-nome"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  placeholder={tr("es. Promo primavera 2026")}
                  maxLength={80}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="bc-number">{tr("Numero WhatsApp mittente")}</Label>
                <Select value={waNumberId} onValueChange={setWaNumberId}>
                  <SelectTrigger id="bc-number">
                    <SelectValue placeholder={tr("Scegli numero...")} />
                  </SelectTrigger>
                  <SelectContent>
                    {eligibleNumbers.length === 0 && (
                      <div className="px-2 py-2 text-sm text-muted-foreground">
                        {tr("Nessun numero per marketing e invii di massa. Collega prima il WhatsApp commerciale.")}
                      </div>
                    )}
                    {numbersError && (
                      <div className="px-2 py-2 text-sm text-destructive">
                        {tr("Errore nel caricamento dei numeri.")}
                      </div>
                    )}
                    {eligibleNumbers.map((n) => (
                      <SelectItem key={n.id} value={n.id}>
                        {n.display_name ?? n.numero} ({n.purpose})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          )}

          {/* STEP 2 */}
          {step === 2 && (
            <>
              <Alert>
                <Info className="h-4 w-4" />
                <AlertDescription className="text-xs">
                  {conPezzi(tr("Solo template {stato} da Meta. Se la lista è vuota, vai in Template e clicca \"Sincronizza\"."), { stato: <b>APPROVED</b> })}
                </AlertDescription>
              </Alert>
              <div className="space-y-1">
                <Label htmlFor="bc-template">{tr("Template approvato")}</Label>
                <Select
                  value={templateName}
                  onValueChange={(v) => {
                    setTemplateName(v);
                    setVariableMapping({});
                  }}
                >
                  <SelectTrigger id="bc-template">
                    <SelectValue placeholder={tr("Scegli template...")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(templates ?? []).length === 0 && (
                      <div className="px-2 py-2 text-sm text-muted-foreground">
                        {tr("Nessun template APPROVED disponibile.")}
                      </div>
                    )}
                    {templatesError && (
                      <div className="px-2 py-2 text-sm text-destructive">
                        {tr("Errore nel caricamento dei template.")}
                      </div>
                    )}
                    {(templates ?? []).map((t) => (
                      <SelectItem key={t.id} value={t.template_name}>
                        {t.template_name} — {t.category} ({tr("{n} var", { n: t.variables_count ?? 0 })})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {selectedTemplate && variableIds.length > 0 && (
                <div className="space-y-2">
                  <Label>{tr("Mapping variabili → campo contatto")}</Label>
                  {variableIds.map((v) => (
                    <div key={v} className="flex items-center gap-2">
                      <span className="font-mono text-sm w-14 text-muted-foreground">{`{{${v}}}`}</span>
                      <Select
                        value={variableMapping[v] ?? ""}
                        onValueChange={(field) =>
                          setVariableMapping((m) => ({ ...m, [v]: field }))
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder={tr("Scegli campo...")} />
                        </SelectTrigger>
                        <SelectContent>
                          {CONTACT_FIELD_OPTIONS.map((o) => (
                            <SelectItem key={o.value} value={o.value}>
                              {tr(o.label)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </div>
              )}

              {/* MIGL: anteprima messaggio renderizzato + chip variabili mancanti */}
              {selectedTemplate && (
                <TemplatePreviewCard template={selectedTemplate} variableMapping={variableMapping} />
              )}

              {/* MIGL: CTA Silvio per aiuto configurazione */}
              {selectedTemplate && (
                <button
                  type="button"
                  onClick={() => {
                    const draft =
                      `Aiutami a configurare un broadcast WhatsApp.\n` +
                      `Template scelto: "${selectedTemplate.template_name}" (categoria ${selectedTemplate.category}, ${selectedTemplate.variables_count ?? 0} variabili).\n` +
                      (selectedTemplate.components_json ? `Schema: ${JSON.stringify(selectedTemplate.components_json).slice(0, 500)}\n` : "") +
                      `Segmento: ${tipoFilter === "all" ? "tutti i contatti" : tipoFilter}${statoFilter ? ` con stato ${statoFilter}` : ""}.\n\n` +
                      `Dimmi: (1) come mappare le variabili sui campi del contatto, ` +
                      `(2) se il template è adatto al segmento, (3) eventuali rischi GDPR/Meta da considerare.`;
                    window.dispatchEvent(new CustomEvent("silvio:open-chat", { detail: { draft } }));
                  }}
                  className="flex items-center gap-1.5 rounded-md border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-100"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {tr("Chiedi a Silvio aiuto configurazione")}
                </button>
              )}
            </>
          )}

          {/* STEP 3 */}
          {step === 3 && (
            <>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="bc-tipo">{tr("Tipo contatto (opzionale)")}</Label>
                  <Select value={tipoFilter} onValueChange={setTipoFilter}>
                    <SelectTrigger id="bc-tipo">
                      <SelectValue placeholder={tr("Tutti i tipi")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{tr("Tutti i tipi")}</SelectItem>
                      <SelectItem value="lead">Lead</SelectItem>
                      <SelectItem value="cliente_prospect">{tr("Cliente prospect")}</SelectItem>
                      <SelectItem value="cliente">{tr("Cliente")}</SelectItem>
                      <SelectItem value="lead_qualificato">{tr("Lead qualificato")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="bc-stato">{tr("Stato (opzionale)")}</Label>
                  <Input
                    id="bc-stato"
                    value={statoFilter}
                    onChange={(e) => setStatoFilter(e.target.value)}
                    placeholder={tr("es. {esempio}", { esempio: "nuovo" })}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  id="bc-exclude-optout"
                  checked={excludeOptOut}
                  onCheckedChange={setExcludeOptOut}
                />
                <Label htmlFor="bc-exclude-optout">{tr("Escludi opt-out (raccomandato)")}</Label>
              </div>
              <div className="rounded-lg border bg-muted/30 p-4">
                <p className="text-sm text-muted-foreground mb-1">{tr("Anteprima destinatari")}</p>
                <p className="text-3xl font-bold">
                  {previewE164Count ?? "…"}
                  <span className="text-sm text-muted-foreground font-normal ml-2">{tr("contatti contattabili")}</span>
                </p>
                {(previewE164Count ?? 0) === 0 && (previewCount ?? 0) > 0 && (
                  <p className="text-xs text-red-600 mt-2">
                    ⚠️ {conPezzi(tr("{n} contatti hanno telefono ma {evidenza} (es. +39 333 ...). Meta API rifiuta i numeri senza prefisso paese. Sistema il formato dei contatti prima di inviare.", { n: previewCount ?? 0 }), { evidenza: <strong>{tr("nessuno è in formato internazionale")}</strong> })}
                  </p>
                )}
                {(previewE164Count ?? 0) === 0 && (previewCount ?? 0) === 0 && (
                  <p className="text-xs text-red-600 mt-2">
                    {tr("Nessun contatto con questi filtri. Allenta i criteri.")}
                  </p>
                )}
                {phonesInvalidCount > 0 && (previewE164Count ?? 0) > 0 && (
                  <p className="text-xs text-amber-600 mt-2">
                    🟡 {conPezzi(tr("{esclusi} perché il telefono non è in formato internazionale (+39...). Meta non li accetterà. Correggi i numeri se vuoi includerli."), { esclusi: <strong>{tr("{n} contatti esclusi", { n: phonesInvalidCount })}</strong> })}
                  </p>
                )}
              </div>
            </>
          )}

          {/* STEP 4 */}
          {step === 4 && (
            <>
              <div className="space-y-2">
                <Label>{tr("Quando inviare")}</Label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant={scheduleMode === "now" ? "scelta" : "outline"}
                    onClick={() => setScheduleMode("now")}
                  >
                    {tr("Subito")}
                  </Button>
                  <Button
                    type="button"
                    variant={scheduleMode === "later" ? "scelta" : "outline"}
                    onClick={() => setScheduleMode("later")}
                  >
                    {tr("Programma")}
                  </Button>
                </div>
              </div>
              {scheduleMode === "later" && (
                <div className="space-y-1">
                  <Label htmlFor="bc-scheduled">{tr("Data e ora")}</Label>
                  <Input
                    id="bc-scheduled"
                    type="datetime-local"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                  />
                </div>
              )}
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="bc-win-start">{tr("Finestra oraria (inizio)")}</Label>
                  <Input
                    id="bc-win-start"
                    type="time"
                    value={windowStart}
                    onChange={(e) => setWindowStart(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="bc-win-end">{tr("Finestra oraria (fine)")}</Label>
                  <Input
                    id="bc-win-end"
                    type="time"
                    value={windowEnd}
                    onChange={(e) => setWindowEnd(e.target.value)}
                  />
                </div>
              </div>
              <Alert>
                <Info className="h-4 w-4" />
                <AlertDescription>
                  <div className="text-sm space-y-1">
                    <p><b>{tr("Riepilogo")}</b></p>
                    <ul className="list-disc pl-5 space-y-0.5 text-xs">
                      <li>{tr("Campagna: {nome}", { nome })}</li>
                      <li>{tr("Template: {templateName}", { templateName })}</li>
                      <li>{tr("Destinatari: ~{n} contattabili", { n: previewE164Count ?? "—" })}{phonesInvalidCount > 0 ? ` ${tr("({n} esclusi per formato telefono)", { n: phonesInvalidCount })}` : ""}</li>
                      <li>{tr("Invio: {quando}", { quando: scheduleMode === "now" ? tr("tra 1 minuto") : new Date(scheduledDate).toLocaleString(intlCampo()) })}</li>
                      <li>{tr("Finestra oraria: {windowStart}–{windowEnd}", { windowStart, windowEnd })}</li>
                    </ul>
                  </div>
                </AlertDescription>
              </Alert>
            </>
          )}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <Button
          variant="outline"
          onClick={() => {
            if (step === 1) navigate(`${waBase}?tab=broadcast`);
            else setStep((s) => (Math.max(1, s - 1) as Step));
          }}
        >
          <ArrowLeft className="mr-2 h-4 w-4" />
          {step === 1 ? tr("Annulla") : tr("Indietro")}
        </Button>

        {step < 4 && (
          <Button
            disabled={!canAdvance()}
            onClick={() => setStep((s) => ((s + 1) as Step))}
          >
            {tr("Avanti")}
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        )}
        {step === 4 && (
          <Button onClick={submit} disabled={create.isPending}>
            {create.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Send className="mr-2 h-4 w-4" />
            )}
            {tr("Conferma e invia")}
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * MIGL: anteprima messaggio renderizzato — estrae il body dal components_json
 * di Meta e sostituisce le variabili {{1}}, {{2}}, ... con [campo_mappato] o
 * con un valore di esempio. Aiuta a evitare invii con placeholder grezzi.
 */
function TemplatePreviewCard({
  template,
  variableMapping,
}: {
  template: { components_json: unknown; template_name: string; category: string | null };
  variableMapping: Record<string, string>;
}) {
  const t = useT();
  const bodyText = useMemo(() => {
    const json = template.components_json as { components?: Array<{ type?: string; text?: string }> } | null;
    if (!json?.components) return null;
    const body = json.components.find((c) => c?.type === "BODY");
    return body?.text ?? null;
  }, [template.components_json]);

  const SAMPLE_VALUES: Record<string, string> = {
    nome: "Mario",
    cognome: "Rossi",
    email: "mario.rossi@example.com",
    telefono: "+39 333 1234567",
    citta: "Milano",
    azienda: "Edilrossi S.r.l.",
  };

  const renderedBody = useMemo(() => {
    if (!bodyText) return null;
    return bodyText.replace(/\{\{\s*(\d+)\s*\}\}/g, (_match, idx: string) => {
      const field = variableMapping[idx];
      if (!field) return t("[{variabile} — non mappato]", { variabile: `{{${idx}}}` });
      return SAMPLE_VALUES[field] ?? `[${field}]`;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodyText, variableMapping, t]);

  const unmappedVars = useMemo(() => {
    if (!bodyText) return [] as string[];
    const matches = [...bodyText.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => m[1]);
    return [...new Set(matches)].filter((v) => !variableMapping[v]);
  }, [bodyText, variableMapping]);

  if (!bodyText) return null;

  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
        <Eye className="h-3.5 w-3.5" />
        {t("Anteprima messaggio (cliente di esempio: Mario Rossi)")}
      </div>
      <div className="rounded-md bg-white border border-slate-200 p-3 text-sm leading-relaxed text-slate-900 whitespace-pre-wrap font-[system-ui]">
        {renderedBody}
      </div>
      {unmappedVars.length > 0 && (
        <p className="text-[11px] text-amber-700">
          ⚠️ {unmappedVars.length === 1
            ? t("{n} variabile non mappata: {elenco}. Il messaggio arriverebbe ai destinatari con il placeholder grezzo.", { n: 1, elenco: `{{${unmappedVars[0]}}}` })
            : t("{n} variabili non mappate: {elenco}. Il messaggio arriverebbe ai destinatari con il placeholder grezzo.", { n: unmappedVars.length, elenco: unmappedVars.map((v) => `{{${v}}}`).join(", ") })}
        </p>
      )}
    </div>
  );
}
