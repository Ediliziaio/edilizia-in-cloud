// MP02 — Aggiunge attività/materiali a un rapportino ESISTENTE del giorno.
// Se non esiste, errore con invito a usare crea_rapportino.

import type { ToolCtx, ToolResult, ToolDef } from "../shared/types.ts";
import { errResult, okResult } from "../shared/types.ts";
import { rigaMateriale } from "../shared/quantitaMateriale.ts";
import { resolveCantiere } from "../shared/resolve_cantiere.ts";
import { giornoConsentito, giornoRapportinoWhatsapp, verificaContestoRapportino } from "./rapportinoSquadra.ts";
import { rapportiniDelGiorno } from "../shared/cantieriAperti.ts";
import { requireSiteAccess } from "../shared/siteAccess.ts";
import { rapportinoContentIssue } from "../../../_shared/operationalDraftValidation.ts";
import { giornalieroVerificato, limiteRapportiGiorno } from "../../../_shared/rapportoGiornaliero.ts";
import { leggiModuloWhatsapp, valoriDaRisposte } from "../shared/moduloDelCantiere.ts";
import { saveVerifiedWhatsappReport } from "../../../_shared/authorizationWorkReports.ts";
import { componiValori, leggiValori, mancanti, valoriInBozza } from "../../../_shared/moduliCantiere.ts";

export const aggiungiAttivitaRapportinoDef: Omit<ToolDef, "handler"> = {
  name: "aggiungi_attivita_rapportino",
  description:
    "Aggiunge attività e/o materiali a un rapportino ESISTENTE (stesso giorno, stesso cantiere, stesso operaio). " +
    "Se non esiste, restituisce errore invitando l'operaio a usare crea_rapportino. " +
    "Se la commessa ha campi obbligatori (campi_rapportino) non ancora compilati, lo strumento NON scrive: risponde con " +
    "l'errore campi_obbligatori_mancanti e dice cosa chiedere. Chiedilo e richiama lo strumento (o metti la chiave in " +
    "campi_extra_non_risposti se l'operaio non sa rispondere).",
  parameters: {
    type: "object",
    properties: {
      order_id: { type: "string" },
      cantiere_hint: { type: "string" },
      data_lavoro: { type: "string", description: "YYYY-MM-DD, default oggi" },
      attivita: { type: "array", items: { type: "string" } },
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
      note: { type: "string" },
      ore_in_piu: { type: "number", description: "Ore in più dette dalla persona per lo stesso cantiere e giorno. Non cambiano le ore del rapportino: le registra l'ufficio, che le trova nella nota." },
      campi_extra: {
        type: "array", maxItems: 30,
        description: "Le risposte ai campi che l'azienda chiede su questa commessa, come li ha elencati campi_rapportino. " +
          "Usa la chiave esatta che ti ha dato quel tool.",
        items: {
          type: "object",
          properties: { chiave: { type: "string" }, valore: { type: "string" } },
          required: ["chiave", "valore"], additionalProperties: false,
        },
      },
      campi_extra_non_risposti: {
        type: "array", items: { type: "string" }, maxItems: 30,
        description: "Chiavi degli obbligatori di campi_rapportino che hai CHIESTO all'operaio ma lui non ha saputo o voluto rispondere. " +
          "Solo per quelli: lo strumento aggiorna comunque il rapportino e lo segnala all'ufficio. Un campo mai chiesto va chiesto, non messo qui.",
      },
    },
    additionalProperties: false,
  },
  requires_grants: ["rapportino.write"],
  requires_confirmation: true,
};

interface Args {
  versione_rapportino?: { id: string; updated_at: string | null };
  order_id?: string;
  cantiere_hint?: string;
  data_lavoro?: string;
  attivita?: string[];
  materiali_usati?: Array<{ descrizione: string; quantita?: number; unita_misura?: string }>;
  note?: string;
  ore_in_piu?: number;
  campi_extra?: Array<{ chiave?: string; valore?: unknown }>;
  campi_extra_non_risposti?: string[];
}

interface RigaEsistente {
  id: string;
  stato: string;
  annullato_at: string | null;
  updated_at: string | null;
  descrizione_lavori: string | null;
  materiali_usati: unknown;
  note: string | null;
  lavoro_completato: boolean | null;
  firma_cliente_url: string | null;
  campi_extra: unknown;
}

export async function aggiungiAttivitaRapportino(
  ctx: ToolCtx,
  args: Args,
): Promise<ToolResult<{ id: string }>> {
  if (!ctx.user_id && !ctx.employee_id) {
    return errResult("no_user_id", "Non riesco a identificarti.");
  }
  const issue = rapportinoContentIssue(args);
  if (issue) return errResult("invalid_rapportino", issue);

  if (
    (!args.attivita || args.attivita.length === 0) &&
    (!args.materiali_usati || args.materiali_usati.length === 0) &&
    !args.note && !(typeof args.ore_in_piu === "number" && args.ore_in_piu > 0) &&
    (!args.campi_extra || args.campi_extra.length === 0)
  ) {
    return errResult(
      "insufficient_data",
      "Cosa vuoi aggiungere? Attività, materiali o una nota?",
    );
  }

  let orderId = args.order_id;
  if (!orderId) {
    const resolved = await resolveCantiere(ctx, args.cantiere_hint);
    if (!resolved.cantiere_id) {
      return errResult("cantiere_ambiguous", resolved.ask_user ?? "Quale cantiere?");
    }
    orderId = resolved.cantiere_id;
  }

  try { await requireSiteAccess(ctx, orderId); }
  catch { return errResult("cantiere_access_unavailable", "Non posso verificare l’accesso al cantiere. Nessuna modifica salvata."); }

  let contesto: Awaited<ReturnType<typeof verificaContestoRapportino>>;
  let dataLavoro: string;
  try {
    dataLavoro = giornoRapportinoWhatsapp(args.data_lavoro, ctx.sentAt ? new Date(ctx.sentAt) : new Date(), /^ieri\b/i.test(ctx.transcript ?? ""));
    contesto = await verificaContestoRapportino(ctx, orderId, dataLavoro);
    if (!giornoConsentito(dataLavoro, contesto.giorniIndietro)) {
      return errResult("data_non_ammessa", "La data è fuori dal periodo consentito. Chiedi la rettifica all’ufficio.");
    }
    if (contesto.soloOre) return errResult("solo_ore_personali", "Puoi registrare solo le tue ore. Per le aggiunte rivolgiti al responsabile.");
  } catch (e) {
    return errResult("rapportino_contesto_non_valido", e instanceof Error ? e.message : "Non posso verificare le regole del rapportino.");
  }

  // Il collaudo col cliente dello stesso giorno non si tocca da qui: solo il giornaliero.
  let righeGiorno: RigaEsistente[];
  try {
    righeGiorno = await rapportiniDelGiorno<RigaEsistente>(ctx, dataLavoro,
      "id, stato, annullato_at, updated_at, descrizione_lavori, materiali_usati, note, lavoro_completato, firma_cliente_url, campi_extra",
      orderId, limiteRapportiGiorno);
  } catch {
    return errResult("rapportino_lookup_failed", "Lettura rapportino non disponibile. Nessuna modifica salvata.");
  }
  const existing = giornalieroVerificato(righeGiorno);

  if (existing === undefined) return errResult("rapportino_lookup_failed", ctx.user_id
    ? "Rapportino annullato o non univoco. Controlla in Campo prima di riprovare."
    : "Rapportino annullato o non univoco. Scrivi all’ufficio cosa aggiungere.");
  if (!existing) {
    return errResult(
      "rapportino_not_found",
      `Non c’è un rapportino del ${dataLavoro.split("-").reverse().join("/")} su questo cantiere: dimmi quante ore hai fatto e lo preparo con questo materiale.`,
    );
  }
  const versione = args.versione_rapportino;
  if (versione && (versione.id !== existing.id || versione.updated_at !== (existing.updated_at ?? null))) {
    return errResult("rapportino_cambiato", "Il rapportino è cambiato dopo il riepilogo. Verifica le aggiunte in Campo prima di riprovare.");
  }
  // Un rapportino inviato e non ancora approvato riceve le aggiunte (07/12/2026, «il rapportino segni tutto
  // quello che uno chiede»), con una nota che l'ufficio vede; uno approvato o respinto no.
  const dopoInvio = existing.stato === "inviato";
  if (existing.stato !== "bozza" && !dopoInvio) {
    return errResult("rapportino_locked", existing.stato === "approvato"
      ? "Il rapportino di quel giorno è già approvato dall’ufficio: non lo modifico. Scrivi all’ufficio cosa aggiungere."
      : ctx.user_id ? "Il rapportino di quel giorno è stato respinto: correggilo e rimandalo dall’app."
        : "Il rapportino di quel giorno è stato respinto: dimmi ore e lavori giusti e lo rimando all’ufficio.");
  }
  if (existing.materiali_usati != null && !Array.isArray(existing.materiali_usati)) return errResult("invalid_existing_materials", "Elenco materiali esistente da verificare nell’app.");

  // Quello che l'azienda chiede su questa commessa (es. metri quadri del giorno): come
  // in crea_rapportino, si somma a quello che c'era già sulla riga (10/12/2026, provato
  // dal vivo con un campo obbligatorio «metri quadri lavorati oggi» rimasto senza strumento).
  const modulo = await leggiModuloWhatsapp(ctx, orderId, contesto, args).catch((): null => null);
  if (!modulo) return errResult("modulo_non_disponibile", "Non posso verificare il modulo della commessa. Nessuna modifica salvata. Riprova.");
  if (modulo.problema) return errResult("modulo_incompatibile", modulo.problema);
  const campiModulo = modulo.campi;
  const risposteModulo = valoriDaRisposte(campiModulo, args.campi_extra);
  const mergedCampiExtra = campiModulo.length
    ? componiValori(campiModulo, risposteModulo, leggiValori(existing.campi_extra))
    : undefined;

  // Come in crea_rapportino: se un obbligatorio resta senza valore, lo strumento non
  // scrive e dice cosa chiedere. Provato dal vivo il 10/12/2026: il bot non chiamava
  // mai campi_rapportino da solo, e «15 metri quadri» finiva come materiale generico
  // invece che nel campo giusto. Scriverlo nelle istruzioni non bastava.
  let noteCampiSaltati: string | null = null;
  if (campiModulo.length) {
    const chiaviSaltate = new Set(args.campi_extra_non_risposti ?? []);
    const valoriUniti = { ...valoriInBozza(leggiValori(existing.campi_extra)), ...risposteModulo };
    const daControllare = campiModulo.filter((c) => !chiaviSaltate.has(c.chiave));
    const campiMancanti = mancanti(daControllare, valoriUniti);
    if (campiMancanti.length) {
      // user_message qui arriva all'operaio quasi parola per parola: deve essere
      // una domanda vera, non un'istruzione per il modello (vedi crea_rapportino).
      return errResult(
        "campi_obbligatori_mancanti",
        `${campiMancanti.join(", ")}?`,
      );
    }
    const saltatiConEtichetta = campiModulo.filter((c) => chiaviSaltate.has(c.chiave)).map((c) => c.etichetta);
    if (saltatiConEtichetta.length) noteCampiSaltati = `Campo non risposto dall'operaio, da completare: ${saltatiConEtichetta.join(", ")}.`;
  }

  const newAttivita = args.attivita?.join(". ");
  const mergedDescrizione = [existing.descrizione_lavori, newAttivita]
    .filter(Boolean).join(". ");
  const mergedMateriali = [
    ...((existing.materiali_usati as unknown as Array<Record<string, unknown>>) ?? []),
    ...(args.materiali_usati ?? []),
  ];
  const oreInPiu = typeof args.ore_in_piu === "number" && args.ore_in_piu > 0 && args.ore_in_piu <= 16 ? args.ore_in_piu : null;
  const ora = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" }).format(new Date());
  const cosaAggiunta = [
    args.attivita?.length ? `lavori: ${args.attivita.join(", ")}` : "",
    args.materiali_usati?.length ? `materiale: ${args.materiali_usati.map(rigaMateriale).join(", ")}` : "",
    oreInPiu ? `ore in più dichiarate: ${String(oreInPiu).replace(".", ",")} h, da registrare dall’ufficio` : "",
  ].filter(Boolean).join("; ");
  const notaInvio = dopoInvio ? `Aggiunto dopo l’invio (WhatsApp, ${ora}): ${cosaAggiunta || "nota"}`
    : oreInPiu ? `Ore in più dichiarate su WhatsApp (${ora}): ${String(oreInPiu).replace(".", ",")} h, da registrare dall’ufficio` : null;
  const mergedNote = [existing.note, args.note, notaInvio, noteCampiSaltati].filter(Boolean).join("\n") || null;

  const updateFields = {
      descrizione_lavori: mergedDescrizione || existing.descrizione_lavori,
      materiali_usati: mergedMateriali,
      note: mergedNote,
      ...(mergedCampiExtra ? { campi_extra: mergedCampiExtra } : {}),
      updated_at: new Date().toISOString(),
      // Un rapportino inviato resta inviato (aggiunte dopo l'invio, 07/12/2026).
      stato: dopoInvio ? "inviato" : "bozza",
    };
  // L'operaio senza account non ha permessi propri da verificare: resta la scrittura diretta, legata a riga e versione.
  const senzaAccount = () => {
    const { stato: _stato, ...campi } = updateFields;
    const update = ctx.supabase.from("campo_rapportini").update(campi)
      .is("annullato_at", null).eq("id", existing.id).eq("company_id", ctx.company_id).eq("order_id", orderId).eq("stato", existing.stato).is("user_id", null);
    return (existing.updated_at == null ? update.is("updated_at", null) : update.eq("updated_at", existing.updated_at)).select("id").maybeSingle();
  };
  const { data: updated, error } = ctx.user_id
    ? await saveVerifiedWhatsappReport(ctx.supabase, ctx.company_id, ctx.user_id, orderId, String(existing.id), typeof existing.updated_at === "string" ? existing.updated_at : null, updateFields)
    : await senzaAccount();

  if (error || !updated?.id) return errResult("rapportino_update_unconfirmed", "Aggiornamento non confermato: il rapportino potrebbe essere cambiato. Verifica nell’app prima di riprovare.");

  const parts = [];
  if (args.attivita?.length) parts.push(`${args.attivita.length} attività`);
  if (args.materiali_usati?.length) parts.push(args.materiali_usati.length === 1 ? "1 materiale" : `${args.materiali_usati.length} materiali`);
  if (args.note) parts.push("nota");
  if (oreInPiu) parts.push(`${String(oreInPiu).replace(".", ",")} ore in più da registrare`);
  if (args.campi_extra?.length) parts.push(args.campi_extra.length === 1 ? "1 campo" : `${args.campi_extra.length} campi`);

  if (dopoInvio) {
    return okResult({ id: existing.id },
      `✅ Aggiunto al rapportino del ${dataLavoro.split("-").reverse().join("/")} (già inviato): ${parts.join(", ")}. L’ufficio lo vede nelle note prima di approvare.` +
      (oreInPiu ? ` Le ${String(oreInPiu).replace(".", ",")} ore in più le registra l’ufficio: il rapportino per ora resta con le ore di prima.` : "") +
      (args.materiali_usati?.length ? " Materiali annotati, nessuno scarico di magazzino." : ""));
  }
  return okResult(
    { id: existing.id },
    `✅ Aggiunto alla bozza del ${dataLavoro}: ${parts.join(", ")}. Non ancora inviata all’ufficio. Materiali annotati, nessuno scarico di magazzino.`,
  );
}
