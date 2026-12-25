import { refreshCompanyWhatsappConversations } from "@/lib/companyWhatsappRefresh";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CompanyWhatsappContextHistory } from "./CompanyWhatsappContextHistory";
import { MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { useCompanyWhatsappContextPermission } from "@/hooks/useCompanyWhatsappContextPermission";
import {
  companyWaInvoke,
  useCompanyWhatsappLocale,
} from "@/hooks/useCompanyWhatsappLocale";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CompanyWhatsappEditor } from "./CompanyWhatsappEditor";
import { Label } from "@/components/ui/label";


export type CompanyWhatsappContextType =
  | "customer"
  | "opportunity"
  | "appointment"
  | "quote"
  | "order"
  | "supplier"
  | "employee"
  | "team";
export interface CompanyWhatsappContext {
  type: CompanyWhatsappContextType;
  id: string;
}
export interface CompanyWhatsappActionProps {
  companyId: string | null | undefined;
  context: CompanyWhatsappContext;
  recipientLabel?: string;
  recipientPhone?: string | null;
  initialText?: string;
  canSend?: boolean;
  compact?: boolean;
  embedded?: boolean;
  onSent?: () => void;
  document?: { name: string; generate: () => Promise<Blob> };
}

/** The context id is the authority. The server resolves both ownership and
 * destination afresh; a phone shown by a page is never used as a send override. */

export function CompanyWhatsappAction(props: CompanyWhatsappActionProps) {
  const allowed = useCompanyWhatsappContextPermission(props.context.type);
  if (!props.companyId || !allowed) return null;
  return (
    <CompanyWhatsappActionInner
      key={`${props.companyId}:${props.context.type}:${props.context.id}`}
      {...props}
      companyId={props.companyId}
    />
  );
}

function CompanyWhatsappActionInner(
  {
    companyId,
    context,
    recipientLabel,
    recipientPhone,
    initialText = "",
    compact,
    embedded = false,
    onSent,
    document,
    canSend = true,
  }: CompanyWhatsappActionProps & { companyId: string },
) {
  const status = useCompanyWhatsappLocale(companyId);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(initialText);
  const [file, setFile] = useState<File | null>(null);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<string | null>(null);
  const generatedRecipient = useRef<string | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const canSendNow = canSend && !!status.data?.enabled && !status.data?.suspended;
  const sessions = status.data?.sessions ?? [];
  const connected = sessions.filter((s) => s.state === "connected");
  const sessionId = selected || (connected.length === 1 ? connected[0].id : "");
  const ready = !!sessionId && connected.some((s) => s.id === sessionId);
  const changeDraft = () => {
    request.current = null;
  };
  const prepareDocument = async () => {
    if (!document || inFlight.current || !canSendNow) return;
    inFlight.current = true;
    setBusy(true);
    setFile(null);
    generatedRecipient.current = null;
    changeDraft();
    try {
      // Capture before the asynchronous renderer: the backend compares this
      // precondition against its fresh record destination, never as an override.
      const expectedPhone = (recipientPhone ?? "").replace(/[^0-9]/g, "");
      if (!/^[0-9]{7,15}$/.test(expectedPhone)) {
        throw new Error("Verifica numero della scheda e aggiorna prima di generare PDF.");
      }
      const blob = await document.generate();
      if (blob.size > 8_000_000) throw new Error("PDF troppo grande: massimo 8 MB.");
      if (!blob.size || await blob.slice(0, 5).text() !== "%PDF-") {
        throw new Error("Il documento generato non è un PDF valido.");
      }
      if (!mounted.current) return;
      generatedRecipient.current = expectedPhone;
      setFile(new File([blob], document.name, { type: "application/pdf" }));
      changeDraft();
    } catch (e) {
      if (mounted.current) toast.error((e as Error).message);
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const send = async () => {
    if (inFlight.current || !canSendNow || !ready || (!text.trim() && !file)) return;
    inFlight.current = true;
    setBusy(true);
    request.current ??= crypto.randomUUID();
    const payload: Record<string, unknown> = {
      context,
      session_id: sessionId,
      request_id: request.current,
      text: text.trim(),
    };
    try {
      if (file) {
        if (file.size > 8_000_000) {
          throw new Error("Allegato troppo grande: massimo 8 MB.");
        }
        if (
          !["image/jpeg", "image/png", "image/webp", "application/pdf"]
            .includes(file.type)
        ) throw new Error("Scegli una foto JPEG, PNG, WebP oppure un PDF.");
        if (text.trim().length > 1024) {
          throw new Error(
            "La didascalia può contenere massimo 1024 caratteri.",
          );
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 8192) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        }
        payload.media_base64 = btoa(binary);
        payload.media_type = file.type;
        if (generatedRecipient.current) {
          payload.expected_recipient_phone = generatedRecipient.current;
        }
      }
      await companyWaInvoke("send_context", companyId, payload);
      // A closed dialog must still refresh the company that actually sent it.
      void refreshCompanyWhatsappConversations(queryClient, companyId);
      if (!mounted.current) return;
      request.current = null;
      setText("");
      setFile(null);
      generatedRecipient.current = null;
      setOpen(false);
      toast.success("Messaggio accettato da WhatsApp QR Code");
      onSent?.();
    } catch (e) {
      if (mounted.current) toast.error((e as Error).message);
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  if (!canSendNow && !status.data?.history_allowed) return null;
  const content = <div className="space-y-4">
    {canSendNow && <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/20 p-3">
        <div className="min-w-0 text-sm"><p className="text-xs text-muted-foreground">Destinatario</p><strong>{recipientLabel || "Recapito della scheda"}</strong><p className="text-xs text-muted-foreground">{recipientPhone || "Numero verificato sulla scheda salvata"}</p></div>
        <div className="min-w-[220px] space-y-1">
          <Label htmlFor={`wa-sender-${context.id}`} className="text-xs text-muted-foreground">Numero mittente</Label>
          <Select value={sessionId} disabled={busy} onValueChange={value => { setSelected(value); changeDraft(); }}>
            <SelectTrigger id={`wa-sender-${context.id}`}><SelectValue placeholder="Seleziona un numero collegato" /></SelectTrigger>
            <SelectContent>{sessions.map(s => <SelectItem key={s.id} value={s.id} disabled={s.state !== "connected"}>{s.phone ? `+${s.phone}` : "Numero da verificare"}{s.state !== "connected" ? " · non connesso" : ""}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      {!ready && <p role="status" className="rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">Collega un numero dalle Integrazioni oppure seleziona una sessione connessa.</p>}
      <CompanyWhatsappEditor text={text} onTextChange={value => { setText(value); changeDraft(); }} file={file}
        onFileChange={value => { generatedRecipient.current = null; setFile(value); changeDraft(); }}
        busy={busy} disabled={!ready} onSend={() => void send()}
        documentAction={document && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void prepareDocument()}>Prepara PDF della scheda</Button>} />
    </>}
    <details className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-medium">Conversazione della scheda</summary>
      <CompanyWhatsappContextHistory companyId={companyId} context={context} open={embedded || open} />
    </details>
    <p className="text-[11px] text-muted-foreground">Un esito incerto non viene reinviato automaticamente. Controlla la conversazione prima di creare un nuovo invio.</p>
  </div>;
  if (embedded) return content;
  return <>
    <Button type="button" variant="outline" size={compact ? "sm" : "default"} onClick={() => setOpen(true)}>
      <MessageCircle className="mr-2 h-4 w-4" />{canSendNow ? "WhatsApp QR Code" : "Storico WhatsApp QR Code"}
    </Button>
    <Dialog open={open} onOpenChange={v => { if (!busy) setOpen(v); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{canSendNow ? "Scrivi con WhatsApp QR Code" : "Storico WhatsApp QR Code"}</DialogTitle>
          <DialogDescription>Invio dal numero aziendale collegato. Il destinatario viene verificato sulla scheda salvata.</DialogDescription>
        </DialogHeader>
        {content}
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>Chiudi</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
