import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { dataBreve } from "@/lib/attivita/dataBreve";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { blocco, titoloBlocco } from "./taskViewStyles";

type Check = {
  kind: "invoices" | "purchase_orders" | "ddt_ricezione";
  ok: boolean | null;
  enabled: boolean;
  remaining: number | null;
  term: string | null;
};
const fonti = { invoices: "Fattura", purchase_orders: "Ordine di acquisto", ddt_ricezione: "Bolla" };

/** Il documento collegato può bloccare la chiusura finché non è a posto. */
export function TaskCheck({ company, id }: { company: string; id: string }) {
  const { user } = useAuth();
  const t = useT(), qc = useQueryClient();
  const key = ["task-source-check", company, user?.id, id];
  const read = async (enable: boolean | null) => {
    const rpc = supabase.rpc.bind(supabase) as unknown as (
      name: string, params: Record<string, unknown>,
    ) => Promise<{ data: Check | null; error: unknown }>;
    const { data, error } = await rpc("attivita_riscontro", { p_company: company, p_task: id, p_enable: enable });
    if (error) throw error;
    return data;
  };
  const q = useQuery({ queryKey: key, queryFn: () => read(null), refetchInterval: 20000, retry: false, gcTime: 0, meta: { silent: true } });
  const update = useMutation({
    meta: { avvisoProprio: true },
    mutationFn: read,
    onSuccess: result => qc.setQueryData(key, result),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
  const value = q.data;
  if (q.isError) return <div role="alert" className={blocco + " flex items-center justify-between gap-2 !space-y-0 text-muted-foreground"}>
    {t("Controllo non disponibile")}
    <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>{t("Riprova")}</Button>
  </div>;
  if (!value) return null;
  const esito = value.ok === null ? "Controllo non disponibile" : value.ok ? "Verificato" : "Da verificare";
  return <section className={blocco}>
    <h4 className={titoloBlocco}>{t("Controllo automatico")} · {t(fonti[value.kind])}</h4>
    <p role="status" className={value.ok ? "text-emerald-700 dark:text-emerald-400" : value.ok === false ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground"}>
      {t(esito)}
      {value.remaining != null && <> · {t(value.kind === "invoices" ? "Residuo" : "Righe aperte")} {value.remaining}</>}
      {value.term && <> · {t("Scadenza")} {dataBreve(value.term)}</>}
    </p>
    <p className="text-muted-foreground">{t("Se attivo, la chiusura richiede la verifica della fonte collegata.")}</p>
    <Button type="button" size="sm" variant={value.enabled ? "scelta" : "outline"} aria-pressed={value.enabled}
      disabled={update.isPending || (!value.enabled && value.ok === null)} onClick={() => update.mutate(!value.enabled)}>
      {t(value.enabled ? "Disattiva controllo" : "Attiva controllo")}
    </Button>
    {update.isError && <p role="alert" className="text-destructive">{t("Modifica non salvata")}</p>}
  </section>;
}
