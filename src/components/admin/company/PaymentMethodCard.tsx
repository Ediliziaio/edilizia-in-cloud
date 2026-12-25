import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Save, Loader2, Link as LinkIcon, Copy, Check } from "lucide-react";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { AvvisoScheda } from "./AvvisoScheda";
import { ElencoDati, Riquadro } from "./Riquadro";
import type { Company } from "@/types/auth";

// NB: "comped" = regalata (demo, partner, early adopter). Non contabilizzata
// nel MRR. La colonna companies.payment_method è TEXT senza enum DB, quindi
// lo storage accetta il valore senza bisogno di migrazione.
type PaymentMethodType = "none" | "stripe" | "bank_transfer" | "sepa_debit" | "comped" | "other";

interface PaymentMethodCardProps {
  company: Company;
  onSave: (data: {
    payment_method: string;
    bank_iban: string | null;
    bank_account_holder: string | null;
    bank_name: string | null;
    payment_notes: string | null;
  }) => Promise<void>;
  isSaving: boolean;
  onGenerateCheckout?: (billingPeriod?: string) => void;
  isGeneratingCheckout?: boolean;
  checkoutUrl?: string | null;
}

// IBAN validation: checks format and basic structure
function validateIban(iban: string): { valid: boolean; message: string } {
  const cleaned = iban.replace(/\s/g, "").toUpperCase();
  if (!cleaned) return { valid: false, message: "" };
  if (cleaned.length < 15 || cleaned.length > 34) {
    return { valid: false, message: "Lunghezza IBAN non valida" };
  }
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]+$/.test(cleaned)) {
    return { valid: false, message: "Formato IBAN non valido" };
  }
  // Italian IBAN: IT + 25 chars total = 27
  if (cleaned.startsWith("IT") && cleaned.length !== 27) {
    return { valid: false, message: "IBAN italiano: deve essere 27 caratteri (IT + 25)" };
  }
  // Mod-97 check
  const rearranged = cleaned.slice(4) + cleaned.slice(0, 4);
  const numeric = rearranged.split("").map((c) => {
    const code = c.charCodeAt(0);
    return code >= 65 ? String(code - 55) : c;
  }).join("");
  let remainder = 0;
  for (const char of numeric) {
    remainder = (remainder * 10 + parseInt(char)) % 97;
  }
  if (remainder !== 1) {
    return { valid: false, message: "IBAN non valido (checksum fallito)" };
  }
  return { valid: true, message: "IBAN valido" };
}

function formatIban(iban: string): string {
  const cleaned = iban.replace(/\s/g, "").toUpperCase();
  return cleaned.replace(/(.{4})/g, "$1 ").trim();
}

const METHOD_LABELS: Record<PaymentMethodType, string> = {
  none: "Non configurato",
  stripe: "Carta di credito (Stripe)",
  bank_transfer: "Bonifico IBAN",
  sepa_debit: "Addebito SEPA",
  comped: "Regalata (non pagante)",
  other: "Altro provider",
};

export function PaymentMethodCard({
  company,
  onSave,
  isSaving,
  onGenerateCheckout,
  isGeneratingCheckout,
  checkoutUrl,
}: PaymentMethodCardProps) {
  const [method, setMethod] = useState<PaymentMethodType>((company.payment_method as PaymentMethodType) || "none");
  const [iban, setIban] = useState(company.bank_iban || "");
  const [accountHolder, setAccountHolder] = useState(company.bank_account_holder || "");
  const [bankName, setBankName] = useState(company.bank_name || "");
  const [notes, setNotes] = useState(company.payment_notes || "");
  const [copied, setCopied] = useState(false);
  const [copiedIban, setCopiedIban] = useState(false);
  const [checkoutPeriod, setCheckoutPeriod] = useState<"monthly" | "yearly">("monthly");

  const handleSave = () => {
    onSave({
      payment_method: method,
      bank_iban: (method === "bank_transfer" || method === "sepa_debit") ? iban.replace(/\s/g, "").toUpperCase() || null : null,
      bank_account_holder: (method === "bank_transfer" || method === "sepa_debit") ? accountHolder || null : null,
      bank_name: (method === "bank_transfer" || method === "sepa_debit") ? bankName || null : null,
      // FIX: notes salvate anche per "comped" (motivo regalo/demo/partner),
      // prima venivano preservate solo per "other".
      payment_notes: (method === "other" || method === "comped") ? notes || null : null,
    });
  };

  const handleCopy = async () => {
    if (checkoutUrl) {
      await navigator.clipboard.writeText(checkoutUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleCopyIban = async () => {
    const formatted = iban.replace(/\s/g, "").toUpperCase();
    if (formatted) {
      await navigator.clipboard.writeText(formatted);
      setCopiedIban(true);
      setTimeout(() => setCopiedIban(false), 2000);
    }
  };

  const ibanValidation = (method === "bank_transfer" || method === "sepa_debit") && iban
    ? validateIban(iban)
    : null;

  const hasChanges =
    method !== (company.payment_method || "none") ||
    ((method === "bank_transfer" || method === "sepa_debit") && (
      iban.replace(/\s/g, "").toUpperCase() !== (company.bank_iban || "") ||
      accountHolder !== (company.bank_account_holder || "") ||
      bankName !== (company.bank_name || "")
    )) ||
    ((method === "other" || method === "comped") && notes !== (company.payment_notes || ""));

  const banca = method === "bank_transfer" || method === "sepa_debit";
  const copia = (fatto: boolean) => (fatto ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />);

  return (
    <Riquadro titolo="Metodo di Pagamento" nota="Come l'azienda paga l'abbonamento">
      <div className="space-y-3 p-3">
        <div className="space-y-1">
          <Label htmlFor="tipo-pagamento">Tipo di pagamento</Label>
          <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethodType)}>
            <SelectTrigger id="tipo-pagamento"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(METHOD_LABELS) as PaymentMethodType[]).map((m) => <SelectItem key={m} value={m}>{METHOD_LABELS[m]}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        {method === "comped" && (
          <div className="space-y-2">
            <AvvisoScheda>
              <strong>Azienda regalata.</strong> Ha accesso gratuito per policy (demo, partner, early adopter, referral) e{" "}
              <strong>non viene contata nel MRR</strong> della piattaforma. Scrivi qui sotto il motivo.
            </AvvisoScheda>
            <div className="space-y-1">
              <Label htmlFor="motivo-regalo">Motivo / Note interne</Label>
              <Textarea id="motivo-regalo" placeholder="Es. Demo per evento Milano 2025 · Partner strategico · Referral senior..." value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
            </div>
          </div>
        )}

        {method === "stripe" && (
          <div className="space-y-2">
            {company.stripe_customer_id && <ElencoDati dati={[["Stripe Customer ID", company.stripe_customer_id]]} />}
            {onGenerateCheckout && (
              <div className="flex flex-wrap items-center gap-2">
                <Select value={checkoutPeriod} onValueChange={(v) => setCheckoutPeriod(v as "monthly" | "yearly")}>
                  <SelectTrigger aria-label="Periodo del pagamento" className="h-8 w-28 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="monthly">Mensile</SelectItem>
                    <SelectItem value="yearly">Annuale</SelectItem>
                  </SelectContent>
                </Select>
                <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => onGenerateCheckout(checkoutPeriod)} disabled={isGeneratingCheckout}>
                  {isGeneratingCheckout ? <Loader2 className="animate-spin" /> : <LinkIcon />}Genera Link Pagamento
                </Button>
              </div>
            )}
            {checkoutUrl && (
              <div className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                <span className="shrink-0 text-muted-foreground">Link di pagamento generato:</span>
                <span className="min-w-0 flex-1 truncate" title={checkoutUrl}>{checkoutUrl}</span>
                <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={handleCopy} title="Copia link" aria-label="Copia link di pagamento">{copia(copied)}</Button>
              </div>
            )}
          </div>
        )}

        {banca && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="iban-azienda">IBAN</Label>
              <div className="flex gap-2">
                <Input
                  id="iban-azienda"
                  value={iban}
                  onChange={(e) => setIban(e.target.value)}
                  placeholder="IT60 X054 2811 1010 0000 0123 456"
                  aria-invalid={ibanValidation ? !ibanValidation.valid : undefined}
                  className={ibanValidation ? (ibanValidation.valid ? "border-emerald-500" : "border-destructive") : ""}
                  onBlur={(e) => { if (e.target.value) setIban(formatIban(e.target.value)); }}
                />
                <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" disabled={!iban} onClick={handleCopyIban} title="Copia IBAN" aria-label="Copia IBAN">{copia(copiedIban)}</Button>
              </div>
              {ibanValidation?.message && (
                <p className={ibanValidation.valid ? "text-xs text-emerald-700 dark:text-emerald-400" : "text-xs text-destructive"}>{ibanValidation.message}</p>
              )}
            </div>
            <div className="space-y-1">
              <Label htmlFor="intestatario-conto">Intestatario conto</Label>
              <Input id="intestatario-conto" value={accountHolder} onChange={(e) => setAccountHolder(e.target.value)} placeholder="Nome azienda o persona" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="nome-banca">Nome banca</Label>
              <Input id="nome-banca" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="Es. Intesa Sanpaolo" />
            </div>
            {/* Il BIC non c'è perché manca la colonna nel database: il valore andrebbe perso. */}
          </div>
        )}

        {method === "other" && (
          <div className="space-y-1">
            <Label htmlFor="note-provider">Note / Dettagli provider</Label>
            <Textarea id="note-provider" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Es. PayPal, Satispay, dettagli di contatto..." rows={3} />
          </div>
        )}

        {hasChanges && (
          <Button onClick={handleSave} disabled={isSaving || (ibanValidation !== null && !ibanValidation.valid)} size="sm" className={BOTTONE_NUOVO}>
            {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}Salva metodo di pagamento
          </Button>
        )}
      </div>
    </Riquadro>
  );
}
