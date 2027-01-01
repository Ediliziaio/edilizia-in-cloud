import { conFirma, pulisciFirma, senzaFirma } from "@/lib/email/firma";
import { selezionaAllegati } from "@/lib/email/uploadAllegati";
import { inviaDaCasella } from "@/lib/email/inviaDaCasella";
import { useCompanyWhatsappContextPermission } from "@/hooks/useCompanyWhatsappContextPermission";
import { stageCommercialUpload } from "@/lib/commercial/storage";
import { CompanyWhatsappAction, type CompanyWhatsappContext } from "@/components/whatsapp-locale/CompanyWhatsappAction";
import { companyWaInvoke, useCompanyWhatsappLocale } from "@/hooks/useCompanyWhatsappLocale";
/**
 * QuickContactSendDialog — popup rapido per inviare SMS / WhatsApp / Email a un
 * contatto, senza navigare via dalla pagina corrente (es. dialog opportunità).
 *
 * Funzioni:
 *  - SMS      → useSendSms (edge telnyx-send-sms)
 *  - WhatsApp → WhatsAppComposer + edge whatsapp-send (template/finestra 24h)
 *  - Email    → email_outbox + edge email-send, con firma editabile e selezione mittente
 *  - AI       → "✨ Genera con AI" su SMS ed Email (edge ai-compose-message): da
 *               un'istruzione libera + tono produce il messaggio, poi modificabile.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { useSendSms } from "@/hooks/useSendSms";
import { MessageTemplatePicker } from "@/components/templates/MessageTemplatePicker";
import { buildTemplateVars } from "@/lib/messageTemplateVars";
import { WhatsAppComposer } from "@/components/whatsapp/WhatsAppComposer";
import { requireWhatsAppReceipt } from "../../../supabase/functions/_shared/whatsappReceipt";
import { readInvokeError } from "@/lib/readInvokeError";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { AlertTriangle, FileText, Smartphone, MessageSquare, Mail, Send, Loader2, Sparkles, Paperclip, Upload, X } from "lucide-react";
import { allegatoDimenticato, cancellaBozza, leggiBozza, motivoBloccoEmail, salvaBozza } from "@/lib/messaggi/controlliInvio";
import { cn } from "@/lib/utils";
import { EmailTemplatePicker } from "@/components/email/EmailTemplatePicker";
import { OrderDocumentAttacher } from "@/components/email/OrderDocumentAttacher";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { LinkImpostazione } from "@/components/impostazioni/LinkImpostazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

export type QuickSendChannel = "sms" | "whatsapp" | "email" | "whatsapp_locale";

interface QuickContactSendDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contactId?: string | null;
  commercialOpportunityId?: string | null;
  commercialCalendarId?: string | null;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  /** Contesto per l'AI (es. nome opportunità, settore). */
  context?: string | null;
  defaultChannel?: QuickSendChannel;
  onSent?: () => void;
  /** Testo precompilato per i canali (es. sollecito pagamento, invio stato). */
  prefill?: { smsText?: string; emailSubject?: string; emailBody?: string; waText?: string };
  /** Allegati già caricati nel bucket email-attachments (es. PDF della commessa). */
  initialAttachments?: Array<{ name: string; size: number; mime: string; storage_path: string }>;
  /** ID commessa per mostrare i documenti allegabili. */
  orderId?: string | null;
  /** Comandi accanto ai canali (dalla commessa: Chiama e Invia PDF). */
  azioniExtra?: ReactNode;
  companyWhatsappContext?: CompanyWhatsappContext;
  companyWhatsappCanSend?: boolean;
  companyWhatsappDocument?: { name: string; generate: () => Promise<Blob> };
}

interface EmailAccount {
  id: string;
  email_address: string | null;
  provider: string | null;
  signature_html?: string | null;
  signature_text?: string | null;
}

const SMS_MAX = 459;
const TONES = ["professionale e cordiale", "breve e diretto", "amichevole", "formale"];

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

/** Estrae il messaggio d'errore dal body di una edge function (FunctionsHttpError). */
async function extractInvokeError(error: unknown): Promise<string> {
  try {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      const body = await ctx.json();
      if (body?.error) return body.error;
    }
  } catch { /* ignore */ }
  return (error as Error)?.message ?? "Errore imprevisto";
}

/** CSV/space-separated → lista email valide, lowercased, dedup. */
function parseEmails(raw: string): string[] {
  if (!raw.trim()) return [];
  const seen = new Set<string>();
  return raw.split(/[,;\s]+/).map((e) => e.trim().toLowerCase())
    .filter((e) => e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !seen.has(e) && seen.add(e));
}

export function QuickContactSendDialog(props: QuickContactSendDialogProps) {
  const { user, effectiveCompany } = useAuth();
  if (!props.open) return null;
  const key = JSON.stringify([user?.id, effectiveCompany?.id, props.contactId, props.orderId,
    props.commercialOpportunityId, props.commercialCalendarId, props.email, props.phone]);
  return <QuickContactEditor key={key} {...props} />;
}

function QuickContactEditor({
  open, onOpenChange, contactId, name, phone, email, context, defaultChannel = "sms", onSent,
  prefill, initialAttachments, orderId, azioniExtra, commercialOpportunityId, commercialCalendarId, companyWhatsappContext, companyWhatsappDocument, companyWhatsappCanSend,
}: QuickContactSendDialogProps) {
  const tr = useT();
  const { user, effectiveCompany } = useAuth();
  const qc = useQueryClient();
  // Native IDs are explicit: marketing contacts and customers are different records.
  const nativeContext = companyWhatsappContext ?? (orderId ? { type: "order" as const, id: orderId } : commercialOpportunityId ? { type: "opportunity" as const, id: commercialOpportunityId } : undefined);
  const localStatus = useCompanyWhatsappLocale(effectiveCompany?.id, open && !!nativeContext && effectiveCompany?.id !== PLATFORM_ADMIN_COMPANY_ID);
  const nativePermission = useCompanyWhatsappContextPermission(nativeContext?.type ?? "customer");
  const nativeLocalAvailable = nativePermission && !!nativeContext && effectiveCompany?.id !== PLATFORM_ADMIN_COMPANY_ID && !!(localStatus.data?.enabled || localStatus.data?.history_allowed);


  const cleanPhone = (phone ?? "").replace(/\D/g, "");
  const hasPhone = cleanPhone.length >= 6;
  const hasEmail = !!(email && email.includes("@"));
  const fullName = (name ?? "").trim();

  const initialChannel: QuickSendChannel =
    defaultChannel === "email" && !hasEmail ? (hasPhone ? "whatsapp" : "email")
    : (defaultChannel === "sms" || defaultChannel === "whatsapp") && !hasPhone ? (hasEmail ? "email" : defaultChannel)
    : defaultChannel;

  // L'editor è montato per una sola azienda e un solo destinatario.
  const origine = commercialOpportunityId ? `opportunity:${commercialOpportunityId}`
    : commercialCalendarId ? `calendar:${commercialCalendarId}` : contactId || email || cleanPhone || "contatto";
  const destinatario = JSON.stringify([effectiveCompany?.id, orderId, origine]);
  const [bozza] = useState(() => {
    const precompilato = prefill?.smsText || prefill?.emailSubject || prefill?.emailBody || prefill?.waText;
    return !precompilato && user?.id && effectiveCompany?.id ? leggiBozza(user.id, destinatario) : null;
  });
  const [channel, setChannel] = useState<QuickSendChannel>(initialChannel);
  const [smsText, setSmsText] = useState(prefill?.smsText ?? bozza?.smsText ?? "");
  // WhatsApp Locale (canale non-ufficiale, solo contesto piattaforma/super_admin).
  const isPlatformContext = effectiveCompany?.id === PLATFORM_ADMIN_COMPANY_ID;
  const [waLocaleText, setWaLocaleText] = useState("");
  const [waLocaleSending, setWaLocaleSending] = useState(false);
  const waLocaleRequest=useRef<{source:string;text:string;id:string}|null>(null);
  const [waSending, setWaSending] = useState(false);
  const [waSeedText, setWaSeedText] = useState(prefill?.waText ?? "");
  const [waSeedAt, setWaSeedAt] = useState(prefill?.waText ? 1 : 0);
  const [sceltaMittente, setEmailFrom] = useState("");
  const [emailSubject, setEmailSubject] = useState(prefill?.emailSubject ?? bozza?.emailSubject ?? "");
  const [emailBody, setEmailBody] = useState(prefill?.emailBody ?? bozza?.emailBody ?? "");
  const [firmaAttiva, setSigEnabled] = useState<boolean>();
  const [firmaPersonale, setSigText] = useState<string>();
  const [sigEdit, setSigEdit] = useState(false);
  const [emailCc, setEmailCc] = useState("");
  const [emailBcc, setEmailBcc] = useState("");
  const [ccBccVisible, setCcBccVisible] = useState(false);
  const [esclusi, setEsclusi] = useState<string[]>([]);
  const segnalaEsclusi = (nomi: string[]) => setEsclusi(prev => [...new Set([...prev, ...nomi])]);
  const [attachments, setAttachments] = useState<Array<{ name: string; size: number; mime: string; storage_path: string; bucket?: string; uploading: boolean }>>(() => (initialAttachments ?? []).map(a => ({...a, uploading:false})));
  const fileInputRef = useRef<HTMLInputElement>(null);

  // AI assist (condiviso SMS/Email)
  const [aiInstruction, setAiInstruction] = useState("");
  const [aiTone, setAiTone] = useState(TONES[0]);
  // Un pannello per volta sopra la barra: resta tutto dentro il popup, niente tendine
  // sovrapposte (dentro un Dialog Radix perdono il cursore).
  const [pannello, setPannello] = useState<"ai" | "allegati" | "template" | null>(null);
  const [avvisoAllegato, setAvvisoAllegato] = useState(false);
  const [bozzaTornata, setBozzaTornata] = useState(!!bozza);
  useEffect(() => {
    if (open && user?.id && effectiveCompany?.id) salvaBozza(user.id, destinatario, { smsText, emailSubject, emailBody });
  }, [open, user?.id, effectiveCompany?.id, destinatario, smsText, emailSubject, emailBody]);

  const scartaBozza = () => {
    if (user?.id) cancellaBozza(user.id, destinatario);
    setSmsText(""); setEmailSubject(""); setEmailBody(""); setBozzaTornata(false);
  };
  /** Dopo un invio riuscito: niente bozza, e l'azione resta nel Registro della commessa. */
  const dopoInvio = (traccia: { channel: "email" | "sms" | "whatsapp"; subject?: string; body: string }) => {
    if (user?.id) cancellaBozza(user.id, destinatario);
    setSmsText(""); setEmailSubject(""); setEmailBody(""); setBozzaTornata(false);
    if (!orderId || !effectiveCompany?.id) return;
    const autore = [user?.user_metadata?.first_name, user?.user_metadata?.last_name].filter(Boolean).join(" ").trim();
    void supabase.from("order_messages").insert({
      order_id: orderId, company_id: effectiveCompany.id, channel: traccia.channel, direction: "out",
      subject: traccia.subject ?? null, body: traccia.body, to_name: fullName || null,
      to_email: traccia.channel === "email" ? email ?? null : null,
      to_phone: traccia.channel === "email" ? null : phone ?? null,
      status: "sent", sent_at: new Date().toISOString(), sent_by: user?.id ?? null, sent_by_name: autore || user?.email || null,
    } as never).then(({ error }) => {
      if (error) console.error("[QuickContactSendDialog] messaggio non registrato sulla commessa:", error.message);
      else qc.invalidateQueries({ queryKey: ["order-messages", effectiveCompany?.id, orderId] });
    });
  };

  const waContactFields = useMemo<Record<string, string>>(() => {
    const [fn, ...rest] = fullName.split(/\s+/);
    return { nome: fn ?? "", cognome: rest.join(" "), nome_completo: fullName, telefono: phone ?? "", email: email ?? "" };
  }, [fullName, phone, email]);

  // ── SMS ──
  const { sendSmsAsync, isPending: smsSending } = useSendSms();

  // Variabili merge-field per i template (nome/email/azienda…)
  const templateVars = useMemo(() => {
    const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
    return buildTemplateVars({
      firstName: parts[0] ?? "",
      lastName: parts.slice(1).join(" "),
      email, phone,
      companyName: effectiveCompany?.name ?? null,
    });
  }, [name, email, phone, effectiveCompany?.name]);
  const handleSendSms = async () => {
    if (!smsText.trim()) return;
    try {
      const testo = smsText.trim();
      await sendSmsAsync({ to_number: phone ?? cleanPhone, body: testo, trigger_ref: contactId ?? null, commercialOpportunityId:commercialOpportunityId??undefined,commercialCalendarId:commercialCalendarId??undefined,...((commercialOpportunityId||commercialCalendarId)&&contactId?{contact_id:contactId}:{}) });
      dopoInvio({ channel: "sms", body: testo }); onSent?.(); onOpenChange(false);
    } catch { /* toast nel hook */ }
  };

  // ── Email accounts (con firma) ──
  const { data: emailAccounts = [] } = useQuery({
    queryKey: ["quick-send-email-accounts", user?.id, effectiveCompany?.id],
    enabled: open && channel === "email" && !!user?.id && !!effectiveCompany?.id,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let { data, error } = await (supabase as any)
        .from("v_email_oauth_connections_meta")
        .select("id, provider, email_address, status, signature_html, signature_text")
        .eq("user_id", user!.id).eq("company_id", effectiveCompany!.id).eq("status", "active")
        .order("provider", { ascending: true });
      if (error && (error as { code?: string }).code === "42703") {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const retry = await (supabase as any)
          .from("v_email_oauth_connections_meta")
          .select("id, provider, email_address, status")
          .eq("user_id", user!.id).eq("company_id", effectiveCompany!.id).eq("status", "active")
          .order("provider", { ascending: true });
        data = retry.data; error = retry.error;
      }
      if (error) return [] as EmailAccount[];
      return (data ?? []) as EmailAccount[];
    },
  });
  const selectedAccount = emailAccounts.find(a => a.id === sceltaMittente) ?? emailAccounts[0];
  const emailFrom = selectedAccount?.id ?? "";
  const sigText = firmaPersonale ?? pulisciFirma(selectedAccount?.signature_text ?? "");
  const sigEnabled = firmaAttiva ?? !!sigText;
  const cambiaMittente = (id: string) => {
    setEmailFrom(id);
    setSigEnabled(undefined);
    setSigText(undefined);
    setSigEdit(false);
  };

  // ── AI compose ──
  const composeAi = useMutation({
    mutationFn: async (vars: { ch: QuickSendChannel; mode?: "generate" | "refine"; currentText?: string; instructionOverride?: string }): Promise<{ subject?: string; body?: string; mode: "generate" | "refine"; ch: QuickSendChannel }> => {
      const { data, error } = await supabase.functions.invoke("ai-compose-message", {
        body: {
          channel: vars.ch,
          mode: vars.mode ?? "generate",
          current_text: vars.currentText ?? "",
          instruction: (vars.instructionOverride ?? aiInstruction).trim(),
          tone: aiTone,
          contact_name: fullName || null,
          context: context ?? null,
          company_id: effectiveCompany?.id ?? null,
        },
      });
      if (error) throw new Error(error.message ?? tr("Generazione fallita"));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const r = data as any;
      if (r?.ok === false) throw new Error(r?.error ?? tr("Generazione fallita"));
      return { subject: r?.subject, body: r?.body, mode: vars.mode ?? "generate", ch: vars.ch };
    },
    onSuccess: (r) => {
      if (r.ch === "sms") setSmsText((r.body ?? "").slice(0, SMS_MAX));
      else if (r.ch === "email") {
        if (r.subject && r.mode !== "refine") setEmailSubject(r.subject.slice(0, 200));
        if (r.body) setEmailBody(r.body.slice(0, 50_000));
      } else if (r.ch === "whatsapp") {
        setWaSeedText(r.body ?? "");
        setWaSeedAt((n) => n + 1);
      }
      setPannello(null);
      toast.success(r.mode === "refine" ? tr("Testo rielaborato") : tr("Bozza generata"), { description: tr("Modificala pure prima di inviare.") });
    },
    onError: (e) => toast.error(tr("AI non disponibile"), { description: messaggioErrore(e) }),
  });

  // ── Allegati email (bucket email-attachments) ──
  const handleFiles = async (files: FileList | null) => {
    if (!files || !user?.id) return;
    const { accettati, esclusi: grandi } = selezionaAllegati(files, 15);
    if (grandi.length) segnalaEsclusi(grandi);
    for (const file of accettati) {
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
      const storagePath = `${user.id}/quick/${crypto.randomUUID()}-${safe}`;
      setAttachments((a) => [...a, { name: file.name, size: file.size, mime: file.type || "application/octet-stream", storage_path: storagePath, uploading: true }]);
      try{if(!effectiveCompany?.id)throw new Error("Modifica non consentita");
      await stageCommercialUpload({companyId:effectiveCompany.id,bucket:"email-attachments",path:storagePath,sourceType:commercialOpportunityId?"opportunity":orderId?"order":"personal_upload",sourceId:commercialOpportunityId??orderId??undefined});}catch{segnalaEsclusi([file.name]);setAttachments(a=>a.filter(x=>x.storage_path!==storagePath));toast.error(tr("Upload fallito: {name}",{name:file.name}));continue;}
      const { error } = await supabase.storage.from("email-attachments").upload(storagePath, file, { contentType: file.type || "application/octet-stream", upsert: false }).catch(() => ({ error: new Error("Connessione interrotta") }));
      if (error) {
        segnalaEsclusi([file.name]);
        setAttachments((a) => a.filter((x) => x.storage_path !== storagePath));
        toast.error(tr("Upload fallito: {name}", { name: String(file.name ?? "") }));
      } else {
        setEsclusi(prev => prev.filter(n => n !== file.name));
        setAttachments((a) => a.map((x) => x.storage_path === storagePath ? { ...x, uploading: false } : x));
      }
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };
  const removeAttachment = (storagePath: string) => {
    setAttachments((a) => a.filter((x) => x.storage_path !== storagePath));
    void supabase.storage.from("email-attachments").remove([storagePath]);
  };

  // ── Email send (con firma) ──
  const sendEmail = useMutation({
    mutationFn: async () => {
      if (!user?.id || !effectiveCompany?.id) throw new Error(tr("Non autenticato"));
      if (esclusi.length || attachments.some(a => a.uploading)) throw new Error("Verifica gli allegati prima di inviare.");
      if (!emailFrom) throw new Error(tr("Seleziona l'account mittente"));
      if (!hasEmail) throw new Error(tr("Il contatto non ha un'email"));
      const subject = emailSubject.trim();
      const body = emailBody.trim();
      if (!subject) throw new Error(tr("Aggiungi un oggetto"));
      if (!body) throw new Error(tr("Scrivi un messaggio"));

      const sig = sigEnabled ? sigText.trim() : "";
      const bodyHtml = body.split("\n").map((l) => `<p>${escapeHtml(l) || "<br/>"}</p>`).join("");
      const scritto = { text: body, html: bodyHtml };
      // Firma ritoccata qui: vale il testo scritto, il logo resta quello del profilo.
      const { text: finalText, html: finalHtml } = sig
        ? conFirma(scritto, { signature_text: sig, signature_html: selectedAccount?.signature_html })
        : senzaFirma(scritto);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: outboxRow, error: insErr } = await (supabase as any)
        .from("email_outbox")
        .insert({
          user_id: user.id, company_id: effectiveCompany.id, oauth_connection_id: emailFrom,
          to_emails: [email], cc_emails: parseEmails(emailCc), bcc_emails: parseEmails(emailBcc),
          subject, body_text: finalText, body_html: finalHtml,
          attachments: attachments.filter((a) => !a.uploading).map((a) => ({ filename: a.name, size: a.size, mime: a.mime, storage_path: a.storage_path, ...(a.bucket ? { bucket: a.bucket } : {}) })),
          status: "queued",
          ...(commercialOpportunityId?{commercial_opportunity_id:commercialOpportunityId}:{}),
          ...(commercialCalendarId?{commercial_calendar_id:commercialCalendarId}:{}),
        })
        .select("id").single();
      if (insErr) throw insErr;
      await inviaDaCasella(outboxRow.id);

    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["email-threads"] });
      toast.success(tr("Email inviata a {destinatario}", { destinatario: fullName || email || "" }), fullName ? { description: email ?? undefined } : undefined);
      dopoInvio({ channel: "email", subject: emailSubject.trim(), body: emailBody.trim() });
      onSent?.(); onOpenChange(false);
    },
    onError: (e) => toast.error(tr("Errore invio email"), { description: messaggioErrore(e) }),
  });

  const bloccoEmail = esclusi.length ? "Verifica gli allegati" : motivoBloccoEmail({ mittente: emailFrom, oggetto: emailSubject, testo: emailBody, caricamento: attachments.some((a) => a.uploading) });
  const provaInvioEmail = () => {
    if (bloccoEmail || sendEmail.isPending) return;
    if (esclusi.length) return;
    if (!avvisoAllegato && allegatoDimenticato(`${emailSubject}\n${emailBody}`, attachments.length)) { setAvvisoAllegato(true); return; }
    setAvvisoAllegato(false);
    sendEmail.mutate();
  };
  const apriPannello = (nome: "ai" | "allegati" | "template") => setPannello((p) => (p === nome ? null : nome));

  // ⌘/Ctrl+Invio: invio rapido da tastiera su SMS ed Email
  const handleComposerKeyDown = (e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.key !== "Enter") return;
    e.preventDefault();
    if (channel === "sms" && smsText.trim() && !smsSending) void handleSendSms();
    if (channel === "email") provaInvioEmail();
  };

  const senzaTelefono = <p className="py-6 text-center text-xs italic text-muted-foreground">{tr("Il contatto non ha un numero di telefono.")}</p>;
  const bottoneStrumento = (nome: "ai" | "allegati" | "template", icona: ReactNode, etichetta: string) => (
    <Button
      type="button" variant="ghost" size="sm" aria-pressed={pannello === nome} title={etichetta}
      className={cn("h-8 gap-1.5 px-2 text-xs text-muted-foreground", pannello === nome && "bg-muted text-foreground")}
      onClick={() => apriPannello(nome)}
    >
      {icona}<span className="max-sm:sr-only">{etichetta}</span>
    </Button>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[96vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[720px]">
        <Tabs value={channel} onValueChange={(v) => setChannel(v as QuickSendChannel)} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="flex-row flex-wrap items-center gap-x-3 gap-y-1 space-y-0 border-b py-2 pl-4 pr-11 text-left">
            <DialogTitle className="min-w-0 flex-1 truncate text-sm font-semibold max-sm:basis-full">{fullName || tr("Nuovo messaggio")}</DialogTitle>
            <DialogDescription className="sr-only">{tr("Scrivi e invia un messaggio al contatto.")}</DialogDescription>
            {azioniExtra && <div className="flex shrink-0 items-center gap-1.5">{azioniExtra}</div>}
            <TabsList className={`h-auto max-w-full shrink-0 ${isPlatformContext || nativeLocalAvailable ? "max-sm:grid max-sm:w-full max-sm:grid-cols-2" : ""} sm:h-8`}>
              <TabsTrigger value="sms" disabled={!hasPhone} title={hasPhone ? "SMS" : tr("Telefono mancante")} className="h-6 gap-1 px-2 text-xs max-md:h-8"><Smartphone className="h-3.5 w-3.5" /> SMS</TabsTrigger>
              <TabsTrigger value="whatsapp" disabled={!hasPhone} title={hasPhone ? "WhatsApp" : tr("Telefono mancante")} className="h-6 gap-1 px-2 text-xs max-md:h-8"><MessageSquare className="h-3.5 w-3.5" /> WhatsApp</TabsTrigger>
              <TabsTrigger value="email" disabled={!hasEmail} title={hasEmail ? "Email" : tr("Email mancante")} className="h-6 gap-1 px-2 text-xs max-md:h-8"><Mail className="h-3.5 w-3.5" /> Email</TabsTrigger>
              {(isPlatformContext || nativeLocalAvailable) && (
                <TabsTrigger value="whatsapp_locale" disabled={isPlatformContext && !hasPhone} className="h-6 gap-1 px-2 text-xs max-md:h-8"><MessageSquare className="h-3.5 w-3.5" /> WhatsApp QR Code</TabsTrigger>
              )}
            </TabsList>
          </DialogHeader>

          {bozzaTornata && (
            <div className="flex items-center justify-between gap-2 border-b bg-allerta-50 px-4 py-1 text-xs text-allerta-900">
              <span>{tr("Bozza ripresa da dove l'avevi lasciata.")}</span>
              <button type="button" className="font-medium underline-offset-2 hover:underline" onClick={scartaBozza}>{tr("Scarta")}</button>
            </div>
          )}

          {/* SMS */}
          <TabsContent value="sms" className="mt-0 min-h-0 flex-1 flex-col data-[state=active]:flex">
            {hasPhone ? (
              <>
                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
                  <p className="pb-1 text-xs text-muted-foreground">A {phone}</p>
                  <TestoCheCresce
                    placeholder={tr("Scrivi l'SMS…")} aria-label={tr("Testo dell'SMS")}
                    value={smsText}
                    onChange={(e) => setSmsText(e.target.value.slice(0, SMS_MAX))}
                    onKeyDown={handleComposerKeyDown}
                    minRighe={8} maxAltezza={420}
                    className="border-0 px-0 text-sm shadow-none focus-visible:ring-0"
                  />
                  {pannello === "ai" && (
                    <AiAssistRow
                      instruction={aiInstruction} setInstruction={setAiInstruction} tone={aiTone} setTone={setAiTone}
                      pending={composeAi.isPending} currentText={smsText}
                      onGenerate={() => composeAi.mutate({ ch: "sms" })}
                      onRefine={(act) => composeAi.mutate({ ch: "sms", mode: "refine", currentText: smsText, instructionOverride: act })}
                    />
                  )}
                  {pannello === "template" && (
                    <div className="rounded-lg bg-muted/40 p-2">
                      <MessageTemplatePicker channel="sms" vars={templateVars} align="end" onInsert={({ body }) => { setSmsText(body.slice(0, SMS_MAX)); setPannello(null); }} />
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 items-center justify-between gap-2 border-t px-3 py-2">
                  <div className="flex items-center gap-0.5">
                    {bottoneStrumento("template", <FileText className="h-3.5 w-3.5" />, tr("Template"))}
                    {bottoneStrumento("ai", <Sparkles className="h-3.5 w-3.5" />, tr("Scrivi con l'AI"))}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] tabular-nums text-muted-foreground">{tr("{n}/{max} · {seg} seg.", { n: smsText.length, max: SMS_MAX, seg: Math.max(1, Math.ceil(smsText.length / 153)) })}</span>
                    <Button size="sm" className="gap-1.5" onClick={handleSendSms} disabled={!smsText.trim() || smsSending} title={tr("⌘+Invio")}>
                      {smsSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {tr("Invia")}
                    </Button>
                  </div>
                </div>
              </>
            ) : senzaTelefono}
          </TabsContent>

          {/* WhatsApp: il composer ha già i suoi controlli e il suo invio */}
          <TabsContent value="whatsapp" className="mt-0 min-h-0 flex-1 overflow-y-auto px-4 py-2">
            {hasPhone ? (
              <div className="space-y-2">
              <WhatsAppComposer
                phone={cleanPhone} isSending={waSending} contactFields={waContactFields}
                seedText={waSeedText} seedAt={waSeedAt}
                onSend={async ({ waNumberId, content, template, idempotencyKey }) => {
                  if (!effectiveCompany?.id) { toast.error(tr("Azienda non disponibile")); return false; }
                  setWaSending(true);
                  try {
                    const payload: Record<string, unknown> = { idempotency_key: idempotencyKey, company_id: effectiveCompany.id, to: cleanPhone, wa_number_id: waNumberId, ...(contactId ? { contact_id: contactId } : {}),...(commercialOpportunityId?{commercialOpportunityId}:{}),...(commercialCalendarId?{commercialCalendarId}:{}) };
                    if (template) payload.template = { name: template.name, language: template.language, variables: template.variables };
                    else payload.text = { body: content };
                    const { data, error } = await supabase.functions.invoke("whatsapp-send", { body: payload });
                    if (error) throw new Error(await readInvokeError(error));
                    if ((data as { error?: string } | null)?.error) throw new Error((data as { error: string }).error);
                    requireWhatsAppReceipt(data);
                    toast.success(tr("Messaggio accettato da WhatsApp")); dopoInvio({ channel: "whatsapp", body: content ?? template?.name ?? "" }); onSent?.(); onOpenChange(false);
                    return true;
                  } catch (e) { toast.error(e instanceof Error ? e.message : tr("Errore invio WhatsApp")); return false; }
                  finally { setWaSending(false); }
                }}
              />
                {pannello === "ai" && (
                  <AiAssistRow
                    instruction={aiInstruction} setInstruction={setAiInstruction} tone={aiTone} setTone={setAiTone}
                    pending={composeAi.isPending} currentText=""
                    onGenerate={() => composeAi.mutate({ ch: "whatsapp" })}
                    onRefine={() => composeAi.mutate({ ch: "whatsapp" })}
                  />
                )}
                {bottoneStrumento("ai", <Sparkles className="h-3.5 w-3.5" />, tr("Scrivi con l'AI"))}
              </div>
            ) : senzaTelefono}
          </TabsContent>

          {nativeLocalAvailable && nativeContext && <TabsContent value="whatsapp_locale" className="mt-0 min-h-0 flex-1 overflow-y-auto p-4">
            <CompanyWhatsappAction key={`${effectiveCompany!.id}:${nativeContext.type}:${nativeContext.id}`} embedded
              companyId={effectiveCompany!.id} context={nativeContext} recipientLabel={fullName} recipientPhone={phone}
              canSend={companyWhatsappCanSend} initialText={prefill?.waText} document={companyWhatsappDocument} onSent={() => { onSent?.(); }} />
          </TabsContent>}

          {/* WhatsApp Locale (canale non-ufficiale, solo piattaforma) */}
          {isPlatformContext && (
            <TabsContent value="whatsapp_locale" className="mt-0 min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-2">
              {hasPhone ? (
                <>
                  <p className="text-[11px] text-muted-foreground">
                    {tr("Invio dal pool di numeri non-ufficiali. Il mittente è scelto per tag e capacità giornaliera.")}
                  </p>
                  <TestoCheCresce
                    placeholder={tr("Scrivi il messaggio WhatsApp…")}
                    value={waLocaleText}
                    onChange={(e) => setWaLocaleText(e.target.value)}
                    minRighe={8} maxAltezza={420}
                    className="text-sm"
                  />
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      className="gap-1.5"
                      disabled={!waLocaleText.trim() || waLocaleSending}
                      onClick={async () => {
                        if (waLocaleSending) return;
                        setWaLocaleSending(true);
                        try {
                          if(commercialOpportunityId){if(!waLocaleRequest.current||waLocaleRequest.current.source!==commercialOpportunityId||waLocaleRequest.current.text!==waLocaleText.trim())waLocaleRequest.current={source:commercialOpportunityId,text:waLocaleText.trim(),id:crypto.randomUUID()};await companyWaInvoke("send_context",effectiveCompany!.id,{context:{type:"opportunity",id:commercialOpportunityId},request_id:waLocaleRequest.current.id,text:waLocaleText.trim()});}
                          else{const { error } = await supabase.functions.invoke("openwa-gateway", {
                            body: { action: "send_text", contact_id: contactId ?? null, to: cleanPhone, text: waLocaleText.trim() },
                          });
                          if (error) throw new Error(await extractInvokeError(error));}
                          toast.success(tr("Messaggio inviato"), { description: "WhatsApp QR Code" });
                          waLocaleRequest.current=null;setWaLocaleText("");
                          onSent?.();
                          onOpenChange(false);
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : tr("Errore invio"));
                        } finally {
                          setWaLocaleSending(false);
                        }
                      }}
                    >
                      {waLocaleSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {tr("Invia")}
                    </Button>
                  </div>
                </>
              ) : senzaTelefono}
            </TabsContent>
          )}

          {/* Email */}
          <TabsContent value="email" className="mt-0 min-h-0 flex-1 flex-col data-[state=active]:flex">
            {!hasEmail ? (
              <p className="py-6 text-center text-xs italic text-muted-foreground">{tr("Il contatto non ha un'email.")}</p>
            ) : emailAccounts.length === 0 ? (
              <div className="m-4 rounded-md border border-allerta-200 bg-allerta-50 px-2.5 py-2 text-xs text-allerta-800">
                {tr("Nessuna casella collegata.")}{" "}
                <LinkImpostazione to="/azienda/impostazioni/mio-profilo?tab=email" className="font-medium underline">{tr("Collega Gmail/Outlook/IMAP")}</LinkImpostazione> {tr("per inviare email da qui.")}
              </div>
            ) : (
              <>
                <div className="min-h-0 flex-1 overflow-y-auto px-4">
                  <div className="flex items-center gap-2 border-b py-1.5 text-xs">
                    <span className="w-6 shrink-0 text-muted-foreground">A</span>
                    <span className="min-w-0 flex-1 truncate" title={email ?? undefined}>{email}</span>
                    {!ccBccVisible && (
                      <button type="button" className="shrink-0 font-medium text-primary hover:underline" onClick={() => setCcBccVisible(true)}>{tr("Cc/Ccn")}</button>
                    )}
                  </div>
                  {ccBccVisible && (
                    <div className="grid grid-cols-2 gap-2 border-b py-1.5">
                      <Input placeholder={tr("Cc (separati da virgola)")} value={emailCc} onChange={(e) => setEmailCc(e.target.value)} className="h-7 text-xs" />
                      <Input placeholder={tr("Ccn (separati da virgola)")} value={emailBcc} onChange={(e) => setEmailBcc(e.target.value)} className="h-7 text-xs" />
                    </div>
                  )}
                  <div className="flex items-center gap-2 border-b py-1 text-xs">
                    <span className="w-6 shrink-0 text-muted-foreground">{tr("Da")}</span>
                    {emailAccounts.length > 1 ? (
                      <Select value={emailFrom} onValueChange={cambiaMittente}>
                        <SelectTrigger aria-label={tr("Casella mittente")} className="h-7 border-0 px-0 text-xs shadow-none focus:ring-0"><SelectValue placeholder={tr("Scegli la casella")} /></SelectTrigger>
                        <SelectContent>
                          {emailAccounts.map((a) => <SelectItem key={a.id} value={a.id} className="text-xs">{a.email_address ?? a.id}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="min-w-0 flex-1 truncate leading-7 text-muted-foreground">{selectedAccount?.email_address ?? emailAccounts[0].email_address}</span>
                    )}
                  </div>
                  <Input
                    placeholder={tr("Oggetto")} aria-label={tr("Oggetto")} value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value.slice(0, 200))}
                    className="h-9 rounded-none border-0 border-b px-0 text-sm font-medium shadow-none focus-visible:ring-0"
                  />
                  <TestoCheCresce
                    placeholder={tr("Scrivi l'email…")} aria-label={tr("Testo dell'email")}
                    value={emailBody}
                    onChange={(e) => { setEmailBody(e.target.value.slice(0, 50_000)); setAvvisoAllegato(false); }}
                    onKeyDown={handleComposerKeyDown}
                    minRighe={11} maxAltezza={640}
                    className="rounded-none border-0 px-0 text-sm shadow-none focus-visible:ring-0"
                  />

                  {/* La firma dove la vedrà il cliente, in fondo al testo */}
                  <div className="pb-2 text-xs text-muted-foreground">
                    {sigEnabled && sigEdit ? (
                      <TestoCheCresce placeholder={tr("La tua firma (es. Nome Cognome · Azienda · tel)…")} aria-label={tr("Firma")} value={sigText} onChange={(e) => setSigText(e.target.value.slice(0, 1000))} minRighe={3} maxAltezza={240} className="text-xs" />
                    ) : sigEnabled && sigText ? (
                      <p className="whitespace-pre-wrap">{sigText}</p>
                    ) : null}
                    <div className="mt-1 flex gap-3">
                      {sigEnabled && <button type="button" className="hover:underline" onClick={() => setSigEdit((v) => !v)}>{sigEdit ? tr("Fatto") : sigText ? tr("Modifica firma") : tr("Scrivi la firma")}</button>}
                      {(sigText || !sigEnabled) && <button type="button" className="hover:underline" onClick={() => { setSigEnabled(!sigEnabled); setSigEdit(false); }}>{sigEnabled ? tr("Togli firma") : tr("Aggiungi firma")}</button>}
                    </div>
                  </div>

          {esclusi.length > 0 && <div role="alert" className="rounded-md border border-destructive/40 p-3 text-sm">
            <p className="break-words">File non allegati (limite 15 MB per file o caricamento fallito) · {esclusi.join(", ")}</p>
            <button type="button" className="mt-1 underline" onClick={() => setEsclusi([])}>Continua senza questi file</button>
          </div>}
                  <input ref={fileInputRef} type="file" multiple className="hidden" onChange={(e) => handleFiles(e.target.files)} />
                  {attachments.length > 0 && (
                    <ul className="flex flex-wrap gap-1.5 pb-2">
                      {attachments.map((a) => (
                        <li key={a.storage_path} className="flex max-w-full items-center gap-1.5 rounded border bg-muted/30 px-2 py-0.5 text-[11px]">
                          <Paperclip className="h-3 w-3 shrink-0 text-muted-foreground" />
                          <span className="min-w-0 truncate" title={a.name}>{a.name}</span>
                          {a.size > 0 && <span className="shrink-0 text-muted-foreground">{Math.max(1, Math.round(a.size / 1024))} KB</span>}
                          {a.uploading ? <Loader2 className="h-3 w-3 shrink-0 animate-spin" /> : (
                            <button type="button" onClick={() => removeAttachment(a.storage_path)} className="shrink-0 text-muted-foreground hover:text-rose-600" aria-label={tr("Rimuovi {name}", { name: String(a.name ?? "") })}><X className="h-3 w-3" /></button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {pannello && (
                    <div className="pb-2">
                      {pannello === "ai" && (
                        <AiAssistRow
                          instruction={aiInstruction} setInstruction={setAiInstruction} tone={aiTone} setTone={setAiTone}
                          pending={composeAi.isPending} currentText={emailBody}
                          onGenerate={() => composeAi.mutate({ ch: "email" })}
                          onRefine={(act) => composeAi.mutate({ ch: "email", mode: "refine", currentText: emailBody, instructionOverride: act })}
                        />
                      )}
                      {pannello === "template" && (
                        <div className="space-y-2 rounded-lg bg-muted/40 p-2">
                          <MessageTemplatePicker
                            channel="email" vars={templateVars} align="end"
                            onInsert={({ subject, body }) => { if (subject) setEmailSubject(subject.slice(0, 200)); setEmailBody(body.slice(0, 50_000)); setPannello(null); }}
                          />
                          <EmailTemplatePicker onApply={(t) => { setEmailSubject(t.subject); setEmailBody(t.body_text); setPannello(null); }} />
                        </div>
                      )}
                      {pannello === "allegati" && (
                        <div className="space-y-2 rounded-lg bg-muted/40 p-2">
                          <Button type="button" variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => fileInputRef.current?.click()}>
                            <Upload className="h-3.5 w-3.5" /> {tr("Dal computer")}
                          </Button>
                          {orderId && (
                            <OrderDocumentAttacher
                              orderId={orderId}
                              alreadyAttached={attachments.map((a) => a.storage_path)}
                              onAttach={(doc) => {
                                setAvvisoAllegato(false);
                                setAttachments((prev) => [...prev, { name: doc.name, size: doc.size ?? 0, mime: doc.mime ?? "application/octet-stream", storage_path: doc.file_url, bucket: doc.bucket, uploading: false }]);
                              }}
                              onDetach={(url) => setAttachments((prev) => prev.filter((a) => a.storage_path !== url))}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {avvisoAllegato && (
                  <div className="flex shrink-0 flex-wrap items-center gap-2 border-t bg-allerta-50 px-4 py-1.5 text-xs text-allerta-900">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1">{tr("Il testo parla di un allegato, ma non c'è nessun file.")}</span>
                    <button type="button" className="font-medium underline-offset-2 hover:underline" onClick={() => setPannello("allegati")}>{tr("Allega")}</button>
                    <button type="button" className="font-medium underline-offset-2 hover:underline" onClick={provaInvioEmail}>{tr("Invia lo stesso")}</button>
                  </div>
                )}
                <div className="flex shrink-0 items-center justify-between gap-2 border-t px-3 py-2">
                  <div className="flex items-center gap-0.5">
                    {bottoneStrumento("allegati", <Paperclip className="h-3.5 w-3.5" />, attachments.length > 0 ? tr("Allega ({n})", { n: attachments.length }) : tr("Allega"))}
                    {bottoneStrumento("template", <FileText className="h-3.5 w-3.5" />, tr("Template"))}
                    {bottoneStrumento("ai", <Sparkles className="h-3.5 w-3.5" />, tr("Scrivi con l'AI"))}
                  </div>
                  <div className="flex items-center gap-2">
                    {bloccoEmail && <span className="text-[11px] text-muted-foreground max-sm:hidden">{tr(bloccoEmail)}</span>}
                    <Button size="sm" className="gap-1.5" onClick={provaInvioEmail} disabled={!!bloccoEmail || sendEmail.isPending} title={bloccoEmail ? tr(bloccoEmail) : tr("⌘+Invio")}>
                      {sendEmail.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {tr("Invia")}
                    </Button>
                  </div>
                </div>
              </>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

const PRESETS = ["Proponi un sopralluogo", "Sollecito preventivo", "Conferma appuntamento", "Ringraziamento"];

/** Riga "Scrivi con l'AI" — a livello modulo per non remountare il textarea. */
function AiAssistRow({
  instruction, setInstruction, tone, setTone, pending, onGenerate, onRefine, currentText,
}: {
  instruction: string;
  setInstruction: (v: string) => void;
  tone: string;
  setTone: (v: string) => void;
  pending: boolean;
  onGenerate: () => void;
  onRefine: (action: string) => void;
  currentText: string;
}) {
  const tr = useT();
  const hasText = currentText.trim().length > 0;
  return (
    <div className="rounded-lg bg-orange-50/60 p-2 space-y-1.5">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-orange-700">
        <Sparkles className="h-3.5 w-3.5" /> {tr("Scrivi con l'AI")}
      </div>
      {/* Preset rapidi → riempiono l'istruzione */}
      <div className="flex flex-wrap gap-1">
        {PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setInstruction(p)}
            className="rounded-full border border-orange-200 bg-white px-2 py-0.5 text-[10px] text-orange-700 hover:bg-orange-100 max-md:text-[11px]"
          >
            {tr(p)}
          </button>
        ))}
      </div>
      <TestoCheCresce
        placeholder={tr("Cosa vuoi dire? Es: «proponi un sopralluogo per gli impianti del condominio la prossima settimana»")}
        value={instruction}
        onChange={(e) => setInstruction(e.target.value.slice(0, 1000))}
        minRighe={2} maxAltezza={160}
        className="text-xs bg-white"
      />
      <div className="flex items-center gap-1.5">
        <Select value={tone} onValueChange={setTone}>
          <SelectTrigger className="h-7 text-[11px] flex-1"><SelectValue /></SelectTrigger>
          <SelectContent>
            {TONES.map((t) => <SelectItem key={t} value={t} className="text-xs capitalize">{tr(t)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button size="sm" className="h-7 gap-1.5 bg-orange-600 hover:bg-orange-700 text-xs" onClick={onGenerate} disabled={pending}>
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {tr("Genera")}
        </Button>
      </div>
      {/* Rielabora il testo già scritto */}
      {hasText && (
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <span className="text-[10px] text-muted-foreground max-md:text-[11px]">{tr("Sul testo:")}</span>
          {[["Migliora", "migliora il testo rendendolo più chiaro e professionale"], ["Accorcia", "accorcia il testo mantenendo il messaggio"], ["Allunga", "espandi il testo con qualche dettaglio utile"], ["Più formale", "rendi il testo più formale"]].map(([label, act]) => (
            <button
              key={label}
              type="button"
              disabled={pending}
              onClick={() => onRefine(act)}
              className="rounded-md border bg-white px-1.5 py-0.5 text-[10px] hover:bg-muted disabled:opacity-50 max-md:text-[11px]"
            >
              {tr(label)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default QuickContactSendDialog;
