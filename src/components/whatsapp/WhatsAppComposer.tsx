// Composer WhatsApp CONFORME (Customer Service Window 24h) — condiviso tra
// Contatti & Lead e scheda Cliente.
//
// Regola Meta: testo libero solo se la finestra 24h è APERTA (ultimo messaggio
// del cliente < 24h fa). Fuori finestra → obbligatorio un TEMPLATE approvato.
// Questo componente:
//  - fa scegliere il NUMERO mittente (se >1 attivo),
//  - mostra lo stato della finestra 24h,
//  - in modalità "smart": testo libero se aperta, template se chiusa,
//  - delega l'invio reale al chiamante via `onSend`.

import { useEffect, useMemo, useRef, useState } from "react";
import { useConversationDraftField } from "@/hooks/useConversationDraftField";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Clock, AlertTriangle, Send, Loader2, FileText, MessageSquare } from "lucide-react";
import { useWhatsAppNumbers } from "@/hooks/whatsapp/useWhatsAppNumbers";
import { useWhatsAppWindow, useApprovedTemplates } from "@/hooks/whatsapp/useWhatsAppCompliance";
import { useWhatsAppAccess } from "@/hooks/useWhatsAppAccess";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { nomeModello } from "@/lib/whatsapp/modelli";

export interface WhatsAppSendArgs {
  idempotencyKey: string;
  waNumberId: string | null;
  content: string;
  template: { name: string; language: string; variables: string[] } | null;
}

export type WhatsAppSenderChoice = {id:string;stato:string;webhook_verified:boolean;display_name:string|null;numero:string|null};
interface Props {
  senderChoices?: WhatsAppSenderChoice[];
  /** Optional tab-local draft scope, including user, company and recipient. */
  draftKey?: string;
  phone: string | null | undefined;
  onSend: (args: WhatsAppSendArgs) => Promise<void | boolean> | void | boolean;
  isSending?: boolean;
  className?: string;
  /**
   * Valori dei campi del contatto già risolti, keyati con la stessa chiave usata
   * nella mappatura del template (es. { nome: "Mario", telefono: "+39…", "cf:<id>": "…" }).
   * Se presenti, le variabili del template vengono pre-compilate automaticamente.
   * Memoizzare nel chiamante per evitare re-render inutili.
   */
  contactFields?: Record<string, string>;
  /** Testo da iniettare nel composer (es. bozza AI). Applicato quando seedAt cambia. */
  seedText?: string;
  seedAt?: number;
  /**
   * Barra da chat (Conversazioni): una riga che cresce scrivendo, Invio
   * manda, pulsante tondo accanto — come la chat del Team. Senza, resta il
   * riquadro con il pulsante «Invia WhatsApp» sotto.
   */
  compatto?: boolean;
}

export function WhatsAppComposer({ phone, onSend, isSending, className, contactFields, seedText, seedAt, compatto, draftKey, senderChoices }: Props) {
  const tr = useT();
  const access = useWhatsAppAccess();
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const sendLock = useRef(false);
  const seededDraftVersion = useRef(0);
  const intent = useRef<{ fingerprint: string; key: string } | null>(null);
  const [localSending, setLocalSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const { data: numbers = [] } = useWhatsAppNumbers();
  const activeNumbers = useMemo(
    () => (senderChoices ?? numbers).filter((n) => n.stato === "active" && n.webhook_verified),
    [numbers,senderChoices],
  );

  const [chosenNumberId, setNumberId] = useState<string | null>(null);
  const numberId = activeNumbers.some(n => n.id === chosenNumberId) ? chosenNumberId : activeNumbers[0]?.id ?? null;

  const window24 = useWhatsAppWindow(phone, numberId);
  const isOpen = window24.data?.open ?? false;
  const windowLoading = window24.isLoading;

  const { data: templates = [] } = useApprovedTemplates(numberId);

  // Modalità: testo se finestra aperta, altrimenti template (forzato).
  const [chosenMode, setMode] = useConversationDraftField(draftKey ? `${draftKey}:mode` : undefined, "text");
  const mode = isOpen ? chosenMode : "template";

  const [text, setText] = useConversationDraftField(draftKey);
  // Inietta una bozza esterna (es. AI) quando seedAt cambia.
  useEffect(() => {
    // External AI/template drafts arrive asynchronously; apply only the explicit seed event.
    if (seedText) {
      seededDraftVersion.current += 1;
      setText(seedText.slice(0, 4096));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedAt]);
  const templateScope = draftKey ? `${draftKey}:number:${numberId ?? ""}:template` : undefined;
  const [templateDraft, setTemplateDraft] = useConversationDraftField(templateScope);
  const { templateId, vars } = useMemo<{ templateId: string; vars: string[] }>(() => {
    try {
      const value = JSON.parse(templateDraft) as { templateId?: unknown; vars?: unknown };
      if (typeof value?.templateId === "string" && Array.isArray(value.vars) && value.vars.every(item => typeof item === "string")) {
        return { templateId: value.templateId, vars: value.vars };
      }
    } catch { /* An empty or invalid stored draft starts with no selection. */ }
    return { templateId: "", vars: [] };
  }, [templateDraft]);
  const setVars = (next: (previous: string[]) => string[]) => {
    setTemplateDraft(JSON.stringify({ templateId, vars: next(vars) }));
  };

  const selectedTemplate = templates.find((t) => t.id === templateId) ?? null;
  const selectedMapping = selectedTemplate?.variable_mapping ?? null;

  // Pre-compila le variabili SOLO quando l'utente sceglie un template (non in un
  // useEffect: l'identità di `templates` cambia ad ogni refetch e sovrascriverebbe
  // i valori già digitati dall'operatore).
  const handlePickTemplate = (id: string) => {
    const tpl = templates.find((t) => t.id === id);
    const count = tpl?.variables_count ?? 0;
    const mapping = tpl?.variable_mapping ?? null;
    const values = Array.from({ length: count }, (_, i) => {
      const key = mapping?.[String(i + 1)];
      return key && contactFields ? (contactFields[key] ?? "") : "";
    });
    setTemplateDraft(JSON.stringify({ templateId: id, vars: values }));
  };

  const noActiveNumber = activeNumbers.length === 0;

  const canSend =
    access.overlaySend && !isSending && !localSending && !windowLoading && !!phone && !!numberId && activeNumbers.some(n => n.id === numberId) &&
    (mode === "text"
      ? text.trim().length > 0
      : !!selectedTemplate && vars.length === selectedTemplate.variables_count && vars.every((v) => v.trim().length > 0));

  const handleSend = async () => {
    if (!canSend || sendLock.current) return;
    sendLock.current = true;
    setLocalSending(true);
    setSendError(null);
    const fingerprint = JSON.stringify([phone, numberId, mode, text.trim(), templateId, vars]);
    if (intent.current?.fingerprint !== fingerprint) intent.current = { fingerprint, key: crypto.randomUUID() };
    const idempotencyKey = intent.current.key;
    const sendingDraftVersion = seededDraftVersion.current;
    try {
      let accepted: void | boolean;
      if (mode === "template" && selectedTemplate) {
        accepted = await onSend({
        idempotencyKey,
        waNumberId: numberId,
        content: `📋 ${selectedTemplate.template_name}`,
        template: {
          name: selectedTemplate.template_name,
          language: selectedTemplate.template_language,
          variables: vars,
        },
      });
      } else {
        accepted = await onSend({ idempotencyKey, waNumberId: numberId, content: text.trim(), template: null });
      }
      if (accepted !== true) throw new Error(tr("Invio non confermato. Il testo è conservato: verifica la conversazione prima di riprovare."));
      intent.current = null;
      // A new AI draft may arrive while the previous send is awaiting its receipt.
      if (seededDraftVersion.current === sendingDraftVersion) {
        setText("");
        setTemplateDraft("");
        if (areaRef.current) areaRef.current.style.height = "";
      }
    } catch (error) {
      setSendError(error instanceof Error ? error.message : tr("Invio non confermato. Il testo è conservato."));
    } finally {
      sendLock.current = false;
      setLocalSending(false);
    }
  };

  if (noActiveNumber) {
    return (
      // Mobile: una riga sola (erano quattro righe in un riquadro).
      <Alert className={cn(className, "max-sm:py-2 max-sm:[&>svg]:top-2")}>
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription className="text-xs max-sm:text-[11px]">
          {tr("Nessun numero WhatsApp attivo")}<span className="max-sm:hidden">{tr(". Collega/attiva un numero nel Centro WhatsApp per inviare messaggi.")}</span>
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className={`${compatto ? "space-y-1.5" : "space-y-2"} ${className ?? ""}`}>
      {sendError && <p role="alert" className="text-xs text-destructive break-words">{sendError}</p>}
      {/* Numero mittente e «testo o modello»; sotto, in chiaro, se si può scrivere liberamente e fino a quando. */}
      <div className="flex flex-wrap items-center gap-2">
        {activeNumbers.length > 1 && (
          <Select value={numberId ?? undefined} onValueChange={setNumberId} disabled={localSending || isSending}>
            <SelectTrigger className="h-7 w-auto min-w-[160px] text-xs">
              <SelectValue placeholder={tr("Numero mittente")} />
            </SelectTrigger>
            <SelectContent>
              {activeNumbers.map((n) => (
                <SelectItem key={n.id} value={n.id} className="text-xs">
                  {n.display_name || n.numero || tr("Numero")} — {n.numero}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {/* Testo o modello: si sceglie solo quando si può scrivere liberamente. */}
        {isOpen && !windowLoading && (
          <div className="inline-flex rounded-md border bg-muted/40 p-0.5 text-xs">
            <button
              type="button"
              disabled={localSending || isSending}
              onClick={() => setMode("text")}
              className={`flex items-center gap-1 rounded px-2 py-1 ${mode === "text" ? "bg-background shadow-sm" : "text-muted-foreground"}`}
            >
              <MessageSquare className="h-3 w-3" /> {tr("Testo libero")}
            </button>
            <button
              type="button"
              disabled={localSending || isSending}
              onClick={() => setMode("template")}
              className={`flex items-center gap-1 rounded px-2 py-1 ${mode === "template" ? "bg-background shadow-sm" : "text-muted-foreground"}`}
            >
              <FileText className="h-3 w-3" /> {tr("Modello")}
            </button>
          </div>
        )}
      </div>

      <p role="status" className={cn("flex items-start gap-1.5 text-xs leading-snug", windowLoading ? "text-muted-foreground" : isOpen ? "text-emerald-700 dark:text-emerald-300" : "text-orange-700 dark:text-orange-300")}>
        <Clock aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />
        <span>
          {windowLoading
            ? tr("Controllo se puoi scrivere liberamente…")
            : !isOpen
              ? tr("Il cliente non scrive da più di 24 ore: WhatsApp accetta solo un modello approvato. Appena risponde, puoi scrivere liberamente.")
              : window24.data?.hoursLeft == null
                ? tr("Puoi scrivere liberamente.")
                : window24.data.hoursLeft < 1
                  ? tr("Puoi scrivere liberamente ancora per meno di un'ora, poi serve un modello approvato.")
                  : tr("Puoi scrivere liberamente ancora per circa {n} ore, poi serve un modello approvato.", { n: window24.data.hoursLeft })}
        </span>
      </p>

      {/* Corpo: testo libero oppure modello */}
      {mode === "text" && compatto ? (
        <div className="flex items-end gap-2">
          <textarea
            disabled={localSending || isSending}
            ref={areaRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onInput={(e) => {
              const el = e.currentTarget;
              el.style.height = "auto";
              el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleSend();
              }
            }}
            rows={1}
            enterKeyHint="send"
            placeholder={tr("Scrivi un messaggio")}
            maxLength={4096}
            className="block w-full resize-none rounded-xl border border-blue-200 bg-slate-50 px-3 py-2 text-base md:text-[14px] leading-snug focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:border-transparent dark:bg-[#2a3942] dark:border-blue-900/40"
          />
          <Button
            size="icon"
            onClick={handleSend}
            disabled={!canSend}
            aria-label={tr("Invia WhatsApp")}
            className="h-10 w-10 shrink-0 rounded-full bg-[#00a884] text-white hover:bg-[#019173]"
          >
            {isSending || localSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      ) : mode === "text" ? (
        <Textarea
          disabled={localSending || isSending}
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          placeholder={tr("Scrivi il messaggio WhatsApp…")}
          maxLength={4096}
        />
      ) : (
        <div className="space-y-2">
          <div className="space-y-1">
            <Select value={templateId ?? undefined} onValueChange={handlePickTemplate} disabled={localSending || isSending}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder={templates.length ? tr("Scegli un modello approvato…") : tr("Nessun modello approvato")} />
              </SelectTrigger>
              <SelectContent>
                {templates.map((t) => (
                  <SelectItem key={t.id} value={t.id} className="text-xs">
                    {nomeModello(t.template_name)}{t.template_language !== "it" ? ` · ${t.template_language}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {templates.length === 0 && (
              <p className="text-[11px] text-muted-foreground">
                {tr("Nessun modello approvato. Creane uno in WhatsApp → Modelli: lo approva Meta.")}
              </p>
            )}
          </div>

          {selectedTemplate && selectedTemplate.variables_count > 0 && (
            <div className="space-y-1.5">
              {vars.map((v, i) => {
                const mappedKey = selectedMapping?.[String(i + 1)];
                return (
                  <div key={i} className="space-y-0.5">
                    <Label className="text-[11px] text-muted-foreground">
                      {tr("Variabile")}{` {{${i + 1}}}`}
                      {mappedKey ? ` ${tr("· compilata dal contatto")}` : ""}
                    </Label>
                    <Input
                      disabled={localSending || isSending}
                      value={v}
                      onChange={(e) => setVars((prev) => prev.map((x, j) => (j === i ? e.target.value : x)))}
                      placeholder={`${tr("Valore")} {{${i + 1}}}`}
                      className="h-9 text-base sm:h-8 sm:text-xs"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {!(compatto && mode === "text") && (
        <div className="flex justify-end">
          <Button size="sm" onClick={handleSend} disabled={!canSend} className="gap-1.5">
            {isSending || localSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {tr("Invia WhatsApp")}
          </Button>
        </div>
      )}
    </div>
  );
}
