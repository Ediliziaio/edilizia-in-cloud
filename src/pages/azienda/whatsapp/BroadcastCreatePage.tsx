// Un messaggio a molte persone, in quattro passi: chi lo manda, cosa dice, a chi arriva, quando parte.
// Il telefono con l'anteprima resta sempre accanto (sotto, dove non c'è posto) e prima di programmare si
// rilegge tutto: messaggio, numero di persone, orario, chi paga Meta. Niente parte senza quella conferma.

import { TestataScheda } from "@/components/orders/TestataScheda";
import { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowLeft, ArrowRight, Check, Loader2, Send, Sparkles } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { AnteprimaTelefono, messaggioDaModello } from "@/components/whatsapp/AnteprimaTelefono";
import { categoriaModello, nomeModello } from "@/lib/whatsapp/modelli";
import { cn } from "@/lib/utils";
import { useWhatsAppNumbers } from "@/hooks/whatsapp/useWhatsAppNumbers";
import { useWAMetaTemplates } from "@/hooks/whatsapp/useWAMetaTemplates";
import { useCreateBroadcast } from "@/hooks/whatsapp/useWABroadcasts";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useQuery } from "@tanstack/react-query";
import { useWhatsAppBase } from "./useWhatsAppBase";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

type Step = 1 | 2 | 3 | 4;

const CONTACT_FIELD_OPTIONS = [
  { value: "nome", label: "Nome" },
  { value: "cognome", label: "Cognome" },
  { value: "telefono", label: "Telefono" },
];
/** Chi legge l'anteprima vede un messaggio vero, con un cliente inventato. */
const ESEMPIO: Record<string, string> = { nome: "Mario", cognome: "Rossi", telefono: "+39 333 1234567" };
const AVVISO = "text-xs text-orange-700 dark:text-orange-300";

export default function BroadcastCreatePage() {
  const tr = useT();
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

  const passi = [tr("Chi scrive"), tr("Messaggio"), tr("Destinatari"), tr("Quando")];
  const mittente = eligibleNumbers.find((n) => n.id === waNumberId);
  const nomeMittente = mittente?.display_name ?? mittente?.numero ?? null;
  const persone = previewE164Count ?? 0;
  const quante = persone.toLocaleString(intlCampo());
  const quando = scheduleMode === "now" ? tr("tra 1 minuto") : new Date(scheduledDate).toLocaleString(intlCampo(), { dateStyle: "medium", timeStyle: "short" });

  const messaggio = selectedTemplate ? messaggioDaModello(selectedTemplate.components_json) : {};
  // Dove il campo non è ancora scelto resta lo spazio da riempire: si vede subito cosa manca.
  const conEsempio = (testo?: string) => testo?.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, n: string) => ESEMPIO[variableMapping[n]] ?? "______");
  const anteprima = (
    <div className="space-y-2">
      <AnteprimaTelefono mittente={nomeMittente} vuoto={tr("Scegli un modello: qui vedi il messaggio come arriva.")}
        messaggio={{ ...messaggio, titolo: conEsempio(messaggio.titolo), testo: conEsempio(messaggio.testo) }} />
      {selectedTemplate && <p className="text-center text-xs text-muted-foreground">{tr("Esempio con un cliente inventato, Mario Rossi.")}</p>}
    </div>
  );

  const chiediASilvio = () => {
    if (!selectedTemplate) return;
    const draft =
      `Aiutami a configurare un broadcast WhatsApp.\n` +
      `Template scelto: "${selectedTemplate.template_name}" (categoria ${selectedTemplate.category}, ${selectedTemplate.variables_count ?? 0} variabili).\n` +
      (selectedTemplate.components_json ? `Schema: ${JSON.stringify(selectedTemplate.components_json).slice(0, 500)}\n` : "") +
      `Segmento: ${tipoFilter === "all" ? "tutti i contatti" : tipoFilter}${statoFilter ? ` con stato ${statoFilter}` : ""}.\n\n` +
      `Dimmi: (1) come mappare le variabili sui campi del contatto, ` +
      `(2) se il template è adatto al segmento, (3) eventuali rischi GDPR/Meta da considerare.`;
    window.dispatchEvent(new CustomEvent("silvio:open-chat", { detail: { draft } }));
  };

  return (
    <div className="eic-workspace mx-auto max-w-5xl space-y-3">
      <TestataScheda titolo={tr("Nuovo invio di massa")} icona={Send} />

      <ol className="grid grid-cols-4 gap-2" aria-label={tr("Passi")}>
        {passi.map((nomePasso, i) => {
          const n = (i + 1) as Step;
          const fatto = step > n, qui = step === n;
          return (
            <li key={nomePasso}>
              {/* Si torna indietro toccando un passo già fatto; avanti solo con «Avanti», che controlla. */}
              <button type="button" disabled={!fatto} aria-current={qui ? "step" : undefined} onClick={() => setStep(n)}
                className={cn("flex w-full items-center gap-2 border-t-2 pt-2 text-left text-sm max-md:flex-col max-md:items-start max-md:gap-0.5 max-md:text-xs",
                  qui ? "border-orange-500 font-semibold" : fatto ? "border-orange-300 text-foreground hover:text-orange-700 dark:border-orange-500/50 dark:hover:text-orange-300" : "border-border text-muted-foreground")}>
                {fatto ? <Check aria-hidden="true" className="size-4 text-orange-600 dark:text-orange-300" /> : <span className="tabular-nums">{n}.</span>}
                <span>{nomePasso}</span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card>
          <CardContent className="space-y-4 p-4 md:p-5">
            {step === 1 && (
              <>
                <div className="space-y-1">
                  <Label htmlFor="bc-nome">{tr("Nome dell'invio")}</Label>
                  <Input id="bc-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder={tr("es. Promo primavera 2026")} maxLength={80} />
                  <p className="text-xs text-muted-foreground">{tr("Lo vedi solo tu, per ritrovarlo.")}</p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="bc-number">{tr("Da quale numero")}</Label>
                  <Select value={waNumberId} onValueChange={setWaNumberId}>
                    <SelectTrigger id="bc-number"><SelectValue placeholder={tr("Scegli numero...")} /></SelectTrigger>
                    <SelectContent>
                      {eligibleNumbers.map((n) => (
                        <SelectItem key={n.id} value={n.id}>{[n.display_name, n.numero].filter(Boolean).join(" · ")}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {numbersError ? <p role="alert" className="text-xs text-destructive">{tr("Errore nel caricamento dei numeri.")}</p>
                    : numbers && eligibleNumbers.length === 0 && <p className={AVVISO}>{tr("Nessun numero per marketing e invii di massa. Collega prima il WhatsApp commerciale.")}</p>}
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <div className="space-y-1">
                  <Label htmlFor="bc-template">{tr("Modello di messaggio")}</Label>
                  <Select value={templateName} onValueChange={(v) => { setTemplateName(v); setVariableMapping({}); }}>
                    <SelectTrigger id="bc-template"><SelectValue placeholder={tr("Scegli un modello approvato…")} /></SelectTrigger>
                    <SelectContent>
                      {(templates ?? []).map((t) => (
                        <SelectItem key={t.id} value={t.template_name}>{nomeModello(t.template_name)} · {tr(categoriaModello(t.category))}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {templatesError ? <p role="alert" className="text-xs text-destructive">{tr("Modelli non caricati. Riapri la pagina per riprovare.")}</p>
                    : templates && templates.length === 0
                      ? <p className={AVVISO}>{tr("Nessun modello approvato su questo numero: creane uno in Modelli e aspetta il sì di Meta.")}</p>
                      : <p className="text-xs text-muted-foreground">{tr("A chi non ti ha scritto nelle ultime 24 ore WhatsApp accetta solo messaggi già approvati da Meta.")}</p>}
                </div>
                {selectedTemplate && variableIds.length > 0 && (
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium">{tr("Cosa scrivere negli spazi vuoti")}</legend>
                    {variableIds.map((v) => (
                      <div key={v} className="flex items-center gap-2">
                        <Label htmlFor={`bc-var-${v}`} className="w-20 shrink-0 text-muted-foreground">{tr("Spazio {n}", { n: v })}</Label>
                        <Select value={variableMapping[v] ?? ""} onValueChange={(campo) => setVariableMapping((m) => ({ ...m, [v]: campo }))}>
                          <SelectTrigger id={`bc-var-${v}`}><SelectValue placeholder={tr("Scegli campo...")} /></SelectTrigger>
                          <SelectContent>
                            {CONTACT_FIELD_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{tr(o.label)}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </div>
                    ))}
                  </fieldset>
                )}
                {selectedTemplate && (
                  <Button type="button" variant="outline" size="sm" onClick={chiediASilvio}>
                    <Sparkles className="mr-2 h-4 w-4" />{tr("Chiedi a Silvio")}
                  </Button>
                )}
              </>
            )}

            {step === 3 && (
              <>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="bc-tipo">{tr("Tipo contatto (opzionale)")}</Label>
                    <Select value={tipoFilter} onValueChange={setTipoFilter}>
                      <SelectTrigger id="bc-tipo"><SelectValue placeholder={tr("Tutti i tipi")} /></SelectTrigger>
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
                    <Input id="bc-stato" value={statoFilter} onChange={(e) => setStatoFilter(e.target.value)} placeholder={tr("es. {esempio}", { esempio: "nuovo" })} />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Switch id="bc-exclude-optout" checked={excludeOptOut} onCheckedChange={setExcludeOptOut} />
                  <Label htmlFor="bc-exclude-optout">{tr("Salta chi ha chiesto di non ricevere messaggi (consigliato)")}</Label>
                </div>
                <div role="status" className="border-t pt-4">
                  <p className="text-3xl font-bold tabular-nums">{previewE164Count == null ? "…" : quante}</p>
                  <p className="text-sm text-muted-foreground">{tr("persone riceveranno il messaggio")}</p>
                  {previewE164Count === 0 && previewCount === 0 && <p className={cn(AVVISO, "mt-2")}>{tr("Nessun contatto con questi filtri. Allenta i criteri.")}</p>}
                  {previewE164Count != null && phonesInvalidCount > 0 && (
                    <p className={cn(AVVISO, "mt-2")}>{tr("{n} contatti restano fuori: il telefono non ha il prefisso del Paese (es. +39). Correggilo nella loro scheda per includerli.", { n: phonesInvalidCount })}</p>
                  )}
                </div>
              </>
            )}

            {step === 4 && (
              <>
                <div className="space-y-2">
                  <Label>{tr("Quando inviare")}</Label>
                  <div className="flex gap-2">
                    <Button type="button" variant={scheduleMode === "now" ? "scelta" : "outline"} aria-pressed={scheduleMode === "now"} onClick={() => setScheduleMode("now")}>{tr("Subito")}</Button>
                    <Button type="button" variant={scheduleMode === "later" ? "scelta" : "outline"} aria-pressed={scheduleMode === "later"} onClick={() => setScheduleMode("later")}>{tr("Programma")}</Button>
                  </div>
                </div>
                {scheduleMode === "later" && (
                  <div className="space-y-1">
                    <Label htmlFor="bc-scheduled">{tr("Data e ora")}</Label>
                    <Input id="bc-scheduled" type="datetime-local" value={scheduledDate} onChange={(e) => setScheduledDate(e.target.value)} />
                  </div>
                )}
                <div className="space-y-1">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="bc-win-start">{tr("Manda solo dalle")}</Label>
                      <Input id="bc-win-start" type="time" value={windowStart} onChange={(e) => setWindowStart(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="bc-win-end">{tr("alle")}</Label>
                      <Input id="bc-win-end" type="time" value={windowEnd} onChange={(e) => setWindowEnd(e.target.value)} />
                    </div>
                  </div>
                  {windowStart >= windowEnd && <p className={AVVISO}>{tr("L'ora di fine deve venire dopo quella di inizio.")}</p>}
                </div>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 border-t pt-4 text-sm [&>dd]:font-medium [&>dt]:text-muted-foreground">
                  <dt>{tr("Da quale numero")}</dt><dd className="break-words">{nomeMittente}</dd>
                  <dt>{tr("Messaggio")}</dt><dd className="break-words">{nomeModello(templateName)}</dd>
                  <dt>{tr("Persone")}</dt><dd className="tabular-nums">{quante}</dd>
                  <dt>{tr("Parte")}</dt><dd>{quando}, {tr("dalle {inizio} alle {fine}", { inizio: windowStart, fine: windowEnd })}</dd>
                  <dt>{tr("Costo")}</dt><dd>{tr("Ogni messaggio consegnato lo addebita Meta sul tuo account e scala il credito WhatsApp dell'app.")} <a className="whitespace-nowrap underline underline-offset-2" href="https://business.whatsapp.com/products/platform-pricing" target="_blank" rel="noreferrer">{tr("Vedi le tariffe Meta")}</a></dd>
                </dl>
              </>
            )}
          </CardContent>
        </Card>
        <div className={cn("lg:sticky lg:top-4", (step === 1 || step === 3) && "max-lg:hidden")}>{anteprima}</div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <Button variant="outline" onClick={() => { if (step === 1) navigate(`${waBase}?tab=broadcast`); else setStep((s) => Math.max(1, s - 1) as Step); }}>
          <ArrowLeft className="mr-2 h-4 w-4" />{step === 1 ? tr("Annulla") : tr("Indietro")}
        </Button>
        {step < 4 ? (
          <Button disabled={!canAdvance()} onClick={() => setStep((s) => (s + 1) as Step)}>{tr("Avanti")}<ArrowRight className="ml-2 h-4 w-4" /></Button>
        ) : (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button disabled={!canAdvance() || persone === 0 || create.isPending}>
                {create.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}{tr("Rivedi e conferma")}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{persone === 1 ? tr("Mandare il messaggio a 1 persona?") : tr("Mandare il messaggio a {n} persone?", { n: quante })}</AlertDialogTitle>
                <AlertDialogDescription>
                  {tr("Parte {quando}. Puoi fermarlo quando vuoi: chi l'ha già ricevuto resta. Ogni messaggio si paga.", { quando })}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{tr("Indietro")}</AlertDialogCancel>
                <AlertDialogAction onClick={submit}>{persone === 1 ? tr("Conferma per 1 persona") : tr("Conferma per {n} persone", { n: quante })}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </div>
  );
}
