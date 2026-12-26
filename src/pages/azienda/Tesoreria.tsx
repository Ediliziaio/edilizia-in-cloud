import { BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { useState, useRef, useEffect, useCallback, lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { TabsContent } from "@/components/ui/tabs";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { CategorieCassaConfig } from "@/components/controllo-gestione/CategorieCassaConfig";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Landmark, LayoutDashboard, CreditCard, ArrowLeftRight, RefreshCw, Loader2, TrendingUp, Settings, Receipt } from "lucide-react";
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
  const activeTab = getSafeTab(searchParams);
  const [refreshKey, setRefreshKey] = useState(0);
  // I salvataggi invalidano già il registro. Cambiare anche la chiave avvia una seconda lettura.
  const [connectionVersion, setConnectionVersion] = useState(0);
  const { isScopriPlan } = useSubscriptionLimits({ includeUsageCounts: false });
  const lastCheck = useRef<AbortController | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);
  const [hasConnections, setHasConnections] = useState<boolean | null>(null);
  // Tesoreria manuale: conti/casse creati a mano (senza Open Banking).
  // Permettono di usare la tesoreria anche senza collegare la banca.
  const { accounts: manualAccounts, isLoading: manualLoading, accountsError, refetchAccounts } = useManualTreasury();
  const hasManualAccounts = manualAccounts.length > 0;

  const handleTabChange = useCallback((value: string) => {
    if(value==="connessioni")value="conti";
    if (!TREASURY_TABS.has(value)) return;
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("apertiAl");
      next.delete("filtri");
      if (value === "overview") next.delete("tab");
      else next.set("tab", value);
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const companyId = effectiveCompany?.id;
  const checkConnections = useCallback(async () => {
    if (!companyId) return;
    lastCheck.current?.abort();
    const controller = new AbortController();
    lastCheck.current = controller;
    try {
      const { data, error } = await supabase
        .from("bank_connections")
        .select("id")
        .eq("company_id", companyId)
        .eq("provider_slug", "distyra")
        .neq("status", "disconnected")
        .limit(1)
        .abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (error || !data) throw new Error();
      setCheckFailed(false);
      setHasConnections(data.length > 0);
    } catch {
      if (!controller.signal.aborted) setCheckFailed(true);
    }
  }, [companyId]);

  const handleConnectionChanged = useCallback(async () => {
    await checkConnections();
    setConnectionVersion(value => value + 1);
    setRefreshKey((value) => value + 1);
  }, [checkConnections]);
  // Al ritorno dalla banca finalizza soltanto il collegamento Distyra.
  const distyraFinalizing = useDistyraReturn(effectiveCompany?.id, handleConnectionChanged, permessi.canEditSettingsIntegrations && permessi.canViewBankBalances);

  useEffect(() => {
    if (!companyId || isScopriPlan) return;
    // Evita la doppia richiesta se React smonta e rimonta subito la pagina.
    let active = true;
    queueMicrotask(() => { if (active) void checkConnections(); });
    return () => {
      active = false;
      lastCheck.current?.abort();
    };
  }, [companyId, checkConnections, isScopriPlan]);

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
      <PaginaAzienda titolo={tr("Tesoreria")} icona={Landmark}>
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
      </PaginaAzienda>
    );
  }

  const schedaVisibile = activeTab;
  // Le sei schede stanno tutte nella barra (24/12/2026): prima tre finivano dietro «Altro».
  const voci = [
    { id: "overview", label: tr("Panoramica"), icon: LayoutDashboard },
    { id: "conti", label: tr("Conti e banche"), shortLabel: tr("Conti"), icon: CreditCard },
    { id: "transazioni", label: tr("Movimenti e riconciliazione"), shortLabel: tr("Movimenti"), icon: ArrowLeftRight },
    ...(permessi.canViewForecast && permessi.canViewBankBalances ? [{ id: "previsioni", label: tr("Previsioni"), icon: TrendingUp }] : []),
    { id: "note-spese", label: tr("Note Spese"), icon: Receipt },
    { id: "impostazioni", label: tr("Impostazioni"), icon: Settings },
  ];

  return (
    <PaginaAzienda titolo={tr("Tesoreria")} icona={Landmark}
      azioni={<>
        <Badge variant="outline" className="text-xs max-md:hidden">{hasConnections ? tr("Open Banking · PSD2") : tr("Gestione manuale")}</Badge>
        {hasConnections && (
          <Button onClick={handleSync} disabled={syncing} size="sm" className={BOTTONE_NUOVO}>
            {syncing ? <Loader2 className="animate-spin" /> : <RefreshCw />}{tr("Sincronizza")}
          </Button>
        )}
      </>}
      schede={{ label: tr("Tesoreria"), voci, scelta: schedaVisibile, onCambia: handleTabChange }}>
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
    </PaginaAzienda>
  );
}
