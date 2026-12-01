import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CompanyWhatsappContextHistory } from "./CompanyWhatsappContextHistory";
import { MessageCircle, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { usePermissions } from "@/hooks/usePermissions";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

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
interface Props {
  companyId: string | null | undefined;
  context: CompanyWhatsappContext;
  recipientLabel?: string;
  recipientPhone?: string | null;
  initialText?: string;
  canSend?: boolean;
  compact?: boolean;
  document?: { name: string; generate: () => Promise<Blob> };
}

/** The context id is the authority. The server resolves both ownership and
 * destination afresh; a phone shown by a page is never used as a send override. */
export function CompanyWhatsappAction(props: Props) {
  const p = usePermissions();
  const permission: Record<CompanyWhatsappContextType, boolean> = {
    customer: p.canEditCustomers,
    opportunity: p.canEditMarketingOpportunities,
    appointment: !p.solaLettura &&
      (p.canEditOrders || p.canEditMarketingOpportunities),
    quote: p.canEditPreventivi,
    order: p.canEditOrders,
    supplier: p.canManageSuppliers,
    employee: p.canEditOperai || p.canEditPersone,
    team: p.canEditSettingsOrders,
  };
  const allowed = !p.isLoading && !p.solaLettura &&
    permission[props.context.type];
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
    document,
    canSend = true,
  }: Props & { companyId: string },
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
      if (!mounted.current) return;
      request.current = null;
      void queryClient.invalidateQueries({
        queryKey: [
          "company-openwa-context-history",
          companyId,
          context.type,
          context.id,
        ],
      });
      setText("");
      setFile(null);
      generatedRecipient.current = null;
      setOpen(false);
      toast.success("Messaggio accettato da WhatsApp Locale");
    } catch (e) {
      if (mounted.current) toast.error((e as Error).message);
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  if (!canSendNow && !status.data?.history_allowed) return null;
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size={compact ? "sm" : "default"}
        onClick={() => setOpen(true)}
      >
        <MessageCircle className="mr-2 h-4 w-4" />{canSendNow ? "WhatsApp Locale" : "Storico WhatsApp Locale"}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!busy) setOpen(v);
        }}
      >
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{canSendNow ? "Scrivi con WhatsApp Locale" : "Storico WhatsApp Locale"}</DialogTitle>
            <DialogDescription>
              {canSendNow ? "Invio dal numero aziendale collegato. Il destinatario viene verificato sulla scheda salvata." : "Gli invii sono disabilitati. Puoi consultare lo storico di questa scheda."}
            </DialogDescription>
          </DialogHeader>
          {canSendNow && <div className="space-y-4">
            <p className="break-words text-sm">
              Destinatario:{" "}
              <strong>{recipientLabel || "Recapito della scheda"}</strong>
              {recipientPhone ? ` · ${recipientPhone}` : ""}
            </p>
            <div className="space-y-1">
              <Label htmlFor={`wa-sender-${context.id}`}>Numero mittente</Label>
              <select
                id={`wa-sender-${context.id}`}
                className="w-full rounded border bg-background p-2"
                value={sessionId}
                disabled={busy}
                onChange={(e) => {
                  setSelected(e.target.value);
                  changeDraft();
                }}
              >
                <option value="">Seleziona un numero collegato</option>
                {sessions.map((s) => (
                  <option
                    key={s.id}
                    value={s.id}
                    disabled={s.state !== "connected"}
                  >
                    {s.phone ? `+${s.phone}` : "Numero da verificare"}
                    {s.state !== "connected" ? " · non connesso" : ""}
                  </option>
                ))}
              </select>
            </div>
            {!ready && (
              <p role="status" className="text-sm text-muted-foreground">
                Collega un numero dalle Integrazioni oppure seleziona una
                sessione connessa.
              </p>
            )}
            <div className="space-y-1">
              <Label htmlFor={`wa-text-${context.id}`}>Messaggio</Label>
              <Textarea
                id={`wa-text-${context.id}`}
                value={text}
                disabled={busy}
                maxLength={file ? 1024 : 4096}
                onChange={(e) => {
                  setText(e.target.value);
                  changeDraft();
                }}
              />
            </div>
            {document && (
              <div className="space-y-1">
                <Button type="button" variant="outline" disabled={busy}
                  onClick={() => void prepareDocument()}>
                  Prepara PDF della scheda
                </Button>
                <p className="text-xs text-muted-foreground">
                  Il PDF viene preparato solo su richiesta. Controlla l’allegato prima di inviarlo.
                </p>
              </div>
            )}
            {file && <div className="flex items-center justify-between gap-2 text-sm">
              <span className="break-all">Allegato: {file.name}</span>
              <Button type="button" variant="ghost" size="sm" disabled={busy}
                onClick={() => { setFile(null); generatedRecipient.current = null; changeDraft(); }}>Rimuovi allegato</Button>
            </div>}
            <div className="space-y-1">
              <Label
                htmlFor={`wa-file-${context.id}`}
                className="flex items-center gap-1"
              >
                <Paperclip className="h-3 w-3" />Foto o PDF, massimo 8 MB
              </Label>
              <Input
                key={file?.name ?? "empty"}
                id={`wa-file-${context.id}`}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                disabled={busy}
                onChange={(e) => {
                  generatedRecipient.current = null;
                  setFile(e.target.files?.[0] ?? null);
                  changeDraft();
                }}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              L’eventuale documento va allegato esplicitamente. Un esito incerto
              non viene reinviato automaticamente; controlla la conversazione
              prima di creare un nuovo invio.
            </p>
          </div>}
          <CompanyWhatsappContextHistory
            companyId={companyId}
            context={context}
            open={open}
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Annulla
            </Button>
            {canSendNow && <Button
              type="button"
              disabled={busy || !ready || (!text.trim() && !file)}
              onClick={() => void send()}
            >
              {busy ? "Invio in corso…" : "Invia con WhatsApp Locale"}
            </Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
