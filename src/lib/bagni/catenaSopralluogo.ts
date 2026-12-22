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
import type { ElementTypeDefinition, FieldDefinition } from "@/types/surveys";
import { prospettiDelLocale } from "@/lib/planimetrie/prospettoInterno";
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
  /** La parete del locale su cui sta («A» = quella con la porta, poi in senso orario) e la distanza dallo spigolo sinistro, guardandola da dentro. */
  parete?: string;
  distanzaSpigoloCm?: number;
}

/** Una parete del locale, con la lettera del rilievo: A è quella con la porta, le altre seguono in senso orario. */
export interface PareteBagno { lettera: string; lunghezzaCm: number; obliqua: boolean }

export interface ZonaRivestitaBagno { larghezzaCm: number; daCm: number; aCm: number; vani: Array<{ larghezzaCm: number; daCm: number; aCm: number }> }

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
  /** Le pareti nell'ordine del rilievo. Assenti se il contorno non si lascia dividere in pareti. */
  pareti?: PareteBagno[];
  /** Altezza del rivestimento scritta sulla pianta (`finiture.rivestimento.altezza`), se c'è. */
  rivestimentoAltezzaCm?: number | null;
  /** Zone rivestite con una loro altezza (la doccia a 240 sopra una fascia a 120), coi vani che cadono dentro. */
  zoneRivestimento?: ZonaRivestitaBagno[];
  /** Le misure che la lettura ha stimato e nessuno ha ancora confermato. */
  stimate: { contorno: boolean; altezza: boolean; rivestimento?: boolean };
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
  /** Lo stesso per i campi degli elementi dell'ambiente («Rilievo del locale», «Rivestimenti»…), per chiave `elemento.campo`. */
  compilatiElementi?: Record<string, unknown>;
  tenutiElementi?: Record<string, unknown>;
}

const due = (n: number) => Math.round(n * 100) / 100;
const uno = (n: number) => Math.round(n * 10) / 10 + 0;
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
  // Le pareti come le numera il prospetto: A è quella con la porta, poi in senso orario; `u` parte dallo spigolo sinistro.
  let prospetti: ReturnType<typeof prospettiDelLocale> = [];
  try { prospetti = prospettiDelLocale(locale, stato, { soloPuntiEspliciti: true }); } catch { /* contorno che non si divide in pareti: restano le sole misure */ }
  const sullaParete = (id: string) => prospetti
    .flatMap((p) => p.aperture.filter((a) => a.id === id).map((a) => ({ parete: p.parete.lettera, da: a.u1, tratto: a.u2 - a.u1 })))
    .sort((a, b) => b.tratto - a.tratto)[0];
  const aperture = apertureDelLocale(locale, stato).filter((a) => a.stato !== "da_demolire").map((a): AperturaBagno => {
    const dove = sullaParete(a.id);
    return {
      tipo: a.tipo, larghezzaCm: uno(a.larghezza), altezzaCm: uno(a.altezza), davanzaleCm: uno(a.davanzale),
      stimata: stimata(a, "larghezza"),
      ...(dove ? { parete: dove.parete, distanzaSpigoloCm: uno(Math.max(0, dove.da)) } : {}),
    };
  });
  const rivestimento = locale.finiture?.rivestimento;
  const zone = prospetti.flatMap((p) => p.rivestimento.filter((r) => r.id !== "fascia").map((r): ZonaRivestitaBagno => ({
    larghezzaCm: uno(r.u2 - r.u1), daCm: uno(r.z1), aCm: uno(r.z2),
    vani: p.aperture.flatMap((a) => { const l = Math.min(a.u2, r.u2) - Math.max(a.u1, r.u1); return l > 0 ? [{ larghezzaCm: uno(l), daCm: uno(a.z1), aCm: uno(a.z2) }] : []; }),
  })));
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
    ...(prospetti.length ? { pareti: prospetti.map((p): PareteBagno => ({ lettera: p.parete.lettera, lunghezzaCm: uno(p.parete.lunghezza), obliqua: p.parete.obliqua })) } : {}),
    ...(zone.length ? { zoneRivestimento: zone } : {}),
    rivestimentoAltezzaCm: rivestimento && rivestimento.altezza > 0 ? uno(rivestimento.altezza) : null,
    stimate: { contorno: stimata(locale, "contorno"), altezza: stimata(locale, "altezza"), ...(rivestimento?.origine === "stimata" ? { rivestimento: true } : {}) },
  };
}

export interface RivestimentoBagno { lordoMq: number; detrazioniMq: number; nettoMq: number }

/**
 * Metri quadri di rivestimento: perimetro × altezza del rivestimento, meno la parte di porte
 * e finestre che cade sotto quell'altezza. Una finestra col davanzale sopra il rivestimento
 * non toglie niente; una porta toglie la sua larghezza fino all'altezza del rivestimento.
 * Una zona più alta della fascia (la doccia) aggiunge solo la parte che sta sopra: sono gli stessi m² delle schede.
 */
export function mqRivestimento(perimetroMl: number, altezzaRivestimentoM: number, aperture: ReadonlyArray<Pick<AperturaBagno, "larghezzaCm" | "altezzaCm" | "davanzaleCm">> = [], zone: ReadonlyArray<ZonaRivestitaBagno> = []): RivestimentoBagno {
  const perimetro = Number.isFinite(perimetroMl) ? Math.max(0, perimetroMl) : 0;
  const h = Number.isFinite(altezzaRivestimentoM) ? Math.max(0, altezzaRivestimentoM) : 0;
  // Di ogni zona conta la fascia sopra h; un vano che ci cade dentro toglie anche lì.
  const sopra = zone.map((z) => {
    const da = Math.max(h, z.daCm / 100), a = z.aCm / 100;
    return { mq: Math.max(0, a - da) * z.larghezzaCm / 100, vani: z.vani.reduce((t, v) => t + Math.max(0, Math.min(a, v.aCm / 100) - Math.max(da, v.daCm / 100)) * v.larghezzaCm / 100, 0) };
  });
  const lordo = perimetro * h + sopra.reduce((t, z) => t + z.mq, 0);
  const detrazioni = aperture.reduce((tot, a) => {
    const basso = Math.max(0, a.davanzaleCm) / 100;
    const alto = Math.min(h, (Math.max(0, a.davanzaleCm) + Math.max(0, a.altezzaCm)) / 100);
    return tot + Math.max(0, alto - basso) * Math.max(0, a.larghezzaCm) / 100;
  }, 0) + sopra.reduce((t, z) => t + z.vani, 0);
  const tolte = Math.min(lordo, detrazioni);
  return { lordoMq: due(lordo), detrazioniMq: due(tolte), nettoMq: due(lordo - tolte) };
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

export interface ConflittoCampo {
  key: string; label: string; attuale: unknown; proposto: unknown;
  /** Il tipo di elemento dell'ambiente a cui appartiene il campo; assente = campo dell'ambiente. */
  elemento?: string;
}

/**
 * La regola, una sola per ambiente ed elementi: `tenuto` = il tecnico ha già detto «tieni il mio»
 * a questo valore; `uguale` = c'è già; `conflitto` = scritto a mano e diverso; `scrivi` = vuoto,
 * oppure compilato dalla pianta la volta prima e mai toccato.
 */
function esitoCampo(key: string, attuale: unknown, valore: unknown, compilatiPrima: Record<string, unknown>, tenuti: Record<string, unknown>): "tenuto" | "uguale" | "conflitto" | "scrivi" {
  if (uguali(tenuti[key], valore)) return "tenuto";
  if (uguali(attuale, valore)) return "uguale";
  return !vuoto(attuale) && !(key in compilatiPrima && uguali(attuale, compilatiPrima[key])) ? "conflitto" : "scrivi";
}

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
    const esito = esitoCampo(key, attuale, valore, compilatiPrima, tenuti);
    if (esito === "uguale" && key in compilatiPrima) compilati[key] = valore;
    else if (esito === "conflitto") conflitti.push({ key, label, attuale, proposto: valore });
    else if (esito === "scrivi") { patch[key] = valore; compilati[key] = valore; }
  }
  if (!misure.aperture.some(a => a.tipo === "finestra" || a.tipo === "portafinestra")) {
    const chiavi = [...CHIAVI.finestra, ...CHIAVI.finestra_larghezza, ...CHIAVI.finestra_altezza, ...CHIAVI.finestra_davanzale];
    for (const { key, label } of piatti(campi)) {
      if (!chiavi.includes(key) || !daRimuovere(key, dati[key], compilatiPrima, tenuti)) continue;
      compilati[key] = compilatiPrima[key];
      conflitti.push({ key, label, attuale: dati[key], proposto: null });
    }
  }
  return { patch, conflitti, compilati };
}

// ─── Pianta → elementi dell'ambiente («Rilievo del locale», «Rivestimenti»…) ─

/** Il tipo di elemento come lo descrive il modello del sopralluogo: bastano chiave, nome e campi. */
export type TipoElementoModello = Pick<ElementTypeDefinition, "key" | "label" | "sections">;
/** Un elemento salvato nell'ambiente (`survey_elements`). */
export interface ElementoDelRilievo { id?: string; element_type: string; values?: Record<string, unknown> | null }

export interface ValoreElemento {
  /** Tipo di elemento del modello («rilievo_locale», «rivestimenti»…). */
  elemento: string;
  etichettaElemento: string;
  key: string;
  label: string;
  valore: unknown;
  /** Viene da una misura che la lettura ha stimato: va confermata sul posto. */
  stimato: boolean;
}

/** La chiave con cui il collegamento ricorda un campo di un elemento. */
export const chiaveElemento = (elemento: string, key: string) => `${elemento}.${key}`;

/** Più fine di `nellUnita`: un vano da 83,5 cm resta 83,5 nel rilievo tecnico. */
function nellUnitaFine(valoreCm: number, campo: FieldDefinition): number {
  return campo.unit === "mm" ? Math.round(valoreCm * 10) : campo.unit === "m" || campo.unit === "ml" ? due(valoreCm / 100) : uno(valoreCm);
}

const ELEMENTO_RILIEVO = "rilievo_locale";
const ELEMENTO_RIVESTIMENTI = "rivestimenti";
const ELEMENTO_OPERE = "opere_murarie";
/** L'altezza del rivestimento che c'è adesso: nel modello bagno sta in «Opere murarie e finiture», in cm. */
const CHIAVI_RIVESTIMENTO_ELEMENTO = ["rivestimento_altezza_attuale", "altezza_rivestimento", "altezza_piastrelle", "h_piastrelle", "rivestimento_altezza"];

/**
 * I valori che la pianta propone per gli elementi dell'ambiente, già nell'unità di ogni campo.
 * Si propone solo la chiave che il modello ha davvero: un modello senza «Rilievo del locale»
 * non riceve niente. Parete A è quella con la porta, le altre in senso orario; le distanze
 * sono dallo spigolo sinistro guardando la parete.
 */
export function valoriElementiDallaPianta(misure: MisureBagno, tipi: ReadonlyArray<TipoElementoModello>): ValoreElemento[] {
  const campiDi = new Map(tipi.map((t) => [t.key, piatti((t.sections ?? []).flatMap((s) => s.fields ?? []))] as const));
  /** Il campo nel tipo indicato, altrimenti nel primo tipo del modello che ha quella chiave. */
  const trova = (key: string, preferito: string) => {
    for (const tipo of [...tipi.filter((t) => t.key === preferito), ...tipi.filter((t) => t.key !== preferito)]) {
      const campo = campiDi.get(tipo.key)?.find((c) => c.key === key);
      if (campo) return { tipo, campo };
    }
    return null;
  };
  const out: ValoreElemento[] = [];
  const metti = (preferito: string, key: string, valore: (campo: FieldDefinition) => unknown, stimato: boolean, ancheZero = false) => {
    const trovato = trova(key, preferito);
    if (!trovato) return;
    const v = valore(trovato.campo);
    if (v === null || v === undefined || v === "" || (typeof v === "number" && !(Number.isFinite(v) && (v > 0 || (ancheZero && v === 0))))) return;
    // Zero vale solo per le distanze: un vano attaccato allo spigolo è una misura, non un campo vuoto.
    // Una scelta fuori dalle opzioni del modello (parete «E» dove ci sono solo A–D) non si scrive.
    const opzioni = trovato.campo.options;
    if (opzioni?.length && typeof v === "string" && !opzioni.some((o) => o.value === v)) return;
    out.push({ elemento: trovato.tipo.key, etichettaElemento: trovato.tipo.label, key, label: trovato.campo.label, valore: v, stimato });
  };

  const pareti = misure.pareti ?? [];
  const dritte = pareti.every((p) => !p.obliqua);
  const contorno = misure.stimate.contorno;
  if (pareti.length >= 3) metti(ELEMENTO_RILIEVO, "forma_locale", () => (pareti.length === 4 && dritte ? "rettangolare" : pareti.length === 6 && dritte ? "a_l" : "irregolare"), contorno);
  for (const p of pareti.slice(0, 4)) metti(ELEMENTO_RILIEVO, `parete_${p.lettera.toLowerCase()}_lunghezza`, (c) => nellUnitaFine(p.lunghezzaCm, c), contorno);
  if (pareti.length > 4) metti(ELEMENTO_RILIEVO, "altre_pareti", () => pareti.slice(4).map((p) => `${p.lettera} ${String(p.lunghezzaCm).replace(".", ",")}`).join(" · "), contorno);
  metti(ELEMENTO_RILIEVO, "altezza_locale", (c) => nellUnitaFine(misure.altezzaM * 100, c), misure.stimate.altezza);

  const porta = misure.aperture.find((a) => a.tipo === "porta" && a.parete === "A") ?? misure.aperture.find((a) => a.tipo === "porta");
  if (porta) {
    metti(ELEMENTO_RILIEVO, "porta_larghezza", (c) => nellUnitaFine(porta.larghezzaCm, c), porta.stimata);
    metti(ELEMENTO_RILIEVO, "porta_altezza", (c) => nellUnitaFine(porta.altezzaCm, c), porta.stimata);
    // La distanza vale solo se la porta sta davvero sulla parete A: è da lì che il modello la misura.
    if (porta.parete === "A" && porta.distanzaSpigoloCm !== undefined) metti(ELEMENTO_RILIEVO, "porta_distanza_spigolo", (c) => nellUnitaFine(porta.distanzaSpigoloCm!, c), porta.stimata, true);
  }
  const finestra = misure.aperture.filter((a) => a.tipo === "finestra" || a.tipo === "portafinestra").sort((a, b) => b.larghezzaCm - a.larghezzaCm)[0];
  if (finestra) {
    metti(ELEMENTO_RILIEVO, "finestra_presente", () => true, finestra.stimata);
    if (finestra.parete) metti(ELEMENTO_RILIEVO, "fin_parete", () => finestra.parete, finestra.stimata);
    metti(ELEMENTO_RILIEVO, "fin_larghezza", (c) => nellUnitaFine(finestra.larghezzaCm, c), finestra.stimata);
    metti(ELEMENTO_RILIEVO, "fin_altezza", (c) => nellUnitaFine(finestra.altezzaCm, c), finestra.stimata);
    metti(ELEMENTO_RILIEVO, "fin_altezza_davanzale", (c) => nellUnitaFine(finestra.davanzaleCm, c), finestra.stimata);
    // Su una parete oltre la D (locale irregolare) il modello non ha dove dire quale: la distanza da sola ingannerebbe.
    if (finestra.parete && "ABCD".includes(finestra.parete) && finestra.distanzaSpigoloCm !== undefined) metti(ELEMENTO_RILIEVO, "fin_distanza_spigolo", (c) => nellUnitaFine(finestra.distanzaSpigoloCm!, c), finestra.stimata, true);
  }

  // Rivestimenti: il pavimento è la superficie; le pareti sono perimetro × altezza, tolte porte e finestre.
  const hRivestimento = misure.rivestimentoAltezzaCm && misure.rivestimentoAltezzaCm > 0 ? misure.rivestimentoAltezzaCm : null;
  const rivStimato = contorno || !!misure.stimate.rivestimento;
  metti(ELEMENTO_RIVESTIMENTI, "pavimento_mq", () => misure.superficieMq, contorno);
  metti(ELEMENTO_RIVESTIMENTI, "pareti_mq_totali", () => mqRivestimento(misure.perimetroMl, misure.altezzaM, misure.aperture).nettoMq, contorno || misure.stimate.altezza);
  if (hRivestimento) {
    // Senza un'altezza scritta sulla pianta i metri quadri da rivestire non si inventano: restano al tecnico.
    metti(ELEMENTO_RIVESTIMENTI, "pareti_mq_rivestire", () => mqRivestimento(misure.perimetroMl, Math.min(hRivestimento / 100, misure.altezzaM), misure.aperture, misure.zoneRivestimento).nettoMq, rivStimato);
    const chiave = CHIAVI_RIVESTIMENTO_ELEMENTO.find((k) => trova(k, ELEMENTO_OPERE));
    if (chiave) metti(ELEMENTO_OPERE, chiave, (c) => nellUnitaFine(hRivestimento, c), !!misure.stimate.rivestimento);
  }
  return out;
}

// La scomparsa di una misura non autorizza la cancellazione. Riproporla
// finché non viene accettata, conservando solo i valori ancora automatici.
function daRimuovere(key: string, attuale: unknown, prima: Record<string, unknown>, tenuti: Record<string, unknown>) {
  return key in prima && prima[key] != null && tenuti[key] !== null && uguali(attuale, prima[key]);
}

export interface ScritturaElemento {
  /** Tipo di elemento del modello. */
  elemento: string;
  /** L'elemento dell'ambiente da aggiornare; null = non c'è ancora e va creato. */
  elementoId: string | null;
  patch: Record<string, unknown>;
}

/**
 * Cosa scrivere negli elementi dell'ambiente dopo una lettura, con la stessa regola dei campi
 * dell'ambiente: si scrive il campo vuoto (o compilato dalla pianta e mai toccato), un valore
 * scritto a mano e diverso è un conflitto. `forza` sono i campi per cui il tecnico ha scelto
 * «Usa la pianta». Le chiavi di `compilatiPrima`, `tenuti`, `forza` e `compilati` sono `elemento.campo`.
 */
export function campiElementiDallaPianta(
  misure: MisureBagno, tipi: ReadonlyArray<TipoElementoModello>, elementi: ReadonlyArray<ElementoDelRilievo>,
  compilatiPrima: Record<string, unknown> = {}, tenuti: Record<string, unknown> = {}, forza: Record<string, unknown> = {},
): { scritture: ScritturaElemento[]; conflitti: ConflittoCampo[]; compilati: Record<string, unknown>; campi: number; stimati: number } {
  const scritture = new Map<string, ScritturaElemento>();
  const conflitti: ConflittoCampo[] = [];
  const compilati: Record<string, unknown> = {};
  let campi = 0, stimati = 0;
  for (const v of valoriElementiDallaPianta(misure, tipi)) {
    const chiave = chiaveElemento(v.elemento, v.key);
    // Più elementi dello stesso tipo nello stesso ambiente: vale il primo.
    const elemento = elementi.find((e) => e.element_type === v.elemento);
    const attuale = elemento?.values?.[v.key];
    const esito = chiave in forza && !uguali(attuale, v.valore) ? "scrivi" : esitoCampo(chiave, attuale, v.valore, compilatiPrima, tenuti);
    if (esito === "uguale" && (chiave in compilatiPrima || chiave in forza)) compilati[chiave] = v.valore;
    else if (esito === "conflitto") conflitti.push({ key: v.key, elemento: v.elemento, label: `${v.etichettaElemento} · ${v.label}`, attuale, proposto: v.valore });
    else if (esito === "scrivi") {
      const s = scritture.get(v.elemento) ?? { elemento: v.elemento, elementoId: elemento?.id ?? null, patch: {} };
      s.patch[v.key] = v.valore;
      scritture.set(v.elemento, s);
      compilati[chiave] = v.valore;
      campi += 1;
      if (v.stimato) stimati += 1;
    }
  }
  const spariti = new Set<string>();
  if (!misure.aperture.some(a => a.tipo === "finestra" || a.tipo === "portafinestra")) {
    for (const key of ["finestra_presente", "fin_parete", "fin_larghezza", "fin_altezza", "fin_altezza_davanzale", "fin_distanza_spigolo"]) spariti.add(key);
  }
  if (!misure.rivestimentoAltezzaCm) {
    for (const key of [...CHIAVI_RIVESTIMENTO_ELEMENTO, "pareti_mq_rivestire"]) spariti.add(key);
  }
  // Da L a rettangolo: le pareti che non ci sono più non restano scritte accanto alle nuove.
  const nPareti = misure.pareti?.length ?? 0;
  if (nPareti >= 3 && nPareti <= 4) spariti.add("altre_pareti");
  if (nPareti === 3) spariti.add("parete_d_lunghezza");
  for (const tipo of tipi) {
    const elemento = elementi.find(e => e.element_type === tipo.key);
    if (!elemento) continue;
    for (const { key, label } of piatti((tipo.sections ?? []).flatMap(s => s.fields ?? []))) {
      if (!spariti.has(key)) continue;
      const chiave = chiaveElemento(tipo.key, key), attuale = elemento.values?.[key];
      if (!daRimuovere(chiave, attuale, compilatiPrima, tenuti)) continue;
      if (forza[chiave] === null) {
        const s = scritture.get(tipo.key) ?? { elemento: tipo.key, elementoId: elemento.id ?? null, patch: {} };
        s.patch[key] = null;
        scritture.set(tipo.key, s);
        campi++;
      } else {
        compilati[chiave] = compilatiPrima[chiave];
        conflitti.push({ key, elemento: tipo.key, label: `${tipo.label} · ${label}`, attuale, proposto: null });
      }
    }
  }
  return { scritture: [...scritture.values()], conflitti, compilati, campi, stimati };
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
    compilatiElementi: r.compilatiElementi && typeof r.compilatiElementi === "object" ? r.compilatiElementi as Record<string, unknown> : {},
    tenutiElementi: r.tenutiElementi && typeof r.tenutiElementi === "object" ? r.tenutiElementi as Record<string, unknown> : {},
  };
}

/** Il collegamento da salvare nell'area dopo una lettura o una conferma. */
export function collegamentoArea(planimetriaId: string, misure: MisureBagno, compilati: Record<string, unknown>, tenuti: Record<string, unknown> = {},
  elementi?: { compilati?: Record<string, unknown>; tenuti?: Record<string, unknown> }): PiantaDellArea {
  const pieno = (r?: Record<string, unknown>) => !!r && Object.keys(r).length > 0;
  return { tenuti, id: planimetriaId, livelloId: misure.livelloId, localeId: misure.localeId, superficieMq: misure.superficieMq,
    larghezzaM: misure.larghezzaM, profonditaM: misure.profonditaM, altezzaM: misure.altezzaM, compilati,
    ...(pieno(elementi?.compilati) ? { compilatiElementi: elementi!.compilati } : {}),
    ...(pieno(elementi?.tenuti) ? { tenutiElementi: elementi!.tenuti } : {}) };
}

// ─── Sopralluogo / pianta → preventivatore bagni ─────────────────────────────

export const ALTEZZA_RIVESTIMENTO_DI_SERIE_M = 2.1;

export interface DatiBagnoDalRilievo {
  immobile_superficie_mq: number | null;
  perimetro_ml: number | null;
  altezza_rivestimento_m: number | null;
  /** Nessuno ha scritto l'altezza: quella sopra è il valore di serie. Riempie un campo vuoto, non corregge quello scritto a mano. */
  altezza_di_serie?: boolean;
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
  planimetriaId?: string | null;
  survey: { code?: string | null; address?: string | null; address_number?: string | null; city?: string | null; province?: string | null; zip?: string | null;
    notes?: string | null; contact_id?: string | null; opportunity_id?: string | null };
  /** L'area scelta (il bagno) e quante aree ha il sopralluogo. */
  area?: { name: string; notes?: string | null; area_data?: Record<string, unknown> | null } | null;
  numeroAree?: number;
  campi?: FieldDefinition[];
  /** Gli elementi dell'ambiente scelto («Rilievo del locale», «Rivestimenti»…) e i loro tipi nel modello. */
  elementi?: ReadonlyArray<ElementoDelRilievo>;
  tipi?: ReadonlyArray<TipoElementoModello>;
}

const numeroDa = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** In metri un'altezza scritta in un campo: l'unità del campo se c'è, altrimenti sopra 10 sono centimetri. */
const altezzaInMetri = (n: number, unita?: string) => due(unita === "m" || unita === "ml" ? n : unita === "mm" ? n / 1000 : unita === "cm" ? n / 100 : n > 10 ? n / 100 : n);

/**
 * Superficie e perimetro dalle pareti scritte nel «Rilievo del locale» (cm). Rettangolare:
 * bastano A e B (C e D, se mancano, sono le opposte). Altre forme: solo il perimetro, e solo
 * se ci sono tutte e quattro le pareti e nessuna «altra parete» scritta a parole.
 */
function localeDalleParetiScritte(valore: (key: string) => unknown): { superficieMq: number | null; perimetroMl: number | null } {
  const [a, b, c, d] = ["a", "b", "c", "d"].map((l) => numeroDa(valore(`parete_${l}_lunghezza`)));
  const forma = valore("forma_locale");
  const vicini = (x: number, y: number) => Math.abs(x - y) <= 1;
  if (a === null || b === null) return { superficieMq: null, perimetroMl: null };
  if (!vuoto(valore("altre_pareti")) || forma === "a_l") return { superficieMq: null, perimetroMl: null };
  const compatibili = (c === null || Math.abs(c - a) <= 3) && (d === null || Math.abs(d - b) <= 3);
  if ((forma === "rettangolare" && compatibili) || (vuoto(forma) && c !== null && d !== null && vicini(a, c) && vicini(b, d)))
    return { superficieMq: due(a * b / 10_000), perimetroMl: due((a + b + (c ?? a) + (d ?? b)) / 100) };
  if (c === null || d === null) return { superficieMq: null, perimetroMl: null };
  return { superficieMq: null, perimetroMl: due((a + b + c + d) / 100) };
}

/**
 * I dati del locale per il wizard. Superficie e perimetro: prima le scelte esplicite del tecnico, poi la pianta e quello che è scritto
 * nel sopralluogo (ambiente, «Rivestimenti», pareti del «Rilievo del locale»). Altezza del
 * rivestimento: quella scritta nel sopralluogo (ambiente o elementi), poi quella scritta sulla
 * pianta, poi il valore di serie.
 */
export function datiBagnoDalRilievo(rilievo: RilievoPerBagno, misure: MisureBagno | null): DatiBagnoDalRilievo {
  const dati = rilievo.area?.area_data ?? {};
  const tutti = piatti(rilievo.campi ?? []);
  const elementi = rilievo.elementi ?? [];
  const campiElemento = (tipo: string) => piatti((rilievo.tipi?.find((t) => t.key === tipo)?.sections ?? []).flatMap((s) => s.fields ?? []));
  /** Il primo elemento dell'ambiente che ha quel campo compilato. */
  const scrittoNegliElementi = (key: string) => elementi.find((e) => !vuoto(e.values?.[key]));
  const valoreElemento = (key: string) => scrittoNegliElementi(key)?.values?.[key];
  const scritto = (concetto: Concetto) => CHIAVI[concetto].map((k) => numeroDa(dati[k])).find((n) => n !== null) ?? null;
  // «H piastrelle»: nell'ambiente (modelli di prima) o in un elemento (modello nuovo: «Altezza rivestimento», cm).
  const legame = piantaDellArea(dati);
  const scelta = legame && misure && (!rilievo.planimetriaId || legame.id === rilievo.planimetriaId) && legame.localeId === misure.localeId && legame.livelloId === misure.livelloId ? legame : null;
  const chiaveRivestimento = ["altezza_rivestimento", "altezza_piastrelle", "h_piastrelle", "rivestimento_altezza"].find((k) => numeroDa(dati[k]) !== null);
  const chiaveRivestimentoElemento = CHIAVI_RIVESTIMENTO_ELEMENTO.find((k) => numeroDa(valoreElemento(k)) !== null);
  const rivestimento = chiaveRivestimento
    ? altezzaInMetri(numeroDa(dati[chiaveRivestimento])!, tutti.find((c) => c.key === chiaveRivestimento)?.unit)
    : chiaveRivestimentoElemento
      ? altezzaInMetri(numeroDa(valoreElemento(chiaveRivestimentoElemento))!, campiElemento(scrittoNegliElementi(chiaveRivestimentoElemento)!.element_type).find((c) => c.key === chiaveRivestimentoElemento)?.unit)
      : null;
  const daPianta = misure?.rivestimentoAltezzaCm && misure.rivestimentoAltezzaCm > 0 ? due(Math.min(misure.rivestimentoAltezzaCm / 100, misure.altezzaM)) : null;
  // Se il numero nel sopralluogo l'aveva messo la pianta e nessuno l'ha toccato, vale la pianta di oggi (220 diventato 240).
  const messoDallaPianta = chiaveRivestimento
    ? uguali(dati[chiaveRivestimento], scelta?.compilati[chiaveRivestimento]) && !(chiaveRivestimento in (scelta?.tenuti ?? {}))
    : !!chiaveRivestimentoElemento && (() => {
      const chiave = chiaveElemento(scrittoNegliElementi(chiaveRivestimentoElemento)!.element_type, chiaveRivestimentoElemento);
      return uguali(valoreElemento(chiaveRivestimentoElemento), scelta?.compilatiElementi?.[chiave]) && !(chiave in (scelta?.tenutiElementi ?? {}));
    })();
  const altezzaScritta = messoDallaPianta ? daPianta ?? rivestimento : rivestimento ?? daPianta;
  // «Tieni il mio» su una parete: superficie e perimetro si rifanno con quella. La parete di fronte, se
  // il numero viene dalla pianta, non smentisce la mano: in un rettangolo vale quanto la sua opposta.
  const tenuta = (key: string) => `${ELEMENTO_RILIEVO}.${key}` in (scelta?.tenutiElementi ?? {});
  const PARETI = ["a", "b", "c", "d"].map((l) => `parete_${l}_lunghezza`);
  const mano = PARETI.some(tenuta);
  const valoreParete = (key: string) => {
    const i = PARETI.indexOf(key), opposta = PARETI[(i + 2) % 4];
    const v = valoreElemento(key);
    return mano && i >= 0 && valoreElemento("forma_locale") === "rettangolare" && !tenuta(key) && tenuta(opposta) ? valoreElemento(opposta) : v;
  };
  const pareti = localeDalleParetiScritte(valoreParete);
  // tenuti memorizza il valore rifiutato, non quello da usare.
  const tenuto = (concetto: "superficie" | "perimetro") => CHIAVI[concetto]
    .filter(k => Object.prototype.hasOwnProperty.call(scelta?.tenuti ?? {}, k))
    .map(k => numeroDa(dati[k])).find(n => n !== null);
  const pavimentoTenuto = Object.prototype.hasOwnProperty.call(scelta?.tenutiElementi ?? {}, "rivestimenti.pavimento_mq")
    ? numeroDa(elementi.find(e => e.element_type === ELEMENTO_RIVESTIMENTI)?.values?.pavimento_mq) : null;
  const via = [rilievo.survey.address, rilievo.survey.address_number].map((s) => s?.trim()).filter(Boolean).join(" ");
  const note = [rilievo.area?.notes, rilievo.survey.notes].map((s) => s?.trim()).filter(Boolean).join("\n");
  return {
    immobile_superficie_mq: tenuto("superficie") ?? pavimentoTenuto ?? (mano ? pareti.superficieMq : null) ?? misure?.superficieMq ?? scritto("superficie") ?? numeroDa(valoreElemento("pavimento_mq")) ?? pareti.superficieMq,
    perimetro_ml: tenuto("perimetro") ?? (mano ? pareti.perimetroMl : null) ?? misure?.perimetroMl ?? scritto("perimetro") ?? pareti.perimetroMl,
    ...(altezzaScritta === null && misure ? { altezza_di_serie: true } : {}),
    altezza_rivestimento_m: altezzaScritta ?? (misure ? Math.min(ALTEZZA_RIVESTIMENTO_DI_SERIE_M, misure.altezzaM) : null),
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
  for (const [k, v] of Object.entries(dati)) if (k !== "altezza_di_serie" && v !== null && v !== undefined && vuoto(out[k])) out[k] = v;
  return out as T;
}

export const CAMPI_LOCALE_BAGNO = ["immobile_superficie_mq", "perimetro_ml", "altezza_rivestimento_m"] as const;

/** I numeri del locale che nel preventivo sono diversi da quelli del rilievo (per «Riallinea»). */
export function differenzeLocale(form: Partial<Record<(typeof CAMPI_LOCALE_BAGNO)[number], number | null>>, dati: DatiBagnoDalRilievo) {
  return CAMPI_LOCALE_BAGNO.flatMap((campo) => {
    const rilievo = dati[campo];
    if (campo === "altezza_rivestimento_m" && dati.altezza_di_serie && !vuoto(form[campo])) return [];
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
/** Parlano di pareti o di pavimento ma non hanno quei m²: pittura, rasature, guaine, tramezzi, nicchie, soffitti. */
const ALTRA_LAVORAZIONE = /tinteggi|pittur|verniciat|rasatur|intonac|impermeabil|guain|cartongess|tramezz|soffitt|non rivestit|mosaic|nicchi|isolament|piatto doccia|\bdoccia\b/i;
/** Le piastrelle da togliere sono quelle di oggi: possono arrivare a un'altra altezza. */
const DEMOLIZIONE = /demoli|rimozion|smantell|\brimuov/i;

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
    const descrizione = v.descrizione ?? "";
    if (ALTRA_LAVORAZIONE.test(descrizione)) return [];
    const tipo = tipoDi(descrizione) ?? tipoDi(v.capitolo_nome ?? "");
    if (!tipo || tipo === "ambigua" || (tipo === "rivestimento" && DEMOLIZIONE.test(`${v.capitolo_nome ?? ""} ${descrizione}`))) return [];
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
