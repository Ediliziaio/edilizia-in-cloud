import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { usePermissions } from "@/hooks/usePermissions";
import { automazioniAuthorization } from "@/lib/authorization/commercialiAccess";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";

type Diagnosi = {
  flow_id: string; name: string; unresolved: number; overdue: number;
  errors: number; empty_notifications: number; blocked_draft: boolean;
};

export function CentroAutomazioni({ companyId }: { companyId: string }) {
  const t = useT();
  const base = useMarketingRoutePrefix();
  const [open, setOpen] = useState(false);
  const permessi = usePermissions();
  const autorizzato = !!permessi.canViewMarketingAutomations && !permessi.isLoading &&
    !permessi.loadError && automazioniAuthorization(permessi).esecuzioni;
  const query = useQuery({
    queryKey: ["automation-diagnostics", companyId],
    enabled: open && autorizzato,
    queryFn: async (): Promise<Diagnosi[]> => {
      const { data, error } = await (supabase as any).rpc("automation_diagnostics", { p_company: companyId });
      if (error) throw error;
      return data;
    },
  });
  if (!autorizzato) return null;
  return <section className="rounded-xl border bg-card p-3 text-sm">
    <div className="flex items-center justify-between">
      <Button variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{t("Diagnosi automazioni")} {open ? "−" : "+"}</Button>
      {open && <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>{t("Aggiorna")}</Button>}
    </div>
    {open && (query.isError ? <p role="alert">{t("Diagnosi non disponibile. Riprova tra poco.")}</p>
      : query.isPending ? <p role="status">{t("Controllo in corso…")}</p>
      : !query.data.length ? <p>{t("Nessuna anomalia rilevata nei dati accessibili.")}</p>
      : <div className="max-h-96 overflow-auto">
        {query.data.map(d => {
          const url = base + "/automazioni/" + d.flow_id;
          return <article className="space-y-1 border-t py-3" key={d.flow_id}>
            <Link className="font-semibold underline" to={url}>{d.name}</Link>
            {d.unresolved > 0 && <p>{d.unresolved} · {t("Errori irrisolti. Verifica gli effetti già prodotti prima di riprovare.")}</p>}
            {d.overdue > 0 && <p>{d.overdue} · {t("Passi in coda da oltre 15 minuti dopo l’orario previsto. Controlla la cronologia.")}</p>}
            {d.empty_notifications > 0 && <p>{d.empty_notifications} · {t("Notifiche senza destinatari nelle ultime 24 ore. Rivedi il destinatario nel flusso.")}</p>}
            {d.errors > 0 && <p>{d.errors} · {t("Tentativi falliti nelle ultime 24 ore. Verifica nel registro se il tentativo successivo è riuscito.")}</p>}
            {d.blocked_draft && <p>{t("Bozza in attesa. Prima di pubblicare verifica i casi ancora aperti o in pausa.")}</p>}
            <div className="flex gap-4 text-primary underline">
              <Link to={url+"?tab=registro"}>{t("Registro")}</Link>
              <Link to={url+"?tab=cronologia"}>{t("Cronologia")}</Link>
            </div>
          </article>;
        })}
      </div>)}
  </section>;
}
