import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import type { StockItem } from "@/types/warehouse";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Articoli uguali a quello aperto, nello stesso magazzino: stesso nome, stessa unità, non a matricola.
 *
 * 07/12/2026: in un'azienda demo lo stesso cavo esisteva quattro volte (uno per anno di dati caricati),
 * tre a giacenza zero ma con centinaia di movimenti. Cancellarli voleva dire perdere la storia;
 * `magazzino_unisci_articoli` (20290820220000) sposta movimenti, righe e consegne sull'articolo aperto,
 * somma le giacenze e toglie i doppioni. I controlli veri (stessa azienda, magazzino, unità; matricole;
 * movimenti legati a fatture) stanno nella funzione: qui si propone soltanto.
 */
type Doppio = Pick<StockItem, "id" | "name" | "internal_code" | "quantity" | "unita_misura" | "tracking_mode">;

const normale = (s: string | null | undefined) => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
/** Il nome va cercato com'è: % e _ in un ILIKE sono caratteri jolly. */
const letterale = (s: string) => s.trim().replace(/[\\%_]/g, (c) => `\\${c}`);

export function ArticoliDoppiCard({ item }: { item: StockItem }) {
  const t = useT();
  const permessi = usePermissions();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const puo = !permessi.isLoading && permessi.canEditWarehouse && !permessi.solaLettura && item.tracking_mode !== "serialized";

  const doppi = useQuery<Doppio[]>({
    queryKey: ["magazzino-articoli-doppi", item.id, item.warehouse_id, item.name, item.unita_misura],
    enabled: puo && !!item.warehouse_id && !!item.name?.trim(),
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("warehouse_stock")
        .select("id,name,internal_code,quantity,unita_misura,tracking_mode")
        .eq("company_id", item.company_id)
        .eq("warehouse_id", item.warehouse_id!)
        .ilike("name", letterale(item.name))
        .neq("id", item.id)
        .limit(20);
      if (error) throw error;
      return ((data ?? []) as Doppio[]).filter(
        (d) =>
          normale(d.name) === normale(item.name) &&
          normale(d.unita_misura) === normale(item.unita_misura) &&
          d.tracking_mode !== "serialized",
      );
    },
  });

  const unisci = useMutation({
    mutationFn: async (ids: string[]) => {
      const { data, error } = await supabase.rpc("magazzino_unisci_articoli" as never, { p_tieni: item.id, p_togli: ids } as never);
      if (error) throw error;
      return data as unknown as { tolti: number; giacenza_aggiunta: number };
    },
    onSuccess: (esito) => {
      toast.success((esito?.tolti ?? 0) === 1 ? t("Articolo unito in questo: movimenti e storia sono qui.") : t("{n} articoli uniti in questo: movimenti e storia sono qui.", { n: esito?.tolti ?? 0 }));
      void qc.invalidateQueries({
        predicate: (q) => {
          const k = String(q.queryKey[0] ?? "");
          return /stock|warehouse|magazzino/i.test(k);
        },
      });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : t("Unione non riuscita")),
  });

  const elenco = doppi.data ?? [];
  if (!puo || elenco.length === 0) return null;
  const um = item.unita_misura ?? "";
  const quantita = (n: number | null | undefined) => Number(n ?? 0).toLocaleString(intlCampo(), { maximumFractionDigits: 6 });

  const chiedi = async () => {
    const ok = await confirm({
      title: elenco.length === 1 ? t("Unire l'articolo uguale in questo?") : t("Unire {n} articoli uguali in questo?", { n: elenco.length }),
      description: t("Movimenti, consegne e righe dei documenti passano su questo articolo, le giacenze si sommano e gli altri spariscono dall'elenco. Non si può annullare."),
      confirmLabel: t("Unisci"),
    });
    if (ok) unisci.mutate(elenco.map((d) => d.id));
  };

  return (
    <section aria-label={t("Articoli uguali")} className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-medium text-amber-900">
          <Copy className="h-4 w-4" aria-hidden="true" />
          {elenco.length === 1
            ? t("C'è un altro articolo uguale in questo magazzino")
            : t("Ci sono altri {n} articoli uguali in questo magazzino", { n: elenco.length })}
        </p>
        <Button size="sm" onClick={() => void chiedi()} disabled={unisci.isPending}>
          {unisci.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
          {t("Unisci in questo")}
        </Button>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-amber-900">
        {elenco.map((d) => (
          <li key={d.id}>
            {d.internal_code ? <span className="font-mono">{d.internal_code}</span> : t("Senza codice")}
            {" · "}
            {t("giacenza {q} {um}", { q: quantita(d.quantity), um })}
          </li>
        ))}
      </ul>
    </section>
  );
}
