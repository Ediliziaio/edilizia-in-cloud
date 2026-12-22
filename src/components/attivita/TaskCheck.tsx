import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
type Check = {
  kind: "invoices" | "purchase_orders" | "ddt_ricezione";
  ok: boolean | null;
  enabled: boolean;
  remaining: number | null;
  term: string | null;
};
export function TaskCheck({ company, id }: { company: string; id: string }) {
  const { user } = useAuth();
  const t = useT(),
    qc = useQueryClient();
  const key = ["task-source-check", company, user?.id, id];
  const read = async (enable: boolean | null) => {
    const rpc = supabase.rpc.bind(supabase) as unknown as (
      name: string,
      params: Record<string, unknown>,
    ) => Promise<{ data: Check | null; error: unknown }>;
    const { data, error } = await rpc("attivita_riscontro", {
      p_company: company,
      p_task: id,
      p_enable: enable,
    });
    if (error) throw error;
    return data;
  };
  const q = useQuery({
    queryKey: key,
    queryFn: () => read(null),
    refetchInterval: 20000,
    retry: false,
    gcTime: 0,
  });
  const update = useMutation({
    mutationFn: read,
    onSuccess: (result) => qc.setQueryData(key, result),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
  const value = q.data;
  if (q.isError)
    return (
      <button type="button" onClick={() => q.refetch()}>
        {t("Controllo non disponibile")} · {t("Riprova")}
      </button>
    );
  if (!value) return null;
  return (
    <section className="space-y-2 rounded-xl border bg-background p-3">
      <strong>
        {t("Controllo automatico")} ·{" "}
        {t(
          {
            invoices: "Fattura",
            purchase_orders: "Ordine di acquisto",
            ddt_ricezione: "DDT",
          }[value.kind],
        )}
      </strong>
      <p role="status">
        {t(
          value.ok === null
            ? "Controllo non disponibile"
            : value.ok
              ? "Verificato"
              : "Da verificare",
        )}
        {value.remaining != null && (
          <>
            {" "}
            · {t(value.kind === "invoices" ? "Residuo" : "Righe aperte")}{" "}
            {value.remaining}
          </>
        )}
        {value.term && (
          <>
            {" "}
            · {t("Scadenza")}{" "}
            {value.term.slice(0, 10).split("-").reverse().join("/")}
          </>
        )}
      </p>
      <p className="text-xs">
        {t(
          "Se attivo, la chiusura richiede la verifica della fonte collegata.",
        )}
      </p>
      <Button
        type="button"
        variant="outline"
        disabled={update.isPending || (!value.enabled && value.ok === null)}
        onClick={() => update.mutate(!value.enabled)}
      >
        {t(value.enabled ? "Disattiva controllo" : "Attiva controllo")}
      </Button>
      {update.isError && <p role="alert">{t("Modifica non salvata")}</p>}
    </section>
  );
}
