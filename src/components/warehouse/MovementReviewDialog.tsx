import { BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { ArrowLeft, Loader2, PackageCheck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type { MovementBalance } from "@/hooks/warehouse/useMovementBalances";
import { formattaQuantitaMovimento as fmt } from "@/lib/magazzino/quantitaMovimento";
import type { BatchScanEntry } from "./BatchBarcodeScanner";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** Conferma esplicita, comune a inserimento manuale e scanner. Non esegue scritture. */
export function MovementReviewDialog({ open, operation, warehouse, counterpart, entries, onBack, onConfirm, pending, error, blocked, onOpenChange, onRecover, balances, balancesLoading, balancesUnavailable, ownReservations, additionalSummary }: {
  balances?: (MovementBalance & { id: string })[];
  balancesLoading?: boolean;
  balancesUnavailable?: boolean;
  ownReservations?: Map<string, number>;
  additionalSummary?: import("react").ReactNode;
  open: boolean;
  operation: "carico" | "prelievo";
  warehouse: string;
  counterpart?: string;
  entries: BatchScanEntry[];
  onBack: () => void;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
  onRecover?: () => void;
  pending?: boolean;
  error?: string | null;
  blocked?: string | null;
}) {
  const t = useT();
  const incoming = operation === "carico";
  const [verified, setVerified] = useState(false);
  const ambiguous = entries.some((entry) => entry.ambiguous);
  const byId = new Map(balances?.map(balance => [balance.id, balance]));
  const totals = new Map<string, number>();
  for (const entry of entries) {
    if (entry.stockItemId) totals.set(entry.stockItemId, (totals.get(entry.stockItemId) ?? 0) + entry.quantity);
  }
  return <Dialog open={open} onOpenChange={(value) => { if (!pending) onOpenChange(value); }}>
    <DialogContent struttura="scorrevole" className="max-w-3xl">
      <DialogHeader><DialogTitle>{incoming ? t("Controlla il carico") : t("Controlla il prelievo")}</DialogTitle><DialogDescription>{t("Verifica magazzino, articoli e quantità prima di registrare il movimento.")}</DialogDescription></DialogHeader>
      <dl className="grid grid-cols-2 gap-2 eic-riepilogo p-3 text-sm sm:grid-cols-[1fr_1fr_auto] [&>div]:min-w-0 [&_dd]:break-words">
        <div><dt className="text-xs text-muted-foreground">{incoming ? t("Magazzino di arrivo") : t("Magazzino di partenza")}</dt><dd className="mt-1 font-semibold">{warehouse}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{incoming ? t("Fornitore / riferimento") : t("Destinazione")}</dt><dd className="mt-1 font-semibold">{counterpart || t("Non indicato")}</dd></div>
        <div className="col-span-2 flex items-center gap-2 sm:col-span-1 sm:block"><dt className="text-xs text-muted-foreground">{t("Righe da registrare")}</dt><dd className="mt-1 font-semibold">{entries.length}</dd></div>
      </dl>
      <ul aria-label={t("Articoli da confermare")} className="divide-y rounded-lg border">
        {entries.map((entry) => <li key={entry.clientUuid} className="space-y-1 p-3">
          <div className="flex items-start justify-between gap-3"><span className="min-w-0 break-words font-medium">{entry.itemName || t("Articolo da associare")}</span><span className="shrink-0 font-semibold tabular-nums">{Number(entry.quantity).toLocaleString(intlCampo(), { maximumFractionDigits: 6 })} {entry.unitOfMeasure || t("unità")}</span></div>
          {(() => {
            const balance = entry.stockItemId && byId.get(entry.stockItemId);
            if (!balance) return null;
            const total = totals.get(balance.id) ?? 0;
            const nextQuantity = balance.quantity + (incoming ? total : -total);
            const nextReserved = balance.reserved - (incoming ? 0 : Math.min(total, ownReservations?.get(entry.stockItemId ?? "") ?? 0, balance.reserved));
            return <dl className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2 text-xs" aria-label={t("Saldi previsti {itemName}", { itemName: String(entry.itemName ?? "") })}>
              {[["Giacenza", balance.quantity, nextQuantity], ["Impegnato", balance.reserved, nextReserved], ["Disponibile", balance.quantity - balance.reserved, nextQuantity - nextReserved]].map(([label, before, after]) => <div key={label}><dt className="text-muted-foreground">{t(String(label))}</dt><dd className="mt-1 break-words font-medium tabular-nums">{fmt(Number(before))} → {fmt(Number(after))}</dd></div>)}
            </dl>;
          })()}
          {entry.ambiguous && <p className="text-xs font-medium text-orange-800">{t("Associazione da verificare")}</p>}
          {entry.trackingMode === "serialized" && <p className="break-words text-xs text-muted-foreground">{t("Seriali ({n}): {elenco}", { n: entry.serialNumbers.length, elenco: entry.serialNumbers.join(", ") || t("Da inserire") })}</p>}
        </li>)}
      </ul>
      {additionalSummary}
      {balancesLoading && <p role="status" className="text-xs text-muted-foreground">{t("Aggiornamento delle quantità…")}</p>}
      {balancesUnavailable && <p className="text-xs text-orange-800">{t("Anteprima dei saldi non disponibile. Le quantità verranno comunque verificate alla conferma.")}</p>}
      {balances && balances.length > 0 && <p className="text-xs text-muted-foreground">{t("Saldi previsti, con quantità nell’unità indicata per ciascun articolo. Eventuali movimenti contemporanei vengono ricontrollati alla conferma.")}</p>}
      <p className="text-xs text-muted-foreground">{incoming ? t("La conferma aumenta la giacenza. Le foto vengono inviate separatamente; il file DDT viene archiviato solo nelle commesse collegate. Non viene creato un altro ordine fornitore.") : t("La conferma scarica la merce. Il DDT rimane un passaggio separato, proposto dopo la registrazione.")}</p>
      {ambiguous && <label className="flex items-center gap-2 rounded-lg border border-orange-200 p-3 text-sm"><Checkbox checked={verified} onCheckedChange={(value) => setVerified(value === true)} />{t("Ho verificato le associazioni segnalate")}</label>}
      {(blocked || error) && <Alert variant="destructive"><AlertDescription>{blocked || error}</AlertDescription></Alert>}
      <DialogFooter><Button variant="outline" className="h-9" onClick={onBack} disabled={pending || !!onRecover}><ArrowLeft className="mr-2 h-4 w-4" />{t("Modifica dati")}</Button>{onRecover && <Button variant="outline" onClick={onRecover} disabled={pending}>{t("Verifica esito della richiesta")}</Button>}<Button className={cn(BOTTONE_NUOVO, "h-9 text-sm")} onClick={onConfirm} disabled={pending || !!blocked || entries.length === 0 || (ambiguous && !verified)}>{pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PackageCheck className="mr-2 h-4 w-4" />}{incoming ? t("Conferma carico") : t("Conferma prelievo")}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
