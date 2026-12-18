/**
 * La catena sopralluogo → pianta → preventivo bagno → render (18/12/2026).
 *
 * Funzioni pure: dalla pianta letta dallo schizzo ricavano le misure del bagno, i campi
 * dell'area del sopralluogo e i dati del preventivatore, così il tecnico non riscrive due
 * volte lo stesso numero. Nessuna legge o scrive il database.
 *
 * Regola: un valore scritto a mano non si sovrascrive mai da soli. Quello che la pianta ha
 * compilato la volta prima si riconosce (`compilati`) e si aggiorna; il resto diventa una
 * domanda («tieni il mio» / «usa la pianta»).
 */
import type { FieldDefinition } from "@/types/surveys";
import type { Apertura, Elemento, Locale, Planimetria, StatoPianta } from "../../../shared/planimetrie/modello.ts";
import { apertureDelLocale, areaPoligono, perimetroPoligono, puntoNelPoligono } from "../../../shared/planimetrie/geometria.ts";

/** Chiave riservata dentro `survey_areas.area_data`: il modello del sopralluogo non la conosce e non la tocca. */
export const CHIAVE_PIANTA_AREA = "_pianta";

export interface AperturaBagno {
  tipo: Apertura["tipo"];
  larghezzaCm: number;
  altezzaCm: number;
  davanzaleCm: number;
  stimata: boolean;
}

export interface ElementoBagno { tipo: string; etichetta: string; larghezzaCm: number; profonditaCm: number }

export interface MisureBagno {
  livelloId: string;
  localeId: string;
  nome: string;
  superficieMq: number;
  perimetroMl: number;
  altezzaM: number;
  /** Ingombro del contorno: serve all'avvio guidato per non ripartire da un quadrato. */
  larghezzaM: number;
  profonditaM: number;
  aperture: AperturaBagno[];
  elementi: ElementoBagno[];
  /** Le misure che la lettura ha stimato e nessuno ha ancora confermato. */
  stimate: { contorno: boolean; altezza: boolean };
}

/** Il collegamento salvato nell'area: quale pianta, quale stanza, cosa ha compilato. */
export interface PiantaDellArea {
  id: string;
  livelloId: string;
  localeId: string;
  superficieMq?: number;
  larghezzaM?: number;
  profonditaM?: number;
  altezzaM?: number;
  /** I valori messi dalla pianta, per chiave del modello: se il campo è ancora questo, non è stato toccato a mano. */
  compilati: Record<string, unknown>;
  /** «Tieni il mio»: il valore della pianta che il tecnico ha già rifiutato per quel campo. Se la pianta cambia, si richiede. */
  tenuti?: Record<string, unknown>;
}

const due = (n: number) => Math.round(n * 100) / 100;
const uno = (n: number) => Math.round(n * 10) / 10;
const stimata = (o: { origine: string; origineMisure?: Record<string, string | undefined> }, campo: string) =>
  (o.origineMisure?.[campo] ?? o.origine) === "stimata";

/** Il bagno della pianta: quello indicato, altrimenti l'unico bagno, altrimenti l'unica stanza. */
export function trovaLocaleBagno(doc: Planimetria, preferito?: { livelloId?: string | null; localeId?: string | null; nome?: string | null }): { livelloId: string; locale: Locale; stato: StatoPianta } | null {
  const tutti = doc.livelli.flatMap((l) => l.fatto.locali.map((locale) => ({ livelloId: l.id, locale, stato: l.fatto })));
  if (!tutti.length) return null;
  const perId = preferito?.localeId ? tutti.find((x) => x.locale.id === preferito.localeId && (!preferito.livelloId || x.livelloId === preferito.livelloId)) : undefined;
  if (perId) return perId;
  const nome = preferito?.nome?.trim().toLocaleLowerCase("it-IT");
  const perNome = nome ? tutti.filter((x) => x.locale.nome.trim().toLocaleLowerCase("it-IT") === nome) : [];
  if (perNome.length === 1) return perNome[0];
  const bagni = tutti.filter((x) => x.locale.destinazione === "bagno");
  if (bagni.length === 1) return bagni[0];
  if (tutti.length === 1) return tutti[0];
  // Più bagni e nessuna indicazione: il più grande, che è quasi sempre quello del rilievo.
  const candidati = bagni.length ? bagni : tutti;
  return [...candidati].sort((a, b) => areaPoligono(b.locale.contorno) - areaPoligono(a.locale.contorno))[0];
}

const NOMI_ELEMENTO: Record<string, string> = {
  wc: "WC", wc_sospeso: "WC sospeso", bidet: "Bidet", bidet_sospeso: "Bidet sospeso", lavabo: "Lavabo", doccia: "Doccia",
  vasca: "Vasca", termoarredo: "Termoarredo", scaldasalviette: "Scaldasalviette", lavatrice: "Lavatrice", mobile_bagno: "Mobile bagno",
};

function etichettaElemento(e: Elemento): string {
  const nome = e.etichetta?.trim() || NOMI_ELEMENTO[e.tipo] || e.tipo.replace(/_/g, " ").replace(/^./, (c) => c.toLocaleUpperCase("it-IT"));
  const misura = /doccia|vasca|termoarredo|scaldasalviette|mobile/i.test(e.tipo) && e.larghezza > 0 && e.profondita > 0
    ? ` ${Math.round(Math.min(e.larghezza, e.profondita))}×${Math.round(Math.max(e.larghezza, e.profondita))}` : "";
  return `${nome}${misura}`;
}

/** Le misure del locale come le dà la pianta (stato di fatto). */
export function misureDelLocale(doc: Planimetria, preferito?: { livelloId?: string | null; localeId?: string | null; nome?: string | null }): MisureBagno | null {
  const trovato = trovaLocaleBagno(doc, preferito);
  if (!trovato || trovato.locale.contorno.length < 3) return null;
  const { livelloId, locale, stato } = trovato;
  const xs = locale.contorno.map((p) => p.x), ys = locale.contorno.map((p) => p.y);
  const aperture = apertureDelLocale(locale, stato).filter((a) => a.stato !== "da_demolire").map((a): AperturaBagno => ({
    tipo: a.tipo, larghezzaCm: Math.round(a.larghezza), altezzaCm: Math.round(a.altezza), davanzaleCm: Math.round(a.davanzale),
    stimata: stimata(a, "larghezza"),
  }));
  const elementi = stato.elementi
    .filter((e) => e.stato !== "da_demolire" && (e.localeId ? e.localeId === locale.id : puntoNelPoligono(e.posizione, locale.contorno)))
    .map((e): ElementoBagno => ({ tipo: e.tipo, etichetta: etichettaElemento(e), larghezzaCm: Math.round(e.larghezza), profonditaCm: Math.round(e.profondita) }));
  return {
    livelloId, localeId: locale.id, nome: locale.nome,
    superficieMq: due(areaPoligono(locale.contorno) / 10_000),
    perimetroMl: due(perimetroPoligono(locale.contorno) / 100),
    altezzaM: due(locale.altezza / 100),
    larghezzaM: due((Math.max(...xs) - Math.min(...xs)) / 100),
    profonditaM: due((Math.max(...ys) - Math.min(...ys)) / 100),
    aperture, elementi,
    stimate: { contorno: stimata(locale, "contorno"), altezza: stimata(locale, "altezza") },
  };
}

export interface RivestimentoBagno { lordoMq: number; detrazioniMq: number; nettoMq: number }

/**
 * Metri quadri di rivestimento: perimetro × altezza del rivestimento, meno la parte di porte
 * e finestre che cade sotto quell'altezza. Una finestra col davanzale sopra il rivestimento
 * non toglie niente; una porta toglie la sua larghezza fino all'altezza del rivestimento.
 */
export function mqRivestimento(perimetroMl: number, altezzaRivestimentoM: number, aperture: ReadonlyArray<Pick<AperturaBagno, "larghezzaCm" | "altezzaCm" | "davanzaleCm">> = []): RivestimentoBagno {
  const perimetro = Number.isFinite(perimetroMl) ? Math.max(0, perimetroMl) : 0;
  const h = Number.isFinite(altezzaRivestimentoM) ? Math.max(0, altezzaRivestimentoM) : 0;
  const lordo = perimetro * h;
  const detrazioni = aperture.reduce((tot, a) => {
    const basso = Math.max(0, a.davanzaleCm) / 100;
    const alto = Math.min(h, (Math.max(0, a.davanzaleCm) + Math.max(0, a.altezzaCm)) / 100);
    return tot + Math.max(0, alto - basso) * Math.max(0, a.larghezzaCm) / 100;
  }, 0);
  const tolte = Math.min(lordo, detrazioni);
  return { lordoMq: uno(lordo), detrazioniMq: uno(tolte), nettoMq: uno(lordo - tolte) };
}

// ─── Pianta → campi dell'area ────────────────────────────────────────────────

type Concetto = "superficie" | "perimetro" | "altezza" | "finestra" | "finestra_larghezza" | "finestra_altezza" | "finestra_davanzale" | "porta_larghezza" | "porta_altezza";

/** Le chiavi dei modelli di sopralluogo per ogni dato: si compila solo quella che il modello ha davvero. */
const CHIAVI: Record<Concetto, string[]> = {
  superficie: ["mq", "superficie_mq", "superficie"],
  perimetro: ["perimetro_ml", "perimetro_m", "perimetro"],
  altezza: ["altezza_soffitto", "altezza_m", "altezza_cm", "altezza"],
  finestra: ["finestra"],
  finestra_larghezza: ["finestra_larghezza", "larghezza_finestra"],
  finestra_altezza: ["finestra_altezza", "altezza_finestra"],
  finestra_davanzale: ["finestra_davanzale", "finestra_altezza_davanzale", "davanzale_finestra", "davanzale"],
  porta_larghezza: ["porta_larghezza", "larghezza_porta", "porta_luce"],
  porta_altezza: ["porta_altezza", "altezza_porta"],
};

const piatti = (campi: FieldDefinition[]): FieldDefinition[] => campi.flatMap((c) => [c, ...piatti(c.nested_fields ?? [])]);

function nellUnita(valoreCm: number, campo: FieldDefinition): number {
  const unita = campo.unit ?? (campo.key.endsWith("_cm") ? "cm" : campo.key.endsWith("_mm") ? "mm" : campo.key.endsWith("_m") ? "m" : "cm");
  return unita === "mm" ? Math.round(valoreCm * 10) : unita === "m" || unita === "ml" ? due(valoreCm / 100) : Math.round(valoreCm);
}

/** I valori che la pianta propone per i campi del modello, già nell'unità del campo. */
export function valoriAreaDallaPianta(misure: MisureBagno, campi: FieldDefinition[]): Array<{ key: string; label: string; valore: unknown }> {
  const tutti = piatti(campi);
  const campoDi = (concetto: Concetto) => CHIAVI[concetto].map((k) => tutti.find((c) => c.key === k)).find(Boolean);
  const finestra = misure.aperture.filter((a) => a.tipo === "finestra" || a.tipo === "portafinestra").sort((a, b) => b.larghezzaCm - a.larghezzaCm)[0];
  const porta = misure.aperture.find((a) => a.tipo === "porta");
  const out: Array<{ key: string; label: string; valore: unknown }> = [];
  const metti = (concetto: Concetto, valore: (campo: FieldDefinition) => unknown) => {
    const campo = campoDi(concetto);
    if (campo) out.push({ key: campo.key, label: campo.label, valore: valore(campo) });
  };
  metti("superficie", () => misure.superficieMq);
  metti("perimetro", () => misure.perimetroMl);
  metti("altezza", (c) => nellUnita(misure.altezzaM * 100, c));
  if (finestra) {
    metti("finestra", () => true);
    metti("finestra_larghezza", (c) => nellUnita(finestra.larghezzaCm, c));
    metti("finestra_altezza", (c) => nellUnita(finestra.altezzaCm, c));
    metti("finestra_davanzale", (c) => nellUnita(finestra.davanzaleCm, c));
  }
  if (porta) {
    metti("porta_larghezza", (c) => nellUnita(porta.larghezzaCm, c));
    metti("porta_altezza", (c) => nellUnita(porta.altezzaCm, c));
  }
  return out;
}

const vuoto = (v: unknown) => v === undefined || v === null || v === "" || v === false;
const uguali = (a: unknown, b: unknown) => {
  if (typeof b === "number") {
    const n = typeof a === "number" ? a : typeof a === "string" && a.trim() ? Number(a.replace(",", ".")) : NaN;
    return Number.isFinite(n) && Math.abs(n - b) < 0.005;
  }
  return a === b;
};

export interface ConflittoCampo { key: string; label: string; attuale: unknown; proposto: unknown }

/**
 * Cosa scrivere nell'area dopo una lettura. `patch` sono i campi vuoti (o compilati dalla
 * pianta la volta prima e mai toccati); `conflitti` i campi scritti a mano con un valore
 * diverso: quelli li decide il tecnico.
 */
export function campiAreaDallaPianta(misure: MisureBagno, campi: FieldDefinition[], dati: Record<string, unknown>, compilatiPrima: Record<string, unknown> = {}, tenuti: Record<string, unknown> = {}): {
  patch: Record<string, unknown>; conflitti: ConflittoCampo[]; compilati: Record<string, unknown>;
} {
  const patch: Record<string, unknown> = {};
  const conflitti: ConflittoCampo[] = [];
  const compilati: Record<string, unknown> = {};
  for (const { key, label, valore } of valoriAreaDallaPianta(misure, campi)) {
    const attuale = dati[key];
    if (uguali(tenuti[key], valore)) continue;
    if (uguali(attuale, valore)) { if (key in compilatiPrima) compilati[key] = valore; continue; }
    const mio = !vuoto(attuale) && !(key in compilatiPrima && uguali(attuale, compilatiPrima[key]));
    if (mio) conflitti.push({ key, label, attuale, proposto: valore });
    else { patch[key] = valore; compilati[key] = valore; }
  }
  return { patch, conflitti, compilati };
}

/** Legge il collegamento salvato nell'area; null se l'area non ha una pianta. */
export function piantaDellArea(areaData: Record<string, unknown> | null | undefined): PiantaDellArea | null {
  const v = areaData?.[CHIAVE_PIANTA_AREA];
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id) return null;
  const numero = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : undefined);
  return {
    id: r.id, livelloId: typeof r.livelloId === "string" ? r.livelloId : "", localeId: typeof r.localeId === "string" ? r.localeId : "",
    superficieMq: numero(r.superficieMq), larghezzaM: numero(r.larghezzaM), profonditaM: numero(r.profonditaM), altezzaM: numero(r.altezzaM),
    compilati: r.compilati && typeof r.compilati === "object" ? r.compilati as Record<string, unknown> : {},
    tenuti: r.tenuti && typeof r.tenuti === "object" ? r.tenuti as Record<string, unknown> : {},
  };
}

/** Il collegamento da salvare nell'area dopo una lettura o una conferma. */
export function collegamentoArea(planimetriaId: string, misure: MisureBagno, compilati: Record<string, unknown>, tenuti: Record<string, unknown> = {}): PiantaDellArea {
  return { tenuti, id: planimetriaId, livelloId: misure.livelloId, localeId: misure.localeId, superficieMq: misure.superficieMq,
    larghezzaM: misure.larghezzaM, profonditaM: misure.profonditaM, altezzaM: misure.altezzaM, compilati };
}

// ─── Sopralluogo / pianta → preventivatore bagni ─────────────────────────────

export const ALTEZZA_RIVESTIMENTO_DI_SERIE_M = 2.1;

export interface DatiBagnoDalRilievo {
  immobile_superficie_mq: number | null;
  perimetro_ml: number | null;
  altezza_rivestimento_m: number | null;
  numero_bagni: number | null;
  note: string | null;
  cantiere_indirizzo: string | null;
  cantiere_citta: string | null;
  cantiere_provincia: string | null;
  cantiere_cap: string | null;
  cliente_id: string | null;
  opportunita_id: string | null;
}

export interface RilievoPerBagno {
  survey: { code?: string | null; address?: string | null; address_number?: string | null; city?: string | null; province?: string | null; zip?: string | null;
    notes?: string | null; contact_id?: string | null; opportunity_id?: string | null };
  /** L'area scelta (il bagno) e quante aree ha il sopralluogo. */
  area?: { name: string; notes?: string | null; area_data?: Record<string, unknown> | null } | null;
  numeroAree?: number;
  campi?: FieldDefinition[];
}

const numeroDa = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** I dati del locale per il wizard: prima la pianta, poi i campi dell'area scritti a mano. */
export function datiBagnoDalRilievo(rilievo: RilievoPerBagno, misure: MisureBagno | null): DatiBagnoDalRilievo {
  const dati = rilievo.area?.area_data ?? {};
  const tutti = piatti(rilievo.campi ?? []);
  const scritto = (concetto: Concetto) => CHIAVI[concetto].map((k) => numeroDa(dati[k])).find((n) => n !== null) ?? null;
  // «H piastrelle» del modello bagno, se c'è: in cm o in metri secondo l'unità del campo.
  const chiaveRivestimento = ["altezza_rivestimento", "altezza_piastrelle", "h_piastrelle", "rivestimento_altezza"].find((k) => numeroDa(dati[k]) !== null);
  const rivestimento = chiaveRivestimento ? (() => {
    const n = numeroDa(dati[chiaveRivestimento])!;
    const unita = tutti.find((c) => c.key === chiaveRivestimento)?.unit;
    return due(unita === "m" ? n : unita === "mm" ? n / 1000 : n > 10 ? n / 100 : n);
  })() : null;
  const via = [rilievo.survey.address, rilievo.survey.address_number].map((s) => s?.trim()).filter(Boolean).join(" ");
  const note = [rilievo.area?.notes, rilievo.survey.notes].map((s) => s?.trim()).filter(Boolean).join("\n");
  return {
    immobile_superficie_mq: misure?.superficieMq ?? scritto("superficie"),
    perimetro_ml: misure?.perimetroMl ?? scritto("perimetro"),
    altezza_rivestimento_m: rivestimento ?? (misure ? Math.min(ALTEZZA_RIVESTIMENTO_DI_SERIE_M, misure.altezzaM) : null),
    numero_bagni: Math.max(1, rilievo.numeroAree ?? 1),
    note: note ? note.slice(0, 4000) : null,
    cantiere_indirizzo: via || null,
    cantiere_citta: rilievo.survey.city?.trim() || null,
    cantiere_provincia: rilievo.survey.province?.trim() || null,
    cantiere_cap: rilievo.survey.zip?.trim() || null,
    cliente_id: rilievo.survey.contact_id ?? null,
    opportunita_id: rilievo.survey.opportunity_id ?? null,
  };
}

/** Riempie solo quello che nel preventivo è ancora vuoto: un dato già scritto resta com'è. */
export function riempiBagnoVuoto<T extends object>(form: T, dati: Partial<DatiBagnoDalRilievo>): T {
  const out = { ...form } as Record<string, unknown>;
  for (const [k, v] of Object.entries(dati)) if (v !== null && v !== undefined && vuoto(out[k])) out[k] = v;
  return out as T;
}

export const CAMPI_LOCALE_BAGNO = ["immobile_superficie_mq", "perimetro_ml", "altezza_rivestimento_m"] as const;

/** I numeri del locale che nel preventivo sono diversi da quelli del rilievo (per «Riallinea»). */
export function differenzeLocale(form: Partial<Record<(typeof CAMPI_LOCALE_BAGNO)[number], number | null>>, dati: DatiBagnoDalRilievo) {
  return CAMPI_LOCALE_BAGNO.flatMap((campo) => {
    const rilievo = dati[campo];
    return rilievo !== null && !uguali(form[campo], rilievo) ? [{ campo, nelPreventivo: form[campo] ?? null, nelRilievo: rilievo }] : [];
  });
}

/**
 * Le indicazioni per il render dal progetto: prodotti e finiture scelti nel preventivo, in
 * una frase per capitolo. Niente prezzi né quantità: al render servono solo i materiali.
 */
export function indicazioniRenderDalPreventivo(voci: ReadonlyArray<{ capitolo_nome?: string | null; descrizione?: string | null }>, massimo = 900): string {
  const perCapitolo = new Map<string, string[]>();
  for (const v of voci) {
    const testo = v.descrizione?.replace(/\s+/g, " ").trim();
    if (!testo) continue;
    const capitolo = v.capitolo_nome?.trim() || "Altro";
    const righe = perCapitolo.get(capitolo) ?? [];
    const breve = testo.length > 110 ? `${testo.slice(0, 107).trimEnd()}…` : testo;
    if (!righe.includes(breve)) righe.push(breve);
    perCapitolo.set(capitolo, righe);
  }
  let out = "";
  for (const [capitolo, righe] of perCapitolo) {
    const riga = `${capitolo}: ${righe.join("; ")}.`;
    if (out.length + riga.length + 1 > massimo) break;
    out += (out ? "\n" : "") + riga;
  }
  return out;
}

// ─── Locale → quantità del computo ───────────────────────────────────────────

export interface QuantitaDalLocale { id: string; tipo: "pavimento" | "rivestimento"; quantita: number }

const E_PAVIMENTO = /paviment|massett/i;
const E_RIVESTIMENTO = /rivestiment|\bparet[ei]\b/i;

/**
 * Le voci a m² del computo che il locale sa riempire: pavimento e rivestimento. Solo quelle
 * ancora SENZA quantità — una quantità già scritta non si tocca — e solo se la voce parla
 * chiaramente dell'uno o dell'altro: «pavimento e rivestimento» insieme resta a chi scrive.
 */
export function quantitaDalLocale(
  voci: ReadonlyArray<{ id: string; descrizione?: string | null; capitolo_nome?: string | null; unita_misura?: string | null; quantita?: number | null }>,
  locale: { pavimentoMq?: number | null; rivestimentoMq?: number | null },
): QuantitaDalLocale[] {
  return voci.flatMap((v): QuantitaDalLocale[] => {
    if (v.unita_misura !== "mq" || (v.quantita ?? 0) > 0) return [];
    // Prima la descrizione; il capitolo decide solo se la descrizione non dice niente.
    const tipoDi = (testo: string) => {
      const pav = E_PAVIMENTO.test(testo), riv = E_RIVESTIMENTO.test(testo);
      return pav === riv ? (pav ? "ambigua" as const : null) : pav ? "pavimento" as const : "rivestimento" as const;
    };
    const tipo = tipoDi(v.descrizione ?? "") ?? tipoDi(v.capitolo_nome ?? "");
    if (!tipo || tipo === "ambigua") return [];
    const quantita = tipo === "pavimento" ? locale.pavimentoMq : locale.rivestimentoMq;
    return quantita && quantita > 0 ? [{ id: v.id, tipo, quantita }] : [];
  });
}

// ─── Collegamento del preventivo bagno ───────────────────────────────────────

export interface CollegamentoBagno { survey_id: string | null; survey_area_id: string | null; planimetria_id: string | null; planimetria_locale_id: string | null }

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const uuid = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);

/** Dai parametri del link («Crea preventivo bagno») o dalla riga del progetto. */
export function leggiCollegamentoBagno(fonte: { get(nome: string): string | null } | Record<string, unknown> | null | undefined): CollegamentoBagno | null {
  if (!fonte) return null;
  const leggi = (url: string, colonna: string) => typeof (fonte as { get?: unknown }).get === "function"
    ? (fonte as { get(nome: string): string | null }).get(url) : (fonte as Record<string, unknown>)[colonna];
  const c: CollegamentoBagno = {
    survey_id: uuid(leggi("sopralluogo", "survey_id")), survey_area_id: uuid(leggi("area", "survey_area_id")),
    planimetria_id: uuid(leggi("pianta", "planimetria_id")),
    planimetria_locale_id: (() => { const v = leggi("locale", "planimetria_locale_id"); return typeof v === "string" && /^[A-Za-z0-9_-]{1,150}$/.test(v) ? v : null; })(),
  };
  return c.survey_id || c.planimetria_id ? c : null;
}

/** Il link che apre il wizard bagni già collegato al sopralluogo e alla pianta. */
export function percorsoNuovoBagno(c: Partial<CollegamentoBagno> & { contact_id?: string | null; opportunity_id?: string | null }): string {
  const q = new URLSearchParams();
  if (c.contact_id) q.set("contact_id", c.contact_id);
  if (c.opportunity_id) q.set("opportunity_id", c.opportunity_id);
  if (c.survey_id) q.set("sopralluogo", c.survey_id);
  if (c.survey_area_id) q.set("area", c.survey_area_id);
  if (c.planimetria_id) q.set("pianta", c.planimetria_id);
  if (c.planimetria_locale_id) q.set("locale", c.planimetria_locale_id);
  return `/azienda/bagni/nuovo${q.size ? `?${q}` : ""}`;
}
