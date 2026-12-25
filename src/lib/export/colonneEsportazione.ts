/**
 * Le colonne dell'«Excel leggibile»: quali, con che nome, come si scrivono.
 *
 * Il CSV completo porta fuori la tabella com'è (fino a 114 colonne in inglese);
 * qui ci sono solo quelle che una persona legge, con i collegamenti già
 * risolti in nomi. `esportaDatiColonne.test.ts` confronta ogni colonna con i
 * tipi generati dal database: un nome sbagliato farebbe fallire la lettura
 * dell'intero elenco.
 */
export type TipoColonna = "testo" | "euro" | "numero" | "data" | "dataora" | "siNo" | "voce";

type Riga = Record<string, unknown>;

export interface ColonnaLeggibile {
  /** Colonna del database. */
  da: string;
  titolo: string;
  tipo: TipoColonna;
  /** La colonna contiene un id: si scrive il nome della riga collegata. */
  rif?: string;
  /** Ricava il valore da un JSON. */
  leggi?: (valore: unknown) => unknown;
}

const testo = (da: string, titolo: string): ColonnaLeggibile => ({ da, titolo, tipo: "testo" });
const euro = (da: string, titolo: string): ColonnaLeggibile => ({ da, titolo, tipo: "euro" });
const numero = (da: string, titolo: string): ColonnaLeggibile => ({ da, titolo, tipo: "numero" });
const data = (da: string, titolo: string): ColonnaLeggibile => ({ da, titolo, tipo: "data" });
const dataora = (da: string, titolo: string): ColonnaLeggibile => ({ da, titolo, tipo: "dataora" });
const siNo = (da: string, titolo: string): ColonnaLeggibile => ({ da, titolo, tipo: "siNo" });
const voce = (da: string, titolo: string): ColonnaLeggibile => ({ da, titolo, tipo: "voce" });
const rif = (da: string, titolo: string, tabella: string): ColonnaLeggibile => ({ da, titolo, tipo: "testo", rif: tabella });

const daCliente = (leggi: (c: Riga) => unknown) => (v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v) ? leggi(v as Riga) : null;
const unisci = (...parti: unknown[]) => parti.filter(Boolean).join(" ") || null;

export const COLONNE_LEGGIBILI: Record<string, ColonnaLeggibile[]> = {
  documenti_fiscali: [
    voce("tipo", "Tipo"), testo("numero", "Numero"), data("data_emissione", "Data"),
    { da: "cliente_snapshot", titolo: "Cliente", tipo: "testo", leggi: daCliente((c) => c.ragione_sociale || c.name || unisci(c.nome, c.cognome)) },
    { da: "cliente_snapshot", titolo: "Partita IVA", tipo: "testo", leggi: daCliente((c) => c.partita_iva || c.vat_number) },
    { da: "cliente_snapshot", titolo: "Codice fiscale", tipo: "testo", leggi: daCliente((c) => c.codice_fiscale) },
    voce("stato", "Stato"), euro("imponibile_totale", "Imponibile"), euro("iva_totale", "IVA"), euro("totale_documento", "Totale documento"),
    euro("ritenuta_importo", "Ritenuta d'acconto"), euro("bollo_importo", "Bollo"), euro("totale_da_pagare", "Totale da pagare"), euro("importo_pagato", "Incassato"),
    dataora("pagato_at", "Incassato il"), data("data_scadenza", "Scadenza"), testo("metodo_pagamento_nome", "Metodo di pagamento"),
    rif("ordine_id", "Commessa", "orders"), testo("cig", "CIG"), testo("cup", "CUP"), testo("sdi_stato", "Esito SdI"),
    testo("sdi_identificativo", "Identificativo SdI"), testo("note_documento", "Note"),
  ],
  fatture_ricevute: [
    testo("cedente_ragione_sociale", "Fornitore"), testo("cedente_piva", "Partita IVA"), testo("cedente_cf", "Codice fiscale"),
    testo("tipo_documento", "Tipo documento"), testo("numero_fattura", "Numero"), data("data_fattura", "Data"), dataora("data_ricezione_sdi", "Ricevuta il"),
    euro("imponibile_totale", "Imponibile"), euro("iva_totale", "IVA"), euro("totale_documento", "Totale documento"),
    euro("ritenuta_importo", "Ritenuta d'acconto"), euro("cassa_previdenziale", "Cassa previdenziale"), euro("bollo_importo", "Bollo"), euro("netto_a_pagare", "Netto a pagare"),
    voce("stato", "Stato"), data("pagata_il", "Pagata il"), rif("protocollo_commessa_id", "Commessa", "orders"),
    data("data_registrazione_iva", "Registrazione IVA"), data("data_competenza_iva", "Competenza IVA"), testo("note_interne", "Note"),
  ],
  company_costs: [
    testo("name", "Descrizione"), voce("cost_type", "Tipo"), voce("category", "Categoria"), rif("supplier_id", "Fornitore", "suppliers"),
    euro("amount", "Importo"), numero("vat_rate", "Aliquota IVA %"), data("due_date", "Scadenza"), siNo("is_paid", "Pagato"), data("paid_date", "Pagato il"),
    testo("payment_method", "Metodo di pagamento"), voce("recurrence", "Ricorrenza"), rif("order_id", "Commessa", "orders"),
    testo("documento_riferimento", "Documento"), data("documento_data", "Data documento"), data("mese_competenza", "Mese di competenza"),
    siNo("senza_fattura", "Senza fattura"), rif("sede_id", "Sede", "sedi"), testo("notes", "Note"), dataora("annullato_il", "Annullato il"), testo("annullato_motivo", "Motivo annullamento"),
  ],
  scadenze: [
    voce("direction", "Entrata o uscita"), voce("tipo", "Tipo"), testo("description", "Descrizione"), data("due_date", "Scadenza"),
    euro("amount", "Importo"), euro("paid_amount", "Pagato"), data("paid_date", "Pagata il"), voce("status", "Stato"),
    testo("payment_method", "Metodo di pagamento"), numero("rata_numero", "Rata"), rif("supplier_id", "Fornitore", "suppliers"),
    rif("fattura_ricevuta_id", "Fattura ricevuta", "fatture_ricevute"), rif("order_id", "Commessa", "orders"),
    siNo("is_previsionale", "Previsionale"), testo("notes", "Note"),
  ],
  suppliers: [
    testo("name", "Nome"), testo("vat_number", "Partita IVA"), testo("fiscal_code", "Codice fiscale"), testo("codice_sdi", "Codice SdI"), testo("pec", "PEC"),
    testo("email", "Email"), testo("phone", "Telefono"), testo("address", "Indirizzo"), testo("postal_code", "CAP"), testo("city", "Città"), testo("province", "Provincia"), testo("country", "Paese"),
    testo("iban", "IBAN"), testo("bank_name", "Banca"), testo("payment_method", "Metodo di pagamento"), numero("termini_giorni", "Giorni di pagamento"),
    siNo("termini_fine_mese", "Fine mese"), testo("product_category", "Categoria"), testo("contact_name", "Referente"), testo("contact_email", "Email referente"), testo("contact_phone", "Telefono referente"),
    siNo("is_active", "Attivo"), testo("notes", "Note"),
  ],
  profiles: [
    testo("first_name", "Nome"), testo("last_name", "Cognome"), testo("business_name", "Ragione sociale"), voce("customer_type", "Tipo"),
    testo("email", "Email"), testo("phone", "Telefono"), testo("fiscal_code", "Codice fiscale"), testo("vat_number", "Partita IVA"),
    testo("address", "Indirizzo"), testo("postal_code", "CAP"), testo("city", "Città"), testo("province", "Provincia"), testo("country", "Paese"),
    testo("site_address", "Indirizzo cantiere"), testo("site_postal_code", "CAP cantiere"), testo("site_city", "Città cantiere"), testo("site_province", "Provincia cantiere"),
    testo("area", "Area"), testo("notes", "Note"), dataora("created_at", "Inserita il"), dataora("deleted_at", "Nel cestino dal"),
  ],
  marketing_contacts: [
    testo("first_name", "Nome"), testo("last_name", "Cognome"), testo("company_name", "Azienda"), voce("contact_type", "Tipo"), testo("email", "Email"), testo("phone", "Telefono"),
    testo("fiscal_code", "Codice fiscale"), testo("vat_number", "Partita IVA"), testo("address", "Indirizzo"), testo("postal_code", "CAP"), testo("city", "Città"), testo("province", "Provincia"), testo("region", "Regione"),
    testo("source", "Provenienza"), testo("tags", "Etichette"), rif("assigned_to", "Assegnato a", "profiles"), testo("website", "Sito"),
    siNo("marketing_consent", "Consenso marketing"), siNo("optout_email", "Non vuole email"), siNo("optout_whatsapp", "Non vuole WhatsApp"), siNo("optout_sms", "Non vuole SMS"), siNo("optout_call", "Non vuole telefonate"),
    testo("notes", "Note"), dataora("last_activity_at", "Ultima attività"), dataora("created_at", "Inserito il"), dataora("deleted_at", "Nel cestino dal"),
  ],
  marketing_opportunities: [
    testo("name", "Nome"), rif("contact_id", "Contatto", "marketing_contacts"), testo("company_name", "Azienda"), voce("status", "Stato"), rif("pipeline_id", "Pipeline", "marketing_pipelines"), rif("stage_id", "Fase", "marketing_pipeline_stages"),
    euro("value", "Valore"), numero("probability", "Probabilità %"), rif("assigned_to", "Assegnata a", "profiles"), testo("source", "Provenienza"), testo("tags", "Etichette"),
    data("expected_close_date", "Chiusura prevista"), testo("next_action", "Prossima azione"), data("next_action_date", "Data prossima azione"), dataora("won_at", "Vinta il"), dataora("lost_at", "Persa il"),
    testo("loss_reason", "Motivo perdita"), testo("notes", "Note"), dataora("created_at", "Creata il"), dataora("deleted_at", "Nel cestino dal"),
  ],
  quotes: [
    testo("quote_number", "Numero"), testo("title", "Titolo"), testo("client_name", "Cliente"), testo("client_company", "Azienda"), testo("client_email", "Email"), testo("client_phone", "Telefono"),
    testo("client_fiscal_code", "Codice fiscale"), testo("client_vat_number", "Partita IVA"), testo("client_address", "Indirizzo"), testo("indirizzo_lavori", "Indirizzo lavori"), testo("tipo_lavoro", "Tipo di lavoro"),
    voce("status", "Stato"), euro("subtotal", "Imponibile"), euro("vat_amount", "IVA"), euro("total", "Totale"), numero("discount_percent", "Sconto %"), euro("discount_amount", "Sconto"),
    rif("assigned_to", "Assegnato a", "profiles"), dataora("created_at", "Creato il"), dataora("sent_at", "Inviato il"), dataora("signed_at", "Firmato il"), testo("signed_by_name", "Firmato da"),
    dataora("refused_at", "Rifiutato il"), testo("refused_reason", "Motivo rifiuto"), dataora("expires_at", "Valido fino al"), testo("notes", "Note"), dataora("deleted_at", "Nel cestino dal"),
  ],
  quote_items: [
    rif("quote_id", "Preventivo", "quotes"), numero("sort_order", "Posizione"), testo("codice_prezzario", "Codice"), voce("item_type", "Tipo"), testo("name", "Voce"), testo("description", "Descrizione"),
    testo("unit_of_measure", "Unità"), numero("quantity", "Quantità"), euro("unit_price", "Prezzo unitario"), numero("discount_percent", "Sconto %"), numero("vat_rate", "Aliquota IVA %"), euro("line_total", "Totale riga"), siNo("is_optional", "Facoltativa"),
  ],
  orders: [
    testo("order_code", "Codice"), testo("description", "Descrizione"), testo("client_name", "Nome cliente sul documento"), rif("customer_id", "Cliente", "profiles"), rif("current_status_id", "Fase", "order_statuses"), voce("status", "Stato"),
    testo("work_address", "Indirizzo cantiere"), testo("indirizzo_lavori", "Indirizzo lavori"), testo("tipo_lavoro", "Tipo di lavoro"),
    euro("total_amount", "Totale"), numero("vat_rate", "Aliquota IVA %"), voce("payment_type", "Pagamento"),
    euro("deposit_amount", "Acconto"), siNo("deposit_paid", "Acconto pagato"), data("deposit_paid_date", "Acconto pagato il"),
    euro("deposit_2_amount", "Secondo acconto"), siNo("deposit_2_paid", "Secondo acconto pagato"), data("deposit_2_paid_date", "Secondo acconto pagato il"),
    euro("financing_amount", "Finanziamento"), siNo("financing_paid", "Finanziamento incassato"), data("financing_paid_date", "Finanziamento incassato il"),
    euro("balance_amount", "Saldo"), siNo("balance_paid", "Saldo pagato"), data("balance_paid_date", "Saldo pagato il"),
    numero("percentuale_avanzamento", "Avanzamento %"), data("work_start_date", "Inizio lavori"), data("work_end_date", "Fine lavori"), data("expected_date", "Consegna prevista"),
    rif("assigned_to", "Assegnata a", "profiles"), rif("sede_id", "Sede", "sedi"), testo("quote_number", "Preventivo"), testo("internal_notes", "Note interne"), dataora("created_at", "Creata il"), dataora("deleted_at", "Nel cestino dal"),
  ],
  giornale_lavori: [
    data("data_lavori", "Data"), rif("order_id", "Commessa", "orders"), voce("stato", "Stato"), testo("condizioni_meteo", "Meteo"), testo("temperatura", "Temperatura"), numero("personale_presente", "Persone presenti"),
    testo("lavorazioni_eseguite", "Lavorazioni eseguite"), testo("materiali_utilizzati", "Materiali utilizzati"), numero("avanzamento_percentuale", "Avanzamento %"), testo("firmato_da", "Firmato da"), dataora("firmato_il", "Firmato il"), testo("note", "Note"),
  ],
  purchase_orders: [
    testo("oda_number", "Numero"), rif("supplier_id", "Fornitore", "suppliers"), voce("status", "Stato"), data("issue_date", "Data"), rif("order_id", "Commessa", "orders"),
    euro("subtotal", "Imponibile"), euro("vat_total", "IVA"), euro("total", "Totale"), testo("payment_terms", "Condizioni di pagamento"), testo("payment_method", "Metodo di pagamento"),
    data("expected_delivery_date", "Consegna prevista"), data("actual_delivery_date", "Consegnato il"), testo("delivery_address", "Indirizzo di consegna"), testo("supplier_reference", "Riferimento fornitore"), testo("notes", "Note"),
  ],
  purchase_order_items: [
    rif("purchase_order_id", "Ordine", "purchase_orders"), numero("sort_order", "Posizione"), testo("sku", "Codice"), testo("description", "Descrizione"), testo("unit_of_measure", "Unità"),
    numero("quantity", "Quantità"), numero("quantity_received", "Quantità ricevuta"), euro("unit_price", "Prezzo unitario"), numero("discount_percent", "Sconto %"), numero("vat_rate", "Aliquota IVA %"), euro("line_total", "Totale riga"),
    data("received_date", "Ricevuto il"), testo("riferimento", "Riferimento"), testo("notes", "Note"),
  ],
  warehouse_stock: [
    testo("internal_code", "Codice"), testo("barcode", "Codice a barre"), testo("name", "Articolo"), testo("description", "Descrizione"), testo("unita_misura", "Unità"),
    numero("quantity", "Quantità"), numero("quantity_reserved", "Impegnata"), numero("quantity_available", "Disponibile"), numero("min_stock_level", "Scorta minima"),
    euro("unit_cost", "Costo unitario"), numero("vat_rate", "Aliquota IVA %"), rif("supplier_id", "Fornitore", "suppliers"), rif("warehouse_id", "Magazzino", "warehouses"), data("last_delivery_date", "Ultima consegna"),
  ],
  warehouse_movements: [
    dataora("created_at", "Data"), voce("movement_type", "Movimento"), rif("stock_item_id", "Articolo", "warehouse_stock"), numero("quantity", "Quantità"), euro("unit_cost", "Costo unitario"),
    rif("order_id", "Commessa", "orders"), rif("warehouse_id", "Magazzino", "warehouses"), testo("lot_number", "Lotto"), rif("performed_by", "Fatto da", "profiles"), testo("notes", "Note"),
  ],
  appointments: [
    data("appointment_date", "Data"), testo("appointment_time", "Ora inizio"), testo("appointment_end_time", "Ora fine"), testo("title", "Titolo"), voce("appointment_type", "Tipo"), voce("status", "Stato"),
    rif("contact_id", "Contatto", "marketing_contacts"), rif("assigned_to", "Assegnato a", "profiles"), rif("order_id", "Commessa", "orders"), testo("formatted_address", "Indirizzo"), testo("address_line", "Via"), testo("address_city", "Città"),
    testo("description", "Descrizione"), testo("internal_notes", "Note interne"), siNo("is_completed", "Completato"),
  ],
  tickets: [
    testo("subject", "Oggetto"), rif("customer_id", "Cliente", "profiles"), voce("status", "Stato"), voce("priority", "Priorità"), testo("category", "Categoria"), rif("order_id", "Commessa", "orders"), rif("assigned_to", "Assegnato a", "profiles"),
    testo("indirizzo_intervento", "Indirizzo"), dataora("data_intervento_prevista", "Intervento previsto"), dataora("data_intervento_effettiva", "Intervento fatto"), numero("ore_effettive", "Ore"),
    siNo("a_pagamento", "A pagamento"), euro("importo_preventivato", "Importo preventivato"), euro("importo_finale", "Importo finale"), siNo("pagato", "Pagato"), data("data_pagamento", "Pagato il"),
    testo("descrizione", "Descrizione"), testo("note_tecnico", "Note del tecnico"), dataora("created_at", "Aperto il"),
  ],
  tasks: [
    testo("title", "Titolo"), voce("status", "Stato"), voce("priority", "Priorità"), data("due_date", "Scadenza"), rif("assigned_to", "Assegnata a", "profiles"), rif("order_id", "Commessa", "orders"), rif("contact_id", "Contatto", "marketing_contacts"),
    testo("category", "Categoria"), numero("estimated_hours", "Ore previste"), numero("actual_hours", "Ore fatte"), testo("notes", "Note"), dataora("created_at", "Creata il"), dataora("completed_at", "Completata il"),
  ],
  impianti_cliente: [
    testo("codice", "Codice"), rif("customer_id", "Cliente", "profiles"), voce("tipo_impianto", "Tipo"), testo("marca", "Marca"), testo("modello", "Modello"), testo("matricola", "Matricola"),
    data("data_installazione", "Installato il"), data("garanzia_scadenza", "Garanzia fino al"), rif("order_id", "Commessa", "orders"), siNo("attivo", "Attivo"), testo("note_tecniche", "Note tecniche"),
  ],
  contratti_manutenzione: [
    testo("nome_contratto", "Contratto"), rif("customer_id", "Cliente", "profiles"), rif("impianto_id", "Impianto", "impianti_cliente"), voce("tipo_fatturazione", "Fatturazione"), euro("importo_canone", "Canone"),
    data("data_inizio", "Inizio"), data("data_scadenza", "Scadenza"), siNo("rinnovo_automatico", "Rinnovo automatico"), voce("stato", "Stato"), testo("note", "Note"),
  ],
  company_activity_log: [
    dataora("created_at", "Data"), testo("actor_name", "Chi"), testo("description", "Cosa è successo"), voce("category", "Area"), testo("target_label", "Su cosa"), testo("action", "Azione"),
  ],
};

/** Come si chiama la riga a cui punta un id. */
export const RIFERIMENTI: Record<string, { colonne: string; nome: (r: Riga) => string | null }> = {
  profiles: { colonne: "id,first_name,last_name,business_name,email", nome: (r) => (r.business_name as string) || unisci(r.first_name, r.last_name) || (r.email as string) || null },
  marketing_contacts: { colonne: "id,first_name,last_name,company_name,email", nome: (r) => unisci(r.first_name, r.last_name) || (r.company_name as string) || (r.email as string) || null },
  orders: { colonne: "id,order_code,description", nome: (r) => (r.order_code as string) || (r.description as string) || null },
  suppliers: { colonne: "id,name", nome: (r) => r.name as string },
  quotes: { colonne: "id,quote_number,title", nome: (r) => (r.quote_number as string) || (r.title as string) || null },
  purchase_orders: { colonne: "id,oda_number", nome: (r) => r.oda_number as string },
  fatture_ricevute: { colonne: "id,numero_fattura,cedente_ragione_sociale", nome: (r) => unisci(r.numero_fattura, r.cedente_ragione_sociale) },
  order_statuses: { colonne: "id,name", nome: (r) => r.name as string },
  marketing_pipelines: { colonne: "id,name", nome: (r) => r.name as string },
  marketing_pipeline_stages: { colonne: "id,name", nome: (r) => r.name as string },
  warehouses: { colonne: "id,name", nome: (r) => r.name as string },
  warehouse_stock: { colonne: "id,name", nome: (r) => r.name as string },
  sedi: { colonne: "id,nome", nome: (r) => r["nome"] as string },
  impianti_cliente: { colonne: "id,codice,marca,modello", nome: (r) => (r.codice as string) || unisci(r.marca, r.modello) },
};

/** Stati e tipi salvati in inglese. Gli altri sono già in italiano: basta togliere i trattini bassi. */
const VOCI: Record<string, string> = {
  active: "Attiva", in_progress: "In corso", completed: "Completato", cancelled: "Annullato", pending: "In attesa", confirmed: "Confermato", draft: "Bozza",
  open: "Aperta", won: "Vinta", lost: "Persa", abandoned: "Abbandonata",
  fixed: "Fisso", variable: "Variabile", once: "Una volta", monthly: "Mensile", weekly: "Settimanale", quarterly: "Trimestrale", yearly: "Annuale", annual: "Annuale",
  product: "Prodotto", labor: "Manodopera", material: "Materiale", service: "Servizio",
  balance: "A saldo", financing: "Finanziamento", installments: "A rate",
  lead: "Potenziale cliente", customer: "Cliente", supplier: "Fornitore", company: "Azienda",
  ddt: "Bolla", fattura_pa: "Fattura PA", inviata_sdi: "Inviata allo SdI", proforma: "Proforma", nota_credito: "Nota di credito", nota_debito: "Nota di debito",
};

export function voceLeggibile(valore: unknown): string {
  const v = String(valore);
  if (VOCI[v]) return VOCI[v];
  const pulita = v.replace(/_/g, " ").trim();
  return pulita.charAt(0).toUpperCase() + pulita.slice(1);
}

/** Le colonne da chiedere al database per un elenco dell'Excel. */
export function colonneDaLeggere(tabella: string): string {
  return [...new Set(["id", ...COLONNE_LEGGIBILI[tabella].map((c) => c.da)])].join(",");
}
