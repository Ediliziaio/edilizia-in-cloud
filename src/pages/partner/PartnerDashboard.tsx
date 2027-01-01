import { StimaPartner } from "@/components/partner/StimaPartner";
import { PartnerPageHeading, PartnerPageLink, PartnerLoadError } from "@/components/partner/PartnerPageHeading";
import { useState } from "react";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { referralCommissionPeriod, sumBookedReferralCommissions } from "@/lib/referralCommissionTotals";
import { useReferralBalance } from "@/lib/referralPayouts";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, MousePointerClick, Users, TrendingUp, DollarSign, Wallet, Copy, Check, ExternalLink } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { subDays } from "date-fns";
import { serieRoma } from "@/lib/reteReport";
import { toast } from "sonner";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { PartnerOnboardingModal } from "./PartnerOnboardingModal";
import { PartnerLeaderboard } from "@/components/partner/PartnerLeaderboard";
import { buildReferralLink } from "@/lib/referral";

export default function PartnerDashboard() {
  const { user } = useAuth();
  const [copied, setCopied] = useState(false);

  const { data: referrer, isLoading: loadingReferrer, isError: profileError, refetch: reloadProfile } = useQuery({
    queryKey: ["my-referrer", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("referrers")
        .select("id,name,email,phone,referral_code,commission_type,commission_value,is_active,notes,total_earned,total_paid,created_at,user_id,tier_id,tier_updated_at,partner_type,payout_method,payout_details,has_accepted_terms,terms_accepted_at,public_profile_enabled,utm_source,total_clicks,total_conversions,conversion_rate,parent_referrer_id,sublevel_commission_pct,referral_link,dashboard_slug,created_by,last_event_at, referral_tiers(*)")
        .eq("user_id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: referredCompanies = [], isError: companiesError, refetch: reloadCompanies } = useQuery({
    queryKey: ["my-referral-companies", referrer?.id],
    enabled: !!referrer?.id,
    queryFn: async () => {
      // S2-03: select chirurgico — UI usa id, company_id, is_active
      const rows = await leggiTutteLeRighe((start, end, options) => supabase
        .from("referral_companies")
        .select("id, company_id, is_active, referred_at", options)
        .eq("referrer_id", referrer!.id)
        .order("referred_at", { ascending: false }).order("id").range(start, end));
      if (rows.length === 0) return [];
      const companies = new Map<string, {name:string; status:string; subscription_plan_id:string | null}>();
      const ids = [...new Set(rows.flatMap(r => r.company_id ? [r.company_id] : []))];
      // Evita URL PostgREST troppo lunghi sulle reti grandi.
      for (let i = 0; i < ids.length; i += 80) {
        const { data, error } = await supabase.from("companies").select("id, name, status, subscription_plan_id")
          .in("id", ids.slice(i, i + 80));
        if (error) throw error;
        for (const company of data ?? []) companies.set(company.id, company);
      }
      const planIds = [...new Set(rows.slice(0, 5).flatMap(r => {
        const id = companies.get(r.company_id ?? "")?.subscription_plan_id;
        return id ? [id] : [];
      }))];
      const { data: plans, error } = planIds.length
        ? await supabase.from("subscription_plans").select("id, name").in("id", planIds)
        : { data: [] as { id: string; name: string }[], error: null };
      if (error) throw error;
      return rows.map(rc => {
        const company = companies.get(rc.company_id ?? "");
        const plan = plans?.find(p => p.id === company?.subscription_plan_id);
        return { ...rc, company, plan };
      });
    },
  });

  const commissionPeriod = referralCommissionPeriod();
  const { data: ledger = [], isError: ledgerError, isLoading: ledgerLoading } = useQuery({
    queryKey: ["my-commission-ledger", referrer?.id, commissionPeriod.month, commissionPeriod.year],
    enabled: !!referrer?.id,
    queryFn: () => leggiTutteLeRighe((from, to) => supabase
      .from("referral_commission_ledger")
      .select("commission_amount, status")
      .eq("referrer_id", referrer!.id)
      .eq("period_month", commissionPeriod.month)
      .eq("period_year", commissionPeriod.year)
      .neq("status", "cancelled")
      .order("id")
      .range(from, to)),
  });

  const { data: clicks = [], isError: clicksError, refetch: reloadClicks } = useQuery({
    queryKey: ["my-referral-clicks-30d", referrer?.id],
    enabled: !!referrer?.id,
    queryFn: async () => {
      const thirtyDaysAgo = subDays(new Date(), 30).toISOString();
      return leggiTutteLeRighe((start, end, options) => supabase
        .from("referral_clicks")
        .select("created_at, converted", options)
        .eq("referrer_id", referrer!.id)
        .gte("created_at", thirtyDaysAgo)
        .order("created_at", { ascending: true }).order("id").range(start, end));
    },
  });

  const { data: nextTier } = useQuery({
    queryKey: ["next-tier", referrer?.referral_tiers?.position],
    enabled: !!referrer?.referral_tiers,
    queryFn: async () => {
      // S2-03: select chirurgico — UI usa icon/name/min_active/position/multiplier
      const { data } = await supabase
        .from("referral_tiers")
        .select("id, icon, name, min_active_companies, position, commission_multiplier, commission_plan_pct")
        .gt("position", referrer!.referral_tiers?.position ?? 0)
        .order("position", { ascending: true })
        .limit(1)
        .maybeSingle();
      return data;
    },
  });

  const { data: payoutBalance } = useReferralBalance(referrer?.id);

  if (profileError || companiesError || clicksError) return <PartnerLoadError message="Impossibile caricare la panoramica." retry={() => {
    if (profileError) void reloadProfile();
    if (companiesError) void reloadCompanies();
    if (clicksError) void reloadClicks();
  }} />;
  if (loadingReferrer) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!referrer) {
    return (
      <div className="max-w-2xl mx-auto mt-20 text-center space-y-4">
        <Users className="h-16 w-16 mx-auto text-muted-foreground" />
        <h2 className="text-2xl font-bold">Portale Partner non disponibile</h2>
        <p className="text-muted-foreground">Il tuo account non è associato a un profilo partner.</p>
      </div>
    );
  }

  const tier = referrer.referral_tiers;
  const activeCompanies = referredCompanies.filter((rc) => rc.is_active && rc.company?.status === "active").length;
  const monthlyCommission = sumBookedReferralCommissions(ledger);
  const referralLink = buildReferralLink(referrer.referral_code);

  const tierProgress = nextTier && (nextTier.min_active_companies ?? 0) > 0
    ? Math.min(100, (activeCompanies / nextTier.min_active_companies) * 100)
    : 100;
  // Aumento effettivo di commissione al tier successivo: il motore paga
  // plan_pct × multiplier, quindi il confronto va fatto sul prodotto.
  const currentRate = (tier?.commission_plan_pct ?? 20) * (tier?.commission_multiplier ?? 1);
  const nextRate = nextTier ? (nextTier.commission_plan_pct ?? 20) * (nextTier.commission_multiplier ?? 1) : currentRate;
  const tierBoostPct = currentRate > 0 ? Math.round((nextRate / currentRate - 1) * 100) : 0;

  // Build chart data for last 30 days
  const chartData = serieRoma(subDays(new Date(), 30), new Date(), clicks);

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(referralLink); }
    catch { toast.error("Copia manualmente il link dal campo."); return; }
    setCopied(true);
    toast.success("Link copiato!");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-5 p-3 sm:p-6 max-w-7xl mx-auto">
      {/* Onboarding modal */}
      {!referrer.has_accepted_terms && (
        <PartnerOnboardingModal referrer={referrer} />
      )}

      <PartnerPageHeading title="Panoramica partner" description={`Ciao, ${referrer.name}. Segui il saldo e le ultime aziende segnalate.`}
        actions={<>
          {tier && <Badge variant="secondary">{tier.name}</Badge>}
          <PartnerPageLink to="/partner/link">Il tuo link</PartnerPageLink>
          <PartnerPageLink to="/partner/payout">Vedi pagamenti</PartnerPageLink>
        </>} />

      <StimaPartner />
      <div className="grid min-[400px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <MousePointerClick className="h-3.5 w-3.5" /> Click Totali
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{referrer.total_clicks || 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <TrendingUp className="h-3.5 w-3.5" /> Conversioni
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{referrer.total_conversions || 0}</p>
            <p className="text-xs text-muted-foreground">{referrer.conversion_rate || 0}% rate</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <Users className="h-3.5 w-3.5" /> Aziende Attive
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{activeCompanies}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <DollarSign className="h-3.5 w-3.5" /> Commissioni Mese
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{ledgerError || ledgerLoading ? "—" : formatCurrency(monthlyCommission)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <Wallet className="h-3.5 w-3.5" /> Saldo disponibile
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className={`text-2xl font-bold ${payoutBalance && payoutBalance.available > 0 ? "text-green-600" : ""}`}>{payoutBalance ? formatCurrency(payoutBalance.available) : "—"}</p>
          </CardContent>
        </Card>
      </div>

      {/* Tier Progress */}
      {nextTier && (
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium">
                {tier?.icon} {tier?.name} ({activeCompanies} aziende)
              </span>
              <span className="text-sm text-muted-foreground">
                {nextTier.icon} {nextTier.name} ({nextTier.min_active_companies} aziende)
              </span>
            </div>
            <Progress value={tierProgress} className="h-3" />
            <p className="text-xs text-muted-foreground mt-2">
              Ancora {Math.max(0, (nextTier.min_active_companies ?? 0) - activeCompanies)} aziende per raggiungere {nextTier.icon} {nextTier.name}{tierBoostPct > 0 ? ` (+${tierBoostPct}% commissioni!)` : ""}
            </p>
          </CardContent>
        </Card>
      )}

      {/* Referral Link */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex items-center gap-3">
            <ExternalLink className="h-5 w-5 text-muted-foreground shrink-0" />
            <code className="flex-1 bg-muted px-3 py-2 rounded text-sm font-mono truncate">
              {referralLink}
            </code>
            <Button variant="outline" size="sm" onClick={copyLink}>
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              <span className="ml-1.5 hidden sm:inline">Copia</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Chart */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Click vs Conversioni (30gg)</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }} />
                <Area type="monotone" dataKey="click" stroke="hsl(var(--primary))" fill="hsl(var(--primary)/0.1)" name="Click" />
                <Area type="monotone" dataKey="conversioni" stroke="hsl(var(--chart-2))" fill="hsl(var(--chart-2)/0.1)" name="Conversioni" />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Recent Companies */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Ultime Aziende Portate</CardTitle>
          </CardHeader>
          <CardContent>
            {referredCompanies.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">Nessuna azienda ancora</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Azienda</TableHead>
                    <TableHead>Piano</TableHead>
                    <TableHead>Stato</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {referredCompanies.slice(0, 5).map((rc) => (
                    <TableRow key={rc.id}>
                      <TableCell className="font-medium">{rc.company?.name || "—"}</TableCell>
                      <TableCell className="text-sm">{rc.plan?.name || "—"}</TableCell>
                      <TableCell>
                        <Badge variant={rc.is_active && rc.company?.status === "active" ? "default" : "secondary"}>
                          {rc.is_active && rc.company?.status === "active" ? "Attiva" : "Inattiva"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Leaderboard */}
      <div className="grid gap-6 lg:grid-cols-2">
        <PartnerLeaderboard />
      </div>
    </div>
  );
}
