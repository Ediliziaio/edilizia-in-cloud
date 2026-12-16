import { monthlyMrrSeries, formatMrrAxis, type MrrSnapshot } from "@/lib/adminRevenueHistory";
import { lazy, Suspense, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  LineChart as LineChartIcon,
  Package as PackageIcon,
  CreditCard,
  FileText,
  Ticket,
  Settings2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { ResponsiveContainer, ComposedChart, CartesianGrid, XAxis, YAxis, Bar, Tooltip as RechartsTooltip } from "recharts";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";

import { AdminHubTabs, type AdminHubTab } from "@/components/admin/AdminHubTabs";
import { RigaRiepilogo } from "@/components/admin/fatturato/AreaUI";
import {
  getAdminRevenueBreakdown,
  isRevenueEligibleCompany,
  applyPlanPriceOverride,
  ADMIN_REVENUE_COMPANY_SELECT,
  type AdminRevenueCompanyLike,
} from "@/lib/adminRevenue";

// Tutte le pagine sono lazy-loaded — solo il tab attivo paga il bundle cost.
const AdminRevenueDashboard = lazy(() => import("@/pages/admin/AdminRevenueDashboard"));
const ServiziFatturatoTab = lazy(() =>
  import("@/components/admin/fatturato/ServiziFatturatoTab").then((m) => ({ default: m.ServiziFatturatoTab })),
);
const SubscriptionPlans = lazy(() => import("@/pages/admin/SubscriptionPlans"));
const AdminInvoiceHistory = lazy(() => import("@/pages/admin/AdminInvoiceHistory"));
const PromoCodes = lazy(() => import("@/pages/admin/PromoCodes"));
const AdminDunningConfig = lazy(() => import("@/pages/admin/AdminDunningConfig"));

type FatturatoTab = "revenue" | "servizi" | "piani" | "fatture" | "promo" | "dunning";

const VALID_TABS: readonly FatturatoTab[] = ["revenue", "servizi", "piani", "fatture", "promo", "dunning"];

function isValidTab(value: string | null): value is FatturatoTab {
  return value != null && (VALID_TABS as readonly string[]).includes(value);
}

const fmtCurrency = (n: number) =>
  n.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 2, useGrouping: "always" });

/** Riepilogo top-level fatturato — versione "leggera" del dashboard revenue. */
function useFatturatoSnapshot(enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: ["admin-fatturato-snapshot", "monthly-v2"],
    queryFn: async () => {
      const since = new Date();
      since.setDate(1);
      since.setMonth(since.getMonth() - 11);
      const fromDate = `${since.getFullYear()}-${String(since.getMonth() + 1).padStart(2, "0")}-01`;
      const oggi = new Date();
      const inizioMese = new Date(oggi.getFullYear(), oggi.getMonth(), 1);
      const meseCorrente = `${oggi.getFullYear()}-${String(oggi.getMonth() + 1).padStart(2, "0")}`;
      const [subsRes, snapshotsRes, serviziRes, extraRes] = await Promise.all([
        // Stessa select e stessa regola dell'elenco Aziende (KPI «MRR pagante»):
        // niente azienda di piattaforma, niente cancellate, prezzo custom dove c'è.
        supabase
          .from("companies")
          .select(ADMIN_REVENUE_COMPANY_SELECT, { count: "exact" })
          .eq("is_platform_admin_company", false)
          .is("deleted_at", null),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase as any)
          .from("mrr_snapshots")
          .select("data, mrr_stripe_cents, mrr_interno_cents, aziende_attive_stripe")
          .gte("data", fromDate)
          .order("data", { ascending: false })
          .limit(400),
        // Canale «Servizi»: incassato del mese dai clienti-servizio.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase as any)
          .from("aedix_service_billings")
          .select("importo_incassato,periodo", { count: "exact" })
          .gte("periodo", `${meseCorrente}-01`)
          .lt(
            "periodo",
            `${oggi.getFullYear() + Number(oggi.getMonth() === 11)}-${String(oggi.getMonth() % 12 === 11 ? 1 : oggi.getMonth() + 2).padStart(2, "0")}-01`,
          ),
        // Canali «Add-on» (SMS, WhatsApp, email) e «Render e AI»: ricavo del mese.
        supabase.rpc(
          "get_extra_services_economics" as never,
          {
            _from: inizioMese.toISOString(),
            _to: oggi.toISOString(),
          } as never,
        ),
      ]);

      if (subsRes.error) throw subsRes.error;
      if (subsRes.count !== subsRes.data?.length) throw Error("Elenco aziende incompleto");
      const companies = applyPlanPriceOverride((subsRes.data ?? []) as AdminRevenueCompanyLike[]);
      const breakdown = getAdminRevenueBreakdown(companies);
      const paidCompanies = companies.filter(isRevenueEligibleCompany);
      const mrr = breakdown.mrr;
      const arr = mrr * 12;
      const arpu = breakdown.payingCompanies > 0 ? mrr / breakdown.payingCompanies : 0;

      // Chart: ultimi 12 mesi di MRR snapshot (cents → euros).
      // Un errore qui NON è fatale (i KPI vengono da subsRes) ma nemmeno
      // silente: prima finiva mascherato da "Storico ancora vuoto"
      // come fosse un dato reale.
      const chartError = !!snapshotsRes.error;
      const chart = monthlyMrrSeries((snapshotsRes.data ?? []) as MrrSnapshot[]);

      // I canali secondari non fermano la pagina: se una fonte non risponde la
      // card dice «non disponibile» invece di mostrare 0 € come fosse vero.
      const serviziMese =
        serviziRes.error || serviziRes.count !== serviziRes.data?.length
          ? null
          : ((serviziRes.data ?? []) as { importo_incassato: number | null; periodo: string | null }[])
              .filter((b) => (b.periodo ?? "").slice(0, 7) === meseCorrente)
              .reduce((t, b) => t + (Number(b.importo_incassato) || 0), 0);
      const extra = extraRes.error
        ? null
        : ((extraRes.data as unknown as { servizi?: { key: string; revenue: number | null }[] } | null)?.servizi ?? []);
      const ricavoDi = (chiavi: string[]) =>
        extra == null ? null : extra.filter((x) => chiavi.includes(x.key)).reduce((t, x) => t + (Number(x.revenue) || 0), 0);

      return {
        mrr,
        arr,
        serviziMese,
        addonMese: ricavoDi(["sms", "whatsapp", "email"]),
        renderAiMese: ricavoDi(["render", "ai"]),
        arpu,
        payingCount: breakdown.payingCompanies,
        totalCompanies: breakdown.totalCompanies,
        accessActiveCompanies: breakdown.accessActiveCompanies,
        paidCount: paidCompanies.length,
        excludedMrr: breakdown.excludedMrr,
        chart,
        chartError,
      };
    },
    staleTime: 5 * 60_000,
  });
}

export default function AdminFatturatoHub() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { permissions } = useSuperAdminPermissions();
  const tabParam = searchParams.get("tab");
  const requestedTab: FatturatoTab = isValidTab(tabParam) ? tabParam : "revenue";

  const tabs = [
    {
      id: "revenue" as const,
      label: "Ricavi",
      icon: LineChartIcon,
      show: permissions.billing_read,
      description: "KPI ARR, MRR, churn",
    },
    {
      id: "servizi" as const,
      label: "Servizi",
      icon: PackageIcon,
      show: permissions.billing_read,
      description: "Fatturato e incassato dei servizi (consulenze, agenzia, performance)",
    },
    {
      id: "piani" as const,
      label: "Piani",
      icon: CreditCard,
      show: permissions.can_manage_plans,
      description: "Catalogo piani e pricing",
    },
    {
      id: "fatture" as const,
      label: "Fatture",
      icon: FileText,
      show: permissions.billing_read,
      description: "Storico fatture emesse",
    },
    {
      id: "promo" as const,
      label: "Promo",
      icon: Ticket,
      show: permissions.billing_write,
      description: "Codici sconto e campagne",
    },
    {
      id: "dunning" as const,
      label: "Recupero pagamenti",
      icon: Settings2,
      show: permissions.billing_write,
      description: "Recupero crediti & solleciti",
    },
  ].filter((t) => t.show);

  const activeTab: FatturatoTab = tabs.some((t) => t.id === requestedTab) ? requestedTab : (tabs[0]?.id ?? "revenue");

  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const {
    data: snapshot,
    isLoading,
    isError,
    refetch,
    isFetching,
  } = useFatturatoSnapshot(activeTab === "revenue" && permissions.billing_read);
  if (!tabs.length) return <p role="status">Nessuna sezione di fatturato disponibile.</p>;
  async function aggiorna() {
    setRefreshing(true);
    try {
      const keys = {
        revenue: [["admin-ai-spesa-reale"], ["extra-services-economics"], ["cac-inputs"], ["saas-churn-mrr"], ["admin-render-economics-global"], ["admin-render-economics-by-company"], ["admin-revenue-dashboard"], ["admin", "mrr-snapshots"]],
        servizi: [["admin", "servizi-fatturato"]],
        piani: [["subscription-plans"], ["admin-plan-usage"], ["admin-plan-paid-revenue"], ["admin-plan-costs"]],
        fatture: [["admin-invoice-history"]],
        promo: [["promo-codes"]],
        dunning: [
          ["admin", "dunning-settings"],
          ["admin", "dunning-attempts"],
          ["admin", "dunning-stats"],
        ],
      };
      await Promise.all([
        ...keys[activeTab].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
        activeTab === "revenue" ? refetch() : undefined,
      ]);
    } finally {
      setRefreshing(false);
    }
  }
  const last = snapshot?.chart.at(-1);
  const handleTabChange = (tab: FatturatoTab) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("vista");
        if (tab === "revenue") next.delete("tab");
        else next.set("tab", tab);
        return next;
      },
      { replace: true },
    );
  };

  return (
    <div className="space-y-3 pb-16 sm:pb-2">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">Fatturato</h1>
        <div className="flex items-center gap-2">
          {permissions.billing_read && (
            <Button variant="outline" size="sm" onClick={() => navigate("/admin/insoluti")}>
              Insoluti
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={aggiorna} disabled={refreshing || isFetching}>
            <RefreshCw className={refreshing || isFetching ? "size-4 animate-spin" : "size-4"} />
            Aggiorna
          </Button>
        </div>
      </header>
      <AdminHubTabs<FatturatoTab>
        activeTab={activeTab}
        onChange={handleTabChange}
        ariaLabel="Sezioni fatturato"
        tabs={tabs.map(({ id, label, description }) => ({ id, label, description })) as AdminHubTab<FatturatoTab>[]}
      />

      {activeTab === "revenue" && isError && (
        <p role="alert" className="rounded-md border p-3 text-sm text-destructive">
          Riepilogo non disponibile. Riprova con Aggiorna.
        </p>
      )}
      {activeTab === "revenue" && !isError && (
        <RigaRiepilogo
          voci={[
            {
              etichetta: "Abbonamenti",
              icona: CreditCard,
              valore: isLoading ? "…" : fmtCurrency(snapshot?.mrr ?? 0),
              dettaglio: isLoading ? undefined : `al mese · ${snapshot?.payingCount ?? 0} paganti`,
              tono: "buono",
            },
            {
              etichetta: "Servizi",
              icona: PackageIcon,
              valore: isLoading ? "…" : snapshot?.serviziMese == null ? "n.d." : fmtCurrency(snapshot.serviziMese),
              dettaglio: snapshot?.serviziMese == null && !isLoading ? "dati non disponibili" : "incassato questo mese",
              tono: snapshot?.serviziMese == null ? "spento" : "neutro",
              onClick: tabs.some((t) => t.id === "servizi") ? () => handleTabChange("servizi") : undefined,
            },
            {
              etichetta: "Add-on",
              icona: Ticket,
              valore: isLoading ? "…" : snapshot?.addonMese == null ? "n.d." : fmtCurrency(snapshot.addonMese),
              dettaglio: snapshot?.addonMese == null && !isLoading ? "dati non disponibili" : "SMS, WhatsApp, email · mese",
              tono: snapshot?.addonMese == null ? "spento" : "neutro",
              to: "/admin/fatturato?vista=servizi-extra",
            },
            {
              etichetta: "Render e AI",
              icona: Sparkles,
              valore: isLoading ? "…" : snapshot?.renderAiMese == null ? "n.d." : fmtCurrency(snapshot.renderAiMese),
              dettaglio: snapshot?.renderAiMese == null && !isLoading ? "dati non disponibili" : "consumi pagati · mese",
              tono: snapshot?.renderAiMese == null ? "spento" : "neutro",
              to: "/admin/fatturato?vista=servizi-extra",
            },
          ]}
        />
      )}

      {/* ─── Riepilogo top-level: visibile SOLO sul tab Revenue (default) ─
         Sugli altri tab il dashboard interno della pagina mostra già metriche
         specifiche, evitiamo rumore visivo. */}
      {activeTab === "revenue" && !isError && (!searchParams.has("vista") || searchParams.get("vista") === "revenue") && (
        <>
          <section className="min-w-0 overflow-hidden rounded-xl border bg-card">
            <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <h2 className="text-sm font-semibold">Abbonamenti ricorrenti</h2>
              {permissions.can_manage_plans && (
                <button className="text-xs font-medium text-primary hover:underline" onClick={() => navigate("/admin/fatturato?tab=piani")}>
                  Costi e margini dei piani →
                </button>
              )}
            </header>
            <dl className="grid grid-cols-2 lg:grid-cols-4 border-y bg-muted/40">
              {[
                ["Proiezione annua", snapshot ? fmtCurrency(snapshot.arr) : "—", "12 mesi a canoni invariati"],
                ["Ricavo medio mensile", snapshot?.payingCount ? fmtCurrency(snapshot.arpu) : "—", "Per azienda pagante"],
                [
                  "Attive / registrate",
                  snapshot ? snapshot.accessActiveCompanies + " / " + snapshot.totalCompanies : "—",
                  "Prove escluse dalle attive",
                ],
                ["Listino escluso dai ricavi", snapshot ? fmtCurrency(snapshot.excludedMrr) : "—", "Canoni mensili non paganti"],
              ].map(([label, value, note]) => (
                <div key={label} className="px-4 py-3">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="text-lg font-semibold tabular-nums">{isLoading ? "…" : value}</dd>
                  <dd className="text-xs text-muted-foreground">{note}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
              <div>
                <h3 className="text-sm font-semibold">Ricavi mensili ricorrenti · MRR</h3>
                <p className="text-xs text-muted-foreground">Ultima rilevazione di ogni mese · fino a 12 mesi</p>
              </div>
              {last && !snapshot?.chartError && (
                <span
                  className={
                    "rounded-md px-2 py-1 text-xs font-medium " +
                    (last.scarto ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800")
                  }
                >
                  {last.giorno} · {last.scarto ? "Scarto " + fmtCurrency(last.scarto) : "Stripe e gestionale allineati"}
                </span>
              )}
            </div>
            <div className="grid min-w-0 gap-4 p-4 xl:grid-cols-[minmax(0,1fr)_minmax(440px,1fr)]">
              <div className="min-w-0 h-48">
                {isLoading ? (
                  <div className="flex h-full items-end gap-2 px-2 pb-4">
                    {[60, 92, 48, 130, 78, 155, 105, 184].map((height, index) => (
                      <Skeleton key={index} className="flex-1 rounded-t-md" style={{ height }} />
                    ))}
                  </div>
                ) : snapshot?.chartError ? (
                  <div className="grid h-full place-items-center text-center">
                    <div>
                      <p className="text-sm font-medium text-slate-700">Storico MRR non caricato</p>
                      <p className="mt-1 text-xs text-slate-500">
                        Errore nel leggere <code className="rounded bg-slate-100 px-1 text-[10px]">mrr_snapshots</code>.
                      </p>
                      <button
                        type="button"
                        onClick={() => void refetch()}
                        className="mt-2 text-xs font-medium text-blue-600 underline underline-offset-2"
                      >
                        {isFetching ? "Ricarico…" : "Riprova"}
                      </button>
                    </div>
                  </div>
                ) : (snapshot?.chart.length ?? 0) === 0 ? (
                  <div className="grid h-full place-items-center text-center">
                    <div>
                      <p className="text-sm font-medium text-slate-700">Storico ancora vuoto</p>
                      <p className="mt-1 text-xs text-slate-500">Le rilevazioni appariranno qui quando disponibili.</p>
                    </div>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={snapshot?.chart ?? []} margin={{ top: 8, right: 2, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf2f7" />
                      <XAxis dataKey="mese" tickLine={false} axisLine={false} fontSize={11} stroke="#64748b" />
                      <YAxis
                        yAxisId="money"
                        tickLine={false}
                        axisLine={false}
                        fontSize={10}
                        stroke="#94a3b8"
                        tickFormatter={(value) => formatMrrAxis(Number(value))}
                      />
                      <RechartsTooltip
                        cursor={{ fill: "rgba(15, 23, 42, 0.04)" }}
                        contentStyle={{
                          borderRadius: 12,
                          border: "1px solid #e2e8f0",
                          boxShadow: "0 12px 30px rgba(15, 23, 42, 0.12)",
                        }}
                        formatter={(value, name) => {
                          if (name === "aziende") return [Number(value).toLocaleString("it-IT"), "Aziende"];
                          return [
                            Number(value).toLocaleString("it-IT", {
                              style: "currency",
                              currency: "EUR",
                              maximumFractionDigits: 2,
                              useGrouping: "always",
                            }),
                            name === "mrrStripe" ? "MRR Stripe" : "MRR gestionale",
                          ];
                        }}
                      />
                      <Bar yAxisId="money" dataKey="mrrStripe" fill="#3b82f6" radius={[4, 4, 0, 0]} barSize={14} />
                      <Bar yAxisId="money" dataKey="mrrInterno" fill="#f97316" radius={[4, 4, 0, 0]} barSize={14} />
                    </ComposedChart>
                  </ResponsiveContainer>
                )}
              </div>
              {last && !snapshot?.chartError && (
                <div className="max-h-48 overflow-auto rounded-lg border">
                  <table className="w-full text-xs text-right whitespace-nowrap tabular-nums [&_td]:px-3 [&_td]:py-2 [&_th]:p-2">
                    <thead className="sticky top-0 bg-muted">
                      <tr>
                        <th className="text-left">Data</th>
                        <th className="text-blue-700">● Stripe</th>
                        <th className="text-orange-700">● Gestionale</th>
                        <th title="Stripe meno gestionale">Scarto</th>
                        <th>Attive Stripe</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {snapshot?.chart
                        .slice()
                        .reverse()
                        .map((r) => (
                          <tr key={r.giorno} className="first:bg-blue-50/60 first:font-medium hover:bg-muted/50">
                            <td className="text-left">{r.giorno}</td>
                            <td>{fmtCurrency(r.mrrStripe)}</td>
                            <td>{fmtCurrency(r.mrrInterno)}</td>
                            <td className={r.scarto ? "text-amber-700 font-semibold" : "text-muted-foreground"}>
                              {fmtCurrency(r.scarto)}
                            </td>
                            <td>{r.aziende}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </>
      )}

      {/* ─── Tab content ────────────────────────────────────────────────── */}
      <Suspense fallback={<HubTabSkeleton />}>
        {activeTab === "revenue" && <AdminRevenueDashboard />}
        {activeTab === "servizi" && <ServiziFatturatoTab />}
        {activeTab === "piani" && <SubscriptionPlans />}
        {activeTab === "fatture" && <AdminInvoiceHistory />}
        {activeTab === "promo" && <PromoCodes />}
        {activeTab === "dunning" && <AdminDunningConfig />}
      </Suspense>
    </div>
  );
}

function HubTabSkeleton() {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
      <Skeleton className="h-72 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}
