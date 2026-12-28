import { messaggioErrore } from "@/lib/messaggioErrore";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
/**
 * BulkScheduleWizard — wizard 4-step per creare "messaggi programmati bulk".
 *
 * Non sostituisce il builder xyflow per workflow complessi: è la corsia veloce
 * per il caso d'uso più frequente:
 *   "ogni mattina alle 7 manda a TUTTI gli operai un messaggio con cosa fare".
 *
 * Output: insert in `automation_flows` con bulk_trigger_config JSONB.
 * Il runner edge function `automation-bulk-scheduler-runner` (ogni 5 min via
 * pg_cron) trova i flow dovuti, risolve i target, manda i messaggi.
 *
 * MVP: solo canale `silvio_chat` (chat in-app). Telegram/WhatsApp/Email
 * vengono mostrati come "Prossimamente" in checkbox disabled.
 */
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  RadioGroup, RadioGroupItem,
} from "@/components/ui/radio-group";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Sparkles, Users, Clock, MessageSquare, Send, ChevronRight, ChevronLeft, Bot } from "lucide-react";
import { BulkScheduleTemplateGallery } from "./BulkScheduleTemplateGallery";
import type { BulkScheduleTemplate } from "@/lib/automations/bulkScheduleTemplates";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { leggiProgrammata } from "@/lib/automations/fraseAutomazione";
import { FraseARighe } from "./FraseAutomazione";
import { ElencoMessaggi } from "./PrimaDiAccendere";

// ─── Costanti ───────────────────────────────────────────────────────────

interface SchedulePreset {
  id: string;
  label: string;
  cron: string;
  description: string;
}

const SCHEDULE_PRESETS: SchedulePreset[] = [
  { id: "every_workday_7", label: "Lun-Ven 07:00", cron: "0 7 * * 1-5", description: "Tutte le mattine lavorative alle 7:00" },
  { id: "every_day_7", label: "Ogni giorno 07:00", cron: "0 7 * * *", description: "Tutti i giorni alle 7:00 (incluso weekend)" },
  { id: "every_workday_6_30", label: "Lun-Ven 06:30", cron: "30 6 * * 1-5", description: "Mattina presto, prima dell'avvio cantiere" },
  { id: "every_monday_8", label: "Lunedì 08:00", cron: "0 8 * * 1", description: "Briefing settimanale all'inizio settimana" },
  { id: "every_friday_17", label: "Venerdì 17:00", cron: "0 17 * * 5", description: "Riepilogo fine settimana" },
  { id: "first_of_month_9", label: "1° del mese 09:00", cron: "0 9 1 * *", description: "Promemoria mensile" },
];

interface TargetPreset {
  id: string;
  label: string;
  target_type: string;
  target_value: string | null;
  icon: string;
}

const TARGET_PRESETS: TargetPreset[] = [
  { id: "all_workers", label: "Tutti gli operai", target_type: "all_workers", target_value: null, icon: "👷" },
  { id: "all_company_admins", label: "Tutti gli amministratori", target_type: "all_company_admins", target_value: null, icon: "👔" },
  { id: "role_employee", label: "Tutti i dipendenti", target_type: "role", target_value: "employee", icon: "💼" },
];

interface VariableHint {
  key: string;
  description: string;
  example: string;
}

const AVAILABLE_VARIABLES: VariableHint[] = [
  { key: "{nome}", description: "Nome dell'utente destinatario", example: "Mario" },
  { key: "{ruolo}", description: "Ruolo dell'utente", example: "company_admin" },
  { key: "{azienda}", description: "Ragione sociale dell'azienda", example: "Rossi Costruzioni Srl" },
  { key: "{data_oggi}", description: "Data corrente (lungo, italiano)", example: "lunedì 21 maggio 2026" },
  { key: "{cantiere_oggi}", description: "Cantiere assegnato oggi (per operai)", example: "ORD-2026-024 Bianchi Srl" },
  { key: "{task_oggi}", description: "Task primario in corso sul cantiere oggi", example: "Posa serramenti piano 2" },
  { key: "{ore_pianificate}", description: "Ore pianificate per oggi", example: "8 ore" },
  { key: "{operai_oggi}", description: "Operai pianificati in cantieri oggi (per admin)", example: "12" },
  { key: "{numero_cantieri_aperti}", description: "Numero commesse attive azienda", example: "12" },
  { key: "{crediti_scaduti}", description: "Totale crediti scaduti azienda", example: "€18.400 su 4 ordini" },
  { key: "{ddt_in_arrivo}", description: "Bolle in arrivo prossima settimana", example: "3" },
  { key: "{prossimi_appuntamenti}", description: "Appuntamenti prossime 48h", example: "5" },
  { key: "{meteo}", description: "Meteo cantiere oggi (richiede lat/lng company)", example: "sereno 22°C" },
];

// ─── Wizard ─────────────────────────────────────────────────────────────

interface Props {
  open: boolean;
  onClose: () => void;
  /** Un messaggio già creato: si riapre qui, perché l'editor dei flussi non ne mostra i passi. */
  daModificare?: { id: string; name: string; config: Partial<BulkScheduleTemplate["config"]> } | null;
}

export function BulkScheduleWizard({ open, onClose, daModificare = null }: Props) {
  const tr = useT();
  const { effectiveCompany, user } = useAuth();
  const qc = useQueryClient();

  // Step 0 = scelta template (opzionale, sempre prima)
  // Step 1-4 = wizard normale
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");

  // Step 1: schedule
  const [schedulePreset, setSchedulePreset] = useState<string>("every_workday_7");
  const [customCron, setCustomCron] = useState<string>("");

  // Step 2: target
  const [targetPreset, setTargetPreset] = useState<string>("all_workers");

  // Step 3: channels (multi-select con preferred order per fallback)
  const [channelSilvioChat, setChannelSilvioChat] = useState(true);
  const [channelTelegram, setChannelTelegram] = useState(false);
  const [channelWhatsapp, setChannelWhatsapp] = useState(false);
  const [channelEmail, setChannelEmail] = useState(false);

  // Step 4: template
  const [templateMode, setTemplateMode] = useState<"static" | "ai_generated">("static");
  const [templateBody, setTemplateBody] = useState(
    "Ciao {nome}, oggi sei assegnato a {cantiere_oggi} per {ore_pianificate}. Buona giornata!"
  );
  const [aiPrompt, setAiPrompt] = useState(
    "Genera un breve briefing operativo (max 200 char) per {nome} che oggi lavora a {cantiere_oggi}. Includi 1-2 cose pratiche da ricordare. Tono diretto, italiano."
  );

  // Computed cron
  const finalCron = useMemo(() => {
    if (schedulePreset === "custom") return customCron.trim();
    return SCHEDULE_PRESETS.find((p) => p.id === schedulePreset)?.cron ?? "0 7 * * 1-5";
  }, [schedulePreset, customCron]);

  // Un gruppo fuori dai tre dell'elenco (messaggi vecchi) resta quello salvato finché non se ne sceglie un altro.
  const scelto = TARGET_PRESETS.find((t) => t.id === targetPreset);
  const target = scelto ? { type: scelto.target_type, value: scelto.target_value } : daModificare?.config.target ?? { type: "all_workers", value: null };

  const reset = () => {
    setStep(0);
    setName("");
    setSchedulePreset("every_workday_7");
    setCustomCron("");
    setTargetPreset("all_workers");
    setChannelSilvioChat(true);
    setChannelTelegram(false);
    setChannelWhatsapp(false);
    setChannelEmail(false);
    setTemplateMode("static");
  };

  /**
   * Applica un template pre-fatto allo stato del wizard, poi salta allo step 1
   * (l'utente può rivedere/personalizzare prima del submit).
   */
  const applyTemplate = (t: BulkScheduleTemplate) => {
    riempi(t.name, t.config);
    setStep(1);
    toast.success(tr("Template \"{name}\" caricato", { name: String(t.name ?? "") }), {
      description: tr("Personalizza nei prossimi step o clicca direttamente Crea."),
    });
  };

  const riempi = (nome: string, c: Partial<BulkScheduleTemplate["config"]>) => {
    setName(nome);
    // Trova il preset matching della cron, altrimenti usa custom
    const matchingPreset = SCHEDULE_PRESETS.find((p) => p.cron === c.cron);
    if (matchingPreset) {
      setSchedulePreset(matchingPreset.id);
    } else {
      setSchedulePreset("custom");
      setCustomCron(c.cron ?? "");
    }
    // Target
    const matchingTarget = TARGET_PRESETS.find(
      (p) => p.target_type === c.target?.type && p.target_value === (c.target?.value ?? null),
    );
    setTargetPreset(matchingTarget?.id ?? "");
    // Channels: applica preset dal template
    setChannelSilvioChat((c.channels ?? []).some((x) => x.type === "silvio_chat"));
    setChannelTelegram((c.channels ?? []).some((x) => x.type === "telegram"));
    setChannelWhatsapp((c.channels ?? []).some((x) => x.type === "whatsapp"));
    setChannelEmail((c.channels ?? []).some((x) => x.type === "email"));
    // Template
    setTemplateMode(c.template?.mode ?? "static");
    if (c.template?.body) setTemplateBody(c.template?.body);
    if (c.template?.ai_prompt) setAiPrompt(c.template?.ai_prompt);
  };

  useEffect(() => {
    if (!open || !daModificare) return;
    // Solo quando si apre: una rilettura dell'elenco non deve cancellare quello che si sta scrivendo.
    /* eslint-disable react-hooks/set-state-in-effect */
    riempi(daModificare.name, daModificare.config);
    setStep(1);
    /* eslint-enable react-hooks/set-state-in-effect */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, daModificare?.id]);

  // La stessa configurazione si salva e si legge nel riepilogo: quello che vedi è quello che parte.
  const config = {
    type: "bulk_scheduler",
    cron: finalCron,
    timezone: "Europe/Rome",
    target,
    channels: [
      ...(channelSilvioChat ? [{ type: "silvio_chat" }] : []),
      ...(channelTelegram ? [{ type: "telegram" }] : []),
      ...(channelWhatsapp ? [{ type: "whatsapp" }] : []),
      ...(channelEmail ? [{ type: "email" }] : []),
    ],
    // Se l'utente seleziona più canali, attiva il fallback chain:
    // il runner prova il prossimo se uno fallisce.
    use_fallback: [channelSilvioChat, channelTelegram, channelWhatsapp, channelEmail].filter(Boolean).length > 1,
    template: {
      mode: templateMode,
      body: templateMode === "static" ? templateBody.trim() : "",
      ai_prompt: templateMode === "ai_generated" ? aiPrompt.trim() : undefined,
    },
    // La prima occorrenza la scrive il database quando il flusso si accende (trigger
    // zz_messaggio_programmato_prossimo_invio). Mai una data di comodo qui: il runner
    // spedisce subito tutto ciò che è scaduto, senza ricalcolare prima.
    next_run_at: null as null,
    last_run_at: null as null,
  };
  const riepilogo = leggiProgrammata(config, tr);

  const createMut = useMutation({
    mutationFn: async () => {
      if (!effectiveCompany?.id || !user?.id) throw new Error("Sessione non valida");
      if (!name.trim()) throw new Error("Dai un nome al messaggio");
      if (!finalCron.trim()) throw new Error("Schedule mancante");
      if (templateMode === "static" && !templateBody.trim()) throw new Error("Template messaggio vuoto");
      if (templateMode === "ai_generated" && !aiPrompt.trim()) throw new Error("Prompt AI vuoto");

      if (daModificare) {
        // Si rilegge adesso: tra l'apertura e il salvataggio può essere partito un invio, e l'ultima data non va persa.
        const { data: ora, error: lettura } = await supabase.from("automation_flows").select("bulk_trigger_config")
          .eq("id", daModificare.id).eq("company_id", effectiveCompany.id).single();
        if (lettura) throw lettura;
        const salvata = (ora.bulk_trigger_config ?? {}) as Record<string, unknown> & { channels?: { type: string }[] };
        const canali = (salvata.channels ?? []).map((c) => c.type);
        const stessi = canali.length === config.channels.length && config.channels.every((c) => canali.includes(c.type));
        const { next_run_at: _data, last_run_at: _ultima, ...nuova } = config;
        const { error } = await supabase.from("automation_flows").update({
          name: name.trim(),
          bulk_trigger_config: { ...salvata, ...nuova, ...(stessi ? { channels: salvata.channels } : {}) } as never,
        }).eq("id", daModificare.id).eq("company_id", effectiveCompany.id).select("id").single();
        if (error) throw error;
        return;
      }

      const { error } = await supabase.from("automation_flows").insert({
        company_id: effectiveCompany.id,
        name: name.trim(),
        description: "Messaggio programmato",
        status: "published",
        created_by: user.id,
        bulk_trigger_config: config,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      if (daModificare) toast.success(tr("Messaggio programmato aggiornato"));
      else toast.success(tr("Messaggio programmato creato"), {
        description: tr("Verrà inviato secondo lo schedule scelto."),
      });
      void qc.invalidateQueries({ queryKey: ["automation-flows"] });
      // La finestra si apre anche da Impostazioni → Notifiche, che legge il suo elenco.
      void qc.invalidateQueries({ queryKey: ["settings-notifiche-bulk-flows"] });
      reset();
      onClose();
    },
    onError: (e: Error) => {
      toast.error(tr("Errore"), { description: messaggioErrore(e) });
    },
  });

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { onClose(); reset(); } }}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-orange-500" />
            {daModificare ? tr("Modifica messaggio programmato") : tr("Nuovo messaggio programmato")}
          </DialogTitle>
          <DialogDescription>
            {tr("Manda un messaggio in automatico a un gruppo di utenti su uno schedule fisso.")}
            {/* L'esempio lo danno già i modelli qui sotto: da tablet si toglie. */}
            <span className="sm:hidden"> {tr("Es. \"ogni mattina alle 7 ai miei operai con il cantiere di oggi\".")}</span>
          </DialogDescription>
        </DialogHeader>

        {/* Progress dots — visibili solo dopo lo step 0 (galleria template) */}
        {step > 0 && (
          <>
            <div className="flex items-center gap-2 my-2">
              {[1, 2, 3, 4].map((s) => (
                <div key={s} className={cn(
                  "flex-1 h-1.5 rounded-full transition-colors",
                  s <= step ? "bg-primary" : "bg-border",
                )} />
              ))}
            </div>
            <div className="text-xs text-muted-foreground -mt-1">{tr("Step {step} di 4", { step: String(step ?? "") })}</div>
          </>
        )}

        {/* ────────── STEP 0: GALLERIA TEMPLATE ────────── */}
        {step === 0 && (
          <BulkScheduleTemplateGallery
            onSelect={applyTemplate}
            onSkip={() => setStep(1)}
          />
        )}

        {/* ────────── STEP 1: NOME + QUANDO ────────── */}
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <Label>{tr("Come si chiama questo messaggio?")}</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={tr("es. Briefing operai mattutino")}
                className="mt-1"
                autoFocus
              />
            </div>

            <div>
              <Label className="flex items-center gap-2 mb-2">
                <Clock className="h-4 w-4" /> {tr("Quando va inviato?")}
              </Label>
              {/* Da tablet due colonne: sette opzioni una sotto l'altra facevano
                  scorrere il popup. */}
              <RadioGroup value={schedulePreset} onValueChange={setSchedulePreset} className="sm:grid-cols-2">
                {SCHEDULE_PRESETS.map((p) => (
                  <label
                    key={p.id}
                    className={cn(
                      "flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors",
                      schedulePreset === p.id ? "border-primary bg-primary/5" : "border-border hover:bg-muted/60",
                    )}
                  >
                    <RadioGroupItem value={p.id} className="mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm">{tr(p.label)}</p>
                      <p className="text-xs text-muted-foreground">{tr(p.description)}</p>
                    </div>
                    {/* Il cron ripete l'etichetta in linguaggio tecnico: via da tablet. */}
                    <code className="text-[10px] text-muted-foreground mt-0.5 sm:hidden">{p.cron}</code>
                  </label>
                ))}
                <label
                  className={cn(
                    "flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors",
                    schedulePreset === "custom" ? "border-primary bg-primary/5" : "border-border hover:bg-muted/60",
                  )}
                >
                  <RadioGroupItem value="custom" className="mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm">{tr("Cron personalizzato")}</p>
                    {schedulePreset === "custom" && (
                      <Input
                        value={customCron}
                        onChange={(e) => setCustomCron(e.target.value)}
                        placeholder={tr("es. 0 7 * * 1-5")}
                        className="mt-2 font-mono text-xs"
                      />
                    )}
                  </div>
                </label>
              </RadioGroup>
            </div>
          </div>
        )}

        {/* ────────── STEP 2: A CHI ────────── */}
        {step === 2 && (
          <div className="space-y-4">
            <Label className="flex items-center gap-2 mb-2">
              <Users className="h-4 w-4" /> {tr("A chi va inviato?")}
            </Label>
            <RadioGroup value={targetPreset} onValueChange={setTargetPreset}>
              {TARGET_PRESETS.map((t) => (
                <label
                  key={t.id}
                  className={cn(
                    "flex items-center gap-3 rounded-lg border p-3 cursor-pointer",
                    targetPreset === t.id ? "border-primary bg-primary/5" : "border-border hover:bg-muted/60",
                  )}
                >
                  <RadioGroupItem value={t.id} />
                  <span className="text-2xl">{t.icon}</span>
                  <span className="font-medium text-sm flex-1">{tr(t.label)}</span>
                </label>
              ))}
            </RadioGroup>
            {/* Da tablet via: un percorso /azienda/… e «custom query» non dicono
                niente a chi usa l'app, e il builder è la pagina stessa. */}
            <p className="text-xs text-muted-foreground sm:hidden">
              {tr("Per filtri più complessi (tag specifici, sede operativa, custom query) usa il builder avanzato in /azienda/automazioni.").replace("/azienda/automazioni", effectiveCompany?.id === PLATFORM_ADMIN_COMPANY_ID ? "/admin/marketing/automazioni" : "/azienda/automazioni")}
            </p>
          </div>
        )}

        {/* ────────── STEP 3: CANALI ────────── */}
        {step === 3 && (
          <div className="space-y-4">
            <Label className="flex items-center gap-2 mb-2">
              <MessageSquare className="h-4 w-4" /> {tr("Su quali canali?")}
            </Label>
            {/* Solo da telefono; da tablet in su la riga non c'è. In parole di tutti i giorni, senza il percorso scritto come indirizzo. */}
            <p className="text-xs text-muted-foreground -mt-2 sm:hidden">
              {tr("Se scegli più canali, il messaggio parte da quello preferito dalla persona. Se quello non è disponibile, prova il successivo nel suo ordine di preferenza: ognuno lo sceglie in Impostazioni → Notifiche.")}
            </p>
            <div className="space-y-2">
              {([
                { key: "silvio_chat", emoji: "💬", label: tr("Chat Silvio (in-app)"), desc: tr("Messaggio nella chat con Silvio. Sempre disponibile per gli utenti dell'app."), descBreve: tr("Messaggio nella chat con Silvio, sempre disponibile."), checked: channelSilvioChat, setter: setChannelSilvioChat, recommended: true },
                { key: "telegram", emoji: "📱", label: "Telegram", desc: tr("Notifica push via bot Telegram. L'utente deve aver legato il proprio account al bot aziendale."), descBreve: tr("Notifica dal bot Telegram: l'utente deve aver collegato il suo account."), checked: channelTelegram, setter: setChannelTelegram, recommended: false },
                { key: "whatsapp", emoji: "💚", label: "WhatsApp", desc: tr("Via WhatsApp Business. Richiede company config (whatsapp-send edge function)."), descBreve: tr("Via WhatsApp Business: serve il numero aziendale collegato."), checked: channelWhatsapp, setter: setChannelWhatsapp, recommended: false },
                { key: "email", emoji: "📧", label: "Email", desc: tr("Email all'indirizzo del profilo (o override personale)."), descBreve: tr("All'indirizzo email del profilo."), checked: channelEmail, setter: setChannelEmail, recommended: false },
              ] as const).map((ch) => (
                <label
                  key={ch.key}
                  className={cn(
                    "flex items-center justify-between rounded-lg border p-3 cursor-pointer",
                    ch.checked ? "border-primary bg-primary/5" : "border-border hover:bg-muted/60",
                  )}
                >
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <span className="text-xl shrink-0">{ch.emoji}</span>
                    <div className="min-w-0">
                      <p className="font-medium text-sm flex items-center gap-1.5">
                        {ch.label}
                        {ch.recommended && (
                          <Badge variant="outline" className="text-[9px] h-4 bg-emerald-50 text-emerald-700 border-emerald-300">{tr("consigliato")}</Badge>
                        )}
                      </p>
                      {/* Da tablet la versione breve: quella lunga parlava di «edge
                          function» e «override» a chi usa l'app. */}
                      <p className="text-xs text-muted-foreground mt-0.5 leading-snug sm:hidden">{ch.desc}</p>
                      <p className="text-xs text-muted-foreground mt-0.5 leading-snug max-sm:hidden">{ch.descBreve}</p>
                    </div>
                  </div>
                  <Switch checked={ch.checked} onCheckedChange={ch.setter} />
                </label>
              ))}
            </div>
          </div>
        )}

        {/* ────────── STEP 4: COSA ────────── */}
        {step === 4 && (
          <div className="space-y-4">
            <Label>{tr("Cosa scrivere?")}</Label>
            <RadioGroup value={templateMode} onValueChange={(v) => setTemplateMode(v as "static" | "ai_generated")}>
              <label className={cn(
                "flex items-start gap-3 rounded-lg border p-3 cursor-pointer",
                templateMode === "static" ? "border-primary bg-primary/5" : "border-border",
              )}>
                <RadioGroupItem value="static" className="mt-0.5" />
                <div className="flex-1">
                  <p className="font-medium text-sm">{tr("Template fisso con variabili")}</p>
                  <p className="text-xs text-muted-foreground">{tr("Stesso testo per tutti, ma con")} {`{nome}`}, {`{cantiere_oggi}`}{tr(", ecc.")}</p>
                </div>
              </label>
              <label className={cn(
                "flex items-start gap-3 rounded-lg border p-3 cursor-pointer",
                templateMode === "ai_generated" ? "border-primary bg-primary/5" : "border-border",
              )}>
                <RadioGroupItem value="ai_generated" className="mt-0.5" />
                <div className="flex-1">
                  <p className="font-medium text-sm flex items-center gap-1">
                    <Bot className="h-3.5 w-3.5 text-primary" /> {tr("Silvio personalizza per ogni utente")}
                  </p>
                  <p className="text-xs text-muted-foreground">{tr("L'AI scrive un messaggio diverso a ciascuno in base ai dati (più caro)")}</p>
                </div>
              </label>
            </RadioGroup>

            {templateMode === "static" && (
              <div>
                <Label className="text-xs">{tr("Testo")}</Label>
                <TestoCheCresce
                  value={templateBody}
                  onChange={(e) => setTemplateBody(e.target.value)}
                  minRighe={4} maxAltezza={360}
                  className="mt-1"
                />
                <div className="mt-2">
                  <p className="text-[11px] text-muted-foreground mb-1">{tr("Variabili disponibili (click per inserire):")}</p>
                  <div className="flex flex-wrap gap-1">
                    {AVAILABLE_VARIABLES.map((v) => (
                      <button
                        key={v.key}
                        type="button"
                        onClick={() => setTemplateBody((b) => `${b}${b.endsWith(" ") || !b ? "" : " "}${v.key}`)}
                        className="text-[11px] px-2 py-0.5 rounded border bg-muted text-foreground hover:bg-primary/10"
                        title={`${tr(v.description)}\n${tr("Es: {esempio}", { esempio: v.example })}`}
                      >
                        {v.key}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {templateMode === "ai_generated" && (
              <div>
                <Label className="text-xs">{tr("Prompt per Silvio")}</Label>
                <Textarea
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  rows={5}
                  className="mt-1"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  {tr("Le stesse variabili sono disponibili nel prompt. Silvio le risolverà e genererà un messaggio personalizzato per ogni destinatario.")}
                </p>
              </div>
            )}
            <section className="space-y-3 border-t pt-4">
              <h3 className="text-sm font-semibold">{tr("Chi riceve cosa")}</h3>
              <FraseARighe frase={riepilogo} />
              <ElencoMessaggi messaggi={riepilogo.messaggi} />
            </section>
          </div>
        )}

        <DialogFooter className="gap-2">
          {step > 1 && (
            <Button variant="outline" onClick={() => setStep((s) => s - 1)} disabled={createMut.isPending}>
              <ChevronLeft className="h-4 w-4 mr-1" /> {tr("Indietro")}
            </Button>
          )}
          {step === 1 && !daModificare && (
            <Button variant="ghost" onClick={() => setStep(0)} disabled={createMut.isPending}>
              <ChevronLeft className="h-4 w-4 mr-1" /> {tr("Template")}
            </Button>
          )}
          <div className="flex-1" />
          {step > 0 && step < 4 && (
            <Button onClick={() => setStep((s) => s + 1)} disabled={
              (step === 1 && (!name.trim() || (schedulePreset === "custom" && !customCron.trim()))) ||
              (step === 3 && !channelSilvioChat && !channelTelegram && !channelWhatsapp && !channelEmail)
            }>
              {tr("Avanti")} <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          )}
          {step === 4 && (
            <Button onClick={() => createMut.mutate()} disabled={createMut.isPending} className="gap-2">
              <Send className="h-4 w-4" />
              {createMut.isPending ? tr("Salvataggio…") : daModificare ? tr("Salva modifiche") : tr("Crea e accendi")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
