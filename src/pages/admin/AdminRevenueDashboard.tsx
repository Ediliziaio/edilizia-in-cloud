import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { useSaasMetrics } from "@/hooks/useSaasMetrics";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { AITabsList } from "@/components/admin/ai-shared/AITabsList";
import { Avviso } from "@/components/admin/ai-shared/Pezzi";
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
import { TrendingUp, RefreshCw, Loader2, CheckCircle2, ArrowUpDown, BarChart3, Activity } from "lucide-react";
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

/** Cifre all'italiana: 1,5 e non 1.5. */
const cifra = (n: number, decimali = 1) => n.toLocaleString("it-IT", { minimumFractionDigits: decimali, maximumFractionDigits: decimali });

function NonLetto({ cosa, vecchi, inCorso, onRiprova }: { cosa: string; vecchi?: boolean; inCorso?: boolean; onRiprova: () => void }) {
  return (
    <Avviso critico azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={inCorso} onClick={onRiprova}>Riprova</Button>}>
      {vecchi ? "Aggiornamento non riuscito: sono gli ultimi dati letti." : `${cosa} non sono stati letti.`}
    </Avviso>
  );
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
  const { data, isLoading, isError, isFetching, refetch } = useRevenueDashboard();

  // MRR, ARR, paganti e ARPU li mostra già il riepilogo dell'hub Fatturato
  // sopra a questo tab (stessa regola di calcolo): qui non si ripetono. Anche
  // «Aggiorna» sta nell'intestazione dell'hub e ricarica pure questi dati.

  if (isLoading) return <div className="flex h-48 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  if (!data) return <NonLetto cosa="Gli abbonamenti" inCorso={isFetching} onRiprova={() => void refetch()} />;

  const piani = data.byPlan;
  const copertura = data.accessActiveCompanies > 0 ? Math.round((data.payingCount / data.accessActiveCompanies) * 100) : null;
  return (
    <>
      {isError && <NonLetto cosa="Gli abbonamenti" vecchi inCorso={isFetching} onRiprova={() => void refetch()} />}
      {/* Solo la copertura: aziende totali e MRR escluso sono nel riepilogo dell'hub. */}
      <NumeriPagina titolo="Chi paga" numeri={[
        { nome: "Aziende paganti", valore: data.payingCount, dettaglio: copertura == null ? undefined : `${copertura}% di chi ha accesso`, icona: Activity, spiega: "Accesso attivo e canone sopra zero, omaggi esclusi" },
        { nome: "Accesso senza pagare", valore: data.nonPayingActiveCompanies, spiega: "Attive su un piano a pagamento ma in omaggio o senza metodo di pagamento", to: "/admin/aziende" },
        { nome: "Piano gratuito", valore: data.freeActiveCompanies, spiega: "Attive su un piano a zero euro" },
      ]} />
      {piani.length === 0 ? (
        <Card><CardContent className="p-0"><StatoVuoto icona={TrendingUp} titolo="Nessun abbonamento pagante" /></CardContent></Card>
      ) : (
        <div className="grid items-start gap-3 xl:grid-cols-2">
          <Card><CardContent className="p-3">
            <h2 className="mb-2 text-sm font-semibold" title="Solo aziende paganti">Canoni al mese per piano</h2>
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={piani} margin={{ top: 5, right: 5, left: 5, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis dataKey="name" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }} />
                <YAxis tickFormatter={fmtCompact} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }} />
                <Tooltip
                  formatter={(value: number, name: string) => [
                    name === "count" ? value : fmt(value),
                    name === "count" ? "Aziende" : "Canoni al mese",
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
                  <TableHead className="text-right">Al mese</TableHead>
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
                    <TableCell className="text-right tabular-nums">{cifra(p.sharePct)}%</TableCell>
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
  const { data: snapshots = [], isLoading, isError, isFetching, refetch } = useMrrSnapshots();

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
        `Confronto aggiornato. Stripe ${fmt(result.mrr_stripe / 100)}, qui ${fmt(result.mrr_interno / 100)}, differenza ${fmt(Math.abs(disc))}`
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
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending} title="Rilegge i canoni da Stripe e li confronta con i piani assegnati qui">
          <RefreshCw className={syncMutation.isPending ? "animate-spin" : ""} />
          {syncMutation.isPending ? "Confronto in corso…" : "Confronta adesso"}
        </Button>
      } />

      {isError && <NonLetto cosa="Le rilevazioni" vecchi={snapshots.length > 0} inCorso={isFetching} onRiprova={() => void refetch()} />}
      {latest && (
        <NumeriPagina titolo="Stripe e piani" numeri={[
          { nome: "Canoni su Stripe", valore: fmt(latest.mrr_stripe_cents / 100), spiega: "Quello che Stripe addebita davvero ogni mese" },
          { nome: "Canoni dai piani", valore: fmt(latest.mrr_interno_cents / 100), spiega: "Quello che risulta dai piani assegnati qui, a prezzo di listino" },
          { nome: "Differenza", valore: fmt(discrepancyCents / 100), dettaglio: latest.mrr_stripe_cents > 0 ? `${cifra(discrepancyPct)}% di Stripe` : undefined, tono: discrepancyCents > 100 ? "critico" : undefined },
          { nome: "Aziende su Stripe", valore: latest.aziende_attive_stripe },
        ]} destra={<span className="text-xs text-muted-foreground">Rilevazione del {format(new Date(latest.data), "dd MMMM yyyy", { locale: it })}</span>} />
      )}

      {latest && (isAligned ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />Stripe e piani coincidono: differenza sotto 1 €</p>
      ) : (
        <Avviso>
          {latest.mrr_stripe_cents > latest.mrr_interno_cents
            ? "Stripe incassa più di quanto risulta dai piani: controlla se qualche azienda ha un piano più basso di quello che paga."
            : "Dai piani risulta più di quanto incassa Stripe: è normale se qualcuno paga con bonifico, altrimenti c'è un abbonamento non collegato."}
        </Avviso>
      ))}

      {perPiano.length > 0 && (
        <Card className="overflow-hidden"><CardContent className="p-0">
          <Table>
            <TableHeader><TableRow><TableHead>Piano su Stripe</TableHead><TableHead className="text-right">Al mese</TableHead></TableRow></TableHeader>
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
        <h2 className="border-b px-3 py-2 text-sm font-semibold">Ultime 30 rilevazioni</h2>
        {isLoading ? (
          <div className="space-y-2 p-3">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
        ) : isError && snapshots.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">Rilevazioni non disponibili.</p>
        ) : snapshots.length === 0 ? (
          <StatoVuoto icona={ArrowUpDown} titolo="Ancora nessuna rilevazione" testo="La prima arriva stanotte, oppure usa «Confronta adesso»." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="whitespace-nowrap">
                <TableHead>Data</TableHead>
                <TableHead className="text-right">Su Stripe</TableHead>
                <TableHead className="text-right">Dai piani</TableHead>
                <TableHead className="text-right">Differenza</TableHead>
                <TableHead className="text-right">Aziende su Stripe</TableHead>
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
                    <TableCell className={ok ? "text-emerald-700 dark:text-emerald-400" : "font-medium text-destructive"}>{ok ? "Coincide" : "Da controllare"}</TableCell>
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
  const { metrics, cacInputs, isLoading, isError, lettiRicavi, lettaSpesa, rileggi, salvaInputCac } = useSaasMetrics();
  // Senza paganti o senza spese inserite il numero non esiste: «—», non 0 €.
  const conRicavi = lettiRicavi && metrics.activeCompanies > 0;
  const conSpesa = lettaSpesa && metrics.cac > 0;
  const [formAnno, setFormAnno] = useState(new Date().getFullYear());
  const [formMese, setFormMese] = useState(new Date().getMonth() + 1);
  const [formSpesa, setFormSpesa] = useState("");
  const [formNuove, setFormNuove] = useState("");
  const [formNote, setFormNote] = useState("");

  const ltvCacRatio = conSpesa && conRicavi ? metrics.ltv / metrics.cac : 0;
  const ratioLabel =
    ltvCacRatio >= 3 ? "ottimo" :
    ltvCacRatio >= 1 ? "accettabile" :
    ltvCacRatio > 0 ? "critico: un cliente costa più di quanto rende" : "—";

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
      {isError && <NonLetto cosa="Alcuni dati" inCorso={isLoading} onRiprova={rileggi} />}
      <NumeriPagina titolo="Clienti" inAttesa={isLoading} numeri={[
        { nome: "Rende un cliente", valore: conRicavi ? fmt(metrics.ltv) : "—", spiega: `LTV: quanto incassi in media da un cliente finché resta. ${metrics.churnRate > 0 ? "Ricavo medio diviso abbandono" : "Nessun abbandono negli ultimi 30 giorni: si contano 24 mesi"}` },
        { nome: "Costa un cliente", valore: conSpesa ? fmt(metrics.cac) : "—", spiega: conRicavi && !conSpesa ? "CAC: inserisci qui sotto la spesa di marketing dei mesi" : "CAC: quanto spendi in marketing per portarne uno nuovo: media degli ultimi 3 mesi" },
        { nome: "Rende / costa", valore: ltvCacRatio > 0 ? `${cifra(ltvCacRatio)} volte` : "—", spiega: "LTV diviso CAC: da 3 in su è sano", tono: ltvCacRatio >= 3 || ltvCacRatio <= 0 ? undefined : ltvCacRatio >= 1 ? "attenzione" : "critico" },
        { nome: "Si ripaga in", valore: conSpesa && metrics.paybackPeriod > 0 ? `${cifra(metrics.paybackPeriod)} mesi` : "—", spiega: "Mesi per recuperare quanto speso per portarlo" },
        { nome: "Ricavo medio", valore: conRicavi ? fmt(metrics.arpu) : "—", spiega: "Al mese per azienda pagante, a prezzi di listino" },
        { nome: "Abbandono", valore: conRicavi ? `${cifra(metrics.churnRate)}%` : "—", spiega: "Aziende che hanno annullato negli ultimi 30 giorni", tono: metrics.churnRate > 5 ? "critico" : undefined },
        { nome: "Aziende paganti", valore: lettiRicavi ? metrics.activeCompanies.toLocaleString("it-IT") : "—", spiega: "Con accesso attivo e canone sopra zero, comunque paghino" },
      ]} />
      <p className="text-xs text-muted-foreground">
        Se un cliente rende almeno 3 volte quanto costa portarlo, il marketing è sano{ltvCacRatio > 0 && <>: adesso è <b className="font-medium text-foreground">{ratioLabel}</b></>}.
        Chi rende di più e il costo dell’AI di ogni azienda sono in <Link to="/admin/consumi" className="font-medium text-foreground underline underline-offset-2">Consumi per azienda</Link>.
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
        <h2 className="border-b px-3 py-2 text-sm font-semibold">Spesa per cliente, ultimi 12 mesi inseriti</h2>
        {isLoading ? (
          <div className="space-y-2 p-3">{[1,2,3].map(i => <Skeleton key={i} className="h-8 w-full" />)}</div>
        ) : !lettaSpesa ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">Spese non disponibili.</p>
        ) : cacInputs.length === 0 ? (
          <StatoVuoto icona={BarChart3} titolo="Nessuna spesa inserita" testo="Inserisci qui sopra quanto hai speso in marketing e quante aziende nuove sono arrivate nel mese." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="whitespace-nowrap">
                <TableHead>Periodo</TableHead>
                <TableHead className="text-right">Spesa marketing</TableHead>
                <TableHead className="text-right">Nuove aziende</TableHead>
                <TableHead className="text-right">Costo per cliente</TableHead>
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
  { value: "reconciliation", label: "Confronto con Stripe" },
  { value: "ltv-cac", label: "Quanto rende un cliente" },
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
