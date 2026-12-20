import { LinkWhatsAppPersonale } from "@/components/hr/LinkWhatsAppPersonale";
import { Link, useSearchParams } from "react-router-dom";
import { Activity, Bot, CalendarClock, Loader2, MessageCircle, Smartphone, Sparkles } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useWhatsAppAccess } from "@/hooks/useWhatsAppAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { useCompanyWhatsappLocale } from "@/hooks/useCompanyWhatsappLocale";
import CompanyWhatsappLocalePanel from "@/components/whatsapp-locale/CompanyWhatsappLocalePanel";
import CompanyWhatsappLocaleInbox from "@/components/whatsapp-locale/CompanyWhatsappLocaleInbox";
import { CompanyWhatsappLocaleQueue } from "@/components/whatsapp-locale/CompanyWhatsappLocaleQueue";
import OperationalControlPage from "./OperationalControlPage";
import AutomazioniBotPage from "./AutomazioniBotPage";
import AttivitaAiWhatsApp from "@/components/whatsapp/AttivitaAiWhatsApp";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export default function CompanyWhatsappLocalePage() {
  const { effectiveCompany } = useAuth();
  if (!effectiveCompany?.id) {
    return (
      <p role="status">Seleziona un’azienda per aprire WhatsApp Locale.</p>
    );
  }
  return (
    <CompanyWhatsappLocaleWorkspace
      key={effectiveCompany.id}
      companyId={effectiveCompany.id}
      companyName={effectiveCompany.name}
    />
  );
}
function CompanyWhatsappLocaleWorkspace(
  { companyId, companyName }: { companyId: string; companyName?: string },
) {
  const p = usePermissions();
  const access = useWhatsAppAccess();
  const [params, setParams] = useSearchParams();
  const state = useCompanyWhatsappLocale(companyId, !p.isLoading);
  const restricted = state.data?.record_only === true;
  const inboxAllowed = !restricted && access.read;
  // In sola lettura la coda si vede (annullare resta spento); la gestione dei numeri no.
  const queueAllowed = !restricted && access.queueRead;
  const numbersAllowed = access.configRead;
  // Schede come nella pagina WhatsApp Meta (07/12/2026): prima i numeri, poi
  // le conversazioni, la regia e le automazioni del bot sul numero operativo,
  // infine gli invii programmati dei flussi CRM.
  const haOperativo = !!state.data?.sessions.some((s) => s.purpose === "operativo");
  const tabs = [
    ...(numbersAllowed
      ? [{ id: "numeri", label: "Numeri", icon: Smartphone }]
      : []),
    ...(inboxAllowed
      ? [{ id: "conversazioni", label: "Conversazioni", icon: MessageCircle }]
      : []),
    ...(inboxAllowed
      ? [{ id: "regia", label: "Regia", icon: Activity }]
      : []),
    ...(numbersAllowed
      ? [{ id: "automazioni", label: "Automazioni", icon: Bot }]
      : []),
    ...(inboxAllowed
      ? [{ id: "attivita", label: "Attività AI", icon: Sparkles }]
      : []),
    ...(queueAllowed
      ? [{ id: "invii", label: "Invii programmati", icon: CalendarClock }]
      : []),
  ];
  // Indirizzi di prima (?tab=numero) continuano a funzionare.
  const richiesta = params.get("tab") === "numero" ? "numeri" : params.get("tab");
  const collegati = state.data?.sessions.filter((s) => s.state === "connected").length ?? 0;
  // Senza indirizzo: con un numero collegato si parte dalle conversazioni (l'uso
  // di tutti i giorni), altrimenti dai numeri per collegarne uno.
  const predefinita = collegati > 0 && tabs.some((t) => t.id === "conversazioni")
    ? "conversazioni"
    : tabs[0]?.id;
  const tab = tabs.some((t) => t.id === richiesta) ? richiesta! : predefinita;
  const available = !!state.data?.enabled;
  const history = !!state.data?.history_allowed;
  const usable = available || history;
  const canSend = available && access.send;
  const label = state.isError
    ? "Da verificare"
    : state.data?.suspended
    ? "Sospeso"
    : available
    ? (state.data.sessions.some((s) => s.state === "connected")
      ? "Connesso"
      : "Da collegare")
    : "Non abilitato";
  return (
    <div className="min-w-0 space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight">
              WhatsApp Locale
            </h1>
            {!p.isLoading && !state.isLoading &&
              (state.data || state.isError) && (
              <Badge variant="outline" className={label === "Connesso" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : ""}>{label}</Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{companyName}</p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/azienda/whatsapp">WhatsApp Business API</Link>
        </Button>
      </header>
      {tabs.length > 0 && (
        <Tabs
          value={tab ?? "numeri"}
          onValueChange={(value) =>
            setParams({ tab: value }, { replace: true })}
        >
          <TabsList className="h-auto w-full justify-start overflow-x-auto rounded-none border-b bg-transparent p-0">
            {tabs.map(({ id, label, icon: Icon }) => (
              <TabsTrigger key={id} value={id} className="shrink-0 gap-1.5 rounded-none border-b-2 border-transparent py-2.5 data-[state=active]:border-primary data-[state=active]:text-primary data-[state=active]:shadow-none">
                <Icon className="h-4 w-4" />
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      {access.loading || state.isLoading
        ? (
          <div
            role="status"
            className="flex items-center justify-center gap-2 py-16"
          >
            <Loader2 className="h-5 w-5 animate-spin" />Caricamento WhatsApp
            Locale…
          </div>
        )
        : !tab && !restricted
        ? (
          <p role="status">
            Non hai i permessi per accedere alle sezioni di questa pagina.
          </p>
        )
        : state.isError
        ? (
          <div role="alert" className="space-y-3 rounded-lg border p-5">
            <h2 className="font-semibold">
              WhatsApp Locale non è al momento disponibile
            </h2>
            <p className="text-sm text-muted-foreground">
              Non è stato possibile verificare lo stato del servizio per questa
              azienda. Riprova o contatta l’amministratore della piattaforma.
            </p>
            <Button
              variant="outline"
              disabled={state.isFetching}
              onClick={() => void state.refetch()}
            >
              Riprova
            </Button>
          </div>
        )
        : !usable
        ? (
          <div className="space-y-2 rounded-lg border bg-muted/30 p-5">
            <h2 className="font-semibold">
              WhatsApp Locale non abilitato per questa azienda
            </h2>
            <p className="text-sm text-muted-foreground">
              L’amministratore della piattaforma può abilitare il collegamento
              del numero aziendale. Quando sarà disponibile, potrai collegarlo
              da questa pagina tramite QR.
            </p>
          </div>
        )
        : restricted
        ? (
          <div className="rounded-lg border p-5 text-sm">
            Il tuo profilo può usare WhatsApp Locale dalle schede dei clienti e
            dei documenti a cui hai accesso.
          </div>
        )
        : !tab
        ? (
          <p role="status">
            Non hai i permessi per accedere alle sezioni di questa pagina.
          </p>
        )
        : tab === "conversazioni"
        ? (
          <CompanyWhatsappLocaleInbox
            key={companyId}
            companyId={companyId}
            canSchedule={queueAllowed} access={{quotes:p.canEditPreventivi,activities:p.canViewMarketingActivities,appointments:p.canViewMarketingAppointments,readOnly:p.solaLettura}}
            canViewOpportunities={p.canViewMarketingOpportunities} canViewContacts={p.canViewMarketingContacts} initialLine={params.get("line") ?? ""} canSend={canSend}
          />
        )
        : tab === "attivita"
        ? <AttivitaAiWhatsApp />
        : tab === "regia" || tab === "automazioni"
        ? (
          haOperativo
            ? (tab === "regia"
              ? <OperationalControlPage canale="openwa" />
              : <AutomazioniBotPage canale="openwa" />)
            : (
              <div className="space-y-3 rounded-xl border border-dashed p-6">
                <h2 className="font-semibold">Prima collega il numero dei cantieri</h2>
                <p className="max-w-2xl text-sm text-muted-foreground">
                  {tab === "regia"
                    ? "Qui vedi cosa fa Silvio sul numero Operativo / Cantieri: bolle lette, rapportini, segnalazioni e domande degli operai."
                    : "Qui imposti cosa fa Silvio da solo sul numero Operativo / Cantieri: il riepilogo del mattino, le cose del giorno agli operai, avvisi e promemoria."}
                </p>
                {numbersAllowed && (
                  <Button variant="outline" onClick={() => setParams({ tab: "numeri" }, { replace: true })}>
                    Collega un numero
                  </Button>
                )}
              </div>
            )
        )
        : tab === "invii"
        ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
              <p className="max-w-2xl text-sm text-muted-foreground">
                Crea un flusso con l’azione «WhatsApp Locale aziendale», scegli
                la sessione e programma testo, foto o PDF. Gli invii
                compariranno qui.
              </p>
              {(p.canViewAutomazioni || p.canViewMarketingAutomations) && (
                <Button asChild variant="outline">
                  <Link to="/azienda/automazioni">Apri Automazioni</Link>
                </Button>
              )}
            </div>
            <CompanyWhatsappLocaleQueue
              key={companyId}
              companyId={companyId}
              canCancel={access.queue}
            />
          </div>
        )
        : available
        ? (
          <><LinkWhatsAppPersonale />
          <CompanyWhatsappLocalePanel
            key={companyId}
            companyId={companyId}
            canManage={!p.solaLettura && access.configure}
            onChat={inboxAllowed ? line => setParams({tab:"conversazioni",line}) : undefined}
            onApriRegia={inboxAllowed ? () => setParams({ tab: "regia" }, { replace: true }) : undefined}
          /></>
        )
        : (
          <p className="rounded-lg border p-5 text-sm">
            {state.data?.suspended
              ? "Il servizio è sospeso. Contatta l’amministratore della piattaforma per riattivarlo."
              : "Il collegamento è disabilitato. Lo storico resta disponibile agli utenti autorizzati."}
          </p>
        )}
    </div>
  );
}
