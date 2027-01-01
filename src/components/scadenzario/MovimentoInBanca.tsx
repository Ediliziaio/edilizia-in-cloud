import { VerificaUscita } from "@/components/tesoreria/VerificaUscita";
import type { Prova } from "@/components/tesoreria/VerificaBancaria";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Landmark } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { usePagamentiBancaProposti, type MovimentoBancaProposto } from "@/hooks/useExpensePaymentDetail";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { RigaRegistro } from "@/lib/finance/distinteRegistro";
import { formatCurrency } from "@/lib/formatters";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { dataIt } from "@/lib/scadenzario/esportaScadenzario";

/**
 * Sotto una scadenza arretrata: dov'è il suo addebito (22/12/2026). O è dentro una distinta che la
 * banca ha già ritirato e che nessuno ha chiuso, o c'è un movimento che le somiglia: in tutti e due
 * i casi si collega quello, invece di scrivere un pagamento in più.
 */
export function MovimentoInBanca({ companyId, costId, distinta, puoCollegare, onDistinta }: {
  companyId: string; costId: string | null; distinta: RigaRegistro | null; puoCollegare: boolean; onDistinta: (movimentoId: string) => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const proposti = usePagamentiBancaProposti(costId, !distinta);
  const collega = useMutation({
    mutationFn: async (m: MovimentoBancaProposto & { verifica: Prova }) => {
      const { error } = await supabase.rpc("tes_conferma_verificata" as never, {
        ...m.verifica, p_company: companyId, p_tx: m.transaction_id,
        p_rows: m.righe.map((r) => ({ tipo: r.tipo, id: r.id, importo: r.importo })),
        p_note: "Collegato dalle scadenze da pagare",
      } as never);
      if (error) throw new Error((error as { message: string }).message);
    },
    onSuccess: () => { refreshFinancialQueries(qc); toast.success(t("Pagamento collegato al movimento di banca")); },
    onError: (e: Error) => toast.error(e.message),
  });
  if (distinta) return <Riga testo={t("Distinta Ri.Ba. del {data} ancora da chiudere", { data: dataIt(distinta.data ?? "") })}
    importo={formatCurrency(Number(distinta.importo_banca ?? 0))}>
    <Button type="button" size="sm" variant="outline" className="h-8 shrink-0 text-xs max-sm:h-10" onClick={() => onDistinta(distinta.movimento_id!)}>{t("Apri la distinta")}</Button>
  </Riga>;
  if (!costId) return null;
  if (proposti.isLoading) return <p role="status" className="px-3 pb-2 text-xs text-muted-foreground">{t("Cerco in banca…")}</p>;
  if ((proposti.data?.candidati.length ?? 0) > 1) return <p className="p-3 text-sm">{t("Più movimenti possibili. Confrontali in Tesoreria prima di collegare.")}</p>;
  const m = proposti.data?.candidati[0];
  if (!m) return <p className="px-3 pb-2 text-xs text-muted-foreground">{proposti.isError ? t("Non riesco a cercare in banca.") : t("Nessun movimento simile in banca.")}</p>;
  return <Riga testo={`${t("In banca c'è già")}: ${dataIt(m.data)}${m.causale ? ` · ${m.causale}` : ""}`} importo={formatCurrency(m.importo)}>
    {puoCollegare && proposti.data?.puo_collegare
      ? <VerificaUscita movimento={m} disabilitato={collega.isPending} testo={collega.isPending ? t("Collego…") : t("Collega")} collega={verifica => collega.mutate({ ...m, verifica })} />
      : null}
  </Riga>;
}

function Riga({ testo, importo, children }: { testo: string; importo: string; children: React.ReactNode }) {
  return <div className="flex items-center gap-2 bg-sky-50/60 px-3 py-1.5 text-xs dark:bg-sky-950/30">
    <Landmark aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-sky-700 dark:text-sky-300" />
    <span className="min-w-0 flex-1"><span className="line-clamp-2">{testo}</span><span className="tabular-nums text-muted-foreground">{importo}</span></span>
    {children}
  </div>;
}
