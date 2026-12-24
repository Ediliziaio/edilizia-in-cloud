import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { useSaasMetrics } from "@/hooks/useSaasMetrics";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { AITabsList } from "@/components/admin/ai-shared/AITabsList";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TrendingUp, RefreshCw, Loader2, AlertTriangle, CheckCircle2, ArrowUpDown, BarChart3, Activity } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { RenderEconomicsTab } from "@/components/admin/RenderEconomicsTab";
import { AdminAiMarginsPanel } from "@/components/admin/ai-provider/AdminAiMarginsPanel";
import ExtraServicesTab from "@/components/admin/ExtraServicesTab";
import { getAdminRevenueBreakdown, getCompanyMonthlyRevenue, isRevenueEligibleCompany, applyPlanPriceOverride, ADMIN_REVENUE_COMPANY_SELECT } from "@/lib/adminRevenue";

function fmt(value: number): string {
  return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(value);
}

function fmtCompact(value: number): string {
  return new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    notation: "compact",
    maximumFractionDigits: 1, useGrouping: "always" }).format(value);
}

// ─── Types ────────────────────────────────────────────────

interface Plan {
  id: string;
  name: string;
  price_monthly: number | null;
  price_yearly: number | null;
}

interface RevenueCompany {
  id: string;
  name: string | null;
  subscription_plan_id: string | null;
  status: string;
  payment_method: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_status: string | null;
  is_platform_admin_company: boolean | null;
  subscription_plans: Plan | null;
  company_subscriptions?: Array<{
    status: string | null;
    stripe_subscription_id: string | null;
    billing_period: string | null;
  }> | null;
}

interface PlanBreakdown {
  name: string;
  count: number;
  mrr: number;
  arpu: number;
  sharePct: number;
}

interface RevenueData {
  mrr: number;
  arr: number;
  byPlan: PlanBreakdown[];
  payingCount: number;
  totalCompanies: number;
  accessActiveCompanies: number;
  nonPayingActiveCompanies: number;
  freeActiveCompanies: number;
  excludedMrr: number;
  arpu: number;
}

interface MrrSnapshot {
  id?: string;
  data: string;
  mrr_stripe_cents: number;
  mrr_interno_cents: number;
  aziende_attive_stripe: number;
  aziende_attive_interno: number;
  breakdown_per_piano: Record<string, number>;
  created_at?: string;
}

// ─── Hooks ────────────────────────────────────────────────

function useRevenueDashboard() {
  return useQuery<RevenueData>({
    queryKey: ["admin-revenue-dashboard"],
    queryFn: async () => {
      const [plansRes, subsRes] = await Promise.all([
        supabase.from("subscription_plans").select("id,name,price_monthly,price_yearly"),
        // Stessa select e stessa regola di Aziende e del riepilogo dell'hub:
        // niente cancellate, prezzo custom (override) dove c'è.
        supabase
          .from("companies")
          .select(ADMIN_REVENUE_COMPANY_SELECT)
          .eq("is_platform_admin_company", false)
          .is("deleted_at", null),
      ]);

      if (plansRes.error) throw plansRes.error;
      if (subsRes.error) throw subsRes.error;

      const plans = (plansRes.data ?? []) as Plan[];
      const companies = applyPlanPriceOverride((subsRes.data ?? []) as unknown as RevenueCompany[]);
      const revenueBreakdown = getAdminRevenueBreakdown(companies);
      const paidCompanies = companies.filter(isRevenueEligibleCompany);

      const mrr = revenueBreakdown.mrr;

      const byPlan: PlanBreakdown[] = plans
        .map((p) => {
          const companiesForPlan = paidCompanies.filter((c) => c.subscription_plan_id === p.id);
          const planMrr = companiesForPlan.reduce((sum, company) => sum + getCompanyMonthlyRevenue(company), 0);
          return {
            name: p.name,
            count: companiesForPlan.length,
            mrr: planMrr,
            arpu: companiesForPlan.length > 0 ? planMrr / companiesForPlan.length : 0,
            sharePct: mrr > 0 ? (planMrr / mrr) * 100 : 0,
          };
        })
        .filter((p) => p.count > 0)
        .sort((a, b) => b.mrr - a.mrr);

      return {
        mrr,
        arr: mrr * 12,
        byPlan,
        payingCount: revenueBreakdown.payingCompanies,
        totalCompanies: revenueBreakdown.totalCompanies,
        accessActiveCompanies: revenueBreakdown.accessActiveCompanies,
        nonPayingActiveCompanies: revenueBreakdown.nonPayingActiveCompanies,
        freeActiveCompanies: revenueBreakdown.freeActiveCompanies,
        excludedMrr: revenueBreakdown.excludedMrr,
        arpu: revenueBreakdown.payingCompanies > 0 ? mrr / revenueBreakdown.payingCompanies : 0,
      };
    },
    staleTime: 5 * 60 * 1000,
  });
}

function useMrrSnapshots() {
  return useQuery({
    queryKey: ["admin", "mrr-snapshots"],
    queryFn: async (): Promise<MrrSnapshot[]> => {
      const { data, error } = await (supabase
        .from("mrr_snapshots" as never)
        .select("*")
        .order("data" as never, { ascending: false })
        .limit(30) as unknown as Promise<{ data: MrrSnapshot[] | null; error: { message: string } | null }>);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    staleTime: 5 * 60_000,
  });
}

// ─── Revenue Tab ──────────────────────────────────────────

function RevenueTab() {
  const { data, isLoading } = useRevenueDashboard();

  // MRR, ARR, paganti e ARPU li mostra già il riepilogo dell'hub Fatturato
  // sopra a questo tab (stessa regola di calcolo): qui non si ripetono. Anche
  // «Aggiorna» sta nell'intestazione dell'hub e ricarica pure questi dati.

  if (isLoading) return <div className="flex h-48 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  const piani = data?.byPlan ?? [];
  const copertura = data && data.accessActiveCompanies > 0 ? Math.round((data.payingCount / data.accessActiveCompanies) * 100) : 0;
  return (
    <>
      {/* Solo la copertura: aziende totali e MRR escluso sono nel riepilogo dell'hub. */}
      <NumeriPagina titolo="Copertura" numeri={[
        { nome: "Copertura pagante", valore: `${copertura}%`, icona: Activity, dettaglio: "aziende che pagano su quelle con accesso attivo" },
      ]} />
      {piani.length === 0 ? (
        <Card><CardContent className="p-0"><StatoVuoto icona={TrendingUp} titolo="Nessun abbonamento pagante" /></CardContent></Card>
      ) : (
        <div className="grid items-start gap-3 xl:grid-cols-2">
          <Card><CardContent className="p-3">
            <h2 className="mb-2 text-sm font-semibold" title="Distribuzione del ricavo mensile realmente pagante">MRR per piano</h2>
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={piani} margin={{ top: 5, right: 5, left: 5, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis dataKey="name" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }} />
                <YAxis tickFormatter={fmtCompact} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }} />
                <Tooltip
                  formatter={(value: number, name: string) => [
                    name === "count" ? value : fmt(value),
                    name === "count" ? "Aziende" : "MRR",
                  ]}
                  contentStyle={{
                    backgroundColor: "hsl(var(--card))",
                    border: "1px solid hsl(var(--border))",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="mrr" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} maxBarSize={72} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent></Card>

          <Card className="overflow-hidden"><CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="whitespace-nowrap">
                  <TableHead>Piano</TableHead>
                  <TableHead className="text-right">Aziende</TableHead>
                  <TableHead className="text-right">MRR</TableHead>
                  <TableHead className="text-right" title="Quota sul totale">Quota</TableHead>
                  <TableHead className="text-right" title="Ricavo medio per azienda">Medio</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {piani.map((p) => (
                  <TableRow key={p.name} className="whitespace-nowrap">
                    <TableCell className="font-medium">{p.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.count}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{fmt(p.mrr)}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.sharePct.toFixed(1)}%</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(p.arpu)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>
        </div>
      )}
    </>
  );
}

// ─── Reconciliation Tab ───────────────────────────────────

function ReconciliationTab() {
  const qc = useQueryClient();
  const { data: snapshots = [], isLoading } = useMrrSnapshots();

  const syncMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("sync-stripe-mrr");
      if (error) throw new Error(error.message);
      return data as {
        mrr_stripe: number;
        mrr_interno: number;
        discrepanza: number;
        aziende_stripe: number;
        data: string;
      };
    },
    onSuccess: (result) => {
      const disc = result.discrepanza / 100;
      toast.success(
        `Sincronizzazione completata. Stripe: ${fmt(result.mrr_stripe / 100)} · DB: ${fmt(result.mrr_interno / 100)} · Discrepanza: ${fmt(Math.abs(disc))}`
      );
      void qc.invalidateQueries({ queryKey: ["admin", "mrr-snapshots"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const latest = snapshots[0];
  const discrepancyCents = latest
    ? Math.abs(latest.mrr_stripe_cents - latest.mrr_interno_cents)
    : 0;
  const discrepancyPct = latest && latest.mrr_stripe_cents > 0
    ? (discrepancyCents / latest.mrr_stripe_cents) * 100
    : 0;
  const isAligned = discrepancyCents < 100; // < €1 diff = aligned

  const perPiano = Object.entries(latest?.breakdown_per_piano ?? {}).sort(([, a], [, b]) => b - a);

  return (
    <>
      <ComandiPagina azioni={
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending} title="Confronta l'MRR di Stripe, la fonte vera, con quello del database">
          <RefreshCw className={syncMutation.isPending ? "animate-spin" : ""} />
          {syncMutation.isPending ? "Sincronizzazione..." : "Sincronizza ora"}
        </Button>
      } />

      {latest && (
        <NumeriPagina titolo="MRR: Stripe e database" numeri={[
          { nome: "MRR Stripe", valore: fmt(latest.mrr_stripe_cents / 100) },
          { nome: "MRR DB pagante", valore: fmt(latest.mrr_interno_cents / 100) },
          { nome: "Discrepanza", valore: fmt(discrepancyCents / 100), tono: discrepancyCents > 100 ? "critico" : undefined },
          { nome: "Aziende Stripe", valore: latest.aziende_attive_stripe },
        ]} destra={<span className="text-xs text-muted-foreground">Ultimo snapshot: {format(new Date(latest.data), "dd MMMM yyyy", { locale: it })}</span>} />
      )}

      {latest && (isAligned ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />Dati allineati — discrepanza inferiore a €1</p>
      ) : (
        <p role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>Discrepanza rilevata: {fmt(discrepancyCents / 100)} ({discrepancyPct.toFixed(1)}% del MRR Stripe). Verifica abbonamenti non sincronizzati.</span>
        </p>
      ))}

      {perPiano.length > 0 && (
        <Card className="overflow-hidden"><CardContent className="p-0">
          <Table>
            <TableHeader><TableRow><TableHead>Piano su Stripe</TableHead><TableHead className="text-right">MRR Stripe</TableHead></TableRow></TableHeader>
            <TableBody>
              {perPiano.map(([name, cents]) => (
                <TableRow key={name}>
                  <TableCell className="font-medium">{name}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmt(cents / 100)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent></Card>
      )}

      <Card className="overflow-hidden"><CardContent className="p-0">
        <h2 className="border-b px-3 py-2 text-sm font-semibold">Storico snapshot MRR, ultimi 30 giorni</h2>
        {isLoading ? (
          <div className="space-y-2 p-3">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
        ) : snapshots.length === 0 ? (
          <StatoVuoto icona={ArrowUpDown} titolo="Nessuno snapshot disponibile" testo={'Clicca "Sincronizza ora" per creare il primo.'} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="whitespace-nowrap">
                <TableHead>Data</TableHead>
                <TableHead className="text-right">Stripe MRR</TableHead>
                <TableHead className="text-right">DB MRR</TableHead>
                <TableHead className="text-right">Discrepanza</TableHead>
                <TableHead className="text-right">Aziende Stripe</TableHead>
                <TableHead>Stato</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {snapshots.map((s) => {
                const diff = Math.abs(s.mrr_stripe_cents - s.mrr_interno_cents);
                const ok = diff < 100;
                return (
                  <TableRow key={s.data} className="whitespace-nowrap">
                    <TableCell className="font-medium">{format(new Date(s.data), "dd/MM/yyyy", { locale: it })}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(s.mrr_stripe_cents / 100)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(s.mrr_interno_cents / 100)}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", ok ? "text-muted-foreground" : "font-semibold text-destructive")}>{fmt(diff / 100)}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.aziende_attive_stripe}</TableCell>
                    <TableCell className={ok ? "text-emerald-700 dark:text-emerald-400" : "font-medium text-destructive"}>{ok ? "OK" : "Gap"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent></Card>
    </>
  );
}

// ─── LTV / CAC Tab ───────────────────────────────────────

const MESI_IT = ["Gen","Feb","Mar","Apr","Mag","Giu","Lug","Ago","Set","Ott","Nov","Dic"];

function LTVCACTab() {
  const { metrics, cacInputs, isLoading, salvaInputCac } = useSaasMetrics();
  const [formAnno, setFormAnno] = useState(new Date().getFullYear());
  const [formMese, setFormMese] = useState(new Date().getMonth() + 1);
  const [formSpesa, setFormSpesa] = useState("");
  const [formNuove, setFormNuove] = useState("");
  const [formNote, setFormNote] = useState("");

  const ltvCacRatio = metrics.cac > 0 ? metrics.ltv / metrics.cac : 0;
  const ratioLabel =
    ltvCacRatio >= 3 ? "Ottimo (>=3x)" :
    ltvCacRatio >= 1 ? "Accettabile (1-3x)" :
    ltvCacRatio > 0 ? "Critico (<1x)" : "—";

  const handleSave = () => {
    const spesaEur = parseFloat(formSpesa);
    const nuoveN = parseInt(formNuove);
    if (isNaN(spesaEur) || isNaN(nuoveN) || nuoveN < 0 || spesaEur < 0) {
      toast.error("Inserisci valori numerici validi");
      return;
    }
    salvaInputCac.mutate(
      { anno: formAnno, mese: formMese, spesa_marketing_cents: Math.round(spesaEur * 100), nuove_aziende: nuoveN, note: formNote || undefined },
      { onSuccess: () => { setFormSpesa(""); setFormNuove(""); setFormNote(""); } }
    );
  };

  return (
    <>
      <NumeriPagina titolo="LTV e CAC" inAttesa={isLoading} numeri={[
        { nome: "LTV medio", valore: fmt(metrics.ltv), spiega: "Quanto incassi in media da un cliente finché resta" },
        { nome: "CAC", valore: fmt(metrics.cac), spiega: "Quanto spendi in marketing per portarne uno nuovo: media degli ultimi 3 mesi" },
        { nome: "LTV : CAC", valore: ltvCacRatio > 0 ? `${ltvCacRatio.toFixed(1)}x` : "—", spiega: `${ratioLabel}. Da 3 in su è sano`, tono: ltvCacRatio >= 3 || ltvCacRatio <= 0 ? undefined : ltvCacRatio >= 1 ? "attenzione" : "critico" },
        { nome: "Payback", valore: metrics.paybackPeriod > 0 ? `${metrics.paybackPeriod.toFixed(1)} mesi` : "—", spiega: "Mesi per recuperare il CAC" },
        { nome: "ARPU", valore: `${fmt(metrics.arpu)}/mese`, spiega: "Ricavo medio per azienda" },
        { nome: "Churn", valore: `${metrics.churnRate.toFixed(2)}%`, spiega: "Tasso di abbandono mensile", tono: metrics.churnRate > 5 ? "critico" : undefined },
        { nome: "Aziende paganti", valore: metrics.activeCompanies.toLocaleString("it-IT"), spiega: "Su Stripe" },
      ]} />
      <p className="text-xs text-muted-foreground">
        <b className="font-medium text-foreground">LTV</b> (valore nel tempo) è quanto incassi in media da un cliente finché resta;{" "}
        <b className="font-medium text-foreground">CAC</b> (costo di acquisizione) è quanto spendi in marketing per portarne uno nuovo.
        Un rapporto LTV : CAC da 3 in su è sano{ltvCacRatio > 0 && <>: adesso è <b className="font-medium text-foreground">{ratioLabel}</b></>}.
      </p>

      <Card><CardContent className="space-y-2 p-3">
        <h2 className="text-sm font-semibold">Spesa marketing e nuove aziende del mese</h2>
        <div className="grid grid-cols-2 items-end gap-3 md:grid-cols-[6rem_6rem_10rem_8rem_minmax(0,1fr)_auto]">
          <div>
            <Label htmlFor="cac-anno" className="mb-1 block text-xs">Anno</Label>
            <Input id="cac-anno" type="number" value={formAnno} onChange={e => setFormAnno(parseInt(e.target.value))} className="h-9" min={2020} max={2030} />
          </div>
          <div>
            <Label className="mb-1 block text-xs">Mese</Label>
            <Select value={String(formMese)} onValueChange={v => setFormMese(parseInt(v))}>
              <SelectTrigger className="h-9" aria-label="Mese"><SelectValue /></SelectTrigger>
              <SelectContent>{MESI_IT.map((m, i) => <SelectItem key={i+1} value={String(i+1)}>{m}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="cac-spesa" className="mb-1 block text-xs">Spesa marketing (€)</Label>
            <Input id="cac-spesa" type="number" value={formSpesa} onChange={e => setFormSpesa(e.target.value)} placeholder="0.00" className="h-9" min={0} />
          </div>
          <div>
            <Label htmlFor="cac-nuove" className="mb-1 block text-xs">Nuove aziende</Label>
            <Input id="cac-nuove" type="number" value={formNuove} onChange={e => setFormNuove(e.target.value)} placeholder="0" className="h-9" min={0} />
          </div>
          <div className="max-md:col-span-2">
            <Label htmlFor="cac-note" className="mb-1 block text-xs">Note (opzionale)</Label>
            <Input id="cac-note" value={formNote} onChange={e => setFormNote(e.target.value)} placeholder="Es. campagna Google Ads, fiera di settore..." className="h-9" />
          </div>
          <Button variant="outline" onClick={handleSave} disabled={salvaInputCac.isPending || !formSpesa || !formNuove} className="h-9 max-md:col-span-2">
            {salvaInputCac.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Salva"}
          </Button>
        </div>
      </CardContent></Card>

      <Card className="overflow-hidden"><CardContent className="p-0">
        <h2 className="border-b px-3 py-2 text-sm font-semibold">Storico CAC, ultimi 12 mesi</h2>
        {isLoading ? (
          <div className="space-y-2 p-3">{[1,2,3].map(i => <Skeleton key={i} className="h-8 w-full" />)}</div>
        ) : cacInputs.length === 0 ? (
          <StatoVuoto icona={BarChart3} titolo="Nessun dato inserito" testo="Usa il form sopra per iniziare." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="whitespace-nowrap">
                <TableHead>Periodo</TableHead>
                <TableHead className="text-right">Spesa marketing</TableHead>
                <TableHead className="text-right">Nuove aziende</TableHead>
                <TableHead className="text-right">CAC</TableHead>
                <TableHead>Note</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cacInputs.map(row => {
                const cac = row.nuove_aziende > 0 ? (row.spesa_marketing_cents / 100) / row.nuove_aziende : 0;
                return (
                  <TableRow key={row.id} className="whitespace-nowrap">
                    <TableCell className="font-medium">{MESI_IT[row.mese-1]} {row.anno}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(row.spesa_marketing_cents / 100)}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.nuove_aziende}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{cac > 0 ? fmt(cac) : "—"}</TableCell>
                    <TableCell className="max-w-96 truncate text-muted-foreground" title={row.note ?? undefined}>{row.note ?? ""}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent></Card>
    </>
  );
}

// ─── Main Page ────────────────────────────────────────────

const VISTE = [
  { value: "revenue", label: "Ricavi" },
  { value: "reconciliation", label: "Riconciliazione Stripe" },
  { value: "ltv-cac", label: "LTV / CAC" },
  { value: "render-economics", label: "Costi render" },
  { value: "ai-margins", label: "Fornitori AI" },
  { value: "servizi-extra", label: "Servizi extra" },
];

export default function AdminRevenueDashboard() {
  const { permissions } = useSuperAdminPermissions();
  const [searchParams, setSearchParams] = useSearchParams();
  // Vive dentro l'hub Fatturato, che usa già ?tab= per le sue sezioni: il
  // sotto-tab qui sta in ?vista= così i due non si pestano i piedi.
  const requestedTab = searchParams.get("vista") ?? "revenue";
  const activeTab = VISTE.some((v) => v.value === requestedTab) ? requestedTab : "revenue";

  const handleTabChange = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value === "revenue") next.delete("vista");
    else next.set("vista", value);
    setSearchParams(next, { replace: true });
  };

  if (!permissions.billing_read) return <AccessDenied />;

  return (
    <AITabsList tabs={VISTE} value={activeTab} onValueChange={handleTabChange} contents={{
      "revenue": <RevenueTab />,
      "reconciliation": <ReconciliationTab />,
      "ltv-cac": <LTVCACTab />,
      "render-economics": <RenderEconomicsTab />,
      "ai-margins": <AdminAiMarginsPanel />,
      "servizi-extra": <ExtraServicesTab />,
    }} />
  );
}
