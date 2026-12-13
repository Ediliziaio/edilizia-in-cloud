import { RenderAiAzione } from "@/components/render/RenderAiAzione";
import { canEnterConversations, canEnterLocale } from "@/lib/authorization/whatsappNavigation";
import { canEnterBomLibrary } from "@/lib/authorization/navigationAccess";
import { CompanyEmailActions } from "@/contexts/EmailActionsContext";
import { canEnterEmail, canEnterEmailPreferences, canEnterEmailDomain, canEnterEmailDelivery, canEnterEmailConfirmations, canEnterEmailRules, canEnterEmailCleanup, canEnterMarketingEmail } from "@/lib/authorization/emailAccess";
import { canEnterWorkDiary } from "@/lib/authorization/workReportAccess";
import { canEnterBilling } from "@/lib/authorization/billingAccess";
import { canEnterSms } from "@/lib/authorization/smsAccess";
import { canEnterLedger } from "@/lib/authorization/ledgerAccess";
import { SoloDaTabletOComputer } from "@/components/shared/SoloDaTabletOComputer";
import { type ReactNode } from "react";
// Le pagine si caricano col ritentativo: dopo un deploy i chunk vecchi non
// esistono più e senza questo la pagina va in errore (vedi lazyWithRetry).
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { centralinoCallbackHref } from "@/lib/centralinoNavigation";
import { Route, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";
// Estratti in ./company/_shared (MP-CLN-001): importati QUI in testa e non a
// meta' file, altrimenti la regola no-use-before-define (che tiene lontani i
// "Cannot access before initialization" nei componenti) segnala un falso positivo.
import { COMPANY_ROLES, withCompanyPermission } from "./company/_shared";
import { AcquistiDaFareRedirect } from "./company/AcquistiDaFareRedirect";
import { LegacyPlanimetrieRedirect } from "./company/LegacyPlanimetrieRedirect";
import { ModificaPreventivoStorico, NuovoPreventivoUnificato } from "./company/PreventiviStorici";
import { CommessaClienteGuard } from "./company/CommessaClienteGuard";
import { SopralluoghiListRedirect } from "./company/SopralluoghiListRedirect";
import type { Permissions } from "@/hooks/usePermissions";
import { canEnterLocationSettings } from "@/lib/authorization/locationAccess";
import { canEnterHrSites } from "@/lib/authorization/hrSitesAccess";
import { canEnterQrSettings } from "@/lib/authorization/qrSettingsAccess";
import { canEnterOrderCreation, canEnterOrderEditing, canEnterOrderConsultation, canEnterOrderList } from "@/lib/authorization/orderAccess";
import { canAccessMediaLibrary } from "@/lib/mediaLibrary";
import { useAuth, COMPANY_CHOSEN_KEY } from "@/contexts/AuthContext";

/** Redirect /azienda/interventi/:id → /azienda/assistenza/:id (unificazione) */
function InterventoDetailRedirect() {
  const { id } = useParams();
  return <Navigate to={`/azienda/assistenza/${id ?? ""}`} replace />;
}

/** Redirect /azienda/interventi/:id/chiudi → /azienda/assistenza/:id/chiudi */
function InterventoChiusuraRedirect() {
  const { id } = useParams();
  return <Navigate to={`/azienda/assistenza/${id ?? ""}/chiudi`} replace />;
}

/** Redirect legacy /azienda/commesse/* → /azienda/ordini/* */
function LegacyCommessaRedirect() {
  const { id } = useParams();
  const location = useLocation();
  return <Navigate to={`${id ? `/azienda/ordini/${id}` : "/azienda/ordini"}${location.search}`} replace />;
}

function LegacyCommessaDiaryRedirect() {
  const { id } = useParams();
  const location = useLocation();
  return <Navigate to={`${id ? `/azienda/ordini/${id}/diario` : "/azienda/ordini"}${location.search}`} replace />;
}

function LegacyCommessaEditRedirect() {
  const { id } = useParams();
  const location = useLocation();
  return <Navigate to={`${id ? `/azienda/ordini/${id}/modifica` : "/azienda/ordini"}${location.search}`} replace />;
}

/** Il vecchio dettaglio di una fattura in `invoices`: ora è lo stesso dettaglio dell'hub. */
function RimandoFatturaImportata() {
  const { id } = useParams();
  const location = useLocation();
  return <Navigate to={`/azienda/documenti/importata/${id ?? ""}${location.search}${location.hash}`} replace />;
}

/** Un indirizzo vecchio che porta al nuovo tenendo i parametri (?tab, ?q…) e l'ancora. */
/** Il vecchio «Calendario CRM»: ora è il calendario unico, scheda «Commerciali». */
function RimandoConParametri({ to }: { to: string }) {
  const location = useLocation();
  return <Navigate to={`${to}${location.search}${location.hash}`} replace />;
}

/** Sales OS è la scheda «Oggi» di Reportistica (25/11/2026). Il vecchio «?tab=» era la
 *  scheda interna di Sales OS: diventa «?vista=»; periodo e pipeline restano. */
function RimandoSalesOs() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const vista = params.get("tab");
  params.delete("tab");
  if (vista) params.set("vista", vista);
  const resto = params.toString();
  return <Navigate to={`/azienda/marketing/reportistica?tab=oggi${resto ? `&${resto}` : ""}${location.hash}`} replace />;
}

/** Commesse e acquisti: ci entra anche chi ha solo il permesso «Ufficio acquisti». */
const VerificaRenderCompleta = import.meta.env.DEV ? lazy(() => import("../../dev/render-verifica/VerificaRender")) : (): null => null;

const vedeOrdiniOAcquisti = (p: Permissions) => p.canViewOrders || p.canManagePurchasing;

function addSearch(path: string, search: string) {
  if (!search) return path;
  return `${path}${path.includes("?") ? "&" : "?"}${search.replace(/^\?/, "")}`;
}

function CommercialistaWriteGuard({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback: string;
}) {
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  if (searchParams.get("commercialistaMode") === "1") {
    return <Navigate to={addSearch(fallback, location.search)} replace />;
  }
  return <>{children}</>;
}

function CommercialistaPermissionScope({
  permission,
  children,
  consenti,
}: {
  permission: Parameters<typeof withCompanyPermission>[0];
  children: ReactNode;
  consenti?: (permissions: Permissions) => boolean;
}) {
  const location = useLocation();
  const { role, userRoles } = useAuth();
  const searchParams = new URLSearchParams(location.search);
  // Il parametro nell'URL NON è una credenziale: fino al 20/09/2026 bastava
  // aggiungere ?commercialistaMode=1 a un indirizzo /azienda/... per saltare del
  // tutto il controllo dei permessi. Lo onoriamo solo a chi il commercialista lo
  // è davvero; per tutti gli altri vale il permesso della pagina.
  const eCommercialista = role === "accountant" || (userRoles ?? []).includes("accountant");
  if (searchParams.get("commercialistaMode") === "1" && eCommercialista) {
    return <>{children}</>;
  }
  return <>{withCompanyPermission(permission, children, consenti)}</>;
}

function withCompanyPermissionOrCommercialista(
  permission: Parameters<typeof withCompanyPermission>[0],
  element: ReactNode,
  consenti?: (permissions: Permissions) => boolean,
) {
  return (
    <CommercialistaPermissionScope permission={permission} consenti={consenti}>
      {element}
    </CommercialistaPermissionScope>
  );
}

function CommercialistaOrderEditGuard({ children }: { children: ReactNode }) {
  const { id } = useParams();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  if (searchParams.get("commercialistaMode") === "1") {
    return <Navigate to={addSearch(id ? `/azienda/ordini/${id}` : "/azienda/ordini", location.search)} replace />;
  }
  return <>{children}</>;
}

function CommercialistaDocumentEditorGuard({ children }: { children: ReactNode }) {
  const { id } = useParams();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  if (searchParams.get("commercialistaMode") === "1") {
    return <Navigate to={addSearch(id ? `/azienda/documenti/${id}/dettaglio` : "/azienda/documenti", location.search)} replace />;
  }
  return <>{children}</>;
}
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { FeatureRoute } from "@/components/auth/FeatureRoute";
// RequireCompanyPermission + CompanyPermissionKey usati via ./company/_shared
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { CompanyLayout } from "@/components/layouts/CompanyLayout";
import { LinguaCampoProvider } from "@/lib/campo/lingua/LinguaCampo";
import { SoloTabletDesktop } from "@/components/layouts/SoloTabletDesktop";
import { SilvioInternoGate } from "@/components/silvio/SilvioInternoGate";

// Company pages
const SettingsLayout = lazy(() => import("@/components/layouts/SettingsLayout"));
const GareAppalti = lazy(() => import("@/pages/azienda/GareAppalti"));
const CompanyDashboard = lazy(() => import("@/pages/azienda/CompanyDashboard"));
const UpgradePage = lazy(() => import("@/pages/azienda/UpgradePage"));
const DemoPreviewShowcase = lazy(() => import("@/pages/azienda/DemoPreviewShowcase"));
const SettingsIndexRoute = lazy(() => import("@/pages/azienda/settings/SettingsIndexRoute"));
const CruscottoAziendale = lazy(() => import("@/pages/azienda/CruscottoAziendale"));
const CruscottoHub = lazy(() => import("@/pages/azienda/CruscottoHub"));
const CruscottoDashboardPage = lazy(() => import("@/pages/azienda/CruscottoDashboardPage"));
const DashboardsList = lazy(() => import("@/pages/azienda/dashboards/DashboardsList"));
const DashboardView = lazy(() => import("@/pages/azienda/dashboards/DashboardView"));
const DashboardBuilder = lazy(() => import("@/pages/azienda/dashboards/DashboardBuilder"));
const SettingsProfile = lazy(() => import("@/pages/azienda/settings/SettingsProfile"));
const SettingsCatalog = lazy(() => import("@/pages/azienda/settings/SettingsCatalog"));
const SettingsCatalogoRender = lazy(() => import("@/pages/azienda/settings/SettingsCatalogoRender"));
const SettingsCatalogImport = lazy(() => import("@/pages/azienda/settings/SettingsCatalogImport"));
const SettingsFamilyEditor = lazy(() => import("@/pages/azienda/settings/SettingsFamilyEditor"));
const SettingsBundle = lazy(() => import("@/pages/azienda/settings/SettingsBundle"));
const SettingsOrderStatus = lazy(() => import("@/pages/azienda/settings/SettingsOrderStatus"));
const SettingsPipelines = lazy(() => import("@/pages/azienda/settings/SettingsPipelines"));
const SettingsSuppliers = lazy(() => import("@/pages/azienda/settings/SettingsSuppliers"));
const SettingsQrCodici = lazy(() => import("@/pages/azienda/settings/SettingsQrCodici"));
// SettingsUsers, SettingsSalespeople, SettingsStaff, SettingsTeams → rimpiazzati da SettingsPeople
// SettingsSecurity, SettingsSecurityDashboard, SettingsActivityLog, SettingsPrivacy → rimpiazzati da SettingsSecurityHub
const SettingsUserDetail = lazy(() => import("@/pages/azienda/settings/SettingsUserDetail"));
const SettingsSedi = lazy(() => import("@/pages/azienda/settings/SettingsSedi"));
const SettingsDelegatedPermissions = lazy(() => import("@/pages/azienda/settings/SettingsDelegatedPermissions"));
const SettingsDocumentiAzienda = lazy(() => import("@/pages/azienda/settings/SettingsDocumentiAzienda"));
const SettingsPeople = lazy(() => import("@/pages/azienda/settings/SettingsPeople"));
const SettingsSecurityHub = lazy(() => import("@/pages/azienda/settings/SettingsSecurityHub"));
const SettingsEsportaDati = lazy(() => import("@/pages/azienda/settings/SettingsEsportaDati"));
const SettingsTags = lazy(() => import("@/pages/azienda/settings/SettingsTags"));
const SettingsCartelleDocumenti = lazy(() => import("@/pages/azienda/settings/SettingsCartelleDocumenti"));
const SettingsMotiviPerdita = lazy(() => import("@/pages/azienda/settings/SettingsMotiviPerdita"));
const SettingsCustomFields = lazy(() => import("@/pages/azienda/settings/SettingsCustomFields"));
const SettingsMarketingCalendars = lazy(() => import("@/pages/azienda/settings/SettingsMarketingCalendars"));
const SettingsCalendariLavori = lazy(() => import("@/pages/azienda/settings/SettingsCalendariLavori"));
const ModalitaOperativa = lazy(() => import("@/components/programmazione/Modalita"));
const SettingsRapportiniCantiere = lazy(() => import("@/pages/azienda/settings/SettingsRapportiniCantiere"));
const SettingsModelliFasi = lazy(() => import("@/pages/azienda/settings/SettingsModelliFasi"));
const SettingsModelliPagamento = lazy(() => import("@/pages/azienda/settings/SettingsModelliPagamento"));
const SettingsCommesseGenerali = lazy(() => import("@/pages/azienda/settings/SettingsCommesseGenerali"));
const SettingsAcquistiMateriali = lazy(() => import("@/pages/azienda/settings/SettingsAcquistiMateriali"));
const SettingsIntegrations = lazy(() => import("@/pages/azienda/settings/SettingsIntegrations"));
const SettingsDaApprovare = lazy(() => import("@/pages/azienda/settings/SettingsDaApprovare"));
const SettingsWhatsAppBot = lazy(() => import("@/pages/azienda/settings/SettingsWhatsAppBot"));
const SettingsCostCategories = lazy(() => import("@/pages/azienda/settings/SettingsCostCategories"));
const SettingsFinanceAutomation = lazy(() => import("@/pages/azienda/settings/SettingsFinanceAutomation"));
const SettingsCreditsRedirect = lazy(() => import("@/pages/azienda/settings/SettingsCreditsRedirect"));
const SettingsModelliPdf = lazy(() => import("@/pages/azienda/settings/SettingsModelliPdf"));
const SettingsQuoteTemplates = lazy(() => import("@/pages/azienda/settings/SettingsQuoteTemplates/ModelliPreventivi"));
const AITestLab = lazy(() => import("@/pages/azienda/settings/AITestLab"));
const SettingsFirmaElettronica = lazy(() => import("@/pages/azienda/settings/SettingsFirmaElettronica"));
const SettingsTariffe = lazy(() => import("@/pages/azienda/settings/SettingsTariffe"));
const SettingsFinanziamenti = lazy(() => import("@/pages/azienda/settings/SettingsFinanziamenti"));
const SettingsFinanziamentiNuova = lazy(() => import("@/pages/azienda/settings/SettingsFinanziamentiNuova"));
const SettingsFinanziamentiDetail = lazy(() => import("@/pages/azienda/settings/SettingsFinanziamentiDetail"));
const SettingsFinanziamentiCalcolatore = lazy(() => import("@/pages/azienda/settings/SettingsFinanziamentiCalcolatore"));
// Modulo Fotovoltaico (gated da feature flag modulo_fotovoltaico_attivo)
const FotovoltaicoIndex = () => <Navigate to="/azienda/marketing/preventivi" replace />; // hub di modulo ritirato: si va all'elenco unico
const FotovoltaicoWizard = lazy(() => import("@/pages/azienda/fotovoltaico/FotovoltaicoWizard"));
const ComponentiFv = lazy(() => import("@/pages/azienda/fotovoltaico/ComponentiFv"));
const FotovoltaicoDettaglio = lazy(() => import("@/pages/azienda/fotovoltaico/FotovoltaicoDettaglio"));
// Modulo Preventivatore Serramenti
const SerramentiIndex = () => <Navigate to="/azienda/marketing/preventivi" replace />; // hub di modulo ritirato: si va all'elenco unico
const SerramentiWizard = lazy(() => import("@/pages/azienda/serramenti/SerramentiWizard"));
// Modulo Ristrutturazione (permesso + modulo nel piano, come gli altri)
const RistrutturazioneIndex = () => <Navigate to="/azienda/marketing/preventivi" replace />; // hub di modulo ritirato: si va all'elenco unico
const RistrutturazioneWizard = lazy(() => import("@/pages/azienda/ristrutturazione/RistrutturazioneWizard"));
const RistrutturazioneListino = lazy(() => import("@/pages/azienda/ristrutturazione/RistrutturazioneListino"));
// Modulo Bagni (clone Ristrutturazione; permesso + modulo nel piano)
const BagniIndex = () => <Navigate to="/azienda/marketing/preventivi" replace />; // hub di modulo ritirato: si va all'elenco unico
const BagniWizard = lazy(() => import("@/pages/azienda/bagni/BagniWizard"));
const BagniListino = lazy(() => import("@/pages/azienda/bagni/BagniListino"));
// Modulo Tetti (clone Ristrutturazione; permesso + modulo nel piano)
const TettiIndex = () => <Navigate to="/azienda/marketing/preventivi" replace />; // hub di modulo ritirato: si va all'elenco unico
const TettiWizard = lazy(() => import("@/pages/azienda/tetti/TettiWizard"));
const TettiListino = lazy(() => import("@/pages/azienda/tetti/TettiListino"));
// Modulo Climatizzazione (clone Ristrutturazione; permesso + modulo nel piano)
const ClimatizzazioneIndex = () => <Navigate to="/azienda/marketing/preventivi" replace />; // hub di modulo ritirato: si va all'elenco unico
const ClimatizzazioneWizard = lazy(() => import("@/pages/azienda/climatizzazione/ClimatizzazioneWizard"));
const ClimatizzazioneListino = lazy(() => import("@/pages/azienda/climatizzazione/ClimatizzazioneListino"));
// Modulo Elettrico/Domotica (clone Ristrutturazione; permesso + modulo nel piano)
const ElettricoIndex = () => <Navigate to="/azienda/marketing/preventivi" replace />; // hub di modulo ritirato: si va all'elenco unico
const ElettricoWizard = lazy(() => import("@/pages/azienda/elettrico/ElettricoWizard"));
const ElettricoListino = lazy(() => import("@/pages/azienda/elettrico/ElettricoListino"));
// Modulo Termoidraulico (clone Ristrutturazione; permesso + modulo nel piano)
const TermoidraulicoIndex = () => <Navigate to="/azienda/marketing/preventivi" replace />; // hub di modulo ritirato: si va all'elenco unico
const TermoidraulicoWizard = lazy(() => import("@/pages/azienda/termoidraulico/TermoidraulicoWizard"));
const TermoidraulicoListino = lazy(() => import("@/pages/azienda/termoidraulico/TermoidraulicoListino"));
// Modulo Pavimenti & Resine (clone Ristrutturazione; permesso + modulo nel piano)
const PavimentiIndex = () => <Navigate to="/azienda/marketing/preventivi" replace />; // hub di modulo ritirato: si va all'elenco unico
const PavimentiWizard = lazy(() => import("@/pages/azienda/pavimenti/PavimentiWizard"));
const PavimentiListino = lazy(() => import("@/pages/azienda/pavimenti/PavimentiListino"));
// Modulo Piscine (clone Ristrutturazione; permesso + modulo nel piano)
const PiscineIndex = () => <Navigate to="/azienda/marketing/preventivi" replace />; // hub di modulo ritirato: si va all'elenco unico
const PiscineWizard = lazy(() => import("@/pages/azienda/piscine/PiscineWizard"));
const PiscineListino = lazy(() => import("@/pages/azienda/piscine/PiscineListino"));
const ListiniFornitoriPage = lazy(() =>
  import("@/features/serramenti-listini").then((m) => ({ default: m.ListiniFornitoriPage })),
);
const MatriceListiniPage = lazy(() =>
  import("@/features/serramenti-listini").then((m) => ({ default: m.MatriceListiniPage })),
);
const SettingsMargini = lazy(() => import("@/pages/azienda/settings/SettingsMargini"));
const SettingsApprovazioni = lazy(() => import("@/pages/azienda/settings/SettingsApprovazioni"));
const SettingsAutomazioni = lazy(() => import("@/pages/azienda/settings/SettingsAutomazioni"));
const SettingsScontistica = lazy(() => import("@/pages/azienda/settings/SettingsScontistica"));
const SettingsApiKeys = lazy(() => import("@/pages/azienda/settings/SettingsApiKeys"));
const SettingsWebhooks = lazy(() => import("@/pages/azienda/settings/SettingsWebhooks"));
const SettingsEmailDomain = lazy(() => import("@/pages/azienda/settings/SettingsEmailDomain"));
const SettingsEmailPreferences = lazy(() => import("@/pages/azienda/settings/SettingsEmailPreferences"));
const EmailDeliveryPage = lazy(() => import("@/pages/azienda/email/EmailDeliveryPage"));
const SettingsBranding = lazy(() => import("@/pages/azienda/settings/SettingsBranding"));
// v8.6.57 — Wrapper unificato Fatturazione (tab provider esterni + nativa SDI)
const SettingsFatturazioneUnified = lazy(() => import("@/pages/azienda/settings/SettingsFatturazioneUnified"));
// «Posta inviata» (30/11/2026): i documenti mandati ai clienti, con esito e allegato.
const PostaInviata = lazy(() => import("@/pages/azienda/fatturazione/PostaInviata"));
const SettingsBanca = lazy(() => import("@/pages/azienda/settings/SettingsBanca"));
const SettingsSubscriptionBilling = lazy(() => import("@/pages/azienda/settings/SettingsSubscriptionBilling"));
// Apple Guideline 3.1.1 — su iOS native (Capacitor) nascondiamo upgrade/billing
// e mostriamo schermata che reindirizza al sito web.
const IosBillingBlocked = lazy(() => import("@/components/billing/IosBillingBlocked"));
import { isIOS as isIOSNativePlatform } from "@/lib/mobile/platform";
const SettingsFormBuilder = lazy(() => import("@/pages/azienda/settings/SettingsFormBuilder"));
const SettingsPhoneNumbers = lazy(() => import("@/pages/azienda/settings/SettingsPhoneNumbers"));
const OrdersList = lazy(() => import("@/pages/azienda/OrdersList"));
const CreateOrder = lazy(() => import("@/pages/azienda/CreateOrder"));
const CreateLavoroAppaltatore = lazy(() => import("@/pages/azienda/CreateLavoroAppaltatore"));
const SimulatoreOperazione = lazy(() => import("@/pages/azienda/SimulatoreOperazione"));
const CommittenteDetail = lazy(() => import("@/pages/azienda/CommittenteDetail"));
const ContrattoCommittentePagina = lazy(() => import("@/pages/azienda/ContrattoCommittentePagina"));
const NumeriAppalto = lazy(() => import("@/pages/azienda/NumeriAppalto"));
const OrderDetail = lazy(() => import("@/pages/azienda/OrderDetail"));
const OrderDiaryPage = lazy(() => import("@/pages/azienda/OrderDiaryPage"));
const EditOrder = lazy(() => import("@/pages/azienda/EditOrder"));
const CustomersList = lazy(() => import("@/pages/azienda/CustomersList"));
const CreateCustomer = lazy(() => import("@/pages/azienda/CreateCustomer"));
const CompanyCustomerDetail = lazy(() => import("@/pages/azienda/CompanyCustomerDetail"));
const CashFlowForecast = lazy(() => import("@/pages/azienda/CashFlowForecast"));
const Warehouse = lazy(() => import("@/pages/azienda/Warehouse"));
const WarehouseManager = lazy(() => import("@/pages/azienda/WarehouseManager"));
const ManodoperaPage = lazy(() => import("@/pages/azienda/manodopera/ManodoperaPage"));
const OperaioDetail = lazy(() => import("@/pages/azienda/manodopera/OperaioDetail"));
const MezzoDetail = lazy(() => import("@/pages/azienda/MezzoDetail"));
const MezziInventario = lazy(() => import("@/pages/azienda/MezziInventario"));
const CompanyCosts = lazy(() => import("@/pages/azienda/CompanyCosts"));
const AnalisiAcquisti = lazy(() => import("@/pages/azienda/AnalisiAcquisti"));
const FabbisognoMateriali = lazy(() => import("@/pages/azienda/FabbisognoMateriali"));
// Un solo «Calendario» (23/11/2026): sceglie tra lavori e commerciali secondo chi guarda.
const CalendarioUnico = lazy(() => import("@/pages/azienda/CalendarioUnico"));
const UnifiedTasks = lazy(() => import("@/pages/azienda/UnifiedTasks"));
const AttivitaStaff = lazy(() => import("@/pages/azienda/AttivitaStaff"));

/**
 * AttivitaRouter — mostra la pagina corretta in base al ruolo.
 * Ruoli operativi d'azienda (admin, ufficio, venditore, call center, operaio,
 * subappaltatore) → AttivitaStaff: dashboard PERSONALE (meteo, calendario a
 * layer per ruolo, le proprie task; team solo con can_view_team_tasks/admin).
 * Altri ruoli (accountant, piattaforma in impersonificazione, …) → UnifiedTasks
 * (task manager completo).
 */
function AttivitaRouter() {
  const { role } = useAuth();
  const [params] = useSearchParams();
  const STAFF_ROLES = ["company_admin", "company_staff", "salesperson", "call_center", "employee", "subcontractor"] as const;
  if (params.get("tab") === "richiami") {
    return <Navigate to={centralinoCallbackHref(params.get("richiamo") ?? undefined)} replace />;
  }
  if (STAFF_ROLES.includes(role as typeof STAFF_ROLES[number])) return <AttivitaStaff />;
  return <UnifiedTasks />;
}
// GlobalErrors rendered as tab inside OrdersList — lazy import removed
// MP-CLEANUP: MessagingBeta rimosso — dominio "Messaggi Esterni" eliminato.
const AutomazioniUnified = lazy(() => import("@/pages/azienda/AutomazioniUnified"));
const AgentiAIPage = lazy(() => import("@/pages/azienda/AgentiAIPage"));
const AgentDetailPage = lazy(() => import("@/pages/azienda/AgentDetailPage"));
const Centralino = lazy(() => import("@/pages/azienda/Centralino"));

function CentralinoRouter() {
  const [params] = useSearchParams();
  if (params.get("tab") === "richiami") {
    return withCompanyPermission("canViewOrders", <Centralino />, permissions => permissions.isAdmin || permissions.canViewOrders);
  }
  return withCompanyPermission("canViewMarketingAiAgent", <FeatureRoute featureKey="ai_agents"><Centralino /></FeatureRoute>);
}
const RenderCategoryHub = lazy(() => import("@/pages/azienda/RenderCategoryHub"));
const RenderHub = lazy(() => import("@/pages/azienda/RenderHub"));
const RenderNew = lazy(() => import("@/pages/azienda/RenderNewV2"));
const RenderGallery = lazy(() => import("@/pages/azienda/RenderGallery"));
const RenderGalleryDetail = lazy(() => import("@/pages/azienda/RenderGalleryDetail"));
const RenderBagnoHub = lazy(() => import("@/pages/azienda/RenderBagnoHub"));
const RenderBagnoNew = lazy(() => import("@/pages/azienda/RenderBagnoNew"));
const RenderBagnoGallery = lazy(() => import("@/pages/azienda/RenderBagnoGallery"));
const RenderBagnoGalleryDetail = lazy(() => import("@/pages/azienda/RenderBagnoGalleryDetail"));
const RenderPavimentoHub = lazy(() => import("@/pages/azienda/RenderPavimentoHub"));
const RenderPavimentoNew = lazy(() => import("@/pages/azienda/RenderPavimentoNew"));
const RenderPavimentoGallery = lazy(() => import("@/pages/azienda/RenderPavimentoGallery"));
const RenderPavimentoGalleryDetail = lazy(() => import("@/pages/azienda/RenderPavimentoGalleryDetail"));
const RenderFacciataHub = lazy(() => import("@/pages/azienda/RenderFacciataHub"));
const RenderFacciataNew = lazy(() => import("@/pages/azienda/RenderFacciataNew"));
const RenderFacciataGallery = lazy(() => import("@/pages/azienda/RenderFacciataGallery"));
const RenderFacciataGalleryDetail = lazy(() => import("@/pages/azienda/RenderFacciataGalleryDetail"));
const RenderPersianeHub = lazy(() => import("@/pages/azienda/RenderPersianeHub"));
const RenderPersianeNew = lazy(() => import("@/pages/azienda/RenderPersianeNew"));
const RenderPersianeGallery = lazy(() => import("@/pages/azienda/RenderPersianeGallery"));
const RenderPersianeGalleryDetail = lazy(() => import("@/pages/azienda/RenderPersianeGalleryDetail"));
const RenderTettoHub = lazy(() => import("@/pages/azienda/RenderTettoHub"));
const RenderTettoNew = lazy(() => import("@/pages/azienda/RenderTettoNew"));
const RenderTettoGallery = lazy(() => import("@/pages/azienda/RenderTettoGallery"));
const RenderTettoGalleryDetail = lazy(() => import("@/pages/azienda/RenderTettoGalleryDetail"));
const RenderPergoleHub = lazy(() => import("@/pages/azienda/RenderPergoleHub"));
const RenderPergoleNew = lazy(() => import("@/pages/azienda/RenderPergoleNew"));
const RenderPergoleGallery = lazy(() => import("@/pages/azienda/RenderPergoleGallery"));
const RenderPergoleGalleryDetail = lazy(() => import("@/pages/azienda/RenderPergoleGalleryDetail"));
const RenderPiscineHub = lazy(() => import("@/pages/azienda/RenderPiscineHub"));
const RenderPiscineNew = lazy(() => import("@/pages/azienda/RenderPiscineNew"));
const RenderPiscineGallery = lazy(() => import("@/pages/azienda/RenderPiscineGallery"));
const RenderPiscineGalleryDetail = lazy(() => import("@/pages/azienda/RenderPiscineGalleryDetail"));
const RenderStanzaHub = lazy(() => import("@/pages/azienda/RenderStanzaHub"));
const RenderStanzaNew = lazy(() => import("@/pages/azienda/RenderStanzaNew"));
const RenderStanzaGallery = lazy(() => import("@/pages/azienda/RenderStanzaGallery"));
const RenderStanzaGalleryDetail = lazy(() => import("@/pages/azienda/RenderStanzaGalleryDetail"));
// Planimetrie nella sezione Render AI (fase 5b), con l'editor (fase 2) e la generazione
// con l'AI (fase 3) in «Nuova pianta» e «Modifica la pianta».
const RenderPlanimetrieHub = lazy(() => import("@/pages/azienda/RenderPlanimetrieHub"));
const RenderPlanimetriaScheda = lazy(() => import("@/pages/azienda/RenderPlanimetriaScheda"));
const RenderPlanimetriaStanza = lazy(() => import("@/pages/azienda/RenderPlanimetriaStanza"));
const RenderPlanimetriaNuova = lazy(() => import("@/pages/azienda/RenderPlanimetriaNuova"));
const RenderPlanimetriaModifica = lazy(() => import("@/pages/azienda/RenderPlanimetriaModifica"));
const RenderTechnicalModuleHub = lazy(() => import("@/pages/azienda/RenderTechnicalModuleHub"));
const RenderTechnicalModuleNew = lazy(() => import("@/pages/azienda/RenderTechnicalModuleNew"));
const RenderTechnicalModuleGallery = lazy(() => import("@/pages/azienda/RenderTechnicalModuleGallery"));
const RenderTechnicalModuleGalleryDetail = lazy(() => import("@/pages/azienda/RenderTechnicalModuleGalleryDetail"));
const ChatHub = lazy(() => import("@/pages/azienda/ChatHub"));
const LocalLeadTrialPage = import.meta.env.DEV ? lazy(() => import("@/pages/azienda/LocalLeadTrialPage")) : null;
const LocalAssistanceLabPage = import.meta.env.DEV ? lazy(() => import("@/pages/azienda/LocalAssistanceLabPage")) : null;
const LocalPhoneTrialPage = import.meta.env.DEV ? lazy(() => import("@/pages/azienda/LocalPhoneTrialPage")) : null;
const SilvioActivityPage = lazy(() => import("@/pages/azienda/SilvioActivityPage"));
const SilvioAIPage = lazy(() => import("@/pages/azienda/SilvioAIPage"));
const ContenutiMultimediali = lazy(() => import("@/pages/azienda/ContenutiMultimediali"));
// MP-AIE-03: pagina dedicata azioni proposte AI
const AzioniProposteAi = lazy(() => import("@/pages/azienda/AzioniProposteAi"));
const ActionProposalsAuditLog = lazy(() => import("@/pages/azienda/admin/ActionProposalsAuditLog"));
// 🆕 GAP 7: pagina email triage AI
const EmailTriagePage = lazy(() => import("@/pages/azienda/EmailTriagePage"));
// 🆕 Sprint E1: client email integrato (Beta, gate via feature flag email_client)
const EmailClientPage = lazy(() => import("@/pages/azienda/email/EmailClientPage"));
// 🆕 MP-EMAIL-AI: impostazioni AI casella (apprendimento + regole instradamento)
const EmailAiSettingsPage = lazy(() => import("@/pages/azienda/email/EmailAiSettingsPage"));
const EmailCleanupPage = lazy(() => import("@/pages/azienda/email/EmailCleanupPage"));
const DocumentiDaConfermarePage = lazy(() => import("@/pages/azienda/email/DocumentiDaConfermarePage"));
// 🆕 Sprint S1: modulo Sopralluoghi (Beta, gate via feature flag surveys_module)
const NuovoSopralluogo = lazy(() => import("@/pages/azienda/sopralluoghi/NuovoSopralluogo"));
const SopralluogoEditor = lazy(() => import("@/pages/azienda/sopralluoghi/SopralluogoEditor"));
const FirmaCliente = lazy(() => import("@/pages/azienda/sopralluoghi/FirmaCliente"));
const SettingsSopralluoghi = lazy(() => import("@/pages/azienda/impostazioni/SettingsSopralluoghi"));
// 🆕 GAP 7b: callback OAuth Gmail/Outlook
const EmailOAuthCallbackPage = lazy(() => import("@/pages/azienda/settings/EmailOAuthCallbackPage"));
const CalendarOAuthCallbackPage = lazy(() => import("@/pages/azienda/settings/CalendarOAuthCallbackPage"));
// 2026-05-27: pagine callback per OAuth GBP e Google Ads — necessarie perché
// il gateway Supabase forza CSP sandbox su edge functions verify_jwt=false
// (script postMessage bloccato). Stesso pattern di calendar-callback.
const GbpOAuthCallbackPage = lazy(() => import("@/pages/azienda/settings/GbpOAuthCallbackPage"));
const GoogleAdsOAuthCallbackPage = lazy(() => import("@/pages/azienda/settings/GoogleAdsOAuthCallbackPage"));
// Callback OAuth Fatture in Cloud (fatturazione esterna) — stesso pattern.
const FicOAuthCallbackPage = lazy(() => import("@/pages/azienda/settings/FicOAuthCallbackPage"));
const AIPersonasHub = lazy(() => import("@/pages/azienda/impostazioni/AIPersonasHub"));
const SettingsAIAutomazioni = lazy(() => import("@/pages/azienda/impostazioni/SettingsAIAutomazioni"));
const SettingsSilvioCommesse = lazy(() => import("@/pages/azienda/impostazioni/SettingsSilvioCommesse"));
// Preferenze canale notifiche personali (parte del bulk scheduler)
const SettingsNotifiche = lazy(() => import("@/pages/azienda/impostazioni/SettingsNotifiche"));
const SettingsCondizioniFirma = lazy(() => import("@/pages/azienda/impostazioni/SettingsCondizioniFirma"));
const SettingsCondizioni = lazy(() => import("@/pages/azienda/impostazioni/SettingsCondizioni"));
const SettingsCondizioniModello = lazy(() => import("@/pages/azienda/impostazioni/SettingsCondizioniModello"));
const MioProfilo = lazy(() => import("@/pages/azienda/impostazioni/MioProfilo"));
const Tesoreria = lazy(() => import("@/pages/azienda/Tesoreria"));
const FirmaElettronicaHub = lazy(() => import("@/pages/azienda/firma-elettronica/index"));
const NuovoTemplate = lazy(() => import("@/pages/azienda/firma-elettronica/nuovo-template"));
const Scadenzario = lazy(() => import("@/pages/azienda/billing/Scadenzario"));

// Billing mode guard
import { BillingModeGuard } from "@/components/billing/BillingModeGuard";
import { BillingActivationGuard } from "@/components/billing/BillingActivationGuard";
const DocumentiFiscaliList = lazy(() => import("@/pages/azienda/fatturazione/DocumentiFiscaliList"));
const ScontriniCassa = lazy(() => import("@/pages/azienda/fatturazione/ScontriniCassa"));
const EditorDocumento = lazy(() => import("@/pages/azienda/fatturazione/EditorDocumento"));
const DocumentoDetail = lazy(() => import("@/pages/azienda/fatturazione/DocumentoDetail"));
const DettaglioFatturaImportata = lazy(() => import("@/pages/azienda/fatturazione/DettaglioFatturaImportata"));
const FattureRicevutePage = lazy(() => import("@/pages/azienda/fatturazione/FattureRicevutePage"));
const TipiFornitoriPage = lazy(() => import("@/pages/azienda/fatturazione/TipiFornitoriPage"));
const FattureEmesseImportate = lazy(() => import("@/pages/azienda/fatturazione/FattureEmesseImportate"));
const RegistroIVA = lazy(() => import("@/pages/azienda/fatturazione/RegistroIVA"));
const AnagraficaDetail = lazy(() => import("@/pages/azienda/fatturazione/AnagraficaDetail"));
const ReportFatturazione = lazy(() => import("@/pages/azienda/fatturazione/ReportFatturazione"));
// v8.6.57 — ImpostazioniFatturazione ora caricato da SettingsFatturazioneUnified
// (wrapper con tabs). Non più import diretto qui per evitare duplicato chunk.
const PrimaNota = lazy(() => import("@/pages/azienda/PrimaNota"));
const ContabilitaGeneralePagina = lazy(() => import("@/pages/azienda/ContabilitaGeneralePagina"));
const PersonalePage = lazy(() => import("@/pages/azienda/personale/PersonalePage"));
const PortalePage = lazy(() => import("@/pages/azienda/personale/PortalePage"));
const FormazioneDipendente = lazy(() => import("@/pages/azienda/formazione/FormazioneDipendente"));
const TimbraturaKiosk = lazy(() => import("@/pages/azienda/personale/TimbraturaKiosk"));
// PurchaseOrdersList now rendered as tab inside OrdersList — lazy import removed
const PurchaseOrderDetail = lazy(() => import("@/pages/azienda/PurchaseOrderDetail"));
const ControlloDocumentoFornitore = lazy(() => import("@/pages/azienda/ControlloDocumentoFornitore"));
const ArrivoPosizioniPage = lazy(() => import("@/pages/azienda/ArrivoPosizioniPage"));
const SupplierRfqDetail = lazy(() => import("@/pages/azienda/SupplierRfqDetail"));
const ScomposizioniVoce = lazy(() => import("@/pages/azienda/ScomposizioniVoce"));
const DDTRicezioneDetail = lazy(() => import("@/pages/azienda/DDTRicezioneDetail"));
const SicurezzaCantiere = lazy(() => import("@/pages/azienda/SicurezzaCantiere"));
const PosEditor = lazy(() => import("@/pages/azienda/sicurezza/PosEditor"));
const GiornaleLavori = lazy(() => import("@/pages/azienda/GiornaleLavori"));
const SubappaltatoreDetail = lazy(() => import("@/pages/azienda/SubappaltatoreDetail"));
// MarginalitaCantieri now rendered as tab inside OrdersList — lazy import removed
const AssistenzaPage = lazy(() => import("@/pages/azienda/AssistenzaPage"));
const TicketDetail = lazy(() => import("@/pages/azienda/TicketDetail"));
const CreateCompanyTicket = lazy(() => import("@/pages/azienda/CreateCompanyTicket"));
// InterventiList/InterventiDetail rimossi: funzionalità unificata in TicketsList/TicketDetail
const ChiusuraIntervento = lazy(() => import("@/pages/azienda/ChiusuraIntervento"));
const ImpiantoDetail = lazy(() => import("@/pages/azienda/ImpiantoDetail"));
const StoricoImpianto = lazy(() => import("@/pages/azienda/StoricoImpianto"));

// Marketing
const MarketingDashboard = lazy(() => import("@/pages/azienda/marketing/MarketingDashboard"));
const CallCenterDashboard = lazy(() => import("@/pages/azienda/CallCenterDashboard"));
const MarketingContacts = lazy(() => import("@/pages/azienda/marketing/MarketingContacts"));
const MarketingOpportunities = lazy(() => import("@/pages/azienda/marketing/MarketingOpportunities"));
// MarketingAutomations → sostituito da AutomazioniUnified
// MarketingTasks → sostituito da UnifiedTasks
const MarketingAutomationBuilder = lazy(() => import("@/pages/azienda/marketing/MarketingAutomationBuilder"));
const MarketingContactDetail = lazy(() => import("@/pages/azienda/marketing/MarketingContactDetail"));
const EmailMarketing = lazy(() => import("@/pages/azienda/marketing/EmailMarketing"));
const ReputationManager = lazy(() => import("@/pages/azienda/marketing/ReputationManager"));
const CampaignEditor = lazy(() => import("@/pages/azienda/marketing/CampaignEditor"));
const CampaignSendSettings = lazy(() => import("@/pages/azienda/marketing/CampaignSendSettings"));
const DragDropEmailBuilder = lazy(() => import("@/pages/azienda/marketing/DragDropEmailBuilder"));
// MP-CLEANUP: MarketingWhatsApp (legacy) non più referenziata: /azienda/marketing/whatsapp fa redirect al nuovo Hub.
// MP04 — Hub WhatsApp multi-numero
const WhatsAppAuthorizedPage = lazy(() => import("@/pages/azienda/whatsapp/WhatsAppAuthorizedPage"));
const WhatsAppHubPage = lazy(() => import("@/pages/azienda/whatsapp/WhatsAppHubPage"));
const CompanyWhatsappLocalePage = lazy(() => import("@/pages/azienda/whatsapp/CompanyWhatsappLocalePage"));
// MP-FINAL — Pagine granulari WhatsApp
const BroadcastListPage = lazy(() => import("@/pages/azienda/whatsapp/BroadcastListPage"));
// MP05-FIX — AiModelConfigPage azienda ELIMINATA (ownership SuperAdmin)
const BroadcastCreatePage = lazy(() => import("@/pages/azienda/whatsapp/BroadcastCreatePage"));
const BroadcastDetailPage = lazy(() => import("@/pages/azienda/whatsapp/BroadcastDetailPage"));
const WANumberDetailPage = lazy(() => import("@/pages/azienda/whatsapp/WANumberDetailPage"));
// MP-CLN 2026-05-25: SMS unificato. /sms-marketing redirige a /sms?tab=...
const SmsPage = lazy(() => import("@/pages/azienda/sms/index"));
const OnboardingVertical = lazy(() => import("@/pages/azienda/onboarding/OnboardingVertical"));
const ReportisticaPage = lazy(() => import("@/pages/azienda/ReportisticaPage"));
const FacebookFormsPage = lazy(() => import("@/pages/azienda/marketing/FacebookFormsPage"));
const AdsManagerBeta = lazy(() => import("@/pages/azienda/marketing/AdsManagerBeta"));
const SocialManagerBeta = lazy(() => import("@/pages/azienda/marketing/SocialManagerBeta"));
const Preventivi = lazy(() => import("@/pages/azienda/marketing/Preventivi"));

const ComputoPreventivo = lazy(() => import("@/pages/azienda/marketing/ComputoPreventivo"));
const QuoteAiSimulationPage = import.meta.env.DEV ? lazy(() => import("@/pages/azienda/marketing/QuoteAiSimulationPage")) : null;
const QuoteDetail = lazy(() => import("@/pages/azienda/marketing/QuoteDetail"));
const QuoteMargini = lazy(() => import("@/pages/azienda/marketing/QuoteMargini"));
// AnalisiPreventivi now rendered as tab inside Preventivi — lazy import removed
// QuoteApprovals now rendered as tab inside Preventivi — deep-link /approvazioni redirect sotto
const RitenuteGaranzia = lazy(() => import("@/pages/azienda/RitenuteGaranzia"));
const ControlloGestione = lazy(() => import("@/pages/azienda/ControlloGestione"));
const ContabilitaFiscale = lazy(() => import("@/pages/azienda/ContabilitaFiscale"));
const ArchivioSostitutivo = lazy(() => import("@/pages/azienda/ArchivioSostitutivo"));

// MP-CLN-001 Fase 1: COMPANY_ROLES + withCompanyPermission estratti in
// `./company/_shared.tsx` per riuso e modularizzazione futura router.
import { Routes } from "react-router-dom";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePermissions } from "@/hooks/usePermissions";

// Sopralluoghi non ha una colonna di modifica: in DB la scrittura la ferma
// una policy RESTRICTIVE su «Sola lettura». La pagina di creazione legge lo
// stesso flag, invece di aprire un modulo che poi non salva.
function SolaLetturaWriteGuard({ children, fallback }: { children: ReactNode; fallback: string }) {
  const { solaLettura, isLoading } = usePermissions();
  if (!isLoading && solaLettura) return <Navigate to={fallback} replace />;
  return <>{children}</>;
}

/**
 * Index /azienda: su MOBILE atterra su Attività (richiesta utente 2026-06:
 * "quando apro l'app deve finire in attività" — coerente con logo header e
 * tab Home della bottom nav). Su desktop resta il Cruscotto/Dashboard gated.
 * NB: Attività non ha permission gate → ok anche per ruoli senza dashboard.
 */
function AziendaIndex() {
  const isMobile = useIsMobile();
  const permissions = usePermissions();
  if (isMobile) return <Navigate to="/azienda/attivita" replace />;
  // Desktop: aspetta i permessi, poi mostra il Cruscotto solo a chi può vederlo.
  // I ruoli ristretti (es. operativo senza dashboard) atterrano su Attività —
  // pagina senza permission gate — invece di vedere "Accesso negato" al login.
  if (permissions.isLoading) {
    return <>{withCompanyPermission("canViewDashboard", <CompanyDashboard />)}</>;
  }
  if (!permissions.canViewDashboard) {
    return <Navigate to={permissions.canViewCallcenterDashboard ? "/azienda/call-center" : "/azienda/attivita"} replace />;
  }
  return <CompanyDashboard />;
}

/**
 * v8.6.110 — Lazy-loadable container che wrappa tutte le route /azienda/*.
 * Importato dinamicamente da App.tsx via `<Route path="/azienda/*"
 * element={<Suspense><CompanyRoutesContainer /></Suspense>} />`.
 * Risultato: 150+KB di route definitions NON entrano nel bundle iniziale,
 * vengono fetchati solo quando l'utente naviga su /azienda/*.
 *
 * Path interni sono RELATIVI al wildcard `/azienda/*` parent.
 */
/**
 * Un super_admin che NON sta impersonando un'azienda non deve restare nell'area
 * /azienda: lo riportiamo all'area super-admin (/admin). Quando impersona
 * (isImpersonating=true, derivato da impersonatedCompanyId) l'accesso all'area
 * azienda è legittimo e il guard lo lascia passare.
 */
function CompanyAppGuard({ children }: { children: ReactNode }) {
  const { role, isImpersonating, multiCompanyAccesses, multiCompanyLoaded } = useAuth();
  const location = useLocation();
  if (role === "super_admin" && !isImpersonating) {
    return <Navigate to="/admin" replace />;
  }
  // Ingresso esplicito del commercialista in una specifica azienda cliente:
  // arriva con ?commercialistaMode=1&commercialistaCompany=X (o ha ruolo
  // accountant). NON è un "primo ingresso da scegliere": il selettore
  // multi-azienda non deve intercettarlo, altrimenti perde azienda, modalità
  // e destinazione e lo scarica su /azienda/attivita. L'azienda effettiva la
  // allinea CompanyLayout (auto-switch su commercialistaCompany).
  const isCommercialistaEntry =
    role === "accountant" ||
    new URLSearchParams(location.search).get("commercialistaMode") === "1";
  // Selettore d'ingresso multi-azienda (stile GHL): al primo ingresso nell'app,
  // un utente con accesso a più aziende sceglie in quale entrare (una sola volta
  // per sessione, flag COMPANY_CHOSEN_KEY). NON blocca chi ha una sola azienda,
  // chi impersona, il commercialista, o chi ha già scelto. Il selettore vive
  // fuori da /azienda/* quindi non si crea loop di redirect.
  if (
    !isImpersonating &&
    !isCommercialistaEntry &&
    multiCompanyLoaded &&
    (multiCompanyAccesses?.length ?? 0) > 1 &&
    !sessionStorage.getItem(COMPANY_CHOSEN_KEY)
  ) {
    return <Navigate to="/seleziona-azienda" replace />;
  }
  return <>{children}</>;
}

export default function CompanyRoutesContainer() {
  return (
    <Routes>
      {/* Full-screen Automation Builder routes - OUTSIDE CompanyLayout */}
      <Route
        path="marketing/automazioni/nuova"
        element={
          <ProtectedRoute allowedRoles={[...COMPANY_ROLES]}>
            <ErrorBoundary title="Errore nel builder automazioni">
              {withCompanyPermission("canViewMarketingAutomations", <MarketingAutomationBuilder />)}
            </ErrorBoundary>
          </ProtectedRoute>
        }
      />
      <Route
        path="marketing/automazioni/:id"
        element={
          <ProtectedRoute allowedRoles={[...COMPANY_ROLES]}>
            <ErrorBoundary title="Errore nel builder automazioni">
              {withCompanyPermission("canViewMarketingAutomations", <MarketingAutomationBuilder />)}
            </ErrorBoundary>
          </ProtectedRoute>
        }
      />

      {/* Render builder in modalita' EMBED (iframe) per il wizard Serramenti.
          Renderizzato FUORI da CompanyLayout (no navbar/sidebar/topbar) cosi
          sta tutto dentro il Dialog del preventivo. La pagina detecta
          `?embed=1` e postMessage al parent quando il render e' completed. */}
      <Route
        path="render/infissi/embed"
        element={
          <ProtectedRoute allowedRoles={[...COMPANY_ROLES]}>
            <ErrorBoundary title="Errore nel render builder">
              {withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderNew /></RenderAiAzione></FeatureRoute>)}
            </ErrorBoundary>
          </ProtectedRoute>
        }
      />

      {/* Company Admin and Staff Routes — path="" matcha root del wildcard parent */}
      <Route
        path=""
        element={
          <ProtectedRoute allowedRoles={[...COMPANY_ROLES]}>
            <CompanyAppGuard>
              <ErrorBoundary title="Errore nell'area azienda">
                <BillingActivationGuard>
                  {/* Lingua anche nell'ufficio (23/11/2026): si traduce a blocchi, prima rumeno e albanese.
                      Da destra a sinistra non ancora: le pagine non tradotte resterebbero girate al contrario. */}
                  <LinguaCampoProvider rtl={false}>
                    <CompanyLayout />
                  </LinguaCampoProvider>
                </BillingActivationGuard>
              </ErrorBoundary>
            </CompanyAppGuard>
          </ProtectedRoute>
        }
      >
        <Route index element={<AziendaIndex />} />
        <Route path="onboarding/vertical" element={<ErrorBoundary title="Errore nel caricamento onboarding settore"><OnboardingVertical /></ErrorBoundary>} />
        <Route path="cruscotto" element={withCompanyPermission("canViewCruscotto", <CruscottoDashboardPage />)} />
        <Route path="cruscotto/gestisci" element={withCompanyPermission("canViewCruscotto", <CruscottoHub />)} />
        <Route path="cruscotto/aziendale" element={withCompanyPermission("canViewCruscotto", <CruscottoAziendale />)} />

        {/* Modulo Controllo di Gestione (MP-CG, add-on opzionale).
            Una sola route che accetta sub-path facoltativo: la pagina legge
            il pathname e seleziona la tab. Permission + featureKey gating. */}
        <Route
          path="controllo-gestione/*"
          element={
            withCompanyPermission(
              "canViewControlloGestione",
              <FeatureRoute featureKey="controllo_gestione_v1">
                <ControlloGestione />
              </FeatureRoute>
            )
          }
        />
        {/* Upgrade fallback — mostrata da FeatureRoute quando una feature è negata.
            Su iOS native Apple Guideline 3.1.1 vieta pagine upgrade/checkout. */}
        <Route path="upgrade" element={isIOSNativePlatform ? <IosBillingBlocked /> : <UpgradePage />} />
        {/* v8.6.63 — Showcase Feature Preview Mode (per QA / demo commerciale) */}
        <Route path="preview-demo" element={<DemoPreviewShowcase />} />
        {/* Dashboard Builder v1 — custom dashboards (gated: dashboard_builder_v1).
            Sono il Cruscotto: stesso permesso di /cruscotto/gestisci. Prima
            bastava il flag, acceso di serie, e chiunque metteva in un widget
            cassa, fatturato e crediti scaduti (25/09/2026). */}
        <Route path="dashboards" element={withCompanyPermission("canViewCruscotto", <FeatureRoute featureKey="dashboard_builder_v1"><ErrorBoundary title="Errore dashboards"><DashboardsList /></ErrorBoundary></FeatureRoute>)} />
        <Route path="dashboards/nuova" element={withCompanyPermission("canViewCruscotto", <FeatureRoute featureKey="dashboard_builder_v1"><ErrorBoundary title="Errore builder"><DashboardBuilder /></ErrorBoundary></FeatureRoute>)} />
        <Route path="dashboards/:id" element={withCompanyPermission("canViewCruscotto", <FeatureRoute featureKey="dashboard_builder_v1"><ErrorBoundary title="Errore dashboard"><DashboardView /></ErrorBoundary></FeatureRoute>)} />
        <Route path="dashboards/:id/modifica" element={withCompanyPermission("canViewCruscotto", <FeatureRoute featureKey="dashboard_builder_v1"><ErrorBoundary title="Errore builder"><DashboardBuilder /></ErrorBoundary></FeatureRoute>)} />
        <Route path="gare/*" element={<ErrorBoundary title="Errore Gare e appalti"><GareAppalti /></ErrorBoundary>} />
        <Route path="commesse" element={<Navigate to="/azienda/ordini" replace />} />
        <Route path="commesse/:id" element={<LegacyCommessaRedirect />} />
        <Route path="commesse/:id/diario" element={<LegacyCommessaDiaryRedirect />} />
        <Route path="commesse/:id/modifica" element={<LegacyCommessaEditRedirect />} />
        <Route path="ordini" element={withCompanyPermissionOrCommercialista("canViewOrders", <ErrorBoundary title="Errore nel caricamento commesse"><OrdersList /></ErrorBoundary>, canEnterOrderList)} />
        <Route path="cantieri-oggi" element={<Navigate to="/azienda/ordini" replace />} />
        <Route path="ordini/nuovo" element={withCompanyPermissionOrCommercialista("canEditOrders", <CommercialistaWriteGuard fallback="/azienda/ordini"><CommessaClienteGuard fallback="/azienda/ordini"><ErrorBoundary title="Errore nella creazione commessa"><CreateOrder /></ErrorBoundary></CommessaClienteGuard></CommercialistaWriteGuard>,canEnterOrderCreation)} />
        <Route path="ordini/nuovo-lavoro-appaltatore" element={withCompanyPermissionOrCommercialista("canEditOrders", <CommercialistaWriteGuard fallback="/azienda/ordini"><FeatureRoute featureKey="appaltatore_module"><ErrorBoundary title="Errore nella creazione lavoro appaltatore"><CreateLavoroAppaltatore /></ErrorBoundary></FeatureRoute></CommercialistaWriteGuard>)} />
        <Route path="ordini/simulatore" element={withCompanyPermission("canViewOrders", <ErrorBoundary title="Errore nel simulatore"><SimulatoreOperazione /></ErrorBoundary>, (p) => p.isAdmin || p.canViewMargins)} />
        <Route path="ordini/:id" element={withCompanyPermissionOrCommercialista("canViewOrders", <ErrorBoundary title="Errore nel dettaglio commessa"><OrderDetail /></ErrorBoundary>,canEnterOrderConsultation)} />
        <Route path="ordini/:id/diario" element={withCompanyPermissionOrCommercialista("canViewOrders", <ErrorBoundary title="Errore nel diario commessa"><OrderDiaryPage /></ErrorBoundary>,canEnterOrderConsultation)} />
        <Route path="ordini/:id/modifica" element={withCompanyPermissionOrCommercialista("canEditOrders", <CommercialistaOrderEditGuard><EditOrder /></CommercialistaOrderEditGuard>,canEnterOrderEditing)} />
        <Route path="magazzino" element={withCompanyPermissionOrCommercialista("canViewWarehouse", <ErrorBoundary title="Errore nel caricamento magazzino"><Warehouse /></ErrorBoundary>)} />
        <Route path="magazzino/gestione" element={withCompanyPermissionOrCommercialista("canEditWarehouse", <CommercialistaWriteGuard fallback="/azienda/magazzino"><WarehouseManager /></CommercialistaWriteGuard>)} />
        {/* Manodopera e Mezzi (26/09): Operai, Subappaltatori, Mezzi in schede; le
            vecchie pagine elenco rimandano alla scheda, i dettagli restano. */}
        <Route path="manodopera" element={<ErrorBoundary title="Errore in Manodopera e Mezzi"><ManodoperaPage /></ErrorBoundary>} />
        <Route path="manodopera/operai/:id" element={withCompanyPermission("canViewOperai", <ErrorBoundary title="Errore nella scheda dell'operaio"><OperaioDetail /></ErrorBoundary>)} />
        <Route path="mezzi" element={<Navigate to="/azienda/manodopera?tab=mezzi" replace />} />
        {/* Inventario con lo scanner (05/10): rotte fisse prima di «mezzi/:id». */}
        <Route path="mezzi/inventario" element={withCompanyPermission("canViewMezzi", <ErrorBoundary title="Errore nell'inventario"><MezziInventario /></ErrorBoundary>)} />
        <Route path="mezzi/inventario/:id" element={withCompanyPermission("canViewMezzi", <ErrorBoundary title="Errore nell'inventario"><MezziInventario /></ErrorBoundary>)} />
        <Route path="mezzi/:id" element={withCompanyPermission("canViewMezzi", <ErrorBoundary title="Errore nella scheda del mezzo"><MezzoDetail /></ErrorBoundary>)} />
        <Route path="calendario" element={withCompanyPermission("canViewCalendar", <CalendarioUnico />, (p) => p.canViewCalendar || p.canViewMarketingAppointments)} />
        <Route path="clienti" element={withCompanyPermission("canViewCustomers", <ErrorBoundary title="Errore nel caricamento clienti"><CustomersList /></ErrorBoundary>)} />
        <Route path="clienti/nuovo" element={withCompanyPermission("canEditCustomers", <CreateCustomer />)} />
        <Route path="clienti/:id" element={withCompanyPermission("canViewCustomers", <ErrorBoundary title="Errore nel dettaglio cliente"><CompanyCustomerDetail /></ErrorBoundary>)} />
        {/* La scheda del committente e' il centro del Modulo Appaltatori: contratto,
            listino concordato e lavori che quel committente passa. Stessi permessi
            dei clienti; i prezzi del listino li filtra la policy su appalto_tariffe. */}
        {/* I numeri PRIMA di /:id, altrimenti "numeri" verrebbe letto come un id. */}
        <Route path="committenti/numeri" element={withCompanyPermission("canViewOrderAmounts", <FeatureRoute featureKey="appaltatore_module"><ErrorBoundary title="Errore nei numeri dell'appalto"><NumeriAppalto /></ErrorBoundary></FeatureRoute>)} />
        <Route path="committenti/:id/contratto/:contrattoId" element={withCompanyPermission("canEditCustomers", <FeatureRoute featureKey="appaltatore_module"><ErrorBoundary title="Errore nel contratto"><ContrattoCommittentePagina /></ErrorBoundary></FeatureRoute>)} />
        <Route path="committenti/:id" element={withCompanyPermission("canViewCustomers", <FeatureRoute featureKey="appaltatore_module"><ErrorBoundary title="Errore nella scheda committente"><CommittenteDetail /></ErrorBoundary></FeatureRoute>)} />
        
        {/* "Assistenza & Lavori" era una seconda pagina di assistenza che
            nessuna voce di menu raggiungeva: mostrava le stesse lavorazioni di
            /azienda/assistenza, che ora ha elenco e pipeline insieme. Resta il
            reindirizzamento per i vecchi segnalibri. Le manutenzioni hanno la
            loro pagina, gli interventi il filtro "Interventi". */}
        <Route path="assistenza-lavori" element={<Navigate to="/azienda/assistenza" replace />} />
        {/* Assistenza aggrega Richieste + Manutenzione a schede (?vista=). Visibile
            con canViewTickets O canViewManutenzione. */}
        <Route path="assistenza" element={withCompanyPermission("canViewTickets", <ErrorBoundary title="Errore nel caricamento assistenza"><AssistenzaPage /></ErrorBoundary>, (p) => p.canViewTickets || p.canViewManutenzione)} />
        <Route path="assistenza/nuovo" element={withCompanyPermission("canEditTickets", <ErrorBoundary title="Errore nella creazione ticket"><CreateCompanyTicket /></ErrorBoundary>)} />
        <Route path="assistenza/:id" element={withCompanyPermission("canViewTickets", <ErrorBoundary title="Errore nel dettaglio ticket"><TicketDetail /></ErrorBoundary>)} />
        <Route path="assistenza/:id/chiudi" element={withCompanyPermission("canEditTickets", <FeatureRoute featureKey="cantieri_avanzati"><ChiusuraIntervento /></FeatureRoute>)} />
        {/* Interventi unificati dentro Assistenza — redirect retrocompat: */}
        <Route path="interventi" element={<Navigate to="/azienda/assistenza?tipo=intervento" replace />} />
        <Route path="interventi/nuovo" element={<Navigate to="/azienda/assistenza/nuovo?tipo=intervento" replace />} />
        <Route path="interventi/:id" element={<InterventoDetailRedirect />} />
        <Route path="interventi/:id/chiudi" element={<InterventoChiusuraRedirect />} />
        {/* Manutenzione è ora una scheda dentro Assistenza. */}
        <Route path="manutenzione" element={<Navigate to="/azienda/assistenza?vista=manutenzioni" replace />} />
        <Route path="manutenzione/impianto/:id" element={withCompanyPermission("canViewManutenzione", <FeatureRoute featureKey="cantieri_avanzati"><ImpiantoDetail /></FeatureRoute>)} />
        <Route path="impianti/:impiantoId/storico" element={withCompanyPermission("canViewManutenzione", <FeatureRoute featureKey="cantieri_avanzati"><StoricoImpianto /></FeatureRoute>)} />
        <Route path="previsionale" element={withCompanyPermission("canViewForecast", <CashFlowForecast />)} />
        <Route path="costi" element={withCompanyPermission("canViewCosts", <ErrorBoundary title="Errore nel caricamento costi"><CompanyCosts /></ErrorBoundary>)} />
        <Route path="analisi-acquisti" element={withCompanyPermission("canViewCosts", <ErrorBoundary title="Errore nell'analisi acquisti"><AnalisiAcquisti /></ErrorBoundary>)} />
        
        <Route path="attivita" element={<AttivitaRouter />} />
        {/* Le pagine timbrature-personali, ferie-personali, cedolini-personali
            sono ora tab dentro AttivitaStaff — redirect per backward compat */}
        <Route path="timbrature-personali" element={<Navigate to="/azienda/attivita?tab=timbrature" replace />} />
        <Route path="ferie-personali" element={<Navigate to="/azienda/attivita?tab=ferie" replace />} />
        <Route path="cedolini-personali" element={<Navigate to="/azienda/attivita?tab=cedolini" replace />} />
        <Route path="errori" element={<Navigate to="/azienda/ordini?tab=anomalie" replace />} />
        {/* MP-CLEANUP: rotta messaggistica-beta rimossa — dominio eliminato. */}
        {/* Chat e Silvio sono di tutto lo staff (25/09/2026). Chiedevano
            «Personale»: 86 persone su 91 trovavano «Accesso negato» dal pulsante
            della chat in testata su mobile, da quello centrale di Silvio e da
            «espandi» della chat di Silvio, che vive nella chat interna. Cosa
            legge Silvio lo decidono i permessi dei suoi strumenti. */}
        <Route path="chat" element={<ChatHub />} />
        <Route path="silvio-ai" element={<SilvioInternoGate><SilvioAIPage /></SilvioInternoGate>} />
        <Route path="silvio-ai/attivita" element={<SilvioActivityPage />} />
        {/* EiC Drive: la stessa regola del menu e della pagina (canAccessMediaLibrary,
            che mette in OR i permessi delle aree che hanno file). Prima la rotta
            chiedeva il marketing: 20 persone vedevano la voce e trovavano «Accesso negato». */}
        <Route path="contenuti-multimediali" element={withCompanyPermission("canViewMarketing", <ContenutiMultimediali />, canAccessMediaLibrary)} />
        {/* MP-AIE-03: Azioni proposte AI (yellow/red da Silvio + 18 personas).
            2026-05-27 (audit role-based): gated dietro canViewMarketing — le
            proposte mostrano CRM/lead/preventivi quindi commerciale/admin sì,
            operai/tecnici no. Audit-log dietro canViewSettingsSecurity (log
            sensibile AI cross-tenant). */}
        <Route path="azioni-proposte" element={withCompanyPermission("canViewMarketing", <AzioniProposteAi />)} />
        <Route path="azioni-proposte/audit-log" element={withCompanyPermission("canViewSettingsSecurity", <ActionProposalsAuditLog />)} />
        {/* 🆕 GAP 7: Email triage AI (lista email classificate AI) */}
        <Route path="email-triage" element={withCompanyPermission("canViewMarketingEmail", <EmailTriagePage />)} />
        {/* 🆕 Sprint E1: Email client integrato (Beta) */}
        <Route path="email" element={withCompanyPermission("canViewMarketingEmail", <CompanyEmailActions><EmailClientPage /></CompanyEmailActions>, canEnterEmail)} />
        {/* 🆕 MP-EMAIL-AI: impostazioni AI casella (apprendimento + regole) */}
        <Route path="email/ai" element={withCompanyPermission("canViewMarketingEmail", <EmailAiSettingsPage />, canEnterEmailRules)} />
        <Route path="email/bonifica" element={withCompanyPermission("canViewMarketingEmail", <EmailCleanupPage />, canEnterEmailCleanup)} />
        <Route path="email/documenti" element={withCompanyPermission("canViewMarketingEmail", <DocumentiDaConfermarePage />, canEnterEmailConfirmations)} />
        {/* 🆕 Sprint S1-S3: Modulo Sopralluoghi (Beta) */}
        <Route path="sopralluoghi" element={withCompanyPermission("canViewSopralluoghi", <SopralluoghiListRedirect />)} />
        <Route path="sopralluoghi/nuovo" element={withCompanyPermission("canViewSopralluoghi", <SolaLetturaWriteGuard fallback="/azienda/sopralluoghi"><NuovoSopralluogo /></SolaLetturaWriteGuard>)} />
        <Route path="sopralluoghi/:id" element={withCompanyPermission("canViewSopralluoghi", <SopralluogoEditor />)} />
        <Route path="sopralluoghi/:id/firma" element={withCompanyPermission("canViewSopralluoghi", <FirmaCliente />)} />
        {/* v8.6.71 — RIMOSSO: impostazioni/sopralluoghi era qui (fuori dal
            SettingsLayout) → niente back arrow/header settings su mobile.
            Spostato dentro <Route path="impostazioni"> più sotto. */}
        {/* Legacy redirect: vecchia route impostazioni serramenti → nuova tab nella Libreria Template */}
        <Route path="impostazioni/serramenti" element={<Navigate to="/azienda/impostazioni/template-preventivi?tab=moduli-vendita&modulo=serramenti" replace />} />
        {/* 🆕 GAP 7b: callback OAuth Gmail/Outlook */}
        <Route path="impostazioni/integrazioni/email-callback" element={<EmailOAuthCallbackPage />} />
        {/* 2026-05-26: callback OAuth Google Calendar — sostituisce HTML inline
            dell'edge function che era bloccato dal CSP del gateway Supabase. */}
        <Route path="impostazioni/integrazioni/calendar-callback" element={<CalendarOAuthCallbackPage />} />
        {/* 2026-05-27: callback OAuth GBP + Google Ads — stesso motivo di
            calendar-callback (CSP sandbox sul gateway edge function). */}
        <Route path="impostazioni/integrazioni/gbp-callback" element={<GbpOAuthCallbackPage />} />
        <Route path="impostazioni/integrazioni/google-ads-callback" element={<GoogleAdsOAuthCallbackPage />} />
        {/* Callback OAuth Fatture in Cloud (fatturazione esterna). */}
        <Route path="impostazioni/integrazioni/fic-callback" element={<FicOAuthCallbackPage />} />
        {/* GAP 9b legacy: ai-memoria stand-alone → ora vive in impostazioni.
            Mantengo redirect 301 lato client per non rompere bookmark esistenti. */}
        <Route path="ai-memoria" element={<Navigate to="/azienda/impostazioni/ai-memoria" replace />} />
        <Route path="profilo" element={<Navigate to="/azienda/impostazioni/mio-profilo" replace />} />
        {/* HR & Personale — gated: hr_personale (addon pro/enterprise) */}
        <Route path="personale" element={withCompanyPermission("canViewPersone", <FeatureRoute featureKey="hr_personale"><PersonalePage /></FeatureRoute>, canEnterHrSites)} />
        {/* key distinta per route: PortalePage è lo stesso componente in due
            modalità; senza key React riuserebbe l'istanza e activeTab
            sopravvivrebbe al cambio route (tab non valido → area vuota). */}
        <Route path="personale/portale" element={withCompanyPermission("canManagePortal", <FeatureRoute featureKey="hr_personale"><PortalePage key="portale-library" mode="library" /></FeatureRoute>)} />
        {/* Crea corsi — builder/authoring. Gated dal permesso azienda dedicato
            canCreateCourses (separato dalla gestione Portale). Stesso componente
            PortalePage in modalità "builder" (solo Corsi + Builder + Anteprima). */}
        <Route path="corsi" element={withCompanyPermission("canCreateCourses", <FeatureRoute featureKey="hr_personale"><PortalePage key="portale-builder" mode="builder" /></FeatureRoute>)} />
        {/* Formazione lato DIPENDENTE — gated canViewFormazione (default ON per tutti
            gli staff, ma revocabile dall'admin): corsi pubblicati + avanzamento reale
            salvato su portal_course_enrollments. */}
        <Route path="formazione" element={withCompanyPermission("canViewFormazione", <FormazioneDipendente />)} />
        <Route path="personale/timbratura" element={withCompanyPermission("canViewPersone", <FeatureRoute featureKey="hr_personale"><TimbraturaKiosk /></FeatureRoute>)} />
        {/* Tesoreria — gated: tesoreria (core, default abilitato su tutti i piani) */}
        {/* Era una pagina a se': duplicava tre riquadri su quattro del Cruscotto
            Aziendale. Ora e' la sezione di apertura di quella pagina; l'indirizzo
            vecchio resta valido e ci porta, per non rompere i collegamenti. */}
        <Route path="come-stiamo-andando" element={<Navigate to="/azienda/cruscotto/aziendale" replace />} />
        <Route path="tesoreria" element={withCompanyPermission("canViewTesoreria", <FeatureRoute featureKey="tesoreria"><Tesoreria /></FeatureRoute>)} />
        {/* Una sola pagina fatture per entrambi i modi: chi fattura con un altro
            programma usa lo stesso hub, in sola lettura per la creazione. L'indirizzo
            vecchio porta lì con i suoi parametri. */}
        <Route path="fatturazione" element={<RimandoConParametri to="/azienda/documenti" />} />
        {/* Il dettaglio di una fattura in `invoices` (vecchi link, notifiche, segnalibri):
            porta al dettaglio dell'hub, uguale per tutte le modalità. */}
        <Route path="fatturazione/:id" element={<RimandoFatturaImportata />} />
        <Route path="documenti/posta-inviata" element={withCompanyPermission("canViewBilling", <PostaInviata />)} />
        {/* Scadenzario: NON legato alla modalita' di fatturazione. Contiene anche
            pagamenti fornitori, costi e scadenze fiscali, che esistono in entrambe
            le modalita'; e sette punti dell'app ci rimandano (cruscotto, previsionale,
            fornitori, menu). Vincolarlo a "external" li mandava tutti a vuoto. */}
        <Route path="scadenzario" element={withCompanyPermission("canViewScadenzario", <ErrorBoundary title="Errore nel caricamento scadenzario"><FeatureRoute featureKey="fatturazione"><Scadenzario /></FeatureRoute></ErrorBoundary>)} />

        {/* Hub fatture — gated: documenti (core). Le pagine si leggono in entrambi i modi;
            creare e modificare un documento (nuovo, editor) resta del modo nativo. */}
        <Route path="documenti" element={withCompanyPermissionOrCommercialista("canViewBilling", <FeatureRoute featureKey="documenti"><DocumentiFiscaliList /></FeatureRoute>, canEnterBilling)} />
        <Route path="documenti/scontrini" element={withCompanyPermission("canViewBilling", <FeatureRoute featureKey="documenti"><ScontriniCassa /></FeatureRoute>)} />
        <Route path="documenti/nuovo" element={withCompanyPermissionOrCommercialista("canViewBilling", <CommercialistaWriteGuard fallback="/azienda/documenti"><FeatureRoute featureKey="documenti"><BillingModeGuard requiredMode="native"><EditorDocumento /></BillingModeGuard></FeatureRoute></CommercialistaWriteGuard>, canEnterBilling)} />
        <Route path="documenti/cassetto-sdi" element={<Navigate to="/azienda/documenti?tab=sdi" replace />} />
        {/* Fatture ricevute = passive: valgono per QUALSIASI modalità (anche provider
            esterno tipo FIC) → niente BillingModeGuard requiredMode="native". */}
        <Route path="documenti/fatture-ricevute" element={withCompanyPermissionOrCommercialista("canViewBilling", <FeatureRoute featureKey="documenti"><FattureRicevutePage /></FeatureRoute>)} />
        <Route path="documenti/tipi-fornitori" element={withCompanyPermissionOrCommercialista("canViewBilling", <FeatureRoute featureKey="documenti"><TipiFornitoriPage /></FeatureRoute>)} />
        {/* Lo storico delle emesse importate da un altro programma: vale per qualsiasi modalità. */}
        <Route path="documenti/emesse-importate" element={withCompanyPermissionOrCommercialista("canViewBilling", <FeatureRoute featureKey="documenti"><FattureEmesseImportate /></FeatureRoute>, canEnterBilling)} />
        <Route path="documenti/ddt" element={<Navigate to="/azienda/documenti?tipo=ddt" replace />} />
        <Route path="documenti/incassi" element={<Navigate to="/azienda/documenti?tab=incassi" replace />} />
        <Route path="documenti/registro-iva" element={withCompanyPermissionOrCommercialista("canViewBilling", <FeatureRoute featureKey="documenti"><RegistroIVA /></FeatureRoute>)} />
        <Route path="documenti/anagrafiche" element={<Navigate to="/azienda/documenti?tab=rubrica" replace />} />
        <Route path="documenti/anagrafiche/:id" element={withCompanyPermissionOrCommercialista("canViewBilling", <FeatureRoute featureKey="documenti"><AnagraficaDetail /></FeatureRoute>)} />
        <Route path="documenti/proforma" element={<Navigate to="/azienda/documenti?tipo=proforma" replace />} />
        <Route path="documenti/preventivi/pipeline" element={<Navigate to="/azienda/documenti?tipo=preventivo" replace />} />
        <Route path="documenti/note-credito" element={<Navigate to="/azienda/documenti?tipo=nota_credito" replace />} />
        <Route path="documenti/report" element={withCompanyPermissionOrCommercialista("canViewBilling", <FeatureRoute featureKey="documenti"><ReportFatturazione /></FeatureRoute>)} />
        {/* Una fattura emessa con un altro programma: stessa impaginazione del dettaglio, in sola lettura. */}
        <Route path="documenti/importata/:id" element={withCompanyPermissionOrCommercialista("canViewBilling", <FeatureRoute featureKey="documenti"><DettaglioFatturaImportata /></FeatureRoute>, canEnterBilling)} />
        <Route path="documenti/:id/dettaglio" element={withCompanyPermissionOrCommercialista("canViewBilling", <FeatureRoute featureKey="documenti"><DocumentoDetail /></FeatureRoute>, canEnterBilling)} />
        <Route path="documenti/:id" element={withCompanyPermissionOrCommercialista("canViewBilling", <CommercialistaDocumentEditorGuard><FeatureRoute featureKey="documenti"><BillingModeGuard requiredMode="native"><EditorDocumento /></BillingModeGuard></FeatureRoute></CommercialistaDocumentEditorGuard>, canEnterBilling)} />

        {/* Prima nota — gated: tesoreria (stesso dominio finanziario) */}
        <Route path="prima-nota" element={withCompanyPermission("canViewPrimaNota", <ErrorBoundary title="Errore nel caricamento prima nota"><FeatureRoute featureKey="tesoreria"><PrimaNota /></FeatureRoute></ErrorBoundary>, canEnterLedger)} />
        <Route path="contabilita-generale" element={withCompanyPermission("canViewPrimaNota", <FeatureRoute featureKey="contabilita_fiscale"><SoloDaTabletOComputer titolo="Contabilità generale" dove={<>la trovi nel menu, sezione <strong>Finanza → Contabilità generale</strong>.</>} indietro={{ url: "/azienda/attivita", etichetta: "Torna alle attività" }}><ErrorBoundary title="Errore nella contabilità generale"><ContabilitaGeneralePagina /></ErrorBoundary></SoloDaTabletOComputer></FeatureRoute>)} />
        {/* Stessa guardia della lista (OrCommercialista): prima il commercialista
            vedeva il tab ODA ma prendeva 403 aprendo un dettaglio. */}
        <Route path="ordini-acquisto" element={<Navigate to="/azienda/ordini?tab=acquisto" replace />} />
        <Route path="controllo-documento/:id" element={withCompanyPermissionOrCommercialista("canViewOrders", <ControlloDocumentoFornitore />, vedeOrdiniOAcquisti)} />
        <Route path="ordini-acquisto/:odaId" element={withCompanyPermissionOrCommercialista("canViewOrders", <PurchaseOrderDetail />, vedeOrdiniOAcquisti)} />
        <Route path="ordini-acquisto/:odaId/arrivo" element={withCompanyPermissionOrCommercialista("canViewOrders", <ArrivoPosizioniPage />, vedeOrdiniOAcquisti)} />
        <Route path="fabbisogno-materiali" element={withCompanyPermissionOrCommercialista("canViewOrders", <ErrorBoundary title="Errore nel fabbisogno materiali"><FabbisognoMateriali /></ErrorBoundary>, vedeOrdiniOAcquisti)} />
        {/* Le richieste d'offerta stanno prima degli ordini nello stesso flusso:
            chi puo' vedere gli ordini d'acquisto puo' vedere anche da dove nascono. */}
        <Route path="richieste-offerta" element={<Navigate to="/azienda/ordini?tab=offerte" replace />} />
        <Route path="richieste-offerta/:rfqId" element={withCompanyPermissionOrCommercialista("canViewOrders", <SupplierRfqDetail />, vedeOrdiniOAcquisti)} />
        {/* Materiali per fase: l'ufficio acquisti ora sta nella pipeline di Commesse › Acquisti
            (23/10/2026); la vecchia pagina resta come indirizzo per le notifiche già inviate. */}
        <Route path="acquisti-da-fare" element={<AcquistiDaFareRedirect />} />
        <Route path="scomposizioni" element={withCompanyPermission("canViewOrders", <ErrorBoundary title="Errore nelle scomposizioni"><ScomposizioniVoce /></ErrorBoundary>, canEnterBomLibrary)} />
        <Route path="ddt" element={<Navigate to="/azienda/ordini?tab=ddt" replace />} />
        <Route path="ddt/:ddtId" element={withCompanyPermissionOrCommercialista("canViewOrders", <ErrorBoundary title="Errore nel dettaglio DDT"><DDTRicezioneDetail /></ErrorBoundary>)} />
        {/* Cantieri avanzati — gated: cantieri_avanzati (core, default su tutti i piani) */}
        <Route path="sicurezza-cantiere" element={withCompanyPermission("canViewSicurezzaCantiere", <FeatureRoute featureKey="cantieri_avanzati"><SicurezzaCantiere /></FeatureRoute>)} />
        <Route path="sicurezza-cantiere/pos/:id" element={withCompanyPermission("canViewSicurezzaCantiere", <FeatureRoute featureKey="cantieri_avanzati"><ErrorBoundary title="Errore nel POS"><PosEditor /></ErrorBoundary></FeatureRoute>)} />
        <Route path="giornale-lavori" element={withCompanyPermission("canViewGiornaleLavori", <FeatureRoute featureKey="cantieri_avanzati"><GiornaleLavori /></FeatureRoute>, canEnterWorkDiary)} />
        <Route path="subappaltatori" element={<Navigate to="/azienda/manodopera?tab=subappaltatori" replace />} />
        <Route path="subappaltatori/:id" element={withCompanyPermission("canViewSubappaltatori", <FeatureRoute featureKey="cantieri_avanzati"><SubappaltatoreDetail /></FeatureRoute>)} />
        <Route path="marginalita" element={<Navigate to="/azienda/ordini?tab=marginalita" replace />} />
        {/* Unified Automazioni page — flow builder visuale + template gallery */}
        <Route path="automazioni" element={withCompanyPermission("canViewAutomazioni", <AutomazioniUnified />)} />

        {/* Backward-compatible redirects */}
        <Route path="automazioni-task" element={<Navigate to="/azienda/automazioni" replace />} />

        {/* Assistente AI con 18 personas (Fase 2 orchestrator) */}
        {/* v8.6.72 — Pagina /assistente-ai dismessa: ora fusa in /impostazioni/ai-memoria
            (hub a tab Chat+Memoria+Sessioni). Redirect mantiene deep-link funzionanti. */}
        <Route path="assistente-ai" element={<Navigate to="/azienda/impostazioni/ai-memoria?tab=chat" replace />} />

        {/* Unified Agenti AI page (2 tabs: custom, platform) — gated: ai_agents */}
        <Route path="agenti-ai" element={withCompanyPermission("canViewMarketingAiAgent", <FeatureRoute featureKey="ai_agents"><AgentiAIPage /></FeatureRoute>)} />
        {LocalLeadTrialPage && <Route path="centralino/collaudo-lead" element={withCompanyPermission("canViewMarketingAiAgent", <LocalLeadTrialPage />)} />}
        {/* Solo in sviluppo; stesso permesso del collaudo dei lead qui sopra (07/12/2026). */}
        {LocalAssistanceLabPage && <Route path="centralino/collaudo-locale" element={withCompanyPermission("canViewMarketingAiAgent", <LocalAssistanceLabPage />)} />}
        {LocalPhoneTrialPage && <Route path="centralino/collaudo-telefonia" element={withCompanyPermission("canViewMarketingAiAgent", <LocalPhoneTrialPage />)} />}
        <Route path="centralino" element={<CentralinoRouter />} />
        <Route path="agenti-ai/:agentId" element={withCompanyPermission("canViewMarketingAiAgent", <FeatureRoute featureKey="ai_agents"><AgentDetailPage /></FeatureRoute>)} />

        {/* Render AI Routes — gated: render_ai */}
        <Route path="render" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderCategoryHub /></RenderAiAzione></FeatureRoute>)} />
        {/* Render Infissi */}
        <Route path="render/infissi" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderHub /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/infissi/new" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderNew /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/infissi/gallery" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderGallery /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/infissi/gallery/:id" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderGalleryDetail /></RenderAiAzione></FeatureRoute>)} />
        {/* Render Bagno */}
        <Route path="render/bagno" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderBagnoHub /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/bagno/new" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderBagnoNew /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/bagno/gallery" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderBagnoGallery /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/bagno/gallery/:id" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderBagnoGalleryDetail /></RenderAiAzione></FeatureRoute>)} />
        {/* Render Pavimento */}
        <Route path="render/pavimento" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderPavimentoHub /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/pavimento/new" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderPavimentoNew /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/pavimento/gallery" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderPavimentoGallery /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/pavimento/gallery/:id" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderPavimentoGalleryDetail /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/facciata" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderFacciataHub /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/facciata/new" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderFacciataNew /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/facciata/gallery" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderFacciataGallery /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/facciata/gallery/:id" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderFacciataGalleryDetail /></RenderAiAzione></FeatureRoute>)} />
        {/* Render Persiane */}
        <Route path="render/persiane" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderPersianeHub /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/persiane/new" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderPersianeNew /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/persiane/gallery" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderPersianeGallery /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/persiane/gallery/:id" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderPersianeGalleryDetail /></RenderAiAzione></FeatureRoute>)} />
        {/* Render Tetto */}
        <Route path="render/tetto" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTettoHub /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/tetto/new" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderTettoNew /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/tetto/gallery" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTettoGallery /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/tetto/gallery/:id" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTettoGalleryDetail /></RenderAiAzione></FeatureRoute>)} />
        {/* Render Pergole */}
        <Route path="render/pergole" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderPergoleHub /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/pergole/new" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderPergoleNew /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/pergole/gallery" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderPergoleGallery /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/pergole/gallery/:id" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderPergoleGalleryDetail /></RenderAiAzione></FeatureRoute>)} />
        {/* Render Piscine */}
        <Route path="render/piscine" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderPiscineHub /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/piscine/new" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderPiscineNew /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/piscine/gallery" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderPiscineGallery /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/piscine/gallery/:id" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderPiscineGalleryDetail /></RenderAiAzione></FeatureRoute>)} />
        {/* Render Stanza */}
        {import.meta.env.DEV && <Route path="render/verifica-completa" element={withCompanyPermission("canViewRenderAi", <VerificaRenderCompleta />)} />}
        <Route path="render/stanza" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderStanzaHub /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/stanza/new" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderStanzaNew /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/stanza/gallery" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderStanzaGallery /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/stanza/gallery/:id" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderStanzaGalleryDetail /></RenderAiAzione></FeatureRoute>)} />
        {/* Planimetrie autonome; stessi permessi e collegamenti alle generazioni delle stanze. */}
        <Route path="planimetrie" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><SoloDaTabletOComputer titolo="Planimetrie" dove={<>le trovi nel menu, sezione <strong>Marketing e vendita → Planimetrie</strong>, e nella scheda della commessa.</>} indietro={{ url: "/azienda/attivita", etichetta: "Torna alle attività" }}><RenderPlanimetrieHub /></SoloDaTabletOComputer></RenderAiAzione></FeatureRoute>)} />
        <Route path="planimetrie/nuova" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderPlanimetriaNuova /></RenderAiAzione></FeatureRoute>)} />
        <Route path="planimetrie/:id" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><SoloDaTabletOComputer titolo="Planimetrie" dove={<>le trovi nel menu, sezione <strong>Marketing e vendita → Planimetrie</strong>, e nella scheda della commessa.</>} indietro={{ url: "/azienda/attivita", etichetta: "Torna alle attività" }}><RenderPlanimetriaScheda /></SoloDaTabletOComputer></RenderAiAzione></FeatureRoute>)} />
        <Route path="planimetrie/:id/modifica" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderPlanimetriaModifica /></RenderAiAzione></FeatureRoute>)} />
        <Route path="planimetrie/:id/stanza/:localeId" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><SoloDaTabletOComputer titolo="Planimetrie" dove={<>le trovi nel menu, sezione <strong>Marketing e vendita → Planimetrie</strong>, e nella scheda della commessa.</>} indietro={{ url: "/azienda/attivita", etichetta: "Torna alle attività" }}><RenderPlanimetriaStanza /></SoloDaTabletOComputer></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/planimetrie/*" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><LegacyPlanimetrieRedirect /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/ristrutturazioni" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTechnicalModuleHub moduleId="ristrutturazioni" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/ristrutturazioni/new" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderTechnicalModuleNew moduleId="ristrutturazioni" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/ristrutturazioni/gallery" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTechnicalModuleGallery moduleId="ristrutturazioni" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/ristrutturazioni/gallery/:id" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTechnicalModuleGalleryDetail moduleId="ristrutturazioni" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/pavimenti-esterni" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTechnicalModuleHub moduleId="pavimenti-esterni" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/pavimenti-esterni/new" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderTechnicalModuleNew moduleId="pavimenti-esterni" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/pavimenti-esterni/gallery" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTechnicalModuleGallery moduleId="pavimenti-esterni" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/pavimenti-esterni/gallery/:id" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTechnicalModuleGalleryDetail moduleId="pavimenti-esterni" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/giardini" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTechnicalModuleHub moduleId="giardini" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/giardini/new" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderTechnicalModuleNew moduleId="giardini" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/giardini/gallery" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTechnicalModuleGallery moduleId="giardini" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/giardini/gallery/:id" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTechnicalModuleGalleryDetail moduleId="giardini" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/porte-blindate" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTechnicalModuleHub moduleId="porte-blindate" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/porte-blindate/new" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderTechnicalModuleNew moduleId="porte-blindate" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/porte-blindate/gallery" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTechnicalModuleGallery moduleId="porte-blindate" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/porte-blindate/gallery/:id" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTechnicalModuleGalleryDetail moduleId="porte-blindate" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/porte-interne" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTechnicalModuleHub moduleId="porte-interne" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/porte-interne/new" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="genera"><RenderTechnicalModuleNew moduleId="porte-interne" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/porte-interne/gallery" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTechnicalModuleGallery moduleId="porte-interne" /></RenderAiAzione></FeatureRoute>)} />
        <Route path="render/porte-interne/gallery/:id" element={withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai"><RenderAiAzione azione="read"><RenderTechnicalModuleGalleryDetail moduleId="porte-interne" /></RenderAiAzione></FeatureRoute>)} />

        <Route path="call-center" element={withCompanyPermission("canViewCallcenterDashboard", <CallCenterDashboard />)} />

        {/* Marketing Routes */}
        <Route path="marketing" element={withCompanyPermission("canViewMarketingDashboard", <MarketingDashboard />)} />
        <Route path="marketing/contatti" element={withCompanyPermission("canViewMarketingContacts", <FeatureRoute featureKey="crm_modulo"><MarketingContacts /></FeatureRoute>)} />
        <Route path="marketing/contatti/:id" element={withCompanyPermission("canViewMarketingContacts", <FeatureRoute featureKey="crm_modulo"><MarketingContactDetail /></FeatureRoute>)} />
        <Route path="marketing/opportunita" element={withCompanyPermission("canViewMarketingOpportunities", <FeatureRoute featureKey="crm_modulo"><MarketingOpportunities /></FeatureRoute>)} />
        <Route path="marketing/attivita" element={<Navigate to="/azienda/attivita?fonte=marketing" replace />} />
        {/* Calendario commerciale con indirizzo proprio (25/11/2026): prima rimandava a /azienda/calendario?tipo=commerciali,
            e il menu accendeva «Calendario» di Cantieri & Lavori. */}
        <Route path="marketing/calendario" element={withCompanyPermission("canViewMarketingAppointments", <CalendarioUnico fisso="commerciali" />)} />
        
        {/* Backward-compatible redirects for old marketing automation/agent routes */}
        <Route path="marketing/automazioni" element={<Navigate to="/azienda/automazioni" replace />} />
        <Route path="marketing/agente-ai/*" element={<Navigate to="/azienda/agenti-ai" replace />} />
        <Route path="agente-interno/*" element={<Navigate to="/azienda/agenti-ai" replace />} />
        <Route path="marketing/email" element={withCompanyPermission("canViewMarketingEmail", <FeatureRoute featureKey="email_marketing"><EmailMarketing /></FeatureRoute>, canEnterMarketingEmail)} />
        <Route path="marketing/email/campagna/:id/editor" element={withCompanyPermission("canViewMarketingEmail", <FeatureRoute featureKey="email_marketing"><CampaignEditor /></FeatureRoute>, canEnterMarketingEmail)} />
        <Route path="marketing/email/campagna/:id/builder" element={withCompanyPermission("canViewMarketingEmail", <FeatureRoute featureKey="email_marketing"><DragDropEmailBuilder /></FeatureRoute>, canEnterMarketingEmail)} />
        <Route path="marketing/email/campagna/:id/impostazioni" element={withCompanyPermission("canViewMarketingEmail", <FeatureRoute featureKey="email_marketing"><CampaignSendSettings /></FeatureRoute>, canEnterMarketingEmail)} />
        {/* MP04 — redirect legacy marketing/whatsapp → nuovo Hub */}
        <Route path="marketing/whatsapp" element={<Navigate to="/azienda/whatsapp" replace />} />
        {/* MP04 — Hub WhatsApp multi-numero */}
        <Route path="whatsapp" element={withCompanyPermission("canViewMarketingWhatsapp", <FeatureRoute featureKey="whatsapp"><WhatsAppHubPage /></FeatureRoute>)} />
        <Route path="whatsapp/conversazioni" element={withCompanyPermission("canViewMarketingWhatsapp", <FeatureRoute featureKey="whatsapp"><WhatsAppAuthorizedPage /></FeatureRoute>, canEnterConversations)} />
        <Route path="whatsapp-locale" element={withCompanyPermission("canViewMarketingWhatsapp", <CompanyWhatsappLocalePage />, canEnterLocale)} />
        {/* MP-FINAL — Routing granulare */}
        <Route path="whatsapp/numeri/:id" element={withCompanyPermission("canViewMarketingWhatsapp", <FeatureRoute featureKey="whatsapp"><WANumberDetailPage /></FeatureRoute>)} />
        <Route path="whatsapp/broadcast" element={withCompanyPermission("canViewMarketingWhatsapp", <FeatureRoute featureKey="whatsapp"><BroadcastListPage /></FeatureRoute>)} />
        <Route path="whatsapp/broadcast/nuovo" element={withCompanyPermission("canViewMarketingWhatsapp", <FeatureRoute featureKey="whatsapp"><BroadcastCreatePage /></FeatureRoute>)} />
        <Route path="whatsapp/broadcast/:id" element={withCompanyPermission("canViewMarketingWhatsapp", <FeatureRoute featureKey="whatsapp"><BroadcastDetailPage /></FeatureRoute>)} />
        {/* MP05-FIX — rotta azienda /ai-modelli RIMOSSA (config ora SuperAdmin-only) */}
        <Route path="marketing/lead-forms" element={<Navigate to="/azienda/impostazioni/lead-forms" replace />} />
        <Route path="marketing/facebook-forms" element={<Navigate to="/azienda/impostazioni/lead-forms" replace />} />
        {/* Dal 25/11/2026 dentro c'è anche Sales OS (scheda «Oggi»): entra chi ha l'uno o
            l'altro permesso, e la pagina mostra a ciascuno le sue schede. Le due funzioni di
            piano (marketing_reporting, sales_os) hanno gli stessi valori in ogni piano. */}
        <Route path="marketing/reportistica" element={withCompanyPermission("canViewMarketingReports", <FeatureRoute featureKey="marketing_reporting"><ReportisticaPage /></FeatureRoute>, (p) => p.canViewMarketingReports || p.canViewSalesOs)} />
        <Route path="marketing/google-ads" element={<Navigate to="/azienda/marketing/reportistica?tab=google-ads" replace />} />
        <Route path="marketing/pubblicita" element={withCompanyPermission("canViewMarketingDashboard", <ErrorBoundary title="Errore nel caricamento pubblicità"><AdsManagerBeta /></ErrorBoundary>)} />
        <Route path="marketing/social" element={withCompanyPermission("canViewMarketingDashboard", <SocialManagerBeta />)} />
        <Route path="marketing/reputazione" element={withCompanyPermission("canViewReputazione", <ReputationManager />)} />
        <Route path="marketing/ads" element={<Navigate to="/azienda/marketing/pubblicita" replace />} />
        <Route path="marketing/meta-ads" element={<Navigate to="/azienda/marketing/pubblicita" replace />} />
        <Route path="marketing/sms" element={<Navigate to="/azienda/sms" replace />} />
        {/* SMS — hub unificato (campagne + invii singoli + automazioni + storico).
            Le route legacy /sms-marketing redirigono qui con tab opportuna. */}
        <Route path="sms" element={withCompanyPermission("canViewSmsMarketing", <FeatureRoute featureKey="sms_marketing"><SmsPage /></FeatureRoute>, canEnterSms)} />
        <Route path="sms/invio" element={withCompanyPermission("canViewSmsMarketing", <FeatureRoute featureKey="sms_marketing"><SmsPage defaultTab="invia" /></FeatureRoute>, canEnterSms)} />
        <Route path="sms/storico" element={withCompanyPermission("canViewSmsMarketing", <FeatureRoute featureKey="sms_marketing"><SmsPage defaultTab="storico" /></FeatureRoute>, canEnterSms)} />
        <Route path="sms/automazioni" element={withCompanyPermission("canViewSmsMarketing", <FeatureRoute featureKey="sms_marketing"><SmsPage defaultTab="automazioni" /></FeatureRoute>)} />
        <Route path="sms-marketing" element={<Navigate to="/azienda/sms?tab=panoramica" replace />} />
        <Route path="sms-marketing/campagne" element={<Navigate to="/azienda/sms?tab=campagne" replace />} />
        <Route path="sms-marketing/contatti" element={<Navigate to="/azienda/sms?tab=contatti" replace />} />
        <Route path="sms-marketing/template" element={<Navigate to="/azienda/sms?tab=template" replace />} />
        <Route path="marketing/analisi-preventivi" element={<Navigate to="/azienda/marketing/preventivi?tab=analisi" replace />} />
        <Route path="marketing/sales-os" element={<RimandoSalesOs />} />
        {/* Modulo Fotovoltaico — permesso del ruolo, come gli altri moduli di
            vendita (prima solo il flag: elenco e dettaglio dei preventivi FV,
            con clienti e importi, erano aperti a tutto lo staff), più la
            funzione di piano modulo_fotovoltaico_attivo. */}
        <Route path="marketing/fotovoltaico" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <FeatureRoute featureKey="modulo_fotovoltaico_attivo">
              <ErrorBoundary title="Errore modulo Fotovoltaico"><FotovoltaicoIndex /></ErrorBoundary>
            </FeatureRoute>,
          )
        } />
        <Route path="marketing/fotovoltaico/nuovo" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_fotovoltaico_attivo">
              <ErrorBoundary title="Errore wizard Fotovoltaico"><FotovoltaicoWizard /></ErrorBoundary>
            </FeatureRoute>,
          )
        } />
        {/* /componenti PRIMA di /:id per non essere catturata dal match dinamico */}
        <Route path="marketing/fotovoltaico/componenti" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <FeatureRoute featureKey="modulo_fotovoltaico_attivo">
              <ErrorBoundary title="Errore Componenti FV"><ComponentiFv /></ErrorBoundary>
            </FeatureRoute>,
          )
        } />
        <Route path="marketing/fotovoltaico/:id" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <FeatureRoute featureKey="modulo_fotovoltaico_attivo">
              <ErrorBoundary title="Errore dettaglio Fotovoltaico"><FotovoltaicoDettaglio /></ErrorBoundary>
            </FeatureRoute>,
          )
        } />
        <Route path="marketing/fotovoltaico/:id/modifica" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_fotovoltaico_attivo">
              <ErrorBoundary title="Errore wizard Fotovoltaico"><FotovoltaicoWizard /></ErrorBoundary>
            </FeatureRoute>,
          )
        } />
        {/* Moduli di vendita: permesso del ruolo + modulo nel piano (FeatureRoute),
            come il Fotovoltaico. Senza il modulo nel piano si vede l'anteprima. */}
        {/* Modulo Preventivatore Serramenti */}
        <Route path="serramenti" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <FeatureRoute featureKey="modulo_serramenti_attivo"><ErrorBoundary title="Errore modulo Serramenti"><SerramentiIndex /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="serramenti/nuovo" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_serramenti_attivo"><ErrorBoundary title="Errore wizard Serramenti"><SerramentiWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="serramenti/:id/modifica" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_serramenti_attivo"><ErrorBoundary title="Errore wizard Serramenti"><SerramentiWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        {/* Modulo Ristrutturazione */}
        <Route path="ristrutturazione" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <FeatureRoute featureKey="modulo_ristrutturazione_attivo"><ErrorBoundary title="Errore modulo Ristrutturazione"><RistrutturazioneIndex /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="ristrutturazione/listino" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <SoloTabletDesktop avviso="Listini e modelli si gestiscono da tablet o computer." torna="/azienda/marketing/preventivi"><FeatureRoute featureKey="modulo_ristrutturazione_attivo"><ErrorBoundary title="Errore listino Ristrutturazione"><RistrutturazioneListino /></ErrorBoundary></FeatureRoute>,</SoloTabletDesktop>
          )
        } />
        <Route path="ristrutturazione/nuovo" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_ristrutturazione_attivo"><ErrorBoundary title="Errore wizard Ristrutturazione"><RistrutturazioneWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="ristrutturazione/:id/modifica" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_ristrutturazione_attivo"><ErrorBoundary title="Errore wizard Ristrutturazione"><RistrutturazioneWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        {/* Modulo Bagni */}
        <Route path="bagni" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <FeatureRoute featureKey="modulo_bagni_attivo"><ErrorBoundary title="Errore modulo Bagni"><BagniIndex /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="bagni/listino" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <SoloTabletDesktop avviso="Listini e modelli si gestiscono da tablet o computer." torna="/azienda/marketing/preventivi"><FeatureRoute featureKey="modulo_bagni_attivo"><ErrorBoundary title="Errore listino Bagni"><BagniListino /></ErrorBoundary></FeatureRoute>,</SoloTabletDesktop>
          )
        } />
        <Route path="bagni/nuovo" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_bagni_attivo"><ErrorBoundary title="Errore wizard Bagni"><BagniWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="bagni/:id/modifica" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_bagni_attivo"><ErrorBoundary title="Errore wizard Bagni"><BagniWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        {/* Modulo Tetti */}
        <Route path="tetti" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <FeatureRoute featureKey="modulo_tetti_attivo"><ErrorBoundary title="Errore modulo Tetti"><TettiIndex /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="tetti/listino" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <SoloTabletDesktop avviso="Listini e modelli si gestiscono da tablet o computer." torna="/azienda/marketing/preventivi"><FeatureRoute featureKey="modulo_tetti_attivo"><ErrorBoundary title="Errore listino Tetti"><TettiListino /></ErrorBoundary></FeatureRoute>,</SoloTabletDesktop>
          )
        } />
        <Route path="tetti/nuovo" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_tetti_attivo"><ErrorBoundary title="Errore wizard Tetti"><TettiWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="tetti/:id/modifica" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_tetti_attivo"><ErrorBoundary title="Errore wizard Tetti"><TettiWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        {/* Modulo Climatizzazione */}
        <Route path="climatizzazione" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <FeatureRoute featureKey="modulo_climatizzazione_attivo"><ErrorBoundary title="Errore modulo Climatizzazione"><ClimatizzazioneIndex /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="climatizzazione/listino" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <SoloTabletDesktop avviso="Listini e modelli si gestiscono da tablet o computer." torna="/azienda/marketing/preventivi"><FeatureRoute featureKey="modulo_climatizzazione_attivo"><ErrorBoundary title="Errore listino Climatizzazione"><ClimatizzazioneListino /></ErrorBoundary></FeatureRoute>,</SoloTabletDesktop>
          )
        } />
        <Route path="climatizzazione/nuovo" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_climatizzazione_attivo"><ErrorBoundary title="Errore wizard Climatizzazione"><ClimatizzazioneWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="climatizzazione/:id/modifica" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_climatizzazione_attivo"><ErrorBoundary title="Errore wizard Climatizzazione"><ClimatizzazioneWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        {/* Modulo Elettrico/Domotica */}
        <Route path="elettrico" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <FeatureRoute featureKey="modulo_elettrico_attivo"><ErrorBoundary title="Errore modulo Elettrico"><ElettricoIndex /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="elettrico/listino" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <SoloTabletDesktop avviso="Listini e modelli si gestiscono da tablet o computer." torna="/azienda/marketing/preventivi"><FeatureRoute featureKey="modulo_elettrico_attivo"><ErrorBoundary title="Errore listino Elettrico"><ElettricoListino /></ErrorBoundary></FeatureRoute>,</SoloTabletDesktop>
          )
        } />
        <Route path="elettrico/nuovo" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_elettrico_attivo"><ErrorBoundary title="Errore wizard Elettrico"><ElettricoWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="elettrico/:id/modifica" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_elettrico_attivo"><ErrorBoundary title="Errore wizard Elettrico"><ElettricoWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        {/* Modulo Termoidraulico */}
        <Route path="termoidraulico" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <FeatureRoute featureKey="modulo_termoidraulico_attivo"><ErrorBoundary title="Errore modulo Termoidraulico"><TermoidraulicoIndex /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="termoidraulico/listino" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <SoloTabletDesktop avviso="Listini e modelli si gestiscono da tablet o computer." torna="/azienda/marketing/preventivi"><FeatureRoute featureKey="modulo_termoidraulico_attivo"><ErrorBoundary title="Errore listino Termoidraulico"><TermoidraulicoListino /></ErrorBoundary></FeatureRoute>,</SoloTabletDesktop>
          )
        } />
        <Route path="termoidraulico/nuovo" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_termoidraulico_attivo"><ErrorBoundary title="Errore wizard Termoidraulico"><TermoidraulicoWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="termoidraulico/:id/modifica" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_termoidraulico_attivo"><ErrorBoundary title="Errore wizard Termoidraulico"><TermoidraulicoWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        {/* Modulo Pavimenti & Resine */}
        <Route path="pavimenti" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <FeatureRoute featureKey="modulo_pavimenti_attivo"><ErrorBoundary title="Errore modulo Pavimenti"><PavimentiIndex /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="pavimenti/listino" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <SoloTabletDesktop avviso="Listini e modelli si gestiscono da tablet o computer." torna="/azienda/marketing/preventivi"><FeatureRoute featureKey="modulo_pavimenti_attivo"><ErrorBoundary title="Errore listino Pavimenti"><PavimentiListino /></ErrorBoundary></FeatureRoute>,</SoloTabletDesktop>
          )
        } />
        <Route path="pavimenti/nuovo" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_pavimenti_attivo"><ErrorBoundary title="Errore wizard Pavimenti"><PavimentiWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="pavimenti/:id/modifica" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_pavimenti_attivo"><ErrorBoundary title="Errore wizard Pavimenti"><PavimentiWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        {/* Modulo Piscine */}
        <Route path="piscine" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <FeatureRoute featureKey="modulo_piscine_attivo"><ErrorBoundary title="Errore modulo Piscine"><PiscineIndex /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="piscine/listino" element={
          withCompanyPermission(
            "canViewMarketingOpportunities",
            <SoloTabletDesktop avviso="Listini e modelli si gestiscono da tablet o computer." torna="/azienda/marketing/preventivi"><FeatureRoute featureKey="modulo_piscine_attivo"><ErrorBoundary title="Errore listino Piscine"><PiscineListino /></ErrorBoundary></FeatureRoute>,</SoloTabletDesktop>
          )
        } />
        <Route path="piscine/nuovo" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_piscine_attivo"><ErrorBoundary title="Errore wizard Piscine"><PiscineWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="piscine/:id/modifica" element={
          withCompanyPermission(
            "canEditMarketingOpportunities",
            <FeatureRoute featureKey="modulo_piscine_attivo"><ErrorBoundary title="Errore wizard Piscine"><PiscineWizard /></ErrorBoundary></FeatureRoute>,
          )
        } />
        <Route path="marketing/preventivi" element={withCompanyPermission("canViewPreventivi", <FeatureRoute featureKey="preventivi_crm"><Preventivi /></FeatureRoute>)} />
        <Route path="marketing/preventivi/approvazioni" element={<Navigate to="/azienda/marketing/preventivi?tab=approvazioni" replace />} />
        <Route path="marketing/preventivi/nuovo" element={withCompanyPermission("canEditPreventivi", <FeatureRoute featureKey="preventivi_crm"><ComputoPreventivo /></FeatureRoute>)} />
        <Route path="marketing/preventivi/classico/nuovo" element={withCompanyPermission("canEditPreventivi", <NuovoPreventivoUnificato />)} />
        {ComputoPreventivo && <Route path="marketing/preventivi/computo" element={withCompanyPermission("canEditPreventivi", <FeatureRoute featureKey="preventivi_crm"><ComputoPreventivo /></FeatureRoute>)} />}
        {QuoteAiSimulationPage && <Route path="marketing/preventivi/simulazione-ai" element={withCompanyPermission("canEditPreventivi", <QuoteAiSimulationPage />)} />}
        <Route path="marketing/preventivi/:id" element={withCompanyPermission("canViewPreventivi", <FeatureRoute featureKey="preventivi_crm"><QuoteDetail /></FeatureRoute>)} />
        <Route path="marketing/preventivi/:id/modifica" element={withCompanyPermission("canEditPreventivi", <FeatureRoute featureKey="preventivi_crm"><ModificaPreventivoStorico /></FeatureRoute>)} />
        {/* Il Simulatore contratti è stato tolto il 25/11/2026 (9 simulazioni in tutto, tutte bozze, nessuna trasformata in
            preventivo): i vecchi link portano alle Opportunità. */}
        <Route path="marketing/simulatore/*" element={<Navigate to="/azienda/marketing/opportunita" replace />} />
        {/* Route legacy consolidata: la pagina reale vive su /azienda/firma-elettronica.
            Redirect per non rompere vecchi link/segnalibri. */}
        <Route path="marketing/firma-elettronica" element={<Navigate to="/azienda/firma-elettronica" replace />} />
        {/* Sprint B — Varianti Costo Manodopera: vista admin-only gated da can_view_margins */}
        {/* Margini del preventivo: margini oppure costi, come il link nel preventivo. */}
        <Route path="marketing/preventivi/:id/margini" element={withCompanyPermission("canViewCosts", <FeatureRoute featureKey="preventivi_crm"><QuoteMargini /></FeatureRoute>, (p) => p.isAdmin || p.canViewMargins || p.canViewCosts)} />
        
        <Route path="impostazioni" element={<SettingsLayout />}>
          {/* v8.6.70 — Mobile: hub griglia icone; Desktop: redirect a mio-profilo */}
          <Route index element={<SettingsIndexRoute />} />
          <Route path="permessi-team/:userId?" element={<SettingsDelegatedPermissions />} />
          {/* ── Il mio account (accessibile a tutti) ── */}
          <Route path="mio-profilo" element={<MioProfilo />} />
          {/* ── AI Personas Hub: Chat + Memoria + Sessioni in unica pagina ── */}
          {/* v8.6.72 — Sostituisce AIMemoryPage standalone. Tab default "chat" via querystring. */}
          <Route path="ai-memoria" element={withCompanyPermission("canViewSettingsCustomization", <AIPersonasHub />)} />
          <Route path="ai-personas" element={<Navigate to="/azienda/impostazioni/ai-memoria?tab=chat" replace />} />
          {/* Feature #1 — Trust-level + auto-execution policy per azione AI */}
          <Route path="ai-automazioni" element={withCompanyPermission("canViewSettingsCustomization", <SettingsAIAutomazioni />)} />
          {/* Fase 5 di «Crea con Silvio»: cosa fa Silvio da solo sulle commesse, e il calendario di cantiere */}
          <Route path="silvio-commesse" element={withCompanyPermission("canViewSettingsOrders", <SettingsSilvioCommesse />)} />
          {/* ── Preferenze canale notifiche personali (bulk scheduler routing) ── */}
          <Route path="notifiche" element={<SettingsNotifiche />} />
          {/* ── Impostazioni azienda (solo admin/permessi) ── */}
          <Route path="profilo" element={withCompanyPermission("canViewSettingsProfile", <SettingsProfile />)} />
          <Route path="catalogo" element={<Navigate to="../listino" replace />} />
          <Route path="listino" element={withCompanyPermission("canViewSettingsPricing", <SoloTabletDesktop avviso="Listini e modelli si gestiscono da tablet o computer."><SettingsCatalog /></SoloTabletDesktop>)} />
          <Route path="catalogo-render" element={withCompanyPermission("canViewSettingsCustomization", <SettingsCatalogoRender />)} />
          <Route path="listino/import" element={withCompanyPermission("canEditSettingsPricing", <SoloTabletDesktop avviso="Listini e modelli si gestiscono da tablet o computer."><SettingsCatalogImport /></SoloTabletDesktop>)} />
          <Route path="catalogo/import" element={<Navigate to="../listino/import" replace />} />
          <Route path="listino/famiglie" element={<Navigate to="../listino?tab=famiglie" replace />} />
          <Route path="listino/famiglie/nuova" element={withCompanyPermission("canEditSettingsPricing", <SoloTabletDesktop avviso="Listini e modelli si gestiscono da tablet o computer."><SettingsFamilyEditor /></SoloTabletDesktop>)} />
          <Route path="listino/famiglie/:id" element={withCompanyPermission("canViewSettingsPricing", <SoloTabletDesktop avviso="Listini e modelli si gestiscono da tablet o computer."><SettingsFamilyEditor /></SoloTabletDesktop>)} />
          <Route path="bundle-serramentista" element={withCompanyPermission("canViewSettingsBundle", <SettingsBundle />)} />
          <Route path="bundle" element={withCompanyPermission("canViewSettingsBundle", <SettingsBundle />)} />
          <Route path="tariffe" element={withCompanyPermission("canViewSettingsPricing", <SoloTabletDesktop avviso="Listini e modelli si gestiscono da tablet o computer."><SettingsTariffe /></SoloTabletDesktop>)} />
          {/* Listino Manutenzione accorpato nella pagina Tariffe (tab Manutenzione) */}
          <Route path="listino-manutenzione" element={<Navigate to="../tariffe?tab=manutenzione" replace />} />
          {/* Finanziamenti — tabelle finanziarie + calcolatore (Phase A MVP).
              Le 3 sotto-rotte usavano per errore i permessi di Listino&prezzi
              (copia-incolla dalle righe sopra): chi aveva «Vedi» su Listino ma
              non su Finanziamenti apriva la rotta e trovava dentro un secondo
              «Accesso negato» della pagina — un vicolo cieco (21/09/2026,
              trovato con l'audit dei permessi; 3 persone). Ora coincidono con
              quello che le pagine controllano già internamente. */}
          <Route path="finanziamenti" element={withCompanyPermission("canViewSettingsFinanziamenti", <SettingsFinanziamenti />)} />
          <Route path="finanziamenti/nuova" element={withCompanyPermission("canEditSettingsFinanziamenti", <SettingsFinanziamentiNuova />)} />
          <Route path="finanziamenti/calcolatore" element={withCompanyPermission("canViewSettingsFinanziamenti", <SettingsFinanziamentiCalcolatore />)} />
          <Route path="finanziamenti/:id" element={withCompanyPermission("canViewSettingsFinanziamenti", <SettingsFinanziamentiDetail />)} />
          {/* Listini Serramenti Avanzati (feature opt-in) */}
          <Route
            path="listini-serramenti/fornitori"
            element={
              withCompanyPermission("canViewSettingsPricing", <FeatureRoute featureKey="listini_serramenti_avanzati">
                <ErrorBoundary title="Errore listini serramenti">
                  <ListiniFornitoriPage />
                </ErrorBoundary>
              </FeatureRoute>)
            }
          />
          <Route
            path="listini-serramenti/matrice"
            element={
              withCompanyPermission("canViewSettingsPricing", <FeatureRoute featureKey="listini_serramenti_avanzati">
                <ErrorBoundary title="Errore matrice listini">
                  <MatriceListiniPage />
                </ErrorBoundary>
              </FeatureRoute>)
            }
          />
          <Route path="margini" element={withCompanyPermission("canViewCosts", <SettingsMargini />)} />
          <Route path="scontistica" element={withCompanyPermission("canViewSettingsScontistica", <SettingsScontistica />)} />
          <Route path="approvazioni" element={withCompanyPermission("canViewCosts", <SettingsApprovazioni />)} />
          {/* Tutti gli automatismi dell'azienda in un posto solo (15/11/2026): una riga per automatismo. */}
          <Route path="automazioni" element={withCompanyPermission("canViewCosts", <SettingsAutomazioni />)} />
          {/* Clausole contrattuali + testi mostrati al cliente quando firma */}
          <Route path="contratti-e-condizioni" element={withCompanyPermission("canViewCondizioni", <SettingsCondizioni />)} />
          {/* Un modello a pagina intera (07/11/2026): al posto del popup. */}
          <Route path="contratti-e-condizioni/modello/:id" element={withCompanyPermission("canViewCondizioni", <SettingsCondizioniModello />)} />
          {/* Le condizioni stanno in una pagina sola (07/11/2026): le vecchie pagine sono schede di quella. */}
          <Route path="condizioni-firma" element={<Navigate to="/azienda/impostazioni/contratti-e-condizioni?scheda=firma" replace />} />
          <Route path="stati-ordine" element={withCompanyPermission("canViewSettingsOrders", <SettingsOrderStatus />)} />
          <Route path="cartelle-documenti" element={withCompanyPermission("canViewSettingsOrders", <SettingsCartelleDocumenti />)} />
          <Route path="fornitori" element={withCompanyPermission("canViewSettingsSuppliers", <SettingsSuppliers />)} />
          <Route path="qr-codici" element={withCompanyPermission("canViewSettingsOrders", <SettingsQrCodici />, canEnterQrSettings)} />
          <Route path="categorie-costi" element={withCompanyPermission("canViewCosts", <SettingsCostCategories />)} />
          <Route path="automazioni-finanza" element={withCompanyPermission("canViewCosts", <SettingsFinanceAutomation />)} />
          <Route path="tag" element={withCompanyPermission("canViewSettingsCustomization", <SettingsTags />)} />
          <Route path="motivi-perdita" element={withCompanyPermission("canViewSettingsCustomization", <SettingsMotiviPerdita />)} />
          <Route path="campi-personalizzati" element={withCompanyPermission("canViewSettingsCustomization", <SettingsCustomFields />)} />
          <Route path="sequenze" element={withCompanyPermission("canViewSettingsCustomization", <SettingsPipelines />)} />
          <Route path="calendari" element={withCompanyPermission("canViewSettingsCustomization", <SettingsMarketingCalendars />)} />
          <Route path="calendari-lavori" element={withCompanyPermission("canViewSettingsOrders", <SettingsCalendariLavori />)} />
          <Route path="programmazione-operativa" element={withCompanyPermission("canViewSettingsOrders", <ModalitaOperativa />)} />
          <Route path="rapportini-cantiere" element={withCompanyPermission("canViewSettingsOrders", <SettingsRapportiniCantiere />)} />
          <Route path="modelli-fasi" element={withCompanyPermission("canViewSettingsOrders", <SettingsModelliFasi />)} />
          <Route path="modelli-pagamento" element={withCompanyPermission("canViewSettingsOrders", <SettingsModelliPagamento />)} />
          <Route path="commesse-generali" element={withCompanyPermission("canViewSettingsOrders", <SettingsCommesseGenerali />)} />
          <Route path="acquisti-materiali" element={withCompanyPermission("canViewSettingsOrders", <SettingsAcquistiMateriali />)} />
          {/* IMP3: Persone & Accessi — pagina unica con 4 tab */}
          <Route path="persone" element={withCompanyPermission("canViewSettingsPeople", <SettingsPeople />)} />
          {/* Redirect delle 4 route precedenti → pagina unificata con tab corretto */}
          <Route path="utenti" element={<Navigate to="/azienda/impostazioni/persone?tab=utenti" replace />} />
          <Route path="utenti/:userId" element={withCompanyPermission("canViewSettingsPeople", <SettingsUserDetail />)} />
          <Route path="venditori" element={<Navigate to="/azienda/impostazioni/persone?tab=venditori" replace />} />
          <Route path="staff" element={<Navigate to="/azienda/impostazioni/persone?tab=staff" replace />} />
          <Route path="sedi" element={withCompanyPermission("canViewSettingsPeople", <SettingsSedi />, canEnterLocationSettings)} />
          <Route path="documenti-azienda" element={withCompanyPermission("canViewSettingsProfile", <SettingsDocumentiAzienda />)} />
          <Route path="team" element={<Navigate to="/azienda/impostazioni/persone?tab=team" replace />} />
          {/* IMP4: Sicurezza & Privacy — privacy, dashboard e registro; password/2FA in Mio Profilo */}
          <Route path="sicurezza-privacy" element={withCompanyPermission("canViewSettingsSecurity", <SettingsSecurityHub />)} />
          <Route path="esporta-dati" element={withCompanyPermission("canViewSettingsSecurity", <SettingsEsportaDati />)} />
          {/* Redirect delle route precedenti → nuova destinazione corretta */}
          <Route path="sicurezza" element={<Navigate to="/azienda/impostazioni/mio-profilo?tab=sicurezza" replace />} />
          <Route path="security-dashboard" element={<Navigate to="/azienda/impostazioni/sicurezza-privacy?tab=dashboard" replace />} />
          <Route path="attivita" element={<Navigate to="/azienda/impostazioni/sicurezza-privacy?tab=attivita" replace />} />
          {/* Integrazioni solo da tablet e computer (05/10/2026): da telefono si torna
              alle Impostazioni. Le pagine di ritorno OAuth (integrazioni/*-callback)
              sono rotte a parte e restano aperte. */}
          <Route path="integrazioni" element={withCompanyPermission("canViewSettingsIntegrations", <SoloTabletDesktop avviso="Le integrazioni si gestiscono da tablet o computer."><SettingsIntegrations /></SoloTabletDesktop>)} />
          {/* Decide chi ha agente_azione_decidi (solo admin dell'azienda): niente permesso coi soli diritti "Integrazioni". */}
          <Route path="da-approvare" element={withCompanyPermission("canViewSettingsIntegrations", <SettingsDaApprovare />, (permissions) => permissions.isAdmin)} />
          <Route path="whatsapp-bot" element={withCompanyPermission("canViewSettingsIntegrations", <SettingsWhatsAppBot />)} />
          <Route path="lead-forms" element={withCompanyPermission("canViewSettingsIntegrations", <FacebookFormsPage />)} />
          {/* Vecchi link e ritorni Stripe: tutti alla scheda Crediti del Piano.
              Il blocco iOS e il permesso sono sulla destinazione. */}
          <Route
            path="crediti"
            element={<SettingsCreditsRedirect />}
          />
          <Route path="api" element={withCompanyPermission("canViewSettingsIntegrations", <SettingsApiKeys />)} />
          <Route path="webhook" element={withCompanyPermission("canViewSettingsIntegrations", <SettingsWebhooks />)} />
          <Route path="dominio-email" element={withCompanyPermission("canViewMarketingEmail", <SettingsEmailDomain />, canEnterEmailDomain)} />
          <Route path="preferenze-email" element={withCompanyPermission("canViewMarketingEmail", <SettingsEmailPreferences />, canEnterEmailPreferences)} />
          <Route path="esiti-email" element={withCompanyPermission("canViewMarketingEmail", <EmailDeliveryPage />, canEnterEmailDelivery)} />
          <Route path="privacy" element={<Navigate to="/azienda/impostazioni/sicurezza-privacy?tab=privacy" replace />} />
          <Route path="branding" element={withCompanyPermission("canViewSettingsCustomization", <SettingsBranding />)} />
          <Route path="modelli-pdf" element={withCompanyPermission("canViewSettingsOrders", <SoloTabletDesktop avviso="Listini e modelli si gestiscono da tablet o computer."><SettingsModelliPdf /></SoloTabletDesktop>)} />
          <Route path="template-preventivi" element={withCompanyPermission("canViewSettingsPricing", <SettingsQuoteTemplates />)} />
          {/* AI Test Lab — gated all'interno della pagina (auto-redirect se non autorizzato) */}
          <Route path="ai-test-lab" element={withCompanyPermission("canViewMarketingAiAgent", <AITestLab />)} />
          <Route path="firma-elettronica" element={<Navigate to="/azienda/impostazioni/contratti-e-condizioni?scheda=firma-elettronica" replace />} />
          {/* v8.6.71 — Sopralluoghi spostato qui dentro SettingsLayout */}
          <Route path="sopralluoghi" element={withCompanyPermission("canViewSettingsCustomization", <SettingsSopralluoghi />)} />
          {/* v8.6.57 — Unico endpoint con tab interni (provider esterni + nativa).
              Il legacy path /fatturazione-nativa redirige a /fatturazione?tab=nativa
              per backward-compat (link diretti, bookmark utenti). */}
          <Route path="fatturazione" element={withCompanyPermission("canViewBilling", <SettingsFatturazioneUnified />)} />
          {/* La banca sta con la fatturazione, non fra le integrazioni: e' il conto dell'azienda. */}
          <Route path="banca" element={withCompanyPermission("canViewTesoreria", <SettingsBanca />)} />
          <Route path="fatturazione-nativa" element={<Navigate to="/azienda/impostazioni/fatturazione?tab=nativa" replace />} />
          {/* Apple Guideline 3.1.1 — su iOS native nascondiamo la gestione abbonamento Stripe */}
          <Route
            path="abbonamento"
            element={
              isIOSNativePlatform
                ? <IosBillingBlocked />
                // Piano e Pagamenti restano dell'amministratore. Chi ha solo
                // Fatturazione entra nella sola scheda Crediti (controllo interno).
                : withCompanyPermission("canViewBilling", <SettingsSubscriptionBilling />, (p) => p.isAdmin || p.canViewBilling)
            }
          />
          <Route path="form-builder" element={withCompanyPermission("canViewSettingsCustomization", <SettingsFormBuilder />)} />
          <Route path="numeri-telefono" element={withCompanyPermission("canViewSettingsIntegrations", <SettingsPhoneNumbers />)} />
          {/* Alias GHL-style: "Telefonia / Sistema telefonico" → pagina numeri */}
          <Route path="telefonia" element={<Navigate to="/azienda/impostazioni/numeri-telefono" replace />} />
        </Route>

        <Route path="ritenute-garanzia" element={withCompanyPermission("canViewOrders", <FeatureRoute featureKey="ritenute_garanzia"><ErrorBoundary title="Errore nel caricamento ritenute"><RitenuteGaranzia /></ErrorBoundary></FeatureRoute>)} />
        <Route path="foto-cantiere" element={<Navigate to="/azienda/ordini" replace />} />
        <Route path="gantt-ordini" element={<Navigate to="/azienda/calendario?view=gantt" replace />} />
        <Route path="contabilita-fiscale" element={withCompanyPermission("canViewPrimaNota", <FeatureRoute featureKey="contabilita_fiscale"><ErrorBoundary title="Errore nella contabilità fiscale"><ContabilitaFiscale /></ErrorBoundary></FeatureRoute>)} />
        <Route path="archivio-sostitutivo" element={withCompanyPermission("canViewPrimaNota", <FeatureRoute featureKey="archivio_sostitutivo"><ErrorBoundary title="Errore nell'archivio sostitutivo"><ArchivioSostitutivo /></ErrorBoundary></FeatureRoute>)} />

        {/* FEA — Firma Elettronica Avanzata + Documenti (gated: firma_fea) */}
        <Route path="firma-elettronica" element={withCompanyPermission("canViewFirmaElettronica", <FeatureRoute featureKey="firma_fea"><FirmaElettronicaHub /></FeatureRoute>)} />
        <Route path="firma-elettronica/nuovo-template" element={withCompanyPermission("canEditSettingsCustomization", <FeatureRoute featureKey="firma_fea"><NuovoTemplate /></FeatureRoute>)} />
      </Route>

      {/* Catch-all: un URL /azienda/* sconosciuto (link vecchio, typo, es.
          /azienda/dashboard) prima renderizzava NULL → pagina bianca senza
          errori, che in locale innescava il watchdog "local-dev-blank-screen".
          Redirect alla home app: l'index (AziendaIndex) decide poi la
          destinazione giusta per ruolo/permessi. */}
      <Route path="*" element={<Navigate to="/azienda" replace />} />
    </Routes>
  );
}
