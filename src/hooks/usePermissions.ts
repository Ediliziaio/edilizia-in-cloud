import { sharePermissionWatch, retryPermissionRead } from "@/lib/authorization/sharedPermissionWatch";
import { setOrderMoneyProjection } from "@/lib/orders/protectedOrderMoneyRequests";
import { hasOrderMoneyRules } from "@/lib/authorization/orderMoneyAccess";
import { impostaLetturaSenzaPrezzi } from "@/lib/acquisti/letturaSenzaPrezzi";
import { focusManager, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { logger } from "@/utils/logger";
import { withClientTimeout } from "@/lib/query-timeout";
import { resolveSelectedAccessRole } from "@/lib/auth/multiCompany";
import { useCurrentCommercialistaAccessMode } from "@/hooks/accountant/useAccountantPortalData";
import {parseStoredActionPolicy} from '../../shared/authorization/policy';
import type {ActionPolicy} from '../../shared/authorization/types';
import { conConsultazioniNegate } from '@/lib/authorization/consultazioniAccess';

export interface Permissions {
  canViewDashboard: boolean;
  canViewOrders: boolean;
  canEditOrders: boolean;
  canApproveVariations: boolean;
  /** Vede gli importi di VENDITA in commesse/preventivi (importo, prezzi, acconti). Default true. */
  canViewOrderAmounts: boolean;
  canViewOrderPaymentStatus: boolean;
  canViewWarehouse: boolean;
  canEditWarehouse: boolean;
  /** Mezzi e attrezzature: furgoni, mezzi e attrezzi con scadenze e tagliandi. */
  canViewMezzi: boolean;
  /** Modifica dei mezzi: segue la visibilità salvo «Sola lettura» (trigger in DB). */
  canEditMezzi: boolean;
  /** Operai in Manodopera e Mezzi: elenco, presenze del giorno, scheda. */
  canViewOperai: boolean;
  /** Modifica degli operai: segue la visibilità salvo «Sola lettura» (trigger in DB). */
  canEditOperai: boolean;
  canViewCalendar: boolean;
  canViewCustomers: boolean;
  canEditCustomers: boolean;
  canViewEmployees: boolean;
  /** Può approvare ordini/commesse */
  canApproveOrders: boolean;
  /** Può eliminare ordini/commesse (singola e bulk) */
  canDeleteOrders: boolean;
  /** Può esportare l'anagrafica clienti */
  canExportClients: boolean;
  /** Gestione pagamenti/incassi */
  canManagePayments: boolean;
  /** Gestione fornitori */
  canManageSuppliers: boolean;
  /** Gestione articoli/listino magazzino */
  canManageWarehouseItems: boolean;
  /** Report finanziari */
  canViewFinancialReports: boolean;
  /** Attività (pagina /azienda/attivita): vede le task di tutto il team; false = solo le proprie. */
  canViewTeamTasks: boolean;
  /** Calendario: vede appuntamenti/eventi di tutto il team; false = solo i propri. */
  canViewAllTeamCalendar: boolean;
  canViewTickets: boolean;
  canEditTickets: boolean;
  canViewForecast: boolean;
  canViewSettings: boolean; // aggregate: true if any canViewSettings* is true
  canViewUsers: boolean;
  // Granular settings permissions
  canViewSettingsProfile: boolean;
  canEditSettingsProfile: boolean;
  canViewSettingsOrders: boolean;
  canEditSettingsOrders: boolean;
  canViewSettingsCustomization: boolean;
  canEditSettingsCustomization: boolean;
  canViewSettingsPeople: boolean;
  canEditSettingsPeople: boolean;
  canViewSettingsSecurity: boolean;
  // Granular settings: Listino & Prezzi / Fornitori / Integrazioni & Canali
  canViewSettingsPricing: boolean;
  canEditSettingsPricing: boolean;
  // Contratti e condizioni (07/11/2026): l'archivio delle clausole e dei modelli.
  canViewCondizioni: boolean;
  canManageCondizioni: boolean;
  canRiscrivereCondizioni: boolean;
  // Granularità Listino & Prezzi: toggle dedicati; pricing pieno = master.
  canViewSettingsScontistica: boolean;
  canEditSettingsScontistica: boolean;
  canViewSettingsFinanziamenti: boolean;
  canEditSettingsFinanziamenti: boolean;
  canViewSettingsBundle: boolean;
  canEditSettingsBundle: boolean;
  canViewSettingsSuppliers: boolean;
  canEditSettingsSuppliers: boolean;
  canViewSettingsIntegrations: boolean;
  canEditSettingsIntegrations: boolean;
  canViewMarketing: boolean;
  canEditMarketing: boolean;
  canViewCruscotto: boolean;
  canViewBilling: boolean;
  canViewScadenzario: boolean;
  canViewPrimaNota: boolean;
  canViewCosts: boolean;
  /** La RPC dei debiti di commessa richiede entrambi i permessi espliciti. */
  canViewOrderPayables?: boolean;
  /** Visibilità MARGINI (margine €/%, provvigioni). Distinto da canViewCosts:
   *  un commerciale può vedere costi senza margini o viceversa. */
  canViewMargins: boolean;
  canViewPrevisionale: boolean;
  canViewTesoreria: boolean;
  canViewBankBalances: boolean;
  canReconcileBankTransactions: boolean;
  canViewPersone: boolean;
  /** Crea e modifica il Personale: schede, presenze, assenze, timbrature,
   *  documenti, richieste, sedi, festività, candidati. Segue «Personale & HR»
   *  come le altre coppie vista/modifica, e la sola lettura lo spegne. */
  canEditPersone: boolean;
  /** Fruizione area Formazione (/azienda/formazione) */
  canViewFormazione: boolean;
  /** Gestisce i corsi: li crea, li assegna e vede a che punto sono (/azienda/corsi) */
  canManagePortal: boolean;
  /** Crea e modifica i corsi (/azienda/corsi). Finché la colonna `can_create_courses`
   *  non c'è, segue canManagePortal (vedi mapDbRowToPermissions). */
  canCreateCourses: boolean;
  // Granular marketing permissions
  canViewMarketingDashboard: boolean;
  canViewCallcenterDashboard: boolean;
  canViewMarketingContacts: boolean;
  canEditMarketingContacts: boolean;
  canViewMarketingOpportunities: boolean;
  canEditMarketingOpportunities: boolean;
  canViewMarketingActivities: boolean;
  canViewMarketingAppointments: boolean;
  canViewMarketingAutomations: boolean;
  canViewMarketingAiAgent: boolean;
  canViewMarketingEmail: boolean;
  canViewMarketingWhatsapp: boolean;
  /** Global company WhatsApp operations: raw permission checks, not marketing navigation aggregates. */
  canViewCompanyWhatsappInbox: boolean;
  canSendCompanyWhatsapp: boolean;
  canManageCompanyWhatsappQueue: boolean;
  canViewMarketingReports: boolean;
  canViewInterventi: boolean;
  canViewManutenzione: boolean;
  canViewSicurezzaCantiere: boolean;
  canViewSubappaltatori: boolean;
  /** LUL, F24 e documenti mensili riservati: non ereditato da Sicurezza cantiere. */
  canViewSubappaltatoriAmministrazione: boolean;
  canViewGiornaleLavori: boolean;
  /** Modifica/compila il Giornale Lavori (rapportini) */
  canEditGiornaleLavori: boolean;
  /** Sopralluoghi tecnici (prima ereditavano da CRM contatti) */
  canViewSopralluoghi: boolean;
  /** Preventivi (prima ereditavano da CRM opportunità) */
  canViewPreventivi: boolean;
  canEditPreventivi: boolean;
  /** Autorizzato a impostare/approvare sconti oltre soglia (approvazione sconti).
   *  Distinto da canEditPreventivi: uno può creare preventivi ma non forzare gli
   *  sconti — deve usare "Richiedi approvazione". Gli admin d'azienda ce l'hanno. */
  canApproveDiscounts: boolean;
  canViewAutomazioni: boolean;
  canViewRenderAi: boolean;
  canViewSalesOs: boolean;
  canViewSmsMarketing: boolean;
  /** Modulo Firma Elettronica (FEA) — cantieri + CRM */
  canViewFirmaElettronica: boolean;
  /** Valida i materiali di una fase (il tecnico) e approva le scomposizioni proposte dall'AI. */
  canValidateBom: boolean;
  /** Ufficio acquisti: «Acquisti da fare», richieste d'offerta e ordini dalle distinte validate. */
  canManagePurchasing: boolean;
  /** Modulo Reputazione (gestione recensioni) */
  canViewReputazione: boolean;
  /** Modulo Controllo di Gestione (MP-CG): admin o canViewCruscotto/Billing. */
  canViewControlloGestione: boolean;
  isAdmin: boolean;
  isLoading: boolean;
  loadError?: string | null;
  onlyAssigned: boolean;
  /** Work/field scope is independent from the CRM portfolio switch. */
  onlyAssignedWork?: boolean;
  /** Vede tutte e sole le commesse dei magazzini a cui è assegnato (più le proprie). */
  onlyMyWarehouse: boolean;
  /** Aree visibili all'utente. Vuoto = tutte le aree. */
  visibleAreas: string[];
  /** Pipeline visibili all'utente (id). Vuoto = tutte. La regola vera la
   *  applica il database (policy RESTRICTIVE): qui è solo da leggere. */
  pipelineVisibili: string[];
  /** Vede le sue aree ma non crea e non modifica nulla (staff_permissions.sola_lettura).
   *  Serve anche dove non c'è una colonna di modifica: appuntamenti, attività,
   *  sopralluoghi (in DB policy RESTRICTIVE con utente_sola_lettura). */
  solaLettura: boolean;
  /** Nullable additive configuration; absent on every unchanged legacy user. */
  actionPolicy?: ActionPolicy;
  actionPolicyInvalid?: boolean;
  actionPermissionsRevision?: number;
  /** Studio commercialista che guarda un'azienda cliente, con qualunque delega. Le fatture
   *  importate le legge soltanto; costi, scadenze e prima nota li scrive solo con la delega operativa. */
  studioDelegato?: boolean;
  /** Studio commercialista con delega operativa su questa azienda: registra contabilità e IVA
   *  (il server lo ricontrolla con contabilita_puo_scrivere). Non è un amministratore. */
  studioOperativo?: boolean;
}

// Esportato per il test contratto permissionsRegistryParity: ogni permesso
// configurabile nelle dialog DEVE essere caricato qui, altrimenti è un
// "toggle morto" (classe di bug: can_view_all_team_calendar, can_approve_discounts).
export const STAFF_PERMISSIONS_SELECT_KEYS = [
  "can_view_dashboard",
  "can_view_orders",
  "can_edit_orders",
  "can_approve_variations",
  "can_view_order_amounts",
  "can_view_order_payment_status",
  "can_view_warehouse",
  "can_edit_warehouse",
  "can_view_mezzi",
  "can_edit_mezzi",
  "can_view_operai",
  "can_edit_operai",
  "can_view_calendar",
  "can_view_customers",
  "can_edit_customers",
  "can_view_employees",
  "can_view_tickets",
  "can_edit_tickets",
  "can_view_forecast",
  "can_view_users",
  "can_view_settings",
  "can_view_settings_profile",
  "can_edit_settings_profile",
  "can_view_settings_orders",
  "can_edit_settings_orders",
  "can_view_settings_customization",
  "can_edit_settings_customization",
  "can_view_settings_people",
  "can_edit_settings_people",
  "can_view_settings_security",
  "can_view_settings_pricing",
  "can_edit_settings_pricing",
  "can_view_condizioni",
  "can_manage_condizioni",
  "can_riscrivere_condizioni",
  "can_view_settings_scontistica",
  "can_edit_settings_scontistica",
  "can_view_settings_finanziamenti",
  "can_edit_settings_finanziamenti",
  "can_view_settings_bundle",
  "can_edit_settings_bundle",
  "can_view_settings_suppliers",
  "can_edit_settings_suppliers",
  "can_view_settings_integrations",
  "can_edit_settings_integrations",
  "can_view_marketing",
  "can_edit_marketing",
  "can_view_marketing_dashboard",
  "can_view_callcenter_dashboard",
  "can_view_marketing_contacts",
  "can_edit_marketing_contacts",
  "can_view_marketing_opportunities",
  "can_edit_marketing_opportunities",
  "can_view_marketing_activities",
  "can_view_marketing_appointments",
  "can_view_marketing_automations",
  "can_view_marketing_ai_agent",
  "can_view_marketing_email",
  "can_view_marketing_whatsapp",
  "can_view_marketing_reports",
  "can_view_cruscotto",
  "can_view_billing",
  "can_view_scadenzario",
  "can_view_prima_nota",
  "can_view_costs",
  "can_view_margins",
  "can_view_tesoreria",
  "can_view_bank_balances", "can_reconcile_bank_transactions",
  "can_view_persone",
  "can_edit_persone",
  "can_view_formazione",
  "can_manage_portal",
  "can_view_controllo_gestione",
  "can_view_interventi",
  "can_view_manutenzione",
  "can_view_sicurezza_cantiere",
  "can_view_subappaltatori",
  "can_view_subappaltatori_amministrazione",
  "can_view_giornale_lavori",
  "can_edit_giornale_lavori",
  "can_view_sopralluoghi",
  "can_view_preventivi",
  "can_edit_preventivi",
  "can_approve_discounts",
  "can_view_automazioni",
  "can_view_render_ai",
  "can_view_sales_os",
  "can_view_sms_marketing",
  "can_view_firma_elettronica",
  "can_validate_bom",
  "can_manage_purchasing",
  "can_view_reputazione",
  "can_view_team_tasks",
  "can_view_all_team_calendar",
  // 2026-07-12: erano configurabili nelle dialog ma MAI caricati a runtime
  // (toggle morti). NB: can_view_messaggi_esterni resta fuori — feature rimossa.
  "can_approve_orders",
  "can_delete_orders",
  "can_export_clients",
  "can_manage_payments",
  "can_manage_suppliers",
  "can_manage_warehouse_items",
  "can_view_financial_reports",
  "office_profile",
  "only_assigned",
  "only_my_warehouse",
  "sola_lettura",
  "permessi_dettagliati",
  "visible_areas",
  "pipeline_visibili",
];
// Metadata is deliberately outside presets/default writes: an old editor must
// never reset the action policy by sending a complete legacy record.
export const STAFF_AUTHORIZATION_METADATA_KEYS = ['action_permissions','action_permissions_revision'] as const;
const STAFF_PERMISSIONS_SELECT = [...STAFF_PERMISSIONS_SELECT_KEYS,...STAFF_AUTHORIZATION_METADATA_KEYS].join(",");

export const ALL_PERMISSIONS: Permissions = {
  canViewDashboard: true, canViewOrders: true, canEditOrders: true, canApproveVariations:true,
  canViewOrderAmounts: true,
  canViewOrderPaymentStatus: true,
  canViewWarehouse: true, canEditWarehouse: true, canViewCalendar: true,
  canViewMezzi: true, canEditMezzi: true,
  canViewOperai: true, canEditOperai: true,
  canViewCustomers: true, canEditCustomers: true, canViewEmployees: true,
  canViewTickets: true, canEditTickets: true, canViewForecast: true,
  canViewSettings: true, canViewUsers: true,
  canViewSettingsProfile: true, canEditSettingsProfile: true,
  canViewSettingsOrders: true, canEditSettingsOrders: true,
  canViewSettingsCustomization: true, canEditSettingsCustomization: true,
  canViewSettingsPeople: true, canEditSettingsPeople: true,
  canViewSettingsSecurity: true,
  canViewSettingsPricing: true, canEditSettingsPricing: true,
  canViewCondizioni: true, canManageCondizioni: true, canRiscrivereCondizioni: true,
  canViewSettingsScontistica: true, canEditSettingsScontistica: true,
  canViewSettingsFinanziamenti: true, canEditSettingsFinanziamenti: true,
  canViewSettingsBundle: true, canEditSettingsBundle: true,
  canViewSettingsSuppliers: true, canEditSettingsSuppliers: true,
  canViewSettingsIntegrations: true, canEditSettingsIntegrations: true,
  canViewMarketing: true, canEditMarketing: true,
  canViewCruscotto: true,
  canViewBilling: true, canViewScadenzario: true,
  canViewPrimaNota: true, canViewCosts: true, canViewOrderPayables: true, canViewMargins: true,
  canViewPrevisionale: true, canViewTesoreria: true, canViewBankBalances: true, canReconcileBankTransactions: true,
  canViewPersone: true, canEditPersone: true,
  canViewFormazione: true, canManagePortal: true, canCreateCourses: true,
  canViewMarketingDashboard: true, canViewCallcenterDashboard: true, canViewMarketingContacts: true,
  canEditMarketingContacts: true, canViewMarketingOpportunities: true,
  canEditMarketingOpportunities: true, canViewMarketingActivities: true,
  canViewMarketingAppointments: true, canViewMarketingAutomations: true,
  canViewMarketingAiAgent: true, canViewMarketingEmail: true,
  canViewMarketingWhatsapp: true, canViewMarketingReports: true,
  canViewCompanyWhatsappInbox: true, canSendCompanyWhatsapp: true, canManageCompanyWhatsappQueue: true,
  canViewInterventi: true, canViewManutenzione: true,
  canViewSicurezzaCantiere: true, canViewSubappaltatori: true, canViewSubappaltatoriAmministrazione: true,
  canViewGiornaleLavori: true,
  canEditGiornaleLavori: true,
  canViewSopralluoghi: true,
  canViewPreventivi: true, canEditPreventivi: true,
  canApproveDiscounts: true,
  canViewAutomazioni: true, canViewRenderAi: true,
  canViewSalesOs: true, canViewSmsMarketing: true,
  canViewFirmaElettronica: true, canViewReputazione: true,
  canValidateBom: true, canManagePurchasing: true,
  canViewControlloGestione: true,
  canViewTeamTasks: true, canViewAllTeamCalendar: true,
  canApproveOrders: true, canDeleteOrders: true, canExportClients: true,
  canManagePayments: true, canManageSuppliers: true, canManageWarehouseItems: true,
  canViewFinancialReports: true,
  isAdmin: true, isLoading: false, loadError: null, onlyAssigned: false, onlyMyWarehouse: false, visibleAreas: [], pipelineVisibili: [],
  solaLettura: false,
};

const NO_PERMISSIONS: Permissions = {
  canViewDashboard: false, canViewOrders: false, canEditOrders: false, canApproveVariations:false,
  canViewOrderAmounts: false,
  canViewOrderPaymentStatus: false,
  canViewWarehouse: false, canEditWarehouse: false, canViewCalendar: false,
  canViewMezzi: false, canEditMezzi: false,
  canViewOperai: false, canEditOperai: false,
  canViewCustomers: false, canEditCustomers: false, canViewEmployees: false,
  canViewTickets: false, canEditTickets: false, canViewForecast: false,
  canViewSettings: false, canViewUsers: false,
  canViewSettingsProfile: false, canEditSettingsProfile: false,
  canViewSettingsOrders: false, canEditSettingsOrders: false,
  canViewSettingsCustomization: false, canEditSettingsCustomization: false,
  canViewSettingsPeople: false, canEditSettingsPeople: false,
  canViewSettingsSecurity: false,
  canViewSettingsPricing: false, canEditSettingsPricing: false,
  canViewCondizioni: false, canManageCondizioni: false, canRiscrivereCondizioni: false,
  canViewSettingsScontistica: false, canEditSettingsScontistica: false,
  canViewSettingsFinanziamenti: false, canEditSettingsFinanziamenti: false,
  canViewSettingsBundle: false, canEditSettingsBundle: false,
  canViewSettingsSuppliers: false, canEditSettingsSuppliers: false,
  canViewSettingsIntegrations: false, canEditSettingsIntegrations: false,
  canViewMarketing: false, canEditMarketing: false,
  canViewCruscotto: false,
  canViewBilling: false, canViewScadenzario: false,
  canViewPrimaNota: false, canViewCosts: false, canViewOrderPayables: false, canViewMargins: false,
  canViewPrevisionale: false, canViewTesoreria: false, canViewBankBalances: false, canReconcileBankTransactions: false,
  canViewPersone: false, canEditPersone: false,
  canViewFormazione: false, canManagePortal: false, canCreateCourses: false,
  canViewMarketingDashboard: false, canViewCallcenterDashboard: false, canViewMarketingContacts: false,
  canEditMarketingContacts: false, canViewMarketingOpportunities: false,
  canEditMarketingOpportunities: false, canViewMarketingActivities: false,
  canViewMarketingAppointments: false, canViewMarketingAutomations: false,
  canViewMarketingAiAgent: false, canViewMarketingEmail: false,
  canViewMarketingWhatsapp: false, canViewMarketingReports: false,
  canViewCompanyWhatsappInbox: false, canSendCompanyWhatsapp: false, canManageCompanyWhatsappQueue: false,
  canViewInterventi: false, canViewManutenzione: false,
  canViewSicurezzaCantiere: false, canViewSubappaltatori: false, canViewSubappaltatoriAmministrazione: false,
  canViewGiornaleLavori: false,
  canEditGiornaleLavori: false,
  canViewSopralluoghi: false,
  canViewPreventivi: false, canEditPreventivi: false,
  canApproveDiscounts: false,
  canViewAutomazioni: false, canViewRenderAi: false,
  canViewSalesOs: false, canViewSmsMarketing: false,
  canViewFirmaElettronica: false, canViewReputazione: false,
  canValidateBom: false, canManagePurchasing: false,
  canViewControlloGestione: false,
  canViewTeamTasks: false, canViewAllTeamCalendar: false,
  canApproveOrders: false, canDeleteOrders: false, canExportClients: false,
  canManagePayments: false, canManageSuppliers: false, canManageWarehouseItems: false,
  canViewFinancialReports: false,
  isAdmin: false, isLoading: false, loadError: null, onlyAssigned: false, onlyMyWarehouse: false, visibleAreas: [], pipelineVisibili: [],
  solaLettura: false,
};

// Permessi del commercialista quando opera su un'azienda cliente delegata
// (currentAccessRole === 'accountant'). Coerente con
// COMMERCIALISTA_ALLOWED_URLS in CompanyLayout: vede cantieri, magazzino,
// controllo gestione, finanza, persone — non marketing/vendita/automazioni.
// Edit per default = false (sola lettura). Per access_mode='operational'
// in futuro si potranno abilitare i canEdit*.
const COMMERCIALISTA_PERMISSIONS: Permissions = {
  studioDelegato: true,
  canViewDashboard: true,
  canViewCruscotto: true,
  canViewControlloGestione: true,
  // Cantieri & Lavori
  canViewOrders: true, canEditOrders: false, canApproveVariations:false,
  canViewOrderAmounts: true,
  canViewOrderPaymentStatus: true,
  canViewWarehouse: true, canEditWarehouse: false,
  // Il parco mezzi è gestione interna dell'impresa: al commercialista no.
  canViewMezzi: false, canEditMezzi: false,
  // Presenze e costi degli operai sono gestione interna: al commercialista no.
  canViewOperai: false, canEditOperai: false,
  canViewCalendar: true,
  canViewCustomers: true, canEditCustomers: false,
  canViewSubappaltatori: true, canViewSubappaltatoriAmministrazione: false,
  canViewSicurezzaCantiere: true,
  canViewGiornaleLavori: true,
  canEditGiornaleLavori: false,
  canViewSopralluoghi: false,
  canViewPreventivi: false, canEditPreventivi: false,
  canApproveDiscounts: false,
  canViewInterventi: true,
  canViewManutenzione: true,
  canViewTickets: true, canEditTickets: false,
  // Finanza
  canViewBilling: true,
  canViewScadenzario: true,
  canViewPrimaNota: true,
  canViewCosts: true,
  canViewOrderPayables: false,
  canViewMargins: true,
  canViewPrevisionale: true,
  canViewTesoreria: true, canViewBankBalances: true, canReconcileBankTransactions: false,
  canViewForecast: true,
  // Persone (lettura HR): legge, non modifica
  canViewPersone: true,
  canEditPersone: false,
  canViewEmployees: true,
  // Formazione/Portale: il commercialista esterno non ne ha bisogno
  canViewFormazione: false,
  canManagePortal: false,
  canCreateCourses: false,
  // Settings: ESPLICITAMENTE NO — il commercialista non deve modificare
  // o vedere la configurazione dell'azienda cliente (anagrafica, fornitori,
  // listini, branding, abbonamento, utenti, sicurezza)
  canViewSettingsProfile: false,
  canViewSettings: false,
  // ESPLICITAMENTE NO marketing / automazioni / vendita
  canViewMarketing: false, canEditMarketing: false,
  canViewMarketingDashboard: false, canViewCallcenterDashboard: false, canViewMarketingContacts: false,
  canEditMarketingContacts: false, canViewMarketingOpportunities: false,
  canEditMarketingOpportunities: false, canViewMarketingActivities: false,
  canViewMarketingAppointments: false, canViewMarketingAutomations: false,
  canViewMarketingAiAgent: false, canViewMarketingEmail: false,
  canViewMarketingWhatsapp: false, canViewMarketingReports: false,
  canViewCompanyWhatsappInbox: false, canSendCompanyWhatsapp: false, canManageCompanyWhatsappQueue: false,
  canViewSmsMarketing: false,
  canViewSalesOs: false,
  // Firma elettronica / reputazione: non pertinenti al commercialista esterno
  canViewFirmaElettronica: false,
  canViewReputazione: false,
  // Distinte e acquisti: il commercialista non valida e non ordina.
  canValidateBom: false, canManagePurchasing: false,
  // Supervisione in sola lettura: vede il calendario del team ma non gestisce attività
  canViewTeamTasks: false,
  canViewAllTeamCalendar: true,
  // Sola lettura: nessuna azione dispositiva; i report finanziari sì (è il commercialista)
  canApproveOrders: false, canDeleteOrders: false, canExportClients: false,
  canManagePayments: false, canManageSuppliers: false, canManageWarehouseItems: false,
  canViewFinancialReports: true,
  canViewAutomazioni: false,
  canViewRenderAi: false,
  // Settings amministrativi → no
  canViewUsers: false,
  canEditSettingsProfile: false,
  canViewSettingsOrders: false, canEditSettingsOrders: false,
  canViewSettingsCustomization: false, canEditSettingsCustomization: false,
  canViewSettingsPeople: false, canEditSettingsPeople: false,
  canViewSettingsSecurity: false,
  // Commercialista esterno: nessun accesso alla configurazione azienda
  canViewSettingsPricing: false, canEditSettingsPricing: false,
  canViewCondizioni: false, canManageCondizioni: false, canRiscrivereCondizioni: false,
  canViewSettingsScontistica: false, canEditSettingsScontistica: false,
  canViewSettingsFinanziamenti: false, canEditSettingsFinanziamenti: false,
  canViewSettingsBundle: false, canEditSettingsBundle: false,
  canViewSettingsSuppliers: false, canEditSettingsSuppliers: false,
  canViewSettingsIntegrations: false, canEditSettingsIntegrations: false,
  isAdmin: false, isLoading: false, loadError: null, onlyAssigned: false, onlyMyWarehouse: false, visibleAreas: [], pipelineVisibili: [],
  solaLettura: false,
};

// ─────────────────────────────────────────────────────────────────────────────
// Helper: mappa la riga DB `staff_permissions` → oggetto Permissions.
// Estratto per essere riusato sia per l'utente loggato sia per "Visualizza come"
// (quando un super_admin vuole vedere esattamente quello che vede un suo utente).
// ─────────────────────────────────────────────────────────────────────────────
export function mapDbRowToPermissions(row: Record<string, unknown> | null | undefined): Permissions {
  const r = (row ?? {}) as Record<string, unknown>;
  const g = (key: string): boolean => r[key] === true;
  const solaLettura = r["sola_lettura"] === true;
  const companyWhatsappScope = !g("only_assigned") && !g("only_my_warehouse");

  const mapped: Permissions = {
    canViewDashboard:  g("can_view_dashboard"),
    canViewOrders:     g("can_view_orders"),
    canEditOrders:     g("can_edit_orders"),
    canApproveVariations: g("can_approve_variations"),
    // Default VISIBILE: importi mostrati salvo esplicito false (retrocompat).
    canViewOrderAmounts: r["can_view_order_amounts"] !== false,
    canViewOrderPaymentStatus: r["can_view_order_amounts"] !== false || g("can_view_order_payment_status"),
    canViewWarehouse:  g("can_view_warehouse"),
    canEditWarehouse:  g("can_edit_warehouse"),
    canViewMezzi:      g("can_view_mezzi"),
    canEditMezzi:      g("can_edit_mezzi"),
    canViewOperai:     g("can_view_operai"),
    canEditOperai:     g("can_edit_operai"),
    canViewCalendar:   g("can_view_calendar"),
    canViewCustomers:  g("can_view_customers"),
    canEditCustomers:  g("can_edit_customers"),
    canViewEmployees:  g("can_view_employees"),
    canViewTickets:    g("can_view_tickets"),
    canEditTickets:    g("can_edit_tickets"),
    canViewForecast:   g("can_view_forecast") && g("can_view_bank_balances"),
    canViewUsers:      g("can_view_users"),
    canViewSettingsProfile:       g("can_view_settings_profile"),
    canEditSettingsProfile:       g("can_edit_settings_profile"),
    canViewSettingsOrders:        g("can_view_settings_orders"),
    canEditSettingsOrders:        g("can_edit_settings_orders"),
    canViewSettingsCustomization: g("can_view_settings_customization"),
    canEditSettingsCustomization: g("can_edit_settings_customization"),
    canViewSettingsPeople:        g("can_view_settings_people"),
    canEditSettingsPeople:        g("can_edit_settings_people"),
    canViewSettingsSecurity:      g("can_view_settings_security"),
    canViewSettingsPricing:       g("can_view_settings_pricing"),
    canEditSettingsPricing:       g("can_edit_settings_pricing"),
    // Contratti e condizioni: chi gestisce Listino & Prezzi li ha già, senza
    // dover riaprire i permessi a mano alle aziende che ci sono già.
    canViewCondizioni:            g("can_view_condizioni") || g("can_view_settings_pricing"),
    canManageCondizioni:          g("can_manage_condizioni") || g("can_edit_settings_pricing"),
    canRiscrivereCondizioni:      g("can_riscrivere_condizioni") || g("can_edit_settings_pricing"),
    // Granularità Listino & Prezzi (13/7/2026): il toggle dedicato apre la
    // singola pagina; "Listino & Prezzi" pieno resta il master che apre tutto.
    canViewSettingsScontistica:   g("can_view_settings_scontistica") || g("can_view_settings_pricing"),
    canEditSettingsScontistica:   g("can_edit_settings_scontistica") || g("can_edit_settings_pricing"),
    canViewSettingsFinanziamenti: g("can_view_settings_finanziamenti") || g("can_view_settings_pricing"),
    canEditSettingsFinanziamenti: g("can_edit_settings_finanziamenti") || g("can_edit_settings_pricing"),
    canViewSettingsBundle:        g("can_view_settings_bundle") || g("can_view_settings_pricing"),
    canEditSettingsBundle:        g("can_edit_settings_bundle") || g("can_edit_settings_pricing"),
    canViewSettingsSuppliers:     g("can_view_settings_suppliers"),
    canEditSettingsSuppliers:     g("can_edit_settings_suppliers"),
    canViewSettingsIntegrations:  g("can_view_settings_integrations"),
    canEditSettingsIntegrations:  g("can_edit_settings_integrations"),
    canViewSettings:
      g("can_view_settings") || g("can_view_settings_profile") || g("can_view_settings_orders") ||
      g("can_view_settings_customization") || g("can_view_settings_people") || g("can_view_settings_security") ||
      g("can_view_settings_pricing") || g("can_view_settings_suppliers") || g("can_view_settings_integrations") ||
      g("can_view_settings_scontistica") || g("can_view_settings_finanziamenti") || g("can_view_settings_bundle"),
    canViewMarketing:
      g("can_view_marketing") || g("can_view_marketing_dashboard") || g("can_view_callcenter_dashboard") || g("can_view_marketing_contacts") ||
      g("can_view_marketing_opportunities") || g("can_view_marketing_activities") || g("can_view_marketing_appointments") ||
      g("can_view_marketing_automations") || g("can_view_marketing_ai_agent") || g("can_view_marketing_email") ||
      g("can_view_sms_marketing") || g("can_view_marketing_whatsapp") || g("can_view_marketing_reports") ||
      g("can_view_reputazione") || g("can_view_sales_os"),
    canEditMarketing:
      g("can_edit_marketing") || g("can_edit_marketing_contacts") || g("can_edit_marketing_opportunities"),
    canViewCruscotto:   g("can_view_cruscotto"),
    canViewBilling:     g("can_view_billing"),
    canViewScadenzario: g("can_view_scadenzario"),
    canViewPrimaNota:   g("can_view_prima_nota"),
    // Chi fa gli ordini vede i costi: senza non potrebbe comprare.
    canViewOrderPayables: g("can_view_orders") && g("can_view_costs"),
    canViewCosts:       g("can_view_costs") || g("can_manage_purchasing"),
    canViewMargins:     g("can_view_margins"),
    canViewPrevisionale: g("can_view_forecast") && g("can_view_bank_balances"),
    canViewTesoreria:   g("can_view_tesoreria"),
    canViewBankBalances: g("can_view_bank_balances"),
    canReconcileBankTransactions: g("can_view_tesoreria") && g("can_reconcile_bank_transactions") && !solaLettura,
    canViewPersone:     g("can_view_persone"),
    canEditPersone:     g("can_edit_persone") && !solaLettura,
    canViewFormazione:  g("can_view_formazione"),
    canManagePortal:    g("can_manage_portal"),
    // La colonna `can_create_courses` non c'è in staff_permissions (verificato il
    // 09/10/2026: la migrazione 20271230000000 che la prevede risulta nel registro
    // ma la colonna manca). Finché non c'è, la creazione dei corsi segue
    // «Crea corsi» (can_manage_portal). Con la colonna diventerà `g("can_create_courses")` puro:
    // i passi sono scritti in testa a quella migrazione.
    canCreateCourses:   g("can_create_courses") || g("can_manage_portal"),
    canViewMarketingDashboard:     g("can_view_marketing_dashboard"),
    canViewCallcenterDashboard:    g("can_view_callcenter_dashboard"),
    canViewMarketingContacts:      g("can_view_marketing_contacts"),
    canEditMarketingContacts:      g("can_edit_marketing_contacts"),
    canViewMarketingOpportunities: g("can_view_marketing_opportunities"),
    canEditMarketingOpportunities: g("can_edit_marketing_opportunities"),
    canViewMarketingActivities:    g("can_view_marketing_activities"),
    canViewMarketingAppointments:  g("can_view_marketing_appointments"),
    // Automazioni: un solo permesso per lista e costruttore. Le colonne sono
    // due (le 5 tabelle dei flussi accettano l'una o l'altra) e l'editor
    // mostra solo «Automazioni»: chi ne aveva una sola apriva la lista ma non
    // il costruttore, o il contrario (25/09/2026).
    canViewMarketingAutomations:   g("can_view_marketing_automations") || g("can_view_automazioni"),
    canViewMarketingAiAgent:       g("can_view_marketing_ai_agent"),
    canViewMarketingEmail:         g("can_view_marketing_email"),
    canViewMarketingWhatsapp:      g("can_view_marketing_whatsapp"),
    // Match companyOpenWaHandler/Auth exactly; navigation aggregates include
    // unrelated granular rights and cannot authorize company-wide WhatsApp.
    canViewCompanyWhatsappInbox: companyWhatsappScope && (g("can_view_marketing_contacts") || g("can_view_marketing") || (!solaLettura && g("can_edit_marketing"))),
    canSendCompanyWhatsapp: companyWhatsappScope && !solaLettura && (g("can_edit_marketing_contacts") || g("can_edit_marketing") || g("can_edit_settings_integrations")),
    canManageCompanyWhatsappQueue: companyWhatsappScope && !solaLettura && (g("can_edit_marketing_automations") || g("can_edit_automazioni") || g("can_edit_marketing")),
    canViewMarketingReports:       g("can_view_marketing_reports"),
    canViewInterventi:        g("can_view_interventi"),
    canViewManutenzione:      g("can_view_manutenzione"),
    canViewSicurezzaCantiere: g("can_view_sicurezza_cantiere"),
    canViewSubappaltatori:    g("can_view_subappaltatori"),
    canViewSubappaltatoriAmministrazione: g("can_view_subappaltatori_amministrazione"),
    canViewGiornaleLavori:    g("can_view_giornale_lavori"),
    canEditGiornaleLavori:    g("can_edit_giornale_lavori"),
    canViewSopralluoghi:      g("can_view_sopralluoghi"),
    canViewPreventivi:        g("can_view_preventivi"),
    canEditPreventivi:        g("can_edit_preventivi"),
    canApproveDiscounts:      g("can_approve_discounts"),
    canViewAutomazioni:       g("can_view_automazioni") || g("can_view_marketing_automations"),
    canViewRenderAi:          g("can_view_render_ai"),
    canViewSalesOs:           g("can_view_sales_os"),
    canViewSmsMarketing:      g("can_view_sms_marketing"),
    canViewFirmaElettronica:  g("can_view_firma_elettronica"),
    canValidateBom:           g("can_validate_bom"),
    canManagePurchasing:      g("can_manage_purchasing"),
    canViewReputazione:       g("can_view_reputazione"),
    canViewTeamTasks:         g("can_view_team_tasks"),
    canViewAllTeamCalendar:   g("can_view_all_team_calendar"),
    canApproveOrders:         g("can_approve_orders"),
    canDeleteOrders:          g("can_delete_orders"),
    canExportClients:         g("can_export_clients"),
    canManagePayments:        g("can_manage_payments"),
    canManageSuppliers:       g("can_manage_suppliers"),
    canManageWarehouseItems:  g("can_manage_warehouse_items"),
    canViewFinancialReports:  g("can_view_financial_reports"),
    // Modulo CG: deriva da permessi finanziari esistenti (cruscotto / billing)
    // più feature flag controllo_gestione_v1 lato UI (utility separata).
    canViewControlloGestione: g("can_view_controllo_gestione") || (!g("permessi_dettagliati") && (g("can_view_cruscotto") || g("can_view_billing") || g("can_view_costs"))),
    isAdmin: false,
    isLoading: false,
    onlyAssigned:  r["only_assigned"] === true,
    onlyAssignedWork: false,
    onlyMyWarehouse: r["only_my_warehouse"] === true,
    visibleAreas:  Array.isArray(r["visible_areas"]) ? (r["visible_areas"] as string[]) : [],
    pipelineVisibili: Array.isArray(r["pipeline_visibili"]) ? (r["pipeline_visibili"] as string[]) : [],
    solaLettura,
    ...readActionMetadata(r),
  };

  // Il trigger in DB spegne già le colonne; qui anche i permessi derivati
  // (es. Scontistica da Listino, corsi da Portale) e le righe lette prima
  // della migrazione, così nessun bottone di scrittura resta acceso.
  return solaLettura ? senzaScritture(mapped) : mapped;
}

export function readActionMetadata(row:Record<string,unknown>):Pick<Permissions,'actionPolicy'|'actionPolicyInvalid'|'actionPermissionsRevision'> {
  if(row.action_permissions===null||row.action_permissions===undefined)return {};
  const revision=Number(row.action_permissions_revision??0);
  try{
    if(!Number.isSafeInteger(revision)||revision<0)throw new Error('Invalid revision');
    return {actionPolicy:parseStoredActionPolicy(row.action_permissions),actionPermissionsRevision:revision};
  }catch{
    return {actionPolicyInvalid:true};
  }
}

/** Ruoli che leggono staff_permissions ma che il database non lascia scrivere come ufficio. */
export const SOLO_LETTURA_PER_RUOLO = ["employee", "subcontractor"];

/** Spegne ogni permesso di scrittura (canEdit*, canManage*, canApprove*, canDelete*, canCreate*). */
export function senzaScritture(permessi: Permissions): Permissions {
  const copia = { ...permessi } as unknown as Record<string, unknown>;
  for (const key of Object.keys(copia)) {
    if (/^can(Edit|Manage|Approve|Delete|Create)[A-Z]/.test(key)) copia[key] = false;
  }
  copia.canSendCompanyWhatsapp = false;
  return copia as unknown as Permissions;
}

// React Query sostituisce la riga in modo immutabile. Riutilizza la proiezione
// solo per la medesima riga, mai per ID o tra sessioni con record differenti.
const staffRows = new WeakMap<Record<string, unknown>, Permissions>();
function cachedStaffRow(row: Record<string, unknown>) {
  const cached = staffRows.get(row);
  if (cached) return cached;
  const mapped = mapDbRowToPermissions(row);
  staffRows.set(row, mapped);
  return mapped;
}

export function usePermissions(): Permissions {
  const grezzi = usePermessiGrezzi();
  // Cruscotti e consultazioni: il «nega» del titolare spegne il permesso di lettura del dominio.
  const permessi = useMemo(() => grezzi.actionPolicyInvalid && !grezzi.isAdmin
    ? { ...NO_PERMISSIONS, actionPolicyInvalid: true, loadError: "Configurazione dei permessi non valida. Riprova." }
    : conConsultazioniNegate(grezzi), [grezzi]);
  const cache = useQueryClient();
  const previousBalances = useRef<boolean | null>(null);
  useEffect(() => {
    if (permessi.isLoading) return;
    if (previousBalances.current === true && !permessi.canViewBankBalances) {
      const filter = {predicate: (q: {queryKey: readonly unknown[]}) => ["bank-accounts","bank-movimenti-workspace","bank-movimento","bank-candidati","bank-context-choices","bank-contesto-movimenti","bank-workspace-accounts","manual-treasury","cashflow","treasury","cg"].includes(String(q.queryKey[0]))};
      void cache.cancelQueries(filter).then(() => cache.removeQueries(filter));
    }
    previousBalances.current = permessi.canViewBankBalances;
  },[cache,permessi.isLoading,permessi.canViewBankBalances]);

  // Fissato durante il disegno: le query delle pagine partono subito dopo, non dopo un effetto.
  const senzaPrezzi = useMemo(() =>
    !permessi.isLoading && !permessi.isAdmin && !permessi.canViewCosts && !permessi.canManagePurchasing
    // Tutti false è chi non ha ancora un'azienda (o la piattaforma): quello non è un utente limitato.
    && Object.entries(permessi).some(([k, v]) => k.startsWith("can") && v === true),
    [permessi],
  );
  impostaLetturaSenzaPrezzi(senzaPrezzi);
  setOrderMoneyProjection(!permessi.isLoading && !permessi.isAdmin && (!!permessi.actionPolicyInvalid || hasOrderMoneyRules(permessi.actionPolicy)));
  return permessi;
}

function usePermessiGrezzi(): Permissions {
  const queryClient = useQueryClient();
  const {
    role, user, isImpersonating, isImpersonationReady,
    impersonatedCompanyId, impersonationToken,
    viewAsRole, viewAsUserId,
    multiCompanyAccesses, selectedMultiCompanyId,
    effectiveCompany,
  } = useAuth();
  const effectiveCompanyId = effectiveCompany?.id ?? selectedMultiCompanyId ?? impersonatedCompanyId ?? null;

  // Per il commercialista: access_mode della delega (accountant_company_access), che decide se
  // sbloccare canEdit*. L'azienda è quella dell'indirizzo; un collegamento interno il parametro non
  // lo porta, e allora vale l'azienda aperta: prima la delega operativa diventava «sola lettura»
  // cambiando pagina. Lettura DOM-safe via window.location (no router hook in questo file).
  const commercialistaCompanyIdFromUrl =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("commercialistaCompany") ?? null
      : null;
  const { data: commercialistaAccessMode } = useCurrentCommercialistaAccessMode(
    role === "accountant" ? commercialistaCompanyIdFromUrl ?? effectiveCompanyId : null,
  );

  // Team di piattaforma: i permessi sul CRM della piattaforma stanno in staff_permissions come per ogni staff
  // (chi non ha accesso al CRM non ha la riga e non ottiene nessun permesso aziendale).
  const staffLikeRoles = [
    "company_staff", "salesperson", "call_center", "employee", "subcontractor",
    "platform_manager", "platform_sales", "platform_support", "platform_marketing", "platform_implementation", "platform_callcenter",
  ];

  // Risolve il ruolo effettivo per la company corrente. Se l'utente ha una riga
  // multi_company_access, quella vince sul ruolo globale: evita che un admin in
  // Azienda A diventi automaticamente admin anche in Azienda B.
  const currentAccessRole = useMemo(() => {
    return resolveSelectedAccessRole({
      globalRole: role,
      accesses: multiCompanyAccesses,
      selectedCompanyId: selectedMultiCompanyId,
    });
  }, [role, multiCompanyAccesses, selectedMultiCompanyId]);
  const needsStaffPermsFetch = staffLikeRoles.includes(currentAccessRole || "");

  const {
    data: permissions,
    isLoading,
    isError: permissionsIsError,
    error: permissionsError,
  } = useQuery({
    retry: retryPermissionRead,
    queryKey: ["staff-permissions", user?.id, effectiveCompanyId],
    queryFn: async ({ signal }) => {
      const { data, error, status } = await withClientTimeout(
        supabase
          .from("staff_permissions")
          .select(STAFF_PERMISSIONS_SELECT)
          .eq("user_id", user!.id)
          .eq("company_id", effectiveCompanyId!)
          .abortSignal(signal)
          // Dynamic column projection: keep the transport row typed without changing SQL or grants.
          .returns<Record<string, unknown>[]>()
          .maybeSingle(),
        "Verifica permessi aziendali",
      );

      if (error) {
        logger.error("Error fetching permissions:", error);
        throw Object.assign(new Error(error.message || "Errore nella verifica permessi"), { code: error.code, status });
      }
      return data;
    },
    enabled: needsStaffPermsFetch && !!user?.id && !!effectiveCompanyId,
    staleTime: 30_000,
    // Il controllo periodico è condiviso da tutti gli osservatori più sotto.
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    gcTime: 10 * 60 * 1000,
  });

  // ─── "Visualizza come" — simula i permessi dell'utente scelto ───────────
  // Solo durante impersonation di un super_admin: se viewAsRole è settato,
  // carichiamo i permessi REALI dell'utente scelto (viewAsUserId) e restituiamo
  // quelli. Così il super_admin vede esattamente quello che vede quell'utente.
  const viewAsActive = role === "super_admin" && isImpersonating && !!viewAsRole;
  const viewAsNeedsDbFetch = viewAsActive &&
    !!viewAsUserId &&
    ["company_staff", "salesperson", "call_center", "employee", "subcontractor", "platform_callcenter", "platform_marketing", "platform_sales", "platform_manager"].includes(viewAsRole || "");

  const {
    data: viewAsPermsRow,
    isLoading: viewAsLoading,
    isError: viewAsIsError,
    error: viewAsError,
  } = useQuery({
    retry: retryPermissionRead,
    queryKey: ["staff-permissions", "view-as", viewAsUserId, effectiveCompanyId],
    queryFn: async ({ signal }) => {
      const { data, error, status } = await withClientTimeout(
        supabase
          .from("staff_permissions")
          .select(STAFF_PERMISSIONS_SELECT)
          .eq("user_id", viewAsUserId!)
          .eq("company_id", effectiveCompanyId!)
          .abortSignal(signal)
          // Dynamic column projection: keep the transport row typed without changing SQL or grants.
          .returns<Record<string, unknown>[]>()
          .maybeSingle(),
        "Verifica permessi visualizza come",
      );
      if (error) {
        logger.error("Error fetching view-as permissions:", error);
        throw Object.assign(new Error(error.message || "Errore nella verifica permessi simulati"), { code: error.code, status });
      }
      return data;
    },
    enabled: viewAsNeedsDbFetch && !!effectiveCompanyId,
    staleTime: 30_000,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });

  // L'anteprima segue la persona selezionata, anche se chi la apre è amministratore.
  const watchedId = viewAsNeedsDbFetch ? viewAsUserId : needsStaffPermsFetch ? user?.id : null;
  // Item 10: Realtime invalidation — if an admin updates this user's permissions,
  // invalidate the cache so the new permissions take effect without a page reload.
  // Esteso a multi_company_user: anche loro hanno una riga staff_permissions.
  useEffect(() => {
    if (!watchedId || !effectiveCompanyId) return;
    return sharePermissionWatch(queryClient, watchedId, effectiveCompanyId, () => {
      // Topic canale UNIVOCO per istanza dell'effect. Con un nome fisso
      // (`staff-permissions-<uid>`) il riuso del topic — quando l'effect ri-gira
      // durante il caricamento company (effectiveCompanyId null→valore) — faceva
      // sì che supabase.channel() restituisse un canale GIÀ subscribed: il
      // successivo .on() lanciava "cannot add postgres_changes after subscribe()"
      // e l'eccezione buttava giù l'INTERA area azienda (ErrorBoundary) per gli
      // utenti company_staff. Nome univoco → canale sempre nuovo, .on() valido.
      const channelUid =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${watchedId}-${Math.round(Math.random() * 1e9)}`;

      const keys = [
        ["staff-permissions", watchedId, effectiveCompanyId],
        ["staff-permissions", "view-as", watchedId, effectiveCompanyId],
      ];
      // Un evento può arrivare mentre la prima lettura è ancora in volo.
      // Interrompi anche quella lettura, altrimenti può ripristinare diritti revocati.
      const invalidate = () => {
        for (const queryKey of keys) {
          const scope = { queryKey, exact: true };
          if (queryClient.getQueryState(queryKey)?.fetchStatus === "fetching") {
            void queryClient.cancelQueries(scope);
          }
          void queryClient.invalidateQueries(scope);
        }
      };
      // Un solo timer per utente, azienda e cache. Nessuna lettura in background.
      const timer = setInterval(() => {
        if (!focusManager.isFocused()) return;
        for (const queryKey of keys) {
          void queryClient.refetchQueries({ queryKey, exact: true, type: "active" }, { cancelRefetch: false });
        }
      }, 30_000);

      // La realtime invalidation è best-effort: un suo errore NON deve mai
      // crashare l'area azienda. Wrap difensivo in try/catch.
      let channel: ReturnType<typeof supabase.channel> | null = null;
      try {
        const filter = `user_id=eq.${watchedId}`;
        channel = supabase
          .channel(`staff-permissions-${channelUid}`)
          .on("postgres_changes", { event: "UPDATE", schema: "public", table: "staff_permissions", filter }, invalidate)
          .on("postgres_changes", { event: "INSERT", schema: "public", table: "staff_permissions", filter }, invalidate)
          .on("postgres_changes", { event: "DELETE", schema: "public", table: "staff_permissions", filter }, invalidate)
          .subscribe();
      } catch (e) {
        logger.error("staff-permissions realtime subscribe failed (non-bloccante):", e);
      }

      return () => {
        clearInterval(timer);
        if (channel) {
          try {
            void supabase.removeChannel(channel).catch((): void => { /* chiusura già avvenuta */ });
          } catch {
            /* canale già rimosso — silenzioso */
          }
        }
      };
    });
  }, [watchedId, effectiveCompanyId, queryClient]);

  // Solo se non c'è niente di già letto (18/12/2026): la rilettura ogni 30 secondi che fallisce per un attimo
  // di rete sostituiva tutta la pagina con «Permessi non verificati», e si portava via i pop-up aperti.
  // Con permessi già letti si resta su quelli; i cambi veri arrivano dalla
  // rilettura successiva, e il database controlla comunque ogni scrittura.
  const permissionsLoadError = permissionsIsError && !permissions
    ? (permissionsError instanceof Error ? permissionsError.message : "Errore nella verifica permessi")
    : null;
  const viewAsLoadError = viewAsIsError && !viewAsPermsRow
    ? (viewAsError instanceof Error ? viewAsError.message : "Errore nella verifica permessi simulati")
    : null;

  // ─── View-as mode: il super_admin sta simulando un utente specifico ────
  // NB: valutato PRIMA dello shortcut super_admin → ALL_PERMISSIONS, altrimenti
  // il menu/pagine continuerebbero a mostrare tutto ignorando la simulazione.
  if (viewAsActive) {
    if (viewAsRole === "company_admin") return ALL_PERMISSIONS;
    if (viewAsNeedsDbFetch) {
      if (viewAsLoading) return { ...NO_PERMISSIONS, isLoading: true };
      if (viewAsLoadError) return { ...NO_PERMISSIONS, loadError: viewAsLoadError };
      if (!viewAsPermsRow) return NO_PERMISSIONS;
      const vistaCome = cachedStaffRow(viewAsPermsRow);
      return SOLO_LETTURA_PER_RUOLO.includes(viewAsRole || "") ? senzaScritture(vistaCome) : vistaCome;
    }
    // Ruolo senza mapping DB (es. employee/subcontractor non ha staff_permissions):
    // ricadiamo su permessi di sola lettura minimi.
    return NO_PERMISSIONS;
  }

  // Super admin and selected-company admin have all permissions.
  if (role === "super_admin" || currentAccessRole === "company_admin") {
    return ALL_PERMISSIONS;
  }

  // Commercialista: opera su un'azienda cliente delegata via
  // accountant_company_access → set di permessi limitati ma sufficienti
  // per le aree concesse (cantieri, finanza, controllo gestione, persone).
  // Se access_mode='operational' sblocchiamo anche canEdit* — il
  // commercialista può creare/modificare/cancellare. Per default (read_only
  // e approval_required) tutto resta a sola lettura: le azioni write
  // saranno gestite dalla UI con dialog di approvazione (PRIO-2).
  if (role === "accountant" || currentAccessRole === "accountant") {
    const mode = commercialistaAccessMode ?? "read_only";
    if (mode === "operational") {
      return {
        ...COMMERCIALISTA_PERMISSIONS,
        studioOperativo: true,
        canEditOrders: true,
        canEditWarehouse: true,
        canEditCustomers: true,
        canEditTickets: true,
        canReconcileBankTransactions: true,
      };
    }
    return COMMERCIALISTA_PERMISSIONS;
  }

  // Utente multi-azienda senza company selezionata: fail-safe durante il fetch,
  // poi NO_PERMISSIONS se la configurazione non contiene un accesso valido.
  if (role === "multi_company_user" && !currentAccessRole) {
    if (multiCompanyAccesses.length === 0) {
      return { ...NO_PERMISSIONS, isLoading: true };
    }
    return NO_PERMISSIONS;
  }

  // Active impersonation session: grant full permissions ONLY after fetchUserData
  // has confirmed the super_admin role (isImpersonationReady).
  // This prevents the startup race where sessionStorage tokens are present but the
  // role has not been verified yet.
  // The actual data access is governed by server-side RLS + the impersonation token.
  const hasActiveImpersonationSession = !!impersonatedCompanyId && !!impersonationToken;
  if (
    (isImpersonationReady || (hasActiveImpersonationSession && !!effectiveCompany)) &&
    (isImpersonating || hasActiveImpersonationSession)
  ) {
    return ALL_PERMISSIONS;
  }

  // Staff-like roles: return permissions from database. This branch covers both
  // normal staff users and company_admin users downgraded to staff in the
  // selected multi-company access.
  if (staffLikeRoles.includes(currentAccessRole || "")) {
    // Un ruolo di piattaforma senza azienda attiva (nessun accesso al CRM) non ha permessi aziendali e non deve restare
    // in caricamento per sempre.
    if (!effectiveCompanyId) return String(currentAccessRole).startsWith("platform_") ? NO_PERMISSIONS : { ...NO_PERMISSIONS, isLoading: true };
    if (isLoading) {
      return { ...NO_PERMISSIONS, isLoading: true };
    }
    if (permissionsLoadError) {
      return { ...NO_PERMISSIONS, loadError: permissionsLoadError };
    }

    if (!permissions) return NO_PERMISSIONS;
    const mappati = cachedStaffRow(permissions);
    // Dipendenti e subappaltatori (14/11/2026): nel database i permessi d'ufficio passano da
    // has_permission / has_permission_for_company, che li danno solo a staff, amministratori e
    // team di piattaforma. Un «Modifica commesse» rimasto nella loro riga di staff_permissions
    // accendeva pulsanti che il database poi rifiutava: qui si spengono, come per la sola lettura.
    return SOLO_LETTURA_PER_RUOLO.includes(currentAccessRole || "") ? senzaScritture(mappati) : mappati;
  }

  // Safety net: user authenticated but role unresolved. Do not return
  // isLoading forever: this was the concrete path to infinite spinners on
  // staff-only pages when auth/profile fetch failed for a real client.
  if (user && role == null) {
    return {
      ...NO_PERMISSIONS,
      loadError: "Ruolo utente non risolto. Ricarica la sessione o accedi di nuovo.",
    };
  }

  // Defensive: user is authenticated with a role that doesn't match any branch above
  // (e.g. 'customer', 'worker', 'referrer', 'multi_company_user', 'platform_*' or
  //  un nuovo ruolo aggiunto all'enum senza mapping in usePermissions).
  // Log esplicito per facilitare debug + NO_PERMISSIONS per fail-safe.
  if (user && role) {
    logger.warn(
      `[usePermissions] Ruolo '${role}' senza mapping esplicito: fallback NO_PERMISSIONS. ` +
      `Aggiungere branch dedicato se il ruolo deve accedere a funzionalit\u00e0 aziendali.`
    );
    return NO_PERMISSIONS;
  }

  // Default: no permissions (unauthenticated)
  return NO_PERMISSIONS;
}
