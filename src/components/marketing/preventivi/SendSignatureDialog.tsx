import { emailVera } from "@/lib/preventivatore/selezionaCliente";
import { useNativeEmailAction } from "@/hooks/useNativeEmailAction";
import { useState, useEffect, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { Label } from "@/components/ui/label";
import { CheckCircle, Copy, ExternalLink, Loader2, MessageCircle, Send } from "lucide-react";
import { toast } from "sonner";
import type { SendSignatureParams } from "@/hooks/useSignatureActions";
import { CosaRiceve, ErroreCampo } from "@/components/fea/CosaRiceve";
import { erroreEmail, erroreTelefono } from "@/lib/fea/richiediFirmaValidation";
import { linkWhatsAppConTesto } from "@/lib/orders/salInvioLink";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Shape della risposta attesa da `send-quote-signature` edge function,
 * limitata ai soli campi effettivamente letti dal dialog. Campi extra sono
 * tollerati ma non usati: l'edge fn può evolvere senza rompere questo contratto.
 */
export interface SendSignatureResult {
  signature_link?: string;
  expires_at?: string;
  [key: string]: unknown;
}

interface SendSignatureDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clientEmail: string | null;
  clientName: string | null;
  clientPhone?: string | null;
  quoteNumber: string;
  /** Giorni di validita' scritti nel builder: unica fonte per il default. */
  validityDays?: number | null;
  onSend: (params: SendSignatureParams) => Promise<SendSignatureResult>;
  isSending: boolean;
}

export function SendSignatureDialog({
  open,
  onOpenChange,
  clientEmail,
  clientName,
  clientPhone,
  quoteNumber,
  validityDays,
  onSend,
  isSending,
}: SendSignatureDialogProps) {
  const t = useT();
  const canPrepare = useNativeEmailAction("email_documenti.1");
  const canSend = useNativeEmailAction("email_documenti.2", canPrepare);
  const defaultDays = validityDays && validityDays > 0 ? validityDays : 30;
  const [email, setEmail] = useState(emailVera(clientEmail) ?? "");
  const [name, setName] = useState(clientName || "");
  const [phone, setPhone] = useState(clientPhone || "");
  const [message, setMessage] = useState("");
  const [days, setDays] = useState(defaultDays);
  const [sent, setSent] = useState(false);
  const [toccati, setToccati] = useState({ email: false, telefono: false });
  const erroreMail = erroreEmail(email);
  const erroreTel = erroreTelefono(phone);
  const [resultLink, setResultLink] = useState<string | null>(null);

  const eraAperto = useRef(false);
  // Un refetch dopo l'invio può aggiornare l'anagrafica: il link resta visibile.
  useEffect(() => {
    if (open && !eraAperto.current) {
      setEmail(emailVera(clientEmail) ?? "");
      setName(clientName || "");
      setPhone(clientPhone || "");
      setMessage("");
      setDays(defaultDays);
      setSent(false);
      setToccati({ email: false, telefono: false });
      setResultLink(null);
    }
    eraAperto.current = open;
  }, [open, clientEmail, clientName, clientPhone, defaultDays]);

  const handleSend = async () => {
    if (!canSend) return;
    if (erroreMail || erroreTel) {
      setToccati({ email: true, telefono: true });
      document.getElementById(erroreMail ? "sig-email" : "sig-phone")?.focus();
      return;
    }
    try {
      const result = await onSend({
        recipientEmail: email.trim(),
        recipientName: name.trim() || "Cliente",
        recipientPhone: phone.trim() || undefined,
        customMessage: message.trim() || undefined,
        expiresDays: days,
      });
      if (result?.signature_link) {
        setResultLink(result.signature_link);
      }
      setSent(true);
    } catch {
      // error handled by mutation
    }
  };

  const handleCopy = () => {
    if (resultLink) {
      navigator.clipboard.writeText(resultLink);
      toast.success(t("Link copiato!"));
    }
  };

  const testoWhatsApp =
    `Salve${name ? ` ${name}` : ""},\n\n` +
    `Le inviamo il preventivo ${quoteNumber} per la sua approvazione con firma elettronica.\n\n` +
    `Può visualizzare e firmare il preventivo direttamente da questo link:\n${resultLink ?? ""}\n\n` +
    `Il link è valido per ${days} giorni.\n\nPer qualsiasi informazione è a nostra disposizione.\n\nCordiali saluti.`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent struttura="scorrevole" className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Invia per firma")}</DialogTitle>
          <DialogDescription className="max-sm:sr-only">{t("Invia l'offerta {quoteNumber} al cliente: riceve un'email con il link per leggerla e firmarla.", { quoteNumber: String(quoteNumber ?? "") })}</DialogDescription>
        </DialogHeader>

        {!sent ? (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="sig-email">{t("Email destinatario *")}</Label>
              <Input id="sig-email" type="email" autoComplete="email" className="min-h-11"
                value={email} onChange={(e) => setEmail(e.target.value)} placeholder="cliente@email.com"
                aria-invalid={toccati.email && !!erroreMail} aria-describedby="sig-email-errore" onBlur={() => setToccati((p) => ({ ...p, email: true }))} />
              <ErroreCampo id="sig-email-errore">{toccati.email && erroreMail ? t(erroreMail) : null}</ErroreCampo>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sig-name">{t("Nome destinatario")}</Label>
              <Input id="sig-name" autoComplete="name" className="min-h-11"
                value={name} onChange={(e) => setName(e.target.value)} placeholder="Mario Rossi" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sig-phone">{t("Cellulare (opzionale)")}</Label>
              <Input id="sig-phone" type="tel" inputMode="tel" autoComplete="tel" className="min-h-11"
                value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="333 123 4567"
                aria-invalid={toccati.telefono && !!erroreTel} aria-describedby="sig-phone-errore" onBlur={() => setToccati((p) => ({ ...p, telefono: true }))} />
              <ErroreCampo id="sig-phone-errore">{toccati.telefono && erroreTel ? t(erroreTel) : null}</ErroreCampo>
            </div>
            <details className="border-y">
              <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">
                {t("Opzioni di invio · {n} giorni", { n: days })}
              </summary>
              <div className="space-y-3 pb-3">
                <div className="space-y-1.5">
                  <Label htmlFor="sig-days">{t("Validità (giorni)")}</Label>
                  <Input id="sig-days" type="number" min={1} max={365} className="min-h-11"
                    value={days} onChange={(e) => setDays(parseInt(e.target.value) || defaultDays)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sig-message">{t("Messaggio (opzionale)")}</Label>
                  <TestoCheCresce id="sig-message" value={message} onChange={(e) => setMessage(e.target.value)} minRighe={3} maxAltezza={320} />
                </div>
              </div>
            </details>
            <CosaRiceve telefono={phone} />
          </div>
        ) : (
          <div className="space-y-4 py-4">
            <div className="flex flex-col items-center gap-3 text-center">
              <CheckCircle className="h-12 w-12 text-primary" />
              <p className="font-medium">{t("Richiesta di firma inviata")}</p>
              <p className="text-sm text-muted-foreground">
                {t("Il cliente può aprire il link e richiedere il codice.")}
              </p>
            </div>

            {resultLink && (
              <div className="space-y-2">
                <Label>{t("Link di firma")}</Label>
                <div className="flex gap-2">
                  <Input aria-label={t("Link di firma")} value={resultLink} readOnly className="min-h-11 text-xs" />
                  <Button variant="outline" size="icon" className="size-11 shrink-0" aria-label={t("Copia link di firma")} onClick={handleCopy}>
                    <Copy className="h-4 w-4" />
                  </Button>
                  <Button variant="outline" size="icon" className="size-11 shrink-0" asChild>
                    <a href={resultLink} target="_blank" rel="noopener noreferrer" aria-label={t("Apri link di firma")}>
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  </Button>
                </div>
              </div>
            )}

            {resultLink && (
              <Button variant="outline" className="min-h-11 w-full gap-2" asChild>
                {/* Il prefisso 39 lo mette linkWhatsApp: senza, wa.me apriva un numero di un altro Paese. */}
                <a href={linkWhatsAppConTesto(phone, testoWhatsApp) ?? `https://wa.me/?text=${encodeURIComponent(testoWhatsApp)}`} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="size-4" />{t("Invia via WhatsApp")}
                </a>
              </Button>
            )}
          </div>
        )}
        <DialogFooter>
          {sent ? <Button className="min-h-11" onClick={() => onOpenChange(false)}>{t("Chiudi")}</Button> : (
            <>
              <Button variant="outline" className="min-h-11 max-sm:hidden" onClick={() => onOpenChange(false)}>{t("Annulla")}</Button>
              <Button className="min-h-11" onClick={handleSend} disabled={!canSend || isSending}>
                {isSending ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Send className="mr-2 size-4" />}
                {isSending ? t("Invio in corso…") : t("Invia per la firma")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
