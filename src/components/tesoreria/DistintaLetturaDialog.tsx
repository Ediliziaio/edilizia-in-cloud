/**
 * Una distinta già abbinata, letta per intero (11/12/2026).
 *
 * `distinta_dettaglio_registro` dà la testa (la stessa riga del registro), le
 * rate che l'addebito ha chiuso con fornitore, fattura e commessa, i documenti
 * caricati e le correzioni fatte. Qui non si decide niente: si guarda indietro,
 * e se serve si può disfare l'abbinamento (`distinta_disfa`).
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Landmark, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

interface Effetto {
  rata_id: string; scadenza: string | null; importo: number; stato: string | null;
  pagata_il: string | null; numero_rata: number | null; fornitore: string | null;
  fattura: string | null; commessa: string | null;
}
interface Dettaglio {
  trovata: boolean;
  testa?: {
    data: string | null; strumento: "riba" | "rid"; importo_banca: number | null;
    importo_nostro: number; scarto: number | null; causale: string | null;
  };
  effetti?: Effetto[];
  documenti?: Array<{ id: string; nome_file: string | null }>;
  correzioni?: Array<{ id: string; disfatta_il: string | null }>;
}

export function DistintaLetturaDialog({
  companyId, movimentoId, onClose,
}: { companyId: string; movimentoId: string; onClose: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [conferma, setConferma] = useState(false);

  const dettaglio = useQuery<Dettaglio>({
    queryKey: ["distinta-dettaglio", movimentoId],
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await db.rpc("distinta_dettaglio_registro", { p_movimento: movimentoId });
      if (error) throw new Error(error.message);
      return data as Dettaglio;
    },
  });
  const d = dettaglio.data;
  const effetti = d?.effetti ?? [];

  const disfa = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("distinta_disfa", { p_movimento: movimentoId });
      if (error) throw new Error(error.message);
      return data as { righe: number };
    },
    onSuccess: (r) => {
      toast.success(t("{n} righe scollegate: le rate sono di nuovo da pagare", { n: String(r.righe ?? "") }));
      refreshFinancialQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["distinte-registro", companyId] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message || t("Non si è potuto disfare l'abbinamento")),
  });

  const strumento = d?.testa?.strumento === "rid" ? t("addebito RID") : t("distinta Ri.Ba.");
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !disfa.isPending) onClose(); }}>
      <DialogContent className="flex max-h-[92dvh] w-[96vw] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b px-4 py-3 pr-10">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Landmark aria-hidden="true" className="h-4 w-4 text-primary" />
            {d?.testa?.data ? t("{strumento} del {data}", { strumento, data: formatDateIt(d.testa.data) }) : t("Addebito della banca")}
          </DialogTitle>
          <DialogDescription className="truncate text-xs">
            {d?.testa?.causale || t("Distinta già abbinata: queste sono le rate che ha chiuso.")}
          </DialogDescription>
        </DialogHeader>

        {dettaglio.isLoading ? (
          <p className="p-4 text-sm">{t("Caricamento…")}</p>
        ) : dettaglio.isError || !d?.trovata || !d.testa ? (
          <p role="alert" className="p-4 text-sm text-destructive">
            {t("Dettaglio non disponibile.")}{" "}
            <Button variant="link" size="sm" onClick={() => void dettaglio.refetch()}>{t("Riprova")}</Button>
          </p>
        ) : (
          <>
            <div className="grid shrink-0 grid-cols-3 gap-px border-b bg-border text-center">
              <div className="bg-card px-2 py-2">
                <p className="text-[11px] text-muted-foreground">{t("La banca ha addebitato")}</p>
                <p className="text-base font-semibold tabular-nums">{formatCurrency(d.testa.importo_banca ?? 0)}</p>
              </div>
              <div className="bg-card px-2 py-2">
                <p className="text-[11px] text-muted-foreground">{t("Rate scelte ({n})", { n: String(effetti.length) })}</p>
                <p className="text-base font-semibold tabular-nums">{formatCurrency(d.testa.importo_nostro)}</p>
              </div>
              <div className="bg-card px-2 py-2">
                <p className="text-[11px] text-muted-foreground">{t("Differenza")}</p>
                <p className={cn("text-base font-semibold tabular-nums",
                  Math.abs(d.testa.scarto ?? 0) <= 1 ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>
                  {formatCurrency(d.testa.scarto ?? 0)}
                </p>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {effetti.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground">
                  {t("Nessuna rata collegata a questa distinta.")}
                </p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-muted/60 text-[11px] text-muted-foreground">
                    <tr>
                      <th className="px-4 py-1.5 text-left font-medium">{t("Fornitore")}</th>
                      <th className="px-2 py-1.5 text-left font-medium">{t("Fattura")}</th>
                      <th className="px-2 py-1.5 text-left font-medium">{t("Scadenza")}</th>
                      <th className="px-2 py-1.5 text-right font-medium">{t("Importo")}</th>
                      <th className="px-4 py-1.5 text-left font-medium">{t("Esito")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {effetti.map((e) => (
                      <tr key={e.rata_id}>
                        <td className="px-4 py-1.5">
                          <span className="block truncate font-medium">{e.fornitore ?? t("Fornitore")}</span>
                          {e.commessa && <span className="block text-[11px] text-muted-foreground">{e.commessa}</span>}
                        </td>
                        <td className="px-2 py-1.5 text-xs">
                          {e.fattura ?? "—"}{e.numero_rata ? ` · ${t("rata {n}", { n: String(e.numero_rata) })}` : ""}
                        </td>
                        <td className="px-2 py-1.5 text-xs tabular-nums">{e.scadenza ? formatDateIt(e.scadenza) : "—"}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums font-medium">{formatCurrency(e.importo)}</td>
                        <td className="px-4 py-1.5 text-xs">
                          {e.stato === "pagata"
                            ? <span className="text-emerald-700 dark:text-emerald-400">
                                {e.pagata_il ? t("Pagata il {data}", { data: formatDateIt(e.pagata_il) }) : t("Pagata")}
                              </span>
                            : <span className="text-orange-700 dark:text-orange-400">{t("Aperta")}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2 border-t bg-background px-4 py-3">
              <span className="text-[11px] text-muted-foreground">
                {(d.documenti ?? []).length > 0 && t("{n} documenti caricati", { n: String((d.documenti ?? []).length) })}
              </span>
              <span className="ml-auto" />
              {conferma ? (
                <>
                  <span className="text-xs text-muted-foreground">{t("Riapri le rate e rimetti il movimento da abbinare?")}</span>
                  <Button size="sm" variant="destructive" disabled={disfa.isPending} onClick={() => disfa.mutate()}>{t("Sì, disfà")}</Button>
                  <Button size="sm" variant="ghost" disabled={disfa.isPending} onClick={() => setConferma(false)}>{t("Annulla")}</Button>
                </>
              ) : (
                <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setConferma(true)}>
                  <Undo2 aria-hidden="true" className="h-3.5 w-3.5" />{t("Disfà l'abbinamento")}
                </Button>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
