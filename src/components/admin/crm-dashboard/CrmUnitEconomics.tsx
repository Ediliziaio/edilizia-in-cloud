/**
 * CrmUnitEconomics — il "modello soldi" del cockpit (alla Hormozi/Kennedy):
 * Spesa → Lead → CPL → Clienti → CAC → Valore medio → LTV:CAC e ROAS, con un
 * verdetto colorato. Senza questo la dashboard mostra volumi di vanità; con
 * questo dice se stai facendo soldi.
 *
 * Dati reali: campaign_costs (spesa), marketing_contacts (lead), opportunità
 * vinte (clienti + valore), scoped a companyId + periodo. Fail-open onesto.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SENZA_LISTE_IMPORTATE } from "@/lib/admin/dashboardCrm";
import { supabase } from "@/integrations/supabase/client";
import { Coins } from "lucide-react";
import { cn } from "@/lib/utils";
import { Riquadro } from "./Riquadro";

const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(Math.round(n || 0));
const DAY = 24 * 60 * 60 * 1000;

export function CrmUnitEconomics({ companyId, days }: { companyId: string; days: number }) {
  const [nowMs] = useState(() => Date.now());
  const sinceIso = useMemo(() => new Date(nowMs - days * DAY).toISOString(), [nowMs, days]);

  const q = useQuery({
    queryKey: ["crm-dash", "unit-economics", companyId, sinceIso],
    staleTime: 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = supabase as any;
      const [costs, leads, won] = await Promise.all([
        sb.from("campaign_costs").select("spend_amount,date").eq("company_id", companyId).gte("date", sinceIso.slice(0, 10)),
        supabase.from("marketing_contacts").select("id", { count: "exact", head: true }).eq("company_id", companyId).or(SENZA_LISTE_IMPORTATE).gte("created_at", sinceIso),
        // Clienti = opportunità VINTE nel periodo (won_at), come nel resto della
        // dashboard: prima contava le vinte CREATE nel periodo, e una trattativa
        // aperta a gennaio e chiusa ieri non entrava mai.
        supabase.from("marketing_opportunities").select("value,won_at").eq("company_id", companyId).eq("status", "won").is("deleted_at", null).gte("won_at", sinceIso).limit(5000),
      ]);
      const spesa = (costs.error ? [] : costs.data ?? []).reduce((s: number, r: { spend_amount: number | null }) => s + (r.spend_amount ?? 0), 0);
      const wonRows = (won.data ?? []) as { value: number | null }[];
      return {
        spesa,
        lead: leads.error ? 0 : leads.count ?? 0,
        clienti: won.error ? 0 : wonRows.length,
        valoreVinto: wonRows.reduce((s, r) => s + (r.value ?? 0), 0),
      };
    },
  });

  const d = q.data;
  const cpl = d && d.spesa > 0 && d.lead > 0 ? d.spesa / d.lead : null;
  const cac = d && d.spesa > 0 && d.clienti > 0 ? d.spesa / d.clienti : null;
  const valoreMedio = d && d.clienti > 0 ? d.valoreVinto / d.clienti : null;
  const ltvCac = cac != null && cac > 0 && valoreMedio != null ? valoreMedio / cac : null;
  const roas = d && d.spesa > 0 ? d.valoreVinto / d.spesa : null;
  const noCosts = d != null && d.spesa <= 0;

  const coloreSalute = ltvCac == null ? "" : ltvCac >= 3 ? "text-emerald-700 dark:text-emerald-400" : ltvCac >= 1 ? "text-orange-700 dark:text-orange-300" : "text-red-700 dark:text-red-400";

  const tiles = [
    { label: "Spesa marketing", value: d ? eur0(d.spesa) : "—" },
    { label: "Lead generati", value: d ? d.lead.toLocaleString("it-IT") : "—" },
    { label: "Costo per lead", value: cpl != null ? eur0(cpl) : "—" },
    { label: "Clienti acquisiti", value: d ? String(d.clienti) : "—" },
    { label: "CAC (costo/cliente)", value: cac != null ? eur0(cac) : "—" },
    { label: "Valore medio cliente", value: valoreMedio != null ? eur0(valoreMedio) : "—" },
  ];

  return (
    <Riquadro titolo="Economia operativa · il modello soldi" icona={Coins} nota={`ultimi ${days} giorni`} inAttesa={q.isLoading}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="min-w-0">
            <dt className="truncate text-xs text-muted-foreground">{t.label}</dt>
            <dd className="text-base font-semibold leading-tight tabular-nums">{t.value}</dd>
          </div>
        ))}
      </dl>
      {noCosts ? (
        <p className="mt-3 border-t pt-2.5 text-xs text-muted-foreground">
          Nessuna spesa marketing tracciata nel periodo. Registrale in «Spese per canale» per vedere quanto costa un lead e quanto un cliente.
        </p>
      ) : (
        <dl className="mt-3 grid gap-x-4 gap-y-2.5 border-t pt-2.5 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Rapporto LTV : CAC</dt>
            <dd className={cn("text-base font-semibold leading-tight tabular-nums", coloreSalute)}>{ltvCac != null ? `${ltvCac.toFixed(1)}:1` : "—"}</dd>
            <dd className="text-xs text-muted-foreground">
              {ltvCac == null
                ? "Servono clienti vinti nel periodo."
                : ltvCac >= 3
                  ? "Sano: stai costruendo una macchina profittevole."
                  : ltvCac >= 1
                    ? "Fragile: recuperi la spesa ma poco margine."
                    : "In perdita: ogni cliente costa più di quanto rende."}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">ROAS</dt>
            <dd className="text-base font-semibold leading-tight tabular-nums">{roas != null ? `${roas.toFixed(1)}×` : "—"}</dd>
            <dd className="text-xs text-muted-foreground">{roas == null ? "—" : `Ogni €1 in marketing genera ${eur0(roas)} di valore vinto.`}</dd>
          </div>
        </dl>
      )}
    </Riquadro>
  );
}
