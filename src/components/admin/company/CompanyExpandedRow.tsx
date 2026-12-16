import React from "react";
import type { ServerHealthScore } from "@/hooks/useHealthScores";
import { companyHealthFactors } from "@/lib/companyHealthConsistency";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { format, differenceInDays, isValid } from "date-fns";
import { it } from "date-fns/locale";
import { formatCurrency } from "@/lib/formatters";
import { getOnboardingPct } from "@/lib/companyUtils";
import { getNextActions } from "./CompanyNextActions";
import { CompanyTagsCell } from "./CompanyTagsCell";

interface CompanyExpandedRowProps {
  company: {
    id: string;
    business_name?: string | null;
    vat_number?: string | null;
    phone?: string | null;
    email?: string;
    pec?: string | null;
    sdi_code?: string | null;
    website?: string | null;
    fiscal_code?: string | null;
    trial_ends_at?: string | null;
    status?: string;
    payment_method?: string;
  };
  orderStats?: { count: number; totalValue: number; lastOrderDate: string | null };
  ordersAvailable?: boolean;
  activityAvailable?: boolean;
  staffCount?: number | null;
  healthData?: { score: number; health: string; lastOrderDate: string | null; order_count: number; user_count: number; has_customers: boolean; has_staff: boolean; serverHealth?: ServerHealthScore };
  planLimits?: { max_orders: number | null; max_users: number | null };
  planInfo?: { name: string; price_monthly: number; monthly_revenue?: number; counts_as_revenue?: boolean };
  latestNote?: { content: string; created_at: string; authorName: string };
  tags: Array<{ id: string; tag: string; color: string }>;
}

const paymentLabels: Record<string,string> = {
  stripe: "Stripe", bank_transfer: "Bonifico", other: "Altro", none: "Nessuno",
};

function usage(count:number|null, limit:number|null|undefined) {
  const label = limit === -1 ? "Illimitati" : limit === 0 ? "0 · bloccati" : limit ?? "Limite non specificato";
  return <>{count ?? "N/D"} <span className="font-normal text-muted-foreground">/ {label}</span></>;
}

export const CompanyExpandedRow = React.memo(function CompanyExpandedRow({
  company, orderStats, healthData: hd, planLimits, planInfo, latestNote, tags, ordersAvailable = true, activityAvailable = true, staffCount,
}: CompanyExpandedRowProps) {
  const navigate = useNavigate();
  const lastDate = ordersAvailable && orderStats?.lastOrderDate && isValid(new Date(orderStats.lastOrderDate)) ? new Date(orderStats.lastOrderDate) : null;
  const daysSince = lastDate ? differenceInDays(new Date(), lastDate) : null;
  const onboardingPct = activityAvailable && hd ? getOnboardingPct(hd) : null;
  const healthBreakdown = companyHealthFactors(hd?.serverHealth);

  const status = company.status || "trial";
  const paymentMethod = company.payment_method || "none";
  const nextActions = ordersAvailable && onboardingPct !== null ? getNextActions({
    status,
    trialEndsAt: company.trial_ends_at || null,
    onboardingPct,
    daysSinceLastOrder: daysSince,
    paymentMethod,
  }) : [];

  // Usage calculations
  const orderCount = ordersAvailable ? orderStats?.count ?? 0 : null;
  const maxOrders = planLimits?.max_orders;
  const userCount = staffCount !== undefined ? staffCount : activityAvailable && hd ? hd.user_count : null;
  const maxUsers = planLimits?.max_users;
  const businessFields = [
    { label: "Ragione sociale", value: company.business_name },
    { label: "P.IVA", value: company.vat_number },
    { label: "Telefono", value: company.phone },
    { label: "PEC", value: company.pec },
    { label: "SDI", value: company.sdi_code },
    { label: "Sito", value: company.website },
    { label: "C. Fiscale", value: company.fiscal_code },
    { label: "Scadenza Trial", value: status === "trial" && company.trial_ends_at && isValid(new Date(company.trial_ends_at)) ? format(new Date(company.trial_ends_at), "dd/MM/yyyy", { locale: it }) : null },
  ].filter((f) => f.value);

  const metrics = [
    ["Piano", planInfo?.name ?? "Nessun piano"],
    ["MRR pagante", !planInfo ? "—" : planInfo.counts_as_revenue ? formatCurrency(planInfo.monthly_revenue ?? planInfo.price_monthly) : "Escluso"],
    ["Pagamento", paymentLabels[paymentMethod] ?? paymentMethod],
    ["Valore ordini", ordersAvailable ? formatCurrency(orderStats?.totalValue ?? 0) : "N/D"],
    ["Ordini", usage(orderCount,maxOrders)],
    ["Staff", usage(userCount,maxUsers)],
  ] as const;

  return (
    <div className="space-y-3 border-l-2 border-blue-500 bg-card px-4 py-3 text-xs [overflow-wrap:anywhere]">
      <dl className="grid gap-x-4 gap-y-3 [grid-template-columns:repeat(auto-fit,minmax(140px,1fr))]">
        {metrics.map(([label,value])=><div key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="mt-1 font-semibold tabular-nums">{value}</dd>
        </div>)}
      </dl>
      <div className="grid gap-4 border-y py-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))]">
        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="font-semibold">Attività azienda {hd && <span className="ml-1 text-primary">{hd.score}/100</span>}</h4>
            {onboardingPct !== null && <span className="text-muted-foreground">Configurazione completata al {onboardingPct}%</span>}
          </div>
          {healthBreakdown.length ? <div className="mt-2 grid grid-cols-5 gap-3">
            {healthBreakdown.map(f=><div key={f.label}>
              <div className="text-muted-foreground">{f.label==="Engagement"?"Interazioni":f.label==="Login"?"Accessi":f.label}</div>
              <div className="my-1 h-1 rounded-full bg-muted">
                <div className="h-full rounded-full bg-blue-500" style={{width:Math.max(0, Math.min(100,100*f.score/f.maxScore))+"%"}}/>
              </div>
              <span className="font-medium">{f.score}<span className="text-muted-foreground">/{f.maxScore}</span></span>
            </div>)}
          </div> : <p className="mt-2 text-muted-foreground">Dettaglio del punteggio non disponibile</p>}
        </section>
        <section className="min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-semibold">Ultima nota CRM</h4>
            <Button variant="link" className="h-auto p-0 text-xs" onClick={()=>navigate(`/admin/aziende/${company.id}?tab=notes`)}>Apri note</Button>
          </div>
          {latestNote ? <>
            <p className="mt-1 line-clamp-2">{latestNote.content}</p>
            <p className="mt-1 text-muted-foreground">{latestNote.authorName}
              {isValid(new Date(latestNote.created_at)) && " · "+format(new Date(latestNote.created_at),"dd MMM yyyy, HH:mm",{locale:it})}</p>
          </> : <p className="mt-2 text-muted-foreground">Nessuna nota registrata</p>}
        </section>
      </div>
      {!!nextActions.length && <ul className="flex flex-wrap gap-2">
        {nextActions.map((action,i)=><li key={i} className="rounded-md bg-amber-500/10 px-2 py-1 text-amber-800 dark:text-amber-200">{action.message}</li>)}
      </ul>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {company.email && <a className="text-primary hover:underline" href={"mailto:"+company.email}>{company.email}</a>}
        {company.phone && <a className="text-primary hover:underline" href={"tel:"+company.phone}>{company.phone}</a>}
        {businessFields.filter(f=>f.label!=="Telefono").map(f=><span key={f.label}><span className="text-muted-foreground">{f.label} </span>{f.value}</span>)}
        <div className="ml-auto flex min-w-0 items-center gap-2"><span className="text-muted-foreground">Tag</span><CompanyTagsCell companyId={company.id} tags={tags}/></div>
      </div>
    </div>
  );
});
