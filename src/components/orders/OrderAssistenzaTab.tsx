/**
 * Le assistenze aperte su questa commessa. Prima i ticket erano collegati alla
 * commessa nel database (tickets.order_id) ma la pagina della commessa non li
 * mostrava: chi apriva il cantiere non sapeva che c'erano interventi in corso.
 */
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { LifeBuoy, Plus, Euro, Package, Loader2 } from "lucide-react";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TICKET_MOTIVI_GRATUITO, TICKET_STATI, TICKET_STATI_CHIUSI, ticketStatoLabel } from "@/types/tickets";
import { EmptyRow } from "./EmptyRow";
import { costoGaranzia } from "@/lib/manutenzione/costoIntervento";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { dateFnsCampo, intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const TONO: Record<string, string> = {
  blue: "bg-blue-100 text-blue-700", amber: "bg-amber-100 text-amber-700",
  purple: "bg-purple-100 text-purple-700", indigo: "bg-indigo-100 text-indigo-700",
  orange: "bg-orange-100 text-orange-700", green: "bg-green-100 text-green-700",
  slate: "bg-slate-100 text-slate-700",
};

interface TicketRiga {
  id: string; subject: string; status: string; priority: string; tipo: string | null;
  created_at: string; data_intervento_prevista: string | null;
  a_pagamento: boolean | null; pagato: boolean | null;
  importo_finale: number | null; importo_preventivato: number | null;
  merce_richiesta: boolean | null; motivo_gratuito: string | null;
  ore_effettive?: number | null; durata_ore?: number | null; costo_orario_applicato?: number | null;
  costo_trasferta?: number | null; costo_materiale?: number | null;
}

function useAssistenzeCommessa(orderId: string) {
  const tr = useT();
  const companyId = useEffectiveCompanyId();
  const permissions = usePermissions();
  return useQuery({
    queryKey: ["order-tickets", orderId, companyId, permissions.canViewCosts],
    enabled: !!companyId && !!orderId && permissions.canViewTickets && !permissions.isLoading,
    staleTime: 60_000,
    queryFn: async (): Promise<TicketRiga[]> => {
      const { data, error } = await supabase
        .from("tickets")
        .select(`id, subject, status, priority, tipo, created_at, data_intervento_prevista, a_pagamento, pagato, importo_finale, importo_preventivato, merce_richiesta, motivo_gratuito${permissions.canViewCosts ? ", ore_effettive, durata_ore, costo_orario_applicato, costo_trasferta, costo_materiale" : ""}`)
        .eq("order_id", orderId)
        .eq("company_id", companyId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      if ((data?.length ?? 0) >= 1000) throw new Error(tr("Elenco assistenze incompleto: verifica nella sezione Assistenza."));
      return (data ?? []) as unknown as TicketRiga[];
    },
  });
}

/** Solo un avviso operativo; il pannello completo resta in Consegna e assistenza. */
export function OrderAssistenzaAlert({ orderId, onOpen }: { orderId: string; onOpen: () => void }) {
  const tr = useT();
  const p = usePermissions();
  const query = useAssistenzeCommessa(orderId);
  if (!p.canViewTickets || p.isLoading) return null;
  if (query.isError) return <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
    <span>{tr("Assistenze non disponibili: impossibile verificare gli interventi aperti.")}</span>
    <Button type="button" variant="outline" size="sm" onClick={() => { void query.refetch(); }}>{tr("Riprova")}</Button>
  </div>;
  const open = (query.data ?? []).filter(t => !TICKET_STATI_CHIUSI.includes(t.status as never));
  if (!open.length) return null;
  return <div className="relative flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm max-md:py-2">
    <span className="inline-flex items-center gap-2"><LifeBuoy className="h-4 w-4" />{tr(open.length === 1 ? "{n} assistenza aperta" : "{n} assistenze aperte", { n: open.length })}</span>
    <Button type="button" variant="outline" size="sm" aria-label={tr("Apri assistenza")} className="max-md:after:absolute max-md:after:inset-0 max-md:border-0 max-md:bg-transparent max-md:px-0 max-md:text-amber-800 max-md:shadow-none" onClick={onOpen}>
      <span className="max-md:hidden">{tr("Apri assistenza")}</span><span className="md:hidden">{tr("Apri")}</span>
    </Button>
  </div>;
}

export function OrderAssistenzaTab({ orderId, customerId }: { orderId: string; customerId?: string | null }) {
  const tr = useT();
  const permissions = usePermissions();
  const { data: tickets = [], isLoading, isError, refetch } = useAssistenzeCommessa(orderId);

  const aperti = tickets.filter(t => !TICKET_STATI_CHIUSI.includes(t.status as never));
  const daIncassare = tickets
    .filter(t => t.a_pagamento && !t.pagato)
    .reduce((s, t) => s + Number(t.importo_finale ?? t.importo_preventivato ?? 0), 0);

  const garanzia = permissions.canViewCosts ? costoGaranzia(tickets) : 0;

  if (!permissions.canViewTickets || permissions.isLoading) return <p className="text-sm text-muted-foreground">{tr("L'assistenza è disponibile ai ruoli autorizzati.")}</p>;
  if (isLoading) {
    return <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  }
  if (isError) return <div role="alert" className="space-y-2 text-sm text-destructive"><p>{tr("Impossibile caricare le assistenze. Non possiamo confermare che siano assenti.")}</p><Button type="button" size="sm" variant="outline" onClick={() => { void refetch(); }}>{tr("Riprova")}</Button></div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <LifeBuoy className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">{tr("Assistenze su questa commessa")}</h3>
          {aperti.length > 0 && (
            <Badge className="bg-amber-100 text-amber-700">{tr("{n} aperte", { n: aperti.length })}</Badge>
          )}
        </div>
        {permissions.canEditTickets && !permissions.solaLettura && <Button asChild size="sm" variant="outline">
          <Link to={`/azienda/assistenza/nuovo?order=${encodeURIComponent(orderId)}&tipo=intervento${customerId ? `&customer_id=${encodeURIComponent(customerId)}` : ""}`}>
            <Plus className="mr-1 h-3.5 w-3.5" /> {tr("Nuova assistenza")}
          </Link>
        </Button>}
      </div>

      {permissions.canViewOrderAmounts && daIncassare > 0 && (
        <div className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <Euro className="h-3.5 w-3.5 shrink-0" />
          <span>
            {tr("Da incassare su queste assistenze:")}{" "}
            <strong>{daIncassare.toLocaleString(intlCampo(), { style: "currency", currency: "EUR", useGrouping: true })}</strong>
          </span>
        </div>
      )}

      {garanzia > 0 && (
        <p className="text-xs text-muted-foreground">
          {tr("Quanto ci è costata la garanzia:")}{" "}
          <strong className="font-semibold tabular-nums text-foreground">{garanzia.toLocaleString(intlCampo(), { style: "currency", currency: "EUR", useGrouping: true })}</strong>
          {" "}{tr("fra ore, trasferte e materiale")}
        </p>
      )}

      {tickets.length === 0 ? (
        // Riga compatta: la card con icona centrata occupava 126px per una frase.
        <EmptyRow icon={LifeBuoy}>{tr("Nessuna assistenza aperta su questa commessa")}</EmptyRow>
      ) : (
        <div className="space-y-2">
          {tickets.map(t => {
            const stato = TICKET_STATI.find(s => s.value === t.status);
            return (
              <Link key={t.id} to={`/azienda/assistenza/${t.id}`}
                    className="block rounded-xl border border-border p-3 transition-colors hover:bg-muted/50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{t.subject}</span>
                  <Badge className={`shrink-0 text-[10px] ${TONO[stato?.tone ?? "slate"]}`}>
                    {stato ? tr(stato.label) : ticketStatoLabel(t.status)}
                  </Badge>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                  <span>{tr("Aperta il {data}", { data: format(new Date(t.created_at), "d MMM yyyy", { locale: dateFnsCampo() }) })}</span>
                  {t.data_intervento_prevista && (
                    <span>· {tr("Intervento {data}", { data: format(new Date(t.data_intervento_prevista), "d MMM", { locale: dateFnsCampo() }) })}</span>
                  )}
                  {t.merce_richiesta && (
                    <span className="inline-flex items-center gap-1 text-purple-700">
                      <Package className="h-3 w-3" /> {tr("merce ordinata")}
                    </span>
                  )}
                  {permissions.canViewOrderAmounts && (t.a_pagamento ? (
                    <span className={t.pagato ? "text-green-700" : "text-amber-700"}>
                      · {t.pagato ? tr("incassata") : tr("da incassare")}
                      {t.importo_finale || t.importo_preventivato
                        ? ` ${Number(t.importo_finale ?? t.importo_preventivato).toLocaleString(intlCampo(), { style: "currency", currency: "EUR", useGrouping: true })}`
                        : ""}
                    </span>
                  ) : t.motivo_gratuito ? (
                    <span>· {tr(TICKET_MOTIVI_GRATUITO.find((m) => m.value === t.motivo_gratuito)?.label ?? "Gratuito")}</span>
                  ) : null)}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
