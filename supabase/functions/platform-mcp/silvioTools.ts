import { assertCommercialServiceSurface } from "../_shared/commercialService.ts";
// ═══════════════════════════════════════════════════════════════════════════
// silvioTools.ts — ponte tra il server MCP e il catalogo di funzioni interne
// silvio_tool_* (gli strumenti dell'assistente Silvio, ~186 RPC SECURITY DEFINER,
// tutte legate all'azienda via p_company_id).
//
// Un'azienda che collega Claude/ChatGPT ottiene un sottoinsieme curato delle
// capacità di Silvio, con l'ambito FORZATO: p_company_id è quello della chiave
// (mai un valore scelto dal client) e p_user_id è chi ha emesso la chiave.
//
// Non si espongono tutte le 186: si cura la lista. Fuori restano quelle che
// «applicano» risultati già calcolati da un'AI (prendono punteggi/qualità come
// input) o che dipendono da upload su storage: non hanno senso per un assistente
// esterno. Ogni strumento ha uno scope; gli invii reali e gli strumenti a
// pagamento stanno dietro lo scope dedicato «actions:sensitive», spento di serie.
//
// Aggiungere uno strumento = una riga nelle tabelle FASE_*. Il fattore
// makeSilvioTool costruisce lo schema e il handler.
// ═══════════════════════════════════════════════════════════════════════════
import { type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { type KeyCtx, type ToolDef, ToolError, resolveCompany, assertToolSucceeded } from "./lib.ts";

type TipoParam = "string" | "number" | "boolean" | "date" | "timestamp" | "time" | "uuid" | "uuid[]" | "json" | "righe";

interface Param {
  /** Nome esposto all'AI. Il nome RPC è `p_<arg>` salvo `rpc` esplicito. */
  arg: string;
  rpc?: string;
  tipo: TipoParam;
  descrizione: string;
  obbligatorio?: boolean;
  /** Valore inviato alla RPC quando l'AI non lo passa (anche `null`). Serve per
   *  gli argomenti che in SQL non hanno DEFAULT: senza, PostgREST non trova la
   *  funzione («Could not find the function…») appena l'AI li omette. */
  predefinito?: unknown;
  /** Solo per l'AI: non va alla RPC (lo consuma `prepara`, es. un nome da
   *  risolvere in UUID). */
  interno?: boolean;
  enum?: string[];
  minimum?: number;
  maximum?: number;
  integer?: boolean;
}

interface SilvioSpec {
  /** Nome dello strumento MCP (quello che l'AI vede). */
  name: string;
  /** Funzione RPC silvio_tool_*. */
  rpc: string;
  scope: string;
  description: string;
  params?: Param[];
  /** Aggiunge p_user_id = chi ha emesso la chiave. */
  injectUser?: boolean;
  /** Ritocca gli argomenti prima della RPC, sempre dentro l'azienda della
   *  chiave: risolve nomi in UUID che l'AI non ha modo di conoscere. */
  prepara?: (admin: SupabaseClient, companyId: string, args: Record<string, unknown>) => Promise<void>;
}

function schemaTipo(t: TipoParam): Record<string, unknown> {
  switch (t) {
    case "number": return { type: "number" };
    case "boolean": return { type: "boolean" };
    case "uuid[]": return { type: "array", items: { type: "string", format: "uuid" } };
    case "json": return { type: "object" };
    case "righe": return { type: "array", items: { type: "object" } };
    case "uuid": return { type: "string", format: "uuid" };
    case "date": return { type: "string", format: "date" };
    case "timestamp": return { type: "string", format: "date-time" };
    case "time": return { type: "string", pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" };
    // date (YYYY-MM-DD), timestamp (ISO), time (HH:MM), uuid, string
    default: return { type: "string" };
  }
}

/** Converte il valore in ingresso; `undefined` = non fornito/da ignorare. */
function coerce(v: unknown, t: TipoParam): unknown {
  if (v === null || v === undefined) return undefined;
  switch (t) {
    case "number": return typeof v === "number" && Number.isFinite(v) ? v : undefined;
    case "boolean": return typeof v === "boolean" ? v : undefined;
    case "json": return typeof v === "object" ? v : undefined;
    case "righe": {
      const righe = Array.isArray(v) ? v.filter((r) => r !== null && typeof r === "object" && !Array.isArray(r)) : [];
      return righe.length ? righe : undefined;
    }
    case "uuid[]": return Array.isArray(v) ? v.filter((x) => typeof x === "string" && x) : undefined;
    default: return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
  }
}

function makeSilvioTool(spec: SilvioSpec): ToolDef {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const p of spec.params ?? []) {
    properties[p.arg] = { ...schemaTipo(p.tipo), ...(p.integer ? { type: "integer" } : {}),
      ...(p.enum ? { enum: p.enum } : {}), ...(p.minimum !== undefined ? { minimum: p.minimum } : {}),
      ...(p.maximum !== undefined ? { maximum: p.maximum } : {}), description: p.descrizione };
    if (p.obbligatorio) required.push(p.arg);
  }
  // Le chiavi di piattaforma indicano l'azienda con "company"; per le chiavi
  // d'azienda la destinazione esplicita deve coincidere con quella vincolata.
  properties["company"] = { type: "string", description: "Nome o UUID azienda (solo chiavi piattaforma)" };

  return {
    name: spec.name,
    description: spec.description,
    scope: spec.scope,
    inputSchema: { type: "object", properties, required: required.length ? required : undefined, additionalProperties: false },
    handler: async (admin: SupabaseClient, ctx: KeyCtx, args: Record<string, unknown>) => {
      const company = await resolveCompany(admin, ctx, args);
      await assertCommercialServiceSurface(admin,company.id,ctx.created_by);
      // The legacy prediction RPC writes to quotes. This read must never call it.
      if (spec.name === "probabilita_chiusura") {
        const { data, error } = await admin.from("quotes")
          .select("id, ai_close_probability_pct, ai_predicted_close_date, ai_close_factors, ai_last_predicted_at")
          .eq("company_id", company.id).eq("id", args.preventivo_id).maybeSingle();
        if (error) throw new ToolError(error.message);
        if (!data) throw new ToolError("Preventivo non trovato nell'azienda");
        return { azienda: company.name, risultato: data, nota: "Ultima stima salvata, non ricalcolata. Valori null = stima non disponibile." };
      }
      const input = { ...args };
      if (spec.prepara) await spec.prepara(admin, company.id, input);
      if (spec.scope === "actions:sensitive") {
        const followup = spec.name === "invia_followup_preventivo";
        const reminder = spec.name === "invia_sollecito_pagamento";
        const destId = followup || reminder ? input.cliente_id : input.destinatario_id;
        const destType = followup || reminder ? "cliente" : input.destinatario_tipo;
        const { data: recipient, error: recipientError } = await admin.rpc("silvio_outbound_resolve_recipient", {
          p_company_id: company.id, p_dest_tipo: destType, p_dest_id: destId,
        });
        if (recipientError || !recipient?.email) throw new ToolError("Destinatario non risolvibile nell'azienda o email mancante");
        if (followup || reminder) {
          const { data: document, error } = await admin.from(followup ? "quotes" : "invoices")
            .select("id, client_email, status").eq("company_id", company.id)
            .eq("id", followup ? input.preventivo_id : input.fattura_id).is("deleted_at", null).maybeSingle();
          if (error || !document) throw new ToolError("Documento non trovato nell'azienda");
          if (String(document.client_email ?? "").trim().toLowerCase() !== String(recipient.email).trim().toLowerCase()) {
            throw new ToolError("Il destinatario non corrisponde all'email del documento. Verifica l'anagrafica prima di inviare.");
          }
          if ((followup && ["signed", "refused", "accepted", "rejected"].includes(document.status))
            || (reminder && ["paid", "cancelled", "void"].includes(document.status))) {
            throw new ToolError("Lo stato del documento non consente questo invio");
          }
          // Legacy follow-up RPCs enqueue placeholder text. Use instead the exact
          // subject/body reviewed by the user, without inventing attachments.
          const { data, error: sendError } = await admin.rpc("silvio_tool_componi_e_invia_messaggio", {
            p_company_id: company.id, p_user_id: ctx.created_by, p_dest_tipo: "cliente", p_dest_id: destId,
            p_canale: "email", p_oggetto: input.oggetto, p_corpo: input.corpo,
            p_scopo: `${followup ? "followup_preventivo" : "sollecito_pagamento"}:${document.id}`,
          });
          if (sendError) throw new ToolError(sendError.message);
          assertToolSucceeded(data);
          return { azienda: company.name, risultato: data, nota: "Email accodata, consegna non ancora verificata. Usa stato_invio." };
        }
      }
      if (spec.name === "registra_assenza" && input.dipendente_id) {
        if (String(input.data_fine) < String(input.data_inizio)) throw new ToolError("La data finale non può precedere quella iniziale");
        const { data, error } = await admin.from("employees").select("id").eq("company_id", company.id).eq("id", input.dipendente_id).maybeSingle();
        if (error || !data) throw new ToolError("Dipendente non trovato nell'azienda");
      }
      if (spec.name === "proposta_ordine_fornitore" && input.cantiere_id) {
        const { data, error } = await admin.from("orders").select("id").eq("company_id", company.id).eq("id", input.cantiere_id).maybeSingle();
        if (error || !data) throw new ToolError("Cantiere non trovato nell'azienda");
      }
      const rpcArgs: Record<string, unknown> = { p_company_id: company.id };
      if (spec.injectUser) rpcArgs.p_user_id = ctx.created_by;
      for (const p of spec.params ?? []) {
        if (p.interno) continue;
        let val = coerce(input[p.arg], p.tipo);
        if (val === undefined) {
          if (p.obbligatorio) throw new ToolError(`Parametro '${p.arg}' obbligatorio`);
          if (p.predefinito === undefined) continue;
          val = p.predefinito;
        }
        rpcArgs[p.rpc ?? `p_${p.arg}`] = val;
      }
      const { data, error } = await admin.rpc(spec.rpc, rpcArgs);
      if (error) throw new ToolError(error.message);
      assertToolSucceeded(data);
      return { azienda: company.name, risultato: data };
    },
  };
}

// ── Preparazioni (nomi → UUID, sempre dentro l'azienda della chiave) ────────

/** Proposta d'ordine: l'AI conosce i fornitori per nome (lo strumento
 *  «fornitori» non espone gli UUID), quindi il fornitore si risolve qui. Un
 *  fornitore_id passato a mano deve comunque essere dell'azienda. */
async function preparaPropostaOrdine(admin: SupabaseClient, companyId: string, args: Record<string, unknown>) {
  const id = typeof args.fornitore_id === "string" ? args.fornitore_id.trim() : "";
  const nome = typeof args.fornitore === "string" ? args.fornitore.trim() : "";
  if (id) {
    const { data } = await admin.from("suppliers").select("id").eq("company_id", companyId).eq("id", id).maybeSingle();
    if (!data) throw new ToolError("fornitore_id non trovato tra i fornitori dell'azienda");
  } else if (nome) {
    const { data } = await admin.from("suppliers").select("id, name, is_active")
      .eq("company_id", companyId).ilike("name", `%${nome}%`).limit(6);
    const attivi = (data ?? []).filter((f) => f.is_active !== false);
    if (attivi.length === 0) throw new ToolError(`Nessun fornitore «${nome}»: usa lo strumento «fornitori» per vedere i nomi.`);
    if (attivi.length > 1) throw new ToolError(`Più fornitori corrispondono a «${nome}»: ${attivi.map((f) => f.name).join(", ")}. Indica il nome esatto.`);
    args.fornitore_id = attivi[0].id;
  } else {
    throw new ToolError("Indica il fornitore: «fornitore» (nome) oppure «fornitore_id».");
  }
  // Totale non indicato: somma quantità × prezzo delle righe, se ci sono i numeri.
  if (typeof args.totale_eur !== "number" && Array.isArray(args.articoli)) {
    let totale = 0;
    for (const r of args.articoli as Record<string, unknown>[]) {
      const q = Number(r?.quantita), p = Number(r?.prezzo);
      if (Number.isFinite(q) && Number.isFinite(p)) totale += q * p;
    }
    if (totale > 0) args.totale_eur = Math.round(totale * 100) / 100;
  }
}

// ── FASE 1 — Lettura e analisi (nessuna scrittura) ──────────────────────────
const FASE_1_LETTURA: SilvioSpec[] = [
  { name: "kpi_azienda", rpc: "silvio_tool_company_kpi", scope: "stats:read",
    description: "KPI dell'azienda: team, venduto/fatturato/incassato, note di lettura." },
  { name: "performance_mensile", rpc: "silvio_tool_monthly_performance", scope: "stats:read",
    description: "Performance di un mese specifico.",
    params: [{ arg: "anno", rpc: "p_year", tipo: "number", integer: true, minimum: 1900, maximum: 9999, descrizione: "Anno", obbligatorio: true },
             { arg: "mese", rpc: "p_month", tipo: "number", integer: true, minimum: 1, maximum: 12, descrizione: "Mese 1-12", obbligatorio: true }] },
  { name: "cashflow", rpc: "silvio_tool_cashflow_status", scope: "stats:read",
    description: "Saldo dei conti e stato del flusso di cassa.",
    params: [{ arg: "giorni_indietro", rpc: "p_days_back", tipo: "number", descrizione: "Finestra in giorni (default 30)" }] },
  { name: "quadro_incassi", rpc: "silvio_tool_quadro_incassi", scope: "stats:read",
    description: "Incassi e scaduto degli ultimi mesi.",
    params: [{ arg: "mesi", rpc: "p_mesi", tipo: "number", descrizione: "Quanti mesi indietro" }] },
  { name: "pagamenti_in_ritardo", rpc: "silvio_tool_overdue_payments", scope: "stats:read",
    description: "Fatture/rate scadute e non incassate." },
  { name: "previsione_ricavi", rpc: "silvio_tool_revenue_forecast", scope: "stats:read",
    description: "Previsione di ricavi sui prossimi giorni.",
    params: [{ arg: "giorni_avanti", rpc: "p_days_ahead", tipo: "number", descrizione: "Orizzonte in giorni" }] },
  { name: "previsione_pipeline", rpc: "silvio_tool_get_pipeline_forecast", scope: "stats:read",
    description: "Previsione della pipeline commerciale.",
    params: [{ arg: "orizzonte_giorni", rpc: "p_horizon_days", tipo: "number", descrizione: "Orizzonte in giorni" }] },
  { name: "serie_grafico", rpc: "silvio_tool_serie_grafico", scope: "stats:read",
    description: "Serie temporale di una metrica per grafici.",
    params: [{ arg: "metrica", rpc: "p_metric", tipo: "string", descrizione: "fatturato_mensile (default) | venduto_mensile | incassi_mensili | cantieri_per_stato | documenti_per_tipo | preventivi_per_stato | lead_per_fonte | scadenze_incassi" },
             { arg: "mesi", rpc: "p_mesi", tipo: "number", descrizione: "Quanti mesi" }] },
  { name: "top_clienti", rpc: "silvio_tool_top_customers", scope: "stats:read",
    description: "I migliori clienti per valore.",
    params: [{ arg: "limite", rpc: "p_limit", tipo: "number", descrizione: "Quanti (default 10)" }] },
  { name: "scadenze_pagamenti", rpc: "silvio_tool_lista_scadenze", scope: "stats:read", injectUser: true,
    description: "Scadenze di pagamento in arrivo.",
    params: [{ arg: "giorni_avanti", rpc: "p_days_ahead", tipo: "number", descrizione: "Finestra in giorni" },
             { arg: "solo_non_pagate", rpc: "p_only_unpaid", tipo: "boolean", descrizione: "Solo le non pagate" }] },

  { name: "riepilogo_commesse", rpc: "silvio_tool_orders_summary", scope: "orders:read",
    description: "Riepilogo commesse/cantieri, filtrabile per stato.",
    params: [{ arg: "stato", rpc: "p_status", tipo: "string", descrizione: "Filtro stato" },
             { arg: "limite", rpc: "p_limit", tipo: "number", descrizione: "Quante" }] },
  { name: "flusso_commessa", rpc: "silvio_tool_flusso_commessa", scope: "orders:read",
    description: "Stato e flusso di una commessa (per codice o id).",
    params: [{ arg: "codice", rpc: "p_order_code", tipo: "string", descrizione: "Codice commessa" },
             { arg: "commessa_id", rpc: "p_order_id", tipo: "uuid", descrizione: "UUID commessa" }] },
  // Commesse generali: le RPC leggono con i permessi di chi ha emesso la chiave.
  { name: "commesse_generali", rpc: "silvio_tool_commesse_generali", scope: "orders:read", injectUser: true,
    description: "Commesse generali (appalti a contratto con i loro ordini di lavoro; sviluppi immobiliari e compravendite con le loro unità) con i numeri chiave e il totale del portafoglio appalti in corso. Il valore della generale non si somma a quello delle commesse dentro.",
    params: [{ arg: "cerca", tipo: "string", descrizione: "Codice, nome o cliente (es. 'scuole', 'Via Roma')", predefinito: null },
             { arg: "anche_chiuse", tipo: "boolean", descrizione: "Includi le generali completate o annullate", predefinito: false }] },
  { name: "commessa_generale", rpc: "silvio_tool_commessa_generale", scope: "orders:read", injectUser: true,
    description: "Una commessa generale nel dettaglio: numeri (valore, eseguito, fatturato, da incassare), commesse dentro, piano economico in breve (margine a finire, capitale impegnato), unità e vendite, avvisi e scadenze. Se più generali corrispondono, restituisce le candidate.",
    params: [{ arg: "cerca", tipo: "string", descrizione: "Codice esatto (es. O-0026) o parte del nome o del cliente", obbligatorio: true }] },
  { name: "scadenze_generali", rpc: "silvio_tool_scadenze_generali", scope: "orders:read", injectUser: true,
    description: "Scadenze delle commesse generali in corso: garanzie non svincolate, fine lavori dei contratti con le proroghe, rogiti previsti. Comprende quelle già passate.",
    params: [{ arg: "giorni", tipo: "number", integer: true, minimum: 1, maximum: 730, descrizione: "Finestra in giorni da oggi (default 60)", predefinito: 60 }] },
  { name: "cantieri_a_rischio", rpc: "silvio_tool_lista_cantieri_a_rischio", scope: "orders:read",
    description: "Cantieri a rischio (ritardo, margine, ecc.).",
    params: [{ arg: "rischio_minimo", rpc: "p_risk_level_min", tipo: "string", descrizione: "Soglia rischio (es. medio/alto)" }] },
  { name: "dove_sono_mezzi_attrezzi", rpc: "silvio_tool_dove_sono_mezzi", scope: "orders:read", injectUser: true,
    description: "Dove sono mezzi e attrezzature (furgoni, escavatori, attrezzi, ponteggi a mq) e chi li ha: cantiere, persona, furgone, magazzino, officina; ultima lettura del QR e guasti aperti. Senza parametri: il quadro del parco.",
    params: [{ arg: "cerca", tipo: "string", descrizione: "Nome, codice dell'etichetta (ATT-0012), targa, marca o categoria" },
             { arg: "persona", tipo: "string", descrizione: "Nome e/o cognome di chi li ha in carico" },
             { arg: "classe", tipo: "string", descrizione: "mezzi | attrezzature (vuoto = tutti)" },
             { arg: "filtro", tipo: "string", descrizione: "in_magazzino | sui_cantieri | con_persone | sui_furgoni | in_officina | fuori_servizio | con_problemi | non_si_trovano | non_visti_da_30_giorni" },
             { arg: "limite", tipo: "number", descrizione: "Quanti (default 15, max 40)" }] },
  { name: "mezzi_del_cantiere", rpc: "silvio_tool_mezzi_del_cantiere", scope: "orders:read",
    description: "Cosa c'è su un cantiere: mezzi e attrezzi lasciati lì, ponteggi montati, furgoni e attrezzi della squadra.",
    params: [{ arg: "cantiere", tipo: "string", descrizione: "Codice commessa, cliente o indirizzo del cantiere", obbligatorio: true }] },

  { name: "riepilogo_preventivi", rpc: "silvio_tool_quotes_summary", scope: "quotes:read",
    description: "Riepilogo preventivi, filtrabile per stato.",
    params: [{ arg: "stato", rpc: "p_status", tipo: "string", descrizione: "Filtro stato" }] },
  { name: "preventivi_da_ricontattare", rpc: "silvio_tool_identifica_quotes_da_followup", scope: "quotes:read",
    description: "Preventivi che meritano un follow-up, per priorità.",
    params: [{ arg: "soglia_priorita", rpc: "p_priority_threshold", tipo: "number", minimum: 0, maximum: 100, descrizione: "Soglia priorità percentuale 0-100 (default 60)" }] },
  { name: "probabilita_chiusura", rpc: "silvio_tool_stima_probabilita_close_quote", scope: "quotes:read",
    description: "Legge l'ultima stima salvata della probabilità di chiusura. Non ricalcola e non modifica il preventivo.",
    params: [{ arg: "preventivo_id", rpc: "p_quote_id", tipo: "uuid", descrizione: "UUID preventivo", obbligatorio: true }] },
  { name: "azione_su_preventivo", rpc: "silvio_tool_suggerisci_azione_per_quote", scope: "quotes:read",
    description: "Suggerisce la prossima azione su un preventivo.",
    params: [{ arg: "preventivo_id", rpc: "p_quote_id", tipo: "uuid", descrizione: "UUID preventivo", obbligatorio: true }] },
  { name: "richieste_preventivo", rpc: "silvio_tool_richieste_preventivo", scope: "quotes:read", injectUser: true,
    description: "Richieste di preventivo in arrivo.",
    params: [{ arg: "limite", rpc: "p_limit", tipo: "number", descrizione: "Quante" }] },

  { name: "magazzino", rpc: "silvio_tool_warehouse_status", scope: "warehouse:read",
    description: "Stato del magazzino/scorte.",
    params: [{ arg: "cerca", rpc: "p_search", tipo: "string", descrizione: "Testo da cercare" }] },
  { name: "stockout_imminenti", rpc: "silvio_tool_lista_stockout_imminenti", scope: "warehouse:read", injectUser: true,
    description: "Materiali che stanno per finire.",
    params: [{ arg: "giorni_avanti", rpc: "p_days_ahead", tipo: "number", descrizione: "Finestra in giorni" }] },
  { name: "fornitori", rpc: "silvio_tool_suppliers_summary", scope: "warehouse:read",
    description: "Riepilogo fornitori.",
    params: [{ arg: "cerca", rpc: "p_search", tipo: "string", descrizione: "Testo da cercare" }] },

  { name: "team", rpc: "silvio_tool_team_summary", scope: "hr:read",
    description: "Riepilogo del team/personale." },
  { name: "dipendenti_oggi", rpc: "silvio_tool_lista_dipendenti_oggi", scope: "hr:read", injectUser: true,
    description: "Dipendenti e loro stato di oggi.",
    params: [{ arg: "solo_attivi", rpc: "p_only_active", tipo: "boolean", descrizione: "Solo attivi" }] },
  { name: "documenti_in_scadenza", rpc: "silvio_tool_lista_documenti_in_scadenza", scope: "safety:read", injectUser: true,
    description: "Documenti (patenti, visite, certificati) in scadenza.",
    params: [{ arg: "giorni_avanti", rpc: "p_days_ahead", tipo: "number", descrizione: "Finestra in giorni" }] },
  { name: "scadenze_durc", rpc: "silvio_tool_lista_scadenze_durc", scope: "safety:read", injectUser: true,
    description: "DURC in scadenza (azienda e subappaltatori).",
    params: [{ arg: "giorni", rpc: "p_giorni", tipo: "number", descrizione: "Finestra in giorni" }] },
  { name: "subappaltatori", rpc: "silvio_tool_subappaltatori_summary", scope: "safety:read",
    description: "Riepilogo subappaltatori e conformità." },

  { name: "cerca_contatto", rpc: "silvio_tool_lookup_contact_live", scope: "contacts:read",
    description: "Cerca un contatto per email, telefono o nome.",
    params: [{ arg: "email", rpc: "p_email", tipo: "string", descrizione: "Email" },
             { arg: "telefono", rpc: "p_phone", tipo: "string", descrizione: "Telefono" },
             { arg: "nome", rpc: "p_name_hint", tipo: "string", descrizione: "Nome (anche parziale)" }] },
  { name: "posta_da_lavorare", rpc: "silvio_tool_posta_da_lavorare", scope: "email:read", injectUser: true,
    description: "Email in arrivo che richiedono una risposta o un'azione.",
    params: [{ arg: "giorni_indietro", rpc: "p_days_back", tipo: "number", descrizione: "Finestra in giorni" },
             { arg: "limite", rpc: "p_limit", tipo: "number", descrizione: "Quante" }] },
  { name: "slot_liberi", rpc: "silvio_tool_trova_slot_liberi", scope: "appointments:read", injectUser: true,
    description: "Trova slot liberi in agenda per un appuntamento.",
    params: [{ arg: "durata_minuti", rpc: "p_durata_minuti", tipo: "number", descrizione: "Durata in minuti", obbligatorio: true },
             { arg: "giorni_avanti", rpc: "p_giorni_avanti", tipo: "number", descrizione: "Entro quanti giorni" },
             { arg: "orario_inizio", rpc: "p_orario_inizio", tipo: "time", descrizione: "Ora inizio finestra HH:MM" },
             { arg: "orario_fine", rpc: "p_orario_fine", tipo: "time", descrizione: "Ora fine finestra HH:MM" }] },
];

// ── FASE 2 — Azioni sicure (creano bozze/righe, non inviano nulla) ──────────
const FASE_2_AZIONI: SilvioSpec[] = [
  { name: "crea_promemoria", rpc: "silvio_tool_crea_promemoria", scope: "tasks:write", injectUser: true,
    description: "Crea un promemoria/attività con eventuale data.",
    params: [{ arg: "titolo", rpc: "p_title", tipo: "string", descrizione: "Titolo", obbligatorio: true },
             { arg: "nota", rpc: "p_note", tipo: "string", descrizione: "Nota" },
             { arg: "ricorda_il", rpc: "p_remind_on", tipo: "date", descrizione: "Data promemoria YYYY-MM-DD" }] },
  { name: "crea_reclamo", rpc: "silvio_tool_create_complaint", scope: "contacts:write",
    description: "Registra un reclamo di un cliente.",
    params: [{ arg: "fonte", rpc: "p_source", tipo: "string", descrizione: "Canale: email | whatsapp | telegram | web_form | phone | review_google | review_facebook | visit_in_person | manual (default manual)", predefinito: "manual" },
             { arg: "testo", rpc: "p_raw_text", tipo: "string", descrizione: "Testo del reclamo", obbligatorio: true },
             { arg: "nome_cliente", rpc: "p_customer_name", tipo: "string", descrizione: "Nome cliente" },
             { arg: "email", rpc: "p_customer_email", tipo: "string", descrizione: "Email cliente" },
             { arg: "telefono", rpc: "p_customer_phone", tipo: "string", descrizione: "Telefono cliente" }] },
  { name: "crea_lead", rpc: "silvio_tool_crea_lead_first_touch", scope: "contacts:write", injectUser: true,
    description: "Crea un lead in arrivo (primo contatto).",
    params: [{ arg: "canale", rpc: "p_source_channel", tipo: "string", descrizione: "Provenienza: meta_lead_ads | google_ads | tiktok_lead | linkedin | website_form | whatsapp_inbound | telegram_inbound | missed_call | email_inbound | referral", obbligatorio: true },
             { arg: "nome", rpc: "p_contact_name", tipo: "string", descrizione: "Nome" },
             { arg: "telefono", rpc: "p_contact_phone", tipo: "string", descrizione: "Telefono" },
             { arg: "email", rpc: "p_contact_email", tipo: "string", descrizione: "Email" },
             { arg: "indirizzo", rpc: "p_contact_address", tipo: "string", descrizione: "Indirizzo" },
             { arg: "interesse", rpc: "p_vertical_interest", tipo: "string", descrizione: "Interesse (es. serramenti)" }] },
  // Gli argomenti senza DEFAULT in SQL (cantiere, motivo, totale) hanno un
  // predefinito: omessi dall'AI, la RPC non veniva trovata.
  { name: "proposta_ordine_fornitore", rpc: "silvio_tool_crea_proposta_ordine_fornitore", scope: "warehouse:write", injectUser: true,
    description: "Crea una PROPOSTA di ordine a fornitore (bozza da approvare nell'app, non viene inviata). Indica il fornitore per nome (come lo restituisce lo strumento «fornitori») e le righe.",
    prepara: preparaPropostaOrdine,
    params: [{ arg: "fornitore", tipo: "string", descrizione: "Nome del fornitore (in alternativa a fornitore_id)", interno: true },
             { arg: "fornitore_id", rpc: "p_supplier_id", tipo: "uuid", descrizione: "UUID fornitore (se già noto)" },
             { arg: "articoli", rpc: "p_items", tipo: "righe", descrizione: "Righe da ordinare: [{descrizione, quantita, prezzo}]", obbligatorio: true },
             { arg: "cantiere_id", rpc: "p_for_cantiere_id", tipo: "uuid", descrizione: "UUID della commessa/cantiere di destinazione (opzionale)", predefinito: null },
             { arg: "motivo", rpc: "p_proposal_reason", tipo: "string", descrizione: "Perché serve l'ordine", predefinito: "Proposta preparata dall'assistente AI" },
             { arg: "totale_eur", rpc: "p_total_amount_eur", tipo: "number", descrizione: "Totale stimato € (se omesso: somma quantità × prezzo)", predefinito: null }] },
  // blocca_slot_calendario tolto: silvio_tool_blocca_slot_calendario non blocca un
  // vero slot, accoda un'email senza destinatario in silvio_outbound_messages che
  // il dispatcher scarta sempre (provato il 26/09).
  { name: "registra_assenza", rpc: "silvio_tool_registra_assenza", scope: "hr:write", injectUser: true,
    description: "Registra un'assenza di un dipendente. L'id del dipendente si trova con lo strumento «dipendenti_oggi».",
    params: [{ arg: "dipendente_id", rpc: "p_employee_id", tipo: "uuid", descrizione: "UUID dipendente (da «dipendenti_oggi»)", obbligatorio: true },
             { arg: "data_inizio", rpc: "p_data_inizio", tipo: "date", descrizione: "Dal YYYY-MM-DD", obbligatorio: true },
             { arg: "data_fine", rpc: "p_data_fine", tipo: "date", descrizione: "Al YYYY-MM-DD", obbligatorio: true },
             { arg: "tipo", rpc: "p_tipo_assenza", tipo: "string", descrizione: "Tipo: ferie | permesso_retribuito | malattia | infortunio | maternita | congedo_studio | sciopero | permesso_legge_104 | rol | altro", obbligatorio: true },
             { arg: "ore_giorno", rpc: "p_ore_giorno", tipo: "number", minimum: 0, maximum: 24, descrizione: "Ore al giorno" },
             { arg: "note", rpc: "p_note", tipo: "string", descrizione: "Note" }] },
];

// ── FASE 3 — Invii reali e strumenti a pagamento (scope dedicato, off) ──────
const FASE_3_SENSIBILI: SilvioSpec[] = [
  { name: "invia_messaggio", rpc: "silvio_tool_componi_e_invia_messaggio", scope: "actions:sensitive", injectUser: true,
    description: "Accoda un'email a un destinatario verificato. Non equivale a consegna: verifica con stato_invio. Solo email; richiede conferma esplicita dell'utente.",
    params: [{ arg: "destinatario_tipo", rpc: "p_dest_tipo", tipo: "string", enum: ["cliente", "fornitore", "dipendente", "lead"], descrizione: "Tipo destinatario; i contatti CRM sono lead", obbligatorio: true },
             { arg: "destinatario_id", rpc: "p_dest_id", tipo: "uuid", descrizione: "UUID destinatario", obbligatorio: true },
             { arg: "canale", rpc: "p_canale", tipo: "string", enum: ["email"], descrizione: "Solo email è supportato dal worker MCP", obbligatorio: true },
             { arg: "oggetto", rpc: "p_oggetto", tipo: "string", descrizione: "Oggetto (email)" },
             { arg: "corpo", rpc: "p_corpo", tipo: "string", descrizione: "Testo del messaggio", obbligatorio: true },
             { arg: "scopo", rpc: "p_scopo", tipo: "string", descrizione: "Scopo (per il log)" }] },
  { name: "invia_followup_preventivo", rpc: "silvio_tool_invia_followup_preventivo", scope: "actions:sensitive", injectUser: true,
    description: "Accoda un'email di follow-up su un preventivo. Verifica la consegna con stato_invio. Richiede conferma esplicita dell'utente.",
    params: [{ arg: "cliente_id", rpc: "p_cliente_id", tipo: "uuid", descrizione: "UUID cliente", obbligatorio: true },
             { arg: "preventivo_id", rpc: "p_quote_id", tipo: "uuid", descrizione: "UUID preventivo", obbligatorio: true },
             { arg: "oggetto", tipo: "string", descrizione: "Oggetto esatto approvato dall'utente", obbligatorio: true },
             { arg: "corpo", tipo: "string", descrizione: "Testo esatto approvato dall'utente", obbligatorio: true },
             { arg: "canale", rpc: "p_canale", tipo: "string", enum: ["email"], predefinito: "email", descrizione: "Solo email" }] },
  { name: "invia_sollecito_pagamento", rpc: "silvio_tool_invia_sollecito_pagamento", scope: "actions:sensitive", injectUser: true,
    description: "Accoda un'email di sollecito su una fattura. Verifica la consegna con stato_invio. Richiede conferma esplicita dell'utente.",
    params: [{ arg: "cliente_id", rpc: "p_cliente_id", tipo: "uuid", descrizione: "UUID cliente", obbligatorio: true },
             { arg: "fattura_id", rpc: "p_fattura_id", tipo: "uuid", descrizione: "UUID fattura", obbligatorio: true },
             { arg: "oggetto", tipo: "string", descrizione: "Oggetto esatto approvato dall'utente", obbligatorio: true },
             { arg: "corpo", tipo: "string", descrizione: "Testo esatto approvato dall'utente", obbligatorio: true },
             { arg: "tono", rpc: "p_tono", tipo: "string", descrizione: "Tono (cortese/fermo)" },
             { arg: "canale", rpc: "p_canale", tipo: "string", enum: ["email"], predefinito: "email", descrizione: "Solo email" }] },
];

export const SILVIO_TOOLS: ToolDef[] = [
  ...FASE_1_LETTURA,
  ...FASE_2_AZIONI,
  ...FASE_3_SENSIBILI,
].map(makeSilvioTool);
