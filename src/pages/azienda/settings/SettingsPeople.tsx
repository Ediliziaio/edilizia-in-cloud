/**
 * Pagina unificata "Persone & Accessi"
 *
 * Schede, nell'ordine in cui compaiono (gli indirizzi ?tab=… non cambiano):
 *  1. Utenti            — gestione accessi, ruoli, permessi, sicurezza
 *  2. Dipendenti        — operai + staff interno, stipendi, rapportini, ferie
 *  3. Venditori         — gestione venditori con provvigioni
 *  4. Subappaltatori    — squadre esterne + accesso campo
 *  5. Team              — team con drag-and-drop
 *  6. Commercialista    — invito + deleghe accesso studio
 *  e in «Altro»:
 *  7. Da altre aziende  — persone che entrano con un account di un'altra azienda
 *  8. Controllo accessi — chi ha accesso, chi non entra da tempo, accessi a rischio
 *  9. Modelli di permessi — gruppi di permessi pronti (solo l'amministratore)
 *
 * Chi può scrivere: utenti, venditori, dipendenti, subappaltatori, deleghe e
 * modelli li scrive solo l'amministratore (lo impone il server). «Team & Utenti —
 * Modifica» serve ai team; le squadre esterne le modifica anche chi ha
 * «Configurazione Ordini — Modifica». Gli altri vedono le schede in sola lettura,
 * con i pulsanti spenti e un avviso in cima, invece di pulsanti che rispondono
 * con un rifiuto a clic fatto.
 */

import { useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { CompanyAccessManager } from "@/components/settings/CompanyAccessManager";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { UsersConfig } from "@/components/settings/UsersConfig";
import { SalespeopleConfig } from "@/components/settings/SalespeopleConfig";
import { SubappaltatoriTab } from "@/components/settings/SubappaltatoriTab";
import { AccessGovernancePanel } from "@/components/settings/AccessGovernancePanel";
import { PermissionTemplatesManager } from "@/components/settings/PermissionTemplatesManager";
import { AccountantAccessTab } from "@/components/settings/AccountantAccessTab";
import { StudioCheTiSegue } from "@/components/settings/StudioCheTiSegue";
import { RichiesteDegliStudi } from "@/components/settings/RichiesteDegliStudi";
import { AccountantChangeRequestsQueue } from "@/components/settings/AccountantChangeRequestsQueue";
import Employees from "@/pages/azienda/Employees";
import SettingsTeams from "@/pages/azienda/settings/SettingsTeams";
import { usePermissions } from "@/hooks/usePermissions";
import { usePersoneAuthorization } from "@/hooks/usePersoneAuthorization";
import { useIsMobile } from "@/hooks/use-mobile";
import { BarraImpostazioni } from "@/components/impostazioni/BarraImpostazioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type PeopleTab = "utenti" | "accessi-azienda" | "sicurezza-accessi" | "template-permessi" | "dipendenti" | "subappaltatori" | "venditori" | "team" | "commercialista";

const VALID_TABS: PeopleTab[] = ["utenti", "accessi-azienda", "sicurezza-accessi", "template-permessi", "dipendenti", "subappaltatori", "venditori", "team", "commercialista"];

function isValidTab(tab: string | null): tab is PeopleTab {
  return VALID_TABS.includes(tab as PeopleTab);
}

/** L'avviso in cima alle schede che un non-amministratore può solo guardare. */
function AvvisoSolaLettura() {
  const t = useT();
  return (
    <Alert className="mb-4">
      <AlertDescription>
        {t("Stai guardando. Utenti, ruoli, permessi, venditori e dipendenti li cambia solo l'amministratore.")}
      </AlertDescription>
    </Alert>
  );
}

export default function SettingsPeople() {
  const t = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  const permissions = usePermissions();
  // Mobile: solo «Utenti» (chi c'è, invitare qualcuno). Dipendenti e
  // subappaltatori hanno le loro pagine; accessi da altre aziende, controllo
  // accessi, modelli di permessi, venditori, team e commercialista si
  // configurano al computer.
  const isMobile = useIsMobile();
  const [studioAperto, setStudioAperto] = useState(false);

  const isAdmin = permissions.isAdmin;
  const canViewUsers = isAdmin || permissions.canViewUsers;
  // Sopra il permesso, il «nega» di «Consultare organizzazione» (20300131024500).
  const persone = usePersoneAuthorization();
  const canViewPeople = (isAdmin || permissions.canViewSettingsPeople) && persone.read;
  const canViewAccessSecurity = canViewUsers || permissions.canViewSettingsSecurity;
  // I modelli di permessi li scrive solo l'amministratore (policy e funzione).
  const canManagePermissionTemplates = isAdmin;
  // Utenti, venditori, dipendenti, subappaltatori, deleghe: solo l'amministratore.
  const puoGestirePersone = isAdmin;
  // Dopo una decisione su uno studio, l'elenco delle deleghe si rilegge da capo.
  const [giroDeleghe, setGiroDeleghe] = useState(0);
  // Le squadre esterne le modifica anche chi ha «Configurazione Ordini — Modifica».
  const puoGestireSquadre = isAdmin || permissions.canEditSettingsOrders;
  // La scheda di una persona si apre da «Controllo accessi» a chi può vederla.
  const puoAprireScheda = (isAdmin || permissions.canViewSettingsPeople) && persone.read;

  if (permissions.isLoading || persone.loading) {
    return (
      <div role="status" className="flex items-center gap-2 py-8 text-muted-foreground text-sm">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        {t("Caricamento dei permessi…")}
      </div>
    );
  }

  if (!canViewUsers && !canViewPeople && !canViewAccessSecurity) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[40vh] gap-3 text-center">
        <p className="text-sm text-muted-foreground">{t("Non hai accesso a questa sezione.")}</p>
      </div>
    );
  }

  // Retrocompatibilità: mappa vecchi nomi tab ai nuovi
  const tabParam = searchParams.get("tab");
  // La prima scheda che si vede nella barra, nell'ordine in cui compaiono.
  const fallbackTab = (): PeopleTab => {
    if (canViewUsers) return "utenti";
    if (canViewPeople) return "dipendenti";
    if (canViewAccessSecurity) return "sicurezza-accessi";
    if (canManagePermissionTemplates) return "template-permessi";
    return "dipendenti";
  };

  const resolveDefaultTab = (): PeopleTab => {
    if (tabParam === "staff" || tabParam === "operai") return "dipendenti";
    if (tabParam === "sicurezza" || tabParam === "accessi") return "sicurezza-accessi";
    if (tabParam === "templates" || tabParam === "template") return canManagePermissionTemplates ? "template-permessi" : fallbackTab();
    if (isValidTab(tabParam)) {
      if ((tabParam === "utenti" && canViewUsers) || (tabParam === "sicurezza-accessi" && canViewAccessSecurity)) {
        return tabParam;
      }
      if ((tabParam === "accessi-azienda" || tabParam === "commercialista") && canViewUsers) {
        return tabParam;
      }
      if (tabParam === "template-permessi" && canManagePermissionTemplates) {
        return tabParam;
      }
      if (["dipendenti", "subappaltatori", "venditori", "team"].includes(tabParam) && canViewPeople) {
        return tabParam;
      }
    }
    return fallbackTab();
  };

  const activeTab = isMobile && canViewUsers ? "utenti" : resolveDefaultTab();

  const handleTabChange = (tab: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("tab", tab);
      return next;
    }, { replace: true });
  };

  // Le schede meno usate stanno in «Altro»: la riga resta di sei schede, che da
  // 640 px ci stanno tutte (con nove scorreva di lato e a 1024 metà erano fuori).
  const schedeAltro = ([
    canViewUsers && { tab: "accessi-azienda", label: t("Da altre aziende") },
    canViewAccessSecurity && { tab: "sicurezza-accessi", label: t("Controllo accessi") },
    canManagePermissionTemplates && { tab: "template-permessi", label: t("Modelli di permessi") },
  ] as const).filter(Boolean) as { tab: PeopleTab; label: string }[];

  return (
    <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full space-y-3">
      {/* Su telefono la barra c'è solo se non si è bloccati sulla scheda «Utenti»:
          chi non vede gli utenti ma vede i dipendenti prima restava sulla prima
          scheda senza modo di cambiarla. */}
      {/* Dal telefono chi vede gli utenti ha solo l'elenco; su uno schermo appena più largo le schede restano. */}
      <div className={isMobile && canViewUsers ? "max-sm:hidden" : "contents"}>
      <BarraImpostazioni schede={{
        label: t("Utenti e permessi"),
        voci: [
          ...(canViewUsers ? [{ id: "utenti", label: t("Utenti") }] : []),
          ...(canViewPeople ? [
            { id: "dipendenti", label: t("Dipendenti") }, { id: "venditori", label: t("Venditori") },
            { id: "subappaltatori", label: t("Subappaltatori") }, { id: "team", label: t("Team") },
          ] : []),
          ...(canViewUsers ? [{ id: "commercialista", label: t("Commercialista") }] : []),
        ],
        scelta: activeTab,
        onCambia: handleTabChange,
        menu: { etichetta: t("Altro"), gruppi: [{ voci: schedeAltro.map((x) => ({ id: x.tab, label: x.label })) }], onCambia: handleTabChange },
      }} />
      </div>
      <p className="text-xs text-muted-foreground">
        {activeTab === "utenti" ? t("Chi può entrare nel gestionale, con quali ruoli e permessi. La stessa persona può avere più ruoli.")
          : ["dipendenti", "subappaltatori", "venditori", "team"].includes(activeTab)
            ? t("Organizzazione delle persone e dei team. Gli accessi al gestionale si gestiscono nella scheda Utenti.")
            : t("Deleghe e controlli degli accessi: ogni scheda mantiene i propri permessi.")}
      </p>

      {canViewUsers && (
        <TabsContent value="utenti">
          {!puoGestirePersone && <AvvisoSolaLettura />}
          {/* Una frase sola, chiusa: spingeva giù l'elenco. */}
          {puoGestirePersone && (
            <details className="mb-4 rounded-lg border bg-muted/30 px-3 py-2 text-sm max-sm:hidden">
              <summary className="cursor-pointer font-medium">{t("Una persona può avere più ruoli")}</summary>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {t("Un impiegato che fa anche il venditore? Apri il menu")} <strong>⋮</strong> {t("sulla sua riga e scegli")}{" "}
                <em>{t("«Diventa Venditore»")}</em>{t(": comparirà nel calendario, negli elenchi dei venditori e nelle provvigioni.")}
              </p>
            </details>
          )}
          {puoGestirePersone && isMobile && <details className="mb-3 rounded-xl border p-3" onToggle={e=>setStudioAperto(e.currentTarget.open)}>
            <summary className="cursor-pointer font-semibold">{t("Documenti e messaggi dello studio")}</summary>
            {studioAperto && <div className="mt-3 space-y-3"><StudioCheTiSegue /></div>}
          </details>}
          <UsersConfig />
        </TabsContent>
      )}

      {canViewPeople && (
        <TabsContent value="dipendenti">
          {!puoGestirePersone && <AvvisoSolaLettura />}
          <Employees soloLettura={!puoGestirePersone} soloLetturaSquadre={!puoGestireSquadre} />
        </TabsContent>
      )}

      {canViewPeople && (
        <TabsContent value="venditori">
          {!puoGestirePersone && <AvvisoSolaLettura />}
          <SalespeopleConfig soloLettura={!puoGestirePersone} />
        </TabsContent>
      )}

      {canViewPeople && (
        <TabsContent value="subappaltatori">
          {!puoGestirePersone && <AvvisoSolaLettura />}
          <SubappaltatoriTab soloLettura={!puoGestirePersone} />
        </TabsContent>
      )}

      {canViewPeople && (
        <TabsContent value="team">
          <SettingsTeams />
        </TabsContent>
      )}

      {canViewUsers && (
        <TabsContent value="commercialista" className="space-y-4">
          {!puoGestirePersone && <AvvisoSolaLettura />}
          {puoGestirePersone && <RichiesteDegliStudi onCambio={() => setGiroDeleghe((g) => g + 1)} />}
          {puoGestirePersone && <StudioCheTiSegue />}
          <AccountantChangeRequestsQueue />
          <AccountantAccessTab key={giroDeleghe} soloLettura={!puoGestirePersone} />
        </TabsContent>
      )}

      {canViewUsers && (
        <TabsContent value="accessi-azienda">
          {!puoGestirePersone && <AvvisoSolaLettura />}
          <CompanyAccessManager soloLettura={!puoGestirePersone} />
        </TabsContent>
      )}

      {canViewAccessSecurity && (
        <TabsContent value="sicurezza-accessi">
          <AccessGovernancePanel puoAprireScheda={puoAprireScheda} />
        </TabsContent>
      )}

      {canManagePermissionTemplates && (
        <TabsContent value="template-permessi">
          <PermissionTemplatesManager />
        </TabsContent>
      )}
    </Tabs>
  );
}
