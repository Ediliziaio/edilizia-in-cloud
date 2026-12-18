/** Shared by the editor and the worker: malformed filters never match, even with NOT. */
export type FilterCondition = {
  id?: string; field?: string; operator?: string; value?: unknown; negate?: boolean; fieldType?: string;
};
export type FilterGroup = { id?: string; logic?: string; conditions?: Array<FilterCondition | FilterGroup> };
export type FilterOptions = { now?: Date; timeZone?: string };
const unary = new Set(["is_empty", "is_not_empty", "is_assigned", "is_not_assigned", "is_true", "is_false", "today", "yesterday"]);
const operators = new Set([...unary, "equals", "not_equals", "contains", "not_contains", "starts_with", "ends_with", "gt", "gte", "lt", "lte", "between", "on", "before", "after", "in_last_x_days", "in_next_x_days"]);
const aliases: Record<string, string> = { pipeline: "pipeline_id", stage: "stage_id", calendar: "calendar_id", appointment_date: "date", dnd_status: "opt_out", total_amount: "total", valid_until: "expires_at" };
export function filterValue(payload: Record<string, any>, field: string): unknown {
  if (Object.prototype.hasOwnProperty.call(payload, field)) return payload[field];
  if (aliases[field] && Object.prototype.hasOwnProperty.call(payload, aliases[field])) return payload[aliases[field]];
  if (field.startsWith("custom_field.")) {
    const values = payload.custom_field;
    if (!values || typeof values !== "object") return undefined;
    const key = field.slice(13);
    // Preserve exact legacy labels (including dots); renamed labels resolve
    // through the normalized aliases retained by the database.
    if (Object.prototype.hasOwnProperty.call(values, key)) return values[key];
    const alias = key.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    if (alias && Object.prototype.hasOwnProperty.call(values, alias)) return values[alias];
  }
  return undefined;
}
export function emptyFilterValue(value: unknown): boolean {
  return value == null || (typeof value === "string" && value.trim() === "") || (Array.isArray(value) && value.length === 0);
}
export function filterRange(value: unknown): [unknown, unknown] {
  if (Array.isArray(value)) return [value[0], value[1]];
  if (value && typeof value === "object") {
    const v = value as Record<string, unknown>;
    return [v.from, v.to];
  }
  const parts = String(value ?? "").split(/[,;|]/);
  return [parts[0]?.trim(), parts[1]?.trim()];
}
function numeric(value: unknown): number {
  if (emptyFilterValue(value) || typeof value === "boolean" || typeof value === "object") return NaN;
  return Number(value);
}
function isDate(value: unknown): boolean { return typeof value === "string" && /^\d{4}-\d{2}-\d{2}(T|$)/.test(value); }
function calendarDay(value: unknown, timeZone: string): number {
  if (!isDate(value)) return NaN;
  const raw = String(value);
  if (raw.length === 10) {
    const ms = Date.parse(raw + "T00:00:00Z");
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === raw ? ms / 86400000 : NaN;
  }
  const date = new Date(raw);
  if (!Number.isFinite(date.getTime())) return NaN;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const part = (key: string) => parts.find(p => p.type === key)?.value;
  return Date.parse(`${part("year")}-${part("month")}-${part("day")}T00:00:00Z`) / 86400000;
}
export function filterConditionError(c: FilterCondition): string | null {
  if (!c.field?.trim()) return "Scegli il campo da controllare.";
  if (!c.operator || !operators.has(c.operator)) return "Scegli un operatore valido.";
  if (unary.has(c.operator)) return null;
  if (emptyFilterValue(c.value)) return "Inserisci il valore del filtro.";
  if (c.operator === "between") {
    const [lo, hi] = filterRange(c.value);
    const dates = c.fieldType === "date" || isDate(lo) || isDate(hi);
    const from = dates ? calendarDay(lo, "Europe/Rome") : numeric(lo);
    const to = dates ? calendarDay(hi, "Europe/Rome") : numeric(hi);
    if (!Number.isFinite(from) || !Number.isFinite(to)) return "Completa entrambi gli estremi dell’intervallo.";
    if (from > to) return "Il valore iniziale deve precedere quello finale.";
  }
  if (["gt", "gte", "lt", "lte", "in_last_x_days", "in_next_x_days"].includes(c.operator)) {
    const n = numeric(c.value);
    if (!Number.isFinite(n)) return "Inserisci un numero valido.";
    if (c.operator.includes("x_days") && (!Number.isInteger(n) || n < 0)) return "Inserisci un numero di giorni intero, da zero in su.";
  }
  if (["on", "before", "after"].includes(c.operator) && !Number.isFinite(calendarDay(c.value, "Europe/Rome"))) return "Scegli una data valida.";
  return null;
}
export function filterErrors(filters: FilterGroup | null | undefined, nested = false): string[] {
  if (!filters) return [];
  if (!Array.isArray(filters.conditions) || !["AND", "OR"].includes(filters.logic ?? "AND")) return ["Gruppo di condizioni non valido."];
  if (nested && !filters.conditions.length) return ["Completa o rimuovi il gruppo vuoto."];
  return filters.conditions.flatMap(c => {
    if (!c || typeof c !== "object") return ["Condizione non valida."];
    return "conditions" in c || "logic" in c ? filterErrors(c as FilterGroup, true) : [filterConditionError(c as FilterCondition)].filter((v): v is string => !!v);
  });
}
export function evaluateAutomationFilters(filters: FilterGroup | null | undefined, payload: Record<string, any>, options: FilterOptions = {}): boolean {
  if (!filters) return true;
  if (filterErrors(filters).length) return false;
  if (!filters.conditions?.length) return true;
  const timeZone = options.timeZone || "Europe/Rome";
  const now = options.now ?? new Date();
  const normalized = (v: unknown) => String(v ?? "").trim().toLowerCase();
  const evaluate = (group: FilterGroup): boolean => {
    const results = group.conditions!.map(entry => {
      if ("conditions" in entry || "logic" in entry) return evaluate(entry as FilterGroup);
      const c = entry as FilterCondition;
      const actual = filterValue(payload, c.field!);
      const present = !emptyFilterValue(actual);
      const sa = normalized(actual), sv = normalized(c.value);
      const list = Array.isArray(actual) ? actual.map(normalized) : null;
      const expected = Array.isArray(c.value) ? c.value.map(normalized) : [sv];
      const na = numeric(actual), nv = numeric(c.value);
      const da = calendarDay(actual, timeZone), dv = calendarDay(c.value, timeZone);
      const today = calendarDay(now.toISOString(), timeZone);
      let match = false;
      switch (c.operator) {
        case "equals": match = list ? expected.every(v => list.includes(v)) : present && String(actual) === String(c.value); break;
        case "not_equals": match = list ? expected.every(v => !list.includes(v)) : present && String(actual) !== String(c.value); break;
        case "contains": match = list ? expected.every(v => list.includes(v)) : present && sa.includes(sv); break;
        case "not_contains": match = list ? expected.every(v => !list.includes(v)) : present && !sa.includes(sv); break;
        case "starts_with": match = present && sa.startsWith(sv); break;
        case "ends_with": match = present && sa.endsWith(sv); break;
        case "is_empty": case "is_not_assigned": match = !present; break;
        case "is_not_empty": case "is_assigned": match = present; break;
        case "gt": match = Number.isFinite(na) && na > nv; break;
        case "gte": match = Number.isFinite(na) && na >= nv; break;
        case "lt": match = Number.isFinite(na) && na < nv; break;
        case "lte": match = Number.isFinite(na) && na <= nv; break;
        case "between": {
          const [lo, hi] = filterRange(c.value);
          const dates = c.fieldType === "date" || isDate(lo) || isDate(hi);
          const a = dates ? da : na, l = dates ? calendarDay(lo, timeZone) : numeric(lo), h = dates ? calendarDay(hi, timeZone) : numeric(hi);
          match = Number.isFinite(a) && a >= l && a <= h; break;
        }
        case "is_true": match = actual === true || sa === "true" || sa === "1"; break;
        case "is_false": match = actual === false || sa === "false" || sa === "0"; break;
        case "on": match = Number.isFinite(da) && da === dv; break;
        case "before": match = Number.isFinite(da) && da < dv; break;
        case "after": match = Number.isFinite(da) && da > dv; break;
        case "today": match = Number.isFinite(da) && da === today; break;
        case "yesterday": match = Number.isFinite(da) && da === today - 1; break;
        case "in_last_x_days": match = Number.isFinite(da) && da >= today - nv && da <= today; break;
        case "in_next_x_days": match = Number.isFinite(da) && da >= today && da <= today + nv; break;
      }
      return c.negate ? !match : match;
    });
    return group.logic === "OR" ? results.some(Boolean) : results.every(Boolean);
  };
  try { return evaluate(filters); } catch { return false; }
}
const FILTRI_EVENTO_OPERATORI: Record<string, string> = { uguale: "equals", diverso: "not_equals", contiene: "contains", vuoto: "is_empty",
  non_vuoto: "is_not_empty", maggiore: "gt", minore: "lt", maggiore_uguale: "gte", minore_uguale: "lte" };

export function matchesAutomationTriggerConfig(tcfg: Record<string, any>, payload: Record<string, any>, timeZone = "Europe/Rome"): boolean {
    if(tcfg.webhook_endpoint_id && tcfg.webhook_endpoint_id!==payload.webhook_endpoint_id)return false;
    if(tcfg.custom_field_id && tcfg.custom_field_id!==payload.custom_field_id)return false;
    if(tcfg.object_type && payload.custom_object_type && tcfg.object_type!==payload.custom_object_type)return false;
    if (automationTriggerConfigErrors(tcfg).length) return false;
    // Filtro generico sul dato dell'evento (18/12/2026): `filtri_evento` = elenco di
    // { campo, operatore, valore } letti dal contenuto dell'evento (es. esito del collaudo,
    // tipo di guasto, gradino dei giorni). Tutte le righe devono valere. Un elenco scritto male
    // non fa partire niente: meglio fermo che a caso.
    if (tcfg.filtri_evento != null) {
      if (!Array.isArray(tcfg.filtri_evento)) return false;
      for (const riga of tcfg.filtri_evento) {
        const campo = String(riga?.campo ?? "").trim();
        if (!campo) return false;
        const operatore = FILTRI_EVENTO_OPERATORI[String(riga?.operatore ?? "uguale")];
        if (!operatore) return false;
        if (!evaluateAutomationFilters({ conditions: [{ field: campo, operator: operatore, value: riga?.valore }] } as FilterGroup, { [campo]: payload?.[campo] })) return false;
      }
    }
    // Check if trigger filters match (basic evaluation).
    // Il flow-builder salva i filtri in `trigger_filters`; supportiamo anche `filters`.
    const filters = tcfg.trigger_filters ?? tcfg.filters;
    if (filters) {
      if (!evaluateAutomationFilters(filters, payload, { timeZone })) return false;
    }

    // Filtri RAPIDI del trigger (configSchema del catalogo): prima erano
    // IGNORATI → es. il template "Alert Costo > €500" scattava su OGNI costo.
    const ep = payload as Record<string, unknown>;
    const trigger = tcfg.trigger_type ?? tcfg.item_id ?? tcfg.itemId ?? tcfg.trigger_event;
    if (tcfg.tipo_cambio) {
      if (ep["piano.tipo_cambio"] !== tcfg.tipo_cambio) return false;
    }
    // Only the platform trial trigger owns this quick filter. Company deadline
    // triggers use the same config key with different event contracts.
    if (["trial_in_scadenza", "PLATFORM_TRIAL_EXPIRING"].includes(trigger) || (!trigger && tcfg.giorni_prima != null && Object.hasOwn(ep, "trial.giorni_rimasti"))) {
      const days = numeric(ep["trial.giorni_rimasti"]);
      const window = numeric(tcfg.giorni_prima ?? 3);
      if (!Number.isFinite(days) || days < 0 || days > window) return false;
    }
    if (["crediti_ai_bassi", "PLATFORM_AI_CREDITS_LOW"].includes(trigger) || tcfg.soglia_eur != null) {
      const balance = numeric(ep["crediti.saldo"]);
      if (!Number.isFinite(balance) || !(balance < numeric(tcfg.soglia_eur ?? 5))) return false;
    }
    if (["fattura_piattaforma_scaduta", "PLATFORM_INVOICE_OVERDUE"].includes(trigger) || tcfg.giorni_ritardo_min != null) {
      const days = numeric(ep["fattura.giorni_ritardo"]);
      if (!Number.isFinite(days) || days < numeric(tcfg.giorni_ritardo_min ?? 1)) return false;
    }
    // Soglia importo: chiavi payload diverse per emettitore (costo=importo,
    // ordine=total_amount, opportunità=value) — prima leggeva solo `importo`
    // e su ordine_creato/opportunita_creata il filtro spegneva il trigger.
    const sogliaRaw = tcfg.importo_minimo ?? tcfg.importo_soglia ?? tcfg.valore_minimo;
    if (sogliaRaw != null && sogliaRaw !== "") {
      const soglia = Number(sogliaRaw);
      const importo = numeric(ep?.importo ?? ep?.total_amount ?? ep?.value ?? ep?.total);
      if (!Number.isFinite(soglia) || !(Number.isFinite(importo) && importo >= soglia)) return false;
    }
    // Stato di arrivo (ordine_stato_cambiato / ticket_stato_cambiato): confronto
    // normalizzato (minuscole, spazi→underscore) su status E status_name, perché
    // le aziende hanno stati con nomi propri. Prima era IGNORATO: scattava su
    // ogni cambio stato.
    if (typeof tcfg.stato_a === "string" && tcfg.stato_a !== "") {
      const normStato = (s: unknown) => String(s ?? "").toLowerCase().trim().replace(/\s+/g, "_");
      const want = normStato(tcfg.stato_a);
      // current_status_id: il builder salva l'id della fase (i nomi le aziende
      // li cambiano, l'id resta).
      const got = [ep?.status, ep?.status_name, ep?.new_status, ep?.current_status_id].map(normStato);
      if (!got.includes(want)) return false;
    }
    // Stato di partenza (facoltativo): serve a riconoscere un ticket riaperto
    // (da «risolto» ad «aperto»). L'evento porta già lo stato precedente.
    if (typeof tcfg.stato_da === "string" && tcfg.stato_da !== "") {
      const normStato = (s: unknown) => String(s ?? "").toLowerCase().trim().replace(/\s+/g, "_");
      const from = [ep?.old_status, ep?.old_status_name].map(normStato);
      if (!from.includes(normStato(tcfg.stato_da))) return false;
    }
    // Priorità (ticket_creato / task_creato): prima ignorata.
    if (typeof tcfg.priorita_filtro === "string" && tcfg.priorita_filtro !== "") {
      const priorities: Record<string, string> = { urgente: "urgent", alta: "high", media: "medium", normale: "medium", normal: "medium", bassa: "low" };
      const normalize = (v: unknown) => priorities[String(v ?? "").toLowerCase()] ?? String(v ?? "").toLowerCase();
      if (normalize(ep["ticket.priorita"] ?? ep.priority) !== normalize(tcfg.priorita_filtro)) return false;
    }
    // Campagna (email_aperta): prima ignorata.
    if (tcfg.campagna_id && String(ep?.campaign_id ?? "") !== String(tcfg.campagna_id)) return false;
    // Form (form_compilato): prima ignorato.
    if (tcfg.form_id && String(ep?.form_id ?? "") !== String(tcfg.form_id)) return false;
    // Campo cambiato (contatto_aggiornato): richiede changed_fields nel payload
    // (emesso da fire_marketing_automation). Senza il dato non si può affermare che corrisponda.
    if (typeof tcfg.campo_filtro === "string" && tcfg.campo_filtro !== "") {
      if (!Array.isArray(ep?.changed_fields)) return false;
      if (!(ep.changed_fields as unknown[]).map(String).includes(tcfg.campo_filtro)) return false;
    }
    // Tipo appuntamento (appuntamento_creato): richiede appointment_type nel payload.
    if (typeof tcfg.tipo_filtro === "string" && tcfg.tipo_filtro !== "") {
      if (String(ep.appointment_type).toLowerCase() !== tcfg.tipo_filtro.toLowerCase()) return false;
    }
    // Calendario (trigger degli appuntamenti): la demo di un marchio non deve
    // far partire il flusso della consulenza di un altro marchio della stessa
    // azienda. calendar_id è nel payload dal 22/09/2026: un evento senza (più
    // vecchio) non passa, perché non si può dire da che calendario arrivi.
    if (typeof tcfg.calendario_id === "string" && tcfg.calendario_id !== "") {
      if (String(ep?.calendar_id ?? "") !== tcfg.calendario_id) return false;
    }
    // Più calendari (trigger degli appuntamenti), dall'11/11/2026. Un solo
    // calendario non bastava: Il Bagno Group ha sette showroom più il
    // calendario delle chiamate, e il flusso del nutrimento showroom partiva
    // per OGNI appuntamento dell'azienda — 93 iscrizioni per 3 invii — perché
    // a scegliere chi entrava erano le condizioni, dopo. Il 10/11 Giusy si è
    // fissata a mano una «call conoscitiva» sul proprio calendario e il
    // flusso showroom è partito lo stesso: le condizioni guardavano il TIPO,
    // e il tipo era «generico». Chi entra si decide qui, sul calendario.
    // Elenco vuoto = nessun filtro, come se non ci fosse.
    if (Array.isArray(tcfg.calendari_filtro) && tcfg.calendari_filtro.length > 0) {
      const ammessi = (tcfg.calendari_filtro as unknown[]).map((c) => String(c ?? "").trim()).filter(Boolean);
      // Un evento senza calendar_id (più vecchio del 22/09/2026) non passa:
      // non si può dire da che calendario arrivi.
      if (ammessi.length > 0 && !ammessi.includes(String(ep?.calendar_id ?? ""))) return false;
    }
    // Numero WhatsApp Locale (whatsapp_ricevuto): solo i messaggi arrivati a
    // quel numero. Le risposte ai promemoria arrivano al numero degli
    // appuntamenti, e lì un «non posso» va visto subito.
    if (typeof tcfg.numero_whatsapp_id === "string" && tcfg.numero_whatsapp_id !== "") {
      if (String((payload as Record<string, unknown>)?.openwa_number_id ?? "") !== tcfg.numero_whatsapp_id) return false;
    }
    // Company providers never match legacy events or each other's sessions.
    const providerEvent=String((payload as Record<string, unknown>)?.provider ?? "");
    const triggerId=String(tcfg.item_id ?? tcfg.itemId ?? tcfg.trigger_type ?? tcfg.trigger_event ?? "");
    if (["whatsapp_locale_azienda_ricevuto","company_whatsapp_locale_message_received"].includes(triggerId) && providerEvent!=="openwa") return false;
    if (["whatsapp_meta_ricevuto","company_whatsapp_meta_message_received"].includes(triggerId) && providerEvent!=="meta") return false;
    if (typeof tcfg.sessione_locale === "string" && tcfg.sessione_locale !== "" && String(ep?.session_id ?? "") !== tcfg.sessione_locale) return false;
    // Pipeline (trigger delle opportunità): era solo nell'interfaccia.
    if (typeof tcfg.pipeline_id === "string" && tcfg.pipeline_id !== "") {
      if (String(ep.pipeline_id ?? "") !== tcfg.pipeline_id) return false;
    }
    // Fonte (contatto_creato → payload.source; candidato_creato → payload.fonte)
    if (typeof tcfg.fonte_filtro === "string" && tcfg.fonte_filtro !== "") {
      const epf = payload as Record<string, unknown>;
      const src = String(epf?.source ?? epf?.fonte ?? "").toLowerCase();
      if (!src.includes(tcfg.fonte_filtro.toLowerCase())) return false;
    }
    // Ruolo del candidato (candidato_creato / candidato_assunto): "contiene".
    if (typeof tcfg.ruolo_filtro === "string" && tcfg.ruolo_filtro !== "") {
      const ruolo = String((payload as Record<string, unknown>)?.ruolo ?? "").toLowerCase();
      if (!ruolo.includes(tcfg.ruolo_filtro.toLowerCase())) return false;
    }
    // Fase di arrivo (candidato_fase_cambiata): confronto normalizzato sul nome.
    if (typeof tcfg.fase_a === "string" && tcfg.fase_a !== "") {
      const norm = (s: unknown) => String(s ?? "").toLowerCase().trim();
      if (norm((payload as Record<string, unknown>)?.fase_nome) !== norm(tcfg.fase_a)) return false;
    }
    // Tipo richiesta (ferie_richiesta: ferie/permesso/malattia).
    if (typeof tcfg.tipo_richiesta_filtro === "string" && tcfg.tipo_richiesta_filtro !== "") {
      if (String((payload as Record<string, unknown>)?.tipo ?? "").toLowerCase() !== tcfg.tipo_richiesta_filtro.toLowerCase()) return false;
    }
    // Tipo colloquio (colloquio_fissato).
    if (typeof tcfg.tipo_colloquio_filtro === "string" && tcfg.tipo_colloquio_filtro !== "") {
      if (String((payload as Record<string, unknown>)?.tipo ?? "").toLowerCase() !== tcfg.tipo_colloquio_filtro.toLowerCase()) return false;
    }
    // Stage da/a (opportunita_stage_cambiato)
    if (tcfg.stage_a && String((payload as Record<string, unknown>)?.stage_id ?? "") !== String(tcfg.stage_a)) return false;
    if (tcfg.stage_da && String((payload as Record<string, unknown>)?.old_stage_id ?? "") !== String(tcfg.stage_da)) return false;
    // Pagina/moduli Facebook (campagna_facebook_lead → page_id / form_ids,
    // stile GHL): il payload dell'evento porta page_id e form_id dal
    // processore lead (meta-process-leads).
    // 16/11/2026: il lead del RECUPERO (Graph /leads) non porta il page_id — la
    // chiamata non lo restituisce per singolo lead — quindi arriva a null. In quel
    // caso il filtro pagina non si può applicare e ci si affida al form_id, che
    // identifica già una sola pagina. Prima il confronto page_id ("" ≠ id) scartava
    // tutti i lead recuperati, e le automazioni «Lead Facebook» non partivano per
    // una pagina rientrata solo dallo storico (Edilizia in Cloud, 16/11).
    const evPageId = String((payload as Record<string, unknown>)?.page_id ?? "");
    const haForm = Array.isArray(tcfg.form_ids) && tcfg.form_ids.length > 0;
    if (tcfg.page_id && evPageId && evPageId !== String(tcfg.page_id)) return false;
    // Se il trigger filtra per pagina ma non per moduli, e il lead non ha page_id,
    // non è attribuibile: resta fuori (nessun allentamento del filtro).
    if (tcfg.page_id && !evPageId && !haForm) return false;
    if (haForm) {
      const evFormId = String((payload as Record<string, unknown>)?.form_id ?? "");
      if (!tcfg.form_ids.map(String).includes(evFormId)) return false;
    }
    // Tipo documento HR (documento_hr_in_scadenza → categoria_documento)
    if (tcfg.categoria_documento && tcfg.categoria_documento !== "tutte"
        && String((payload as Record<string, unknown>)?.categoria ?? "") !== String(tcfg.categoria_documento)) return false;
  return true;
}

/** Shared quick-filter validation: the editor and execution must agree. */
export function automationTriggerConfigErrors(config: Record<string, any>): string[] {
  const errors: string[] = [];
  const trigger = config.trigger_type ?? config.item_id ?? config.itemId ?? config.trigger_event;
  if(["webhook_in","webhook_received"].includes(trigger)&&!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(String(config.webhook_endpoint_id??"")))errors.push("Scegli un ingresso webhook valido per il flusso.");
  const number = (key: string, min: number, max: number, integer = true) => {
    if (config[key] == null || config[key] === "") return;
    const value = numeric(config[key]);
    if (!Number.isFinite(value) || (integer && !Number.isInteger(value)) || value < min || value > max) errors.push(`${key}: inserisci ${integer ? "un intero" : "un numero"} tra ${min} e ${max}.`);
  };
  if (["trial_in_scadenza", "PLATFORM_TRIAL_EXPIRING"].includes(trigger)) number("giorni_prima", 1, 30);
  number("soglia_eur", 0, Number.MAX_SAFE_INTEGER, false);
  number("giorni_ritardo_min", 1, 90);
  if (config.tipo_cambio && !["upgrade", "downgrade"].includes(config.tipo_cambio)) errors.push("Scegli upgrade, downgrade oppure qualsiasi cambio piano.");
  return errors;
}
