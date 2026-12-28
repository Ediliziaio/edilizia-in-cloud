/**
 * Un'automazione letta come una frase: «Quando succede questo, se vale quest'altro, fai questo» (25/12/2026).
 *
 * Una sola lettura del flusso per l'elenco, i modelli, l'editor e la conferma «Prima di accendere»: chi accende
 * vede ovunque le stesse parole, e i messaggi che partirebbero (a chi, su che canale, con che testo).
 * È solo lettura: non decide niente, non tocca il motore e non legge dati.
 */
import { humanizeTaskStatus } from "@/lib/taskStatuses";
import { ACTION_MAP, TRIGGER_MAP, campiObbligatoriMancanti } from "@/lib/flow-node-catalog";
import { getFieldsForCategory } from "@/types/automationBuilder";
import { CONTACT_VARIABLES, OTHER_VARIABLES } from "./datiDaInserire";
import { AZIONE_IN_FRASE, INIZIO_IN_FRASE } from "./parolePerFrase";

export type NodoFrase = { id?: string; node_type: string; label?: string | null; config_json: Record<string, unknown> | null };
export type CollegamentoFrase = { from_node_id: string; to_node_id: string; label?: string | null };
type Traduci = (frase: string, valori?: Record<string, string | number>) => string;

export type Messaggio = {
  chiave: string;
  canale: "email" | "whatsapp" | "sms" | "chiamata" | "avviso" | "esterno";
  /** A chi arriva, in parole. */
  a: string;
  /** false: resta in azienda, il cliente non riceve niente. */
  fuori: boolean;
  oggetto?: string;
  testo?: string;
  soloConConsenso: boolean;
  /** Il passo di attesa subito prima, in parole. */
  dopo?: string;
};
export type FraseAutomazione = {
  /** null: parte solo quando un'altra automazione ci manda qualcuno. */
  quando: string[] | null;
  se: string[];
  fai: string[];
  /** Le azioni del ramo «No» di una condizione. */
  altrimenti: string[];
  messaggi: Messaggio[];
  /** Cose da sapere prima di accendere. */
  attenzioni: string[];
};

const testo = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const oggetto = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const eUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(v);
const minuscola = (s: string) => (/^[A-ZÀ-Ý][a-zà-ÿ’']/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** L'identificativo della voce di catalogo: ogni origine (editor, modelli, vecchi flussi) lo scrive in un campo diverso. */
export function idVoce(config: Record<string, unknown> | null | undefined): string | null {
  const c = config ?? {};
  for (const id of [c.item_id, c.itemId, c.action_type, c.trigger_type, c.trigger_event]) {
    if (typeof id === "string" && id !== "") return id;
  }
  return null;
}

// Il nome di un campo («preventivo.total» → «Importo (€)»), da tutte le variabili del catalogo e dai campi dei filtri.
let nomiCampi: Map<string, string> | null = null;
export function nomeCampo(campo: string): string {
  if (!nomiCampi) {
    // {{nome}} da solo è la persona: senza questo prenderebbe il nome che ha nelle partenze della piattaforma.
    nomiCampi = new Map([["nome", "Nome"]]);
    for (const cat of ["contact", "opportunity", "appointment", "communication", "system"]) {
      for (const f of getFieldsForCategory(cat)) if (!nomiCampi.has(f.key)) nomiCampi.set(f.key, f.label);
    }
    for (const v of [...CONTACT_VARIABLES, ...OTHER_VARIABLES]) if (!nomiCampi.has(v.key)) nomiCampi.set(v.key, v.label);
    for (const t of Object.values(TRIGGER_MAP)) for (const v of t.outputVariables ?? []) if (!nomiCampi.has(v.id)) nomiCampi.set(v.id, v.label);
  }
  const pulito = campo.replace(/^\{\{\s*|\s*\}\}$/g, "").trim();
  return nomiCampi.get(pulito) ?? nomiCampi.get(pulito.replace(/^(contatto|contact)\./, "")) ?? pulito.split(".").pop()!.replace(/_/g, " ");
}

const OPERATORI: Record<string, string> = {
  uguale: "è", equals: "è", diverso: "non è", not_equals: "non è", contiene: "contiene", contains: "contiene",
  non_contiene: "non contiene", not_contains: "non contiene", inizia_con: "inizia con", starts_with: "inizia con",
  finisce_con: "finisce con", ends_with: "finisce con", vuoto: "è vuoto", is_empty: "è vuoto", non_vuoto: "è compilato", is_not_empty: "è compilato",
  maggiore: "è più di", gt: "è più di", minore: "è meno di", lt: "è meno di",
  maggiore_uguale: "è almeno", gte: "è almeno", minore_uguale: "è al massimo", lte: "è al massimo",
  da_oggi: "è da oggi in poi", prima_di_oggi: "è già passata", oggi: "è oggi", today: "è oggi", yesterday: "è ieri", domani: "è domani",
  is_true: "è sì", is_false: "è no", is_assigned: "è assegnato", is_not_assigned: "non è assegnato",
};
const SENZA_VALORE = new Set(["vuoto", "is_empty", "non_vuoto", "is_not_empty", "da_oggi", "prima_di_oggi", "oggi", "today", "yesterday", "domani", "is_true", "is_false", "is_assigned", "is_not_assigned"]);

function valoreLeggibile(v: unknown): string {
  if (Array.isArray(v)) return v.map(valoreLeggibile).filter(Boolean).join(", ");
  const s = testo(v);
  return eUuid(s) ? "…" : s.replace(/^\{\{\s*([\w.]+)\s*\}\}$/, (_, c) => nomeCampo(c)).replace(/_/g, " ");
}

function criterio(campo: string, operatore: string, valore: unknown, t: Traduci): string {
  const op = t(OPERATORI[operatore] ?? operatore.replace(/_/g, " "));
  const nome = campo.startsWith("custom_field.") ? t("un campo personalizzato") : minuscola(t(nomeCampo(campo)));
  return SENZA_VALORE.has(operatore) ? `${nome} ${op}` : `${nome} ${op} ${valoreLeggibile(valore)}`.trim();
}

function daGruppo(gruppo: unknown, t: Traduci): string {
  const g = oggetto(gruppo);
  const righe = Array.isArray(g.conditions) ? g.conditions : [];
  const pezzi = righe.map((r) => {
    const c = oggetto(r);
    if (Array.isArray(c.conditions)) return daGruppo(c, t);
    return testo(c.field) ? criterio(testo(c.field), testo(c.operator) || "equals", c.value, t) : "";
  }).filter(Boolean);
  return pezzi.join(` ${t(g.logic === "OR" ? "oppure" : "e")} `);
}

function condizione(nodo: NodoFrase, t: Traduci): string {
  const c = nodo.config_json ?? {};
  const righe = Array.isArray(c.condizioni) ? c.condizioni
    : c.condition_field || c.variabile ? [{ campo: c.condition_field ?? c.variabile, operatore: c.condition_operator ?? c.operatore, valore: c.condition_value ?? c.valore }] : [];
  const pezzi = righe.map((r) => { const x = oggetto(r); const campo = testo(x.campo ?? x.variabile); return campo ? criterio(campo, testo(x.operatore) || "uguale", x.valore, t) : ""; }).filter(Boolean);
  return pezzi.join(` ${t(c.operatore_logico === "OR" ? "oppure" : "e")} `) || t("una condizione da completare");
}

/** Le scelte della partenza che restringono i casi: «Solo da questa fonte: Facebook». I giorni stanno già nella frase. */
function restrizioni(id: string, nodo: NodoFrase, t: Traduci): string[] {
  const config = nodo.config_json ?? {};
  // Di un modulo o di una pipeline qui c'è solo il codice: il nome, se c'è, è quello scritto sul passo.
  const nomePasso = testo(nodo.label) && testo(nodo.label) !== TRIGGER_MAP[id]?.label ? ` «${testo(nodo.label)}»` : "";
  const fuori: string[] = [];
  for (const campo of TRIGGER_MAP[id]?.configSchema ?? []) {
    if (["includi_arretrato", "da_importazione", "situazione"].includes(campo.id) || campo.type === "number") continue;
    const v = testo(config[campo.id]);
    if (!v || v === testo(campo.defaultValue) || v === "tutte" || v === "tutti") continue;
    const nome = minuscola(t(campo.label).replace(/\s*\((opzionale|optional)\)/i, "").replace(/^Filtra per /, ""));
    const scelta = campo.options?.find((o) => o.value === v)?.label;
    fuori.push(scelta || !eUuid(v) ? `${nome}: ${minuscola(scelta ? t(scelta) : valoreLeggibile(v))}` : `${nome}${nomePasso}`);
  }
  const filtri = daGruppo(config.trigger_filters ?? config.filters, t);
  if (filtri) fuori.push(filtri);
  return fuori;
}

function partenza(nodo: NodoFrase, t: Traduci): string {
  const c = nodo.config_json ?? {};
  const id = idVoce(c);
  const voce = id ? TRIGGER_MAP[id] : undefined;
  if (id === "situazione_che_dura") {
    const scelta = voce?.configSchema.find((f) => f.id === "situazione")?.options?.find((o) => o.value === c.situazione)?.label;
    if (scelta) return t("{cosa} da almeno {n} giorni", { cosa: minuscola(t(scelta)), n: testo(c.giorni) || 3 });
  }
  const parole = id ? INIZIO_IN_FRASE[id] : undefined;
  if (parole) {
    const [frase, campo, senza] = parole;
    if (!campo) return t(frase);
    const predefinito = voce?.configSchema.find((f) => f.id === campo)?.defaultValue;
    const n = testo(c[campo]) || testo(predefinito);
    return n ? t(frase, { n }) : t(senza ?? frase, { n: "…" });
  }
  return minuscola(voce ? t(voce.label) : testo(nodo.label) || testo(c.label) || t("scegli da dove parte"));
}

/** «3 giorni», «fino alle 09:00»: null se non è impostata (il motore usa un'ora). */
export function durataAttesa(config: Record<string, unknown> | null | undefined, t: Traduci): string {
  const c = config ?? {};
  if (c.delay_tipo === "fino_a" && testo(c.delay_orario)) return t("alle {ora}", { ora: testo(c.delay_orario) });
  if (c.delay_tipo === "prima_appuntamento") return t("{n} ore prima dell'appuntamento", { n: testo(c.delay_ore ?? c.ore) || 24 });
  const unita: Record<string, [string, string]> = {
    secondi: ["{n} secondo", "{n} secondi"], minuti: ["{n} minuto", "{n} minuti"], ore: ["{n} ora", "{n} ore"],
    giorni: ["{n} giorno", "{n} giorni"], settimane: ["{n} settimana", "{n} settimane"],
  };
  const dice = (n: number, u: string) => t(unita[u][n === 1 ? 0 : 1], { n });
  const inglese: Record<string, string> = { minutes: "minuti", hours: "ore", days: "giorni" };
  const durata = Number(c.delay_durata ?? c.delay_value);
  const u = testo(c.delay_unita) || inglese[testo(c.delay_unit)] || "giorni";
  if (durata > 0 && unita[u]) return dice(durata, u);
  const parti = (["giorni", "ore", "minuti"] as const).filter((k) => Number(c[k]) > 0).map((k) => dice(Number(c[k]), k));
  return parti.length ? parti.join(" ") : dice(1, "ore");
}

const CANALI: Record<string, Messaggio["canale"]> = {
  invia_email: "email", invia_email_admin_azienda: "email", invia_whatsapp: "whatsapp", invia_whatsapp_locale: "whatsapp",
  invia_whatsapp_locale_azienda: "whatsapp", invia_sms: "sms", chiama_ai: "chiamata", notifica_interna: "avviso",
  invia_notifica_inapp: "avviso", invia_notifica_team_admin: "avviso", drip_sequenza: "email", chiama_webhook: "esterno",
};

function destinatario(grezzo: string, t: Traduci): string {
  if (!grezzo) return t("a chi ha fatto partire l'automazione");
  const variabile = /^\{\{\s*([\w.]+)\s*\}\}$/.exec(grezzo)?.[1];
  if (!variabile) return grezzo.includes("{{") ? conSegnaposto(grezzo, t) : grezzo;
  const radice = variabile.split(".")[0];
  if (["contatto", "contact", "email", "phone"].includes(radice)) return t("il contatto");
  if (["dipendente", "candidato", "fornitore"].includes(radice)) return t(({ dipendente: "il dipendente", candidato: "il candidato", fornitore: "il fornitore" } as Record<string, string>)[radice]);
  if (/client|cliente/.test(variabile) || ["fattura", "preventivo", "ordine", "commessa", "cantiere", "appuntamento", "opportunita"].includes(radice)) return t("il cliente");
  return `[${t(nomeCampo(variabile))}]`;
}

/** «Gentile {{contatto.first_name}}» → «Gentile [Nome]»: si vede cosa verrà riempito, senza inventare un cliente. */
export function conSegnaposto(testoGrezzo: string, t: Traduci): string {
  return testoGrezzo.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, c) => `[${t(nomeCampo(c))}]`);
}

function messaggioDi(nodo: NodoFrase, chiave: string, dopo: string | undefined, t: Traduci): Messaggio | null {
  const c = nodo.config_json ?? {};
  const id = idVoce(c) ?? "";
  const canale = CANALI[id];
  if (!canale) return null;
  const interno = canale === "avviso";
  // «Notifica interna» può anche scrivere a un indirizzo esterno: se c'è, è quello che conta.
  const grezzo = testo(c.destinatario ?? c.to ?? c.numero ?? c.phone ?? c.numero_telefono ?? c.email ?? (canale === "esterno" ? c.url : ""));
  const corpo = testo(c.corpo ?? c.email_body ?? c.messaggio ?? c.testo ?? c.prompt);
  const senzaHtml = corpo.replace(/<br\s*\/?>|<\/(p|div|li|h\d)>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const modello = testo(c.modello_whatsapp);
  return {
    chiave, canale, fuori: !interno,
    a: interno && !grezzo ? t("i colleghi scelti nel passo") : destinatario(grezzo, t),
    oggetto: conSegnaposto(testo(c.oggetto ?? c.email_subject ?? (interno ? c.titolo : "")), t) || undefined,
    testo: senzaHtml ? conSegnaposto(senzaHtml, t) : modello ? t("Modello WhatsApp «{nome}»", { nome: modello }) : testo(c.modello_id) ? t("Il testo è quello del modello scelto nel passo.") : undefined,
    soloConConsenso: c.solo_con_consenso === true || c.solo_con_consenso === "true",
    dopo,
  };
}

/** Una voce ripetuta si conta: «invia 3 email». */
function raggruppa(voci: string[]): string[] {
  const conta = new Map<string, number>();
  for (const v of voci) conta.set(v, (conta.get(v) ?? 0) + 1);
  return [...conta].map(([v, n]) => (n > 1 ? `${v} (×${n})` : v));
}

export function leggiAutomazione(nodi: NodoFrase[], collegamenti: CollegamentoFrase[], t: Traduci): FraseAutomazione {
  const partenze = nodi.filter((n) => n.node_type === "trigger");
  // Si segue il disegno: l'ordine dei passi è quello dei collegamenti, e chi sta dopo un «No» va in «altrimenti».
  const perId = new Map(nodi.filter((n) => n.id).map((n) => [n.id!, n]));
  const ordine: { nodo: NodoFrase; no: boolean; dopo?: string }[] = [];
  const visti = new Set<NodoFrase>();
  const segui = (nodo: NodoFrase | undefined, no: boolean, attesa: string | undefined) => {
    if (!nodo || visti.has(nodo) || nodo.node_type === "note" || idVoce(nodo.config_json) === "note" || nodo.node_type === "end") return;
    visti.add(nodo);
    ordine.push({ nodo, no, dopo: attesa });
    const poi = nodo.node_type === "delay" ? durataAttesa(nodo.config_json, t) : nodo.node_type === "action" ? undefined : attesa;
    for (const c of collegamenti.filter((x) => x.from_node_id === nodo.id)) {
      const ramoNo = nodo.node_type === "condition" && /^(no|false|falso)$/i.test((c.label ?? "").trim());
      segui(perId.get(c.to_node_id), no || ramoNo, poi);
    }
  };
  partenze.forEach((n) => segui(n, false, undefined));
  nodi.forEach((n) => segui(n, false, undefined));

  const fai: string[] = [], altrimenti: string[] = [], se: string[] = [], messaggi: Messaggio[] = [], attenzioni: string[] = [];
  const arretrato = t("Appena accesa parte anche per i casi già aperti, non solo per quelli nuovi.");
  const importati = t("Parte anche per gli elementi importati da file: un'importazione può farne partire centinaia insieme.");
  ordine.forEach(({ nodo, no, dopo }, i) => {
    const c = nodo.config_json ?? {};
    const id = idVoce(c) ?? "";
    if (nodo.node_type === "trigger") {
      se.push(...restrizioni(id, nodo, t));
      if ((c.includi_arretrato === true || c.includi_arretrato === "true") && !attenzioni.includes(arretrato)) attenzioni.push(arretrato);
      if (c.da_importazione === "si" && !attenzioni.includes(importati)) attenzioni.push(importati);
    } else if (nodo.node_type === "condition") se.push(condizione(nodo, t));
    else if (nodo.node_type === "action") {
      const voce = ACTION_MAP[id];
      const nome = AZIONE_IN_FRASE[id] ? t(AZIONE_IN_FRASE[id]) : minuscola(voce ? t(voce.label) : testo(nodo.label) || t("un'azione da scegliere"));
      if (id !== "end_automation") (no ? altrimenti : fai).push(dopo ? t("dopo {tempo} {azione}", { tempo: dopo, azione: nome }) : nome);
      const m = messaggioDi(nodo, nodo.id ?? String(i), dopo, t);
      if (m) messaggi.push(m);
    }
  });
  return {
    quando: partenze.length ? partenze.map((n) => partenza(n, t)) : null,
    se: [...new Set(se)], fai: raggruppa(fai), altrimenti: raggruppa(altrimenti), messaggi, attenzioni,
  };
}

/**
 * La riga sotto il nome di un passo, nel disegno e nella vista da telefono: cosa farà, coi valori scelti. Vuota se
 * non c'è ancora niente da dire.
 */
export function riassuntoPasso(nodo: NodoFrase, t: Traduci): string {
  const c = nodo.config_json ?? {};
  const id = idVoce(c) ?? "";
  if (nodo.node_type === "trigger") return restrizioni(id, nodo, t).join(", ");
  if (nodo.node_type === "delay") return minuscola(durataAttesa(c, t));
  if (nodo.node_type === "condition") return Array.isArray(c.condizioni) || c.variabile || c.condition_field ? condizione(nodo, t) : "";
  if (nodo.node_type === "split") return String(c.percentuali || "50,50").split(",").map((p, i) => `${String.fromCharCode(65 + i)}: ${p.trim()}%`).join(" · ");
  const m = messaggioDi(nodo, "", undefined, t);
  if (m) {
    const cosa = m.oggetto || m.testo?.split("\n").find((r) => r.trim());
    if (!cosa) return "";
    return m.a === destinatario("", t) ? `«${cosa.trim()}»` : t("A {chi}: «{testo}»", { chi: m.a, testo: cosa.trim() });
  }
  const scelte: string[] = [];
  for (const campo of ACTION_MAP[id]?.configSchema ?? []) {
    const v = c[campo.id];
    const scritto = campo.options?.find((o) => o.value === v)?.label
      // Gli stati aggiunti dall'azienda non stanno nel catalogo: si legge il nome, non il codice.
      ?? (id === "aggiorna_task" && campo.id === "stato" && typeof v === "string" && v ? humanizeTaskStatus(v) : undefined);
    const leggibile = scritto ? t(scritto) : Array.isArray(v) ? v.filter((x) => typeof x === "string" && !eUuid(x)).join(", ") : conSegnaposto(testo(v), t);
    if (!leggibile || eUuid(leggibile) || (campo.defaultValue !== undefined && v === campo.defaultValue)) continue;
    scelte.push(leggibile);
    if (scelte.length === 2) break;
  }
  return scelte.join(" · ");
}

/** «Quando» che apre la frase (non la domanda «Quando?», che in altre lingue è un'altra parola). */
export const parolaQuando = (t: Traduci) => t("Quando {cosa}", { cosa: "" }).trim();

/** La frase intera su una riga: per l'elenco, il suggerimento al passaggio e la ricerca. */
export function fraseIntera(f: FraseAutomazione, t: Traduci): string {
  const quando = f.quando ? t("Quando {cosa}", { cosa: f.quando.join(` ${t("oppure")} `) }) : t("Quando un'altra automazione ci manda qualcuno");
  const se = f.se.length ? `, ${t("se")} ${f.se.join(", ")}` : "";
  const fai = f.fai.length ? `: ${f.fai.join(", ")}` : "";
  const altrimenti = f.altrimenti.length ? `; ${t("altrimenti")} ${f.altrimenti.join(", ")}` : "";
  return `${quando}${se}${fai}${altrimenti}`;
}

/** Cosa manca prima di poter accendere (campi obbligatori vuoti), una riga per passo. */
export function campiVuoti(nodi: NodoFrase[], t: Traduci): string[] {
  return nodi.flatMap((n) => {
    const id = idVoce(n.config_json);
    if (!id || n.node_type === "note") return [];
    const mancano = campiObbligatoriMancanti(id, n.config_json ?? {});
    return mancano.length ? [`${testo(n.label) || t(ACTION_MAP[id]?.label ?? TRIGGER_MAP[id]?.label ?? id)}: ${mancano.map((f) => t(f.label)).join(", ")}`] : [];
  });
}

const GIORNI = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
const A_CHI: Record<string, string> = { all_workers: "tutti gli operai", all_company_admins: "tutti gli amministratori", role: "tutti i dipendenti" };
const CANALE_PROGRAMMATO: Record<string, [Messaggio["canale"], string]> = {
  silvio_chat: ["avviso", "nella chat"], telegram: ["avviso", "su Telegram"], whatsapp: ["whatsapp", "su WhatsApp"], email: ["email", "per email"],
};

/** Un messaggio programmato («ogni mattina alle 7 agli operai») non ha passi: la frase si legge dall'orario scelto. */
export function leggiProgrammata(config: unknown, t: Traduci): FraseAutomazione {
  const c = oggetto(config), a = oggetto(c.target), modello = oggetto(c.template);
  const [minuto, ora, giorno, , settimana] = testo(c.cron).split(/\s+/);
  const alle = /^\d+$/.test(ora ?? "") && /^\d+$/.test(minuto ?? "") ? `${ora.padStart(2, "0")}:${minuto.padStart(2, "0")}` : "";
  const quando = !alle ? t("arriva l'orario programmato ({cron})", { cron: testo(c.cron) || "…" })
    : settimana === "1-5" ? t("sono le {ora}, dal lunedì al venerdì", { ora: alle })
    : /^[0-6]$/.test(settimana ?? "") ? t("è {giorno} alle {ora}", { giorno: t(GIORNI[Number(settimana)]), ora: alle })
    : /^\d+$/.test(giorno ?? "") ? t("è il giorno {giorno} del mese, alle {ora}", { giorno, ora: alle })
    : settimana === "*" && giorno === "*" ? t("sono le {ora}, ogni giorno", { ora: alle })
    : t("arriva l'orario programmato ({cron})", { cron: testo(c.cron) });
  const chi = t(A_CHI[testo(a.type)] ?? "le persone scelte");
  const canali = (Array.isArray(c.channels) ? c.channels : []).map((x) => testo(oggetto(x).type)).filter((x) => CANALE_PROGRAMMATO[x]);
  const scritto = modello.mode === "ai_generated" ? t("Lo scrive l'AI ogni volta, con queste istruzioni: {testo}", { testo: testo(modello.ai_prompt) }) : testo(modello.body);
  return {
    quando: [quando], se: [], altrimenti: [], attenzioni: [],
    fai: [t("manda un messaggio a {chi}", { chi }) + (canali.length ? ` ${canali.map((x) => t(CANALE_PROGRAMMATO[x][1])).join(` ${t("oppure")} `)}` : "")],
    messaggi: canali.map((x) => ({ chiave: x, canale: CANALE_PROGRAMMATO[x][0], fuori: false, a: chi, testo: scritto.replace(/\{(\w+)\}/g, (_, v) => `[${v.replace(/_/g, " ")}]`), soloConConsenso: false })),
  };
}

/** La riga di un messaggio programmato nell'elenco: quando, a chi e dove, con le stesse parole della finestra di creazione. */
export function rigaProgrammata(config: unknown, t: Traduci): string {
  const f = leggiProgrammata(config, t);
  const c = oggetto(config), a = oggetto(c.target);
  const quando = (f.quando ?? []).join(" ");
  const ruolo = testo(a.type) === "role" && testo(a.value) !== "employee" ? testo(a.value) : "";
  const chi = ruolo || t(A_CHI[testo(a.type)] ?? "le persone scelte");
  const canali = (Array.isArray(c.channels) ? c.channels : []).map((x) => testo(oggetto(x).type)).filter((x) => CANALE_PROGRAMMATO[x]);
  return [quando.charAt(0).toUpperCase() + quando.slice(1), chi, canali.map((x) => t(CANALE_PROGRAMMATO[x][1])).join(` ${t("oppure")} `) || "—"].join(" · ");
}
