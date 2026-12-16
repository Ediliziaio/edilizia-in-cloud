import {OriginalFiles} from "./OriginalFiles";
import { selezionaAllegati } from "@/lib/email/uploadAllegati";
import { inviaDaCasella } from "@/lib/email/inviaDaCasella";
import { AnteprimaAllegatoBozza } from '@/components/conversazioni/AnteprimaAllegatoBozza';
import { htmlDaTestoEmail,haFormattazioneEmail } from '@/lib/conversazioni/testoEmail';
import { htmlToPlainText } from "@/lib/emailTemplates";
import { serializeProcurement } from "@/lib/acquisti/storico";
/**
 * EmailComposeDialog — finestra compose Gmail-like
 *
 * Modi: new (vuoto) | reply (pre-popolato Re:/quote) | replyAll | forward (Fwd:/quote)
 *
 * - Auto-save bozza in email_outbox ogni 30s (debounced) con status='draft'
 * - Send → status='queued' → invoca edge email-send → status='sending'/'sent'
 * - Textarea leggera con conversione newline → <br> per HTML basico.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  Send, Loader2, Save, Mail, X, Paperclip, ChevronDown, ChevronUp, FileText,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { RichTextEditor } from "./RichTextEditor";
import { segnaNelloStoricoScheda } from "@/lib/email/storicoScheda";
import { RecipientField } from "./RecipientField";
import { EmailTemplatePicker } from "@/components/email/EmailTemplatePicker";
import { OrderDocumentAttacher } from "@/components/email/OrderDocumentAttacher";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export type ComposeMode = "new" | "reply" | "replyAll" | "forward";

export interface ComposeAttachment {
  name: string; size: number; mime: string; storage_path: string; bucket?: string;
}

export interface EmailDraftSnapshot {
 to:string[];cc:string[];bcc:string[];subject:string;bodyText:string;bodyHtml:string;accountId:string;attachments:ComposeAttachment[];files:File[];outboxId:string|null;
}
export interface ComposeContext {
  mailboxSettings?: string;
  draftThread?: string | null;
  draftReply?: string | null;
  /** Local conversation editor: the same draft is shared with the compact composer. */
  conversationDraftKey?:string;
  openTemplates?:boolean;
  initialCc?:string[];
  initialBcc?:string[];
  initialAccountId?:string;
  initialOutboxId?:string|null;
  interlocutore?: {tipo:"fornitore"|"subappaltatore";id:string};
  procurement?: import("@/lib/acquisti/storico").ProcurementContext;
  initialAttachments?: ComposeAttachment[];
  /** Generati in anteprima (il PDF, il foglio da compilare): caricati solo quando l’utente conferma l’invio. */
  documentiDaAllegare?: File[];
  mode: ComposeMode;
  /** Email originale (per reply/forward) */
  source?: {
    id: string;
    thread_id: string | null;
    from_email: string | null;
    from_name: string | null;
    to_email: string | null;
    cc_emails?: string[] | null;
    subject: string | null;
    received_at: string;
    raw_text: string | null;
    raw_html: string | null;
  } | null;
  /** Valori iniziali per "new" */
  initialTo?: string[];
  initialSubject?: string;
  /**
   * MP-EMAIL-AI-01: corpo pre-popolato (es. bozza AI L4).
   * Se presente, sostituisce il body di default per mode="reply"/"replyAll"/"forward".
   */
  initialBody?: string;
  /**
   * Corpo gia' in HTML per mode="new" (es. il riepilogo di un ordine
   * d'acquisto). A differenza di initialBody non viene escapato: arriva
   * nell'editor come contenuto ricco, pronto da modificare prima di inviare.
   */
  initialBodyHtml?: string;
  /** Scritta dalla scheda di un cliente o committente: entra nel suo storico condiviso. */
  storicoScheda?: boolean;
}

interface EmailComposeDialogProps {
  mailboxTools?:boolean;
  onDraftChange?:(draft:EmailDraftSnapshot)=>void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: ComposeContext;
  companyIdOverride?: string | null;
  orderId?: string | null;
  /** Chiamata a invio riuscito: serve a chi deve aggiornare il proprio stato
   *  (es. l'OdA che passa a "inviato" solo se l'email e' partita davvero). */
  onSent?: () => void;
  documentSummary?: {title:string;mode:"testo"|"pdf"|"pdf-excel";rows:number};
}

const SUBJECT_PREFIX_RE = /^\s*(re|fwd?|i|aw|wg|sv|tr)\s*[:\-[]\s*/i;

function stripPrefix(subject: string | null): string {
  if (!subject) return "";
  let s = subject;
  while (SUBJECT_PREFIX_RE.test(s)) s = s.replace(SUBJECT_PREFIX_RE, "");
  return s.trim();
}

function buildQuoteText(src: ComposeContext["source"]): string {
  if (!src) return "";
  const date = new Date(src.received_at).toLocaleString(intlCampo());
  const sender = src.from_name ? `${src.from_name} <${src.from_email}>` : src.from_email;
  const sep = "\n\n----- Messaggio originale -----\n";
  const header = `Da: ${sender}\nData: ${date}\nOggetto: ${src.subject ?? ""}\n\n`;
  const body = src.raw_text || (src.raw_html ? src.raw_html.replace(/<[^>]+>/g, "") : "");
  const quoted = body.split("\n").map((l) => `> ${l}`).join("\n");
  return sep + header + quoted;
}

export function EmailComposeDialog({ mailboxTools=false,open, onOpenChange, context, companyIdOverride, orderId, onSent, documentSummary, onDraftChange }: EmailComposeDialogProps) {
  const tr = useT();
  const formId = useId();
  const documentiCaricati = useRef(new Map<File, ComposeAttachment>());
  const qc = useQueryClient();
  const [fileLocali,setFileLocali]=useState<File[]>(()=>context.documentiDaAllegare??[]);
  const localDraftMode=!!onDraftChange;
  const documentiGenerati = useMemo(() => localDraftMode?fileLocali:context.documentiDaAllegare??[], [context.documentiDaAllegare,fileLocali,localDraftMode]);
  const { user, effectiveCompany } = useAuth();
  const userId = user?.id;
  const companyId = companyIdOverride ?? effectiveCompany?.id;

  const initial = useMemo(() => {
    const src = context.source;
    if(context.conversationDraftKey)return {to:(context.initialTo??[]).join(', '),cc:(context.initialCc??[]).join(', '),bcc:(context.initialBcc??[]).join(', '),subject:context.initialSubject??'',body:context.initialBody??'',inReplyToId:src?.id??null,threadId:src?.thread_id??null};
    if (context.mode === "reply" || context.mode === "replyAll") {
      const baseSubject = stripPrefix(src?.subject ?? "");
      const quote = buildQuoteText(src ?? undefined);
      const recipients = src?.from_email ? [src.from_email] : [];
      const cc = context.mode === "replyAll" && src?.cc_emails
        ? src.cc_emails
        : [];
      // MP-EMAIL-AI-01: se è presente initialBody (bozza AI), usalo + appendi quote
      const aiDraftBody = context.initialBody;
      const bodyContent = aiDraftBody
        ? `${aiDraftBody}\n\n${quote}`
        : `\n\n${quote}`;
      const subjectContent = context.initialSubject || `Re: ${baseSubject}`;
      return {
        to: recipients.join(", "),
        cc: cc.join(", "),
        bcc: "",
        subject: subjectContent,
        body: bodyContent,
        inReplyToId: src?.id ?? null,
        threadId: src?.thread_id ?? null,
      };
    }
    if (context.mode === "forward") {
      const baseSubject = stripPrefix(src?.subject ?? "");
      const quote = buildQuoteText(src ?? undefined);
      return {
        to: "",
        cc: "",
        bcc: "",
        subject: `Fwd: ${baseSubject}`,
        body: `\n\n${quote}`,
        inReplyToId: null,
        threadId: src?.thread_id ?? null,
      };
    }
    return {
      to: (context.initialTo ?? []).join(", "),
      cc: (context.initialCc ?? []).join(", "),
      bcc: (context.initialBcc ?? []).join(", "),
      subject: context.initialSubject ?? "",
      body: context.initialBody ?? "",
      inReplyToId: context.draftReply ?? null,
      threadId: context.draftThread ?? null,
    };
  }, [context]);

  const [to, setTo] = useState(initial.to);
  const [cc, setCc] = useState(initial.cc);
  const [bcc, setBcc] = useState(initial.bcc);
  const [showCcBcc, setShowCcBcc] = useState(initial.cc.length > 0 || initial.bcc.length > 0);
  const [subject, setSubject] = useState(initial.subject);
  const [beforeTemplate,setBeforeTemplate]=useState<{subject:string;bodyHtml:string;bodyText:string}|null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  // bodyHtml: contenuto rich (con tag), bodyText: derivato per fallback plain
  const [bodyHtml, setBodyHtml] = useState(() =>
    context.initialBodyHtml
      ? context.initialBodyHtml
      : initial.body
        ? initial.body.split("\n").map((l) => `<p>${escapeHtml(l) || "<br/>"}</p>`).join("")
        : "",
  );
  const [bodyText, setBodyText] = useState(initial.body);
  const [selectedAccountId, setAccountId] = useState<string>(context.initialAccountId??"");
  const [outboxId, setOutboxId] = useState<string | null>(context.initialOutboxId??null);
  const savingDraftRef=useRef(false);
  const sendingRef = useRef(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [esclusi, setEsclusi] = useState<string[]>([]);
  const segnalaEsclusi = (nomi: string[]) => setEsclusi(prev => [...new Set([...prev, ...nomi])]);
  const [attachments, setAttachments] = useState<Array<{
    name: string;
    size: number;
    mime: string;
    storage_path: string;
    bucket?: string;
    uploading?: boolean;
  }>>(()=>context.initialAttachments??[]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 2026-05-26 (audit fix P1-8): reset state SOLO quando cambia l'identità
  // logica del context, non quando `initial` viene ricreato per re-render del
  // parent. Prima: ogni re-render di EmailLayout (es. da realtime invalidation)
  // ricreava `composeContext` → `initial` cambiava identità → effect resettava
  // i campi → l'utente perdeva la bozza che stava scrivendo.
  // Ora tracciamo con useRef la "chiave" dell'ultima inizializzazione e
  // resettiamo solo se è davvero un nuovo compose (mode/source.id diversi).
  const [savedVersion,setSavedVersion] = useState("");
  const initKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!open) {
      // Dialog chiuso → resetta la sentinel così la prossima apertura ripopola.
      initKeyRef.current = null;
      return;
    }
    const key = `${context.initialOutboxId ?? ""}::${context.mode}::${context.source?.id ?? ""}::${context.source?.thread_id ?? ""}::${(context.initialTo ?? []).join("|")}::${context.initialSubject ?? ""}`;
    if (initKeyRef.current === key) return; // già inizializzato per questo context
    initKeyRef.current = key;
    setAutoSaveStatus("idle");
    setSendError(null);
    setBeforeTemplate(null);
    setTo(initial.to);
    setCc(initial.cc);
    setBcc(initial.bcc);
    setSubject(initial.subject);
    setBodyText(initial.body);
    const html = context.initialBodyHtml || (initial.body
      ? initial.body.split("\n").map((l) => `<p>${escapeHtml(l) || "<br/>"}</p>`).join("")
      : "");
    setBodyHtml(html);
    setSavedVersion(context.initialOutboxId ? JSON.stringify([
      initial.to, initial.cc, initial.bcc, initial.subject, initial.body, html,
      context.initialAccountId ?? "", context.initialAttachments ?? [],
    ]) : "");
    setShowCcBcc(initial.cc.length > 0 || initial.bcc.length > 0);
    setOutboxId(context.initialOutboxId??null);
    setAccountId(context.initialAccountId??"");
    setFileLocali(context.documentiDaAllegare??[]);
    setEsclusi([]);
    setAttachments(context.initialAttachments ?? []);
  }, [open, context, initial]);

  // Upload allegati: storage path = <user_id>/<outbox_id|tmp>/<uuid>-<filename>
  const handleFileUpload = async (files: FileList | File[] | null) => {
    if (!files || !userId) return;
    const { accettati, esclusi: grandi } = selezionaAllegati(files, 25);
    if (grandi.length) segnalaEsclusi(grandi);
    if (onDraftChange) { setFileLocali(previous => [...previous, ...accettati]); return; }
    const folder = outboxId || "tmp";
    for (const file of accettati) {
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const storagePath = `${userId}/${folder}/${crypto.randomUUID()}-${safe}`;

      const tempEntry = {
        name: file.name, size: file.size, mime: file.type || "application/octet-stream",
        storage_path: storagePath, uploading: true,
      };
      setAttachments((a) => [...a, tempEntry]);

      const { error } = await supabase.storage
        .from("email-attachments")
        .upload(storagePath, file, { contentType: file.type, upsert: false }).catch(() => ({ error: new Error("Connessione interrotta") }));

      setAttachments((a) =>
        a.map((x) => x.storage_path === storagePath
          ? { ...x, uploading: false }
          : x,
        ),
      );

      if (error) {
        segnalaEsclusi([file.name]);
        toast.error(tr("Upload fallito: {errore}", { errore: String(file.name ?? "") }), { description: error.message });
        setAttachments((a) => a.filter((x) => x.storage_path !== storagePath));
      } else {
        setEsclusi(prev => prev.filter(n => n !== file.name));
        toast.success(tr("{nome} caricato", { nome: String(file.name ?? "") }));
      }
    }
  };

  const removeAttachment = (storagePath: string) => {
    setAttachments((a) => a.filter((x) => x.storage_path !== storagePath));
    // Un file già salvato resta disponibile finché il nuovo stato della bozza non è confermato.
  };

  // Carica connessioni per account selector (default: prima active)
  const { data: connections, isError: senderError, refetch: reloadSenders } = useQuery({
    queryKey: ["email-compose-accounts", userId, companyId],
    enabled: !!userId && !!companyId && open,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("v_email_oauth_connections_meta")
        .select("id, provider, email_address, status")
        .eq("company_id", companyId!)
        .eq("user_id", userId!)
        .eq("status", "active");
      if(error) throw error;
      return (data ?? []) as Array<{ id: string; provider: string; email_address: string; status: string }>;
    },
  });

  const accountId = connections?.some(connection=>connection.id === selectedAccountId)
    ? selectedAccountId : selectedAccountId ? "" : connections?.[0]?.id || "";

  // Parse comma/semicolon separated emails
  const parseEmails = (raw: string): string[] =>
    raw.split(/[;,]/).map((e) => e.trim()).filter((e) => e.length > 0);

  const invalidEmails = (emails: string[]): string[] => {
    const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emails.filter((email) => !re.test(email));
  };

  const uploading = attachments.some(file => file.uploading);
  const version = JSON.stringify([to,cc,bcc,subject,bodyText,bodyHtml,accountId,attachments]);
  const hasContent = Boolean(to || cc || bcc || subject || bodyText || bodyHtml || attachments.length || outboxId);
  const canPersist = !onDraftChange && !documentiGenerati.length;
  const dirty = canPersist && hasContent && version !== savedVersion;
  const saveDraft = useMutation({
    mutationFn: async (_snapshot: string): Promise<string> => {
      if (!userId || !companyId) throw new Error("Not authenticated");
      const payload = {
        ...(context.interlocutore ? {interlocutore_context:context.interlocutore} : {}),
        ...(context.procurement ? {procurement_context:serializeProcurement(context.procurement)} : {}),
        user_id: userId,
        company_id: companyId,
        oauth_connection_id: accountId || null,
        thread_id: initial.threadId,
        in_reply_to_id: initial.inReplyToId,
        to_emails: parseEmails(to),
        cc_emails: parseEmails(cc),
        bcc_emails: parseEmails(bcc),
        subject: subject || "(senza oggetto)",
        body_text: bodyText || (bodyHtml ? htmlToPlainText(bodyHtml) : ""),
        body_html: bodyHtml || bodyText.split("\n").map((l) => `<p>${escapeHtml(l) || "<br/>"}</p>`).join(""),
        attachments: attachments.filter((a) => !a.uploading).map((a) => ({
          filename: a.name, size: a.size, mime: a.mime, storage_path: a.storage_path,
          ...(a.bucket ? { bucket: a.bucket } : {}),
        })),
        status: "draft" as const,
      };
      if (outboxId) {
        const { data: salvata, error } = await supabase
          .from("email_outbox")
          .update(payload)
          .eq("id", outboxId)
          .in("status", ["draft", "failed"])
          .select("id,attempts")
          .maybeSingle();
        if (error) throw error;
        if (!salvata) throw new Error("Messaggio già inviato o in elaborazione. Aggiorna la posta prima di riprovare.");
        return outboxId;
      } else {
        const { data, error } = await supabase
          .from("email_outbox")
          .insert(payload)
          .select("id")
          .single();
        if (error) throw error;
        return data.id as string;
      }
    },
    onMutate: () => setAutoSaveStatus("saving"),
    onSuccess: (id, snapshot) => {
      setSavedVersion(snapshot);
      void qc.invalidateQueries({queryKey:["email-drafts",userId,companyId]});
      void qc.invalidateQueries({queryKey:["email-folder-counts"]});
      setOutboxId(id);
      setAutoSaveStatus("saved");
    },
    onError: () => setAutoSaveStatus("error"),
    onSettled: () => {savingDraftRef.current=false;},
  });

  const [schedule,setSchedule]=useState("");
  const [waiting,setWaiting]=useState(false);
  const timer=useRef<number|null>(null);
  useEffect(()=>()=>{if(timer.current!==null)window.clearTimeout(timer.current);},[]);
  // Debounce auto-save
  // 2026-05-26 (audit fix P1-9): aspetta che accountId sia popolato prima di
  // salvare. Prima: il debounce partiva subito → poteva inserire bozza con
  // oauth_connection_id=null → bozza "orfana" non inviabile da Bozze.
  const debounceTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (saveDraft.isError || !open || !dirty || uploading || !accountId || saveDraft.isPending) return;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    // Non salvare bozze senza account mittente: lascerebbe orphan row in
    // email_outbox non recuperabile per l'invio. Aspettiamo il prossimo trigger.
    if (!accountId) return;
    debounceTimerRef.current = window.setTimeout(() => {
      if(sendingRef.current || savingDraftRef.current)return;
      savingDraftRef.current=true;
      saveDraft.mutate(version);
    }, 5000);
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, open, dirty, uploading, accountId, saveDraft.isPending, saveDraft.isError, waiting]);

  const draftCallback=useRef(onDraftChange);
  useEffect(()=>{draftCallback.current=onDraftChange;},[onDraftChange]);
  useEffect(()=>{if(!open||!draftCallback.current)return;draftCallback.current({to:to.split(/[;,]/).map(s=>s.trim()).filter(Boolean),cc:cc.split(/[;,]/).map(s=>s.trim()).filter(Boolean),bcc:bcc.split(/[;,]/).map(s=>s.trim()).filter(Boolean),subject,bodyText,bodyHtml,accountId,attachments:attachments.filter(a=>!a.uploading),files:documentiGenerati,outboxId});},[open,to,cc,bcc,subject,bodyText,bodyHtml,accountId,attachments,documentiGenerati,outboxId]);

  // Send
  // Guard sincrono anti-doppio-invio: due click rapidissimi arrivano PRIMA che
  // isPending (async) disabiliti il bottone → due insert in email_outbox → email
  // duplicata. Il ref blocca la seconda chiamata nello stesso tick.


  const sendMutation = useMutation({
    mutationFn: async () => {
      // 1) Save (o update) bozza con status=queued
      if (!userId || !companyId) throw new Error("Not authenticated");
      if (!accountId) throw new Error("Seleziona un account mittente");
      const recipients = parseEmails(to);
      const ccRecipients = parseEmails(cc);
      const bccRecipients = parseEmails(bcc);
      if (recipients.length === 0) throw new Error("Aggiungi almeno un destinatario");
      const invalid = invalidEmails([...recipients, ...ccRecipients, ...bccRecipients]);
      if (invalid.length > 0) throw new Error(`Email non valida: ${invalid[0]}`);
      if (!subject.trim()) throw new Error("Aggiungi un oggetto");
      if (esclusi.length) throw new Error("Verifica gli allegati prima di inviare.");
      if (attachments.some((a) => a.uploading)) throw new Error("Attendi il caricamento degli allegati");

      const allegatiDaInviare = attachments.filter((a) => !a.uploading);
      for (const documento of documentiGenerati) {
        let caricato = documentiCaricati.current.get(documento);
        if (!caricato) {
          const nome = documento.name.replace(/[^a-zA-Z0-9._-]/g, "_");
          const percorso = `${userId}/${outboxId || "tmp"}/${crypto.randomUUID()}-${nome}`;
          const { error } = await supabase.storage.from("email-attachments")
            .upload(percorso, documento, { contentType: documento.type, upsert: false });
          if (error) throw new Error("Caricamento del documento fallito. Riprova.", { cause: error });
          caricato = { name: documento.name, size: documento.size, mime: documento.type, storage_path: percorso };
          documentiCaricati.current.set(documento, caricato);
        }
        allegatiDaInviare.push(caricato);
      }

      const payload = {
        ...(context.interlocutore ? {interlocutore_context:context.interlocutore} : {}),
        ...(context.procurement ? {procurement_context:serializeProcurement(context.procurement)} : {}),
        user_id: userId,
        company_id: companyId,
        oauth_connection_id: accountId,
        thread_id: initial.threadId,
        in_reply_to_id: initial.inReplyToId,
        to_emails: recipients,
        cc_emails: ccRecipients,
        bcc_emails: bccRecipients,
        subject: subject.trim(),
        body_text: bodyText || (bodyHtml ? htmlToPlainText(bodyHtml) : ""),
        body_html: bodyHtml || bodyText.split("\n").map((l) => `<p>${escapeHtml(l) || "<br/>"}</p>`).join(""),
        attachments: allegatiDaInviare.map((a) => ({
          filename: a.name, size: a.size, mime: a.mime, storage_path: a.storage_path,
          ...(a.bucket ? { bucket: a.bucket } : {}),
        })),
        ...(schedule ? {scheduled_for:new Date(schedule).toISOString(),scheduled_by_mailbox:true}:{}),
        status: "queued" as const,
      };

      let id = outboxId;
      if (id) {
        const { data: salvata, error } = await supabase
          .from("email_outbox")
          .update(payload)
          .eq("id", id)
          .lt("attempts", 3)
          .in("status", ["draft", "failed"])
          .select("id,attempts")
          .maybeSingle();
        if (error) throw error;
        if (!salvata) throw new Error("Invio bloccato. Messaggio già in elaborazione, già inviato o con tre tentativi esauriti. Verifica la consegna.");
      } else {
        const { data, error } = await supabase
          .from("email_outbox")
          .insert(payload)
          .select("id")
          .single();
        if (error) throw error;
        id = data.id as string;
        setOutboxId(id);
      }

      if(schedule)return false;
      await inviaDaCasella(id);
      if (context.storicoScheda && id) await segnaNelloStoricoScheda(id);
      return true;
    },
    onSuccess: (sent) => {
      if(!sent){
        void qc.invalidateQueries({queryKey:["mail-planned"]});
        void qc.invalidateQueries({queryKey:["email-drafts"]});
        void qc.invalidateQueries({queryKey:["email-folder-counts"]});
        toast.success("Email programmata");onOpenChange(false);return;
      }
      toast.success(tr("Email inviata"));
      if (context.storicoScheda) qc.invalidateQueries({ queryKey: ["customer-conversazioni-timeline"] });
      if(context.procurement)qc.invalidateQueries({queryKey:["procurement-history"]});
      void qc.invalidateQueries({queryKey:["email-drafts"]});
      onSent?.();
      qc.invalidateQueries({ queryKey: ["email-threads"] });
      qc.invalidateQueries({ queryKey: ["email-thread-messages"] });
      qc.invalidateQueries({ queryKey: ["email-folder-counts"] });
      onOpenChange(false);
    },
    onError: (e) => toast.error(tr("Invio fallito"), { description: e instanceof Error ? e.message : tr("Invio fallito") }),
    onSettled: () => { sendingRef.current = false; },
  });

  const filesForSend = [...attachments, ...documentiGenerati];
  const totalBytes = filesForSend.reduce((sum, file) => sum + file.size, 0);
  const handleSend = () => {
    if (sendingRef.current || sendMutation.isPending || savingDraftRef.current) return;
    const recipients = parseEmails(to);
    const invalid = invalidEmails([...recipients, ...parseEmails(cc), ...parseEmails(bcc)]);
    const validation = !userId || !companyId ? tr("Sessione scaduta. Accedi di nuovo.")
      : !accountId ? tr("Seleziona un account mittente")
      : recipients.length === 0 ? tr("Aggiungi almeno un destinatario")
      : invalid.length > 0 ? tr("Email non valida: {email}", { email: invalid[0] })
      : !subject.trim() ? tr("Aggiungi un oggetto")
      : attachments.some((a) => a.uploading) ? tr("Attendi il caricamento degli allegati") : null;
    setSendError(validation);
    if (validation) return;
    if (totalBytes > 25 * 1024 ** 2) {
      setSendError("Gli allegati superano 25 MB totali. Rimuovi un file per continuare.");
      return;
    }
    const original = bodyText.split(/^(?:>|-{2,}.*(?:Original|inoltrato)|Il .* ha scritto:)/im)[0];
    if (!filesForSend.length && /\b(?:in allegato|ti allego|vi allego|trovi allegat[oaie]|ho allegato)\b/i.test(original)
      && !window.confirm("Hai menzionato un allegato, ma non ci sono file. Continuare senza allegati?")) return;
    if(debounceTimerRef.current)clearTimeout(debounceTimerRef.current);
    if(schedule&&!(Date.parse(schedule)>Date.now()+10000)){setSendError("Scegli un orario futuro.");return;}
    sendingRef.current = true;
    if(!mailboxTools||schedule){sendMutation.mutate();return;}
    setWaiting(true);
    timer.current=window.setTimeout(()=>{timer.current=null;setWaiting(false);sendMutation.mutate();},10000);
  };

  const orderDocuments = orderId ? (<OrderDocumentAttacher
              orderId={orderId}
              alreadyAttached={attachments.map((a) => a.storage_path)}
              onAttach={(doc) =>
                setAttachments((prev) => [
                  ...prev,
                  {
                    name: doc.name,
                    size: doc.size ?? 0,
                    mime: doc.mime ?? "application/octet-stream",
                    storage_path: doc.file_url,
                    bucket: doc.bucket,
                  },
                ])
              }
              onDetach={(url) =>
                setAttachments((prev) => prev.filter((a) => a.storage_path !== url))
              }
            />) : null;
  const isSending = sendMutation.isPending;
  const [closing,setClosing] = useState(false);
  const requestClose = async () => {
    if (sendingRef.current || closing) return;
    if (uploading || savingDraftRef.current) {
      toast.info(tr("Attendi il completamento del salvataggio o del caricamento."));
      return;
    }
    if (!dirty) return onOpenChange(false);
    if (!accountId) {
      if (window.confirm(tr("Nessun mittente attivo. Chiudere senza salvare le modifiche?"))) onOpenChange(false);
      return;
    }
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    savingDraftRef.current = true;
    setClosing(true);
    try {
      await saveDraft.mutateAsync(version);
      onOpenChange(false);
    } catch {
      toast.error(tr("Bozza non salvata. Il messaggio resta aperto."));
    } finally {
      setClosing(false);
    }
  };
  const hasActiveSender = !senderError && !!accountId && !!connections?.some((connection) => connection.id === accountId);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) void requestClose(); }}>
      {/* dvh (non vh): su iOS Safari/tastiera aperta il footer con "Invia" finiva fuori dal viewport visibile */}
      <DialogContent aria-busy={closing} ref={node => { if (node) node.inert = closing; }} onOpenAutoFocus={event=>{if(context.openTemplates)event.preventDefault();}} className="flex h-[calc(100dvh-2rem)] max-h-[90dvh] w-[calc(100vw-1rem)] max-w-4xl flex-col overflow-hidden rounded-2xl border-blue-100 p-0 shadow-2xl">
        {waiting&&<div role="status" className="flex justify-between bg-blue-50 p-3 text-sm">Invio tra 10 secondi<button className="font-semibold text-blue-700" onClick={()=>{if(timer.current===null)return;window.clearTimeout(timer.current);timer.current=null;sendingRef.current=false;setWaiting(false);}}>Annulla invio</button></div>}
        <div className="flex min-h-0 flex-1 flex-col" ref={n=>{if(n)n.inert=waiting||isSending;}}>
        <DialogHeader className="shrink-0 border-b border-blue-100 bg-blue-50/60 px-4 py-3">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Mail className="h-4 w-4 text-blue-600" />
            {documentSummary ? tr("Email al fornitore") : context.mode === "reply" || context.mode === "replyAll" ? tr("Rispondi") :
             context.mode === "forward" ? tr("Inoltra") : context.conversationDraftKey?tr("Modifica email"):tr("Nuova email")}
          </DialogTitle>
          <DialogDescription className="sr-only">{tr("Controlla mittente, destinatari, oggetto e messaggio prima di inviare l’email.")}</DialogDescription>
          {documentSummary && <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600"><span className="font-medium">{documentSummary.title}</span><Badge variant="outline" className="border-blue-200 bg-white text-blue-800">{documentSummary.mode === "pdf" ? tr("PDF allegato") : documentSummary.mode === "pdf-excel" ? tr("PDF + Excel allegati") : tr("Testo completo")}</Badge><span>{documentSummary.rows} {documentSummary.rows === 1 ? tr("voce") : tr("voci")}</span><span className="text-slate-500">{tr("Controlla e modifica prima di inviare.")}</span></div>}
        </DialogHeader>

        <div className="flex-1 space-y-3 overflow-y-auto bg-white px-4 py-3">
          {esclusi.length > 0 && <div role="alert" className="rounded-md border border-destructive/40 p-3 text-sm">
            <p className="break-words">File non allegati (limite 25 MB per file o caricamento fallito) · {esclusi.join(", ")}</p>
            <button type="button" className="mt-1 underline" onClick={() => setEsclusi([])}>Continua senza questi file</button>
          </div>}
          {sendError && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{sendError}</p>}
          {/* Account mittente */}
          {senderError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{tr("Impossibile caricare le caselle email.")} <Button variant="link" size="sm" onClick={()=>void reloadSenders()}>{tr("Riprova")}</Button></div>}
          {connections && connections.length > 0 && (
            <div>
              <Label htmlFor={`${formId}-sender`} className="text-xs">{tr("Da")}</Label>
              {selectedAccountId && !accountId && <p role="alert" className="text-xs text-amber-800">{tr("Il mittente originale non è disponibile. Scegli una casella attiva.")}</p>}
              <Select value={accountId} onValueChange={setAccountId}>
                <SelectTrigger id={`${formId}-sender`} className="h-9">
                  <SelectValue placeholder={tr("Seleziona account…")} />
                </SelectTrigger>
                <SelectContent>
                  {connections.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      <span className="flex items-center gap-2">
                        <Badge variant="outline" className="text-[10px]">
                          {c.provider}
                        </Badge>
                        {c.email_address}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {connections && connections.length === 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
              <p className="font-medium">{tr("Nessuna casella email collegata")}</p>
              <p className="mt-0.5 text-amber-700">{tr("Devi collegare almeno un account email per inviare messaggi.")}</p>
              <Link
                to={context.mailboxSettings ?? "/azienda/impostazioni/mio-profilo?tab=email"}
                onClick={event => { if (dirty || uploading) {event.preventDefault(); void requestClose();} else onOpenChange(false); }}
                className="mt-2 inline-flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
              >
                {tr("Vai a Impostazioni Email →")}
              </Link>
            </div>
          )}

          {/* To — con autocomplete da anagrafica + storico email */}
          <div>
            <div className="flex items-center justify-between">
              <Label className="text-xs">A</Label>
              <button
                type="button"
                className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1"
                onClick={() => setShowCcBcc((v) => !v)}
                aria-expanded={showCcBcc}
              >
                {showCcBcc ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                {tr("Cc/Ccn")}
              </button>
            </div>
            <RecipientField
              value={to}
              onChange={(value) => { setTo(value); setSendError(null); }}
              placeholder={tr("Inizia a digitare nome o email…")}
              companyId={companyId}
              ariaLabel={tr("Destinatari")}
              autoFocus={!context.openTemplates}
            />
          </div>

          {showCcBcc && (
            <>
              <div>
                <Label className="text-xs">{tr("Cc")}</Label>
                <RecipientField
                  value={cc}
                  onChange={setCc}
                  placeholder="cc@…"
                  companyId={companyId}
                  ariaLabel={tr("Destinatari in copia")}
                />
              </div>
              <div>
                <Label className="text-xs">{tr("Ccn")}</Label>
                <RecipientField
                  value={bcc}
                  onChange={setBcc}
                  placeholder={tr("ccn@… (nascosti agli altri)")}
                  companyId={companyId}
                  ariaLabel={tr("Destinatari in copia nascosta")}
                />
              </div>
            </>
          )}

          <div>
            <Label htmlFor={`${formId}-subject`} className="text-xs">{tr("Oggetto")}</Label>
            <Input
              id={`${formId}-subject`}
              value={subject}
              onChange={(e) => { setSubject(e.target.value); setBeforeTemplate(null); setSendError(null); }}
              placeholder={tr("Oggetto del messaggio")}
              className="h-9"
            />
          </div>

          <div>
            <Label className="text-xs max-sm:hidden">{tr("Messaggio")}</Label>
            <RichTextEditor
              value={bodyHtml}
              onChange={(html, text) => {
                setBeforeTemplate(null);
                setBodyHtml(html);
                setBodyText(text);
              }}
              placeholder={tr("Scrivi il tuo messaggio…")}
              rows={12}
            />
          </div>

          {context.mode==="forward" && context.source && <OriginalFiles key={context.source.id} mailId={context.source.id}
            disabled={isSending || waiting || uploading} attach={file=>{
              if(filesForSend.some(a=>a.name===file.name && a.size===file.size) && !window.confirm("Un file con lo stesso nome e peso è già presente. Allegarlo di nuovo?")) return;
              void handleFileUpload([file]);
            }}/>}
          {!!filesForSend.length && <p className={totalBytes > 25 * 1024 ** 2 ? "text-xs text-red-700" : "text-xs text-muted-foreground"} role="status">
            {filesForSend.length} file · {(totalBytes / 1024 ** 2).toLocaleString("it-IT", {maximumFractionDigits:2})} / 25 MB
          </p>}
          {documentiGenerati.map((d,i) => <p key={`${d.name}:${i}`} className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs text-muted-foreground"><span className="flex min-w-0 gap-1"><span>{tr("Allegato")} · </span><AnteprimaAllegatoBozza file={d}/></span>{onDraftChange&&<button type="button" aria-label={`${tr("Rimuovi")} ${d.name}`} onClick={()=>setFileLocali(files=>files.filter((_,index)=>index!==i))} disabled={isSending}><X className="size-3.5"/></button>}</p>)}
          {attachments.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs">{tr("Allegati ({n})", { n: attachments.length })}</Label>
              <div className="flex flex-wrap gap-2">
                {attachments.map((a) => (
                  <div
                    key={a.storage_path}
                    className={cn(
                      "flex items-center gap-2 px-2.5 py-1.5 rounded-md border bg-muted/20 text-xs",
                      a.uploading && "opacity-60",
                    )}
                  >
                    {a.uploading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                    )}
                    <span className="max-w-[200px] truncate font-medium"><AnteprimaAllegatoBozza stored={a}/></span>
                    <span className="text-muted-foreground">
                      {a.size >= 1048576 ? `${(a.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(a.size / 1024))} KB`}
                    </span>
                    {!a.uploading && (
                      <button
                        type="button"
                        onClick={() => removeAttachment(a.storage_path)}
                        className="text-muted-foreground hover:text-rose-600"
                        title={tr("Rimuovi")}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              handleFileUpload(e.target.files);
              e.target.value = "";
            }}
          />

          {orderId && (documentSummary ? <details className="rounded-xl border border-slate-200 p-3"><summary className="cursor-pointer text-xs font-medium text-slate-600">{tr("Aggiungi altri documenti della commessa")}</summary><div className="mt-3">{orderDocuments}</div></details> : orderDocuments)}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-blue-100 bg-gradient-to-r from-white via-blue-50/40 to-white px-4 py-2.5">
          {/* 2026-05-26 (audit fix P1): disabilito Invia anche se allegati
              stanno ancora caricando. Prima si cliccava → toast.error "Attendi"
              ma il bottone restava cliccabile (e n-click partivano N submit). */}
          {mailboxTools&&<details className="text-xs"><summary className="cursor-pointer text-blue-700">{schedule?new Date(schedule).toLocaleString("it-IT"):"Programma"}</summary><input className="rounded border p-1" aria-label="Data e ora invio" type="datetime-local" value={schedule} onChange={e=>setSchedule(e.target.value)}/><button onClick={()=>setSchedule("")}>Azzera</button></details>}
          <Button
            onClick={handleSend}
            disabled={esclusi.length > 0 || isSending || saveDraft.isPending || !hasActiveSender || attachments.some((a) => a.uploading)}
            className="gap-2 rounded-xl bg-blue-600 px-5 hover:bg-blue-700"
            size="sm"
            title={attachments.some((a) => a.uploading) ? tr("Attendi il caricamento degli allegati") : undefined}
          >
            {isSending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {tr("Invio…")}
              </>
            ) : attachments.some((a) => a.uploading) ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {tr("Allegati ({n})", { n: attachments.filter((a) => a.uploading).length })}
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                {schedule?"Programma invio":tr("Invia")}
              </>
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            className="h-9 w-9 rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-700"
            onClick={() => fileInputRef.current?.click()}
            title={tr("Allega file (max 25 MB ciascuno)")}
            aria-label={tr("Allega file")}
          >
            <Paperclip className="h-4 w-4" />
          </Button>

          <div className="flex flex-wrap items-center gap-1">
            <EmailTemplatePicker defaultOpen={!!context.openTemplates} companyIdOverride={companyId} hasContent={!!(subject.trim()||bodyText.trim()||bodyHtml.trim())}
              onApply={(t,mode) => {
                setBeforeTemplate({subject,bodyHtml,bodyText});
                setSubject(mode==='append'&&subject.trim()?subject:t.subject);
                const nextText=mode==='append'&&bodyText?`${bodyText}\n\n${t.body_text}`:t.body_text;
                setBodyHtml(mode==='append'&&haFormattazioneEmail(bodyHtml)?`${bodyHtml}${htmlDaTestoEmail('\n'+t.body_text)}`:htmlDaTestoEmail(nextText));
                setBodyText(nextText);
              }}
            />
            {beforeTemplate&&<Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={()=>{setSubject(beforeTemplate.subject);setBodyHtml(beforeTemplate.bodyHtml);setBodyText(beforeTemplate.bodyText);setBeforeTemplate(null);}}>{tr('Annulla applicazione template')}</Button>}
          </div>

          <span className={cn(
            "ml-auto inline-flex items-center gap-1 text-[11px]",
            autoSaveStatus === "saving" && "text-muted-foreground",
            autoSaveStatus === "saved" && "text-emerald-600",
            autoSaveStatus === "error" && "text-rose-600",
            autoSaveStatus === "idle" && !onDraftChange && "text-transparent",
          )}>
            {autoSaveStatus === "saving" && <><Loader2 className="h-3 w-3 animate-spin" /> {tr("Salvataggio…")}</>}
            {autoSaveStatus === "saved" && !dirty && <><Save className="h-3 w-3" /> {tr("Bozza salvata")}</>}
            {autoSaveStatus === "error" && <button type="button" className="underline" onClick={()=>{saveDraft.reset();setAutoSaveStatus("idle");}}>{tr("Errore salvataggio")}<span className="sr-only"> · {tr("Riprova")}</span></button>}
            {autoSaveStatus === "idle" && <>{onDraftChange?tr("Stessa bozza della conversazione"):"·"}</>}
          </span>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => void requestClose()}
            disabled={isSending || closing || uploading}
            className="rounded-lg text-slate-600 hover:bg-slate-100 max-sm:hidden"
          >
            <X className="h-3.5 w-3.5 mr-1" />
            {onDraftChange?tr("Torna alla conversazione"):tr("Chiudi")}
          </Button>
        </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
