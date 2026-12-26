import { aiRequestHash } from "../_shared/aiRequestGuard.ts";
import type { CantiereDaScegliere, ConfermaAttesa, PersoneRapportinoAttesa } from "../_shared/botOperativoConferme.ts";
import type { ToolCtx } from "./tools/shared/types.ts";
import { sceltaCantiere, cantiereDalTesto } from "./tools/shared/sceltaCantiere.ts";
import { cantieriInOrdine, cercaCommesseUfficio, rapportiniDelGiorno, type CommessaAperta } from "./tools/shared/cantieriAperti.ts";
import { descriviFattura } from "./tools/ufficio/assegna_fattura.ts";
import { giornoConsentito, giornoRapportinoWhatsapp, NomeRapportinoAmbiguo, verificaContestoRapportino, type OrePersona } from "./tools/operaio/rapportinoSquadra.ts";
import { preparaAttivitaUfficio } from "./tools/operaio/crea_attivita_ufficio.ts";
import { requireSiteAccess } from "./tools/shared/siteAccess.ts";
import { faseNominata } from "./tools/operaio/segna_fase.ts";
import { resolveCantiere } from "./tools/shared/resolve_cantiere.ts";
import { rigaMateriale } from "./tools/shared/quantitaMateriale.ts";
import { giornalieroVerificato, limiteRapportiGiorno } from "../_shared/rapportoGiornaliero.ts";
import { cantiereFuoriSquadraUnico, cercaCantiereNominato, etichettaCommessa, permessoAutoassegnazione } from "./tools/shared/cantiereFuoriSquadra.ts";
import { buildInteractivePayload, idRispostaInterattiva } from "./interactive.ts";
import { elencoPersoneRapportino } from "./sceltaPersonaRapportino.ts";
import { isEdileDraftModel, validEdileReview } from "../_shared/edileQuoteDraft.ts";

/** Only messages constructed here are safe to expose, never raw DB errors. */
export class ConfirmationReviewError extends Error {
  constructor(public readonly code: string, message: string) { super(message); this.name = "ConfirmationReviewError"; }
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    const encoded = JSON.stringify(value);
    if (encoded === undefined || (typeof value === "number" && !Number.isFinite(value))) throw new Error("invalid_confirmation_data");
    return encoded;
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(",")}}`;
}

export function confirmationHash(action: string, args: Record<string, unknown>, media: unknown, cantieri?: CantiereDaScegliere[], rapportino?: PersoneRapportinoAttesa): Promise<string> {
  // I cantieri fra cui scegliere fanno parte di ciò che si approva: la scelta non può uscire dall'elenco.
  return aiRequestHash(canonicalJson({ action, args, media: media ?? null, ...(cantieri?.length ? { cantieri } : {}), ...(rapportino ? { rapportino } : {}) }));
}

const names: Record<string, string> = {
  crea_rapportino: "Inviare il rapportino all’ufficio", aggiungi_attivita_rapportino: "Aggiungere attività al rapportino",
  registra_presenza: "Registrare la presenza", carica_ddt: "Registrare la bolla", carica_scontrino: "Registrare la spesa",
  crea_attivita_ufficio: "Inviare l’attività all’ufficio",
  crea_segnalazione: "Aprire un ticket in Assistenza",
  carica_foto_cantiere: "Salvare la foto nel cantiere",
  segna_fase: "Segnare la fase come completata", aggiungimi_al_cantiere: "Aggiungerti alla squadra del cantiere", assegna_fattura: "Assegnare la fattura alla commessa",
  approva_richiesta: "Gestire la richiesta", invia_pdf_preventivo: "Inviare il preventivo", crea_preventivo_ai: "Creare il preventivo",
  salva_preventivo_bozza: "Salvare le voci approvate del preventivo",
  invia_preventivo_bagno: "Creare il progetto bagno dal modello verificato",
  prepara_preventivo_modello: "Salvare la bozza nel preventivatore dedicato (non inviare PDF)",
  genera_pdf_modello_bagno: "Generare il PDF del modello bagno",
  invia_pdf_modello_bagno: "Inviare il PDF verificato al tuo WhatsApp (non al cliente)",
};
const labels: Record<string, string> = {
  artifact_id: "Ricevuta PDF", progetto_id: "Progetto", modello: "Modello",
  revisione_progetto: "Versione del progetto", revisione_modello: "Versione del modello",
  revisione_preventivo: "Versione del preventivo", quote_id: "Preventivo", quote_numero: "Numero preventivo",
  modulo: "Preventivatore", impronta_preventivo: "Verifica delle voci", impronta_modello: "Verifica del modello",
  documento_verificato: "PDF controllato da te", client_name: "Cliente", items: "Voci approvate",
};

const euro = (n: unknown) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(Number(n));
const testo = (v: unknown, max = 120) => {
  const t = String(v ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const dataIt = (v: unknown) => {
  const m = String(v ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : testo(v, 20);
};
const numeroIt = (n: unknown) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 }).format(Number(n));

/**
 * Riepilogo leggibile per le azioni dell'operaio (18/10/2026): prima si
 * vedevano i nomi dei campi e le righe della bolla in JSON, e una bolla lunga
 * superava il limite di WhatsApp e non si poteva confermare. Le righe in più
 * si contano («…e altre 6 righe»): sono salvate tutte, l'ufficio le vede.
 */
function riepilogoOperativo(action: string, args: Record<string, unknown>, voci: number): string[] | null {
  const elenco = (v: unknown): Record<string, unknown>[] => Array.isArray(v) ? v.filter((x) => x && typeof x === "object") as Record<string, unknown>[] : [];
  const righeElenco = (items: Record<string, unknown>[], unita: string) => {
    const out = items.slice(0, voci).map((r) => {
      // Materiale del rapportino: «3 sacchi di rasante», non «sacchi di rasante — 3 pz» (07/12/2026).
      if (unita === "materiali") return `• ${testo(rigaMateriale(r), 90)}`;
      const q = typeof r.quantita === "number" ? ` — ${numeroIt(r.quantita)}${r.unita_misura ? ` ${testo(r.unita_misura, 12)}` : ""}` : "";
      return `• ${testo(r.descrizione, 70)}${q}`;
    });
    if (items.length > voci) out.push(`…e altre ${items.length - voci} ${unita}`);
    return out;
  };
  if (action === "carica_ddt") {
    const righe = elenco(args.righe);
    const intestazione = [`Bolla n. ${testo(args.numero_ddt, 40)}`, args.data_ddt ? `del ${dataIt(args.data_ddt)}` : ""].filter(Boolean).join(" ");
    return [intestazione, `Fornitore: ${testo(args.fornitore, 80)}`,
      ...(righe.length ? [`Articoli (${righe.length}):`, ...righeElenco(righe, "righe")] : ["Articoli: non letti, li completa l'ufficio"]),
      ...(args.note ? [`Note: ${testo(args.note)}`] : [])];
  }
  if (action === "crea_rapportino") {
    const attivita = Array.isArray(args.attivita) ? args.attivita.map((a) => String(a)) : [];
    const materiali = elenco(args.materiali_usati);
    const ore = typeof args.ore_lavorate === "number" ? `${numeroIt(args.ore_lavorate)} h` : "non indicate";
    const extra = typeof args.ore_straordinario === "number" && args.ore_straordinario > 0 ? ` + ${numeroIt(args.ore_straordinario)} h di straordinario` : "";
    const persone = Array.isArray(args.persone) ? args.persone as OrePersona[] : [];
    const oreTesto = persone.length ? [
      `Ore di squadra: ${numeroIt(persone.reduce((totale, p) => totale + Number(p.ore), 0))} h`,
      ...persone.map(p => `• ${p.nome.replace(/\s+/g, " ").trim()} · ${numeroIt(p.ore)} h`),
    ] : [`Ore personali: ${ore}${extra}`];
    return [`Rapportino del ${dataIt(args.data_lavoro)}`, ...oreTesto,
      ...(attivita.length ? ["Lavori:", ...attivita.slice(0, voci).map((a) => `• ${testo(a, 90)}`), ...(attivita.length > voci ? [`…e altri ${attivita.length - voci} lavori`] : [])] : []),
      ...(materiali.length ? ["Materiali usati:", ...righeElenco(materiali, "materiali")] : []),
      ...(args.meteo && args.meteo !== "non_specificato" ? [`Meteo: ${testo(args.meteo, 20)}`] : []),
      ...(args.note ? [`Note: ${testo(args.note)}`] : [])];
  }
  if (action === "crea_attivita_ufficio") return [
    testo(args.titolo, 160), `Ufficio: ${testo(args.ufficio, 100)}`,
    ...(args.responsabile ? [`Responsabile ${testo(args.responsabile, 120)}`] : []),
    ...(args.note ? [testo(args.note, 300)] : []),
    ...(args.scadenza ? [`Entro il ${dataIt(args.scadenza)}`] : []),
  ];
  if (action === "carica_scontrino") {
    return [`Spesa di ${euro(args.importo)}`, ...(args.esercente ? [`Negozio: ${testo(args.esercente, 80)}`] : []),
      `Data: ${dataIt(args.data)}`,
      ...(args.pagato_da === "operaio" ? ["Pagato da te: te lo rimborsano dopo la verifica"] : args.pagato_da === "azienda" ? ["Pagato dall'azienda"] : []),
      ...(args.categoria ? [`Categoria: ${testo(args.categoria, 60)}`] : [])];
  }
  // 07/12/2026: prima si vedevano «descrizione:», «tipo problema:», «urgenza: alta».
  if (action === "crea_segnalazione") {
    const urgenze: Record<string, string> = { alta: "🔴 Urgente", media: "🟠 Urgenza media", bassa: "🟡 Non urgente" };
    return [testo(args.descrizione, 400),
      ...(args.manca_materiale === true ? ["Materiale da ordinare" + (args.serve_entro ? `, serve entro il ${dataIt(args.serve_entro)}` : "")] : []),
      ...(args.urgenza ? [urgenze[String(args.urgenza)] ?? testo(args.urgenza, 20)] : [])];
  }
  if (action === "segna_fase") return [`Fase: ${testo(args.fase, 80)} → completata`];
  // 08/12/2026: prima «carica foto cantiere», «(3dcf1bef)» e il nome del file.
  if (action === "carica_foto_cantiere") return args.descrizione ? [testo(args.descrizione, 200)] : [];
  if (action === "aggiungimi_al_cantiere") return [`Ti aggiungo alla squadra del cantiere ${testo(args.cantiere, 140) || "indicato"} ${args.giorno === "ieri" ? "per ieri" : "per oggi"}.`, "L’ufficio viene avvisato."];
  if (action === "assegna_fattura") return [testo(args.fattura, 300)];
  if (action === "registra_presenza") {
    const tipi: Record<string, string> = { entrata: "Entrata", uscita: "Uscita", inizio_pausa: "Inizio pausa", fine_pausa: "Fine pausa" };
    return [`${tipi[String(args.tipo)] ?? testo(args.tipo, 20)} alle ${testo(args.ora, 5)} del ${dataIt(args.data_evento)}`,
      ...(args.note ? [`Note: ${testo(args.note)}`] : [])];
  }
  return null;
}

/** Mantiene tutte le ore nominative anche quando riduce il dettaglio di lavori e materiali. */
export function riepilogoConCantiere(action: string, args: Record<string, unknown>, coda: string[], chiusura: string): string | null {
  for (const voci of [6, 4, 2, 0]) {
    const righe = riepilogoOperativo(action, args, voci);
    if (!righe) return null;
    const testoFinale = [names[action] ?? action, ...righe, ...coda].join("\n") + `\n\n${chiusura}`;
    if (testoFinale.length <= 1024) return testoFinale;
  }
  throw new ConfirmationReviewError("confirmation_requires_app", "Il riepilogo è troppo lungo per WhatsApp: completalo dall'app.");
}

/** Complete preview, never a silently truncated approval. */
export function confirmationPreview(action: string, args: Record<string, unknown>, siteName?: string, media?: ToolCtx["mediaCorrente"], quoteReview?: Record<string, unknown>, oggettoRichiesta?: string | null): string {
  if (action === "approva_richiesta") {
    const esito = args.esito === "rifiutata" ? "Rifiutare (chiudere senza intervento)" : "Approvare (segnare come risolta)";
    const righe = [names[action] ?? "Gestire la richiesta",
      `Segnalazione: ${oggettoRichiesta ? testo(oggettoRichiesta, 300) : "segnalazione dal cantiere"}`,
      `Cosa faccio: ${esito}`];
    if (args.note) righe.push(`Note: ${testo(args.note)}`);
    righe.push("", "Confermi?");
    return righe.join("\n");
  }
  if (action === "prepara_preventivo_modello" && quoteReview) {
    const money = (n: unknown) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(Number(n));
    const items = quoteReview.voci_da_mostrare as Record<string, unknown>[];
    const lines = [names[action], `Cliente: ${String(quoteReview.cliente ?? "Da completare nell’app")}`,
      `Modello: ${String(args.modulo)}/${String(args.modello)}`, `Preventivo: ${String(quoteReview.quote_number ?? args.quote_id)}`];
    for (const [i, item] of items.entries()) {
      const text = typeof item.description === "string" && item.description.trim() ? item.description : item.name;
      lines.push(`${i + 1}. ${String(text)} — ${String(item.quantity)} ${String(item.unit_of_measure ?? "corpo")} × ${money(item.unit_price)}; IVA ${String(item.vat_rate)}%`);
    }
    lines.push(`Totale: ${money(quoteReview.totale)}`, "Dati tecnici, condizioni e PDF da verificare nell’app. Nessun documento inviato.", "Confermi questa bozza?");
    const preview = lines.join("\n");
    // A partial list must never be presented as the complete approved computo.
    if (preview.length > 1024) throw new ConfirmationReviewError("confirmation_requires_app", "Computo troppo lungo per una conferma WhatsApp completa: verifica e salva nell’app.");
    return preview;
  }
  if (action === "applica_piano_cantiere") {
    // 07/12/2026: prima usciva «applica piano cantiere / commessa codice: …».
    const codice = typeof args.commessa_codice === "string" && args.commessa_codice.trim() ? args.commessa_codice.trim() : siteName;
    return [codice ? `Applico il piano alla commessa ${codice}:` : "Applico il piano alla commessa:",
      "• date nuove sulle fasi non ancora finite (e sulle loro sottofasi)",
      "• assegno le persone proposte alle fasi",
      "• sposto la fine lavori se il cantiere finisce dopo",
      ...(args.data_fine ? [`Fine lavori richiesta: ${/^\d{4}-\d{2}-\d{2}$/.test(String(args.data_fine)) ? String(args.data_fine).split("-").reverse().join("/") : String(args.data_fine)}`] : []),
      "", "Confermi?"].join("\n");
  }
  if (action === "aggiungi_attivita_rapportino") {
    // 07/12/2026: prima usciva «cantiere hint: …» e i materiali in JSON.
    const giorno = typeof args.data_lavoro === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.data_lavoro)
      ? args.data_lavoro.split("-").reverse().join("/") : "oggi";
    const cantiere = siteName || (typeof args.cantiere_hint === "string" ? testo(args.cantiere_hint, 80) : "");
    const righe = [`Aggiungo al rapportino del ${giorno}${cantiere ? ` — ${cantiere}` : ""}:`];
    for (const a of Array.isArray(args.attivita) ? args.attivita : []) righe.push(`• ${testo(a)}`);
    const materiali = Array.isArray(args.materiali_usati) ? args.materiali_usati as Record<string, unknown>[] : [];
    if (materiali.length) {
      righe.push("Materiale:");
      for (const m of materiali) righe.push(`• ${testo(rigaMateriale(m), 100)}`);
    }
    if (typeof args.ore_in_piu === "number" && args.ore_in_piu > 0) {
      righe.push(`Ore in più: ${numeroIt(args.ore_in_piu)} h (le registra l’ufficio: il rapportino resta con le ore di prima)`);
    }
    if (args.note) righe.push(`Note: ${testo(args.note)}`);
    return [...righe, "", "Confermi?"].join("\n");
  }
  const coda = [...(siteName ? [`${action === "assegna_fattura" ? "Commessa" : "Cantiere"}: ${siteName}`] : []), ...descrizioneAllegato(media)];
  const domanda = action === "crea_rapportino"
    ? `Per correggere, scrivi «${Array.isArray(args.persone) && args.persone.length ? "Nome" : "Io"} 7 ore». Confermi l’invio?`
    : "Confermi?";
  const leggibile = riepilogoConCantiere(action, args, coda, domanda);
  if (leggibile) return leggibile;
  const lines = [names[action] ?? action.replace(/_/g, " ")];
  for (const [key, value] of Object.entries(args)) {
    if (key === "order_id" && siteName) lines.push(`Cantiere: ${siteName}`);
    else lines.push(`${labels[key] ?? key.replace(/_/g, " ")}: ${typeof value === "boolean" ? (value ? "Sì" : "No") : typeof value === "string" ? value : JSON.stringify(value)}`);
  }
  lines.push(...descrizioneAllegato(media));
  const preview = lines.join("\n") + "\n\nConfermi questi dati?";
  if (preview.length > 1024) throw new Error("confirmation_preview_too_long");
  return preview;
}

function descrizioneAllegato(media?: ToolCtx["mediaCorrente"]): string[] {
  if (!media) return [];
  if (media.tipo === "audio") return ["Vocale allegato"];
  if (media.tipo === "image") return ["Foto allegata"];
  return ["Documento allegato"];
}

const NOMI_BAGNO: Record<string, string> = { completo: "Completo", "vasca-doccia": "Vasca → doccia", doccia: "Doccia", sanitari: "Sanitari", accessibilita: "Accessibilità", rinnovo: "Rinnovo" };

export const NON_RICORDA_CANTIERE = /\bnon\s+(?:mi\s+)?ricord\w*\b[^.]{0,40}\b(?:cantier\w*|via|indirizz\w*|dove)|\bnon\s+so\s+(?:in\s+)?(?:quale|che|dove)\b[^.]{0,30}\bcantier\w*/i;

/** Il nome del cantiere passato dal modello compare davvero nel messaggio? Senza testo (bottoni, foto) si accetta. */
export function hintNelMessaggio(hint: string | null, testoUtente: string | undefined): boolean {
  if (!hint) return true;
  if (testoUtente === undefined) return true;
  // Una risposta breve («2», «il secondo», «sì quello») risponde a una domanda del bot che elencava i
  // cantieri: il nome sta nella domanda, non nella risposta (07/12/2026). Il controllo vale per il
  // messaggio che racconta il lavoro, dove un cantiere mai nominato è inventato.
  if (testoUtente.trim().split(/\s+/).filter(Boolean).length <= 3) return true;
  return hintNelTesto(hint, testoUtente);
}

/** Il nome del cantiere compare davvero in questo testo della persona. */
export function hintNelTesto(hint: string, testo: string | undefined): boolean {
  if (!testo?.trim()) return false;
  const norm = (v: string) => v.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, " ").trim();
  const t = " " + norm(testo) + " ";
  const parole = norm(hint).split(" ").filter((p) => p.length >= 3 || /\d/.test(p));
  return parole.length === 0 || parole.some((p) => t.includes(" " + p) || (p.length >= 5 && t.includes(p.slice(0, -1))));
}

/** Il modello ha messo il codice (ORD-…) del cantiere che la persona ha descritto a parole: vale. */
async function hintDelCantiereDescritto(ctx: ToolCtx, hint: string): Promise<boolean> {
  if (!ctx.testoUtente || ctx.testoUtente.trim().length < 3) return false;
  const trovati = await cercaCantiereNominato(ctx, ctx.testoUtente).catch((): CommessaAperta[] => []);
  const h = hint.toLowerCase();
  return trovati.some((c) => [c.order_code, c.client_name, c.description].some((v) => !!v && (v.toLowerCase().includes(h) || h.includes(v.toLowerCase()))));
}

/** Stesso limite che crea_rapportino applica al Sì (07/12/2026): meglio dirlo prima della conferma. */
export function controllaGiorniRapportino(data: string, giorniIndietro: number, now: Date): void {
  if (!Number.isFinite(giorniIndietro)) return;
  if (giornoConsentito(data, giorniIndietro, now)) return;
  throw new Error(giorniIndietro === 0
    ? "Nella tua azienda il rapportino si manda solo per oggi. Per un altro giorno chiedi all’ufficio."
    : `Nella tua azienda il rapportino si manda per oggi o per ${giorniIndietro === 1 ? "ieri" : `gli ultimi ${giorniIndietro} giorni`}. Per il ${dataIt(data)} chiedi all’ufficio.`);
}

/** Messaggi che annunciano un ritardo o un'assenza (futuri o di oggi), mai una timbratura. */
export const AVVISO_NON_TIMBRATURA = /\b(?:domani|dopodomani|luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|sabato|domenica prossima)(?![a-z])[^.]{0,60}\b(?:arriv|entr|ritardo|tardi|vengo|ci sono|ci sar)|\b(?:arriv(?:o|er[oò])|sar[oò]|far[oò])\s+(?:in\s+)?(?:ritardo|tardi)\b|\bnon\s+(?:vengo|verr[oò]|ci\s+sono|ci\s+sar[oò]|riesco\s+a\s+venire)\b|\b(?:visita\s+medica|sono\s+malato|malattia)\b/i;

export async function freezeConfirmation(ctx: ToolCtx, action: string, input: Record<string, unknown>, sourceMessageId: string, now = new Date()) {
  const args = JSON.parse(canonicalJson(input)) as Record<string, unknown>;
  if (action === "crea_attivita_ufficio") {
    try {
      const attivita = await preparaAttivitaUfficio(ctx, args);
      args.ufficio = attivita.ufficio;
      args.ufficio_id = attivita.ufficio_id;
      args.titolo = attivita.titolo;
      delete args.responsabile;
      delete args.assegnatario_id;
      if (attivita.assegnatario_id) {
        args.responsabile = attivita.responsabile;
        args.assegnatario_id = attivita.assegnatario_id;
      }
      if (attivita.note) args.note = attivita.note;
      if (attivita.scadenza) args.scadenza = attivita.scadenza;
    } catch (e) {
      throw new ConfirmationReviewError("attivita_ufficio_da_chiarire", e instanceof Error ? e.message : "Verifica i dati della richiesta all’ufficio.");
    }
  }
  let quoteReview: Record<string, unknown> | undefined;
  if (action === "prepara_preventivo_modello") {
    if (!ctx.user_id || !["admin", "ufficio"].includes(ctx.kind) || !isEdileDraftModel(args.modulo, args.modello) || typeof args.quote_id !== "string") {
      throw new ConfirmationReviewError("confirmation_not_available", "Preventivatore non disponibile per questa conferma.");
    }
    const { data, error } = await ctx.supabase.rpc("whatsapp_review_edile_quote", {
      p_company_id: ctx.company_id, p_user_id: ctx.user_id, p_quote_id: args.quote_id,
      p_module: args.modulo, p_model_id: args.modello,
    });
    if (error || !validEdileReview(data, ctx.company_id, args.quote_id, args.modulo, String(args.modello))) {
      throw new ConfirmationReviewError("confirmation_review_unavailable", "Non posso verificare tutte le voci: apri il preventivatore nell’app. Nessuna bozza creata.");
    }
    if (data.revisione_modello !== args.revisione_modello || data.revisione_preventivo !== args.revisione_preventivo ||
      data.impronta_preventivo !== args.impronta_preventivo || data.impronta_modello !== args.impronta_modello) {
      throw new ConfirmationReviewError("confirmation_source_changed", "Voci o modello cambiati: ripeti la verifica prima di chiedere conferma.");
    }
    quoteReview = data;
  }
  if (action === "carica_ddt") delete args.media_url;
  // Il cantiere si risolve qui, così il riepilogo mostra la commessa vera e non le parole dette.
  if (action === "aggiungimi_al_cantiere" && typeof args.cantiere_id !== "string") {
    const trovati = await cercaCantiereNominato(ctx, typeof args.cantiere === "string" ? args.cantiere : "");
    if (trovati.length !== 1) {
      throw new ConfirmationReviewError("cantiere_da_indicare", trovati.length
        ? "Quale cantiere?\n" + trovati.map((c) => "• " + etichettaCommessa(c)).join("\n")
        : "Non trovo quel cantiere. Chiedi l'indirizzo, il cliente o il codice della commessa.");
    }
    args.cantiere_id = trovati[0].id;
  }
  if (action === "aggiungimi_al_cantiere" && typeof args.cantiere_id === "string") {
    const { data } = await ctx.supabase.from("orders").select("order_code, client_name, description, indirizzo_lavori")
      .eq("company_id", ctx.company_id).eq("id", args.cantiere_id).is("deleted_at", null).maybeSingle();
    if (!data) throw new ConfirmationReviewError("cantiere_non_trovato", "Non trovo quel cantiere: chiedi l'indirizzo, il cliente o il codice.");
    args.cantiere = etichettaCommessa(data);
  }
  if (action === "carica_scontrino" && ctx.kind === "operaio" && args.pagato_da !== "operaio" && args.pagato_da !== "azienda") {
    throw new ConfirmationReviewError("pagato_da_mancante", "Prima chiedi all'operaio chi l'ha pagato: lui (gli va rimborsato) o l'azienda (carta o conto).");
  }
  let siteName: string | undefined;
  let cantieri: CantiereDaScegliere[] | undefined;
  let motivoCantiere: string | null = null;
  let autoassegna: string | null = null;
  // La fattura: descritta dal database, e la commessa cercata fra tutte quelle
  // dell'azienda, anche chiuse (una fattura arriva spesso a lavori finiti).
  if (action === "assegna_fattura") {
    const tipo = args.tipo === "ricevuta" || args.tipo === "emessa" ? args.tipo : null;
    const descrizione = tipo && typeof args.fattura_id === "string" ? await descriviFattura(ctx, tipo, args.fattura_id) : null;
    if (!descrizione) throw new ConfirmationReviewError("fattura_non_trovata", "Non trovo questa fattura: cercala di nuovo per numero, fornitore o cliente.");
    args.fattura = descrizione;
    if (!args.order_id) {
      const hint = typeof args.cantiere_hint === "string" ? args.cantiere_hint.trim() : "";
      if (hint.length < 2) throw new ConfirmationReviewError("commessa_mancante", "Su quale commessa la metto? Scrivimi il cliente, l'indirizzo o il codice.");
      const trovate = await cantieriInOrdine(ctx, await cercaCommesseUfficio(ctx, hint, now, { ancheChiuse: true }), now);
      if (trovate.length === 0) throw new ConfirmationReviewError("commessa_non_trovata", `Non trovo commesse per «${hint}». Prova col cognome del cliente, l'indirizzo o il codice.`);
      cantieri = trovate.slice(0, MAX_CANTIERI_IN_ELENCO).map(({ id, titolo, dettaglio }) => ({ id, titolo, dettaglio }));
      if (trovate.length === 1) { args.order_id = trovate[0].id; motivoCantiere = "come mi hai scritto"; }
      delete args.cantiere_hint;
    }
  } else if (AZIONI_CON_CANTIERE.has(action) && !args.order_id &&
    (action !== "crea_attivita_ufficio" || !!args.cantiere_hint)) {
    // L'operaio non deve conoscere il codice: si propone il cantiere più
    // probabile, oppure si offre l'elenco dei suoi cantieri aperti (18/10/2026).
    const str = (v: unknown) => typeof v === "string" && v.trim() ? v : null;
    // Il cantiere lo dice la persona, non il modello (07/12/2026: «non mi ricordo il cantiere» → il modello
    // ha messo da sé «Nicola Marchetti» e la conferma lo dava per detto). Un nome che non compare nel
    // messaggio di questo turno non vale; e chi dice di non ricordarlo riceve l'elenco, senza proposta.
    const nonRicorda = ctx.kind === "operaio" && !!ctx.testoUtente && NON_RICORDA_CANTIERE.test(ctx.testoUtente);
    const hintModello = str(args.cantiere_hint ?? args.cantiere);
    const hint = nonRicorda ? null
      : hintNelMessaggio(hintModello, ctx.testoUtente) ||
          // Detto in un messaggio di poco prima della stessa conversazione (08/12/2026: «ho preso dal
          // magazzino 4 sacchi per Marchetti», poi «6 ore, stuccatura»: il nome cadeva e le ore
          // andavano sul cantiere dove era stato oggi).
          (!!hintModello && hintNelTesto(hintModello, ctx.testoUtentePrecedente)) ||
          await hintDelCantiereDescritto(ctx, hintModello!) ? hintModello : null;
    const scelta = await sceltaCantiere(ctx, {
      hint: str(hint),
      signals: action === "carica_ddt"
        ? { indirizzo: str(args.indirizzo_consegna), fornitore: str(args.fornitore), riferimento_ordine: str(args.riferimento_ordine) }
        : undefined,
    }, now);
    cantieri = scelta.candidati.slice(0, MAX_CANTIERI_IN_ELENCO).map(({ id, titolo, dettaglio }) => ({ id, titolo, dettaglio }));
    // Cantiere nominato ma non suo (07/12/2026): se l'azienda lo permette, quello e solo quello,
    // con il Sì che aggiunge la persona alla squadra per quel giorno.
    const fuori = ctx.kind === "operaio" && str(hint) && scelta.proposto?.motivo !== "come mi hai scritto"
      ? await cantiereFuoriSquadraUnico(ctx, String(hint), cantieri.map((c) => c.id)) : null;
    if (fuori) {
      args.order_id = fuori.id;
      autoassegna = fuori.id;
      motivoCantiere = "non sei in squadra: col Sì ti aggiungo e avviso l'ufficio";
      cantieri = [{ id: fuori.id, titolo: fuori.titolo, dettaglio: fuori.dettaglio }];
    } else if (scelta.proposto && !nonRicorda) {
      args.order_id = scelta.proposto.id;
      motivoCantiere = scelta.proposto.motivo;
      if (!cantieri.some((c) => c.id === scelta.proposto!.id)) {
        cantieri = [{ id: scelta.proposto.id, titolo: scelta.proposto.titolo, dettaglio: scelta.proposto.dettaglio }, ...cantieri].slice(0, MAX_CANTIERI_IN_ELENCO);
      }
    } else if (cantieri.length === 0 && (action !== "carica_scontrino" || ctx.kind === "operaio")) {
      throw new ConfirmationReviewError("site_missing", await permessoAutoassegnazione(ctx) === "si"
        ? "Non risulti su nessun cantiere aperto. Dimmi in quale cantiere sei (indirizzo, cliente o codice) e ti aggiungo alla squadra."
        : "Non risulti su nessun cantiere aperto, quindi non so dove metterlo. Chiedi all'ufficio di aggiungerti alla squadra della commessa, poi rimandami il messaggio.");
    }
    if (args.order_id || cantieri.length > 0) {
      delete args.cantiere_hint;
      delete args.cantiere;
    }
    if (cantieri.length === 0) cantieri = undefined;
  }
  // «Domani arrivo in ritardo», «oggi non vengo»: un avviso, non una timbratura (07/12/2026: il modello
  // aveva preparato «Entrata alle 08:30 di oggi» per un ritardo di domani). Si timbra solo ciò che accade ora.
  if (action === "registra_presenza" && ctx.testoUtente && AVVISO_NON_TIMBRATURA.test(ctx.testoUtente)) {
    throw new ConfirmationReviewError("avviso_non_timbratura",
      "Questo è un avviso, non una timbratura: non registro entrate o uscite. Avviso l’ufficio con una segnalazione (tipo tempistica) con giorno, orario e motivo.");
  }
  // «Sono arrivato»: l'entrata va sul cantiere se è chiaro quale (18/10/2026).
  // Non è obbligatorio: senza un cantiere probabile si timbra lo stesso.
  if (action === "registra_presenza" && args.tipo === "entrata" && !args.order_id) {
    const scelta = await sceltaCantiere(ctx, {}, now).catch((): null => null);
    if (scelta?.proposto) {
      args.order_id = scelta.proposto.id;
      motivoCantiere = scelta.proposto.motivo;
      cantieri = scelta.candidati.slice(0, MAX_CANTIERI_IN_ELENCO).map(({ id, titolo, dettaglio }) => ({ id, titolo, dettaglio }));
      if (!cantieri.some((c) => c.id === scelta.proposto!.id)) cantieri.unshift({ id: scelta.proposto.id, titolo: scelta.proposto.titolo, dettaglio: scelta.proposto.dettaglio });
      cantieri = cantieri.slice(0, MAX_CANTIERI_IN_ELENCO);
    }
  }
  let rapportino: PersoneRapportinoAttesa | undefined;
  let anteprimaPersone: OrePersona[] | undefined;
  if (action === "crea_rapportino") {
    // Lo stesso controllo di crea_rapportino, PRIMA della conferma (07/12/2026: «Ho preso 10 sacchi
    // di collante dal magazzino» diventava un riepilogo «Invia all'ufficio» che al Sì falliva).
    const haPersone = Array.isArray(args.persone) && args.persone.length > 0;
    const haAttivita = Array.isArray(args.attivita) && args.attivita.length > 0;
    if (!args.ore_lavorate && !haPersone && !haAttivita) {
      throw new ConfirmationReviewError("dati_rapportino_mancanti",
        "Il rapportino ha bisogno delle ore lavorate o di almeno un lavoro fatto: chiedili. Materiale preso dal magazzino da solo " +
        "non è un rapportino e non scarica il magazzino: lo scarico lo registra l'ufficio in Magazzino.");
    }
    const ricevuto = ctx.sentAt ? new Date(ctx.sentAt) : now;
    const persone = Array.isArray(args.persone) ? args.persone as OrePersona[] : undefined;
    try {
      const data = giornoRapportinoWhatsapp(typeof args.data_lavoro === "string" ? args.data_lavoro : undefined, ricevuto, /^ieri\b/i.test(ctx.transcript ?? ""));
      args.data_lavoro = data;
      // Cantiere dove non è ancora in squadra: i permessi si verificano al Sì, dopo l'aggiunta
      // (crea_rapportino li ricontrolla). Le ore degli altri non si possono ancora verificare.
      if (autoassegna && persone?.length) {
        throw new Error("Non sei in squadra su questo cantiere: posso registrare solo le tue ore. Quelle degli altri le aggiunge l’ufficio o il capocantiere.");
      }
      // Fuori squadra il contesto si verifica solo al Sì: il limite dei giorni si legge qui, così il Sì
      // non aggiunge la persona a un cantiere per un giorno che poi il rapportino rifiuta.
      if (autoassegna) {
        const { data: regole } = await ctx.supabase.from("campo_regole_azienda")
          .select("giorni_indietro_rapportino").eq("company_id", ctx.company_id).maybeSingle();
        controllaGiorniRapportino(data, Number((regole as { giorni_indietro_rapportino?: number } | null)?.giorni_indietro_rapportino ?? 1), now);
      }
      if (args.order_id && !autoassegna) {
        const verificate = await verificaContestoRapportino(ctx, String(args.order_id), data, persone);
        controllaGiorniRapportino(data, verificate.giorniIndietro, now);
        // Il suo rapportino di quel giorno su quel cantiere è già all'ufficio (07/12/2026): prima la
        // conferma si mostrava e il Sì rispondeva «già all'ufficio». Lo si dice subito, con la via d'uscita.
        if (!persone?.length) {
          const { data: righe, error: erroreLettura } = await ctx.supabase.from("campo_rapportini").select("id, stato, annullato_at, ore_lavorate, lavoro_completato, firma_cliente_url")
            .eq("company_id", ctx.company_id).eq("user_id", ctx.user_id!).eq("order_id", String(args.order_id)).eq("data_lavoro", data).limit(limiteRapportiGiorno);
          const giornaliero = giornalieroVerificato(righe as Array<Record<string, unknown>> | null);
          if (erroreLettura || giornaliero === undefined) throw new ConfirmationReviewError("rapportino_non_verificabile",
            "Non posso identificare il rapportino con certezza. Controlla in Campo prima di riprovare.");
          if (giornaliero && (giornaliero.stato === "inviato" || giornaliero.stato === "approvato")) {
            const ore = Number(giornaliero.ore_lavorate);
            throw new Error(`Il tuo rapportino del ${dataIt(data)} su questo cantiere è già all’ufficio${Number.isFinite(ore) && ore > 0 ? ` (${numeroIt(ore)} h)` : ""}` +
              (giornaliero.stato === "approvato" ? " ed è già approvato: per cambiarlo scrivi all’ufficio."
                : ". Posso aggiungere a quel rapportino i lavori, il materiale e le ore in più (le ore le registra poi l’ufficio): confermi che li aggiungo?"));
          }
        }
        if (verificate.presenze?.length) {
          anteprimaPersone = verificate.presenze.map((p, i) => ({ nome: verificate.nomiPerRiepilogo?.[i] ?? p.nome, ore: p.ore }));
          rapportino = { identificativi: verificate.presenze.map(p => p.employee_id), nomi: anteprimaPersone.map(p => p.nome) };
        }
      }
    } catch (e) {
      if (!(e instanceof NomeRapportinoAmbiguo) || !persone) {
        throw new ConfirmationReviewError("dati_rapportino_da_chiarire", e instanceof Error ? e.message : "Verifica data e operai del rapportino.");
      }
      rapportino = { identificativi: persone.map((_, i) => ctx.rapportinoPersoneIds?.[i] ?? null), scelta: e.scelta };
    }
    if (rapportino && ctx.rapportinoOrePrima?.length === rapportino.identificativi.length) {
      rapportino.orePrima = [...ctx.rapportinoOrePrima];
    }
  }
  if (args.order_id) {
    if (!autoassegna && (action !== "crea_rapportino" || !ctx.user_id)) await requireSiteAccess(ctx, String(args.order_id));
    const { data, error } = await ctx.supabase.from("orders").select("id, description, order_code, client_name, indirizzo_lavori")
      .eq("id", args.order_id).eq("company_id", ctx.company_id).maybeSingle();
    if (error || !data) throw new Error("Cantiere non disponibile per la conferma.");
    const nome = data.client_name || data.description || data.order_code || "Cantiere";
    const codice = data.order_code && data.order_code !== nome ? ` · ${data.order_code}` : "";
    siteName = action === "crea_rapportino"
      // Il nome del cliente prima del codice (08/12/2026: «Cantiere: ORD-2026-037» l'operaio non lo riconosce).
      // Senza cliente resta il codice: la descrizione («8 operai in economia…») confonde il riepilogo.
      ? (data.client_name
        ? testo(data.client_name, 60) + (data.order_code ? ` · ${data.order_code}` : "")
        : testo(data.order_code, 80) || testo(nome, 80)) + (autoassegna ? ` (${motivoCantiere})` : "")
      : [nome, data.indirizzo_lavori].filter(Boolean).join(" — ") + codice + (motivoCantiere ? ` (${motivoCantiere})` : "");
  }
  // Il rapportino a cui aggiungere si cerca PRIMA del Sì (08/12/2026: «ho preso dal magazzino 5 sacchi
  // di cemento per Marchetti» → Sì → «Non c'è un rapportino», e il materiale non finiva da nessuna parte).
  if (action === "aggiungi_attivita_rapportino" && (ctx.user_id || ctx.employee_id)) {
    delete args.versione_rapportino;
    const giorno = giornoRapportinoWhatsapp(typeof args.data_lavoro === "string" ? args.data_lavoro : undefined,
      ctx.sentAt ? new Date(ctx.sentAt) : now, /^ieri\b/i.test(ctx.transcript ?? ""));
    args.data_lavoro = giorno;
    let orderId = typeof args.order_id === "string" ? args.order_id : null;
    if (!orderId && typeof args.cantiere_hint === "string" && args.cantiere_hint.trim()) {
      const trovato = await resolveCantiere(ctx, args.cantiere_hint);
      orderId = trovato.cantiere_id ?? null;
      if (!orderId) throw new ConfirmationReviewError("cantiere_non_trovato",
        trovato.ask_user ?? `Non trovo il cantiere «${testo(args.cantiere_hint, 60)}». Dimmi il cliente, l’indirizzo o il codice.`);
    }
    if (orderId) {
      args.order_id = orderId;
      const regole = await verificaContestoRapportino(ctx, orderId, giorno);
      controllaGiorniRapportino(giorno, regole.giorniIndietro, now);
      if (regole.soloOre) throw new ConfirmationReviewError("solo_ore_personali", "Puoi registrare solo le tue ore. Per le aggiunte rivolgiti al responsabile.");
      const righe = await rapportiniDelGiorno<{ id: string; stato: string; annullato_at: string | null; updated_at: string | null; lavoro_completato: boolean | null; firma_cliente_url: string | null }>(
        ctx, giorno, "id, stato, annullato_at, updated_at, lavoro_completato, firma_cliente_url", orderId, limiteRapportiGiorno,
      ).catch((): never => { throw new Error("rapportino_non_letto"); });
      const esistente = giornalieroVerificato(righe);
      if (esistente === undefined) throw new ConfirmationReviewError("rapportino_non_verificabile",
        "Rapportino annullato o non univoco. Controlla in Campo prima di riprovare.");
      const quando = giorno === new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(now)
        ? "Oggi" : `Il ${giorno.split("-").reverse().join("/")}`;
      if (!esistente) {
        throw new ConfirmationReviewError("rapportino_non_trovato",
          `${quando} non hai ancora un rapportino su questo cantiere: dimmi quante ore hai fatto e lo preparo con questo materiale.`);
      }
      args.versione_rapportino = { id: esistente.id, updated_at: esistente.updated_at ?? null };
      if (esistente.stato !== "bozza" && esistente.stato !== "inviato") {
        throw new ConfirmationReviewError("rapportino_chiuso", esistente.stato === "approvato"
          ? "Il rapportino di quel giorno è già approvato dall’ufficio: non lo modifico. Scrivi all’ufficio cosa aggiungere."
          : "Quel rapportino non si può più modificare da qui: scrivi all’ufficio cosa aggiungere.");
      }
    }
  }
  // La fase si controlla PRIMA del Sì e la scheda mostra il suo nome vero (08/12/2026: «rivestimento
  // del bagno» veniva confermato e solo dopo il Sì arrivava «Non trovo la fase»).
  if (action === "segna_fase" && args.order_id) {
    const { data: righe, error } = await ctx.supabase.from("order_work_phases")
      .select("id, name, status, percentuale, position, foto_urls")
      .eq("company_id", ctx.company_id).eq("order_id", String(args.order_id)).order("position", { ascending: true });
    if (error) throw new Error("fasi_non_lette");
    const fasi = (righe ?? []) as Parameters<typeof faseNominata>[0];
    if (fasi.length === 0) throw new ConfirmationReviewError("nessuna_fase", "Questo cantiere non ha fasi da segnare: l'avanzamento lo aggiorna l'ufficio.");
    const { fase, candidate } = faseNominata(fasi, String(args.fase ?? ""));
    if (!fase) {
      const elenco = (candidate.length > 1 ? candidate : fasi).filter((f) => f.status !== "completata").slice(0, 10).map((f) => `• ${f.name}`).join("\n");
      throw new ConfirmationReviewError("fase_ambigua", candidate.length > 1
        ? `Quale fase hai finito?\n${elenco}`
        : `Non trovo la fase «${testo(args.fase, 80)}» su questo cantiere. Le fasi da fare sono:\n${elenco}`);
    }
    if (fase.status === "completata") throw new ConfirmationReviewError("fase_gia_completata", `La fase «${fase.name}» risulta già completata.`);
    args.fase = fase.name;
  }
  // Approvazioni: il titolare deve vedere l'OGGETTO della segnalazione, non il
  // suo codice. Lo recuperiamo qui e lo passiamo alla preview, come il siteName.
  let oggettoRichiesta: string | null = null;
  if (action === "approva_richiesta" && typeof args.richiesta_id === "string") {
    const { data: tk } = await ctx.supabase.from("tickets")
      .select("subject").eq("id", args.richiesta_id).eq("company_id", ctx.company_id).eq("fonte", "campo").maybeSingle();
    oggettoRichiesta = (tk?.subject as string | undefined)?.trim() || null;
  }
  if (action === "carica_scontrino" && !args.data) args.data = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(now);
  if (action === "registra_presenza") {
    args.ora ??= now.toLocaleTimeString("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" });
    args.data_evento = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(now);
  }
  const media = ctx.mediaCorrente ?? null;
  const pending: ConfermaAttesa = {
    azione: action, proposta_id: null, chiesta_il: now.toISOString(), numero_id: ctx.waNumberId,
    id: crypto.randomUUID(), parametri: args, media, source_message_id: sourceMessageId,
    payload_hash: await confirmationHash(action, args, media, cantieri, rapportino),
    ...(cantieri ? { cantieri } : {}),
    ...(rapportino ? { rapportino } : {}),
    ...(autoassegna ? { autoassegna } : {}),
  };
  if (rapportino?.scelta) return { pending, interactive: elencoPersoneRapportino(pending) };
  // La conferma di un rapportino segue la scelta del cantiere.
  if (!args.order_id && cantieri?.length) {
    const domanda = action === "crea_rapportino"
      ? "Scegli il cantiere. Poi ti mostro il riepilogo da confermare."
      : "Su quale cantiere? Scegli dall'elenco: la scelta vale come conferma.";
    return { pending: { ...pending, lista_mostrata: true }, interactive: elencoCantieri(pending,
      riepilogoConCantiere(action, args, descrizioneAllegato(media), domanda)
        ?? confirmationPreview(action, args, undefined, media, quoteReview)) };
  }
  // Preventivo (18/10/2026): tutte le voci, anche quando sono tante. Se non
  // stanno nei 1024 caratteri dei bottoni, l'elenco completo parte prima come
  // testo e i bottoni riassumono cliente, numero di voci e totale. L'impronta
  // copre le voci esatte: si approva proprio quell'elenco.
  if (action === "salva_preventivo_bozza") {
    const r = riepilogoPreventivo(args);
    const doc = args.documento && typeof args.documento === "object" ? args.documento as { tipo?: string; modello?: string } : null;
    const cosa = doc?.tipo === "bagni" ? `il preventivo col modello Bagni · ${NOMI_BAGNO[doc.modello ?? ""] ?? doc.modello}`
      : args.come_computo === true ? "il computo metrico" : "la bozza";
    const conferma = args.invia_pdf_qui === true ? `Salvo ${cosa} e ti mando il PDF in questa chat?`
      : doc?.tipo === "bagni" || args.come_computo === true ? `Salvo ${cosa}? Nulla viene inviato al cliente.` : "Salvo questa bozza? Nulla viene inviato al cliente.";
    const completo = [r.intestazione, ...r.righe, r.totali, "", conferma].join("\n");
    const bottoni = [{ id: `approve:${pending.id}`, title: args.invia_pdf_qui === true ? "Salva e mandami PDF" : "Sì, salva" }, { id: `reject:${pending.id}`, title: "No" }];
    if (completo.length <= 1024) return { pending, interactive: buildInteractivePayload(completo, bottoni) };
    return {
      pending,
      preambolo: aPezzi([r.intestazione, ...r.righe, r.totali], 3500),
      interactive: buildInteractivePayload(
        `${r.cliente} · ${r.numero} voci (qui sopra) · ${r.totaliBrevi}. ${conferma}`, bottoni),
    };
  }
  const preview = confirmationPreview(action, anteprimaPersone ? { ...args, persone: anteprimaPersone } : args, siteName, media, quoteReview, oggettoRichiesta);
  if (action === "crea_rapportino") {
    // Cantiere scritto da chi manda il rapportino (codice, cliente o indirizzo univoco): niente elenco di
    // altri cantieri sotto «Invia all'ufficio» (07/12/2026: otto cantieri sotto un ORD-2026-001 esplicito).
    const alternative = motivoCantiere === "come mi hai scritto" ? [] : (cantieri ?? []).flatMap((c, i) => c.id === args.order_id ? [] : [
      { id: `site:${pending.id}:${i}`, title: c.titolo, description: c.dettaglio },
    ]);
    return { pending, interactive: buildInteractivePayload(preview, [
      { id: `approve:${pending.id}`, title: "Invia all’ufficio" },
      ...alternative,
      { id: `reject:${pending.id}`, title: "Annulla" },
    ], "Scegli azione", alternative.length > 0) };
  }
  const altri = (cantieri ?? []).filter((c) => c.id !== args.order_id);
  return { pending, interactive: buildInteractivePayload(preview, [
    { id: `approve:${pending.id}`, title: "Sì" },
    ...(altri.length > 0 ? [{ id: `other:${pending.id}`, title: "Altro cantiere" }] : []),
    { id: `reject:${pending.id}`, title: "No" },
  ]) };
}

/** Le azioni che vanno su un cantiere. */
export const AZIONI_CON_CANTIERE = new Set(["crea_rapportino", "carica_ddt", "carica_scontrino", "carica_foto_cantiere", "segna_fase", "assegna_fattura", "crea_attivita_ufficio"]);
/** Nove cantieri più la riga «Annulla»: il massimo di una lista WhatsApp è dieci. */
export const MAX_CANTIERI_IN_ELENCO = 9;

/** L'elenco dei cantieri da toccare, con «Annulla» in fondo. */
export function elencoCantieri(pending: ConfermaAttesa, domanda: string) {
  const cantieri = (pending.cantieri ?? []).slice(0, MAX_CANTIERI_IN_ELENCO);
  const righe = cantieri.map((c, i) => ({
    id: `site:${pending.id}:${i}`, title: c.titolo, description: c.dettaglio,
  }));
  // Con due cantieri escono i bottoni, che mostrano solo il codice: i nomi
  // stanno nel testo, numerati (si può anche rispondere «2»).
  const nomi = cantieri.map((c, i) => `${i + 1}. ${c.titolo}${c.dettaglio ? ` · ${c.dettaglio}` : ""}`).join("\n");
  const testo = `${domanda}\n\n${nomi}`.slice(0, 1024);
  return buildInteractivePayload(testo, [...righe, { id: `reject:${pending.id}`, title: "Annulla" }], "Scegli cantiere");
}

export type RispostaCantiere = { tipo: "cantiere"; order_id: string } | { tipo: "altro" } | null;

/**
 * La risposta è la scelta di un cantiere? Dal tocco sull'elenco, dal bottone
 * «Altro cantiere», oppure scritta («2», «Rossi») quando l'elenco è già stato mostrato.
 */
export function rispostaCantiere(pending: ConfermaAttesa | null, metadata: unknown, messageType: string, testoRisposta: string): RispostaCantiere {
  if (!pending?.id || !pending.cantieri?.length) return null;
  if (messageType === "interactive") {
    const id = idRispostaInterattiva(metadata) ?? "";
    if (id === `other:${pending.id}`) return { tipo: "altro" };
    const m = id.match(/^site:([^:]+):(\d+)$/);
    if (m && m[1] === pending.id) {
      const c = pending.cantieri[Number(m[2])];
      return c ? { tipo: "cantiere", order_id: c.id } : null;
    }
    return null;
  }
  const t = testoRisposta.trim().toLowerCase();
  if (/^altro( cantiere)?$/.test(t)) return { tipo: "altro" };
  if (!pending.lista_mostrata) return null;
  const scelto = cantiereDalTesto(testoRisposta, pending.cantieri);
  return scelto ? { tipo: "cantiere", order_id: scelto } : null;
}

export function confirmationReplyMatches(pending: ConfermaAttesa | null, metadata: unknown, messageType: string): boolean {
  if (messageType !== "interactive") return true;
  const id = idRispostaInterattiva(metadata);
  return !!pending?.id && (id === `approve:${pending.id}` || id === `reject:${pending.id}`
    || id === `other:${pending.id}` || (id ?? "").startsWith(`site:${pending.id}:`)
    || (!!pending.rapportino?.scelta && (id ?? "").startsWith(`person:${pending.id}:`)));
}

export async function frozenConfirmationValid(pending: ConfermaAttesa): Promise<boolean> {
  return !!pending.azione && !!pending.parametri && !!pending.payload_hash
    && pending.payload_hash === await confirmationHash(pending.azione, pending.parametri, pending.media, pending.cantieri, pending.rapportino);
}

/** Il preventivo da salvare, in righe leggibili: «3. Piastrelle 60x60 — 6 mq × € 35,00». */
export function riepilogoPreventivo(args: Record<string, unknown>) {
  const voci = Array.isArray(args.items) ? args.items.filter((v) => v && typeof v === "object") as Record<string, unknown>[] : [];
  const cliente = testo(args.client_name ?? args.cliente ?? "cliente", 80);
  let imponibile = 0;
  let iva = 0;
  const righe = voci.map((v, i) => {
    const q = Number(v.quantity ?? 1);
    const prezzo = Number(v.unit_price ?? 0);
    const aliquota = Number(v.vat_rate ?? args.default_vat_rate ?? 0);
    const riga = (Number.isFinite(q) ? q : 0) * (Number.isFinite(prezzo) ? prezzo : 0);
    imponibile += riga;
    iva += riga * (Number.isFinite(aliquota) ? aliquota : 0) / 100;
    const nome = testo(v.name ?? v.description ?? "voce", 70);
    return `${i + 1}. ${nome} — ${numeroIt(q)} ${testo(v.unit_of_measure ?? "pz", 10)} × ${euro(prezzo)}`;
  });
  const aliquote = [...new Set(voci.map((v) => Number(v.vat_rate ?? args.default_vat_rate ?? 0)))];
  const ivaTesto = aliquote.length === 1 ? `IVA ${numeroIt(aliquote[0])}%` : "IVA";
  return {
    cliente,
    numero: voci.length,
    intestazione: `Bozza di preventivo per ${cliente}${args.title ? ` — ${testo(args.title, 80)}` : ""}`,
    righe,
    totali: `Imponibile ${euro(imponibile)} · ${ivaTesto} ${euro(iva)} · Totale ${euro(imponibile + iva)}`,
    totaliBrevi: `imponibile ${euro(imponibile)}, totale ${euro(imponibile + iva)} IVA inclusa`,
  };
}

/** Testo diviso in messaggi da al massimo `max` caratteri, senza spezzare le righe. */
export function aPezzi(righe: string[], max: number): string[] {
  const pezzi: string[] = [];
  let corrente = "";
  for (const r of righe) {
    if (corrente && corrente.length + r.length + 1 > max) { pezzi.push(corrente); corrente = ""; }
    corrente = corrente ? `${corrente}\n${r}` : r;
  }
  if (corrente) pezzi.push(corrente);
  return pezzi;
}
