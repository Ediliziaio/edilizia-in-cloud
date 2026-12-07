import { BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { useState, useEffect, useCallback, lazy, Suspense } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CategorieCassaConfig } from "@/components/controllo-gestione/CategorieCassaConfig";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Landmark, LayoutDashboard, CreditCard, ArrowLeftRight, Link2, RefreshCw, Loader2, TrendingUp, Settings, Receipt, ChevronDown, ScrollText } from "lucide-react";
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
import { RegistroDistinte } from "@/components/tesoreria/RegistroDistinte";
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
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// Il collegamento e il recupero delle banche devono restare disponibili anche sul telefono.
const TREASURY_TABS_MOBILE = new Set(["overview", "conti", "transazioni", "riconciliazione"]);

const TREASURY_TABS = new Set([
  "overview",
  "conti",
  "transazioni",
  "distinte",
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
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const queryClient = useQueryClient();
  const permessi = usePermissions();
  const isMobile = useIsMobile();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [syncing, setSyncing] = useState(false);
  const [activeTab, setActiveTab] = useState(() => permessi.canViewBankBalances ? getSafeTab(searchParams) : "transazioni");
  const [refreshKey, setRefreshKey] = useState(0);
  const { isScopriPlan } = useSubscriptionLimits();
  const [hasConnections, setHasConnections] = useState<boolean | null>(null);
  // Tesoreria manuale: conti/casse creati a mano (senza Open Banking).
  // Permettono di usare la tesoreria anche senza collegare la banca.
  const { accounts: manualAccounts, isLoading: manualLoading } = useManualTreasury();
  const hasManualAccounts = manualAccounts.length > 0;

  const handleTabChange = useCallback((value: string) => {
    if(value==="connessioni")value="conti";
    if (!TREASURY_TABS.has(value)) return;
    setActiveTab(value);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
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

    const { count, error } = await supabase
      .from("bank_connections")
      .select("id", { count: "exact", head: true })
      .eq("company_id", effectiveCompany.id)
      .neq("status", "disconnected");

    if (error) {
      toast.error(tr("Impossibile verificare le connessioni bancarie"), { description: error.message });
      setHasConnections(false);
      return;
    }

    setHasConnections((count ?? 0) > 0);
  }, [effectiveCompany?.id]);

  const handleConnectionChanged = useCallback(async () => {
    await checkConnections();
    setRefreshKey((value) => value + 1);
  }, [checkConnections]);
  // Al ritorno dalla banca finalizza soltanto il collegamento Distyra.
  const distyraFinalizing = useDistyraReturn(effectiveCompany?.id, handleConnectionChanged, permessi.canEditSettingsIntegrations && permessi.canViewBankBalances);

  useEffect(() => {
    if (effectiveCompany?.id) {
      void checkConnections();
    } else {
      // No company context: show onboarding after brief delay
      const t = setTimeout(() => setHasConnections(false), 2000);
      return () => clearTimeout(t);
    }
  }, [effectiveCompany?.id, checkConnections]);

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
        {/* Mobile: titolo e bottone, senza riquadro tratteggiato, icona,
            spiegazione ed etichette. */}
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-muted-foreground/30 bg-muted/20 py-16 gap-5 text-center max-sm:gap-3 max-sm:border-0 max-sm:bg-transparent max-sm:py-2">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 max-sm:hidden">
            <Landmark className="h-8 w-8 text-primary" />
          </div>
          <div className="space-y-2 max-w-md">
            <h2 className="text-xl font-semibold max-sm:text-base">{tr("Collega il tuo conto bancario")}</h2>
            <p className="text-muted-foreground text-sm max-sm:hidden">
              {tr("Connetti il tuo conto tramite Open Banking (PSD2) per visualizzare saldi, transazioni e riconciliare automaticamente i movimenti. Il collegamento si gestisce in Impostazioni → Integrazioni.")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 justify-center text-xs text-muted-foreground max-sm:hidden">
            <Badge variant="outline">{tr("Open Banking · PSD2")}</Badge>
            <Badge variant="outline">{tr("Sicuro e crittografato")}</Badge>
            <Badge variant="outline">{tr("Importazione dei movimenti")}</Badge>
          </div>
          <Button onClick={() => navigate("/azienda/impostazioni/integrazioni")} className="mt-2 bg-gradient-to-r from-orange-500 to-eic-amber-strong text-white shadow-sm hover:from-orange-600 hover:to-amber-600 max-sm:mt-0 max-sm:h-9 max-sm:text-xs">
            <Link2 className="h-4 w-4 mr-2" />
            {tr("Collega primo conto")}
          </Button>
        </div>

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

  // Mobile: un indirizzo verso una scheda che qui non c'è apre la panoramica.
  const schedaVisibile = isMobile && !TREASURY_TABS_MOBILE.has(activeTab) ? "overview" : activeTab;
  const soloDesktop = (tab: string) => (TREASURY_TABS_MOBILE.has(tab) ? "" : "max-sm:hidden");
  // Tra 640 e 1280 le otto linguette andavano su due righe: Connessioni, Note
  // spese e Impostazioni (si aprono di rado) finiscono in «Altro», che prende
  // il nome della scheda quando è aperta una di loro.
  const SCHEDE_ALTRO = [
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
          <TabsTrigger value="distinte" className={cn("gap-2", soloDesktop("distinte"))}>
            {/* «Distinte» da sola stava in due pagine vicine per due cose
                opposte: qui il blocco che la BANCA addebita, in Scadenzario i
                bonifici che prepariamo NOI — e sul telefono si accorciavano
                entrambe a «Distinte». Qui il nome dice chi ritira. */}
            <ScrollText className="h-4 w-4" /> <span className="max-sm:hidden">{tr("Ri.Ba. ritirate dalla banca")}</span><span className="sm:hidden">{tr("Ri.Ba. ritirate")}</span>
          </TabsTrigger>
          <TabsTrigger value="previsioni" className={cn("gap-2", soloDesktop("previsioni"))}>
            <TrendingUp className="h-4 w-4" /> {tr("Previsioni")}
          </TabsTrigger>
          <TabsTrigger value="note-spese" className={cn("gap-2", soloDesktop("note-spese"), "hidden xl:inline-flex")}>
            <Receipt className="h-4 w-4" /> {tr("Note Spese")}
          </TabsTrigger>
          <TabsTrigger value="impostazioni" className={cn("gap-2", soloDesktop("impostazioni"), "hidden xl:inline-flex")}>
            <Settings className="h-4 w-4" /> {tr("Impostazioni")}
          </TabsTrigger>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  "inline-flex items-center gap-1 whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium transition-all hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:hidden xl:hidden",
                  schedaInAltro && "bg-background text-foreground shadow-sm",
                )}
              >
                {schedaInAltro ? schedaInAltro.label : tr("Altro")}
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
          <TransactionsFeed companyId={effectiveCompany?.id || ""} refreshKey={refreshKey} />
        </TabsContent>
        <TabsContent value="distinte">
          <RegistroDistinte companyId={effectiveCompany?.id} />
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
