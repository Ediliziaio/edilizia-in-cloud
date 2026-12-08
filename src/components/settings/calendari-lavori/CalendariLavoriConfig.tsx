/**
 * Impostazioni → Calendari lavori (le squadre di posa e i loro calendari). Stessa struttura della pagina dei calendari
 * marketing, ma qui i calendari sono le squadre di posa e il calendario di tutte le pose, ognuno collegato a un calendario
 * Google dell'account aziendale.
 *
 * Perché un'altra pagina e non un tab in più là: là un calendario è UNA persona
 * con il SUO Google; qui è una squadra con un calendario dell'account
 * aziendale. Modelli diversi, pagine diverse.
 *
 * Due schede: «Squadre» (la cosa che si viene a fare) e «Google Calendar» (l'account, il calendario di tutte le pose, i
 * calendari del team). Prima erano tre («Squadre», «Calendari standard», «Collegamenti»): i vecchi indirizzi
 * `?tab=standard` e `?tab=collegamenti` aprono la scheda «Google Calendar».
 */
import { useSearchParams } from "react-router-dom";
import { HardHat, CalendarDays, AlertTriangle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AvvisoSolaLetturaImpostazioni } from "@/components/impostazioni/AvvisoSolaLetturaImpostazioni";
import GoogleCalendarConnectionTab from "@/components/settings/GoogleCalendarConnectionTab";
import { CalendariDelTeam } from "@/components/integrations/CompanyCalendarsOverview";
import { SquadreTab } from "./SquadreTab";
import { CalendariStandardTab } from "./CalendariStandardTab";
import { RisorseCollegate } from "./RisorseCollegate";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";

const TABS = ["squadre", "google"] as const;
type Tab = (typeof TABS)[number];
/** Le schede di prima: stesso contenuto, ora tutto in «Google Calendar». */
const SCHEDE_DI_PRIMA: Record<string, Tab> = {
  standard: "google",
  collegamenti: "google",
};

function schedaDaIndirizzo(richiesto: string): Tab {
  if ((TABS as readonly string[]).includes(richiesto)) return richiesto as Tab;
  return SCHEDE_DI_PRIMA[richiesto] ?? "squadre";
}

export default function CalendariLavoriConfig() {
  const t = useT();
  const { effectiveCompany } = useAuth();
  if (!effectiveCompany?.id) return <Alert><AlertDescription>{t("Seleziona un’azienda per consultare squadre e calendari lavori.")}</AlertDescription></Alert>;
  return <CalendariLavoriAzienda key={effectiveCompany.id} />;
}

function CalendariLavoriAzienda() {
  const t = useT();
  const { role } = useAuth();
  const permissions = usePermissions();
  // Stessa regola della RLS: admin o staff con la modifica delle impostazioni commesse.
  const canManage =
    !permissions.isLoading &&
    (role === "company_admin" ||
      role === "super_admin" ||
      permissions.canEditSettingsOrders) && !azioneNegata(permissions, "can_view_settings_orders.6", false);
  const [params, setParams] = useSearchParams();
  const tab = schedaDaIndirizzo(params.get("tab") ?? "");

  return (
    <div className="w-full min-w-0 space-y-4" data-testid="calendari-lavori-pagina">
      {!permissions.isLoading && !canManage && (
        <AvvisoSolaLetturaImpostazioni permesso="Configurazione Ordini" />
      )}
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,2.15fr)_minmax(0,1fr)]">


      <Tabs
        value={tab}
        onValueChange={(v) =>
          setParams((prev) => {
            const next = new URLSearchParams(prev);
            next.set("tab", v);
            return next;
          })
        }
      >
        <TabsList className="grid h-auto w-full grid-cols-2 gap-1">
          <TabsTrigger
            value="squadre"
            className="min-w-0 gap-1 px-1 text-xs sm:gap-2 sm:text-sm"
          >
            <HardHat className="h-4 w-4" />
            {t("Squadre")}
          </TabsTrigger>
          <TabsTrigger
            value="google"
            className="min-w-0 gap-1 px-1 text-xs sm:gap-2 sm:text-sm"
          >
            <CalendarDays className="h-4 w-4" />
            {t("Google Calendar")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="squadre" className="mt-4">
          <SquadreTab canManage={canManage} compact />
        </TabsContent>

        <TabsContent value="google" className="mt-4 space-y-4">
          <div className="grid items-start gap-4">
          <section
            aria-labelledby="google-account-titolo"
            className="space-y-3 rounded-lg border bg-card p-4"
          >
            <div>
              <h2
                id="google-account-titolo"
                className="text-base font-semibold leading-tight"
              >
                {t("Account Google")}
              </h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {t("L'account Google dell'azienda per le squadre. Il tuo calendario personale si collega dal tuo profilo.")}
              </p>
            </div>
            <Alert>
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>
                {t("L'account Google con i calendari delle squadre va collegato con l'utente titolare, non con chi domani potrebbe non esserci: se quella persona esce o cambia password, la sincronizzazione si ferma.")}
              </AlertDescription>
            </Alert>
            <GoogleCalendarConnectionTab ambito="lavori" />
          </section>

          <section aria-labelledby="google-pose-titolo" className="space-y-3 rounded-lg border bg-card p-4">
            <div>
              <h2
                id="google-pose-titolo"
                className="text-base font-semibold leading-tight"
              >
                {t("Calendario di tutte le pose")}
              </h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {t("Un solo calendario Google dove finiscono le pose di tutte le squadre. È facoltativo.")}
              </p>
            </div>
            <CalendariStandardTab canManage={canManage} />
          </section>

          </div>
          <details className="rounded-lg border bg-card">
            <summary className="cursor-pointer px-4 py-3">
              <h2 className="inline text-base font-semibold leading-tight">
                {t("Calendari collegati dal team")}
              </h2>
            </summary>
            <div className="space-y-2 border-t px-4 py-3">
              <p className="text-xs text-muted-foreground">
                {t("Ogni persona collega il proprio calendario dal suo profilo: qui vedi chi l'ha fatto e con quale indirizzo.")}
              </p>
              <CalendariDelTeam />
            </div>
          </details>
        </TabsContent>
      </Tabs>
      <aside className="min-w-0" aria-label={t("Collegamenti tra risorse e calendari")}>
        <RisorseCollegate compact
        vedeCalendario={!permissions.isLoading && permissions.canViewCalendar}
        vedeCommesse={!permissions.isLoading && permissions.canViewOrders}
      />
      </aside>
      </div>
    </div>
  );
}
