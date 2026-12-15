import { BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { useState, useRef, useEffect, useCallback, lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CategorieCassaConfig } from "@/components/controllo-gestione/CategorieCassaConfig";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Landmark, LayoutDashboard, CreditCard, ArrowLeftRight, RefreshCw, Loader2, TrendingUp, Settings, Receipt, ChevronDown } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { BANKING_QUERY_KEYS } from "@/lib/banking/queryKeys";
import { sincronizzaBancheAzienda } from "@/lib/banking/sincronizzazione";
import { useQueryClient } from "@tanstack/react-query";
import { useDistyraReturn } from "@/hooks/useDistyraReturn";
import { toast } from "sonner";
import TreasuryOverview from "@/components/tesoreria/TreasuryOverview";
import BankAccountsList from "@/components/tesoreria/BankAccountsList";
import TransactionsFeed from "@/components/tesoreria/TransactionsFeed";
import BankConnectionsCard from "@/components/integrations/BankConnectionsCard";

import { usePermissions } from "@/hooks/usePermissions";
// Un solo previsionale (01/11/2026): la scheda Previsioni mostra lo stesso calcolo della pagina
// Previsionale, con fatture, RiBa, F24, stipendi e garanzie. Prima leggeva get_cash_flow_forecast,
// che vedeva solo banca e scadenzario: due numeri diversi per la stessa domanda.
const PrevisionaleCompleto = lazy(() => import("@/pages/azienda/CashFlowForecast"));
import BankAlertRules from "@/components/tesoreria/BankAlertRules";
import CategorizationRules from "@/components/tesoreria/CategorizationRules";
import { RiferimentiVerificati } from "@/components/tesoreria/RiferimentiVerificati";
import ExpenseReports from "@/components/tesoreria/ExpenseReports";
import { ManualTreasuryPanel } from "@/components/tesoreria/ManualTreasuryPanel";
import { useManualTreasury } from "@/hooks/useManualTreasury";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";

import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// Il collegamento e il recupero delle banche devono restare disponibili anche sul telefono.

const TREASURY_TABS = new Set([
  "overview",
  "conti",
  "transazioni",
  "connessioni",
  "riconciliazione",
  "previsioni",
  "note-spese",
  "impostazioni",
]);

function getSafeTab(searchParams: URLSearchParams) {
  const requested = searchParams.get("tab");
  if (requested === "riconciliazione") return "transazioni";
  return requested==="connessioni"?"conti":requested && TREASURY_TABS.has(requested) ? requested : "overview";
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "Errore sconosciuto";
}

export default function Tesoreria() {
  const { effectiveCompany } = useAuth();
  return <TesoreriaAzienda key={effectiveCompany?.id} />;
}

function TesoreriaAzienda() {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const queryClient = useQueryClient();
  const permessi = usePermissions();

  const [searchParams, setSearchParams] = useSearchParams();

  const [syncing, setSyncing] = useState(false);
  const [activeTab, setActiveTab] = useState(() => permessi.canViewBankBalances ? getSafeTab(searchParams) : "transazioni");
  const [refreshKey, setRefreshKey] = useState(0);
  // I salvataggi invalidano già il registro. Cambiare anche la chiave avvia una seconda lettura.
  const [connectionVersion, setConnectionVersion] = useState(0);
  const { isScopriPlan } = useSubscriptionLimits();
  const lastCheck = useRef(0);
  const [checkFailed, setCheckFailed] = useState(false);
  const [hasConnections, setHasConnections] = useState<boolean | null>(null);
  // Tesoreria manuale: conti/casse creati a mano (senza Open Banking).
  // Permettono di usare la tesoreria anche senza collegare la banca.
  const { accounts: manualAccounts, isLoading: manualLoading, accountsError, refetchAccounts } = useManualTreasury();
  const hasManualAccounts = manualAccounts.length > 0;

  const handleTabChange = useCallback((value: string) => {
    if(value==="connessioni")value="conti";
    if (!TREASURY_TABS.has(value)) return;
    setActiveTab(value);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("apertiAl");
      if (value === "overview") next.delete("tab");
      else next.set("tab", value);
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const checkConnections = useCallback(async () => {
    if (!effectiveCompany?.id) {
      setHasConnections(false);
      return;
    }

    const sequence = ++lastCheck.current;
    try {
      const { count, error } = await supabase
        .from("bank_connections")
        .select("id", { count: "exact", head: true })
        .eq("company_id", effectiveCompany.id)
        .eq("provider_slug", "distyra")
        .neq("status", "disconnected");
      if (sequence !== lastCheck.current) return;
      if (error || count == null) throw new Error();
      setCheckFailed(false);
      setHasConnections(count > 0);
    } catch {
      if (sequence === lastCheck.current) setCheckFailed(true);
    }
  }, [effectiveCompany?.id]);

  const handleConnectionChanged = useCallback(async () => {
    await checkConnections();
    setConnectionVersion(value => value + 1);
    setRefreshKey((value) => value + 1);
  }, [checkConnections]);
  // Al ritorno dalla banca finalizza soltanto il collegamento Distyra.
  const distyraFinalizing = useDistyraReturn(effectiveCompany?.id, handleConnectionChanged, permessi.canEditSettingsIntegrations && permessi.canViewBankBalances);

  useEffect(() => {
    if (effectiveCompany?.id && !isScopriPlan) void checkConnections();
    return () => { lastCheck.current++; };
  }, [effectiveCompany?.id, checkConnections, isScopriPlan]);

  useEffect(() => {
    const safeTab = getSafeTab(searchParams);
    setActiveTab((current) => (current === safeTab ? current : safeTab));
  }, [searchParams]);

  useEffect(() => {
    const refresh = () => setRefreshKey(value => value + 1);
    window.addEventListener("eic-financial-refresh", refresh);
    return () => window.removeEventListener("eic-financial-refresh", refresh);
  }, []);

  async function handleSync() {
    if (!effectiveCompany?.id) {
      toast.error(tr("Azienda non disponibile"));
      return;
    }

    setSyncing(true);
    try {
      const esito = await sincronizzaBancheAzienda(effectiveCompany.id, permessi.canEditSettingsIntegrations && permessi.canViewBankBalances);
      BANKING_QUERY_KEYS.forEach(key => queryClient.invalidateQueries({ queryKey: [key] }));
      const dettagli = [...esito.avvisi, ...esito.errori].join(" · ");
      if (!esito.totale) {
        toast.info(tr("Collega prima una banca dalla scheda Connessioni."));
        handleTabChange("connessioni");
      } else if (esito.aggiornate === esito.totale) toast.success(tr("Sincronizzati {movimenti} movimenti da {aggiornate} collegamenti", { movimenti: String(esito.movimenti ?? ""), aggiornate: String(esito.aggiornate ?? "") }));
      else if (esito.aggiornate > 0) toast.warning(tr("Aggiornati {aggiornate} collegamenti su {totale}", { aggiornate: String(esito.aggiornate ?? ""), totale: String(esito.totale ?? "") }), { description: dettagli });
      else if (esito.avvisi.length) toast.info(tr("Collegamenti verificati; movimenti in attesa"), { description: dettagli });
      else toast.error(tr("Aggiornamento bancario non completato"), { description: dettagli });
      await handleConnectionChanged();
    } catch (e: unknown) {
      toast.error(tr("Errore: {errore}", { errore: tr(getErrorMessage(e)) }));
    } finally {
      setSyncing(false);
    }
  }

  if (isScopriPlan) return <UpgradeScopriWall type="banca_psd2" inline />;

  // 2026-05-27 (UX audit): se manca effectiveCompany?.id, prima si vedeva
  // uno spinner finto da 2 secondi (setTimeout) → poi se ne andava sull'empty
  // state con companyId="" → 8 query Supabase fallivano silenziosamente.
  // Gate esplicito: niente company, niente render.
  if (!effectiveCompany?.id) {
    return (
      <div className="flex items-center justify-center h-64 text-sm text-muted-foreground">
        {tr("Seleziona un'azienda per visualizzare la tesoreria.")}
      </div>
    );
  }

  if (checkFailed || (accountsError && !hasConnections)) {
    return <div role="alert" className="space-y-3 rounded-xl border p-5">
      <p>{checkFailed ? tr("Impossibile verificare le connessioni bancarie") : tr("Impossibile caricare i conti manuali.")}</p>
      <Button variant="outline" onClick={() => {
        if (checkFailed) void checkConnections();
        if (accountsError) void refetchAccounts();
      }}>{tr("Riprova")}</Button>
    </div>;
  }

  if (hasConnections === null || manualLoading || distyraFinalizing) {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-border bg-card px-4 py-5 shadow-sm sm:px-6">
          <div className="flex items-start gap-3">
            <Skeleton className="h-10 w-10 shrink-0 rounded-xl" />
            <div className="space-y-2">
              <Skeleton className="h-6 w-36" />
              <Skeleton className="hidden h-4 w-64 sm:block" />
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (!hasConnections && !hasManualAccounts && activeTab === "note-spese") {
    return <div className="space-y-4">
      <Button variant="outline" onClick={() => handleTabChange("overview")}>{tr("Torna alla tesoreria")}</Button>
      <ExpenseReports companyId={effectiveCompany.id} refreshKey={refreshKey} />
    </div>;
  }

  if (!hasConnections && !hasManualAccounts) {
    return (
      <div className="space-y-6 max-sm:space-y-3">
        <div className="testata-pagina rounded-2xl border border-border bg-gradient-to-br from-card via-card to-orange-50/40 px-4 dark:to-orange-500/5 py-5 shadow-sm sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-eic-amber text-white shadow-[0_4px_12px_rgba(249,115,22,0.3)]">
              <Landmark className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-bold leading-tight tracking-tight text-foreground">{tr("Tesoreria")}</h1>
              <p className="mt-0.5 hidden text-sm text-muted-foreground sm:block">{tr("Gestisci conti bancari e monitora il cash flow in tempo reale.")}</p>
            </div>
          </div>
        </div>
        <BankConnectionsCard onChanged={handleConnectionChanged} handleReturn={false} />

        <Button variant="outline" onClick={() => handleTabChange("note-spese")}>
          <Receipt className="mr-2 h-4 w-4" /> {tr("Note spese")}
        </Button>

        {/* Alternativa senza banca: conti/casse manuali con import CSV/Excel o AI.
            Appena l'utente ne crea uno, hasManualAccounts diventa true e si apre
            la tesoreria completa a tab (saldi, previsionali, controllo di gestione). */}
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-6 max-sm:p-3">
          <div className="mb-3 max-sm:hidden">
            <h2 className="text-base font-semibold text-foreground">{tr("Non usi l'Open Banking? Gestisci a mano")}</h2>
            <p className="text-sm text-muted-foreground">
              {tr("Crea un conto o una cassa manuale e carica i movimenti a mano, oppure importa l'estratto conto da CSV/Excel o da una foto/PDF letta dall'AI. Alimenta comunque tesoreria, previsionali e controllo di gestione.")}
            </p>
          </div>
          <ManualTreasuryPanel />
        </div>
      </div>
    );
  }

  const schedaVisibile = activeTab;
  const SCHEDE_ALTRO = [
    ...(permessi.canViewForecast && permessi.canViewBankBalances
      ? [{value:"previsioni",label:tr("Previsioni"),icon:TrendingUp}] : []),
    { value: "note-spese", label: tr("Note Spese"), icon: Receipt },
    { value: "impostazioni", label: tr("Impostazioni"), icon: Settings },
  ];
  const schedaInAltro = SCHEDE_ALTRO.find((s) => s.value === schedaVisibile);

  return (
    <div className="space-y-6 max-sm:space-y-3">
      <div className="testata-pagina rounded-2xl border border-border bg-gradient-to-br from-card via-card to-orange-50/40 px-4 dark:to-orange-500/5 py-5 shadow-sm sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-eic-amber text-white shadow-[0_4px_12px_rgba(249,115,22,0.3)]">
              <Landmark className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-bold leading-tight tracking-tight text-foreground">{tr("Tesoreria")}</h1>
              <p className="mt-0.5 hidden text-sm text-muted-foreground sm:block">
                {tr("Gestisci conti bancari e monitora il cash flow in tempo reale.")}
              </p>
            </div>
          </div>
          {/* Mobile: via l'etichetta «Open Banking», sincronizza a sola icona. */}
          <div className="flex items-center gap-3">
            <Badge variant="outline" className="text-xs max-sm:hidden">{hasConnections ? tr("Open Banking · PSD2") : tr("Gestione manuale")}</Badge>
            {hasConnections && (
              <Button onClick={handleSync} disabled={syncing} size="sm" aria-label={tr("Sincronizza")} className={cn(BOTTONE_NUOVO, "max-sm:h-8 max-sm:w-8 max-sm:px-0")}>
                {syncing ? <Loader2 className="h-4 w-4 mr-2 animate-spin max-sm:mr-0" /> : <RefreshCw className="h-4 w-4 mr-2 max-sm:mr-0" />}
                <span className="max-sm:hidden">{tr("Sincronizza")}</span>
              </Button>
            )}
          </div>
        </div>
      </div>

      <Tabs value={schedaVisibile} onValueChange={handleTabChange} className="space-y-6 max-sm:space-y-3">
        {/* Mobile: riga singola scrollabile invece di flex-wrap (8 tab = muro
            di 3-4 righe su 375px). */}
        {/* Mobile: quattro linguette affiancate, compreso l'accesso alle banche. */}
        {/* Da 640: icone delle linguette solo da 1536 (senza, a 1280 ci stanno
            tutte e otto su una riga). */}
        <TabsList className="flex h-auto w-full flex-nowrap overflow-x-auto scrollbar-hide justify-start gap-1 rounded-2xl border border-border bg-card p-2 shadow-sm sm:flex-wrap sm:overflow-visible [&>button]:shrink-0 sm:max-2xl:[&_[role=tab]>svg]:hidden max-sm:grid max-sm:grid-cols-4 max-sm:rounded-lg max-sm:p-1 max-sm:shadow-none max-sm:[&_svg]:hidden">
          <TabsTrigger value="overview" className="tap-compact gap-2 max-sm:h-8 max-sm:text-xs">
            <LayoutDashboard className="h-4 w-4" /> <span>{tr("Panoramica")}</span>
          </TabsTrigger>
          <TabsTrigger value="conti" className="tap-compact gap-2 max-sm:h-8 max-sm:text-xs">
            <CreditCard className="h-4 w-4" /><span className="max-sm:hidden">{tr("Conti e banche")}</span><span className="sm:hidden">{tr("Conti")}</span>
          </TabsTrigger>
          <TabsTrigger value="transazioni" className="tap-compact gap-2 max-sm:h-8 max-sm:text-xs">
            <ArrowLeftRight className="h-4 w-4" /> <span className="max-sm:hidden">{tr("Movimenti e riconciliazione")}</span><span className="sm:hidden">{tr("Movimenti")}</span>
          </TabsTrigger>
          {permessi.canViewForecast && permessi.canViewBankBalances && <TabsTrigger value="previsioni" className="hidden gap-2 xl:inline-flex">
            <TrendingUp className="h-4 w-4" /> {tr("Previsioni")}
          </TabsTrigger>}
          <TabsTrigger value="note-spese" className="hidden gap-2 xl:inline-flex">
            <Receipt className="h-4 w-4" /> {tr("Note Spese")}
          </TabsTrigger>
          <TabsTrigger value="impostazioni" className="hidden gap-2 xl:inline-flex">
            <Settings className="h-4 w-4" /> {tr("Impostazioni")}
          </TabsTrigger>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  "inline-flex items-center gap-1 whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium transition-all hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:min-w-0 max-sm:px-1 max-sm:text-xs xl:hidden",
                  schedaInAltro && "bg-background text-foreground shadow-sm",
                )}
              >
                <span className="truncate">{schedaInAltro ? schedaInAltro.label : tr("Altro")}</span>
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {SCHEDE_ALTRO.map((s) => (
                <DropdownMenuItem
                  key={s.value}
                  className={cn("gap-2", s.value === schedaVisibile && "font-semibold")}
                  onSelect={() => handleTabChange(s.value)}
                >
                  <s.icon className="h-4 w-4" />
                  {s.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </TabsList>

        <TabsContent value="overview">
          <TreasuryOverview companyId={effectiveCompany?.id || ""} refreshKey={refreshKey} onNavigateToTransactions={() => handleTabChange("transazioni")} />
        </TabsContent>
        <TabsContent value="conti">
          <div className="space-y-4 max-sm:space-y-3">
            <BankConnectionsCard onChanged={handleConnectionChanged} handleReturn={false} redirectPath="/azienda/tesoreria" />
            {hasConnections && <BankAccountsList companyId={effectiveCompany?.id || ""} refreshKey={refreshKey} />}
            {hasConnections && <div className="border-t border-border/60 max-sm:hidden" />}
            <ManualTreasuryPanel />
          </div>
        </TabsContent>
        <TabsContent value="transazioni">
          <TransactionsFeed mode={searchParams.get("tab")==="riconciliazione" ? "reconcile" : "all"} companyId={effectiveCompany?.id || ""} refreshKey={connectionVersion} />
        </TabsContent>
        <TabsContent value="previsioni">
          {permessi.canViewForecast && permessi.canViewBankBalances ? (
            <Suspense fallback={<Skeleton className="h-80 rounded-2xl" />}>
              <PrevisionaleCompleto />
            </Suspense>
          ) : (
            <p className="p-6 text-sm text-muted-foreground">{tr("Il previsionale non è tra i permessi del tuo ruolo.")}</p>
          )}
        </TabsContent>
        <TabsContent value="note-spese">
          <ExpenseReports companyId={effectiveCompany?.id || ""} refreshKey={refreshKey} />
        </TabsContent>
        <TabsContent value="impostazioni">
          <div className="space-y-8">
            <BankAlertRules companyId={effectiveCompany?.id || ""} />
            <CategorizationRules companyId={effectiveCompany?.id || ""} />
            <RiferimentiVerificati companyId={effectiveCompany?.id || ""} puoScrivere={!!permessi.canReconcileBankTransactions} />
            {/* Lo stesso catalogo del Controllo di gestione → Configurazione. */}
            <CategorieCassaConfig />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
