/**
 * Impianti dalla pianta: linee stimate e potenza del clima.
 *
 * Dai simboli si stimano i percorsi iniziali. Il disegno può sostituire il
 * tratto orizzontale di ciascun collegamento prima di calcolarne i metri:
 * - elettrico: dal quadro a ogni presa, interruttore, punto luce e split. Il tratto
 *   orizzontale va lungo le pareti (distanza «a squadra», |dx| + |dy|), più le
 *   calate in verticale (quadro a 1,60 m, presa a 0,30 m, punto luce a soffitto).
 *   Il corrugato è il percorso; il cavo vale tre conduttori (fase, neutro, terra);
 * - acqua: dal collettore (o dalla caldaia) a ogni punto acqua e sanitario;
 *   due tubi, acqua fredda e calda;
 * - scarichi: da ogni sanitario, lavatrice e punto di scarico alla colonna più vicina;
 * - clima: da ogni split all'unità esterna più vicina, con linea frigorifera
 *   (due tubi di rame), e dallo split al recapito ipotizzato per lo scarico condensa.
 * Il percorso stimato resta dentro casa e segue le pareti (`instradamento.ts`): è lo stesso in
 * editor, tavole e 3D.
 * A ogni percorso si aggiunge lo sfrido (10%). Sono quantità STIMATE, da controllare.
 *
 * Coordinate e misure del modello: cm, y in su.
 */
import { eAmbienteInterno, ID_COLLETTORE_RADIANTE, type CollettoreRadiante } from "./modello.ts";
import type { CircuitoDedicato, Elemento, LineaImpianto, Locale, Punto, StatoPianta, TracciatoImpianto } from "./modello.ts";
import { COLORI_RETI_ENERGIA } from "./energiaVilla.ts";
import { areaPoligono, distanza } from "./geometria.ts";
import { instradatore, PESO_ALTRA_UNITA, PESO_PERTINENZA, vaniDaAttraversare, type Instrada, type MuroDaAttraversare } from "./instradamento.ts";
export type { LineaImpianto } from "./modello.ts";

export interface Percorso {
  linea: LineaImpianto;
  circuito?: CircuitoDedicato;
  /** Chiave della stessa tratta nei disegni precedenti alle linee dedicate. */
  chiaveLegacy?: string;
  daId: string;
  aId: string;
  da: Punto;
  a: Punto;
  /** Presente quando il tratto orizzontale segue il disegno dell’utente. */
  vertici?: Punto[];
  /** Le svolte del percorso stimato, quando si conoscono le pareti. */
  svolte?: Punto[];
  /** Orizzontale + verticale, senza sfrido, in cm. */
  lunghezzaCm: number;
}

export const SFRIDO = 0.1;

/**
 * Un colore per rete, lo stesso in editor, tavole e 3D. Rosso e giallo non ci sono: nel progetto sono
 * i muri da costruire e da demolire, e una linea rossa si confondeva con un tramezzo nuovo.
 */
export const COLORI_LINEE: Record<LineaImpianto, string> = {
  ...COLORI_RETI_ENERGIA,
  elettrica: "#a21caf", acqua: "#2563eb", scarico: "#92400e", frigorifera: "#0891b2", condensa: "#4d7c0f", riscaldamento: "#ea580c",
};

/** Altezza da terra del punto di arrivo (cm), quando il simbolo non la dice. */
const QUOTA: Record<string, number> = {
  quadro_elettrico: 160, presa: 30, interruttore: 110, punto_luce: 270, split: 220, unita_esterna: 30,
  punto_acqua: 50, lavabo: 55, wc: 20, bidet: 20, doccia: 10, vasca: 10, lavatrice: 60, lavastoviglie: 60, cucina: 60, cucina_lineare: 60, cucina_angolare: 60, caldaia: 150,
  inverter: 140, batteria_accumulo: 40, wallbox: 120, camino_elettrico: 30, camino_pellet: 30,
  vmc:245,termostato:150,bocchetta_vmc_mandata:240,bocchetta_vmc_estrazione:240,presa_aria_esterna:220,espulsione_aria:220,
  scarico: 0, colonna_scarico: 0, collettore: 40, termosifone: 15, pompa_calore: 30, bollitore: 120,
  // Punti del rilievo di un bagno (shared/planimetrie/puntiRilievo.ts): l'attacco della lavatrice è
  // carico e scarico insieme; la valvola d'arresto e la scatola di derivazione non sono utenze.
  attacco_lavatrice: 60, valvola_arresto: 100, aspiratore: 230, scatola_derivazione: 250,
};

const UTENZE_ELETTRICHE = new Set(["presa", "interruttore", "punto_luce", "split", "unita_esterna", "caldaia", "pompa_calore", "camino_elettrico", "camino_pellet", "unita_canalizzata", "vmc", "termostato", "aspiratore"]);
const UTENZE_ACQUA = new Set(["punto_acqua", "attacco_lavatrice", "lavabo", "wc", "bidet", "doccia", "vasca", "lavatrice", "lavastoviglie", "cucina", "cucina_lineare", "cucina_angolare"]);
const UTENZE_SCARICO = new Set(["scarico", "attacco_lavatrice", "lavabo", "wc", "bidet", "doccia", "vasca", "lavatrice", "lavastoviglie", "cucina", "cucina_lineare", "cucina_angolare"]);
const CUCINE = new Set(["cucina", "cucina_lineare", "cucina_angolare"]);
const UTENZE_DEDICATE = ["cappa", "frigorifero", "lavastoviglie", "lavatrice", "scaldasalviette"] as const;
const CIRCUITI_CUCINA = ["induzione", "forno", "lavastoviglie", "frigorifero", "cappa"] as const;
// I moduli venduti singolarmente hanno attacchi propri. Le cucine composte e
// i documenti senza variante mantengono la stima della cucina completa.
const MODULI_CUCINA: Record<string, { acqua: boolean; circuiti: readonly CircuitoDedicato[] }> = {
  basi: { acqua: false, circuiti: [] },
  "kenney-kitchen-cabinet": { acqua: false, circuiti: [] },
  "kenney-kitchen-cabinet-drawer": { acqua: false, circuiti: [] },
  "kenney-kitchen-bar": { acqua: false, circuiti: [] },
  "kenney-kitchen-bar-end": { acqua: false, circuiti: [] },
  "kenney-kitchen-cabinet-corner-inner": { acqua: false, circuiti: [] },
  "kenney-kitchen-cabinet-corner-round": { acqua: false, circuiti: [] },
  "kenney-kitchen-sink": { acqua: true, circuiti: [] },
  "kenney-kitchen-stove": { acqua: false, circuiti: ["forno"] },
  "kenney-kitchen-stove-electric": { acqua: false, circuiti: ["induzione", "forno"] },
};
const moduloCucina = (e: ElementoImpianto) => CUCINE.has(e.tipo) && e.modello ? MODULI_CUCINA[e.modello] : undefined;
export const haAttaccoAcqua = (e: ElementoImpianto) => UTENZE_ACQUA.has(e.tipo) && moduloCucina(e)?.acqua !== false;
export const DATI_CIRCUITO: Record<CircuitoDedicato, { nome: string; quota: number; sezioneIndicativa: number }> = {
  induzione: { nome: "Piano a induzione", quota: 30, sezioneIndicativa: 6 },
  forno: { nome: "Forno", quota: 30, sezioneIndicativa: 2.5 },
  lavastoviglie: { nome: "Lavastoviglie", quota: 30, sezioneIndicativa: 2.5 },
  frigorifero: { nome: "Frigorifero", quota: 0, sezioneIndicativa: 2.5 },
  cappa: { nome: "Cappa", quota: 200, sezioneIndicativa: 1.5 },
  lavatrice: { nome: "Lavatrice", quota: 60, sezioneIndicativa: 2.5 },
  scaldasalviette: { nome: "Scaldasalviette (ipotesi elettrica)", quota: 30, sezioneIndicativa: 2.5 },
};
const utenzaDedicata = (tipo: string): tipo is typeof UTENZE_DEDICATE[number] => UTENZE_DEDICATE.some(t => t === tipo);
export const eElementoElettrico = (tipo: string) => tipo === "quadro_elettrico" || UTENZE_ELETTRICHE.has(tipo) || CUCINE.has(tipo) || tipo === "cappa_integrata" || utenzaDedicata(tipo);
export const eElementoScarico = (tipo: string) => tipo === "colonna_scarico" || UTENZE_SCARICO.has(tipo);
const SORGENTI_ACQUA = ["collettore", "caldaia", "bollitore"];
const GENERATORI = ["caldaia", "pompa_calore"];

/** Quanto basta di un simbolo per stimare le linee (vale per il modello e per l'editor). */
export type ElementoImpianto = Pick<Elemento, "id" | "tipo" | "posizione" | "stato" | "modello" | "altezza">;

const squadra = (a: Punto, b: Punto) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const quota = (e: ElementoImpianto) => quotaPunto(e.tipo, e.altezza);
/** Altezza da terra (cm) a cui una linea arriva a un simbolo di questo tipo: serve anche al 3D per disegnare le calate. */
export const quotaPunto = (tipo: string, altezza?: number) =>
  altezza !== undefined && altezza > 0 && ["presa", "interruttore", "punto_luce", "campo_fotovoltaico", "terminale_fumi", "unita_canalizzata", "bocchetta_mandata", "bocchetta_ripresa", "camino_legna", "camino_gas", "camino_pellet", "inverter", "wallbox", "vmc", "termostato", "bocchetta_vmc_mandata", "bocchetta_vmc_estrazione", "presa_aria_esterna", "espulsione_aria"].includes(tipo) ? altezza : QUOTA[tipo] ?? 0;

function piuVicino(da: ElementoImpianto, fra: ElementoImpianto[]): ElementoImpianto | null {
  let migliore: ElementoImpianto | null = null;
  for (const f of fra) if (!migliore || squadra(da.posizione, f.posizione) < squadra(da.posizione, migliore.posizione)) migliore = f;
  return migliore;
}


/**
 * I percorsi stimati di uno stato della pianta. Senza quadro (o collettore, colonna,
 * unità esterna) quella linea non si stima: lo dice `mancano`.
 */
export function percorsiImpianti(stato: StatoPianta) {
  return percorsiDaElementi(stato.elementi, stato.locali, stato.tracciatiImpianti, stato.collettoreRadiante, pareti(stato));
}

/** Le pareti che le linee incontrano, coi vani da cui possono passare. */
export function pareti({ muri, aperture }: Pick<StatoPianta, "muri" | "aperture">): MuroDaAttraversare[] {
  return muri.filter(m => m.stato !== "da_demolire")
    .map(m => ({ p1: m.p1, p2: m.p2, spessore: m.spessore, vani: vaniDaAttraversare(aperture, m.id) }));
}

export function chiaveTratto({ linea, daId, aId, circuito }: Omit<TracciatoImpianto, "vertici">) {
  return `${linea}:${daId}:${aId}${circuito ? `:${circuito}` : ""}`;
}

export function puntiPercorso(p: Percorso): Punto[] {
  return [p.da, ...(p.vertici ?? p.svolte ?? [{ x: p.a.x, y: p.da.y }]), p.a];
}

const sviluppo = (punti: Punto[]) => punti.slice(1).reduce((cm, punto, i) => cm + distanza(punti[i], punto), 0);

export function percorsoConVertici(p: Percorso, vertici: Punto[]): Percorso {
  return {
    ...p, vertici,
    lunghezzaCm: sviluppo([p.da, ...vertici, p.a]) + Math.max(0, p.lunghezzaCm - sviluppo(puntiPercorso(p))),
  };
}

export interface AttraversamentoImpianto {
  punto: Punto;
  muroId: string;
  tipoMuro: StatoPianta["muri"][number]["tipo"];
  aperturaId?: string;
}

/** Incroci in proiezione. La quota di posa va riscontrata sul progetto. */
export function attraversamentiImpianto(p: Percorso, stato: Pick<StatoPianta, "muri" | "aperture">): AttraversamentoImpianto[] {
  if (!p.vertici) return [];
  const punti = puntiPercorso(p);
  const esiti: AttraversamentoImpianto[] = [];
  for (const muro of stato.muri) {
    if (muro.stato === "da_demolire") continue;
    const aperture = stato.aperture.filter(a => a.muroId === muro.id && a.stato !== "da_demolire");
    const mx = muro.p2.x - muro.p1.x, my = muro.p2.y - muro.p1.y;
    const lunghezza = Math.hypot(mx, my);
    for (let i = 1; i < punti.length; i++) {
      const a = punti[i - 1], b = punti[i];
      const dx = b.x - a.x, dy = b.y - a.y;
      const det = dx * my - dy * mx;
      if (Math.abs(det) < 1e-6) continue;
      const x = muro.p1.x - a.x, y = muro.p1.y - a.y;
      const t = (x * my - y * mx) / det;
      const u = (x * dy - y * dx) / det;
      if (t <= 0 || t > 1 || (t === 1 && i === punti.length - 1) || u < 0 || u > 1) continue;
      const offset = u * lunghezza;
      const apertura = aperture.find(v => offset >= v.offset && offset <= v.offset + v.larghezza);
      esiti.push({ punto: { x: a.x + t * dx, y: a.y + t * dy }, muroId: muro.id, tipoMuro: muro.tipo, aperturaId: apertura?.id });
    }
  }
  return esiti;
}

function dentroPoligono(p: Punto, poly: readonly Punto[]): boolean {
  let s = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) s = !s;
  }
  return s;
}

export type PartenzaMancante = "quadro_elettrico" | "collettore" | "colonna_scarico" | "unita_esterna" | "generatore" | "recapito_condensa" | "inverter" | "unita_canalizzata" | "terminale_fumi" | "vmc" | "presa_aria_esterna" | "espulsione_aria";

export const FRASE_MANCA: Record<PartenzaMancante, string> = {
  vmc:"l’unità VMC",presa_aria_esterna:"il terminale di presa aria esterna",espulsione_aria:"il terminale di espulsione aria",
  inverter:"l’inverter", unita_canalizzata:"l’unità interna canalizzata", terminale_fumi:"il terminale fumario da verificare",
  quadro_elettrico: "il quadro elettrico",
  collettore: "il collettore (o la caldaia)",
  colonna_scarico: "la colonna di scarico",
  unita_esterna: "l'unità esterna del clima",
  recapito_condensa: "un recapito per la condensa da verificare",
  generatore: "la caldaia o la pompa di calore",
};

/** Il simbolo da posare per avere quella partenza: ne basta uno. */
export const PEZZI_PARTENZA: Record<PartenzaMancante, readonly string[]> = {
  quadro_elettrico: ["quadro_elettrico"], collettore: ["collettore"], colonna_scarico: ["colonna_scarico"], recapito_condensa: ["scarico"],
  unita_esterna: ["unita_esterna"], generatore: ["caldaia", "pompa_calore"], inverter: ["inverter"], unita_canalizzata: ["unita_canalizzata"],
  terminale_fumi: ["terminale_fumi"], vmc: ["vmc"], presa_aria_esterna: ["presa_aria_esterna"], espulsione_aria: ["espulsione_aria"],
};

/**
 * `stanze`: i contorni dei locali. Con le stanze l'elettrico si stima come si posa: dal quadro
 * una dorsale al punto più vicino di ogni stanza, poi di punto in punto dentro la stanza.
 * Senza, ogni punto ha la sua linea dal quadro (stima per eccesso).
 */
type StanzaImpianti = readonly Punto[] | (Pick<Locale, "contorno" | "unita" | "aperto"> & { destinazione?: string });
const eComune = (unita: string) => /comun|condominial|androne/i.test(unita);

/** `muri`: con le pareti ogni linea stimata trova la sua strada dentro casa; senza, fa un angolo solo. */
export function percorsiDaElementi(elementi: readonly ElementoImpianto[], stanze: readonly StanzaImpianti[] = [], tracciati: readonly TracciatoImpianto[] = [], collettore?: CollettoreRadiante,
  muri: readonly MuroDaAttraversare[] = []) {
  // quelli da togliere non contano
  const el = elementi.filter((e) => e.stato !== "da_demolire");
  const percorsi: Percorso[] = [];
  const mancano: PartenzaMancante[] = [];
  const mancanoPerUnita = new Map<string, { partenza: PartenzaMancante; unita: string }>();
  const puntiSenzaUnita = new Set<string>();
  const tipo = (t: string) => el.filter((e) => e.tipo === t);
  const contorni = stanze.map(s => "contorno" in s
    ? { punti: s.contorno, unita: s.unita?.trim() ?? "", esterna: !eAmbienteInterno({ destinazione: s.destinazione ?? "", aperto: s.aperto }) }
    : { punti: s as Punto[], unita: "", esterna: false });
  const haUnita = contorni.some(c => c.unita);
  const locali = new Map(el.map(e => [e.id, contorni.findIndex(c => c.punti.length >= 3 && dentroPoligono(e.posizione, c.punti))]));
  const collettorePiano: ElementoImpianto | undefined = collettore && { id: ID_COLLETTORE_RADIANTE, tipo: "collettore_radiante", posizione: collettore.posizione };
  if (collettorePiano) locali.set(collettorePiano.id, contorni.findIndex(c => dentroPoligono(collettorePiano.posizione, c.punti)));
  const unita = (e: ElementoImpianto) => contorni[locali.get(e.id) ?? -1]?.unita ?? "";
  const sorgentiCompatibili = (u: ElementoImpianto, sorgenti: ElementoImpianto[], ammetteColonnaComune = false) => {
    if (!haUnita) return sorgenti;
    const sigla = unita(u).toLowerCase();
    if (!sigla) return [];
    return sorgenti.filter(s => unita(s).toLowerCase() === sigla || (ammetteColonnaComune && eComune(unita(s))));
  };
  // Una linea non passa dalla casa di un altro: ogni unità ha la sua strada.
  const strade = new Map<string, Instrada>();
  const conSvolte = (p: Percorso): Percorso => {
    if (!muri.length) return p;
    const proprie = [p.daId, p.aId].map(id => contorni[locali.get(id) ?? -1]?.unita.toLowerCase() ?? "");
    const chiave = [...new Set(proprie)].sort().join("/");
    let instrada = strade.get(chiave);
    if (!instrada) {
      instrada = instradatore({ muri, stanze: contorni.map(c => ({ contorno: c.punti,
        peso: c.esterna ? PESO_PERTINENZA : c.unita && !proprie.includes(c.unita.toLowerCase()) && !eComune(c.unita) ? PESO_ALTRA_UNITA : 0 })) });
      strade.set(chiave, instrada);
    }
    const svolte = instrada(p.da, p.a);
    return { ...p, svolte, lunghezzaCm: p.lunghezzaCm - squadra(p.da, p.a) + sviluppo([p.da, ...svolte, p.a]) };
  };
  const manca = (partenza: PartenzaMancante, utenza: ElementoImpianto) => {
    mancano.push(partenza);
    const sigla = unita(utenza) || (haUnita ? "Punti senza unità" : "");
    if (sigla) mancanoPerUnita.set(partenza + "/" + sigla, { partenza, unita: sigla });
    if (haUnita && !unita(utenza)) puntiSenzaUnita.add(utenza.id);
  };

  const collega = (linea: LineaImpianto, utenze: ElementoImpianto[], sorgenti: ElementoImpianto[],
    verticale: (u: ElementoImpianto, s: ElementoImpianto) => number, partenza?: PartenzaMancante, inversa = false) => {
    for (const u of utenze) {
      const s = piuVicino(u, partenza ? sorgentiCompatibili(u, sorgenti, linea === "scarico" || linea === "condensa") : sorgenti);
      if (!s && partenza) manca(partenza, u);
      if (!s || s.id === u.id) continue;
      const [da,a] = inversa ? [u,s] : [s,u];
      percorsi.push({ linea, daId: da.id, aId: a.id, da: da.posizione, a: a.posizione, lunghezzaCm: squadra(u.posizione, s.posizione) + verticale(u, s) });
    }
  };

  // Elettrico: le linee corrono a pavimento; dal quadro si scende, al punto si risale.
  const quadri = tipo("quadro_elettrico");
  const utenzeEl = el.filter((e) => UTENZE_ELETTRICHE.has(e.tipo));
  if (stanze.length) {
    const gruppi = new Map<number, ElementoImpianto[]>();
    const soli: ElementoImpianto[] = [];
    for (const u of utenzeEl) {
      const i = locali.get(u.id) ?? -1;
      if (i < 0) soli.push(u); else gruppi.set(i, [...(gruppi.get(i) ?? []), u]);
    }
    collega("elettrica", soli, quadri, (u, s) => quota(s) + quota(u), "quadro_elettrico");
    for (const gruppo of gruppi.values()) {
      const compatibili = sorgentiCompatibili(gruppo[0], quadri);
      if (!compatibili.length) { gruppo.forEach(u => manca("quadro_elettrico", u)); continue; }
      // dorsale: dal quadro al punto più vicino; poi il più vicino fra quelli da collegare
      const restanti = [...gruppo];
      let ultimo: ElementoImpianto | null = null;
      while (restanti.length) {
        let migliore = 0, da: ElementoImpianto | null = null, d = Infinity;
        restanti.forEach((u, i) => {
          const s = ultimo ?? piuVicino(u, compatibili)!;
          const dist = squadra(u.posizione, s.posizione);
          if (dist < d) { d = dist; migliore = i; da = s; }
        });
        const u = restanti.splice(migliore, 1)[0];
        const s = da!;
        // si scende al pavimento e si risale a ogni punto
        percorsi.push({ linea: "elettrica", daId: s.id, aId: u.id, da: s.posizione, a: u.posizione, lunghezzaCm: d + quota(s) + quota(u) });
        ultimo = u;
      }
    }
  } else {
    collega("elettrica", utenzeEl, quadri, (u, s) => quota(s) + quota(u), "quadro_elettrico");
  }

  const posaCircuito = (utenza: ElementoImpianto, circuito: CircuitoDedicato) => {
    const quadro = piuVicino(utenza, sorgentiCompatibili(utenza, quadri));
    if (!quadro) { manca("quadro_elettrico", utenza); return; }
    const tratto = { linea: "elettrica" as const, daId: quadro.id, aId: utenza.id };
    // Solo i frigoriferi e le lavatrici disegnati potevano già avere questa tratta.
    const legacy = utenza.tipo === circuito && (circuito === "lavatrice" || circuito === "frigorifero");
    percorsi.push({ ...tratto, da: quadro.posizione, a: utenza.posizione, circuito,
      ...(legacy ? { chiaveLegacy: chiaveTratto(tratto) } : {}),
      lunghezzaCm: squadra(quadro.posizione, utenza.posizione) + quota(quadro) + DATI_CIRCUITO[circuito].quota });
  };
  const apparecchiSeparati = el.filter(e => e.tipo === "cappa" || e.tipo === "cappa_integrata" || e.tipo === "frigorifero" || e.tipo === "lavastoviglie");
  for (const cucina of el.filter(e => CUCINE.has(e.tipo))) {
    const locale = locali.get(cucina.id);
    const separati = apparecchiSeparati.filter(e => locale !== undefined && locale >= 0 && locali.get(e.id) === locale);
    for (const circuito of moduloCucina(cucina)?.circuiti ?? CIRCUITI_CUCINA) {
      if (!separati.some(e => e.tipo === circuito || (circuito === "cappa" && e.tipo === "cappa_integrata"))) posaCircuito(cucina, circuito);
    }
  }
  for (const utenza of el) {
    const circuito = utenza.tipo === "cappa_integrata" ? "cappa" : utenza.tipo;
    if (utenzaDedicata(circuito)) posaCircuito(utenza, circuito);
  }

  // Acqua: dal collettore o dalla caldaia.
  const sorgentiAcqua = el.filter((e) => SORGENTI_ACQUA.includes(e.tipo));
  const utenzeAcqua = el.filter(haAttaccoAcqua);
  collega("acqua", utenzeAcqua, sorgentiAcqua, (u, s) => quota(s) + quota(u), "collettore");

  // Scarichi: alla colonna più vicina, a pavimento.
  const colonne = tipo("colonna_scarico");
  const utenzeScarico = el.filter((e) => UTENZE_SCARICO.has(e.tipo) && moduloCucina(e)?.acqua !== false);
  collega("scarico", utenzeScarico, colonne, (u) => quota(u), "colonna_scarico");

  // Riscaldamento: dal generatore (caldaia o pompa di calore) a ogni termosifone, mandata e ritorno.
  const generatori = el.filter((e) => GENERATORI.includes(e.tipo));
  const radiatori = tipo("termosifone");
  if (radiatori.length && !generatori.length) mancano.push("generatore");
  collega("riscaldamento", radiatori, generatori, (u, s) => quota(s) + quota(u), "generatore");

  if (collettore && collettorePiano) {
    collega("riscaldamento", [collettorePiano], generatori, (_u,s) => quota(s) + collettore.quotaCm, "generatore");
  }
  collega("riscaldamento", tipo("bollitore"), generatori, (u,s)=>quota(u)+quota(s), "generatore");

  // Il rame raggiunge l’unità esterna. La condensa richiede uno scarico o una colonna verificabile.
  const esterne = tipo("unita_esterna");
  const split = [...tipo("split"), ...tipo("unita_canalizzata")];
  if (split.length && !esterne.length) mancano.push("unita_esterna");
  collega("frigorifera", split, esterne, (u, s) => Math.abs(quota(u) - quota(s)), "unita_esterna");
  collega("condensa", split, [...tipo("scarico"), ...colonne], u => quota(u), "recapito_condensa");

  const differenzaQuota = (a: ElementoImpianto, b: ElementoImpianto) => Math.abs(quota(a)-quota(b));
  const inverter = tipo("inverter");
  collega("alimentazione_ac", inverter, quadri, (a,b)=>quota(a)+quota(b), "quadro_elettrico", true);
  collega("alimentazione_ac", tipo("wallbox"), quadri, (a,b)=>quota(a)+quota(b), "quadro_elettrico");
  collega("fotovoltaica_dc", tipo("campo_fotovoltaico"), inverter, differenzaQuota, "inverter", true);
  collega("accumulo_dc", tipo("batteria_accumulo"), inverter, differenzaQuota, "inverter");
  const canalizzate = tipo("unita_canalizzata");
  collega("aria_mandata", tipo("bocchetta_mandata"), canalizzate, differenzaQuota, "unita_canalizzata");
  collega("aria_ripresa", tipo("bocchetta_ripresa"), canalizzate, differenzaQuota, "unita_canalizzata", true);
  const vmc = tipo("vmc");
  collega("vmc_mandata", tipo("bocchetta_vmc_mandata"), vmc, differenzaQuota, "vmc");
  collega("vmc_estrazione", tipo("bocchetta_vmc_estrazione"), vmc, differenzaQuota, "vmc", true);
  collega("vmc_presa_aria", vmc, tipo("presa_aria_esterna"), differenzaQuota, "presa_aria_esterna");
  collega("vmc_espulsione", vmc, tipo("espulsione_aria"), differenzaQuota, "espulsione_aria", true);
  const terminali = tipo("terminale_fumi");
  const usati = new Set<string>();
  for (const camino of el.filter(e=>["camino_legna","camino_pellet","camino_gas"].includes(e.tipo))) {
    const fine = piuVicino(camino,sorgentiCompatibili(camino,terminali).filter(e=>!usati.has(e.id) && quota(e)>quota(camino)));
    if (!fine) { manca("terminale_fumi",camino); continue; }
    usati.add(fine.id);
    percorsi.push({linea:"fumi",daId:camino.id,aId:fine.id,da:camino.posizione,a:fine.posizione,
      lunghezzaCm:squadra(camino.posizione,fine.posizione)+differenzaQuota(camino,fine)});
  }

  const daApplicare = new Map(tracciati.map(t => [chiaveTratto(t), t]));
  const linee = percorsi.map(p => {
    const chiave = chiaveTratto(p);
    const tracciatoLegacy = p.chiaveLegacy ? daApplicare.get(p.chiaveLegacy) : undefined;
    const inverterVersoQuadro = inverter.some(e => e.id === p.daId);
    const precedenteAC = p.linea === "alimentazione_ac" ? chiaveTratto({
      linea: "elettrica",
      daId: inverterVersoQuadro ? p.aId : p.daId,
      aId: inverterVersoQuadro ? p.daId : p.aId,
    }) : undefined;
    const legacyAC = precedenteAC ? daApplicare.get(precedenteAC) : undefined;
    const tracciato = daApplicare.get(chiave) ?? tracciatoLegacy ?? legacyAC;
    if (!tracciato) return conSvolte(p);
    daApplicare.delete(chiave);
    if (p.chiaveLegacy) daApplicare.delete(p.chiaveLegacy);
    if (precedenteAC) daApplicare.delete(precedenteAC);
    const vertici = tracciato === legacyAC && tracciato.daId !== p.daId ? [...tracciato.vertici].reverse() : tracciato.vertici;
    return percorsoConVertici(p, vertici);
  });
  return { percorsi: linee, mancano: [...new Set(mancano)], mancanoPerUnita: [...mancanoPerUnita.values()],
    puntiSenzaUnita: [...puntiSenzaUnita], tracciatiDaRicollegare: [...daApplicare.values()] };
}

/** Metri con lo sfrido, arrotondati al decimetro. */
export const metriConSfrido = (cm: number) => Math.round((cm / 100) * (1 + SFRIDO) * 10) / 10;

// ─── Clima: potenza consigliata ──────────────────────────────────────────────

/** Taglie commerciali degli split (BTU/h). */
export const TAGLIE_BTU = [7000, 9000, 12000, 18000, 24000] as const;

/**
 * BTU/h consigliati per un locale: circa 340 BTU/h al mq con soffitto a 2,70 m,
 * in proporzione all'altezza; si sale alla taglia commerciale successiva.
 * Indicazione di massima (esposizione, vetrate e isolamento contano): oltre 24.000
 * conviene più di uno split.
 */
export function btuConsigliati(locale: Pick<Locale, "contorno" | "altezza">): { btu: number; taglia: number; split: number } {
  const mq = areaPoligono(locale.contorno) / 10_000;
  const btu = Math.round(mq * 340 * Math.max(locale.altezza, 240) / 270);
  const massima = TAGLIE_BTU[TAGLIE_BTU.length - 1];
  const split = Math.max(1, Math.ceil(btu / massima));
  const perSplit = btu / split;
  const taglia = TAGLIE_BTU.find((t) => t >= perSplit) ?? massima;
  return { btu, taglia, split };
}

/** Destinazioni dove di solito si mette uno split. */
export const DESTINAZIONI_CLIMA = new Set(["soggiorno", "camera", "studio", "cucina"]);
