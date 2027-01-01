import { ReportRete } from "@/components/portali/ReportRete";
import { costoRete, giornoRoma } from "@/lib/reteReport";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import type { ResellerPlan } from "@/hooks/useResellerPlans";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Clock3, ChevronRight } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { CreateRivenditoreDialog } from "@/components/produttore/CreateRivenditoreDialog";
import { ResellerDetailSheet } from "@/components/produttore/ResellerDetailSheet";
import { companyStatusLabelIt } from "@/lib/companyStatusLabel";
import { formatEuro } from "@/lib/formatEuro";
import { useResellerPlans } from "@/hooks/useResellerPlans";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Users, Plus, Building2, AlertCircle, RefreshCw, Factory, CreditCard, CheckCircle2,
  MoreVertical, Package, Search, Ban, Play, Eye,
} from "lucide-react";

type BillingMode = "fabbrica_paga" | "reseller_paga";
type StatusFilter = "due" | "expired" | "all" | "active" | "suspended" | "trial";
type BillingFilter = "all" | "comped" | "paid";

interface Rivenditore {
  id: string;
  name: string;
  status: string | null;
  billing_comped: boolean | null;
  created_at: string;
  trial_ends_at: string | null;
  subscription_plan_id: string | null;
  plan_name: string | null;
  plan_price: number;
}

/**
 * Dashboard del PRODUTTORE — console di gestione dei propri rivenditori.
 * KPI + ricerca/filtri + righe con piano/€/chi-paga/stato + azioni (chi paga,
 * cambia piano, sospendi/riattiva). Tutte le mutation invalidano sia l'elenco
 * sia la Fatturazione (che dipende da piano + chi paga).
 */
export default function ProduttoreDashboard() {
  const { profile, effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id ?? profile?.company_id ?? null;
  const qc = useQueryClient();
  const { data: plans = [] } = useResellerPlans();
  const [plan, setPlanFilter] = useState("");
  const [filtriAperti, setFiltriAperti] = useState(false);
  const [ordine, setOrdine] = useState("recenti");
  const [change, setChange] = useState<{ r: Rivenditore; nuovo: ResellerPlan | boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const [createKey, setCreateKey] = useState(0);
  const openCreate = () => { setCreateKey((k) => k + 1); setOpen(true); };
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [billingFilter, setBillingFilter] = useState<BillingFilter>("all");
  const [suspendTarget, setSuspendTarget] = useState<Rivenditore | null>(null);
  const [detailTarget, setDetailTarget] = useState<{ id: string; name: string } | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["produttore-rivenditori", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      // parent_company_id / billing_comped / reseller_billing_mode non nei tipi generati.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = supabase as any;
      const [rivsRes, compRes] = await Promise.all([
        leggiTutteLeRighe<Record<string, unknown>>((start, end, options) => sb.from("companies")
          .select("id, name, status, billing_comped, created_at, trial_ends_at, subscription_plan_id, subscription_plans:subscription_plan_id(name, price_monthly)", options)
          .eq("parent_company_id", companyId)
          .order("created_at", { ascending: false }).order("id").range(start, end)),
        sb.from("companies").select("reseller_billing_mode, reseller_wholesale_pct").eq("id", companyId).maybeSingle(),
      ]);

      if (compRes.error) throw new Error(compRes.error.message);
      return {
        rivenditori: rivsRes.map((r) => ({
          id: r.id as string,
          name: r.name as string,
          status: (r.status as string | null) ?? null,
          billing_comped: (r.billing_comped as boolean | null) ?? null,
          created_at: r.created_at as string,
          trial_ends_at: r.trial_ends_at as string | null,
          subscription_plan_id: (r.subscription_plan_id as string | null) ?? null,
          plan_name: (r.subscription_plans as { name?: string } | null)?.name ?? null,
          plan_price: Number((r.subscription_plans as { price_monthly?: number } | null)?.price_monthly ?? 0),
        })) as Rivenditore[],
        mode: (compRes.data?.reseller_billing_mode ?? "fabbrica_paga") as BillingMode,
        wholesalePct: Math.min(100, Math.max(0, Number(compRes.data?.reseller_wholesale_pct ?? 0))),
      };
    },
  });

  // Piano e chi-paga influiscono sulla Fatturazione → invalido entrambe le query.
  // NB: la pagina Fatturazione usa la query "produttore-billing" (non "…fatturazione").
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["produttore-rivenditori", companyId] });
    qc.invalidateQueries({ queryKey: ["produttore-billing", companyId] });
  };

  const setBilling = useMutation({
    mutationFn: async ({ id, comped }: { id: string; comped: boolean }) => {
      const { data: res, error } = await supabase.functions.invoke("set-reseller-billing", {
        body: { reseller_id: id, billing_comped: comped },
      });
      if (error) throw new Error(error.message ?? "Aggiornamento fallito");
      const r = res as { success?: boolean; error?: string } | null;
      if (r && r.success === false) throw new Error(r.error ?? "Aggiornamento fallito");
    },
    onSuccess: () => {
      toast.success("Aggiornato", { description: "Modello di pagamento del rivenditore aggiornato." });
      invalidate();
    },
    onError: (e) => toast.error("Aggiornamento fallito", { description: (e as Error).message }),
  });

  const setPlan = useMutation({
    mutationFn: async ({ id, planId }: { id: string; planId: string }) => {
      const { data: res, error } = await supabase.functions.invoke("set-reseller-plan", {
        body: { reseller_id: id, subscription_plan_id: planId },
      });
      if (error) throw new Error(error.message ?? "Aggiornamento fallito");
      const r = res as { success?: boolean; error?: string } | null;
      if (r && r.success === false) throw new Error(r.error ?? "Aggiornamento fallito");
    },
    onSuccess: () => {
      toast.success("Piano aggiornato", { description: "Il piano del rivenditore è stato cambiato." });
      invalidate();
    },
    onError: (e) => toast.error("Aggiornamento fallito", { description: (e as Error).message }),
  });

  const setStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "active" | "suspended" }) => {
      const { data: res, error } = await supabase.functions.invoke("set-reseller-status", {
        body: { reseller_id: id, status },
      });
      if (error) throw new Error(error.message ?? "Operazione fallita");
      const r = res as { success?: boolean; error?: string } | null;
      if (r && r.success === false) throw new Error(r.error ?? "Operazione fallita");
    },
    onSuccess: (_d, vars) => {
      toast.success(vars.status === "suspended" ? "Rivenditore sospeso" : "Rivenditore riattivato");
      invalidate();
    },
    onError: (e) => toast.error("Operazione fallita", { description: (e as Error).message }),
  });

  const rivenditori = data?.rivenditori ?? [];
  const mode = data?.mode ?? "fabbrica_paga";
  const wholesalePct = data?.wholesalePct ?? 0;
  const attivi = rivenditori.filter((r) => r.status === "active").length;
  const comped = rivenditori.filter((r) => r.billing_comped).length;
  const paganti = rivenditori.length - comped;
  const costo = (r: Rivenditore, prezzo = r.plan_price, aCarico = r.billing_comped) =>
    r.status === "active" && aCarico ? costoRete(prezzo, wholesalePct) : 0;
  const totale = (righe: Rivenditore[]) => righe.reduce((sum, r) => sum + Math.round(costo(r) * 100), 0) / 100;
  const youPayMonthly = totale(rivenditori);
  const inProva = (r: Rivenditore) => r.status === "trial" || r.status === "trialing";
  const prove = rivenditori.filter(inProva);
  const [oggi] = useState(Date.now);
  const giorni = (r: Rivenditore) => r.trial_ends_at ? Math.ceil((Date.parse(r.trial_ends_at) - oggi) / 86400000) : null;
  const scadenza = (r: Rivenditore) => {
    const restano = giorni(r);
    if (!inProva(r) || restano === null) return null;
    if (restano <= 0) return "expired";
    if (restano <= 7) return "due";
    return null;
  };
  const urgenti = prove.filter(r => scadenza(r) === "due").length;
  const scadute = prove.filter(r => scadenza(r) === "expired").length;
  const nuovi = rivenditori.filter(r => Date.parse(r.created_at) >= oggi - 30 * 86400000).length;
  const prima = rivenditori.filter(r => Date.parse(r.created_at) >= oggi - 60 * 86400000 && Date.parse(r.created_at) < oggi - 30 * 86400000).length;
  const dopo = change ? costo(change.r, typeof change.nuovo === "boolean" ? change.r.plan_price : change.nuovo.price_monthly,
    typeof change.nuovo === "boolean" ? change.nuovo : change.r.billing_comped) : 0;
  const chiaveVista = "rete-vista-" + companyId + "-" + profile?.id;

  const ql = q.trim().toLowerCase();
  const filtered = rivenditori.filter((r) => {
    if ((statusFilter === "due" || statusFilter === "expired") && scadenza(r) !== statusFilter) return false;
    if (plan && r.subscription_plan_id !== plan) return false;
    if (statusFilter === "trial" && !inProva(r)) return false;
    if (ql && !r.name.toLowerCase().includes(ql)) return false;
    if (statusFilter === "active" && r.status !== "active") return false;
    if (statusFilter === "suspended" && r.status !== "suspended") return false;
    if (billingFilter === "comped" && !r.billing_comped) return false;
    if (billingFilter === "paid" && r.billing_comped) return false;
    return true;
  });

  if (ordine === "nome") filtered.sort((a,b) => a.name.localeCompare(b.name, "it"));
  if (ordine === "costo") filtered.sort((a,b) => costo(b) - costo(a));
  if (ordine === "scadenza") filtered.sort((a,b) => (inProva(a) ? giorni(a) ?? Infinity : Infinity) - (inProva(b) ? giorni(b) ?? Infinity : Infinity));
  const pendingFor = (id: string) =>
    (setBilling.isPending && setBilling.variables?.id === id) ||
    (setPlan.isPending && setPlan.variables?.id === id) ||
    (setStatus.isPending && setStatus.variables?.id === id);

  const nFiltri = [plan, statusFilter !== "all", billingFilter !== "all", ordine !== "recenti"].filter(Boolean).length;
  const resetFilters = () => { setQ(""); setPlanFilter(""); setOrdine("recenti"); setStatusFilter("all"); setBillingFilter("all"); };

  function mostra(stato: StatusFilter, pagamento: BillingFilter = "all") {
    resetFilters();
    setStatusFilter(stato);
    setBillingFilter(pagamento);
    if (["trial", "due", "expired"].includes(stato)) setOrdine("scadenza");
  }

  return (
    <div className="mx-auto max-w-6xl p-3 sm:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-blue-900 p-5 text-white sm:p-7">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Users className="h-6 w-6" /> I tuoi rivenditori
          </h1>
          <p className="mt-2 text-sm text-slate-300">
            {data ? `${nuovi} nuovi negli ultimi 30 giorni · ${prima} nei 30 precedenti · ${prove.length} in prova` : "Gestisci la rete commerciale"}
          </p>
        </div>
        <Button className="gap-1.5 bg-white text-slate-950 hover:bg-slate-100" onClick={openCreate}>
          <Plus className="h-4 w-4" /> Crea rivenditore
        </Button>
      </div>

      {/* KPI */}
      <div className="mb-4 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <StatCard icon={<Building2 className="h-5 w-5" />} value={rivenditori.length} label="Rivenditori" tone="default" loading={isLoading}
          selected={!ql && !plan && statusFilter === "all" && billingFilter === "all"} onClick={() => mostra("all", "all")} />
        <StatCard icon={<CheckCircle2 className="h-5 w-5" />} value={attivi} label="Attivi" tone="emerald" loading={isLoading}
          selected={!ql && !plan && statusFilter === "active" && billingFilter === "all"} onClick={() => mostra("active", "all")} />
        <StatCard icon={<Factory className="h-5 w-5" />} value={comped} label="Paghi tu" sub={`~${formatEuro(youPayMonthly)}/mese`} tone="amber" loading={isLoading}
          selected={!ql && !plan && statusFilter === "all" && billingFilter === "comped"} onClick={() => mostra("all", "comped")} />
        <StatCard icon={<CreditCard className="h-5 w-5" />} value={paganti} label="Pagano loro" tone="blue" loading={isLoading}
          selected={!ql && !plan && statusFilter === "all" && billingFilter === "paid"} onClick={() => mostra("all", "paid")} />
      </div>

      {prove.length > 0 && (
        <section aria-label="Scadenze delle prove" className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-3 text-sm">
          <div className="mr-auto flex items-center gap-2 font-semibold">
            <Clock3 className="size-4 text-primary" /> In prova · {prove.length}
          </div>
          {urgenti > 0 && <Button variant="outline" aria-pressed={statusFilter === "due"} onClick={() => mostra("due")}
            className="border-amber-300 bg-amber-50 text-amber-900 aria-pressed:ring-2 aria-pressed:ring-amber-500">
            Entro 7 giorni · {urgenti}
          </Button>}
          {scadute > 0 && <Button variant="outline" aria-pressed={statusFilter === "expired"} onClick={() => mostra("expired")}
            className="border-rose-200 bg-rose-50 text-rose-900 aria-pressed:ring-2 aria-pressed:ring-rose-500">
            Scadute · {scadute}
          </Button>}
          <Button variant="ghost" className="text-primary" onClick={() => mostra("trial")}>Vedi prove <ChevronRight className="ml-1 size-4" /></Button>
        </section>
      )}

      {/* Elenco */}
      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}
        </div>
      ) : isError ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-8 text-center">
          <AlertCircle className="mx-auto mb-3 h-8 w-8 text-destructive opacity-70" />
          <p className="font-medium">Errore nel caricamento dei rivenditori</p>
          <p className="mx-auto mb-4 mt-1 max-w-sm text-sm text-muted-foreground">
            Riprova tra poco. Se il problema persiste, contatta il supporto.
          </p>
          <Button variant="outline" className="gap-1.5" onClick={() => refetch()}>
            <RefreshCw className="h-4 w-4" /> Riprova
          </Button>
        </div>
      ) : rivenditori.length === 0 ? (
        <div className="rounded-xl border border-dashed p-12 text-center">
          <Building2 className="mx-auto mb-3 h-10 w-10 text-muted-foreground opacity-40" />
          <p className="font-medium">Nessun rivenditore ancora</p>
          <p className="mx-auto mb-4 mt-1 max-w-sm text-sm text-muted-foreground">
            Crea il primo rivenditore: avrà la sua area dedicata, con il tuo logo e dominio.
          </p>
          <Button className="gap-1.5" onClick={openCreate}>
            <Plus className="h-4 w-4" /> Crea il primo rivenditore
          </Button>
        </div>
      ) : (
        <>
          <div className="mb-3 rounded-2xl border bg-card p-3 shadow-sm">
            <div className="flex flex-wrap items-center gap-1 sm:gap-2">
              <div className="relative w-full sm:flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cerca rivenditore" placeholder="Cerca rivenditore…" className="pl-9" />
              </div>
              <Button variant="outline" className="px-2 lg:hidden" aria-controls="filtri-rete" aria-expanded={filtriAperti}
                onClick={() => setFiltriAperti(v => !v)}>
                Filtri{nFiltri > 0 ? " · " + nFiltri : ""}
              </Button>
              <Button variant="ghost" className="px-2" onClick={resetFilters}>Azzera</Button>
              <ReportRete titolo="Rete rivenditori" sintesi={`${filtered.length} di ${rivenditori.length} rivenditori · Costo mensile stimato a tuo carico ${formatEuro(totale(filtered))} · Nuovi nella rete negli ultimi 30 giorni: ${nuovi} (precedenti: ${prima})`}
                righe={filtered.map(r => ({ Rivenditore: r.name, Stato: companyStatusLabelIt(r.status), Piano: r.plan_name || "—", Creato: giornoRoma(r.created_at),
                  "Fine prova": inProva(r) && r.trial_ends_at ? giornoRoma(r.trial_ends_at) : "—", Paga: r.billing_comped ? "Produttore" : "Rivenditore", "Costo tuo €/mese": costo(r).toFixed(2) }))} />
            </div>
            <div id="filtri-rete" className={cn("mt-3 space-y-3 border-t pt-3 lg:block", !filtriAperti && "hidden")}>
              <div className="flex flex-wrap items-center gap-2">
                <select className="h-10 max-w-full rounded-lg border bg-card px-2 text-sm" aria-label="Filtra per piano" value={plan} onChange={e => setPlanFilter(e.target.value)}>
                  <option value="">Tutti i piani</option>
                  {plans.map(p => <option key={p.id} value={p.id}>{p.name} ({rivenditori.filter(r => r.subscription_plan_id === p.id).length})</option>)}
                </select>
                <select className="h-10 max-w-full rounded-lg border bg-card px-2 text-sm" aria-label="Ordina rivenditori" value={ordine} onChange={e => setOrdine(e.target.value)}>
                  <option value="recenti">Più recenti</option><option value="nome">Nome A–Z</option><option value="costo">Costo più alto</option><option value="scadenza">Fine prova</option>
                </select>
                <Button variant="ghost" onClick={() => {
                  try { localStorage.setItem(chiaveVista, JSON.stringify({plan, ordine, statusFilter, billingFilter})); toast.success("Vista salvata su questo dispositivo"); }
                  catch { toast.error("Salvataggio non disponibile"); }
                }}>Salva vista</Button>
                <Button variant="ghost" onClick={() => {
                  try {
                    const v = JSON.parse(localStorage.getItem(chiaveVista) || "null");
                    if (!v) return toast.info("Salva prima una vista su questo dispositivo");
                    setQ(""); setPlanFilter(v.plan); setOrdine(v.ordine); setStatusFilter(v.statusFilter); setBillingFilter(v.billingFilter);
                  } catch { toast.error("Vista non disponibile"); }
                }}>Richiama vista</Button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <FilterChips<StatusFilter>
                  value={statusFilter}
                  onChange={setStatusFilter}
                  options={[{ v: "all", label: "Tutti" }, { v: "active", label: "Attivi" }, { v: "suspended", label: "Sospesi" }, { v: "trial", label: "In prova" }]}
                />
                <FilterChips<BillingFilter>
                  value={billingFilter}
                  onChange={setBillingFilter}
                  options={[{ v: "all", label: "Tutti" }, { v: "comped", label: "Paghi tu", Icon: Factory }, { v: "paid", label: "Pagano loro", Icon: CreditCard }]}
                />
              </div>
            </div>
          </div>
          {(statusFilter === "due" || statusFilter === "expired") && (
            <Button className="mb-3" variant="secondary" onClick={() => setStatusFilter("trial")}>
              {statusFilter === "due" ? "Scadenza entro 7 giorni" : "Prove scadute"} · Rimuovi ×
            </Button>
          )}
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed p-10 text-center">
              <Search className="mx-auto mb-3 h-8 w-8 text-muted-foreground opacity-40" />
              <p className="font-medium">Nessun rivenditore corrisponde ai filtri</p>
              <Button variant="ghost" size="sm" className="mt-3" onClick={resetFilters}>Azzera filtri</Button>
            </div>
          ) : (
            <>
              <div aria-live="polite" className="mb-3 text-sm text-muted-foreground">
                {filtered.length} di {rivenditori.length} rivenditori · A tuo carico {formatEuro(totale(filtered))}/mese stimati
              </div>
              <ul className="space-y-2">
                {filtered.map((r) => (
                  <li key={r.id} className="rounded-2xl border bg-card p-3 transition-shadow hover:shadow-md focus-within:ring-2 focus-within:ring-primary sm:p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted">
                          <Building2 className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => setDetailTarget({ id: r.id, name: r.name })}
                            className="block max-w-full truncate text-left font-medium hover:underline"
                          >
                            {r.name}
                          </button>
                          <div className="text-xs text-muted-foreground">
                            Creato il {new Date(r.created_at).toLocaleDateString("it-IT")}
                          </div>
                        </div>
                      </div>
                      <Button variant="outline" className="ml-auto hidden sm:inline-flex" onClick={() => setDetailTarget({id:r.id,name:r.name})}>Dettagli</Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0" disabled={pendingFor(r.id)} title="Gestisci rivenditore" aria-label="Azioni rivenditore">
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                          <DropdownMenuItem onClick={() => setDetailTarget({ id: r.id, name: r.name })}>
                            <Eye className="mr-2 h-4 w-4" /> Dettagli
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuLabel>Chi paga l&apos;abbonamento</DropdownMenuLabel>
                          <DropdownMenuItem disabled={!!r.billing_comped} onClick={() => setChange({ r, nuovo: true })}>
                            <Factory className="mr-2 h-4 w-4" /> Paghi tu
                          </DropdownMenuItem>
                          <DropdownMenuItem disabled={!r.billing_comped} onClick={() => setChange({ r, nuovo: false })}>
                            <CreditCard className="mr-2 h-4 w-4" /> Paga il rivenditore
                          </DropdownMenuItem>
                          {plans.length > 0 && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuLabel>Piano</DropdownMenuLabel>
                              {plans.map((p) => (
                                <DropdownMenuItem
                                  key={p.id}
                                  disabled={r.subscription_plan_id === p.id}
                                  onClick={() => setChange({ r, nuovo: p })}
                                >
                                  <Package className="mr-2 h-4 w-4" /> {p.name}
                                  <span className="ml-auto pl-3 text-xs text-muted-foreground">{formatEuro(p.price_monthly)}</span>
                                </DropdownMenuItem>
                              ))}
                            </>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuLabel>Stato</DropdownMenuLabel>
                          {r.status === "suspended" ? (
                            <DropdownMenuItem onClick={() => setStatus.mutate({ id: r.id, status: "active" })}>
                              <Play className="mr-2 h-4 w-4" /> Riattiva
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setSuspendTarget(r)}>
                              <Ban className="mr-2 h-4 w-4" /> Sospendi
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-1.5 sm:pl-[52px]">
                      {inProva(r) && r.trial_ends_at && <Badge variant="outline" className={cn(scadenza(r) === "expired" && "bg-rose-50 text-rose-900", scadenza(r) === "due" && "bg-amber-50 text-amber-900")}>
                        {new Date(r.trial_ends_at).toLocaleDateString("it-IT", {timeZone:"Europe/Rome"})} · {(giorni(r) ?? 0) > 0 ? giorni(r) + " gg residui" : "Scaduta"}</Badge>}
                      <Badge variant={r.status === "active" ? "default" : r.status === "suspended" ? "destructive" : "secondary"}>
                        {companyStatusLabelIt(r.status)}
                      </Badge>
                      {r.plan_name && (
                        <Badge variant="outline" className="gap-1">
                          <Package className="h-3.5 w-3.5" /> {r.plan_name}
                          {r.plan_price > 0 && <span className="text-muted-foreground">· {formatEuro(r.plan_price)}/mese</span>}
                        </Badge>
                      )}
                      {r.billing_comped ? (
                        <Badge variant="outline" className="gap-1 border-amber-200 text-amber-700">
                          <Factory className="h-3.5 w-3.5" /> Paghi tu
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="gap-1 border-blue-200 text-blue-700">
                          <CreditCard className="h-3.5 w-3.5" /> Paga il rivenditore
                        </Badge>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      <CreateRivenditoreDialog
        key={createKey}
        open={open}
        onOpenChange={setOpen}
        companyId={companyId}
        defaultComped={mode === "fabbrica_paga"}
      />

      <AlertDialog open={!!change} onOpenChange={v => {if (!v) setChange(null);}}>
        {change && <AlertDialogContent className="max-w-[min(92vw,30rem)]">
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">{change.r.name} · {typeof change.nuovo === "boolean" ? (change.nuovo ? "Paghi tu" : "Paga il rivenditore") : change.nuovo.name}</AlertDialogTitle>
            <AlertDialogDescription>
              Costo mensile stimato a tuo carico per il rivenditore: {formatEuro(costo(change.r))} → {formatEuro(dopo)}.
              {" "}Totale rete: {formatEuro(youPayMonthly)} → {formatEuro(youPayMonthly - costo(change.r) + dopo)} al mese.
              {" "}Stima sui soli attivi, esclusi conguagli.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction onClick={() => typeof change.nuovo === "boolean"
              ? setBilling.mutate({id:change.r.id, comped:change.nuovo})
              : setPlan.mutate({id:change.r.id, planId:change.nuovo.id})}>Conferma modifica</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>}
      </AlertDialog>

      <AlertDialog open={!!suspendTarget} onOpenChange={(o) => { if (!o) setSuspendTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sospendere {suspendTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              L&apos;area del rivenditore verrà bloccata e potrà rientrare solo dopo la riattivazione.
              Nessun dato viene eliminato: puoi riattivarlo quando vuoi.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (suspendTarget) setStatus.mutate({ id: suspendTarget.id, status: "suspended" });
                setSuspendTarget(null);
              }}
            >
              Sospendi
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ResellerDetailSheet
        target={detailTarget}
        onOpenChange={(o) => { if (!o) setDetailTarget(null); }}
        onMutated={invalidate}
      />
    </div>
  );
}

function FilterChips<T extends string>({
  value, onChange, options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { v: T; label: string; Icon?: typeof Factory }[];
}) {
  return (
    <div className="inline-flex flex-wrap rounded-lg border bg-muted/40 p-0.5">
      {options.map(({ v, label, Icon }) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          aria-pressed={value === v}
          className={cn(
            "inline-flex items-center gap-1 rounded-md px-2 py-2 text-xs font-medium transition-colors",
            value === v ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {Icon && <Icon className="h-3.5 w-3.5" />}
          {label}
        </button>
      ))}
    </div>
  );
}

function StatCard({
  icon, value, label, sub, tone, loading, selected, onClick,
}: {
  icon: React.ReactNode;
  value: number;
  label: string;
  sub?: string;
  tone: "default" | "emerald" | "amber" | "blue";
  loading?: boolean;
  selected: boolean;
  onClick: () => void;
}) {
  const toneCls =
    tone === "emerald" ? "bg-emerald-100 text-emerald-700"
      : tone === "amber" ? "bg-amber-100 text-amber-700"
        : tone === "blue" ? "bg-blue-100 text-blue-700"
          : "bg-muted";
  return (
    <button type="button" onClick={onClick} disabled={loading} aria-pressed={selected}
      className="flex min-w-0 flex-wrap items-center gap-2 rounded-2xl border bg-card p-3 text-left shadow-sm transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary aria-pressed:border-primary aria-pressed:bg-primary/5 sm:p-4">
      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", toneCls)}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-xs font-medium text-muted-foreground">{label}</span>
        {loading ? <Skeleton className="h-7 w-10" /> : <span className="block text-2xl font-bold tabular-nums">{value}</span>}
      </span>
      {sub && !loading && <span className="basis-full break-words text-xs font-medium text-muted-foreground">{sub}</span>}
    </button>
  );
}
