import { lazy, Suspense, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { ExpensePaymentDetail } from "@/hooks/useExpensePaymentDetail";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { bankRpc, type BankMovement } from "@/lib/finance/bankWorkspace";
import { formatCurrency } from "@/lib/formatters";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogCancel,
} from "@/components/ui/alert-dialog";

const Movement = lazy(() => import("@/components/tesoreria/BankMovementDetail")
  .then(m => ({ default: m.BankMovementDetail })));

type Row = ExpensePaymentDetail["movimenti"][number];
type Props = { company: string; row: Row };

export function ExpenseBankActions({ company, row }: Props) {
  const t = useT();
  const perms = usePermissions();
  const [mode, setMode] = useState<"open" | "unlink" | null>(null);
  if (!company || !row.banca || !perms.canViewTesoreria) return null;
  // Per la prima nota row.id è l'identificativo della scrittura, non della riconciliazione.
  const canUnlink = perms.canReconcileBankTransactions && !perms.solaLettura &&
    (row.fonte === "banca" || row.fonte === "prova") && !!row.id && !row.storno_di;
  return <div className="flex flex-col items-end gap-1">
    <Button type="button" variant="outline" size="sm" className="h-8 text-xs"
      onClick={() => setMode("open")}>{t("Apri movimento bancario")}</Button>
    {canUnlink && <Button type="button" variant="link" size="sm" className="h-7 text-xs text-destructive"
      onClick={() => setMode("unlink")}>{t("Annulla abbinamento")}</Button>}
    {mode === "open" && <Suspense fallback={<span role="status">{t("Caricamento…")}</span>}>
      <Movement company={company} id={row.banca} onClose={() => setMode(null)} />
    </Suspense>}
    {mode === "unlink" && canUnlink && <Confirm company={company} row={row} onClose={() => setMode(null)} />}
  </div>;
}

function Confirm({ company, row, onClose }: Props & { onClose: () => void }) {
  const t = useT();
  const client = useQueryClient();
  const submitting = useRef(false);
  const check = useQuery({
    queryKey: ["verifica-abbinamento-costo", company, row.banca, row.id, row.importo],
    gcTime: 0, staleTime: 0, retry: false, refetchOnMount: "always",
    queryFn: async () => {
      const movement = await bankRpc<BankMovement>("bank_movimento_dettaglio",
        { p_company: company, p_tx: row.banca });
      const link = movement.links.financial.find(f => f.id === row.id);
      if (movement.id !== row.banca || !link?.split || link.unmatched_at ||
          Number(link.amount) !== Number(row.importo) ||
          !(row.fonte === "prova" ? link.kind === "pagamento" : ["quota_fornitore", "pagamento"].includes(link.kind))) return null;
      return link;
    },
  });
  const unlink = useMutation({
    retry: false,
    mutationFn: async () => {
      // La procedura blocca e ricontrolla la singola riconciliazione. Se esiste
      // una scrittura di prima nota delega a bank_scollega_pagamento.
      return bankRpc<{ gia_scollegata?: boolean }>("scollega_riga_ripartita", { p_riconciliazione: row.id });
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["tesoreria-esito", company] });
      refreshFinancialQueries(client);
    },
    onSuccess: result => {
      toast.success(result?.gia_scollegata ? t("Abbinamento già rimosso") : t("Abbinamento rimosso"));
      onClose();
    },
    onError: (error: Error) => {
      toast.error(error.message);
      onClose();
    },
  });
  const ready = !!check.data && !check.isError && !check.isFetching;
  return <AlertDialog open onOpenChange={open => { if (!open && !submitting.current) onClose(); }}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{t("Annullare questo abbinamento?")}</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="space-y-2 break-words text-left">
            <p className="font-medium text-foreground">{row.data.split("-").reverse().join("/")} · {formatCurrency(row.importo)} · {row.conto}</p>
            {row.riferimento && <p>{row.riferimento}</p>}
            {check.isFetching ? <p role="status">{t("Verifica del collegamento…")}</p>
              : check.isError ? <p role="alert">{t("Verifica non riuscita. Riprova prima di confermare.")}</p>
              : !check.data ? <p role="alert">{t("Abbinamento cambiato o non disponibile. Controlla il movimento in Tesoreria.")}</p>
              : <>
                <p>{check.data.adjustment ? t("Verrà stornato anche il pagamento della differenza creato dalla riconciliazione.")
                  : row.fonte === "prova" ? t("Verrà rimossa la prova bancaria. Il pagamento già registrato resterà in archivio.")
                  : check.data.kind === "quota_fornitore" ? t("Questa quota tornerà da pagare sulla fattura o sulla rata.")
                  : t("Il saldo verrà ricalcolato. Se il pagamento è stato creato dall’abbinamento, la quota potrà tornare da pagare.")}</p>
                <p>{t("Il movimento bancario e gli altri abbinamenti resteranno invariati.")}</p>
              </>}
          </div>
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={unlink.isPending}>{t("Annulla")}</AlertDialogCancel>
        {check.isError ? <Button type="button" onClick={() => void check.refetch()}>{t("Riprova")}</Button>
          : <Button type="button" variant="destructive" disabled={!ready || unlink.isPending} onClick={() => {
              if (!ready || submitting.current) return;
              submitting.current = true;
              unlink.mutate();
            }}>{unlink.isPending ? t("Scollegamento…") : t("Conferma scollegamento")}</Button>}
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
