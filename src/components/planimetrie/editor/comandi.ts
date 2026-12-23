/**
 * Comandi dell'editor: ogni modifica alla pianta è una funzione pura
 * `(pianta, …) → pianta nuova`. Niente stato nascosto: l'annulla/ripeti tiene
 * le piante una dopo l'altra (vedi storia.ts).
 */
import { areaPoligono, contornoIncrociato, interniSovrapposti, puntoInterno, puntoNelPoligono, segmentiSiIncrociano } from "../../../../shared/planimetrie/geometria.ts";
import {
  ALTEZZA_PIANO,
  elementoDaModello,
  capovolgi,
  contornoDiLavoro,
  contornoInterno,
  SPESSORE_TRAMEZZO,
  stanzaSenzaNome,
  type Apertura,
  type AreaLavoro,
  type Destinazione,
  type ElementoLavoro,
  type Locale,
  type Muro,
  type Origine,
  type Pianta,
  type Punto,
  type QuotaLavoro,
  type StatoElemento,
  type TestoLavoro,
  type TipoApertura,
} from "./adattatore";
import { eAmbienteInterno, funzionePareteDaVerificare, type Elemento, type Locale as LocaleModello, type StatoPianta, type TipoArea, type TipoZanzariera } from "../../../../shared/planimetrie/modello.ts";
import { abitanti, areaComune, ingombroParete, restaAperta, ripartisci, ritaglia, senzaPuntiInutili, spaziAbitabili, spazioDi, type Residente } from "../../../../shared/planimetrie/ripartizione.ts";
import { tipoPuntoDi } from "@/lib/planimetrie/prospettoInterno";
import { misureCambioModello } from "../../../../shared/planimetrie/modelliArredo.ts";
import { eAvvolgibile, oscuranteAmmessi, sistemiAmmessi, zanzarieraAmmessa } from "../../../../shared/planimetrie/serramenti.ts";
import { diff, direzione, dist, limitaPosizione, lunghezzaMuro, muroPiuVicino, proiettaSuMuro, puntoSulMuro, sulSegmento } from "./geometria";
import { riquadroDi } from "./inquadratura";
import { allungaParete, cambiaLato, muroMisurato } from "./spostaPareti";

export { angoloBloccato, latoSiCambia, riposizionaAperture, spostaAngolo, spostaParete } from "./spostaPareti";

/** «Com'è oggi» (stato di fatto) o «Progetto» (giallo = demolire, rosso = nuovo). */
export type Vista = "fatto" | "progetto";

let contatore = 0;
export function nuovoId(prefisso: string): string {
  contatore += 1;
  return `${prefisso}-${Date.now().toString(36)}${contatore.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Ciò che si disegna in una vista nasce con lo stato giusto. */
export function statoNuovo(vista: Vista): StatoElemento {
  return vista === "progetto" ? "nuovo" : "esistente";
}

/** Si vede in questa vista? Nello stato di fatto le cose nuove non ci sono ancora. */
export function visibile(stato: StatoElemento, vista: Vista): boolean {
  return vista === "progetto" || stato !== "nuovo";
}

/**
 * Si può spostare o misurare in questa vista? Nel progetto le pareti esistenti
 * non si spostano: si demoliscono e se ne disegna una nuova. Nello stato di fatto
 * non si toccano le cose nuove (non si vedono).
 */
export function modificabile(stato: StatoElemento, vista: Vista): boolean {
  return vista === "fatto" ? stato !== "nuovo" : stato === "nuovo";
}

// ─── Stanze ──────────────────────────────────────────────────────────────────

export interface OpzioniStanza {
  nome?: string;
  destinazione?: Destinazione;
  stato?: StatoElemento;
  spessore?: number;
  origine?: Origine;
  /** La stanza sta già fra pareti (o linee della tavola): non si aggiungono muri sui lati scoperti. */
  senzaMuri?: boolean;
}

/**
 * Tratti del lato a→b non ancora coperti da una parete sulla stessa linea.
 * Serve a non raddoppiare la parete in comune tra due stanze vicine.
 */
export function trattiScoperti(pianta: Pianta, a: Punto, b: Punto): Array<[Punto, Punto]> {
  const len = dist(a, b);
  if (len < 1) return [];
  const lato = { p1: a, p2: b };
  const coperti: Array<[number, number]> = [];
  for (const m of pianta.muri) {
    const p1 = proiettaSuMuro(m.p1, lato);
    const p2 = proiettaSuMuro(m.p2, lato);
    // Deve stare sulla stessa linea (entrambi gli estremi a distanza ~0 dalla retta)
    const d1 = distanzaDallaRetta(m.p1, a, b);
    const d2 = distanzaDallaRetta(m.p2, a, b);
    if (d1 > 0.5 || d2 > 0.5) continue;
    const t1 = Math.max(0, Math.min(p1.tLibero, p2.tLibero));
    const t2 = Math.min(len, Math.max(p1.tLibero, p2.tLibero));
    if (t2 - t1 > 0.5) coperti.push([t1, t2]);
  }
  coperti.sort((x, y) => x[0] - y[0]);
  const liberi: Array<[number, number]> = [];
  let cursore = 0;
  for (const [t1, t2] of coperti) {
    if (t1 > cursore + 0.5) liberi.push([cursore, t1]);
    cursore = Math.max(cursore, t2);
  }
  if (cursore < len - 0.5) liberi.push([cursore, len]);
  return liberi.map(([t1, t2]) => [puntoSulMuro(lato, t1), puntoSulMuro(lato, t2)]);
}

function distanzaDallaRetta(p: Punto, a: Punto, b: Punto): number {
  const len = dist(a, b) || 1;
  return Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len;
}

function muroNuovo(p1: Punto, p2: Punto, o: { spessore?: number; stato?: StatoElemento; origine?: Origine } = {}): Muro {
  return {
    id: nuovoId("muro"),
    p1: { ...p1 },
    p2: { ...p2 },
    spessore: o.spessore ?? SPESSORE_TRAMEZZO,
    altezza: ALTEZZA_PIANO,
    tipo: (o.spessore ?? SPESSORE_TRAMEZZO) >= 20 ? "portante" : "tramezzo",
    stato: o.stato ?? "esistente",
    origine: o.origine ?? "rilevata",
  };
}

/** Nome libero per la nuova stanza: «Stanza 1», «Stanza 2»… */
function nomeLibero(pianta: Pianta): string {
  let n = pianta.locali.length + 1;
  while (pianta.locali.some((l) => l.nome === `Stanza ${n}`)) n++;
  return `Stanza ${n}`;
}

/** Stanza da un contorno sull'asse dei muri: crea il locale e le pareti che mancano. */
export function aggiungiStanza(pianta: Pianta, contorno: Punto[], o: OpzioniStanza = {}): { pianta: Pianta; id: string } {
  const stato = o.stato ?? "esistente";
  const muri = [...pianta.muri];
  for (let i = 0; i < (o.senzaMuri ? 0 : contorno.length); i++) {
    const a = contorno[i];
    const b = contorno[(i + 1) % contorno.length];
    for (const [p1, p2] of trattiScoperti({ ...pianta, muri }, a, b)) {
      if (dist(p1, p2) >= 1) muri.push(muroNuovo(p1, p2, { spessore: o.spessore, stato, origine: o.origine }));
    }
  }
  const locale: Locale = {
    id: nuovoId("locale"),
    nome: o.nome ?? nomeLibero(pianta),
    destinazione: o.destinazione ?? "altro",
    contorno: contorno.map((p) => ({ ...p })),
    altezza: ALTEZZA_PIANO,
    stato,
    origine: o.origine ?? "rilevata",
  };
  return { pianta: { ...pianta, muri, locali: [...pianta.locali, locale] }, id: locale.id };
}

export function rettangolo(a: Punto, b: Punto): Punto[] {
  const x1 = Math.min(a.x, b.x);
  const x2 = Math.max(a.x, b.x);
  const y1 = Math.min(a.y, b.y);
  const y2 = Math.max(a.y, b.y);
  return [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ];
}

/** Da che parte nasce la stanza nuova; «sopra» e «sotto» come si vedono sul foglio. */
export type LatoStanza = "destra" | "sinistra" | "sopra" | "sotto";

export interface PostoStanza {
  lato: LatoStanza;
  /** La stanza a cui si affianca; senza, tutta la pianta. */
  accanto?: string;
}

/** Da un contorno sul filo interno (zone aperte, pavimenti corretti) all'asse della parete che gli corre accanto. */
function versoLAsse(pianta: Pianta, valore: number, verso: 1 | -1, orizzontale: boolean, da: number, a: number): number {
  for (const m of pianta.muri) {
    const [q1, q2, t1, t2] = orizzontale ? [m.p1.y, m.p2.y, m.p1.x, m.p2.x] : [m.p1.x, m.p2.x, m.p1.y, m.p2.y];
    if (Math.abs(q1 - q2) > 0.5 || Math.abs((q1 - valore) * verso - m.spessore / 2) > 1.5) continue;
    if (Math.min(a, Math.max(t1, t2)) - Math.max(da, Math.min(t1, t2)) >= 1) return q1;
  }
  return valore;
}

/**
 * Lo spigolo da cui parte la stanza nuova, sull'asse delle pareti. Il lato in comune è la parete che c'è già, e si comincia
 * dove comincia quella: in una pianta a L lo spigolo del riquadro sta in mezzo al giardino.
 */
function spigoloDiAttacco(pianta: Pianta, { lato, accanto }: PostoStanza): Punto {
  const locale = accanto ? pianta.locali.find((l) => l.id === accanto) : undefined;
  const punti = locale?.contorno ?? [...pianta.muri.flatMap((m) => [m.p1, m.p2]), ...pianta.locali.flatMap((l) => l.contorno)];
  const r = riquadroDi(punti);
  if (!r) return { x: 0, y: 0 };
  const verticale = lato === "destra" || lato === "sinistra";
  let estremo = { destra: r.maxX, sinistra: r.minX, sopra: r.minY, sotto: r.maxY }[lato];
  const sulLato = punti.filter((p) => Math.abs((verticale ? p.x : p.y) - estremo) < 0.5).map((p) => (verticale ? p.y : p.x));
  let inizio = Math.min(...sulLato);
  if (locale?.alFiloInterno || locale?.aperto) {
    const fine = Math.max(...sulLato);
    estremo = versoLAsse(pianta, estremo, lato === "destra" || lato === "sotto" ? 1 : -1, !verticale, inizio, fine);
    inizio = versoLAsse(pianta, inizio, -1, verticale, verticale ? r.minX : r.minY, verticale ? r.maxX : r.maxY);
  }
  return verticale ? { x: estremo, y: inizio } : { x: inizio, y: estremo };
}

/**
 * Stanza scritta a misure («3,50 × 4,00»): le misure sono quelle interne, come le
 * prende chi misura col metro. Viene messa accanto a quel che c'è già, dal lato indicato.
 */
export function aggiungiStanzaDaMisure(
  pianta: Pianta,
  larghezza: number,
  lunghezza: number,
  o: OpzioniStanza & { origineIn?: Punto; posto?: PostoStanza } = {},
) {
  const spessore = o.spessore ?? SPESSORE_TRAMEZZO;
  const lato = o.origineIn ? "destra" : o.posto?.lato ?? "destra";
  const spigolo = o.origineIn ?? spigoloDiAttacco(pianta, o.posto ?? { lato });
  // Il lato in comune ha lo spessore del muro che c'è già, non quello nuovo: si corregge finché la luce interna è quella
  // dichiarata. Accanto a un muro da 30 una stanza da 3,00 m nasceva larga 2,90.
  let piuX = spessore, piuY = spessore;
  for (let giro = 0; ; giro++) {
    const larga = larghezza + piuX, lunga = lunghezza + piuY;
    const da = { x: lato === "sinistra" ? spigolo.x - larga : spigolo.x, y: lato === "sopra" ? spigolo.y - lunga : spigolo.y };
    const esito = aggiungiStanza(pianta, rettangolo(da, { x: da.x + larga, y: da.y + lunga }), { ...o, spessore });
    const interno = riquadroDi(contornoInterno(esito.pianta, esito.pianta.locali.at(-1)!))!;
    const mancaX = larghezza - (interno.maxX - interno.minX), mancaY = lunghezza - (interno.maxY - interno.minY);
    if (giro === 3 || Math.max(Math.abs(mancaX), Math.abs(mancaY)) < 0.01) return esito;
    piuX += mancaX;
    piuY += mancaY;
  }
}

/** Dove finirebbe la stanza e se lì c'è già qualcosa. Nel progetto una stanza da demolire lascia il posto. */
export function provaPosto(pianta: Pianta, vista: Vista, larghezza: number, lunghezza: number, posto: PostoStanza): { contorno: Punto[]; libero: boolean } {
  const { contorno } = aggiungiStanzaDaMisure(pianta, larghezza, lunghezza, { posto }).pianta.locali.at(-1)!;
  return { contorno, libero: !pianta.locali.some((l) => !(vista === "progetto" && l.stato === "da_demolire") && interniSovrapposti(contorno, l.contorno)) };
}

/**
 * I due lati interni sono dichiarati. Nel rilievo spessore, funzione e altezza restano da verificare; una stanza
 * del progetto è ancora da costruire: sono scelte, non c'è niente da controllare sul posto.
 */
export function stanzaGuidataDaLati(pianta: Pianta, larghezza: number, lunghezza: number,
  opzioni: Pick<OpzioniStanza, "stato" | "nome" | "destinazione"> & { posto?: PostoStanza }) {
  if (opzioni.stato === "nuovo") return aggiungiStanzaDaMisure(pianta, larghezza, lunghezza, opzioni);
  const risultato = aggiungiStanzaDaMisure(pianta, larghezza, lunghezza, { ...opzioni, origine: "stimata" });
  const nuova = risultato.pianta;
  const muri = nuova.muri.map((m, i): Muro => i < pianta.muri.length ? m : {
    ...m, funzioneDaVerificare: true, origineAltezza: "stimata",
    misureIniziali: { spessore: "stimata", altezza: "stimata" },
  });
  const locali = nuova.locali.map((l): Locale => l.id !== risultato.id ? l : {
    ...l, misureIniziali: { contorno: "rilevata", altezza: "stimata" },
  });
  return { id: risultato.id, pianta: { ...nuova, muri, locali } };
}

export function modificaLocale(pianta: Pianta, id: string, campi: Partial<Pick<Locale, "nome" | "destinazione" | "altezza" | "origine" | "unita" | "finiture">>): Pianta {
  return { ...pianta, locali: pianta.locali.map((l) => (l.id === id ? { ...l, ...campi } : l)) };
}

/** Rettifica del pavimento: non sposta muri, aperture o arredi e non certifica il rilievo. */
export function correggiContornoPavimento(pianta: Pianta, id: string, contorno: Punto[], vista: Vista,
  locali: readonly Pick<Locale, "id" | "contorno">[]): { pianta: Pianta; errore?: string } {
  const rifiuta = (errore: string) => ({ pianta, errore });
  if (vista !== "progetto" || !locali.some(l => l.id === id)) return rifiuta("Seleziona un locale della proposta attiva.");
  if (contorno.length < 3 || contorno.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) {
    return rifiuta("Servono almeno tre vertici con coordinate valide.");
  }
  if (contorno.some((p, i) => contorno.slice(i + 1).some(q => dist(p, q) < .000001))
    || contornoIncrociato(contorno) || !Number.isFinite(areaPoligono(contorno)) || areaPoligono(contorno) <= 0) {
    return rifiuta("Il contorno deve avere area positiva, senza lati nulli o incroci.");
  }
  if (locali.some(l => l.id !== id && interniSovrapposti(contorno, l.contorno))) {
    return rifiuta("Il pavimento si sovrappone a un altro locale. Correggi i vertici prima di applicare.");
  }
  return { pianta: { ...pianta, correzioniContornoProgetto: {
    ...pianta.correzioniContornoProgetto, [id]: contorno.map(p => ({ ...p })),
  } } };
}

/**
 * Elimina la stanza e le sue pareti che non servono a un'altra stanza.
 * Nel progetto una stanza esistente non sparisce: le sue pareti vanno «da demolire».
 */
export function eliminaLocale(pianta: Pianta, id: string, vista: Vista = "fatto"): Pianta {
  const locale = pianta.locali.find((l) => l.id === id);
  if (!locale) return pianta;
  const altri = pianta.locali.filter((l) => l.id !== id);
  const soloSuo = (m: Muro) =>
    latoDi(locale, m) && !altri.some((l) => latoDi(l, m));
  if (vista === "progetto" && locale.stato !== "nuovo") {
    const pareti = pianta.muri.filter(soloSuo);
    if (pareti.some(m => m.stato === "esistente" && funzionePareteDaVerificare(m))) return pianta;
    let p = pianta;
    for (const m of pareti) p = eliminaMuro(p, m.id, vista);
    return p;
  }
  const via = new Set(pianta.muri.filter(soloSuo).map((m) => m.id));
  return {
    ...pianta,
    locali: altri,
    muri: pianta.muri.filter((m) => !via.has(m.id)),
    aperture: pianta.aperture.filter((a) => !via.has(a.muroId)),
  };
}

function latoDi(locale: Locale, m: Muro): boolean {
  const c = locale.contorno;
  return c.some((a, i) => {
    const b = c[(i + 1) % c.length];
    return sulSegmento(m.p1, a, b) && sulSegmento(m.p2, a, b);
  });
}

// ─── Pareti ──────────────────────────────────────────────────────────────────

export function aggiungiParete(
  pianta: Pianta,
  p1: Punto,
  p2: Punto,
  o: { spessore?: number; stato?: StatoElemento; origine?: Origine } = {},
): { pianta: Pianta; id: string | null } {
  if (dist(p1, p2) < 5) return { pianta, id: null };
  const muro = muroNuovo(p1, p2, o);
  return { pianta: { ...pianta, muri: [...pianta.muri, muro] }, id: muro.id };
}

export function modificaMuro(pianta: Pianta, id: string, campi: Partial<Pick<Muro, "spessore" | "altezza" | "tipo" | "stato" | "origine" | "origineAltezza" | "funzioneDaVerificare" | "bloccato">>): Pianta {
  return { ...pianta, muri: pianta.muri.map((m) => (m.id === id ? { ...m, ...campi } : m)) };
}

/** Che parete è: vale per tutta la parete di oggi, anche quando nel progetto è divisa in tratti. */
export function classificaMuro(pianta: Pianta, id: string, funzione: Muro["tipo"] | "da_verificare"): Pianta {
  const muro = pianta.muri.find((m) => m.id === id);
  if (!muro) return pianta;
  const intera = muro.muroDiFattoId ?? muro.id;
  const campi = funzione === "da_verificare" ? { funzioneDaVerificare: true } : { tipo: funzione, funzioneDaVerificare: false };
  return { ...pianta, muri: pianta.muri.map((m) => (m.id === id || (m.stato !== "nuovo" && (m.muroDiFattoId ?? m.id) === intera) ? { ...m, ...campi } : m)) };
}

/**
 * Nel progetto una parete esistente non si cancella: diventa «da demolire» (gialla),
 * e un secondo clic la rimette com'era. Le pareti nuove, e tutto nello stato di
 * fatto, si cancellano davvero con le loro porte e finestre.
 */
export function eliminaMuro(pianta: Pianta, id: string, vista: Vista = "fatto"): Pianta {
  const muro = pianta.muri.find((m) => m.id === id);
  if (!muro) return pianta;
  if (vista === "progetto" && muro.stato !== "nuovo") {
    if (muro.stato === "esistente" && funzionePareteDaVerificare(muro)) return pianta;
    const stato: StatoElemento = muro.stato === "da_demolire" ? "esistente" : "da_demolire";
    return {
      ...pianta,
      muri: pianta.muri.map((m) => (m.id === id ? { ...m, stato } : m)),
      aperture: pianta.aperture.map((a) => (a.muroId === id && a.stato !== "nuovo" ? { ...a, stato } : a)),
    };
  }
  return { ...pianta, muri: pianta.muri.filter((m) => m.id !== id), aperture: pianta.aperture.filter((a) => a.muroId !== id) };
}

/** «Questa parete è lunga 4,20»: si allunga dalla parte della fine. La stessa pianta se una parete bloccata lo impedisce. */
export function impostaLunghezzaParete(pianta: Pianta, id: string, lunghezza: number): Pianta {
  const muro = pianta.muri.find((m) => m.id === id);
  if (!muro || lunghezza < 5) return pianta;
  const nuova = allungaParete(pianta, id, lunghezza);
  return nuova === pianta && Math.abs(lunghezzaMuro(muro) - lunghezza) >= 0.05 ? pianta : confermaMuro(nuova, id);
}

/** Come `impostaLatoStanza`, ma dice quando non si può: null se la parete in fondo è bloccata, è di oggi (nel progetto) o tocca un altro muro. */
export function correggiLato(pianta: Pianta, stanza: Locale | (Pick<Locale, "id" | "aperto"> & { contorno: Punto[] }), lato: number, cm: number, vista: Vista): Pianta | null {
  const ambito = vista === "progetto" ? "progetto" : "oggi";
  const locale = pianta.locali.find((l) => l.id === stanza.id && modificabile(l.stato, vista));
  // Una stanza nata dalle pareti nuove non ha un contorno di lavoro: si parte dal filo interno che si vede.
  const nuova = cambiaLato(pianta, locale ?? { ...stanza, alFiloInterno: true }, lato, cm, ambito);
  const muro = nuova && locale && muroMisurato(pianta, locale, lato, ambito);
  const accordata = nuova && locale && ambito === "oggi" ? accordaVicine(pianta, nuova, locale.id) : nuova;
  return muro ? confermaMuro(accordata!, muro.id) : accordata;
}

/**
 * Le stanze che con quella modifica resterebbero senza spazio: larghe meno di una spanna, o rovesciate perché una parete
 * ne ha scavalcata un'altra. Di solito è la loro misura da correggere per prima.
 */
export function stanzeSchiacciate(prima: Pianta, dopo: Pianta, vista: Vista): string[] {
  const muri = (p: Pianta) => p.muri.filter((m) => (vista === "progetto" ? m.stato !== "da_demolire" : m.stato !== "nuovo"));
  const schiacciata = (p: Pianta, l: Locale) => {
    const c = contornoInterno({ muri: muri(p) }, l), perimetro = c.reduce((s, q, i) => s + dist(q, c[(i + 1) % c.length]), 0);
    return contornoIncrociato(c) || 2 * areaPoligono(c) / (perimetro || 1) < 20;
  };
  return dopo.locali.filter((l) => {
    const era = visibile(l.stato, vista) && prima.locali.find((x) => x.id === l.id);
    return era && era.contorno !== l.contorno && schiacciata(dopo, l) && !schiacciata(prima, era);
  }).map((l) => l.nome);
}

/** Porte, finestre e varchi che con quella modifica si ritrovano davanti una parete: prima non l'avevano. */
export function apertureSbarrate(prima: Pianta, dopo: Pianta, vista: Vista): Apertura[] {
  const inPiedi = (stato: StatoElemento) => (vista === "progetto" ? stato !== "da_demolire" : stato !== "nuovo");
  const sbarrata = (p: Pianta, a: Apertura) => {
    const muro = p.muri.find((m) => m.id === a.muroId && inPiedi(m.stato));
    if (!muro) return false;
    const u = direzione(muro), centro = puntoSulMuro(muro, a.posizione), faccia = muro.spessore / 2 + 3;
    const dalVano = (q: Punto) => { const d = diff(q, centro); return { lungo: d.x * u.x + d.y * u.y, fuori: d.y * u.x - d.x * u.y }; };
    return p.muri.some((m) => {
      if (m.id === muro.id || !inPiedi(m.stato)) return false;
      const da = dalVano(m.p1), al = dalVano(m.p2), salto = al.fuori - da.fuori, scorre = al.lungo - da.lungo;
      // Una parete che corre di fianco (una controparete, un muro doppio) non sbarra: si apre dove serve.
      if (Math.abs(salto) <= Math.abs(scorre) / 4) return false;
      // Conta il pezzo che arriva fino al muro della porta.
      const t = [-faccia, faccia].map((f) => (f - da.fuori) / salto), inizio = Math.max(0, Math.min(...t)), fine = Math.min(1, Math.max(...t));
      if (inizio >= fine) return false;
      const lungo = [inizio, fine].map((x) => da.lungo + scorre * x), mezzo = a.larghezza / 2 - 3 + m.spessore / 2;
      return Math.max(...lungo) > -mezzo && Math.min(...lungo) < mezzo;
    });
  };
  return dopo.aperture.filter((a) => inPiedi(a.stato) && sbarrata(dopo, a) && !sbarrata(prima, prima.aperture.find((x) => x.id === a.id) ?? a));
}

/**
 * Corretta una stanza, quelle che le stanno accanto senza una parete in mezzo le cedono il pavimento che ha preso e prendono
 * quello che ha lasciato: prima soggiorno e cucina si accavallavano.
 */
function accordaVicine(prima: Pianta, dopo: Pianta, id: string): Pianta {
  const oggi = (p: Pianta) => p.muri.filter((m) => m.stato !== "nuovo");
  const muri = oggi(dopo), attivi = muriModello(muri), mia = dopo.locali.find((l) => l.id === id), era = prima.locali.find((l) => l.id === id);
  if (!mia || !era) return dopo;
  const da = pavimentoDi(oggi(prima), era), a = pavimentoDi(muri, mia);
  const facce = spaziAbitabili(attivi).map((f) => f.contorno), dove = restaAperta(a, facce) ? -1 : spazioDi(a, facce);
  const vicine = dopo.locali.filter((l) => l.id !== id && l.stato !== "nuovo").map((l) => ({ l, pavimento: pavimentoDi(muri, l) }))
    .filter(({ pavimento }) => (restaAperta(pavimento, facce) ? -1 : spazioDi(pavimento, facce)) === dove);
  if (!vicine.length) return dopo;
  const parti = dove < 0 ? null : ripartisci(facce[dove], [{ id, prima: da, ritocco: { da, a } }, ...vicine.map(({ l, pavimento }) => ({ id: l.id, prima: pavimento }))],
    { pareti: attivi, scoperto: (p) => !puntoNelPoligono(p, da) });
  const nuovi = new Map(vicine.flatMap(({ l, pavimento }) => {
    const era = prima.locali.find((x) => x.id === l.id);
    // Se si accavallavano già, è una zona disegnata dentro la stanza: resta com'è.
    if (!era || areaComune(pavimentoDi(oggi(prima), era), da) > 100) return [];
    const contorno = parti ? parti.contorni.get(l.id)! : ritaglia(pavimento, [a]);
    return contorno === pavimento ? [] : [[l.id, contorno] as const];
  }));
  if (!nuovi.size) return dopo;
  return { ...dopo, locali: dopo.locali.map((l) => nuovi.has(l.id) ? conContorno(l, contornoDiLavoro({ contorno: nuovi.get(l.id)!, aperto: l.aperto }, attivi, muri)) : l) };
}

/**
 * «Questo lato della stanza misura 4,20» (misura interna, da muro a muro): si sposta
 * la parete in fondo al lato. Sulla stanza rettangolare cambia anche il lato opposto.
 */
export function impostaLatoStanza(pianta: Pianta, localeId: string, lato: number, lunghezzaInterna: number): Pianta {
  const locale = pianta.locali.find((l) => l.id === localeId);
  return (locale && correggiLato(pianta, locale, lato, lunghezzaInterna, locale.stato === "nuovo" ? "progetto" : "fatto")) ?? pianta;
}

/** I lati di una stanza che si possono scrivere: tutti, o solo quelli che finiscono contro una parete che si può spostare. */
export type LatiModificabili = ReadonlyMap<string, "tutti" | ReadonlySet<number>>;

function confermaMuro(pianta: Pianta, id: string): Pianta {
  return modificaMuro(pianta, id, { origine: "rilevata" });
}

// ─── Porte e finestre ────────────────────────────────────────────────────────

export const MISURE_APERTURA: Record<TipoApertura, { larghezza: number; altezza: number; davanzale: number }> = {
  porta: { larghezza: 80, altezza: 210, davanzale: 0 },
  finestra: { larghezza: 120, altezza: 140, davanzale: 90 },
  portafinestra: { larghezza: 120, altezza: 240, davanzale: 0 },
  varco: { larghezza: 90, altezza: 210, davanzale: 0 },
};

/** Quanto disturba un'anta aperta: dove si passa disturba di più che nella stanza a cui porta. */
const INGOMBRO_ANTA: Partial<Record<Locale["destinazione"], number>> = { soggiorno: 1, cucina: 1, ingresso: 2, disimpegno: 3, corridoio: 3 };

/**
 * Come nasce una porta: si apre dentro casa e nella stanza a cui porta, non verso l'esterno né nel corridoio,
 * con la cerniera dalla parte dell'angolo più vicino, così l'anta aperta sta contro la parete.
 */
export function versoNaturale(pianta: Pianta, muro: Muro, posizione: number): Apertura["verso"] {
  const u = direzione(muro), sinistra = { x: u.y, y: -u.x }, c = puntoSulMuro(muro, posizione);
  const passo = muro.spessore / 2 + 15;
  const stanza = (segno: 1 | -1) => pianta.locali.find(l => l.stato !== "da_demolire" &&
    puntoNelPoligono({ x: c.x + sinistra.x * segno * passo, y: c.y + sinistra.y * segno * passo }, l.contorno));
  const ingombro = (l?: Locale) => !l ? 9 : eAmbienteInterno(l) ? INGOMBRO_ANTA[l.destinazione] ?? 0 : 8;
  const aSinistra = stanza(1), aDestra = stanza(-1);
  const lato = ingombro(aDestra) < ingombro(aSinistra) ? "destra" : "sinistra";
  const angoli = ((lato === "sinistra" ? aSinistra : aDestra)?.contorno ?? []).map(p => diff(p, muro.p1))
    .filter(p => Math.abs(p.x * sinistra.x + p.y * sinistra.y) <= passo).map(p => p.x * u.x + p.y * u.y - posizione);
  const prima = Math.min(...angoli.filter(t => t <= 0).map(t => -t)), dopo = Math.min(...angoli.filter(t => t > 0));
  return { cerniera: dopo < prima ? "fine" : "inizio", lato };
}

export function aggiungiApertura(
  pianta: Pianta,
  muroId: string,
  tipo: TipoApertura,
  t: number,
  o: { stato?: StatoElemento; origine?: Origine } = {},
): { pianta: Pianta; id: string | null } {
  const muro = pianta.muri.find((m) => m.id === muroId);
  if (!muro) return { pianta, id: null };
  const misure = MISURE_APERTURA[tipo];
  const larghezza = Math.min(misure.larghezza, Math.max(40, lunghezzaMuro(muro) - 10));
  const posizione = limitaPosizione(muro, larghezza, Math.round(t));
  const apertura: Apertura = {
    id: nuovoId(tipo),
    muroId,
    tipo,
    posizione,
    larghezza,
    altezza: misure.altezza,
    davanzale: misure.davanzale,
    manovra: tipo === "varco" ? "nessuna" : "battente",
    verso: versoNaturale(pianta, muro, posizione),
    stato: o.stato ?? "esistente",
    origine: o.origine ?? "rilevata",
  };
  return { pianta: { ...pianta, aperture: [...pianta.aperture, apertura] }, id: apertura.id };
}

export function spostaApertura(pianta: Pianta, id: string, muroId: string, t: number): Pianta {
  const muro = pianta.muri.find((m) => m.id === muroId);
  if (!muro) return pianta;
  return {
    ...pianta,
    aperture: pianta.aperture.map((a) =>
      a.id === id ? { ...a, muroId, posizione: limitaPosizione(muro, a.larghezza, Math.round(t)) } : a,
    ),
  };
}

export function modificaApertura(
  pianta: Pianta,
  id: string,
  campi: Partial<Pick<Apertura, "tipo" | "larghezza" | "altezza" | "davanzale" | "stato" | "origine" | "ante" | "sistema" | "manovra" | "oscurante" | "cassonetto" | "altezzaCassonetto" | "motore" | "zanzariera">>,
): Pianta {
  return {
    ...pianta,
    aperture: pianta.aperture.map((a) => {
      if (a.id !== id) return a;
      let nuova = { ...a, ...campi };
      // cambiando il tipo (finestra ↔ porta) un sistema che non ha più senso torna a «battente»
      if (campi.tipo && nuova.sistema && !sistemiAmmessi(nuova.tipo).includes(nuova.sistema)) nuova = { ...nuova, sistema: undefined, manovra: nuova.tipo === "varco" ? "nessuna" : "battente" };
      // le porte e i varchi non hanno oscurante; tolto l'oscurante o scelto uno a battente, cassonetto e motore non servono più
      if (nuova.oscurante && !oscuranteAmmessi(nuova.tipo).includes(nuova.oscurante)) nuova = { ...nuova, oscurante: undefined };
      if (!nuova.oscurante) nuova = { ...nuova, cassonetto: undefined, altezzaCassonetto: undefined, motore: undefined };
      else if (!eAvvolgibile(nuova.oscurante)) nuova = { ...nuova, cassonetto: undefined, altezzaCassonetto: undefined, motore: undefined };
      if (nuova.zanzariera && !zanzarieraAmmessa(nuova.tipo)) nuova = { ...nuova, zanzariera: undefined };
      const muro = pianta.muri.find((m) => m.id === a.muroId);
      return muro ? { ...nuova, posizione: limitaPosizione(muro, nuova.larghezza, nuova.posizione) } : nuova;
    }),
  };
}

export function impostaZanzariera(pianta: Pianta, id: string, vista: Vista, zanzariera: TipoZanzariera | undefined): Pianta {
  const apertura = pianta.aperture.find(a => a.id === id);
  if (!apertura || !zanzarieraAmmessa(apertura.tipo) || !visibile(apertura.stato, vista)) return pianta;
  if (vista === "progetto" && apertura.stato === "esistente") {
    const variazioni = { ...pianta.zanzariereProgetto };
    if (zanzariera === apertura.zanzariera) delete variazioni[id];
    else variazioni[id] = zanzariera ?? null;
    return { ...pianta, zanzariereProgetto: variazioni };
  }
  return modificabile(apertura.stato, vista) ? modificaApertura(pianta, id, { zanzariera }) : pianta;
}

/** Un clic gira il verso di apertura: le quattro combinazioni, una dopo l'altra. */
export function giraApertura(pianta: Pianta, id: string): Pianta {
  const ordine: Apertura["verso"][] = [
    { cerniera: "inizio", lato: "sinistra" },
    { cerniera: "fine", lato: "sinistra" },
    { cerniera: "fine", lato: "destra" },
    { cerniera: "inizio", lato: "destra" },
  ];
  return {
    ...pianta,
    aperture: pianta.aperture.map((a) => {
      if (a.id !== id) return a;
      const i = ordine.findIndex((v) => v.cerniera === a.verso.cerniera && v.lato === a.verso.lato);
      return { ...a, verso: ordine[(i + 1) % ordine.length], versoDaVerificare: false };
    }),
  };
}

export function eliminaApertura(pianta: Pianta, id: string, vista: Vista = "fatto"): Pianta {
  const a = pianta.aperture.find((x) => x.id === id);
  if (!a) return pianta;
  if (vista === "progetto" && a.stato !== "nuovo") {
    const stato: StatoElemento = a.stato === "da_demolire" ? "esistente" : "da_demolire";
    return { ...pianta, aperture: pianta.aperture.map((x) => (x.id === id ? { ...x, stato } : x)) };
  }
  return { ...pianta, aperture: pianta.aperture.filter((x) => x.id !== id) };
}

// ─── Misure stimate ──────────────────────────────────────────────────────────

/** Conferma una misura stimata: da qui in poi è «rilevata». */
export function confermaMisura(pianta: Pianta, tipo: "muro" | "apertura" | "locale" | "elemento", id: string): Pianta {
  if (tipo === "elemento") {
    return { ...pianta, elementi: pianta.elementi?.map(e => e.id !== id ? e : {
      ...e, origine: "rilevata", origineMisure: {
        posizione: e.origine, rotazione: e.origine, altezza: e.origine, ...e.origineMisure,
        larghezza: "rilevata", profondita: "rilevata",
      },
    }) };
  }
  if (tipo === "muro") return modificaMuro(pianta, id, { origine: "rilevata", origineAltezza: "rilevata" });
  if (tipo === "apertura") return modificaApertura(pianta, id, { origine: "rilevata" });
  return modificaLocale(pianta, id, { origine: "rilevata" });
}

/** Da controllare: stimato e, se si dice la vista, presente in quella: ciò che sta solo nel progetto oggi non c'è da misurare. */
const daControllare = (vista?: Vista) => (x: { origine: Origine; stato: StatoElemento }) =>
  x.origine === "stimata" && (!vista || visibile(x.stato, vista));

export function contaStimate(pianta: Pianta, vista?: Vista): number {
  const stimata = daControllare(vista);
  return pianta.muri.filter(stimata).length + pianta.aperture.filter(stimata).length + pianta.locali.filter(stimata).length;
}

/**
 * Correzione guidata: la prossima misura stimata da controllare, dalla più importante. Prima le
 * stanze (confermarne una conferma anche le sue pareti), dalla più grande; poi le pareti rimaste,
 * dalla più lunga; infine porte e finestre. Null quando non ne resta nessuna.
 */
export function prossimaStimata(pianta: Pianta, vista?: Vista): { tipo: "locale" | "muro" | "apertura"; id: string } | null {
  const stimata = daControllare(vista);
  const area = (c: ReadonlyArray<{ x: number; y: number }>) => Math.abs(c.reduce((t, a, i) => { const b = c[(i + 1) % c.length]; return t + a.x * b.y - b.x * a.y; }, 0)) / 2;
  const locale = pianta.locali.filter(stimata).sort((a, b) => area(b.contorno) - area(a.contorno))[0];
  if (locale) return { tipo: "locale", id: locale.id };
  const lung = (m: Pianta["muri"][number]) => Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y);
  const muro = pianta.muri.filter(stimata).sort((a, b) => lung(b) - lung(a))[0];
  if (muro) return { tipo: "muro", id: muro.id };
  const ap = pianta.aperture.find(stimata);
  return ap ? { tipo: "apertura", id: ap.id } : null;
}

export function confermaTutte(pianta: Pianta, vista?: Vista): Pianta {
  const stimata = daControllare(vista);
  const r = <T extends { origine: Origine; stato: StatoElemento }>(x: T): T => (stimata(x) ? { ...x, origine: "rilevata" } : x);
  return { ...pianta, muri: pianta.muri.map(r), aperture: pianta.aperture.map(r), locali: pianta.locali.map(r) };
}

// ─── Stanze che si chiudono da sole, nomi del progetto ───────────────────────

type StanzaInVista = Pick<LocaleModello, "id" | "nome" | "destinazione" | "contorno">;

const muriModello = (muri: Muro[]) => muri.map((m) => ({ ...m, p1: capovolgi(m.p1), p2: capovolgi(m.p2), stato: "esistente" as const }));
/** Il pavimento di una stanza di lavoro, nelle coordinate del documento. */
const pavimentoDi = (muri: Muro[], l: Locale) => contornoInterno({ muri }, l).map(capovolgi);
const conContorno = ({ aperto: _aperto, alFiloInterno: _filo, ...l }: Locale, lavoro: Pick<Locale, "contorno" | "aperto" | "alFiloInterno">): Locale => ({ ...l, ...lavoro });
/** Lo stesso pavimento, a meno di una striscia di un centimetro lungo il bordo. */
const stessoPavimento = (a: Punto[], b: Punto[]) => {
  const comune = areaComune(a, b), striscia = a.reduce((s, p, i) => s + dist(p, a[(i + 1) % a.length]), 0);
  return areaPoligono(a) - comune <= striscia && areaPoligono(b) - comune <= striscia;
};

/**
 * Dopo aver disegnato pareti: ogni giro chiuso che non contiene ancora una stanza diventa una stanza nuova (nel
 * progetto, una stanza «nuova»). I muri ci sono già: aggiungerli qui lasciava monconi nascosti nello spessore degli altri.
 *
 * Con `muroModificato` si guardano solo gli spazi che quella parete chiude o taglia, e decide `abitanti`: la stanza tagliata
 * resta nel pezzo più grande, e soggiorno e cucina senza una parete in mezzo restano due. `inVista` sono le stanze che si
 * vedono adesso: nel progetto alcune non stanno nella pianta di lavoro, le ricava il documento.
 */
export function chiudiStanze(pianta: Pianta, vista: Vista = "fatto", muroModificato?: string, inVista?: readonly StanzaInVista[]): Pianta {
  const muri = pianta.muri.filter((m) => (vista === "progetto" ? m.stato !== "da_demolire" : m.stato !== "nuovo"));
  if (muri.length < 3) return pianta;
  const attivi = muriModello(muri), facce = spaziAbitabili(attivi);
  // Dove una parete si innesta a metà di un'altra il giro sull'asse ha un vertice in più: spezzava il lato in due misure.
  const tuttaLaFaccia = (f: typeof facce[number]): Pick<Locale, "contorno" | "aperto" | "alFiloInterno"> => {
    const contorno = senzaPuntiInutili(f.contornoAsse).map(capovolgi), interno = contornoInterno({ muri }, { contorno }).map(capovolgi);
    return !f.ripulito && !contornoIncrociato(interno) && stessoPavimento(interno, f.contorno) ? { contorno } : contornoDiLavoro(f, attivi, muri);
  };
  let nuova = pianta;
  const stanzaNuova = (f: typeof facce[number]) => {
    const lavoro = tuttaLaFaccia(f), esito = aggiungiStanza(nuova, lavoro.contorno, { stato: statoNuovo(vista), senzaMuri: true });
    nuova = esito.pianta;
    if (lavoro.alFiloInterno) cambiaContorno(esito.id, lavoro);
  };
  const cambiaContorno = (id: string, lavoro: Pick<Locale, "contorno" | "aperto" | "alFiloInterno">) => {
    nuova = { ...nuova, locali: nuova.locali.map((l) => (l.id === id ? conContorno(l, lavoro) : l)) };
  };
  const visibili = pianta.locali.filter((l) => visibile(l.stato, vista));

  if (!muroModificato) {
    const stanze = visibili.map((locale) => ({ locale, contorno: pavimentoDi(pianta.muri, locale) }));
    const contiene = (contenitore: Punto[], c: Punto[]) => {
      const p = puntoInterno(c);
      return !!p && puntoNelPoligono(p, contenitore);
    };
    for (const f of facce) {
      const dentro = stanze.filter((s) => contiene(f.contorno, s.contorno));
      if (!dentro.length) stanzaNuova(f);
      // Una parete ha tagliato la stanza: dove si può modificare, si restringe al suo pezzo.
      for (const { locale, contorno } of dentro) {
        if (modificabile(locale.stato, vista) && areaPoligono(contorno) > areaPoligono(f.contorno) + 1) cambiaContorno(locale.id, tuttaLaFaccia(f));
      }
    }
    return nuova;
  }

  if (!facce.some((f) => f.muriIds.includes(muroModificato))) return pianta;
  const muriPrima = pianta.muri.filter((m) => m.id !== muroModificato);
  const faccePrima = spaziAbitabili(attivi.filter((m) => m.id !== muroModificato)).map((f) => f.contorno);
  const muriOggi = muriPrima.filter((m) => m.stato !== "nuovo");
  const oggi = (id: string) => {
    const l = vista === "progetto" && pianta.locali.find((x) => x.id === id && x.stato !== "nuovo");
    return l ? pavimentoDi(muriOggi, l) : undefined;
  };
  const residente = (l: StanzaInVista): Residente => ({ id: l.id, prima: l.contorno, oggi: oggi(l.id), provvisoria: stanzaSenzaNome(l) });
  const diLavoro = visibili.map((l) => ({ ...l, contorno: pavimentoDi(muriPrima, l) }));
  const vive = (inVista ?? diLavoro).map(residente);
  const abitate = abitanti({
    facce: facce.map((f) => f.contorno), faccePrima,
    ...(vista === "progetto" ? { facceOggi: spaziAbitabili(muriModello(muriOggi)).map((f) => f.contorno) } : {}),
  }, vive, diLavoro.filter((l) => !vive.some((v) => v.id === l.id)).map(residente));

  // Con le facce toccate dalla parete si rifanno anche quelle, più in là, di una stanza che arrivava fin qui.
  const toccate = facce.filter((f) => f.muriIds.includes(muroModificato));
  facce.forEach((f, i) => {
    const qui = abitate[i];
    if (!toccate.includes(f) && !qui.some((r) => toccate.some((t) => areaComune(r.prima, t.contorno) > 100))) return;
    if (!qui.length) { stanzaNuova(f); return; }
    // Nel progetto la stanza di oggi resta com'è: il pezzo dopo i lavori lo fa il documento.
    const mie = pianta.locali.filter((l) => modificabile(l.stato, vista) && qui.some((r) => r.id === l.id));
    const avanzi = vive.filter((r) => !qui.includes(r) && areaComune(r.prima, f.contorno) > 1);
    if (!mie.length || (!avanzi.length && qui.every((r) => areaPoligono(r.prima) - areaComune(r.prima, f.contorno) <= 1))) return;
    const parti = ripartisci(f.contorno, qui, { altre: avanzi.map((r) => r.prima), pareti: attivi, scoperto: (p) => faccePrima.some((c) => puntoNelPoligono(p, c)) });
    for (const l of mie) {
      const contorno = parti?.contorni.get(l.id);
      if (!contorno || contorno === qui.find((r) => r.id === l.id)!.prima) continue;
      const tutta = !l.aperto && areaPoligono(f.contorno) - areaPoligono(contorno) <= 1;
      cambiaContorno(l.id, tutta ? tuttaLaFaccia(f) : contornoDiLavoro({ contorno, aperto: l.aperto }, attivi, muri));
    }
  });
  // Una stanza a cui manca ancora una parete intorno cede il pezzo che adesso è chiuso.
  const tutte = facce.map((f) => f.contorno);
  for (const l of diLavoro) {
    if (!modificabile(l.stato, vista) || abitate.some((a) => a.some((r) => r.id === l.id)) || !restaAperta(l.contorno, tutte)) continue;
    const suoi = toccate.filter((f) => areaComune(l.contorno, f.contorno) > 100);
    const pareti = attivi.filter((m) => suoi.some((f) => f.muriIds.includes(m.id)));
    const contorno = suoi.length ? ritaglia(l.contorno, [...suoi.map((f) => f.contorno), ...pareti.map((m) => ingombroParete(m))]) : l.contorno;
    if (contorno !== l.contorno) cambiaContorno(l.id, contornoDiLavoro({ contorno, aperto: l.aperto }, attivi, muri));
  }
  return nuova;
}

/**
 * Tolta una parete in «Com'è oggi», due stanze vere restano due nello stesso spazio, come soggiorno e cucina (`insieme` dice
 * quali). Una «Stanza 6» nata da un taglio e mai completata torna invece alla stanza accanto, che riprende il suo pavimento.
 */
export function riunisciStanze(prima: Pianta, dopo: Pianta): { pianta: Pianta; insieme: string[] } {
  const oggi = (p: Pianta) => p.muri.filter((m) => m.stato !== "nuovo");
  const muri = oggi(dopo), attivi = muriModello(muri);
  const facce = spaziAbitabili(attivi), faccePrima = spaziAbitabili(muriModello(oggi(prima))).map((f) => f.contorno);
  const stanze = dopo.locali.filter((l) => l.stato !== "nuovo").map((l) => {
    const pavimento = pavimentoDi(muri, l);
    return { l, pavimento, dove: spazioDi(pavimento, facce.map((f) => f.contorno)), era: spazioDi(pavimento, faccePrima) };
  });
  let locali = dopo.locali, elementi = dopo.elementi;
  const insieme: string[] = [];
  const tolte = muriModello(oggi(prima).filter((m) => !dopo.muri.some((x) => x.id === m.id))).map((m) => ingombroParete(m));
  facce.forEach((f, i) => {
    const qui = stanze.filter((s) => s.dove === i).sort((a, b) => areaPoligono(b.pavimento) - areaPoligono(a.pavimento));
    // Dietro la parete tolta c'era un'intercapedine: la stanza, anche se è una sola, arriva fino in fondo.
    const vuoto = tolte.some((c) => areaComune(c, f.contorno) > 100)
      && areaPoligono(f.contorno) - qui.reduce((t, s) => t + areaComune(s.pavimento, f.contorno), 0) > 1000;
    if (!qui.length || (new Set(qui.map((s) => s.era)).size < 2 && !vuoto)) return;
    const vere = qui.filter((s) => !stanzaSenzaNome(s.l)), restano = vere.length ? vere : qui.slice(0, 1);
    const tornano = qui.filter((s) => !restano.includes(s) && restano.some((r) => r.era !== s.era));
    const tutte = qui.filter((s) => !tornano.includes(s));
    if (new Set(tutte.map((s) => s.era)).size > 1) insieme.push(...tutte.map((s) => s.l.nome));
    if (!tornano.length && !vuoto) return;
    const parti = ripartisci(f.contorno, tutte.map((s) => ({ id: s.l.id, prima: s.pavimento })), {
      altre: tornano.map((s) => s.pavimento), pareti: attivi, scoperto: (p) => faccePrima.some((c) => puntoNelPoligono(p, c)),
    });
    if (!parti) return;
    const via = new Set(tornano.map((s) => s.l.id));
    locali = locali.filter((l) => !via.has(l.id)).map((l) => {
      const contorno = parti.contorni.get(l.id);
      if (!contorno || contorno === stanze.find((s) => s.l === l)?.pavimento) return l;
      return conContorno(l, contornoDiLavoro({ contorno, aperto: l.aperto }, attivi, muri));
    });
    elementi = elementi?.map((e) => {
      if (!e.localeId || !via.has(e.localeId)) return e;
      return { ...e, localeId: tutte.find((s) => puntoNelPoligono(capovolgi(e.centro), parti.contorni.get(s.l.id)!))?.l.id ?? tutte[0].l.id };
    });
  });
  return { pianta: locali === dopo.locali ? dopo : { ...dopo, locali, ...(elementi ? { elementi } : {}) }, insieme };
}

/**
 * Cambiate le pareti nel progetto, le stanze disegnate nel progetto seguono il documento: quella unita a un'altra se ne va,
 * quella cresciuta o tagliata prende il pavimento di adesso. Prima restavano indietro fino alla riapertura della pianta.
 */
export function seguiDocumento(pianta: Pianta, progetto: Pick<StatoPianta, "locali" | "muri"> | undefined): Pianta {
  if (!progetto) return pianta;
  const muri = progetto.muri.filter((m) => m.stato !== "da_demolire");
  const locali = pianta.locali.flatMap((l) => {
    if (l.stato !== "nuovo") return [l];
    const ora = progetto.locali.find((x) => x.id === l.id);
    if (!ora) return [];
    return stessoPavimento(pavimentoDi(pianta.muri, l), ora.contorno) ? [l] : [conContorno(l, contornoDiLavoro(ora, muri, pianta.muri))];
  });
  return locali.length === pianta.locali.length && locali.every((l, i) => l === pianta.locali[i]) ? pianta : { ...pianta, locali };
}

/**
 * Nome e destinazione di una stanza. Nel progetto, le stanze di oggi (o quelle nate
 * dalle pareti) cambiano nome solo nel progetto: oggi restano come sono.
 */
export function rinominaStanza(
  pianta: Pianta,
  id: string,
  attuale: Pick<Locale, "nome" | "destinazione" | "finiture" | "unita">,
  campi: Partial<Pick<Locale, "nome" | "destinazione" | "finiture" | "unita">>,
  vista: Vista,
): Pianta {
  const diLavoro = pianta.locali.find((l) => l.id === id);
  if (diLavoro && (vista === "fatto" || diLavoro.stato === "nuovo")) {
    const aggiornata = modificaLocale(pianta, id, campi);
    // Le parti di un frazionamento hanno anche un override caricato dalla variante.
    // Se rimane quello vecchio, in salvataggio prevale sulla modifica appena fatta.
    if (diLavoro.stato !== "nuovo" || !pianta.nomiProgetto?.[id]) return aggiornata;
    const l = aggiornata.locali.find(x => x.id === id)!;
    return { ...aggiornata, nomiProgetto: { ...pianta.nomiProgetto,
      [id]: { nome: l.nome, destinazione: l.destinazione, finiture: l.finiture, unita: l.unita ?? null } } };
  }
  return { ...pianta, nomiProgetto: { ...pianta.nomiProgetto, [id]: { nome: attuale.nome, destinazione: attuale.destinazione, finiture: attuale.finiture,
    ...campi, unita: ("unita" in campi ? campi.unita : attuale.unita) ?? null } } };
}

// ─── Arredi, sanitari, quote e testi (fase 3 del piano di completamento) ──────

/** Come per le pareti: nel progetto un arredo di oggi non si sposta, si toglie (e se ne mette uno nuovo). */
export function aggiungiElemento(
  pianta: Pianta,
  voce: Pick<ElementoLavoro, "tipo" | "larghezza" | "profondita" | "altezza" | "etichetta" | "alzateCad" | "modello" | "trattiSimbolo"> & Partial<Pick<ElementoLavoro, "origine" | "origineMisure" | "fonteIngombro">>,
  centro: Punto,
  o: { stato?: StatoElemento; rotazione?: number } = {},
): { pianta: Pianta; id: string } {
  const id = nuovoId("arredo");
  const elemento: ElementoLavoro = {
    id,
    tipo: voce.tipo,
    ...(voce.etichetta ? { etichetta: voce.etichetta } : {}),
    centro: { x: Math.round(centro.x), y: Math.round(centro.y) },
    rotazione: o.rotazione ?? 0,
    larghezza: voce.larghezza,
    profondita: voce.profondita,
    ...(voce.altezza ? { altezza: voce.altezza } : {}),
    ...(voce.trattiSimbolo ? { trattiSimbolo: voce.trattiSimbolo } : {}),
    ...(voce.alzateCad ? { alzateCad: voce.alzateCad } : {}),
    ...(voce.modello ? { modello: voce.modello } : {}),
    stato: o.stato ?? "esistente",
    origine: voce.origine ?? (voce.trattiSimbolo ? "stimata" : "rilevata"),
    ...(voce.origineMisure ? { origineMisure: voce.origineMisure } : {}),
    ...(voce.fonteIngombro ? { fonteIngombro: voce.fonteIngombro } : {}),
  };
  return { pianta: { ...pianta, elementi: [...(pianta.elementi ?? []), elemento] }, id };
}

/** Una sola operazione di annulla per tutto il foglio. La conversione
 * conserva coordinate decimali, modello e provenienza di ogni misura. */
export function aggiungiDalProspetto(pianta: Pianta, vista: Vista, selezione: readonly Elemento[]): Pianta {
  if (!selezione.length) return pianta;
  const nuovi = selezione.map(e => elementoDaModello({ ...e, id: nuovoId("arredo") }, statoNuovo(vista)));
  return { ...pianta, elementi: [...(pianta.elementi ?? []), ...nuovi] };
}

/** Confermare una coordinata non conferma le altre, né l'altezza del mobile. */
export function correggiDalProspetto(pianta: Pianta, id: string, campi: { posizione?: Punto; quotaDaPavimento?: number }): Pianta {
  return { ...pianta, elementi: (pianta.elementi ?? []).map(e => {
    if (e.id !== id) return e;
    const origineMisure = { ...e.origineMisure };
    if (campi.posizione) origineMisure.posizione = "rilevata";
    if (campi.quotaDaPavimento !== undefined && tipoPuntoDi(e)) origineMisure.altezza = "rilevata";
    return { ...e, origineMisure,
      ...(campi.posizione ? { centro: capovolgi(campi.posizione) } : {}),
      ...(campi.quotaDaPavimento !== undefined ? { quotaDaPavimento: campi.quotaDaPavimento } : {}) };
  }) };
}

/** Orienta il fronte del mobile verso il compagno più vicino nella stessa stanza. */
export function bersaglioArredo(pianta: Pianta, e: ElementoLavoro, vista: Vista) {
  const tipo = e.tipo.startsWith("divano") ? "mobile_tv" : e.tipo === "mobile_tv" ? "divano" : e.tipo === "sedia" ? "tavolo" : undefined;
  if (!tipo) return undefined;
  const stanza = pianta.locali.find(l => visibile(l.stato, vista) && !(vista === "progetto" && l.stato === "da_demolire") && puntoNelPoligono(e.centro, l.contorno));
  if (!stanza) return undefined;
  const bersaglio = pianta.elementi?.filter(x => (x.tipo === tipo || (tipo === "divano" && x.tipo.startsWith("divano_")))
    && visibile(x.stato, vista) && !(vista === "progetto" && x.stato === "da_demolire") && dist(e.centro, x.centro) > 1 && puntoNelPoligono(x.centro, stanza.contorno))
    .sort((a, b) => dist(a.centro, e.centro) - dist(b.centro, e.centro))[0];
  if (!bersaglio) return undefined;
  return {tipo, rotazione: Math.atan2(e.centro.x - bersaglio.centro.x, bersaglio.centro.y - e.centro.y) * 180 / Math.PI};
}

/** Direzione parallela al muro più vicino che richiede meno rotazione al mobile. */
export function orientamentoParete(pianta: Pianta, elemento: ElementoLavoro, vista: Vista): number | undefined {
  const prossimo = muroPiuVicino(pianta, elemento.centro, Infinity,
    m => (vista === "fatto" ? m.stato !== "nuovo" : m.stato !== "da_demolire") && dist(m.p1, m.p2) > 0.5);
  if (!prossimo) return undefined;
  const {p1, p2} = prossimo.muro;
  const asse = Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180 / Math.PI;
  return asse + 180 * Math.round((elemento.rotazione - asse) / 180);
}

export function modificaElemento(
  pianta: Pianta,
  id: string,
  campi: Partial<Pick<ElementoLavoro, "centro" | "rotazione" | "larghezza" | "profondita" | "altezza" | "quotaDaPavimento" | "etichetta" | "tipo" | "modello" | "potenzaKw">>,
): Pianta {
  const norm = { ...campi };
  if (norm.rotazione != null) norm.rotazione = Math.round((((norm.rotazione % 360) + 360) % 360) * 100) / 100 % 360;
  const elementi = (pianta.elementi ?? []).map(e => {
    if (e.id !== id) return e;
    if (norm.tipo && norm.tipo !== e.tipo) {
      return { ...e, ...norm, origine: "stimata" as const, origineMisure: { posizione: e.origineMisure?.posizione ?? e.origine, rotazione: e.origineMisure?.rotazione ?? e.origine }, fonteIngombro: "catalogo" as const, alzateCad: undefined, modello: undefined, trattiSimbolo: undefined };
    }
    // Spostare o ruotare una sagoma non conferma le dimensioni ricavate dalla scala.
    const taglia = misureCambioModello(e, norm.modello);
    const origineMisure = { ...(taglia?.origineMisure ?? e.origineMisure) };
    if (norm.altezza !== undefined && (taglia || norm.altezza !== e.altezza)) origineMisure.altezza = "rilevata";
    for (const asse of ["larghezza", "profondita"] as const) {
      if (norm[asse] !== undefined && (taglia || norm[asse] !== e[asse])) origineMisure[asse] = "rilevata";
    }
    return { ...e, ...taglia, ...norm, ...(Object.keys(origineMisure).length ? { origineMisure } : {}) };
  });
  return { ...pianta, elementi };
}

export function ruotaElemento(pianta: Pianta, id: string, gradi: number): Pianta {
  const e = (pianta.elementi ?? []).find((x) => x.id === id);
  return e ? modificaElemento(pianta, id, { rotazione: e.rotazione + gradi }) : pianta;
}

/** Copia accanto all'originale (40 cm più in là), con lo stato della vista. */
export function duplicaElemento(pianta: Pianta, id: string, vista: Vista): { pianta: Pianta; id: string | null } {
  const e = (pianta.elementi ?? []).find((x) => x.id === id);
  if (!e) return { pianta, id: null };
  return aggiungiElemento(pianta, e, { x: e.centro.x + 40, y: e.centro.y + 40 }, { stato: statoNuovo(vista), rotazione: e.rotazione });
}

/** Nel progetto un arredo di oggi si «toglie» (resta in giallo) e un secondo clic lo rimette. */
export function eliminaElemento(pianta: Pianta, id: string, vista: Vista = "fatto"): Pianta {
  const e = (pianta.elementi ?? []).find((x) => x.id === id);
  if (!e) return pianta;
  if (vista === "progetto" && e.stato !== "nuovo") {
    const stato: StatoElemento = e.stato === "da_demolire" ? "esistente" : "da_demolire";
    return { ...pianta, elementi: (pianta.elementi ?? []).map((x) => (x.id === id ? { ...x, stato } : x)) };
  }
  return { ...pianta, elementi: (pianta.elementi ?? []).filter((x) => x.id !== id) };
}

// ─── Lotto e aree esterne ────────────────────────────────────────────────────

export function aggiungiArea(pianta: Pianta, tipo: TipoArea, contorno: Punto[], vista: Vista = "fatto"): { pianta: Pianta; id: string } {
  const id = nuovoId("area");
  const area: AreaLavoro = { id, tipo, contorno: contorno.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })), stato: statoNuovo(vista) };
  // il lotto sta sotto tutto: va in testa, le altre aree sopra
  const aree = tipo === "lotto" ? [area, ...(pianta.aree ?? [])] : [...(pianta.aree ?? []), area];
  return { pianta: { ...pianta, aree }, id };
}

export function modificaArea(pianta: Pianta, id: string, campi: Partial<Pick<AreaLavoro, "tipo" | "nome" | "recinzione" | "contorno" | "quota">>): Pianta {
  return { ...pianta, aree: (pianta.aree ?? []).map((a) => (a.id === id ? { ...a, ...campi } : a)) };
}

/** Come per gli arredi: nel progetto un'area di oggi si segna da togliere (e un altro clic la rimette). */
export function eliminaArea(pianta: Pianta, id: string, vista: Vista = "fatto"): Pianta {
  const a = (pianta.aree ?? []).find((x) => x.id === id);
  if (!a) return pianta;
  if (vista === "progetto" && a.stato !== "nuovo") {
    const stato: StatoElemento = a.stato === "da_demolire" ? "esistente" : "da_demolire";
    return { ...pianta, aree: (pianta.aree ?? []).map((x) => (x.id === id ? { ...x, stato } : x)) };
  }
  return { ...pianta, aree: (pianta.aree ?? []).filter((x) => x.id !== id) };
}

export function aggiungiQuota(pianta: Pianta, p1: Punto, p2: Punto, scostamento = 40, opzioni: Pick<QuotaLavoro, "riferimenti" | "soloProgetto"> = {}): { pianta: Pianta; id: string } {
  const id = nuovoId("quota");
  return { pianta: { ...pianta, quote: [...(pianta.quote ?? []), { id, p1: { ...p1 }, p2: { ...p2 }, scostamento, ...opzioni }] }, id };
}

export function modificaQuota(pianta: Pianta, id: string, campi: Partial<Pick<QuotaLavoro, "p1" | "p2" | "scostamento">>): Pianta {
  return { ...pianta, quote: (pianta.quote ?? []).map(q => {
    if (q.id !== id) return q;
    const riferimenti = { ...q.riferimenti };
    if (campi.p1) delete riferimenti.p1;
    if (campi.p2) delete riferimenti.p2;
    return { ...q, ...campi, riferimenti: riferimenti.p1 || riferimenti.p2 ? riferimenti : undefined };
  }) };
}

export function eliminaQuota(pianta: Pianta, id: string): Pianta {
  return { ...pianta, quote: (pianta.quote ?? []).filter((q) => q.id !== id) };
}

export function aggiungiTesto(pianta: Pianta, posizione: Punto, testo = "Testo"): { pianta: Pianta; id: string } {
  const id = nuovoId("testo");
  return { pianta: { ...pianta, testi: [...(pianta.testi ?? []), { id, posizione: { x: Math.round(posizione.x), y: Math.round(posizione.y) }, testo, rotazione: 0 }] }, id };
}

export function modificaTesto(pianta: Pianta, id: string, campi: Partial<Pick<TestoLavoro, "posizione" | "testo" | "rotazione">>): Pianta {
  return { ...pianta, testi: (pianta.testi ?? []).map((t) => (t.id === id ? { ...t, ...campi } : t)) };
}

export function eliminaTesto(pianta: Pianta, id: string): Pianta {
  return { ...pianta, testi: (pianta.testi ?? []).filter((t) => t.id !== id) };
}

// ─── più oggetti insieme (fase 4): arredi, quote e testi ───────────────────
// Pareti e stanze restano una per volta: spostarle in gruppo romperebbe stanze e aperture.

export interface Gruppo {
  elementi: string[];
  quote: string[];
  testi: string[];
}

export const gruppoVuoto = (): Gruppo => ({ elementi: [], quote: [], testi: [] });
export const quantiNelGruppo = (g: Gruppo) => g.elementi.length + g.quote.length + g.testi.length;

/** Gli oggetti del gruppo che si possono toccare in questa vista (gli arredi di oggi nel progetto no). */
export function gruppoModificabile(pianta: Pianta, g: Gruppo, vista: Vista): Gruppo {
  const el = new Set(g.elementi);
  return {
    elementi: (pianta.elementi ?? []).filter((e) => el.has(e.id) && modificabile(e.stato, vista)).map((e) => e.id),
    quote: (pianta.quote ?? []).filter((q) => g.quote.includes(q.id) && (vista === "progetto" || !q.soloProgetto)).map((q) => q.id),
    testi: (pianta.testi ?? []).filter((t) => g.testi.includes(t.id)).map((t) => t.id),
  };
}

/** Ciò che sta tutto dentro il riquadro: il centro di un arredo, i due capi di una quota, un testo. */
export function gruppoNelRiquadro(pianta: Pianta, a: Punto, b: Punto, vista: Vista): Gruppo {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  const dentro = (p: Punto) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
  return {
    elementi: (pianta.elementi ?? []).filter((e) => visibile(e.stato, vista) && dentro(e.centro)).map((e) => e.id),
    quote: (pianta.quote ?? []).filter((q) => (vista === "progetto" || !q.soloProgetto) && dentro(q.p1) && dentro(q.p2)).map((q) => q.id),
    testi: (pianta.testi ?? []).filter((t) => dentro(t.posizione)).map((t) => t.id),
  };
}

/** Il centro del riquadro che contiene il gruppo: perno per ruotare e specchiare. */
export function centroGruppo(pianta: Pianta, g: Gruppo): Punto | null {
  const punti: Punto[] = [
    ...(pianta.elementi ?? []).filter((e) => g.elementi.includes(e.id)).map((e) => e.centro),
    ...(pianta.quote ?? []).filter((q) => g.quote.includes(q.id)).flatMap((q) => [q.p1, q.p2]),
    ...(pianta.testi ?? []).filter((t) => g.testi.includes(t.id)).map((t) => t.posizione),
  ];
  if (!punti.length) return null;
  const xs = punti.map((p) => p.x), ys = punti.map((p) => p.y);
  return { x: Math.round((Math.min(...xs) + Math.max(...xs)) / 2), y: Math.round((Math.min(...ys) + Math.max(...ys)) / 2) };
}

function trasformaGruppo(
  pianta: Pianta,
  g: Gruppo,
  punto: (p: Punto) => Punto,
  angolo: (r: number) => number,
  scambiaQuota = false,
): Pianta {
  // «+ 0» toglie i -0 che la rotazione lascia
  const arr = (p: Punto) => { const q = punto(p); return { x: Math.round(q.x) + 0, y: Math.round(q.y) + 0 }; };
  const norm = (r: number) => (((Math.round(r) % 360) + 360) % 360) + 0;
  return {
    ...pianta,
    elementi: (pianta.elementi ?? []).map((e) => (g.elementi.includes(e.id) ? {
      ...e, centro: arr(e.centro), rotazione: norm(angolo(e.rotazione)),
      ...(scambiaQuota && e.alzateCad ? { alzateCad: e.alzateCad.map(([a, b]): [Punto, Punto] => [{ ...a, x: -a.x }, { ...b, x: -b.x }]) } : {}),
    } : e)),
    quote: (pianta.quote ?? []).map((q) => {
      if (!g.quote.includes(q.id)) return q;
      const p1 = arr(q.p1), p2 = arr(q.p2);
      return { ...q, p1: scambiaQuota ? p2 : p1, p2: scambiaQuota ? p1 : p2, riferimenti: undefined };
    }),
    testi: (pianta.testi ?? []).map((t) => (g.testi.includes(t.id) ? { ...t, posizione: arr(t.posizione), rotazione: norm(angolo(t.rotazione)) } : t)),
  };
}

export function spostaGruppo(pianta: Pianta, g: Gruppo, delta: Punto): Pianta {
  return trasformaGruppo(pianta, g, (p) => ({ x: p.x + delta.x, y: p.y + delta.y }), (r) => r);
}

/** Ruota di 90° in senso orario sullo schermo attorno al centro del gruppo. */
export function ruotaGruppo(pianta: Pianta, g: Gruppo, gradi = 90): Pianta {
  const c = centroGruppo(pianta, g);
  if (!c) return pianta;
  const a = (gradi * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  return trasformaGruppo(pianta, g, (p) => ({ x: c.x + (p.x - c.x) * cos - (p.y - c.y) * sin, y: c.y + (p.x - c.x) * sin + (p.y - c.y) * cos }), (r) => r + gradi);
}

/**
 * Specchia sinistra↔destra attorno al centro del gruppo. Le quote si scambiano i capi così la
 * linea di quota resta dal lato giusto; i testi restano leggibili (cambia solo la posizione e l'inclinazione).
 */
export function specchiaGruppo(pianta: Pianta, g: Gruppo): Pianta {
  const c = centroGruppo(pianta, g);
  if (!c) return pianta;
  return trasformaGruppo(pianta, g, (p) => ({ x: 2 * c.x - p.x, y: p.y }), (r) => -r, true);
}

/** Copia il gruppo spostato di poco; ritorna il gruppo delle copie (che resta selezionato). */
export function duplicaGruppo(pianta: Pianta, g: Gruppo, vista: Vista, delta: Punto = { x: 40, y: 40 }): { pianta: Pianta; gruppo: Gruppo } {
  const nuovo = gruppoVuoto();
  let p = pianta;
  for (const e of (pianta.elementi ?? []).filter((x) => g.elementi.includes(x.id))) {
    const r = aggiungiElemento(p, e, { x: e.centro.x + delta.x, y: e.centro.y + delta.y }, { stato: statoNuovo(vista), rotazione: e.rotazione });
    p = r.pianta;
    nuovo.elementi.push(r.id);
  }
  for (const q of (pianta.quote ?? []).filter((x) => g.quote.includes(x.id))) {
    const r = aggiungiQuota(p, { x: q.p1.x + delta.x, y: q.p1.y + delta.y }, { x: q.p2.x + delta.x, y: q.p2.y + delta.y }, q.scostamento, { soloProgetto: vista === "progetto" });
    p = r.pianta;
    nuovo.quote.push(r.id);
  }
  for (const t of (pianta.testi ?? []).filter((x) => g.testi.includes(x.id))) {
    const r = aggiungiTesto(p, { x: t.posizione.x + delta.x, y: t.posizione.y + delta.y }, t.testo);
    p = modificaTesto(r.pianta, r.id, { rotazione: t.rotazione });
    nuovo.testi.push(r.id);
  }
  return { pianta: p, gruppo: nuovo };
}

export function eliminaGruppo(pianta: Pianta, g: Gruppo, vista: Vista): Pianta {
  let p = pianta;
  for (const id of g.elementi) p = eliminaElemento(p, id, vista);
  return {
    ...p,
    quote: (p.quote ?? []).filter((q) => !g.quote.includes(q.id)),
    testi: (p.testi ?? []).filter((t) => !g.testi.includes(t.id)),
  };
}

// ─── Pareti curve ────────────────────────────────────────────────────────────

/**
 * Punti di un arco da a a b con la freccia data (cm, distanza del centro dell'arco dalla
 * corda; positiva a sinistra di a→b sullo schermo). Esclusi a e b.
 */
export function puntiArco(a: Punto, b: Punto, freccia: number, segmenti: number): Punto[] {
  const c = dist(a, b);
  if (c < 1 || Math.abs(freccia) < 1 || segmenti < 2) return [];
  const f = Math.min(Math.abs(freccia), c / 2) * Math.sign(freccia);
  const r = (c * c) / (8 * Math.abs(f)) + Math.abs(f) / 2;
  const u = { x: (b.x - a.x) / c, y: (b.y - a.y) / c };
  const sinistra = { x: u.y, y: -u.x }; // y in giù: a sinistra di a→b
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  // il centro sta dalla parte opposta alla freccia
  const centro = { x: m.x - sinistra.x * Math.sign(f) * (r - Math.abs(f)), y: m.y - sinistra.y * Math.sign(f) * (r - Math.abs(f)) };
  const angA = Math.atan2(a.y - centro.y, a.x - centro.x);
  let angB = Math.atan2(b.y - centro.y, b.x - centro.x);
  // il verso che passa per la cima della freccia
  const cima = { x: m.x + sinistra.x * f, y: m.y + sinistra.y * f };
  const angC = Math.atan2(cima.y - centro.y, cima.x - centro.x);
  const tra = (x: number, d: number, e: number) => { const n = (v: number) => ((v - d) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI); return n(x) <= n(e); };
  if (!tra(angC, angA, angB)) angB = angB > angA ? angB - 2 * Math.PI : angB + 2 * Math.PI;
  else if (angB < angA) angB += 2 * Math.PI;
  const out: Punto[] = [];
  for (let i = 1; i < segmenti; i++) {
    const t = angA + ((angB - angA) * i) / segmenti;
    out.push({ x: Math.round((centro.x + r * Math.cos(t)) * 10) / 10, y: Math.round((centro.y + r * Math.sin(t)) * 10) / 10 });
  }
  return out;
}

export type FormaParete = "arco" | "bovindo" | "nicchia";

/** Il fronte del bovindo e della nicchia è centrato sulla corda originale. */
export function puntiSagomaParete(a: Punto, b: Punto, profondita: number, forma: FormaParete, fronte: number, segmenti = 8): Punto[] {
  const corda = dist(a, b);
  if (!Number.isFinite(profondita) || Math.abs(profondita) < 1 || corda < 1) return [];
  if (forma === "arco") return puntiArco(a, b, profondita, segmenti);
  if (!Number.isFinite(fronte) || fronte < 1 || fronte >= corda) return [];
  const ux = (b.x - a.x) / corda, uy = (b.y - a.y) / corda;
  const spalla = (corda - fronte) / 2;
  const punto = (s: number, h: number): Punto => ({
    x: a.x + ux * s + uy * h, y: a.y + uy * s - ux * h,
  });
  const facciata = [punto(spalla, profondita), punto(corda - spalla, profondita)];
  return forma === "bovindo" ? facciata : [punto(spalla, 0), ...facciata, punto(corda - spalla, 0)];
}

export function curvaParete(pianta: Pianta, id: string, freccia: number, segmenti = 8) {
  return sagomaParete(pianta, id, freccia, "arco", 0, segmenti);
}

export function sagomaParete(pianta: Pianta, id: string, freccia: number, forma: FormaParete, fronte: number, segmenti = 8): { pianta: Pianta; ok: boolean; motivo?: string } {
  const m = pianta.muri.find((x) => x.id === id);
  if (!m) return { pianta, ok: false, motivo: "Parete non trovata." };
  if (m.bloccato) return { pianta, ok: false, motivo: "Sblocca la parete prima di cambiarne la forma." };
  if (pianta.aperture.some((a) => a.muroId === id)) return { pianta, ok: false, motivo: "Questa parete contiene porte o finestre. Dividila e sagoma un tratto libero." };
  const quotata = pianta.quote?.some(q => [q.riferimenti, q.riferimentiFatto].some(refs =>
    Object.values(refs ?? {}).some(r => r.muroId === id || (r.tipo === "intersezione" && r.altroMuroId === id))));
  if (quotata) return { pianta, ok: false, motivo: "La parete ha quote agganciate. Sgancia le quote prima di cambiarne la forma." };
  // un angolo di stanza a metà parete: la parete fa da lato a più stanze, la curva le romperebbe
  const lm = dist(m.p1, m.p2);
  const aMeta = pianta.locali.some((l) => l.contorno.some((q) => {
    const t = ((q.x - m.p1.x) * (m.p2.x - m.p1.x) + (q.y - m.p1.y) * (m.p2.y - m.p1.y)) / (lm * lm);
    const piede = { x: m.p1.x + t * (m.p2.x - m.p1.x), y: m.p1.y + t * (m.p2.y - m.p1.y) };
    return t > 0.01 && t < 0.99 && dist(q, piede) < 2;
  }));
  if (aMeta) return { pianta, ok: false, motivo: "Questa parete fa da lato a più stanze: dividila (o disegna una parete solo dove serve la curva) e curva quel tratto." };
  const punti = puntiSagomaParete(m.p1, m.p2, freccia, forma, fronte, segmenti);
  if (!punti.length) return { pianta, ok: false, motivo: "Verifica profondità e larghezza del fronte." };
  const catena = [m.p1, ...punti, m.p2];
  const altre = pianta.muri.filter(x => x.id !== id && !(x.stato === "da_demolire" && m.stato === "nuovo") && !(x.stato === "nuovo" && m.stato === "da_demolire"));
  const interno = (q: Punto, a: Punto, b: Punto) => dist(q, a) > 0.5 && dist(q, b) > 0.5 && sulSegmento(q, a, b);
  const interferisce = altre.some(x => {
    if ([x.p1, x.p2].some(q => interno(q, m.p1, m.p2))) return true;
    return catena.slice(1).some((b, i) => {
      const a = catena[i];
      return segmentiSiIncrociano(a, b, x.p1, x.p2) || [x.p1, x.p2].some(q => interno(q, a, b))
        || punti.some(q => sulSegmento(q, x.p1, x.p2));
    });
  });
  if (interferisce) return { pianta, ok: false, motivo: "La sagoma incontra un’altra parete. Cambia profondità, verso o tratto." };
  const nuovi: Muro[] = catena.slice(1).map((q, i) => ({ ...m, id: i === 0 ? m.id : nuovoId("muro"), p1: { ...catena[i] }, p2: { ...q } }));
  const vicino = (p: Punto, q: Punto) => dist(p, q) < 2;
  const locali = pianta.locali.map((l) => {
    const c = l.contorno;
    for (let i = 0; i < c.length; i++) {
      const p = c[i], q = c[(i + 1) % c.length];
      const dritto = vicino(p, m.p1) && vicino(q, m.p2);
      const rovescio = vicino(p, m.p2) && vicino(q, m.p1);
      if (!dritto && !rovescio) continue;
      const dentro = dritto ? punti : [...punti].reverse();
      return { ...l, contorno: [...c.slice(0, i + 1), ...dentro, ...c.slice(i + 1)] };
    }
    return l;
  });
  return { pianta: { ...pianta, muri: pianta.muri.flatMap((x) => (x.id === id ? nuovi : [x])), locali }, ok: true };
}
