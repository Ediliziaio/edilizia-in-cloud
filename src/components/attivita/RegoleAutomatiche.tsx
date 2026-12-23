import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Evento = "late2" | "late5" | "deposit" | "material" | "closed";

/** Avvisi e attività che il server crea da solo, anche a pagina chiusa. Valgono per tutta l'azienda. */
export function RegoleAutomatiche({ company, user }: { company: string; user: string }) {
  const t = useT(), qc = useQueryClient(), conferma = useConfirm(), key = ["order-task-config", company, user];
  const leggi = async (cambio?: { evento: Evento; attiva: boolean }) => {
    const { error, data } = await supabase.rpc("order_task_config" as never, {
      p_company: company, p_event: cambio?.evento ?? null, p_enabled: cambio?.attiva ?? null,
    } as never);
    if (error || !Array.isArray(data)) throw error ?? new Error("order_task_config");
    return data as string[];
  };
  const regole = useQuery({ queryKey: key, queryFn: () => leggi(), retry: false });
  const salva = useMutation({
    meta: { avvisoProprio: true }, mutationFn: leggi, retry: false,
    onSuccess: valori => { qc.setQueryData(key, valori); toast.success(t("Salvato")); },
    onError: () => toast.error(t("Regola non salvata. Riprova o controlla i permessi.")),
  });
  if (regole.isError) return <p role="alert" className="flex items-center gap-3 text-sm">{t("Regole non disponibili")}
    <Button size="sm" variant="outline" onClick={() => void regole.refetch()}>{t("Riprova")}</Button></p>;
  if (!regole.data) return <p role="status" className="text-sm text-muted-foreground">{t("Caricamento…")}</p>;
  const eventi: [Evento, string, string][] = [
    ["late2", t("Attività in ritardo di 2 giorni"), t("Avviso a chi la deve fare")],
    ["late5", t("Attività in ritardo di 5 giorni"), t("Avviso all’amministratore che accende la regola")],
    ["deposit", t("Acconto incassato"), t("Attività per verificare gli acquisti")],
    ["material", t("Primo materiale arrivato"), t("Attività per controllare le quantità e programmare la posa")],
    ["closed", t("Commessa conclusa"), t("Attività per controllare verbale, fotografie e fattura")],
  ];
  return <div className="space-y-3 text-sm">
    <p className="text-muted-foreground">{t("Funzionano anche a pagina chiusa. Le attività create vanno a chi accende la regola.")}</p>
    <ul className="divide-y rounded-lg border">
      {eventi.map(([evento, quando, cosa]) => {
        const attiva = regole.data.includes(evento);
        return <li key={evento} className="flex items-center gap-3 px-3 py-2.5">
          <span className="min-w-0 flex-1"><span className="font-medium">{quando}</span><span className="block text-xs text-muted-foreground">{cosa}</span></span>
          <Switch checked={attiva} disabled={salva.isPending || regole.isFetching} aria-label={quando} onCheckedChange={async accendi => {
            if (await conferma({
              title: accendi ? t("Accendere la regola per tutta l’azienda?") : t("Spegnere la regola per tutta l’azienda?"),
              description: quando + " · " + cosa + (accendi ? "" : ". " + t("Le attività già create restano.")),
              confirmLabel: accendi ? t("Accendi") : t("Spegni"),
            })) salva.mutate({ evento, attiva: accendi });
          }} />
        </li>;
      })}
    </ul>
  </div>;
}
