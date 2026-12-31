import { RegistroVoce } from "@/components/telephony/RegistroVoce";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { CentralinoInterni } from "@/components/telephony/CentralinoInterni";
import { SilvioAssistanceActivities } from "@/components/silvio/SilvioAssistanceActivities";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { Link, useSearchParams } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { useCallStats } from "@/hooks/useCentralinoCalls";
import { useUnifiedAgents } from "@/hooks/useUnifiedAgents";
import { usePermissions } from "@/hooks/usePermissions";
import {
  callRecordId,
  centralinoHistoryFilters,
} from "@/lib/centralinoNavigation";
import { useSoftphoneOptional } from "@/components/telephony/SoftphoneProvider";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Phone,
  Delete,
  Loader2,
  Settings2,
  List,
  Headset,
  Grid3X3,
} from "lucide-react";
import { CentralinoCallHistory } from "@/components/telephony/CentralinoCallHistory";
import { DisponibilitaOperatore } from "@/components/telephony/DisponibilitaOperatore";
import { RichiamiCentralino } from "@/components/telephony/RichiamiCentralino";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { useOperatorePresenza } from "@/hooks/useOperatorePresenza";
import { useVoiceLines } from "@/lib/centralinoLines";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

import "@/components/ui/fish-agent-pipeline.css";
import "./centralino.css";

import { CentralinoQueue } from "@/components/telephony/CentralinoQueue";
import {
  CentralinoLines,
  BrowserLine,
} from "@/components/telephony/CentralinoLines";
import {
  CentralinoLive,
  CentralinoStats,
} from "@/components/telephony/CentralinoMonitor";
import { CentralinoRules } from "@/components/telephony/CentralinoRules";
import { Activity, ChartColumn, Inbox } from "lucide-react";
const PAD = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];
const SEZIONI = [
  { id: "oggi", label: "Da gestire", icon: Inbox },
  { id: "live", label: "In diretta", icon: Activity },
  { id: "chiamate", label: "Storico", icon: List },
  { id: "attivita", label: "Assistenza", icon: Headset },
  { id: "telefono", label: "Telefono", icon: Grid3X3 },
  { id: "statistiche", label: "Statistiche", icon: ChartColumn },
  { id: "impostazioni", label: "Impostazioni", icon: Settings2 },
];
/** Le pagine che si aprono una volta ogni tanto stanno insieme; gli indirizzi restano quelli di sempre. */
const IMPOSTAZIONI = [
  { id: "linee", label: "Linee e AI" },
  { id: "regole", label: "Regole" },
  { id: "interni", label: "Interni" },
];

function fmtDur(s: number) {
  if (!s) return "—";
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

export default function Centralino() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const { isAdmin, canViewOrders, canViewMarketingAiAgent, canViewTickets } =
    usePermissions();
  const { user } = useAuth();
  const canViewCalls = isAdmin || canViewMarketingAiAgent;
  const canViewCallbacks = isAdmin || canViewOrders;
  // Dal telefono linee e regole non si configurano: resta la rubrica dei colleghi.
  const isMobile = useIsMobile();
  const sections = SEZIONI.filter(({ id }) =>
    id === "oggi"
      ? canViewCalls || canViewCallbacks
      : canViewCalls && (id !== "attivita" || canViewTickets),
  ).map((s) => s.id === "impostazioni" && isMobile ? { ...s, label: "Interni" } : s);
  const requestedTab =
    params.get("tab") ||
    (centralinoHistoryFilters(params).kind ? "chiamate" : "oggi");
  const pagina =
    isMobile ? "interni" : IMPOSTAZIONI.find(({ id }) => id === requestedTab)?.id ?? "linee";
  const gruppo =
    requestedTab === "richiami"
      ? "oggi"
      : IMPOSTAZIONI.some(({ id }) => id === requestedTab)
        ? "impostazioni"
        : requestedTab;
  const phone = useSoftphoneOptional();
  const activeTab = sections.find(({ id }) => id === gruppo)?.id ?? "oggi";
  const callbackId = callRecordId(params.get("richiamo"));

  // Su schermi stretti la scheda aperta deve restare in vista nella riga che scorre.
  const schede = useRef<HTMLDivElement>(null);
  useEffect(() => {
    schede.current
      ?.querySelector('[role="tab"][data-state="active"]')
      ?.scrollIntoView?.({ inline: "center", block: "nearest" });
  }, [activeTab]);

  // Un clic avvisa due volte (pressione e fuoco): senza questo, Indietro andrebbe premuto due volte.
  const richiesta = useRef(activeTab);
  useEffect(() => { richiesta.current = activeTab; }, [activeTab]);
  function changeTab(value: string) {
    if (value === richiesta.current) return;
    richiesta.current = value;
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set("tab", value === "impostazioni" ? (isMobile ? "interni" : "linee") : value);
      next.delete("richiamo");
      next.delete("vista");
      return next;
    });
  }

  return (
    <div className="eic-workspace centralino space-y-3">
      {isMobile ? (
        <TestataScheda titolo={t("Centralino")} icona={Phone} />
      ) : (
      <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="eic-workspace-icon eic-icona-pagina"><Phone aria-hidden="true" className="size-5" /></span>
          <h1 className="text-xl font-bold leading-tight tracking-tight">{t("Centralino")}</h1>
        </div>
        {canViewCalls && <div className="flex flex-wrap items-center gap-2"><StatoLinea /><StatoOperatore /></div>}
      </header>
      )}
      <Tabs value={activeTab} onValueChange={changeTab}>
        <div ref={schede} className="centralino-schede eic-barra-fissa">
          <WorkspaceTabs
            items={sections.map((s) => ({ ...s, label: t(s.label) }))}
            selected={activeTab}
            label={t("Sezioni del centralino")}
            onCambia={changeTab}
          />
        </div>
        {isMobile && canViewCalls && <div className="mt-3 flex flex-wrap items-center gap-2"><StatoOperatore /><StatoLinea /></div>}
        {phone?.listening && (
          <p role="status" className="text-sm font-medium text-emerald-700">
            {t("Ricezione browser attiva")} ·{" "}
            <Link to="?tab=telefono" className="underline">
              {t("Gestisci")}
            </Link>
          </p>
        )}
        <TabsContent value="oggi" className="mt-3">
          {canViewCalls && !callbackId ? (
            <CentralinoQueue />
          ) : (
            <RichiamiCentralino callbackId={callbackId} mioId={user?.id} />
          )}
        </TabsContent>
        {canViewCalls && (
          <>
            <TabsContent value="live" className="mt-3">
              <CentralinoLive />
            </TabsContent>
            <TabsContent value="statistiche" className="mt-3">
              <CentralinoStats />
            </TabsContent>
            <TabsContent value="impostazioni" className="mt-3 space-y-3">
              <nav aria-label="Impostazioni del centralino" className="centralino-scelta max-md:!hidden">
                {IMPOSTAZIONI.map(({ id, label }) => (
                  <Link key={id} to={`?tab=${id}`} aria-current={pagina === id ? "page" : undefined}>
                    {t(label)}
                  </Link>
                ))}
              </nav>
              {pagina === "interni" ? (
                <CentralinoInterni canVerify={isAdmin} />
              ) : pagina === "regole" ? (
                <CentralinoRules />
              ) : (
                <CentralinoLines />
              )}
            </TabsContent>
          </>
        )}
        {canViewCalls && (
          <TabsContent value="chiamate" className="mt-3">
            <><RegistroVoce /><CentralinoChiamate /></>
          </TabsContent>
        )}
        {canViewCalls && (
          <TabsContent value="telefono" className="mt-3">
            <CentralinoTelefono />
          </TabsContent>
        )}
        {canViewCalls && canViewTickets && (
          <TabsContent value="attivita" className="mt-3">
            <SilvioAssistanceActivities />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

/** La linea funziona? Si vede da ogni scheda, e se manca qualcosa si va dritti a sistemarlo. */
function StatoLinea() {
  const t = useT();
  const linee = useVoiceLines();
  if (!linee.data && !linee.isError) return null;
  // La lista porta solo le linee attive da cui questa persona può chiamare.
  const n = linee.data?.length ?? 0;
  const daGuardare = linee.isError || !n;
  return (
    <Link
      to="?tab=linee"
      title={linee.data?.map((l) => l.numero).join(" · ") || undefined}
      className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full px-2 text-sm underline-offset-4 hover:underline", daGuardare ? "font-medium text-orange-700 dark:text-orange-300" : "text-muted-foreground")}
    >
      <Phone aria-hidden="true" className="size-3.5" />
      {linee.isError ? t("Linee non verificate")
        : !n ? t("Nessuna linea disponibile")
        : n === 1 ? t("1 linea attiva") : t("{n} linee attive", { n })}
    </Link>
  );
}

/** Se ricevo o no le chiamate si vede da ogni scheda, non solo da «Telefono». */
function StatoOperatore() {
  const t = useT();
  const { disponibile, caricamento, errorePersonale } = useOperatorePresenza();
  if (caricamento || errorePersonale) return null;
  return (
    <Link
      to="?tab=telefono"
      className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-sm font-medium ${
        disponibile
          ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
          : "bg-card text-muted-foreground"
      }`}
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${disponibile ? "bg-emerald-600" : "bg-slate-400"}`} />
      {disponibile ? t("Ricevi le chiamate") : t("Non ricevi chiamate")}
    </Link>
  );
}

function CentralinoChiamate() {
  const t = useT();
  const [params] = useSearchParams();
  const { data: agents = [] } = useUnifiedAgents();
  const { data: logs, isError } = useCallStats(
    centralinoHistoryFilters(params),
  );
  return (
    <div className="space-y-3">
      {isError && <p role="alert">{t("Riepilogo non disponibile")}</p>}
      {!isError && (
        <FasciaNumeri label={t("Riepilogo delle chiamate recenti")}>
          <Dato nome={t("Chiamate oggi")} valore={logs?.total ?? null} inAttesa={!logs} />
          <Dato nome={t("Senza risposta")} valore={logs?.missed ?? null} inAttesa={!logs} tono="fare" />
          <Dato nome={t("Completate")} valore={logs?.completed ?? null} inAttesa={!logs} />
          <Dato nome={t("Tempo al telefono")} valore={fmtDur(logs?.seconds ?? 0)} inAttesa={!logs} />
        </FasciaNumeri>
      )}
      <CentralinoCallHistory
        agentOptions={agents.filter(
          (agent) => agent.tipo === "vocale" || agent.tipo === "campagna",
        )}
      />
    </div>
  );
}

function CentralinoTelefono() {
  const t = useT();
  const softphone = useSoftphoneOptional();
  const [number, setNumber] = useState("");
  const callBusy = !!softphone && softphone.status !== "idle";
  const canCall =
    !!softphone && !!number.trim() && !callBusy && !softphone.listening;

  return (
    <div className="space-y-4">
      {!softphone && (
        <p
          role="status"
          className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900"
        >
          {t("Telefono dal browser non disponibile in questa sessione.")}
        </p>
      )}
      <div className="grid items-start gap-4 md:grid-cols-[minmax(15rem,20rem)_minmax(0,1fr)]">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t("Tastierino")}</CardTitle>
          </CardHeader>
          <CardContent>
            <BrowserLine />
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (canCall) softphone?.startCall(number.trim());
              }}
            >
              <div className="flex items-center gap-2">
                <Input
                  type="tel"
                  aria-label={t("Numero da chiamare")}
                  value={number}
                  placeholder="+39…"
                  inputMode="tel"
                  onChange={(event) =>
                    setNumber(
                      event.target.value.replace(/[^\d+*#]/g, "").slice(0, 20),
                    )
                  }
                  className="text-center font-mono text-lg tracking-wide"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setNumber((current) => current.slice(0, -1))}
                  disabled={!number}
                  aria-label={t("Cancella ultima cifra")}
                >
                  <Delete className="h-5 w-5" />
                </Button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {PAD.map((digit) => (
                  <Button
                    key={digit}
                    type="button"
                    variant="outline"
                    className="h-11 text-lg"
                    onClick={() =>
                      setNumber((current) => (current + digit).slice(0, 20))
                    }
                  >
                    {digit}
                  </Button>
                ))}
              </div>
              <Button
                type="submit"
                className="h-11 w-full gap-2"
                disabled={!canCall}
              >
                {callBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Phone className="h-4 w-4" />
                )}
                {callBusy ? t("Chiamata in corso") : t("Chiama")}
              </Button>
            </form>
          </CardContent>
        </Card>
        <DisponibilitaOperatore />
      </div>
      {import.meta.env.DEV && (
        <details className="rounded-lg border bg-card p-3 text-sm">
          <summary className="cursor-pointer font-medium">
            {t("Collaudi locali")}
          </summary>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/azienda/centralino/collaudo-lead">
                {t("Prova lead e CRM")}
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/azienda/centralino/collaudo-locale">
                {t("Prova assistenza")}
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/azienda/centralino/collaudo-telefonia">
                {t("Prova telefonia")}
              </Link>
            </Button>
          </div>
        </details>
      )}
    </div>
  );
}
