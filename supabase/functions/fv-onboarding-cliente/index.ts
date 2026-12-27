/**
 * Edge Function: fv-onboarding-cliente
 * §7.1 — Layer 1 Onboarding cliente.
 *
 * Riceve: SolarLead (anagrafica + dati immobile + consumo + reddito)
 * Output: { progetto_id, incentivi_pre_qualifica, validazione_ok }
 *
 * Logica:
 *   1. Validazione del payload (posizione facoltativa; se c'è, lat 35-48, lng 6-19, consumo > 500 kWh)
 *   2. Pre-qualifica incentivi (algoritmo §17 senza dettaglio importi)
 *   3. Crea progetto in fv_progetti con stato='bozza'
 *   4. Logga evento 'wizard_step_completed' (step 1)
 */

import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { resolveEffectiveCompanyId, canAccessCompany } from "../_shared/effectiveCompany.ts";
import { detrazioneCasaFv, immobileResidenzialeFv, motivoSenzaRedditoEnergetico, REDDITO_ENERGETICO } from "../_shared/fvDetrazione.ts";
import { modelloFotovoltaico } from "../_shared/modelloFotovoltaico.ts";

import { posizioneImpianto } from "../_shared/fvPosizioneImpianto.ts";

interface FvSolarLeadInput {
  cliente_id?: string | null;
  /** Opportunità CRM di provenienza — collega il progetto al deal (parità serramenti). */
  opportunita_crm_id?: string | null;
  /** Il modello dell'intervento della libreria, se il preventivo nasce da lì (_shared/modelloFotovoltaico.ts). */
  modello_snapshot?: unknown;
  archetipo: "privato_prima" | "privato_seconda" | "privato_isee" | "pmi";
  titolo: string;
  /** Facoltativo dal 22/12/2026: serve solo quando si calcola la resa. */
  indirizzo?: string | null;
  comune?: string;
  provincia?: string;
  cap?: string;
  regione?: string;
  popolazione_comune?: number;
  latitudine?: number | null;
  longitudine?: number | null;
  tipologia_immobile?: string;
  superficie_immobile_mq?: number;
  prima_casa?: boolean;
  anno_costruzione?: number;
  ha_impianto_esistente?: boolean;
  /** Scelta esplicita del nuovo wizard; i chiamanti precedenti restano invariati. */
  senza_mappa?: boolean;
  /** Facoltativo: un preventivo nasce anche senza conoscere i consumi, si scrivono nella fase Consumi. */
  consumo_annuo_kwh?: number | null;
  costo_kwh_attuale?: number;
  tariffa_tipo?: "monoraria" | "bioraria" | "trioraria";
  profilo_consumo?: string;
  isee?: number;
  numero_figli?: number;
  reddito_annuo_dichiarato?: number;
  /** Snapshot dei recapiti del cliente e, se cointestato, del secondo intestatario. */
  cliente_nome?: string | null;
  cliente_cognome?: string | null;
  cliente_telefono?: string | null;
  cliente_email?: string | null;
  cointestatario_nome?: string | null;
  cointestatario_cognome?: string | null;
  cointestatario_codice_fiscale?: string | null;
  cointestatario_email?: string | null;
  cointestatario_telefono?: string | null;
}

function validateInput(p: FvSolarLeadInput): string | null {
  if (!p.archetipo) return "archetipo mancante";
  if (!p.titolo || p.titolo.trim().length < 3) return "titolo troppo corto";
  const posizione = posizioneImpianto(p);
  if ("errore" in posizione) return posizione.errore;
  if (
    p.consumo_annuo_kwh != null &&
    (typeof p.consumo_annuo_kwh !== "number" ||
      !(p.consumo_annuo_kwh >= 500 && p.consumo_annuo_kwh <= 100000))
  ) {
    return "Il consumo annuo deve essere tra 500 e 100.000 kWh";
  }
  return null;
}

function preQualificaIncentivi(p: FvSolarLeadInput): string[] {
  const codici: string[] = [];
  if (
    p.archetipo === "privato_prima" ||
    p.archetipo === "privato_seconda" ||
    p.archetipo === "privato_isee"
  ) {
    if (immobileResidenzialeFv(p)) codici.push("IVA_10");
    codici.push("RID");
    if (!detrazioneCasaFv(p)) {
      // Capannone, ufficio o altro: niente detrazione sulla casa né Reddito Energetico.
    } else if (p.prima_casa === true) {
      // La potenza non si sa ancora: qui conta il requisito del cliente (stessa regola del calcolo).
      if (motivoSenzaRedditoEnergetico({ ...p, potenza_kwp: REDDITO_ENERGETICO.kwMax }) === null) {
        codici.push("REDDITO_ENERGETICO");
      }
      codici.push("DETR_50_PRIMA");
    } else {
      codici.push("DETR_36_SECONDA");
    }
    if (
      p.popolazione_comune !== undefined &&
      p.popolazione_comune !== null &&
      p.popolazione_comune < 50000
    ) {
      codici.push("CER_INFO");
    }
  } else if (p.archetipo === "pmi") {
    codici.push("RID");
    codici.push("AMMORTAMENTO_PMI");
  }
  return codici;
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return errorResponse("Method not allowed", 405, corsHeaders);

  const startTime = Date.now();
  // deno-lint-ignore no-explicit-any
  let supabaseAdmin: any = null;
  let userId: string | null = null;
  let progettoId: string | null = null;

  try {
    const auth = await requireAuth(req, corsHeaders);
    userId = auth.userId;
    supabaseAdmin = auth.supabaseAdmin;

    const payload = (await req.json()) as FvSolarLeadInput;
    // Il modello dell'intervento va nel progetto, non nel registro delle chiamate:
    // può pesare qualche MB (le foto del modello).
    const { modello_snapshot: modelloRichiesto, ...payloadDaRegistrare } = payload;
    const errore = validateInput(payload);
    if (errore) {
      await logFunction(supabaseAdmin, "fv-onboarding-cliente", null, userId, null, payloadDaRegistrare, 400, errore, Date.now() - startTime);
      return errorResponse(errore, 400, corsHeaders);
    }

    // Company effettiva: gestisce "Visualizza come" / impersonation super-admin
    // (active_impersonations) con fallback a profiles.company_id. Prima si leggeva
    // direttamente profiles.company_id → sotto impersonation tornava "no company_id".
    // BUGFIX multi-azienda: un utente con più aziende (multi_company_access) che
    // cambia tenant col company-switcher del frontend NON crea una riga
    // active_impersonations, quindi resolveEffectiveCompanyId tornava la sua
    // company PRIMARIA. Il progetto veniva creato sotto l'azienda sbagliata e il
    // salvataggio consumi (useAggiornaProgetto, filtrato per la company effettiva
    // del frontend) falliva con "Progetto non trovato o non modificabile". Ora il
    // frontend passa company_id nel body: se presente e accessibile all'utente
    // (canAccessCompany copre multi-company + super_admin) lo usiamo.
    const bodyCompanyId = typeof (payload as { company_id?: unknown }).company_id === "string"
      ? (payload as { company_id: string }).company_id
      : null;
    const company_id = (bodyCompanyId && await canAccessCompany(supabaseAdmin, userId, bodyCompanyId))
      ? bodyCompanyId
      : await resolveEffectiveCompanyId(supabaseAdmin, userId);
    if (!company_id) {
      await logFunction(supabaseAdmin, "fv-onboarding-cliente", null, userId, null, payloadDaRegistrare, 403, "no company_id", Date.now() - startTime);
      return errorResponse("Company non identificata", 403, corsHeaders);
    }
    await requireCompanyAccess(supabaseAdmin, userId, company_id, corsHeaders, { soloInterni: true });

    // Verifica accesso al modulo Fotovoltaico. UNA fonte sola: la funzione di
    // piano `modulo_fotovoltaico_attivo` (resolve_company_feature), la stessa
    // che guardano la rotta della pagina, il menu e i moduli di vendita.
    // Accesso se access_level ≠ 'disabled'/'hidden'.
    // Fino al 21/09/2026 qui c'era anche il ripiego sulla vecchia colonna
    // `companies.fv_modulo_attivo`: nessuna schermata la accende più, e le
    // aziende che l'avevano accesa hanno tutte il modulo nel piano. Due fonti
    // per la stessa cosa erano il motivo per cui la pagina diceva «contatta il
    // team» a chi il modulo lo aveva (Renova, Best Infissi, Bagni Milano).
    const { data: featRows, error: featErr } = await supabaseAdmin.rpc("resolve_company_feature", {
      p_company_id: company_id,
      p_feature_key: "modulo_fotovoltaico_attivo",
    });
    if (featErr) {
      // Non sapere non vuol dire «non attivo»: si dice il vero e si riprova.
      await logFunction(supabaseAdmin, "fv-onboarding-cliente", company_id, userId, null, payloadDaRegistrare, 503, `verifica modulo non riuscita: ${featErr.message}`, Date.now() - startTime);
      return errorResponse("Non riesco a verificare il modulo Fotovoltaico: riprova tra poco", 503, corsHeaders);
    }
    let moduloAttivo = false;
    if (Array.isArray(featRows) && featRows.length > 0) {
      const lvl = (featRows[0] as { access_level?: string }).access_level;
      moduloAttivo = lvl != null && lvl !== "disabled" && lvl !== "hidden";
    }
    if (!moduloAttivo) {
      await logFunction(supabaseAdmin, "fv-onboarding-cliente", company_id, userId, null, payloadDaRegistrare, 403, "modulo fotovoltaico non attivo", Date.now() - startTime);
      return errorResponse("Modulo Fotovoltaico non attivo per questa azienda", 403, corsHeaders);
    }

    // Il modello dell'intervento: della stessa azienda e dello stesso intervento,
    // altrimenti niente progetto. Mai un preventivo «di modello» senza il suo modello.
    const modello = modelloFotovoltaico(modelloRichiesto, company_id);
    if (modello === false) {
      await logFunction(supabaseAdmin, "fv-onboarding-cliente", company_id, userId, null, payloadDaRegistrare, 400, "modello dell'intervento non valido", Date.now() - startTime);
      return errorResponse("Il modello dell'intervento non è valido o è di un'altra azienda: il preventivo non è stato creato.", 400, corsHeaders);
    }

    const posizione = posizioneImpianto(payload);
    if ("errore" in posizione) return errorResponse(posizione.errore, 400, corsHeaders);

    // Genera numero progressivo
    const { data: numero } = await supabaseAdmin.rpc("fv_genera_numero_progetto", {
      p_company_id: company_id,
    });

    // Crea progetto
    const { data: progetto, error: errCreate } = await supabaseAdmin
      .from("fv_progetti")
      .insert({
        company_id,
        cliente_id: payload.cliente_id ?? null,
        opportunita_crm_id: payload.opportunita_crm_id ?? null,
        ...(modello ? { modello_snapshot: modello } : {}),
        numero,
        titolo: payload.titolo,
        // Snapshot recapiti cliente (per ripristino bozza, anche senza CRM).
        cliente_nome: payload.cliente_nome ?? null,
        cliente_cognome: payload.cliente_cognome ?? null,
        cliente_telefono: payload.cliente_telefono ?? null,
        cliente_email: payload.cliente_email ?? null,
        // Preventivo cointestato: il secondo intestatario (facoltativo).
        cointestatario_nome: payload.cointestatario_nome ?? null,
        cointestatario_cognome: payload.cointestatario_cognome ?? null,
        cointestatario_codice_fiscale: payload.cointestatario_codice_fiscale ?? null,
        cointestatario_email: payload.cointestatario_email ?? null,
        cointestatario_telefono: payload.cointestatario_telefono ?? null,
        archetipo: payload.archetipo,
        stato: "bozza",
        indirizzo: posizione.indirizzo,
        comune: payload.comune ?? null,
        provincia: payload.provincia ?? null,
        cap: payload.cap ?? null,
        regione: payload.regione ?? null,
        popolazione_comune: payload.popolazione_comune ?? null,
        latitudine: posizione.latitudine,
        longitudine: posizione.longitudine,
        tipologia_immobile: payload.tipologia_immobile ?? null,
        superficie_immobile_mq: payload.superficie_immobile_mq ?? null,
        prima_casa: payload.prima_casa ?? null,
        anno_costruzione: payload.anno_costruzione ?? null,
        ha_impianto_esistente: payload.ha_impianto_esistente ?? false,
        layout_overlay: payload.senza_mappa === true ? { modalita: "senza_mappa" } : null,
        consumo_annuo_kwh: payload.consumo_annuo_kwh ?? null,
        costo_kwh_attuale: payload.costo_kwh_attuale ?? 0.32,
        tariffa_tipo: payload.tariffa_tipo ?? "monoraria",
        profilo_consumo: payload.profilo_consumo ?? null,
        isee: payload.isee ?? null,
        numero_figli: payload.numero_figli ?? 0,
        reddito_annuo_dichiarato: payload.reddito_annuo_dichiarato ?? null,
        created_by: userId,
        ultima_modifica_by: userId,
      })
      .select()
      .single();

    if (errCreate) {
      await logFunction(supabaseAdmin, "fv-onboarding-cliente", company_id, userId, null, payloadDaRegistrare, 500, errCreate.message, Date.now() - startTime);
      throw errCreate;
    }

    progettoId = progetto.id;
    const incentivi_pre_qualifica = preQualificaIncentivi(payload);

    // Logga evento
    await supabaseAdmin.from("fv_eventi").insert({
      company_id,
      user_id: userId,
      progetto_id: progettoId,
      evento: "wizard_step_completed",
      step: 1,
      payload: { archetipo: payload.archetipo, prima_casa: payload.prima_casa },
    });

    await logFunction(supabaseAdmin, "fv-onboarding-cliente", company_id, userId, progettoId, payloadDaRegistrare, 200, null, Date.now() - startTime);

    return jsonResponse(
      {
        progetto_id: progettoId,
        numero: progetto.numero,
        incentivi_pre_qualifica,
        validazione_ok: true,
      },
      200,
      corsHeaders
    );
  } catch (err) {
    if (err instanceof Response) return err;
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fv-onboarding-cliente] ERROR:", msg);
    if (supabaseAdmin) {
      await logFunction(supabaseAdmin, "fv-onboarding-cliente", null, userId, progettoId, null, 500, msg, Date.now() - startTime);
    }
    // msg loggato server-side e nei function_logs: al client un messaggio generico.
    return errorResponse("Errore interno", 500, corsHeaders);
  }
});

// deno-lint-ignore no-explicit-any
async function logFunction(supabase: any, name: string, company_id: string | null, user_id: string | null, progetto_id: string | null, payload: unknown, status: number, error: string | null, duration: number) {
  try {
    await supabase.from("fv_function_logs").insert({
      function_name: name,
      company_id,
      user_id,
      progetto_id,
      request_payload: redactSensitive(payload),
      response_status: status,
      error_message: error,
      duration_ms: duration,
    });
  } catch {
    // silently fail
  }
}

function redactSensitive(payload: unknown): unknown {
  if (!payload || typeof payload !== "object") return payload;
  const obj = { ...(payload as Record<string, unknown>) };
  // Redact fields PII
  ["telefono", "email", "indirizzo", "isee", "reddito_annuo_dichiarato"].forEach((f) => {
    if (f in obj) obj[f] = "***";
  });
  return obj;
}

// Cointestatario (24/10/2026): ripubblicata col preventivo cointestato.
// Ripubblicata il 24/10/2026 con la firma del cointestatario.
