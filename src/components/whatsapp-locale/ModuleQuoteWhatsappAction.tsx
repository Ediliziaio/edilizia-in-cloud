import { useRef, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useCompanyWhatsappLocale } from "@/hooks/useCompanyWhatsappLocale";
import { Button } from "@/components/ui/button";
import { CompanyWhatsappAction } from "./CompanyWhatsappAction";
import {
  getModuleQuote, upsertModuleQuote, type ModuleQuoteInput,
} from "@/lib/moduli/quoteBridge";
import { esitoOffertaModulo, FRASI_OFFERTA_MODULO } from "@/lib/moduli/esitoOffertaModulo";

interface Props extends Omit<ModuleQuoteInput, "userId" | "pdfBlob"> {
  generaPdfBlob: (destinazione: "copia" | "firma") => Promise<Blob>;
  preparaPreventivo?: (input: ModuleQuoteInput) => Promise<{ id: string }>;
  disabled?: boolean;
  disabledReason?: string;
  closed?: boolean;
  /** From the parent card’s read-only, tenant-scoped bridge lookup. */
  savedQuoteId?: string | null;
  onPrepared?: () => Promise<unknown>;
}

/** A deliberate preparation creates a saved quote through the same RLS bridge as
 * signature export. It never emails a signature invitation or sends a message.
 * The prepared PDF is an immutable copy, not a promise of live synchronization. */
export function ModuleQuoteWhatsappAction(props: Props) {
  return <ModuleQuoteWhatsappActionInner key={`${props.companyId}:${props.moduleKey}:${props.progettoId}`} {...props} />;
}

function ModuleQuoteWhatsappActionInner(props: Props) {
  const { user } = useAuth();
  const permissions = usePermissions();
  const status = useCompanyWhatsappLocale(props.companyId);
  const [busy, setBusy] = useState(false);
  const [prepared, setPrepared] = useState<{ id: string; blob: Blob; name: string; at: string; revision: string; clientName: string; clientPhone?: string | null; titolo: string } | null>(null);
  const inFlight = useRef(false);
  const allowed = !!user?.id && !permissions.isLoading &&
    permissions.canEditPreventivi && !permissions.solaLettura;
  const canPrepare = !!status.data?.enabled && !status.data.suspended && !props.closed;
  const canRead = !!props.savedQuoteId && !!status.data?.history_allowed;
  if (!allowed || (!canPrepare && !canRead)) return null;

  const prepare = async () => {
    if (inFlight.current || !canPrepare || props.disabled || props.total <= 0 || !user?.id) return;
    inFlight.current = true;
    setBusy(true);
    // An unsuccessful refresh must not leave the previous copy sendable.
    setPrepared(null);
    try {
      const existing = await getModuleQuote(props.companyId, props.moduleKey, props.progettoId);
      const decided = esitoOffertaModulo(existing);
      if (decided) throw new Error(FRASI_OFFERTA_MODULO[decided]);
      const blob = await props.generaPdfBlob("firma");
      if (blob.size > 8_000_000) throw new Error("PDF troppo grande: massimo 8 MB.");
      if (!blob.size || await blob.slice(0, 5).text() !== "%PDF-") {
        throw new Error("Il documento generato non è un PDF valido.");
      }
      const row = await (props.preparaPreventivo ?? upsertModuleQuote)({
        companyId: props.companyId, userId: user.id,
        moduleKey: props.moduleKey, progettoId: props.progettoId,
        titolo: props.titolo, clientName: props.clientName,
        clientEmail: props.clientEmail, clientPhone: props.clientPhone,
        clientTipo: props.clientTipo, clientCompany: props.clientCompany, clientVat: props.clientVat,
        subtotal: props.subtotal, vatAmount: props.vatAmount, total: props.total,
        validityDays: props.validityDays, numeroDocumento: props.numeroDocumento,
        pdfBlob: blob,
      });
      setPrepared({ id: row.id, blob, name: `${props.titolo.replace(/[\\/:*?"<>|]+/g, "").trim() || "Preventivo"}.pdf`, at: new Date().toLocaleTimeString(), revision: crypto.randomUUID(), clientName: props.clientName, clientPhone: props.clientPhone, titolo: props.titolo });
      await props.onPrepared?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Preparazione PDF non riuscita.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return <div className="space-y-2 rounded-lg border bg-background p-3">
    {canPrepare && <Button type="button" variant="outline" disabled={busy || props.disabled || props.total <= 0}
      onClick={() => void prepare()}>
      {busy ? "Preparazione PDF…" : prepared ? "Aggiorna copia PDF per WhatsApp QR Code" : "Prepara PDF per WhatsApp QR Code"}
    </Button>}
    {canRead && (!prepared || !canPrepare) && <CompanyWhatsappAction companyId={props.companyId}
      context={{ type: "quote", id: props.savedQuoteId! }} canSend={false} compact />}
    {canPrepare && props.disabled && <p className="text-xs text-muted-foreground">{props.disabledReason || "Completa il preventivo prima di preparare il PDF."}</p>}
    {prepared && canPrepare && !props.disabled && <>
      <p className="text-xs text-muted-foreground">Copia preparata alle {prepared.at}. Se modifichi il preventivo, aggiorna la copia. Nel composer scegli «Prepara PDF della scheda» per allegarla.</p>
      <CompanyWhatsappAction key={prepared.revision} companyId={props.companyId}
        context={{ type: "quote", id: prepared.id }} recipientLabel={prepared.clientName}
        recipientPhone={prepared.clientPhone} initialText={`Buongiorno, in allegato ${prepared.titolo}.`}
        document={{ name: prepared.name, generate: async () => prepared.blob }} compact />
    </>}
    {canPrepare && <p className="text-xs text-muted-foreground">La preparazione salva il documento del preventivo. Il messaggio parte soltanto dal composer; non invia email o richieste di firma.</p>}
  </div>;
}
