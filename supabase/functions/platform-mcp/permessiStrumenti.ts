// Cosa può fare l'assistente collegato da un dipendente (25/11/2026).
//
// «Un operaio che collega Claude non può fare tutto.» Gli strumenti girano col
// service role: il limite lo mette questa tabella, che per ogni strumento dice
// quali permessi dell'app (riga staff_permissions dell'utente) servono. Presa
// dalla mappa di Silvio (DOMAIN_STAFF_PERMISSION, silvioPermissionContracts).
//
// Regole per chi NON è amministratore dell'azienda:
// - strumento assente dalla tabella → negato (fail-closed);
// - ogni requisito deve essere vero: una stringa è un permesso, un elenco vuol
//   dire «almeno uno di questi»;
// - le scritture sono negate con sola_lettura e ai ruoli operaio/subappaltatore
//   (SOLO_LETTURA_PER_RUOLO dell'app);
// - gli strumenti «ampi» restituiscono righe di tutta l'azienda senza filtrare
//   per utente: negati a chi vede solo ciò che gli è assegnato (only_assigned)
//   e a operai e subappaltatori;
// - «importi» segue l'app: vero salvo che sia spento esplicitamente;
//   «costi» = Costi o Acquisti.
// Amministratori e super admin: tutto, come prima.

export type Requisito = string | string[];
export interface RegolaStrumento { permessi: Requisito[]; ampio?: boolean }

export interface Attore {
  admin: boolean;
  ruolo: string;
  permessi: Record<string, unknown> | null;
  moduli?: Set<string>;
  gare?: boolean;
}

// Stesse chiavi delle FeatureRoute aziendali. Il modulo non concede di per sé accesso.
export function moduloStrumento(nome: string): string | undefined {
  if (["anteprima_commessa_intervento","converti_commessa_intervento"].includes(nome)) return "preventivi_crm";
  if (["modelli_computo","voci_modello_computo"].includes(nome)) return "preventivi_analisi_costi";
  if (nome.endsWith("_fotovoltaico")) return "modulo_fotovoltaico_attivo";
  if (["disegna_planimetria", "genera_render", "stato_render"].includes(nome)) return "render_ai";
  if (nome.endsWith("_whatsapp")) return "whatsapp";
  if (nome === "bozza_email_campagna") return "email_marketing";
  if (["rapporto_vendite","riepilogo_campagne","performance_canali"].includes(nome)) return "marketing_reporting";
  if ((nome.includes("preventiv") && nome !== "richieste_preventivo") || nome === "importa_computo" || nome === "voci_computo_importato") return "preventivi_crm";
  if (/contatt|opportunita|pipeline|^crea_lead$|^segna_|^assegna_responsabile$|^candidati_duplicati$/.test(nome)) return "crm_modulo";
}

export const RUOLI_COLLEGABILI = ["company_staff", "salesperson", "call_center", "employee", "subcontractor"];
const SOLO_LETTURA_PER_RUOLO = ["employee", "subcontractor"];

const CONTATTI = "can_view_marketing_contacts";
const CALENDARIO = "can_view_marketing_appointments";
const POSTA = "can_view_marketing_email";

export const REGOLE_STRUMENTI: Record<string, RegolaStrumento> = {
  guida_piattaforma: { permessi: [] },
  // CRM
  cerca_contatti: { permessi: [CONTATTI], ampio: true },
  cerca_contatto: { permessi: [CONTATTI], ampio: true },
  crea_contatto: { permessi: ["can_edit_marketing_contacts"] },
  crea_lead: { permessi: ["can_edit_marketing_contacts"] },
  pianifica_ricontatto_opportunita: { permessi: ["can_view_marketing_activities", "can_view_marketing_contacts", "can_edit_marketing_opportunities"], ampio: true },
  lista_opportunita: { permessi: ["can_view_marketing_opportunities"], ampio: true },
  crea_opportunita: { permessi: ["can_edit_marketing_opportunities", "can_edit_marketing_contacts"] },
  aggiorna_opportunita: { permessi: ["can_edit_marketing_opportunities"], ampio: true },
  lista_attivita: { permessi: ["can_view_team_tasks"], ampio: true },
  crea_attivita: { permessi: ["can_view_marketing_activities"] },
  crea_promemoria: { permessi: ["can_view_marketing_activities"] },
  crea_reclamo: { permessi: ["can_edit_tickets"] },
  // Ticket di assistenza dai clienti dell'azienda (support_tickets, P1-A)
  lista_ticket_assistenza: { permessi: ["can_view_tickets"], ampio: true },
  ticket_assistenza: { permessi: ["can_view_tickets"] },
  chiudi_ticket_assistenza: { permessi: ["can_edit_tickets"] },
  riapri_ticket_assistenza: { permessi: ["can_edit_tickets"] },
  // Automazioni (P1-B) — una sola riga di permesso nell'app (can_view_automazioni,
  // la route /automazioni non ne ha una separata per modificare)
  lista_automazioni: { permessi: ["can_view_automazioni"], ampio: true },
  dettaglio_automazione: { permessi: ["can_view_automazioni"], ampio: true },
  esecuzioni_automazione: { permessi: ["can_view_automazioni"], ampio: true },
  crea_automazione: { permessi: ["can_view_automazioni"], ampio: true },
  modifica_automazione: { permessi: ["can_view_automazioni"], ampio: true },
  attiva_automazione: { permessi: ["can_view_automazioni"], ampio: true },
  metti_in_pausa: { permessi: ["can_view_automazioni"], ampio: true },
  iscrivi_contatto: { permessi: ["can_view_automazioni"], ampio: true },
  rimuovi_contatto: { permessi: ["can_view_automazioni"], ampio: true },
  duplica_automazione: { permessi: ["can_view_automazioni"], ampio: true },
  // CRM avanzato (P1-C)
  lista_pipeline: { permessi: ["can_view_marketing_opportunities"], ampio: true },
  sposta_opportunita: { permessi: ["can_edit_marketing_opportunities"] },
  segna_vinta: { permessi: ["can_edit_marketing_opportunities"] },
  segna_persa: { permessi: ["can_edit_marketing_opportunities"] },
  assegna_responsabile: { permessi: [["can_edit_marketing_opportunities", "can_edit_marketing_contacts"]] },
  cronologia_contatto: { permessi: [CONTATTI], ampio: true },
  candidati_duplicati: { permessi: [CONTATTI], ampio: true },
  gestisci_tag_contatto: { permessi: ["can_edit_marketing_contacts"] },
  gestisci_lista_contatti: { permessi: ["can_edit_marketing_contacts"], ampio: true },
  // Marketing e vendita (P1-D)
  riepilogo_campagne: { permessi: ["can_view_marketing_reports"], ampio: true },
  lead_meta_ricevuti: { permessi: [CONTATTI], ampio: true },
  lista_calendario_marketing: { permessi: ["can_view_marketing_dashboard"], ampio: true },
  crea_contenuto_marketing: { permessi: ["can_view_marketing_dashboard", "can_edit_marketing"] },
  performance_canali: { permessi: ["can_view_marketing_reports"], ampio: true },
  bozza_email_campagna: { permessi: ["can_edit_marketing", POSTA] },
  lead_da_richiamare: { permessi: [CONTATTI], ampio: true },
  follow_up_dovuti: { permessi: ["can_view_marketing_opportunities"], ampio: true },
  preventivi_in_scadenza: { permessi: ["can_view_preventivi"], ampio: true },
  rapporto_vendite: { permessi: ["can_view_marketing_reports"], ampio: true },
  prossime_azioni: { permessi: ["can_view_marketing_opportunities"], ampio: true },
  // Commesse
  cerca_commesse: { permessi: ["can_view_orders"], ampio: true },
  riepilogo_commesse: { permessi: ["can_view_orders", "importi"], ampio: true },
  flusso_commessa: { permessi: ["can_view_orders"], ampio: true },
  anteprima_commessa_diretta: { permessi: ["can_view_orders", "importi"] },
  salva_commessa_completa: { permessi: ["can_view_orders", "can_edit_orders", "importi"] },
  crea_commessa: { permessi: ["can_edit_orders"] },
  // Clienti dell'anagrafica: come create-customer, li crea chi modifica clienti o commesse.
  cerca_clienti: { permessi: [["can_view_customers", "can_view_orders"]], ampio: true },
  crea_cliente: { permessi: [["can_edit_customers", "can_edit_orders"]] },
  // Filtrano già per utente nel database (can_see_order).
  commesse_generali: { permessi: ["can_view_orders"] },
  commessa_generale: { permessi: ["can_view_orders"] },
  scadenze_generali: { permessi: ["can_view_orders"] },
  cantieri_a_rischio: { permessi: ["can_view_orders", "can_view_margins"], ampio: true },
  dove_sono_mezzi_attrezzi: { permessi: ["can_view_mezzi"] },
  mezzi_del_cantiere: { permessi: ["can_view_mezzi"] },
  // Listino
  lista_listino: { permessi: ["can_view_settings_pricing", "importi"] },
  carica_voce_listino: { permessi: ["costi", "can_edit_settings_pricing"] },
  // Numeri
  statistiche_azienda: { permessi: [["can_view_cruscotto", "can_view_financial_reports"], CONTATTI, "can_view_marketing_opportunities", "can_view_orders", "can_view_billing", "importi"], ampio: true },
  kpi_azienda: { permessi: [["can_view_cruscotto", "can_view_financial_reports"], "can_view_orders", "can_view_billing", "importi", "can_view_persone"], ampio: true },
  performance_mensile: { permessi: [["can_view_cruscotto", "can_view_financial_reports"], "can_view_orders", "can_view_billing", "importi"], ampio: true },
  serie_grafico: { permessi: [["can_view_cruscotto", "can_view_financial_reports"]], ampio: true },
  cashflow: { permessi: ["can_view_tesoreria", "can_view_bank_balances"], ampio: true },
  quadro_incassi: { permessi: ["can_view_orders", "importi"], ampio: true },
  pagamenti_in_ritardo: { permessi: ["can_view_orders", "importi"], ampio: true },
  scadenze_pagamenti: { permessi: [["can_view_scadenzario", "can_view_billing"]], ampio: true },
  previsione_ricavi: { permessi: ["can_view_forecast", "can_view_bank_balances"], ampio: true },
  previsione_pipeline: { permessi: ["can_view_marketing_opportunities", "importi"], ampio: true },
  top_clienti: { permessi: ["can_view_customers", "importi"], ampio: true },
  // Preventivi
  riepilogo_preventivi: { permessi: ["can_view_preventivi"], ampio: true },
  preventivi_da_ricontattare: { permessi: ["can_view_preventivi"], ampio: true },
  probabilita_chiusura: { permessi: ["can_view_preventivi"] },
  azione_su_preventivo: { permessi: ["can_view_preventivi"] },
  richieste_preventivo: { permessi: [POSTA], ampio: true },
  proponi_voci_preventivo: { permessi: ["can_edit_preventivi", "can_view_settings_pricing"] },
  anteprima_commessa_preventivo_computo: {permessi:["can_view_orders","can_view_preventivi","can_view_customers"]},
  converti_preventivo_computo: {permessi:["can_edit_orders","can_edit_preventivi","can_view_customers"]},
  cerca_preventivi_computo: { permessi: ["can_view_preventivi","importi"] },
  leggi_preventivo_computo: { permessi: ["can_view_preventivi"] },
  pdf_preventivo_computo: { permessi: ["can_view_preventivi"] },
  anteprima_revisione_preventivo_computo: { permessi: ["can_view_preventivi"] },
  salva_revisione_preventivo_computo: { permessi: ["can_view_preventivi","can_edit_preventivi"] },
  crea_preventivo: { permessi: ["can_edit_preventivi"] },
  modelli_computo: { permessi: ["can_view_preventivi","can_view_costs","can_view_margins","importi"], ampio:true },
  voci_modello_computo: { permessi: ["can_view_preventivi","can_view_costs","can_view_margins","importi"], ampio:true },
  catalogo_modelli_vendita: { permessi: ["can_view_preventivi","can_view_marketing_opportunities"], ampio:true },
  crea_preventivo_intervento: { permessi: ["can_edit_preventivi","can_edit_marketing_opportunities","importi"], ampio:true },
  dettaglio_preventivo_intervento: { permessi: ["can_view_preventivi","can_view_marketing_opportunities","importi"], ampio:true },
  pdf_preventivo_chat: { permessi: ["can_view_preventivi","can_view_marketing_opportunities","importi"], ampio:true },
  cerca_preventivi_intervento: { permessi: ["can_view_preventivi","can_view_marketing_opportunities","importi"], ampio:true },
  modelli_preventivo: { permessi: ["can_view_preventivi"] },
  crea_preventivo_fotovoltaico: { permessi: ["can_edit_preventivi", "can_edit_marketing_opportunities", "can_view_settings_pricing", "importi"], ampio: true },
  catalogo_fotovoltaico: { permessi: ["can_view_marketing_opportunities", "can_view_settings_pricing", "importi"] },
  crea_componente_fotovoltaico: { permessi: ["can_edit_settings_pricing", "can_edit_marketing_opportunities", "costi"] },
  documento_fotovoltaico: { permessi: ["can_edit_preventivi", "can_edit_marketing_opportunities", "importi"], ampio: true },
  pdf_preventivo: { permessi: ["can_view_preventivi"] },
  invia_preventivo_in_firma: { permessi: ["can_edit_preventivi"] },
  dettaglio_ordine_acquisto: { permessi: [["can_view_orders", "can_manage_purchasing"]], ampio: true },
  addetti_programmazione: {permessi:["can_view_calendar","can_view_all_team_calendar","can_edit_orders","can_view_operai"],ampio:true},
  disponibilita_squadra: {permessi:["can_view_calendar","can_view_all_team_calendar","can_edit_orders","can_view_operai"],ampio:true},
  anteprima_piano_squadra: {permessi:["can_view_calendar","can_view_all_team_calendar","can_edit_orders","can_view_operai"],ampio:true},
  salva_piano_squadra: {permessi:["can_view_calendar","can_view_all_team_calendar","can_edit_orders","can_view_operai"],ampio:true},
  conto_economico_commessa: {permessi:["can_view_orders","can_view_costs","can_view_margins","importi"],ampio:true},
  anteprima_turno_cantiere: {permessi:["can_view_calendar","can_view_all_team_calendar","can_edit_orders","can_view_operai"],ampio:true},
  salva_turno_cantiere: {permessi:["can_view_calendar","can_view_all_team_calendar","can_edit_orders","can_view_operai"],ampio:true},
  anteprima_pubblicazione_cantieri: {permessi:["can_view_calendar","can_view_all_team_calendar","can_edit_orders","can_view_operai"],ampio:true},
  pubblica_programma_cantieri: {permessi:["can_view_calendar","can_view_all_team_calendar","can_edit_orders","can_view_operai"],ampio:true},
  calendario_cantieri_personale: {permessi:["can_view_orders","can_view_calendar"]},
  calendario_cantieri_squadra: {permessi:["can_view_orders","can_view_calendar","can_view_all_team_calendar"],ampio:true},
  righe_fattura_fornitore: {permessi:["can_view_orders","can_view_billing","can_manage_purchasing","can_view_costs","can_view_warehouse","importi"],ampio:true},
  traccia_matricola: {permessi:["can_view_orders","can_view_warehouse"],ampio:true},
  lotti_magazzino: {permessi:["can_view_warehouse"],ampio:true},
  matricole_lotto: {permessi:["can_view_warehouse"],ampio:true},
  anteprima_ricevi_matricole_ddt: {permessi:["can_view_orders","can_edit_orders","can_edit_warehouse","can_manage_purchasing"],ampio:true},
  ricevi_matricole_ddt: {permessi:["can_view_orders","can_edit_orders","can_edit_warehouse","can_manage_purchasing"],ampio:true},
  anteprima_crea_lotto_matricole: {permessi:["can_edit_warehouse"],ampio:true},
  crea_lotto_matricole: {permessi:["can_edit_warehouse"],ampio:true},
  anteprima_assegna_matricole_lotto: {permessi:["can_edit_warehouse"],ampio:true},
  assegna_matricole_lotto: {permessi:["can_edit_warehouse"],ampio:true},
  cerca_matricola: {permessi:["can_view_warehouse"],ampio:true},
  materiali_restituibili_commessa: {permessi:["can_view_orders","can_view_warehouse"],ampio:true},
  registra_rientro_commessa: {permessi:["can_edit_orders","can_edit_warehouse"],ampio:true},
  ricezioni_per_fattura: {permessi:["can_view_orders","can_view_billing","can_manage_purchasing","can_view_costs","can_edit_warehouse","importi"],ampio:true},
  note_credito_per_ricezione: {permessi:["can_view_orders","can_view_billing","can_manage_purchasing","can_view_costs","can_edit_warehouse","importi"],ampio:true},
  rettifica_quota_ricezione: {permessi:["can_view_orders","can_view_billing","can_manage_purchasing","can_view_costs","can_edit_warehouse","importi"],ampio:true},
  collega_fattura_ricezione: {permessi:["can_view_orders","can_view_billing","can_manage_purchasing","can_view_costs","can_edit_warehouse","importi"],ampio:true},
  anteprima_matricole_oda: {permessi:["can_view_orders","can_manage_purchasing","can_view_warehouse"],ampio:true},
  ricevi_matricole_oda: {permessi:["can_edit_orders","can_manage_purchasing","can_edit_warehouse"],ampio:true},
  ddt_per_ricezioni_oda: {permessi:["can_view_orders","can_view_warehouse","can_manage_purchasing"],ampio:true},
  anteprima_reso_fornitore: {permessi:["can_view_orders","can_view_warehouse","can_manage_purchasing"],ampio:true},
  collega_ddt_ricezione: {permessi:["can_edit_orders","can_edit_warehouse","can_manage_purchasing"],ampio:true},
  conferma_reso_fornitore: {permessi:["can_edit_orders","can_edit_warehouse","can_manage_purchasing"],ampio:true},
  materiali_validati_acquisti: {permessi:["can_manage_purchasing"]},
  fabbisogno_acquisti_commessa: {permessi:["can_view_orders","can_manage_purchasing","can_view_costs"],ampio:true},
  crea_bozza_ordine_materiali: {permessi:["can_edit_orders","can_manage_purchasing","can_view_costs"],ampio:true},
  anteprima_ingresso_ddt: {permessi:["can_view_orders","can_view_warehouse"],ampio:true},
  conferma_ingresso_ddt: {permessi:["can_edit_orders","can_edit_warehouse"],ampio:true},
  verifica_righe_ddt: { permessi: ["can_view_orders","can_view_warehouse"], ampio:true },
  registra_preavviso_ddt: { permessi: ["can_edit_orders","can_view_warehouse"], ampio: true },
  stato_lavoro: { permessi: [] },
  le_mie_proposte: { permessi: [] },
  stato_proposta: { permessi: [] },
  cerca_progetto_fotovoltaico: { permessi: ["can_view_preventivi","can_view_marketing_opportunities","importi"], ampio:true },
  fascicolo_gara: { permessi: [], ampio: true },
  apri_pratica_gara: { permessi: [], ampio: true },
  anteprima_post_social: { permessi: ["can_view_marketing_dashboard"], ampio: true },
  richiedi_revisione_post: { permessi: ["can_view_marketing_dashboard","can_edit_marketing"], ampio: true },
  gare_in_archivio: { permessi: [], ampio: true }, // Richiede anche gare_pilot_role.
  ordini_acquisto: { permessi: [["can_view_orders", "can_manage_purchasing"]], ampio: true },
  ddt_ricevuti: { permessi: ["can_view_orders"], ampio: true },
  // Magazzino e acquisti
  magazzino: { permessi: ["can_view_warehouse"], ampio: true },
  stockout_imminenti: { permessi: ["can_view_warehouse"], ampio: true },
  fornitori: { permessi: [["can_manage_suppliers", "can_view_settings_suppliers", "can_manage_purchasing"]] },
  proposta_ordine_fornitore: { permessi: ["can_manage_purchasing", "can_view_warehouse"] },
  // Persone e sicurezza
  team: { permessi: [["can_view_employees", "can_view_persone"]], ampio: true },
  dipendenti_oggi: { permessi: [["can_view_employees", "can_view_persone"]], ampio: true },
  registra_assenza: { permessi: [["can_edit_operai", "can_edit_settings_people"]] },
  documenti_in_scadenza: { permessi: ["can_view_sicurezza_cantiere"], ampio: true },
  scadenze_durc: { permessi: ["can_view_sicurezza_cantiere"], ampio: true },
  subappaltatori: { permessi: ["can_view_subappaltatori"], ampio: true },
  // Calendario
  slot_liberi: { permessi: [CALENDARIO] },
  fissa_appuntamento: { permessi: [CALENDARIO] },
  crea_sopralluogo: { permessi: ["can_view_sopralluoghi"] },
  // Posta e invii (gli invii veri restano agli amministratori: il consenso del dipendente non li ha)
  posta_da_lavorare: { permessi: [POSTA], ampio: true },
  stato_invio: { permessi: [POSTA] },
  invia_email: { permessi: [POSTA] },
  invia_messaggio: { permessi: [POSTA] },
  invia_followup_preventivo: { permessi: ["can_edit_preventivi"] },
  invia_sollecito_pagamento: { permessi: ["can_manage_payments", "can_view_billing"] },
  // Fatture, commesse e rapportini (ponte verso Silvio). quadro_commessa, report_commessa,
  // approva_rapportini, registra_incasso_commessa e ore_assenze_dipendente non sono qui:
  // Silvio li riserva agli amministratori, e così resta.
  fatture_emesse: { permessi: ["can_view_billing"], ampio: true },
  fatture_ricevute: { permessi: ["can_view_billing"], ampio: true },
  fatture_da_registrare: { permessi: ["can_view_billing"], ampio: true },
  rate_da_incassare: { permessi: ["can_view_orders", "importi"], ampio: true },
  rate_commessa: { permessi: ["can_view_orders", "importi"], ampio: true },
  storico_rapportino: { permessi: ["can_view_orders", "can_view_giornale_lavori"], ampio:true },
  voci_rapportino: { permessi: ["can_view_orders", "can_view_giornale_lavori", "can_view_costs", "importi"], ampio:true },
  anteprima_rettifica_rapportino: { permessi: ["can_view_orders", "can_edit_orders", "can_view_giornale_lavori", "can_edit_giornale_lavori"], ampio:true },
  rettifica_rapportino: { permessi: ["can_view_orders", "can_edit_orders", "can_view_giornale_lavori", "can_edit_giornale_lavori"], ampio:true },
  anteprima_rettifica_voce_rapportino: { permessi: ["can_view_orders", "can_edit_orders", "can_view_giornale_lavori", "can_edit_giornale_lavori", "can_view_costs", "importi"], ampio:true },
  rettifica_voce_rapportino: { permessi: ["can_view_orders", "can_edit_orders", "can_view_giornale_lavori", "can_edit_giornale_lavori", "can_view_costs", "importi"], ampio:true },
  simula_superficie_computo: { permessi: ["can_view_orders", "can_view_costs", "importi"] },
  anteprima_voce_computo: { permessi: ["can_view_orders", "can_edit_orders", "can_view_costs", "importi"], ampio:true },
  salva_voce_computo: { permessi: ["can_view_orders", "can_edit_orders", "can_view_costs", "importi"], ampio:true },
  computi_commessa: { permessi: ["can_view_orders", "can_view_costs", "importi"], ampio:true },
  voci_computo_commessa: { permessi: ["can_view_orders", "can_view_costs", "importi"], ampio:true },
  anteprima_variante_computo: { permessi: ["can_view_orders", "can_edit_orders", "can_view_costs", "importi"], ampio:true },
  crea_variante_computo: { permessi: ["can_view_orders", "can_edit_orders", "can_view_costs", "importi"], ampio:true },
  rapportini_commessa: { permessi: ["can_view_orders","can_view_giornale_lavori"], ampio:true },
  registra_rapportino: { permessi: [["can_edit_giornale_lavori", "can_edit_orders"]] },
  genera_giornale_cantiere: { permessi: ["can_edit_giornale_lavori"] },
  aggiorna_stato_commessa: { permessi: ["can_edit_orders"], ampio: true },
  aggiungi_nota_commessa: { permessi: ["can_edit_orders"], ampio: true },
  agenda: { permessi: [CALENDARIO], ampio: true },
  // Modifiche, pianta, fasi, contatti, posta, WhatsApp (25/11 sera). Le scritture passano col token
  // dell'utente: valgono anche le regole sulle righe del database.
  voci_preventivo: { permessi: ["can_view_preventivi"] },
  modifica_voci_preventivo: { permessi: ["can_edit_preventivi"] },
  modifica_preventivo: { permessi: ["can_edit_preventivi"] },
  accetta_preventivo_firmato: { permessi: ["can_edit_preventivi"] },
  bozza_email_preventivo_classico: { permessi: [POSTA, "can_edit_preventivi", "importi"] },
  anteprima_commessa_intervento: { permessi: ["can_edit_orders","can_edit_preventivi","can_view_marketing_opportunities","importi"], ampio:true },
  converti_commessa_intervento: { permessi: ["can_edit_orders","can_edit_preventivi","can_view_marketing_opportunities","importi"], ampio:true },
  trasforma_preventivo_in_commessa: { permessi: ["can_edit_orders", "can_edit_preventivi"] },
  disegna_planimetria: { permessi: [["can_edit_preventivi", "can_edit_orders"], "can_view_render_ai"] },
  aggiorna_fase_commessa: { permessi: ["can_edit_orders"] },
  modifica_contatto: { permessi: ["can_edit_marketing_contacts"], ampio: true },
  caselle_email_personali: { permessi:[POSTA] },
  simula_margine_preventivo: { permessi:["can_view_preventivi","can_view_costs","can_view_margins","importi"] },
  collega_preventivo_opportunita: { permessi:["can_edit_preventivi","can_edit_marketing_opportunities","can_view_marketing_contacts","importi"],ampio:true },
  bozza_email_preventivo: { permessi:[POSTA,"can_edit_preventivi","can_view_marketing_opportunities","importi"],ampio:true },
  email_conversazioni: { permessi: [POSTA] },
  leggi_email: { permessi: [POSTA] },
  rispondi_email: { permessi: [POSTA] },
  conversazioni_whatsapp: { permessi: ["can_view_marketing_whatsapp"], ampio: true },
  leggi_whatsapp: { permessi: ["can_view_marketing_whatsapp", POSTA], ampio: true },
  invia_whatsapp: { permessi: ["can_view_marketing_whatsapp"] },
  blocca_slot_calendario: { permessi: [CALENDARIO] },
  // File dall'assistente
  genera_render: { permessi: ["can_view_render_ai"] },
  stato_render: { permessi: ["can_view_render_ai"] },
  link_caricamento: { permessi: [["can_edit_preventivi", "can_edit_orders"]] },
  carica_file_dalla_chat: { permessi: [["can_edit_preventivi", "can_edit_orders"]] },
  leggi_file_caricato: { permessi: [["can_edit_preventivi", "can_edit_orders"]] },
  voci_computo_importato: { permessi: ["can_edit_preventivi", "can_view_settings_pricing", "importi"] },
  importa_computo: { permessi: ["can_edit_preventivi", "can_view_settings_pricing", "importi"] },
};

/** Strumenti che restano agli amministratori (come in Silvio): di proposito fuori dalla tabella. */
export const SOLO_AMMINISTRATORI = [
  "programma_post_social", "annulla_programmazione_post",
  "lista_aziende", "quadro_commessa", "report_commessa", "approva_rapportini", "registra_incasso_commessa", "ore_assenze_dipendente",
  // Fatture: nell'app le gestisce chi amministra i documenti fiscali; per ora solo gli amministratori.
  "crea_bozza_fattura", "emetti_fattura",
];

function vero(permessi: Record<string, unknown>, chiave: string): boolean {
  if (chiave === "can_view_automazioni") return permessi.can_view_automazioni === true || permessi.can_view_marketing_automations === true;
  if (chiave === "importi") return permessi.can_view_order_amounts !== false;
  if (chiave === "costi") return permessi.can_view_costs === true || permessi.can_manage_purchasing === true;
  // Un flag di modifica residuo non riapre una pagina nascosta.
  if (chiave.startsWith("can_edit_") && permessi[chiave.replace("can_edit_", "can_view_")] !== true) return false;
  return permessi[chiave] === true;
}

/** Perché lo strumento è negato a questo utente, o null se può usarlo. */
// Il nome che l'utente legge nella scheda dei permessi, non la chiave tecnica:
// «can_edit_marketing_opportunities» non dice niente a chi deve chiedere il permesso.
const AREE_PERMESSO: Record<string, string> = {
  customers: "Clienti", giornale_lavori: "Giornale dei lavori", marketing: "Marketing", marketing_contacts: "Contatti",
  marketing_opportunities: "Opportunità", marketing_activities: "Attività", marketing_dashboard: "Cruscotto marketing",
  marketing_reports: "Report marketing", marketing_whatsapp: "WhatsApp", marketing_email: "Email", operai: "Operai",
  orders: "Commesse", preventivi: "Preventivi", settings_people: "Impostazioni persone", settings_pricing: "Listini",
  settings_suppliers: "Fornitori", tickets: "Assistenza", warehouse: "Magazzino", payments: "Pagamenti",
  purchasing: "Acquisti", suppliers: "Fornitori", all_team_calendar: "Calendario di tutto il team",
  automazioni: "Automazioni", bank_balances: "Saldi bancari", billing: "Fatturazione", calendar: "Calendario",
  costs: "Costi", cruscotto: "Cruscotto", employees: "Dipendenti", financial_reports: "Report economici",
  forecast: "Previsionale", margins: "Margini", mezzi: "Mezzi", persone: "Persone", render_ai: "Render AI",
  scadenzario: "Scadenzario", sicurezza_cantiere: "Sicurezza di cantiere", sopralluoghi: "Sopralluoghi",
  subappaltatori: "Subappaltatori", team_tasks: "Attività del team", tesoreria: "Tesoreria",
};
export function nomePermesso(chiave: string): string {
  if (chiave === "importi") return "Venduto e importi";
  if (chiave === "costi") return "Costi";
  const m = /^can_(view|edit|manage)_(.+)$/.exec(chiave);
  if (!m) return chiave;
  const area = AREE_PERMESSO[m[2]] ?? m[2].replaceAll("_", " ");
  return `${area} — ${m[1] === "view" ? "vedere" : m[1] === "edit" ? "modificare" : "gestire"}`;
}

export function motivoNegato(attore: Attore | undefined, nome: string, scrive: boolean): string | null {
  if (["gare_in_archivio","fascicolo_gara","apri_pratica_gara"].includes(nome) && !attore?.gare) return "Area Gare e appalti non abilitata.";
  if (nome === "collega_preventivo_opportunita" && !attore?.moduli?.has("crm_modulo")) return "CRM non disponibile.";
  const modulo = moduloStrumento(nome);
  if (modulo && attore?.moduli && !attore.moduli.has(modulo)) return "Modulo non abilitato per questa azienda.";
  if (attore?.admin) return null;
  if (!attore) return "Permessi dell'utente non verificabili.";
  if (!RUOLI_COLLEGABILI.includes(attore.ruolo)) return "Il tuo ruolo non può usare l'assistente su questa azienda.";
  const regola = REGOLE_STRUMENTI[nome];
  if (!regola) return "Strumento riservato agli amministratori dell'azienda.";
  const p = attore.permessi;
  if (!p) return "Nessun permesso impostato per il tuo utente: chiedi all'amministratore.";
  if (scrive && (p.sola_lettura === true || SOLO_LETTURA_PER_RUOLO.includes(attore.ruolo))) {
    return "Il tuo accesso è in sola lettura: l'assistente non può modificare niente.";
  }
  if (p.only_my_warehouse === true && [
    "traccia_matricola","lotti_magazzino","matricole_lotto","anteprima_ricevi_matricole_ddt","ricevi_matricole_ddt","anteprima_crea_lotto_matricole","crea_lotto_matricole","anteprima_assegna_matricole_lotto","assegna_matricole_lotto",
    "collega_ddt_ricezione","ddt_per_ricezioni_oda","rettifica_quota_ricezione","note_credito_per_ricezione","righe_fattura_fornitore","anteprima_reso_fornitore","conferma_reso_fornitore","cerca_matricola","materiali_restituibili_commessa","registra_rientro_commessa","ricezioni_per_fattura","collega_fattura_ricezione","anteprima_matricole_oda","ricevi_matricole_oda","materiali_validati_acquisti","fabbisogno_acquisti_commessa","crea_bozza_ordine_materiali","anteprima_ingresso_ddt","conferma_ingresso_ddt","magazzino", "stockout_imminenti", "proposta_ordine_fornitore", "ordini_acquisto", "ddt_ricevuti", "dettaglio_ordine_acquisto", "registra_preavviso_ddt", "verifica_righe_ddt"].includes(nome)) {
    return "Lo strumento non filtra per il tuo magazzino.";
  }
  if (p.only_my_warehouse === true && ["conto_economico_commessa","disponibilita_squadra","anteprima_piano_squadra","salva_piano_squadra","converti_preventivo_computo","anteprima_commessa_preventivo_computo","salva_commessa_completa","anteprima_commessa_diretta","crea_commessa","riepilogo_commesse","flusso_commessa","cantieri_a_rischio",
    "statistiche_azienda","kpi_azienda","performance_mensile","quadro_incassi","pagamenti_in_ritardo",
    "serie_grafico","calendario_cantieri_squadra"].includes(nome)) {
    return "Il riepilogo non è limitato alle commesse del tuo magazzino.";
  }
  // Anche i dettagli per ID e le modifiche con service role possono uscire dalle assegnazioni.
  const filtrato = ["calendario_cantieri_personale", "materiali_validati_acquisti", "guida_piattaforma", "stato_lavoro", "commesse_generali", "commessa_generale", "scadenze_generali",
    "email_conversazioni", "leggi_email", "rispondi_email"].includes(nome);
  const ricercaPersonale = nome === "cerca_commesse" && !scrive && !SOLO_LETTURA_PER_RUOLO.includes(attore.ruolo);
  if (!ricercaPersonale && (regola.ampio || !filtrato) && (p.only_assigned === true || SOLO_LETTURA_PER_RUOLO.includes(attore.ruolo))) {
    return scrive
      ? "Il tuo accesso è limitato a ciò che ti è assegnato: questa azione dall'assistente non è disponibile, falla dall'app."
      : "Vedi solo ciò che ti è assegnato: questo strumento mostrerebbe dati di tutta l'azienda.";
  }
  if (nome.includes("preventivo") && nome !== "modelli_preventivo" && !vero(p, "importi")) {
    return "Non hai il permesso di consultare gli importi.";
  }
  for (const req of regola.permessi) {
    const ok = Array.isArray(req) ? req.some((k) => vero(p, k)) : vero(p, req);
    if (!ok) return `Ti manca il permesso «${(Array.isArray(req) ? req : [req]).map(nomePermesso).join("» oppure «")}». Lo dà l'amministratore da Impostazioni → Persone, nella scheda dei tuoi permessi.`;
  }
  return null;
}

export function richiedeSessionePersonale(nome: string): boolean {
  // Un consenso differito non può impersonare una sessione personale.
  return [
    "converti_preventivo_computo","salva_revisione_preventivo_computo","crea_preventivo","salva_commessa_completa","salva_voce_computo","rettifica_rapportino","rettifica_voce_rapportino","crea_variante_computo",
    "salva_piano_squadra","salva_turno_cantiere","pubblica_programma_cantieri",
    "ricevi_matricole_ddt","crea_lotto_matricole","assegna_matricole_lotto",
    "collega_ddt_ricezione","rettifica_quota_ricezione","ricevi_matricole_oda","collega_fattura_ricezione","registra_rientro_commessa","conferma_reso_fornitore",
    "crea_bozza_ordine_materiali","conferma_ingresso_ddt","crea_preventivo_intervento","registra_preavviso_ddt","apri_pratica_gara","richiedi_revisione_post","programma_post_social","annulla_programmazione_post",
    "modifica_azienda", "importa_computo", "crea_preventivo_fotovoltaico", "crea_componente_fotovoltaico", "documento_fotovoltaico",
    "collega_preventivo_opportunita", "pianifica_ricontatto_opportunita", "bozza_email_preventivo", "rispondi_email", "invia_preventivo_in_firma", "modifica_voci_preventivo", "modifica_preventivo", "accetta_preventivo_firmato", "bozza_email_preventivo_classico",
    "converti_commessa_intervento", "trasforma_preventivo_in_commessa", "disegna_planimetria", "genera_render", "crea_bozza_fattura",
    "emetti_fattura", "aggiorna_fase_commessa", "modifica_contatto",
    // Usano il token di chi ha collegato: in coda («Propone») fallirebbero sempre dopo l'approvazione.
    "iscrivi_contatto", "rimuovi_contatto",
  ].includes(nome);
}

/** Controlli che dipendono dalla destinazione scelta, prima della cache e al riesame. */
export function destinazioneNegata(attore: Attore | undefined, nome: string, args: Record<string, unknown>): string | null {
  if (attore?.admin) return null;
  const richiesti: string[] = [];
  if (nome === "assegna_responsabile") richiesti.push(args.tipo === "contatto" ? "can_edit_marketing_contacts" : "can_edit_marketing_opportunities");
  if (nome === "leggi_whatsapp") richiesti.push(args.tipo === "cliente" ? "can_view_customers" : CONTATTI);
  if (nome === "disegna_planimetria") {
    if (args.commessa) richiesti.push("can_edit_orders");
    if (args.preventivo) richiesti.push("can_edit_preventivi");
  }
  if (nome === "serie_grafico") {
    const metrica = String(args.metrica ?? "fatturato_mensile");
    if (metrica === "preventivi_per_stato") richiesti.push("can_view_preventivi");
    else if (metrica === "lead_per_fonte") richiesti.push(CONTATTI);
    else if (metrica === "cantieri_per_stato") richiesti.push("can_view_orders");
    else richiesti.push("can_view_billing", "can_view_orders", "importi");
  }
  if (nome === "crea_preventivo") {
    if (args.cliente_id) richiesti.push("can_view_customers");
    if (args.contatto_id) richiesti.push(CONTATTI);
  }
  if (["crea_preventivo_intervento","crea_preventivo"].includes(nome) && Array.isArray(args.voci) && args.voci.some(v=>v?.famiglia_id)) richiesti.push("can_view_settings_pricing");
  if (nome === "crea_commessa" && args.importo != null) richiesti.push("importi");
  if (["crea_opportunita","aggiorna_opportunita"].includes(nome) && args.value != null) richiesti.push("importi");
  const p = attore?.permessi;
  return richiesti.every(k => p && vero(p,k)) ? null : "Non hai i permessi per la destinazione richiesta.";
}
