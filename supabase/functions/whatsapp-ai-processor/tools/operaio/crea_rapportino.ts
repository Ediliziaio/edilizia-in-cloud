// MP02 — Tool operaio: crea o aggiorna rapportino giornaliero.
// Schema DB reale: campo_rapportini usa user_id (non employee_id) + order_id
// (non cantiere_id) + data_lavoro (non data). Attività → descrizione_lavori (TEXT).

import type { ToolCtx, ToolResult, ToolDef } from "../shared/types.ts";
import { errResult, okResult } from "../shared/types.ts";
import { resolveCantiere } from "../shared/resolve_cantiere.ts";
import { requireSiteAccess } from "../shared/siteAccess.ts";
import { rapportinoContentIssue, workHoursIssue } from "../../../_shared/operationalDraftValidation.ts";
import { rapportiniWhatsAppDelDipendente } from "../shared/cantieriAperti.ts";
import { giornoConsentito, giornoRapportinoWhatsapp, verificaContestoRapportino, type OrePersona } from "./rapportinoSquadra.ts";
import { oggiARoma } from "../shared/cantieriAperti.ts";
import { giornalieroVerificato, limiteRapportiGiorno } from "../../../_shared/rapportoGiornaliero.ts";
import { leggiModuloWhatsapp, valoriDaRisposte } from "../shared/moduloDelCantiere.ts";
import { saveVerifiedWhatsappReport } from "../../../_shared/authorizationWorkReports.ts";
import { componiValori, leggiValori, mancanti, valoriInBozza } from "../../../_shared/moduliCantiere.ts";

export const creaRapportinoDef: Omit<ToolDef, "handler"> = {
  name: "crea_rapportino",
  description:
    "Registra il rapportino giornaliero dell'operaio per un cantiere e lo INVIA all'ufficio, come dall'app Campo. " +
    "Un solo rapportino per persona, cantiere e giorno. Chiama SOLO quando l'operaio " +
    "ha dato le ore proprie, le ore distinte per persona o almeno 1 attività. Se non hai order_id, " +
    "passa cantiere_hint con il nome parziale. Se la commessa e' nota, chiama prima campi_rapportino: " +
    "se l'azienda chiede altre informazioni, chiedile all'operaio e passale in campi_extra. " +
    "Se un campo obbligatorio dell'azienda manca, lo strumento NON invia: risponde con l'errore campi_obbligatori_mancanti " +
    "e dice cosa chiedere. Chiedilo e richiama lo strumento (o metti la chiave in campi_extra_non_risposti se l'operaio non sa rispondere).",
  parameters: {
    type: "object",
    properties: {
      order_id: { type: "string", description: "UUID cantiere (orders.id). Opzionale se c'è cantiere_hint." },
      cantiere_hint: { type: "string", description: "Nome parziale cantiere (es: 'Rossi', 'Via Verdi')." },
      data_lavoro: { type: "string", description: "YYYY-MM-DD, oggi o ieri rispetto al messaggio." },
      persone: {
        type: "array", maxItems: 30, description: "Per la squadra: ore individuali e nome come detto, anche solo il nome o 'io'. Il gestionale chiede quale persona se il nome è ambiguo. Non compilare ore_lavorate se usi persone.",
        items: { type: "object", properties: { nome: { type: "string" }, ore: { type: "number", minimum: 0, maximum: 24 } },
          required: ["nome", "ore"], additionalProperties: false },
      },
      ore_lavorate: { type: "number", minimum: 0, maximum: 14 },
      ore_straordinario: { type: "number", minimum: 0, maximum: 8 },
      attivita: {
        type: "array",
        items: { type: "string" },
        description: "Lista attività svolte — concatenate in descrizione_lavori.",
      },
      materiali_usati: {
        type: "array",
        items: {
          type: "object",
          properties: {
            descrizione: { type: "string" },
            quantita: { type: "number" },
            unita_misura: { type: "string" },
          },
          required: ["descrizione"],
        },
      },
      meteo: {
        type: "string",
        enum: ["soleggiato", "nuvoloso", "pioggia", "neve", "vento", "non_specificato"],
      },
      campi_extra: {
        type: "array", maxItems: 30,
        description: "Le risposte ai campi che l'azienda chiede su questa commessa, come li ha elencati campi_rapportino. " +
          "Usa la chiave esatta che ti ha dato quel tool. Quello che l'operaio non sa si lascia fuori: lo completa l'ufficio.",
        items: {
          type: "object",
          properties: { chiave: { type: "string" }, valore: { type: "string" } },
          required: ["chiave", "valore"], additionalProperties: false,
        },
      },
      note: { type: "string" },
      campi_extra_non_risposti: {
        type: "array", items: { type: "string" }, maxItems: 30,
        description: "Chiavi degli obbligatori di campi_rapportino che hai CHIESTO all'operaio ma lui non ha saputo o voluto rispondere. " +
          "Solo per quelli: lo strumento manda comunque il rapportino e lo segnala all'ufficio. Un campo mai chiesto va chiesto, non messo qui.",
      },
    },
    additionalProperties: false,
  },
  requires_grants: ["rapportino.write"],
  requires_confirmation: true,
};

interface Args {
  order_id?: string;
  cantiere_hint?: string;
  data_lavoro?: string;
  persone?: OrePersona[];
  ore_lavorate?: number;
  ore_straordinario?: number;
  attivita?: string[];
  materiali_usati?: Array<{ descrizione: string; quantita?: number; unita_misura?: string }>;
  meteo?: string;
  note?: string;
  campi_extra?: Array<{ chiave?: string; valore?: unknown }>;
  campi_extra_non_risposti?: string[];
}

export async function creaRapportino(
  ctx: ToolCtx,
  args: Args,
  stato: "inviato" | "bozza" = "inviato",
): Promise<ToolResult<{ id: string; is_new: boolean; cantiere_nome: string }>> {
  // Anche chi non ha l'account nell'app (18/10/2026): è in anagrafica dipendenti
  // e il rapportino va a suo nome, con lui nelle presenze come la squadra nell'app.
  if (!ctx.user_id && !ctx.employee_id) {
    return errResult(
      "no_identity",
      "Non riesco a identificarti. Chiedi all'ufficio di controllare il tuo numero in anagrafica.",
    );
  }
  const issue = rapportinoContentIssue(args) ?? workHoursIssue(args.ore_lavorate, args.ore_straordinario, 14);
  if (issue) return errResult("invalid_rapportino", issue);
  if (args.meteo != null && !["soleggiato", "nuvoloso", "pioggia", "neve", "vento", "non_specificato"].includes(args.meteo)) return errResult("invalid_meteo", "Meteo non valido.");

  if (args.persone?.length && (args.ore_lavorate != null || args.ore_straordinario != null)) {
    return errResult("ore_duplicate", "Indica le ore per persona oppure le tue ore personali.");
  }
  if (!args.ore_lavorate && !args.persone?.length && (!args.attivita || args.attivita.length === 0)) {
    return errResult(
      "insufficient_data",
      "Dimmi almeno le ore lavorate oppure almeno un'attività svolta.",
    );
  }

  let orderId = args.order_id;
  let cantiereNome = "";

  if (!orderId) {
    const resolved = await resolveCantiere(ctx, args.cantiere_hint);
    if (!resolved.cantiere_id) {
      return errResult(
        "cantiere_ambiguous",
        resolved.ask_user ?? "A quale cantiere ti riferisci?",
      );
    }
    orderId = resolved.cantiere_id;
    cantiereNome = resolved.cantiere_nome ?? "";
  }

  // Verifica cantiere
  try { if (!ctx.user_id) await requireSiteAccess(ctx, orderId); }
  catch { return errResult("cantiere_access_unavailable", "Non posso verificare l’accesso al cantiere. Nessun rapportino salvato."); }
  const { data: cantiere, error: siteError } = await ctx.supabase
    .from("orders")
    .select("id, description, order_code, company_id")
    .eq("id", orderId)
    .eq("company_id", ctx.company_id)
    .maybeSingle();

  if (siteError || !cantiere) {
    return errResult(
      "cantiere_not_found",
      "Questo cantiere non risulta nella tua azienda. Scrivi \"cantieri oggi\" per la lista.",
    );
  }

  cantiereNome = cantiere.description || cantiere.order_code || cantiereNome || "cantiere";
  const oggi = oggiARoma();
  let dataLavoro: string;
  let contesto: Awaited<ReturnType<typeof verificaContestoRapportino>>;
  try {
    const istante = ctx.sentAt ? new Date(ctx.sentAt) : new Date();
    dataLavoro = giornoRapportinoWhatsapp(args.data_lavoro, istante, /^ieri\b/i.test(ctx.transcript ?? ""));
    contesto = await verificaContestoRapportino(ctx, orderId, dataLavoro, args.persone);
  } catch (e) {
    return errResult("rapportino_contesto_non_valido", e instanceof Error ? e.message : "Dati del rapportino da verificare.");
  }
  if (!giornoConsentito(dataLavoro, contesto.giorniIndietro)) {
    return errResult("data_non_ammessa", "La data non rientra nel periodo consentito dall’azienda. Indica il giorno giusto oppure chiedi all’ufficio.");
  }
  if (contesto.soloOre && (args.attivita?.length || args.materiali_usati?.length || args.note || args.meteo)) {
    return errResult("solo_ore_personali", "Per questa commessa puoi inviare le tue ore personali. Il resto lo registra il responsabile.");
  }
  // «non_specificato» non è un valore ammesso dalla colonna meteo.
  const meteo = args.meteo && args.meteo !== "non_specificato" ? args.meteo : null;

  const descriptionFromAttivita = args.attivita?.length
    ? args.attivita.join(". ")
    : null;

  // Senza account: il nome per le presenze e per l'ufficio.
  let nomeDipendente: string | null = null;
  if (!ctx.user_id) {
    const { data: dip } = await ctx.supabase.from("employees").select("first_name, last_name")
      .eq("company_id", ctx.company_id).eq("id", ctx.employee_id).maybeSingle();
    nomeDipendente = [dip?.first_name, dip?.last_name].filter(Boolean).join(" ") || null;
  }

  // Quello che l'azienda chiede su questa commessa oltre a ore e lavori. Se l'operaio
  // non l'ha detto, il rapportino parte lo stesso: i campi mancanti li vede l'ufficio
  // sulla scheda di approvazione, e un vocale non si butta via per un campo vuoto.
  const modulo = await leggiModuloWhatsapp(ctx, orderId, contesto, args).catch((): null => null);
  if (!modulo) return errResult("modulo_non_disponibile", "Non posso verificare il modulo della commessa. Nessuna modifica salvata. Riprova.");
  if (modulo.problema) return errResult("modulo_incompatibile", modulo.problema);
  const campiModulo = modulo.campi;
  const risposteModulo = valoriDaRisposte(campiModulo, args.campi_extra);

  // Cerca esistente: nello stesso giorno può esserci anche il collaudo col
  // cliente, che non va toccato da qui. Si lavora solo sul giornaliero.
  const colonne = "id, stato, annullato_at, updated_at, ore_lavorate, descrizione_lavori, materiali_usati, note, ore_straordinario, lavoro_completato, firma_cliente_url, presenze, whatsapp_message_id, campi_extra";
  const nonVerificabile = errResult("rapportino_lookup_failed", "Non posso verificare il rapportino esistente. Nessun nuovo rapportino creato: verifica prima di riprovare.");
  let existing: Record<string, unknown> | null = null;
  if (ctx.user_id) {
    const { data, error: readError } = await ctx.supabase
      .from("campo_rapportini")
      .select(colonne)
      .eq("company_id", ctx.company_id)
      .eq("user_id", ctx.user_id)
      .eq("order_id", orderId)
      .eq("data_lavoro", dataLavoro)
      .limit(limiteRapportiGiorno);
    if (readError) return nonVerificabile;
    const scelta = giornalieroVerificato(data as Array<Record<string, unknown>> | null);
    if (scelta === undefined) return nonVerificabile;
    existing = scelta;
  } else {
    let suoi;
    try { suoi = (await rapportiniWhatsAppDelDipendente(ctx, dataLavoro)).filter((r) => r.order_id === orderId && r.data_lavoro === dataLavoro); }
    catch { return nonVerificabile; }
    if (suoi.length > 0) {
      const { data, error: readError } = await ctx.supabase.from("campo_rapportini").select(colonne)
        .eq("company_id", ctx.company_id).eq("order_id", orderId).eq("data_lavoro", dataLavoro).is("user_id", null).in("id", suoi.map((r) => r.id)).limit(limiteRapportiGiorno);
      if (readError) return nonVerificabile;
      const scelta = giornalieroVerificato(data as Array<Record<string, unknown>> | null);
      if (scelta === undefined) return nonVerificabile;
      existing = scelta;
    }
  }

  // Il bot dovrebbe chiamare campi_rapportino prima e passare le risposte qui:
  // ma non lo fa sempre (provato dal vivo il 10/12/2026, un campo obbligatorio
  // «metri quadri lavorati oggi» rimasto vuoto senza che nessuno lo chiedesse).
  // Non basta scriverlo nelle istruzioni: lo strumento stesso blocca l'invio se
  // manca un obbligatorio, così il bot È COSTRETTO a chiederlo, come già succede
  // per chiedi_conferma. Il rapportino non parte più incompleto in silenzio.
  let noteCampiSaltati: string | null = null;
  if (campiModulo.length) {
    const chiaviSaltate = new Set(args.campi_extra_non_risposti ?? []);
    const valoriUniti = { ...valoriInBozza(existing ? leggiValori(existing.campi_extra) : []), ...risposteModulo };
    const daControllare = campiModulo.filter((c) => !chiaviSaltate.has(c.chiave));
    const campiMancanti = mancanti(daControllare, valoriUniti);
    if (campiMancanti.length) {
      // user_message qui arriva all'operaio quasi parola per parola (come gli altri
      // errResult di questo file): deve essere una domanda vera, non un'istruzione
      // per il modello. Il codice campi_obbligatori_mancanti porta il resto.
      return errResult(
        "campi_obbligatori_mancanti",
        `${campiMancanti.join(", ")}?`,
      );
    }
    const saltatiConEtichetta = campiModulo.filter((c) => chiaviSaltate.has(c.chiave)).map((c) => c.etichetta);
    if (saltatiConEtichetta.length) noteCampiSaltati = `Campo non risposto dall'operaio, da completare: ${saltatiConEtichetta.join(", ")}.`;
  }

  const oreTotali = (ordinarie: unknown, straordinario: unknown) => Number(ordinarie ?? 0) + Number(straordinario ?? 0);
  const presenze = (ordinarie: unknown, straordinario: unknown) => ctx.user_id ? contesto.presenze
    : [{ employee_id: ctx.employee_id, nome: nomeDipendente ?? "Operaio", ore: oreTotali(ordinarie, straordinario) }];

  if (existing) {
    const stessoVocale = !!ctx.sourceMessageId && existing.whatsapp_message_id === ctx.sourceMessageId;
    if (stato === "bozza") {
      if (stessoVocale && existing.stato === "bozza") return okResult({ id: String(existing.id), is_new: false, cantiere_nome: cantiereNome });
      return errResult("rapportino_esistente", "Esiste già un rapportino per questa commessa e data. Controlla i dati prima di aggiornare.");
    }
    // Inviato o approvato: lo corregge l'ufficio. Una bozza dell'app o un
    // rapportino respinto si completano e si (ri)mandano, come dall'app.
    if (existing.stato !== "bozza" && existing.stato !== "rifiutato") {
      return errResult("rapportino_locked", `Il rapportino ${dataLavoro === oggi ? "di oggi" : `del ${dataLavoro.split("-").reverse().join("/")}`} per ${cantiereNome} è già all'ufficio. Per correggerlo scrivi all'ufficio: non lo modifico.`);
    }
    let presenzeCorrette: Record<string, unknown>[] | undefined;
    if (stessoVocale && ctx.rapportinoOrePrima) {
      // Non riaggiungere lavori o materiali del vocale già salvato. Applica le
      // ore approvate solo se la squadra nella bozza coincide ancora con la prima anteprima.
      const presenti = Array.isArray(existing.presenze) ? existing.presenze as Record<string, unknown>[] : [];
      const nuove = contesto.presenze ?? [];
      const orePerPersona = new Map(nuove.map((p, i) => [p.employee_id, { prima: ctx.rapportinoOrePrima![i], dopo: p.ore }]));
      if (existing.stato !== "bozza" || nuove.length !== ctx.rapportinoOrePrima.length || presenti.length !== nuove.length ||
        new Set(presenti.map(p => p?.employee_id)).size !== presenti.length ||
        presenti.some(p => typeof p?.employee_id !== "string" || orePerPersona.get(p.employee_id)?.prima !== p.ore)) {
        return errResult("rapportino_ore_cambiate", "Le ore della bozza sono cambiate nel gestionale. Rivedi il rapportino in Campo prima di inviarlo.");
      }
      presenzeCorrette = presenti.map(p => ({ ...p, ore: orePerPersona.get(p.employee_id as string)!.dopo }));
    }
    if (existing.materiali_usati != null && !Array.isArray(existing.materiali_usati)) return errResult("invalid_existing_materials", "Elenco materiali esistente da verificare nell’app.");
    const ore = contesto.presenze ? 0 : args.ore_lavorate ?? existing.ore_lavorate;
    const straordinario = contesto.presenze ? 0 : args.ore_straordinario ?? existing.ore_straordinario;
    const mergedHoursIssue = workHoursIssue(ore as number | undefined, straordinario as number | undefined, 14);
    if (mergedHoursIssue) return errResult("invalid_rapportino", mergedHoursIssue);
    const mergedDescrizione = [existing.descrizione_lavori, descriptionFromAttivita]
      .filter(Boolean).join(". ");
    const mergedMateriali = [
      ...((existing.materiali_usati as unknown as Array<Record<string, unknown>>) ?? []),
      ...(args.materiali_usati ?? []),
    ];
    const noteConCampiSaltati = [args.note ?? null, noteCampiSaltati].filter(Boolean).join("\n") || null;
    const mergedNote = existing.note && noteConCampiSaltati
      ? `${existing.note}\n${noteConCampiSaltati}`
      : (existing.note ?? noteConCampiSaltati ?? null);

    let pres = presenze(ore, straordinario);
    if (contesto.presenze && Array.isArray(existing.presenze)) {
      const nuove = contesto.presenze;
      pres = [...existing.presenze.filter(p => !nuove.some(n => n.employee_id === p?.employee_id)), ...nuove];
    }
    if (contesto.presenze && (!Array.isArray(existing.presenze) || !existing.presenze.length) &&
        oreTotali(existing.ore_lavorate, existing.ore_straordinario) > 0 &&
        !contesto.presenze.some(p => p.employee_id === ctx.employee_id)) {
      return errResult("ore_autore_da_verificare", "Il rapportino aveva già le tue ore personali. Includile esplicitamente per passare alla squadra.");
    }
    const updateFields = {
        ...(!stessoVocale ? {
          ore_lavorate: ore,
          ore_straordinario: straordinario,
          descrizione_lavori: mergedDescrizione || existing.descrizione_lavori,
          materiali_usati: mergedMateriali,
          ...(meteo ? { meteo } : {}),
          ...(pres ? { presenze: pres } : {}),
          note: mergedNote,
          ...(campiModulo.length
            ? { campi_extra: componiValori(campiModulo, risposteModulo, leggiValori(existing.campi_extra)) }
            : {}),
        } : {}),
        ...(presenzeCorrette ? { presenze: presenzeCorrette } : {}),
        source: "whatsapp",
        ...(ctx.sourceMessageId ? { whatsapp_message_id: ctx.sourceMessageId } : {}),
        stato: "inviato",
        motivo_rifiuto: null as string | null,
        updated_at: new Date().toISOString(),
      };
    let update = ctx.supabase.from("campo_rapportini").update(updateFields)
      .is("annullato_at", null).eq("id", existing.id as string)
      .eq("company_id", ctx.company_id).eq("order_id", orderId).eq("stato", existing.stato as string);
    update = ctx.user_id ? update.eq("user_id", ctx.user_id) : update.is("user_id", null);
    update = existing.updated_at == null ? update.is("updated_at", null) : update.eq("updated_at", existing.updated_at as string);
    const { data: updated, error } = ctx.user_id
      ? await saveVerifiedWhatsappReport(ctx.supabase, ctx.company_id, ctx.user_id, orderId, String(existing.id), typeof existing.updated_at === "string" ? existing.updated_at : null, updateFields)
      : await update.select("id").maybeSingle();

    if (error || !updated?.id) return errResult("rapportino_update_unconfirmed", "Invio non confermato: il rapportino potrebbe essere cambiato. Verifica nell’app prima di riprovare.");

    return okResult(
      { id: updated.id, is_new: false, cantiere_nome: cantiereNome },
      `✅ Rapportino inviato all'ufficio per ${cantiereNome}: lo approva l'ufficio.` +
        (mergedMateriali.length > 0 ? " I materiali sono solo annotati: nessuno scarico di magazzino." : ""),
    );
  }

  // INSERT nuovo
  const pres = presenze(args.ore_lavorate, args.ore_straordinario);
  const insertFields = {
      data_lavoro: dataLavoro,
      ore_lavorate: args.ore_lavorate ?? null,
      ore_straordinario: args.ore_straordinario ?? null,
      descrizione_lavori: descriptionFromAttivita,
      materiali_usati: args.materiali_usati ?? [],
      meteo,
      note: [ctx.user_id ? null : `Mandato su WhatsApp da ${nomeDipendente ?? "un operaio senza account"}`, args.note ?? null, noteCampiSaltati].filter(Boolean).join("\n") || null,
      source: "whatsapp",
      ...(ctx.sourceMessageId ? { whatsapp_message_id: ctx.sourceMessageId } : {}),
      // La colonna ammette solo employee / subcontractor: con «operaio»
      // (com'era fino al 25/09/2026) ogni rapportino nuovo da WhatsApp falliva.
      ...(campiModulo.length ? { campi_extra: componiValori(campiModulo, risposteModulo) } : {}),
      role_type: "employee",
      // Come dall'app Campo: dopo il Sì dell'operaio il rapportino è all'ufficio.
      stato,
      ...(pres ? { presenze: pres } : {}),
    };
  const { data: inserted, error } = ctx.user_id
    ? await saveVerifiedWhatsappReport(ctx.supabase, ctx.company_id, ctx.user_id, orderId, null, null, insertFields)
    : await ctx.supabase.from("campo_rapportini").insert({ ...insertFields, company_id: ctx.company_id, user_id: ctx.user_id, order_id: orderId }).select("id").single();

  if (error || !inserted?.id) return errResult("rapportino_insert_unconfirmed", "Salvataggio non confermato. Verifica nell’app prima di riprovare.");

  // L'inserimento è già confermato. Un problema di contesto non deve
  // indurre il mittente a ripetere la scrittura del documento.
  let contestoSalvato = true;
  if (ctx.sessionId) {
    try {
      const sessione = await ctx.supabase.from("whatsapp_sessions")
        .update({ current_cantiere_id: orderId, last_activity_at: new Date().toISOString() })
        .eq("id", ctx.sessionId).eq("company_id", ctx.company_id).eq("wa_number_id", ctx.waNumberId)
        .select("id").maybeSingle();
      contestoSalvato = !sessione.error && sessione.data?.id === ctx.sessionId;
    } catch {
      contestoSalvato = false;
    }
  }

  const totaleSquadra = contesto.presenze?.reduce((totale, p) => totale + p.ore, 0);
  const conMateriali = Array.isArray(args.materiali_usati) && args.materiali_usati.length > 0;
  return okResult(
    { id: inserted.id, is_new: true, cantiere_nome: cantiereNome },
    (stato === "bozza" ? `Bozza del rapportino salvata per ${cantiereNome}.` : `✅ Rapportino inviato all'ufficio per ${cantiereNome}: lo approva l'ufficio.`) +
      (totaleSquadra !== undefined ? ` ${totaleSquadra.toLocaleString("it-IT")} ore totali per ${contesto.presenze!.length} persone.` : "") +
      (contestoSalvato ? "" : " Nel prossimo messaggio indica di nuovo il cantiere.") +
      (conMateriali ? " I materiali sono solo annotati: nessuno scarico di magazzino." : ""),
  );
}
