import { useId, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, ChevronDown, ClipboardCheck, RefreshCw } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { TesseraVoce } from "@/components/orders/AvvisoCommessa";
import { useProntezzaOperativa } from "@/hooks/useProntezzaOperativa";
import { ProntezzaBadge, ProntezzaDettaglio } from "@/components/operations/ProntezzaOperativa";
import { Button } from "@/components/ui/button";
import { oggiRoma } from "@/lib/opportunitaAgenda";
import { giornoOperativoValido, UUID_OPERATIVO } from "@/lib/operations/readiness";

function etichettaData(giorno: string) {
  return new Date(`${giorno}T12:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** One order, one current shared evaluation. No local readiness calculation. */
function ValutazioneCommessa({ companyId, orderId, giorno, cambiaGiorno }: {
  companyId: string; orderId: string; giorno: string; cambiaGiorno: (value: string) => void;
}) {
  const fieldId = useId();
  const lettura = useProntezzaOperativa({ companyId, giorno, orderIds: [orderId] });
  const candidate = lettura.byOrder[orderId];
  const confermata = !lettura.isPending && !lettura.error && lettura.orderIdsConfermati.includes(orderId)
    && !!lettura.ordiniConfermati[orderId] && candidate?.companyId === companyId && candidate?.orderId === orderId && candidate?.giorno === giorno;
  const value = confermata ? candidate : undefined;
  const ordine = confermata ? lettura.ordiniConfermati[orderId] : undefined;
  return <div className="space-y-3 border-t p-3 sm:p-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <label htmlFor={fieldId} className="space-y-1 text-xs text-muted-foreground">
        <span className="block">Giorno da verificare</span>
        <input id={fieldId} type="date" value={giorno} onChange={event => {
          if (giornoOperativoValido(event.target.value)) cambiaGiorno(event.target.value);
        }} className="min-h-10 rounded-md border bg-background px-3 text-sm text-foreground" />
      </label>
      <Button type="button" size="sm" variant="outline" disabled={lettura.isPending} onClick={() => void lettura.refetch()} className="min-h-10 gap-1.5">
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />Rivaluta
      </Button>
    </div>
    {lettura.isPending ? <p role="status" className="text-sm text-muted-foreground">Controllo le fonti autorizzate per questa commessa…</p>
      : lettura.error ? <p role="alert" className="text-sm text-destructive">Non riesco a verificare la prontezza. Nessun risultato precedente viene riutilizzato.</p>
        : !value ? <p role="status" className="text-sm text-muted-foreground">La visibilità e le fonti di questa commessa non sono confermate. Nessuna valutazione precedente viene mostrata.</p>
          : <div className="overflow-hidden rounded-lg border">
            <div className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span className="min-w-0 break-words text-sm font-medium">{ordine?.codice || ordine?.descrizione || "Commessa verificata"}</span>
              <ProntezzaBadge value={value} />
            </div>
            <ProntezzaDettaglio value={value} />
          </div>}
    <nav aria-label="Programma della giornata" className="flex flex-wrap gap-x-5 gap-y-3 border-t pt-3 text-xs font-medium text-primary">
      <Link to={`/azienda/ordini?tab=programmazione&giorno=${giorno}&vista_programmazione=cantieri`} className="inline-flex min-h-9 items-center gap-1">Apri Programmazione del giorno<ArrowRight className="h-3 w-3" aria-hidden="true" /></Link>
      <Link to={`/azienda/ordini?tab=programmazione&giorno=${giorno}&vista_programmazione=mappa`} className="inline-flex min-h-9 items-center gap-1">Apri Mappa del giorno<ArrowRight className="h-3 w-3" aria-hidden="true" /></Link>
    </nav>
  </div>;
}

/** Closing unmounts the reader, including its polling. Day changes keep the
 * disclosure open but remount the reader to discard the previous day's details. */
function ProntezzaDisclosure({ companyId, orderId }: { companyId: string; orderId: string }) {
  const [params, setParams] = useSearchParams();
  const requestedDay = params.get("giorno") ?? "";
  const giorno = giornoOperativoValido(requestedDay) ? requestedDay : oggiRoma();
  const [open, setOpen] = useState(false);
  return <details open={open} onToggle={event => setOpen(event.currentTarget.open)} aria-label="Prontezza della commessa" className="group/prontezza">
    {/* L'ultima riga di «Da fare» (VoceAvviso): un controllo, non un compito. */}
    <summary className="flex min-h-[3.25rem] cursor-pointer list-none items-center gap-3 px-4 py-2 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
      <TesseraVoce><ClipboardCheck className="h-4 w-4" /></TesseraVoce>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold leading-5 text-foreground">Prima di partire</span>
        <span className="block truncate text-xs text-muted-foreground">Risorse e impedimenti · <time dateTime={giorno}>{etichettaData(giorno)}</time></span>
      </span>
      <span className="flex shrink-0 items-center gap-0.5 text-xs font-semibold text-[color:var(--blu)]"><span>{open ? "Chiudi" : "Verifica"}</span><ChevronDown className="h-4 w-4 transition-transform group-open/prontezza:rotate-180" aria-hidden="true" /></span>
    </summary>
    {open && <ValutazioneCommessa key={giorno} companyId={companyId} orderId={orderId} giorno={giorno} cambiaGiorno={value => setParams(previous => {
      const next = new URLSearchParams(previous); next.set("giorno", value); return next;
    })} />}
  </details>;
}

/** Only overview mounts this module. No read while closed; authority changes
 * remount the disclosure itself, so restoring a permission cannot reopen it. */
export default function ProntezzaCommessa({ companyId, orderId }: { companyId: string; orderId: string }) {
  const auth = useAuth();
  const permissions = usePermissions();
  const allowed = UUID_OPERATIVO.test(companyId) && UUID_OPERATIVO.test(orderId) && !!auth.user?.id
    && auth.effectiveCompany?.id === companyId && !permissions.isLoading && !permissions.loadError && !!permissions.canViewOrders;
  if (!allowed) return null;
  const identity = JSON.stringify([companyId, orderId, auth.user?.id, auth.viewAsUserId, auth.viewAsRole, auth.role, permissions]);
  return <ProntezzaDisclosure key={identity} companyId={companyId} orderId={orderId} />;
}
