import { altezzaPensiliCucina } from "../../../../shared/planimetrie/modelliArredo";
import { dotazioneCei } from "../../../../shared/planimetrie/dotazioniElettriche.ts";
export { dotazioneCei } from "../../../../shared/planimetrie/dotazioniElettriche.ts";
/**
 * «Arreda con un clic»: gli arredi tipici della destinazione della stanza, appoggiati alle pareti,
 * lontani da porte e finestre, senza sovrapporsi né uscire dalla stanza. È una prima proposta da
 * ritoccare a mano (si annulla con Ctrl+Z); il 3D e il render AI usano poi i mobili dove stanno.
 *
 * Coordinate della pianta di lavoro: cm, y verso il basso. Rotazione oraria sullo schermo; a 0° il
 * lato d'attacco del simbolo (schienale, cassetta del WC) guarda in alto.
 */
import { segmentiSiIncrociano } from "../../../../shared/planimetrie/geometria.ts";
import { composizioneCucinaBagno } from "../../../../shared/planimetrie/composizioniCucinaBagno.ts";
import { modelloArredo, rettangoliIngombroArredo } from "../../../../shared/planimetrie/modelliArredo.ts";
import type { Destinazione } from "../../../../shared/planimetrie/modello.ts";
import type { ElementoLavoro, Locale, LocaleVista, Pianta, Punto } from "./adattatore";
import { CATALOGO, type VoceCatalogo } from "./catalogo";
import { direzione, dist, proiettaSuMuro } from "./geometria";
import { aggiungiElemento, statoNuovo, visibile, type Vista } from "./comandi";

/** Cosa mettere, nell'ordine in cui conta. `angolo`: meglio in fondo a una parete. */
interface Richiesta { tipo: string; angolo?: boolean; centro?: boolean; larghezzaMinima?: number; etichetta?: string }

/** Con `perNumero` un tipo già presente vale per una richiesta, non per tutte (prese, punti luce). */
/** `senzaContorno`: solo i mobili principali, senza tappeti, tende, quadri, lampade e piante. */
export const STILI_ARREDO = {
  contemporaneo: "Contemporaneo · vetro e imbottiti",
  organico: "Forme organiche · rovere e tessuto",
  classico: "Standard",
} as const;

export type StileArredo = keyof typeof STILI_ARREDO;

const MODELLI_CONTEMPORANEI: Record<string, string> = {
  divano: "divano-velluto-glam", poltrona: "poltrona-velluto-mango", divano_angolare: "kenney-lounge-design-sofa-corner",
  mobile_tv: "oled_55", tavolo: "kenney-table-glass", tavolino: "marmo_tondo",
  letto_matrimoniale: "kenney-bed-double", letto_singolo: "kenney-bed-single", comodino: "tondo_travertino",
  cucina: "rovere_nicchie", cucina_angolare: "pensili_led", sedia: "kenney-chair-modern-cushion",
  lavabo: "incasso_rovere", doccia: "walk_in", wc: "sospeso_soft", bidet: "sospeso_soft",
  specchio_parete: "retroilluminato", vasca: "spa_freestanding",
  lavatrice: "kenney-washer", frigorifero: "kenney-kitchen-fridge-built-in",
  scrivania: "kenney-desk", armadio: "rovere_gola", libreria: "kenney-bookcase-open",
  pianta_vaso: "kenney-potted-plant", lampada_piantana: "arco_metallo",
};

const MODELLI_ORGANICI: Record<string, string> = {
  divano: "lino_base_rovere", divano_angolare: "chaise_lino", mobile_tv: "oled_55", tavolo: "ovale_rovere",
  letto_matrimoniale: "lino_trapuntato", letto_singolo: "testiera_rovere", comodino: "quercia_globo",
  armadio: "rovere_gola", libreria: "rovere_libri",
  cassettiera: "rovere_tre_cassetti",
  lavabo: "ciotola_rovere", doccia: "spa", wc: "filo_muro", bidet: "filo_muro", vasca: "ovale_piedistallo",
  sedia: "guscio_curvo", tavolino: "pietra_organico", tappeto: "ovale_tessuto", lampada_piantana: "stelo_paralume", pouf: "tondo_tessuto",
};

export interface OpzioniArreda { stile?: StileArredo; programma?: Richiesta[]; perNumero?: boolean; senzaContorno?: boolean; vicinoA?: Punto }

const PROGRAMMA: Partial<Record<Destinazione, Richiesta[]>> = {
  bagno: [{ tipo: "doccia", angolo: true }, { tipo: "wc" }, { tipo: "lavabo" }, { tipo: "bidet" }, { tipo: "lavatrice", angolo: true }],
  cucina: [{ tipo: "cucina_angolare", angolo: true }, { tipo: "frigorifero", angolo: true }, { tipo: "tavolo", centro: true }],
  camera: [{ tipo: "letto_matrimoniale" }, { tipo: "armadio", larghezzaMinima: 120 }, { tipo: "scrivania" }],
  soggiorno: [{ tipo: "divano_angolare", angolo: true }, { tipo: "mobile_tv" }, { tipo: "tavolo", centro: true }],
  studio: [{ tipo: "scrivania" }, { tipo: "libreria" }, { tipo: "armadio", larghezzaMinima: 100 }],
  garage: [{ tipo: "auto" }, { tipo: "scaffale", larghezzaMinima: 150 }],
  lavanderia: [{ tipo: "lavatrice", angolo: true }, { tipo: "lavabo" }],
  // la piscina e la pergola si mettono a mano (dimensioni e posto sono scelte di progetto)
  terrazzo: [{ tipo: "tavolo_rotondo", centro: true }],
  balcone: [{ tipo: "tavolo_rotondo", centro: true }],
  giardino: [{ tipo: "barbecue", angolo: true }, { tipo: "tavolo_esterno", centro: true }, { tipo: "siepe", larghezzaMinima: 300 }],
};
const CUCINA_SOGGIORNO: Richiesta[] = [
  { tipo: "cucina", larghezzaMinima: 180 }, { tipo: "divano" }, { tipo: "mobile_tv" }, { tipo: "tavolo", centro: true },
];

/** Stanno sotto, sopra o appesi dietro a un altro mobile: il loro ingombro in pianta può coincidere col suo. */
export { ARREDI_SOVRAPPONIBILI } from "../../../../shared/planimetrie/modelliArredo.ts";

/** Letto singolo o matrimoniale, divano dritto o angolare, cucina lineare o ad angolo: uno basta. */
const FAMIGLIE = new Set(["letto", "divano", "cucina"]);

export const destinazioneArredabile = (d: Destinazione) => !!PROGRAMMA[d]?.length;

const PASSO = 5; // le posizioni si arrotondano ai 5 cm, come quando si trascina
const STACCO = 2; // aria fra mobile e muro
const SPAZIO_PORTA = 90; // davanti a una porta resta libero almeno un passaggio

interface Rett { x0: number; y0: number; x1: number; y1: number }
const sovrapposti = (a: Rett, b: Rett) => a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 && a.y0 < b.y1 - 0.5 && b.y0 < a.y1 - 0.5;

/** L'ingombro sul foglio di un mobile ruotato (riquadro allineato agli assi). */
function ingombro(c: Punto, w: number, d: number, gradi: number): Rett {
  const a = (gradi * Math.PI) / 180;
  const hw = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * d) / 2;
  const hd = (Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a)) * d) / 2;
  return { x0: c.x - hw, y0: c.y - hd, x1: c.x + hw, y1: c.y + hd };
}

function dentro(p: Punto, poly: Punto[]): boolean {
  let s = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) s = !s;
  }
  return s;
}

function areaConSegno(poly: Punto[]) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

interface Lato {
  a: Punto; // inizio del tratto libero di muro, sul filo interno
  u: Punto; // direzione
  n: Punto; // verso l'interno della stanza
  lunghezza: number;
  /** Rotazione che appoggia lo schienale a questo muro. */
  rotazione: number;
  /** Tratti dove non si può appoggiare niente (porte, e finestre per i mobili alti): [da, a] in cm lungo il lato. */
  vietati: Array<{ da: number; a: number; soloAlti?: number }>;
}

/** I lati della stanza visti da dentro: filo interno del muro, porte e finestre proiettate. */
function latiDellaStanza(pianta: Pianta, { contorno, alFiloInterno }: Locale, vista: Vista): { lati: Lato[]; zoneLibere: Rett[] } {
  const verso = areaConSegno(contorno) > 0 ? 1 : -1; // y in giù: area positiva = senso orario sullo schermo
  const muri = pianta.muri.filter((m) => visibile(m.stato, vista) && m.stato !== "da_demolire");
  const lati: Lato[] = [];
  const zoneLibere: Rett[] = [];
  const portefinestre: Array<{ n: Punto; spazio: Rett }> = [];
  const mezzoSpessore = (p: Punto, q: Punto) => {
    if (alFiloInterno) return 0;
    const m = muri.find((x) => {
      const dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1;
      const dist = (r: Punto) => Math.abs((r.x - p.x) * dy - (r.y - p.y) * dx) / l;
      return dist(x.p1) < 3 && dist(x.p2) < 3;
    });
    return (m?.spessore ?? 10) / 2;
  };
  for (let i = 0; i < contorno.length; i++) {
    const p = contorno[i], q = contorno[(i + 1) % contorno.length];
    const prima = contorno[(i - 1 + contorno.length) % contorno.length], dopo = contorno[(i + 2) % contorno.length];
    const L = Math.hypot(q.x - p.x, q.y - p.y);
    if (L < 30) continue;
    const u = { x: (q.x - p.x) / L, y: (q.y - p.y) / L };
    // senso orario sullo schermo (y in giù): l'interno sta a destra di p→q, cioè (-u.y, u.x)
    const n = verso > 0 ? { x: -u.y, y: u.x } : { x: u.y, y: -u.x };
    const s = mezzoSpessore(p, q);
    const sPrima = mezzoSpessore(prima, p), sDopo = mezzoSpessore(q, dopo);
    const a = { x: p.x + n.x * s + u.x * sPrima, y: p.y + n.y * s + u.y * sPrima };
    const lunghezza = L - sPrima - sDopo;
    if (lunghezza < 30) continue;
    const rotazione = ((Math.round((Math.atan2(-n.x, n.y) * 180) / Math.PI) % 360) + 360) % 360;
    const vietati: Lato["vietati"] = [];
    for (const ap of pianta.aperture) {
      if (!visibile(ap.stato, vista) || ap.stato === "da_demolire") continue;
      const m = muri.find((x) => x.id === ap.muroId);
      if (!m) continue;
      const lm = Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y) || 1;
      if (Math.abs((m.p2.x - m.p1.x) * u.x + (m.p2.y - m.p1.y) * u.y) / lm < .98) continue;
      const c = { x: m.p1.x + ((m.p2.x - m.p1.x) / lm) * ap.posizione, y: m.p1.y + ((m.p2.y - m.p1.y) / lm) * ap.posizione };
      // l'apertura sta su questo lato se il suo centro è sulla linea del lato
      const fuori = Math.abs((c.x - p.x) * n.x + (c.y - p.y) * n.y);
      const t = (c.x - a.x) * u.x + (c.y - a.y) * u.y;
      const atteso = alFiloInterno ? m.spessore / 2 : 0;
      if (Math.abs(fuori - atteso) > 3 || t < -ap.larghezza / 2 || t > lunghezza + ap.larghezza / 2) continue;
      const porta = ap.tipo !== "finestra" && ap.sistema !== "fisso";
      const margine = porta ? 10 : 5;
      vietati.push({ da: t - ap.larghezza / 2 - margine, a: t + ap.larghezza / 2 + margine, ...(porta ? {} : { soloAlti: ap.davanzale }) });
      if (porta) {
        // il passaggio davanti alla porta resta libero anche per i mobili delle altre pareti
        const prof = Math.max(SPAZIO_PORTA, ap.larghezza);
        const c0 = { x: a.x + u.x * t, y: a.y + u.y * t };
        const pts = [-1, 1].flatMap((k) => [0, prof].map((h) => ({
          x: c0.x + u.x * k * (ap.larghezza / 2 + margine) + n.x * h,
          y: c0.y + u.y * k * (ap.larghezza / 2 + margine) + n.y * h,
        })));
        const spazio = { x0: Math.min(...pts.map(z => z.x)), y0: Math.min(...pts.map(z => z.y)),
          x1: Math.max(...pts.map(z => z.x)), y1: Math.max(...pts.map(z => z.y)) };
        zoneLibere.push(spazio);
        if (ap.tipo === "portafinestra" && (Math.abs(n.x) > .999 || Math.abs(n.y) > .999)) portefinestre.push({ n, spazio });
      }
    }
    lati.push({ a, u, n, lunghezza, rotazione, vietati });
  }
  // Conserva il percorso rettilineo fra due portefinestre affacciate sullo stesso ambiente.
  for (const [i, a] of portefinestre.entries()) for (const b of portefinestre.slice(i + 1)) {
    if (a.n.x * b.n.x + a.n.y * b.n.y > -.999) continue;
    const nordSud = Math.abs(a.n.y) > .999;
    const x0 = nordSud ? Math.max(a.spazio.x0, b.spazio.x0) : Math.min(a.spazio.x0, b.spazio.x0);
    const x1 = nordSud ? Math.min(a.spazio.x1, b.spazio.x1) : Math.max(a.spazio.x1, b.spazio.x1);
    const y0 = nordSud ? Math.min(a.spazio.y0, b.spazio.y0) : Math.max(a.spazio.y0, b.spazio.y0);
    const y1 = nordSud ? Math.max(a.spazio.y1, b.spazio.y1) : Math.min(a.spazio.y1, b.spazio.y1);
    if (Math.min(x1 - x0, y1 - y0) < SPAZIO_PORTA) continue;
    const sagoma = [{ x: x0 + 1, y: y0 + 1 }, { x: x1 - 1, y: y0 + 1 }, { x: x1 - 1, y: y1 - 1 }, { x: x0 + 1, y: y1 - 1 }];
    if (sagoma.every(p => dentro(p, contorno)) && !sagoma.some((p, j) => contorno.some((q, k) =>
      segmentiSiIncrociano(p, sagoma[(j + 1) % 4], q, contorno[(k + 1) % contorno.length])))) zoneLibere.push({ x0, y0, x1, y1 });
  }
  return { lati, zoneLibere };
}

/** I tratti liberi di un lato per un mobile alto `altezza`, ordinati dal più lungo. */
function trattiLiberi(l: Lato, altezza: number, occupati: Array<{ da: number; a: number }>): Array<{ da: number; a: number }> {
  const blocchi = [...l.vietati.filter((v) => v.soloAlti == null || altezza > v.soloAlti), ...occupati].sort((x, y) => x.da - y.da);
  const liberi: Array<{ da: number; a: number }> = [];
  let da = 0;
  for (const b of blocchi) {
    if (b.da > da) liberi.push({ da, a: Math.min(b.da, l.lunghezza) });
    da = Math.max(da, b.a);
  }
  if (da < l.lunghezza) liberi.push({ da, a: l.lunghezza });
  return liberi.filter((t) => t.a - t.da > 1).sort((x, y) => (y.a - y.da) - (x.a - x.da));
}

const arrotonda = (v: number) => Math.round(v / PASSO) * PASSO;

export interface EsitoArreda {
  pianta: Pianta;
  aggiunti: string[];
  /** Nomi di ciò che non ci stava. */
  saltati: string[];
  /** Nomi di ciò che c'era già e non si è rimesso. */
  giaPresenti: string[];
}

/**
 * Arreda la stanza `localeId`. Ciò che c'è già (stesso tipo) non si duplica e fa da ostacolo.
 * Nel progetto i mobili aggiunti sono «nuovi»; com'è oggi, «esistenti».
 */
export function arredaStanza(pianta: Pianta, localeId: string, vista: Vista, destinazione?: Destinazione, opzioni: OpzioniArreda = {}): EsitoArreda {
  const locale = pianta.locali.find((l) => l.id === localeId);
  const vuoto: EsitoArreda = { pianta, aggiunti: [], saltati: [], giaPresenti: [] };
  if (!locale || locale.contorno.length < 3) return vuoto;
  const dest = destinazione ?? (vista === "progetto" ? pianta.nomiProgetto?.[localeId]?.destinazione : undefined) ?? locale.destinazione;
  const nome = (vista === "progetto" ? pianta.nomiProgetto?.[localeId]?.nome : undefined) ?? locale.nome;
  const cucinaSoggiorno = (dest === "soggiorno" && /\b(cucina|cottura)\b/i.test(nome)) || (dest === "cucina" && /\b(soggiorno|living)\b/i.test(nome));
  let programma = opzioni.programma ?? (cucinaSoggiorno ? CUCINA_SOGGIORNO : PROGRAMMA[dest]);
  const balcone = dest === "balcone" || dest === "terrazzo";
  if (!opzioni.programma && dest === "camera") {
    const singola = /singol|cameretta/i.test(nome) || (!/matrimonial|doppia/i.test(nome) && Math.abs(areaConSegno(locale.contorno)) < 110000);
    if (singola) programma = programma?.map(r => r.tipo === "letto_matrimoniale" ? { tipo: "letto_singolo" } : r);
  }
  const bagnoCompatto = dest === "bagno" && Math.abs(areaConSegno(locale.contorno)) < 30_000;
  if (!opzioni.programma && dest === "bagno" && /\bvasca\b/i.test(nome)) {
    const conDoccia = /\bdoccia\b/i.test(nome);
    programma = programma?.flatMap(r => r.tipo === "doccia"
      ? [{ tipo: "vasca", angolo: true }, ...(conDoccia ? [r] : [])] : [r]);
  }
  if (!opzioni.programma && bagnoCompatto && !/\b(doccia|vasca)\b/i.test(nome)) {
    programma = [{ tipo: "wc" }, { tipo: "lavabo" }, { tipo: "bidet" }];
  }
  if (!opzioni.programma && dest === "bagno" && pianta.locali.some(l => {
    const dati = vista === "progetto" ? pianta.nomiProgetto?.[l.id] : undefined;
    const unita = vista === "progetto" ? pianta.nomiProgetto?.[localeId]?.unita : undefined;
    return visibile(l.stato, vista) && (dati?.destinazione ?? l.destinazione) === "lavanderia" && (dati?.unita ?? l.unita) === (unita ?? locale.unita);
  })) programma = programma?.filter(r => r.tipo !== "lavatrice");
  if (!programma?.length) return vuoto;

  const contorno = locale.contorno;
  const { lati, zoneLibere } = latiDellaStanza(pianta, locale, vista);
  const presenti = (pianta.elementi ?? []).filter((e) => visibile(e.stato, vista) && e.stato !== "da_demolire" && dentro(e.centro, contorno));
  const ostacoli: Rett[] = [...zoneLibere, ...presenti.map((e) => ingombro(e.centro, e.larghezza, e.profondita, e.rotazione))];
  const impedisceLaVista = (tipo: string) => ["armadio", "libreria", "scaffale", "frigorifero", "pilastro"].includes(tipo);
  const ostacoliVisivi = presenti.filter(e => impedisceLaVista(e.tipo)).map(e => ingombro(e.centro, e.larghezza, e.profondita, e.rotazione));
  const occupatiPerLato = lati.map(() => [] as Array<{ da: number; a: number }>);
  const esito: EsitoArreda = { pianta, aggiunti: [], saltati: [], giaPresenti: [] };

  const entra = (c: Punto, w: number, d: number, r: number) => {
    const box = ingombro(c, w, d, r);
    const angoli = [{ x: box.x0 + 1, y: box.y0 + 1 }, { x: box.x1 - 1, y: box.y0 + 1 }, { x: box.x1 - 1, y: box.y1 - 1 }, { x: box.x0 + 1, y: box.y1 - 1 }];
    const attraversaBordo = angoli.some((p, i) => contorno.some((q, j) =>
      segmentiSiIncrociano(p, angoli[(i + 1) % 4], q, contorno[(j + 1) % contorno.length])));
    return !attraversaBordo && angoli.every(p => dentro(p, contorno)) && !ostacoli.some(o => sovrapposti(o, box)) ? box : null;
  };
  const vicinoA = opzioni.vicinoA;
  const distanzaDaClic = (l: Lato) => {
    if (!vicinoA) return 0;
    const t = Math.min(l.lunghezza, Math.max(0, (vicinoA.x - l.a.x) * l.u.x + (vicinoA.y - l.a.y) * l.u.y));
    return Math.hypot(vicinoA.x - l.a.x - l.u.x * t, vicinoA.y - l.a.y - l.u.y * t);
  };
  const muriPerLaPosa = pianta.muri.filter(m => visibile(m.stato, vista) && m.stato !== "da_demolire");
  const appoggiaAlMuro = (l: Lato, t: number, larghezza: number, quotaMinima = 0) => muriPerLaPosa.some(m => {
    if (m.altezza < quotaMinima) return false;
    const u = direzione(m);
    if (Math.abs(u.x * l.u.x + u.y * l.u.y) < .995) return false;
    const attacco = proiettaSuMuro({ x: l.a.x + l.u.x * t, y: l.a.y + l.u.y * t }, m);
    const meta = larghezza / 2;
    return attacco.distanza <= m.spessore / 2 + 3
      && attacco.tLibero >= meta - 2 && attacco.tLibero <= dist(m.p1, m.p2) - meta + 2;
  });
  let etichettaCorrente: string | undefined;
  const posa = (voce: VoceCatalogo, centro: Punto, rotazione: number, larghezza = voce.larghezza) => {
    const r = aggiungiElemento(esito.pianta, { ...voce, larghezza, ...(etichettaCorrente ? { etichetta: etichettaCorrente } : {}) }, centro, { stato: statoNuovo(vista), rotazione });
    esito.pianta = r.pianta;
    esito.aggiunti.push(r.id);
    const box = ingombro(centro, larghezza, voce.profondita, rotazione);
    ostacoli.push(box);
    if (impedisceLaVista(voce.tipo)) ostacoliVisivi.push(box);
  };

  const davanti = (gradi: number) => { const a = gradi * Math.PI / 180; return { x: -Math.sin(a), y: Math.cos(a) }; };
  // Le fasce per usare due sanitari possono coincidere. Il corpo di un mobile deve lasciarle libere.
  type SagomaBagno = { tipo: string; modello?: string; centro: Punto; rotazione: number; larghezza: number; profondita: number };
  const fronteBagno = (e: SagomaBagno) => {
    const walkIn = e.tipo === "doccia" && (e.modello === "walk_in" || e.modello === "spa") && e.larghezza > e.profondita;
    if (!walkIn && !["lavabo", "wc", "bidet"].includes(e.tipo)) return null;
    const f = davanti(e.rotazione), passaggio = 52, distanza = (e.profondita + passaggio) / 2;
    // Nelle walk-in orizzontali il pannello 3D chiude la destra; si entra dal lato libero a sinistra.
    const varco = Math.min(78, e.larghezza * .55);
    const laterale = walkIn ? (varco - e.larghezza) / 2 : 0;
    const centro = { x: e.centro.x + f.x * distanza + f.y * laterale, y: e.centro.y + f.y * distanza - f.x * laterale };
    return ingombro(centro, walkIn ? varco - 2 : Math.max(44, Math.min(60, e.larghezza)), passaggio, e.rotazione);
  };
  const verificaBagno = dest === "bagno" && !opzioni.programma;
  const corpiBagno = verificaBagno ? presenti.filter(e => !["specchio_parete", "punto_luce", "presa", "scarico", "punto_acqua", "interruttore"].includes(e.tipo)) : [];
  const distanzeBagno = corpiBagno.flatMap(e => { const r = fronteBagno(e); return r ? [r] : []; });
  const ingombriBagno = corpiBagno.map(e => ingombro(e.centro, e.larghezza, e.profondita, e.rotazione));
  const spazioDiUso = (e: SagomaBagno) => {
    const corpo = ingombro(e.centro, e.larghezza, e.profondita, e.rotazione);
    if (distanzeBagno.some(f => sovrapposti(f, corpo))) return false;
    const f = fronteBagno(e);
    if (!f) return true;
    const punti = [{x:f.x0+1,y:f.y0+1}, {x:f.x1-1,y:f.y0+1}, {x:f.x1-1,y:f.y1-1}, {x:f.x0+1,y:f.y1-1}];
    return punti.every(p => dentro(p, contorno)) && !ingombriBagno.some(b => sovrapposti(b, f))
      && !punti.some((p,i) => contorno.some((q,j) => segmentiSiIncrociano(p,punti[(i+1)%4],q,contorno[(j+1)%contorno.length])));
  };
  type PostoParete = { lato: number; t: number; larghezza: number; centro: Punto };
  function* postiParete(voce: VoceCatalogo, req: Richiesta, bersaglio?: Punto, esplora = false): Generator<PostoParete> {
    const ordine = lati.map((l, i) => ({ l, i })).sort((x, y) => distanzaDaClic(x.l) - distanzaDaClic(y.l) || y.l.lunghezza - x.l.lunghezza);
    // La scheda TV riporta l’altezza del mobile. Anche lo schermo deve lasciare libera la finestra.
    const altezzaIngombro = voce.tipo === "mobile_tv" ? Math.max(voce.altezza, 145) : voce.altezza;
    for (const { l, i } of ordine) {
      for (const tratto of trattiLiberi(l, altezzaIngombro, occupatiPerLato[i])) {
        const spazio = tratto.a - tratto.da;
        // la cucina lineare si accorcia fino a starci (a moduli di 60), gli altri no
        const larghezza = req.larghezzaMinima && spazio < voce.larghezza
          ? Math.floor(spazio / 60) * 60
          : voce.larghezza;
        if (larghezza < (req.larghezzaMinima ?? voce.larghezza) || larghezza > spazio) continue;
        // gli elementi a L hanno il ritorno a sinistra: vanno solo all'inizio del tratto, contro l'angolo
        const candidati = req.tipo.endsWith("_angolare")
          ? (tratto.da < 1 ? [tratto.da + larghezza / 2] : [])
          : req.angolo
          ? [tratto.da + larghezza / 2, tratto.a - larghezza / 2]
          : [(tratto.da + tratto.a) / 2, tratto.da + larghezza / 2, tratto.a - larghezza / 2];
        if (vicinoA && !req.angolo && !req.tipo.endsWith("_angolare")) {
          candidati.unshift((vicinoA.x - l.a.x) * l.u.x + (vicinoA.y - l.a.y) * l.u.y);
        }
        if (bersaglio) candidati.unshift((bersaglio.x - l.a.x) * l.u.x + (bersaglio.y - l.a.y) * l.u.y);
        if ((esplora || verificaBagno) && !req.tipo.endsWith("_angolare")) {
          const passo = Math.max(30, (spazio - larghezza) / 32);
          for (let t = tratto.da + larghezza / 2; t < tratto.a - larghezza / 2; t += passo) candidati.push(t);
        }
        const allineati = candidati.map(t => Math.min(Math.max(arrotonda(t), tratto.da + larghezza / 2), tratto.a - larghezza / 2));
        for (const t of new Set(allineati)) {
          const prof = voce.profondita / 2 + STACCO;
          const c = { x: arrotonda(l.a.x + l.u.x * t + l.n.x * prof), y: arrotonda(l.a.y + l.u.y * t + l.n.y * prof) };
          if ((vicinoA && !appoggiaAlMuro(l, t, larghezza)) || !entra(c, larghezza, voce.profondita, l.rotazione)) continue;
          if (verificaBagno && !spazioDiUso({ ...voce, centro: c, larghezza, rotazione: l.rotazione })) continue;
          yield { lato: i, t, larghezza, centro: c };
        }
      }
    }
  }
  const occupaParete = (voce: VoceCatalogo, posto: PostoParete) => {
    const { centro, lato, t, larghezza } = posto;
    const rotazione = lati[lato].rotazione;
    posa(voce, centro, rotazione, larghezza);
    if (verificaBagno) {
      ingombriBagno.push(ingombro(centro, larghezza, voce.profondita, rotazione));
      const fronte = fronteBagno({ ...voce, centro, larghezza, rotazione });
      if (fronte) distanzeBagno.push(fronte);
    }
    occupatiPerLato[lato].push({ da: t - larghezza / 2, a: t + larghezza / 2 });
    return posto;
  };
  type Fronte = { centro: Punto; rotazione: number };
  const vistaSchermo = (seduta: Fronte, schermo: Fronte) => {
    const d = dist(seduta.centro, schermo.centro);
    if (d < 170) return -Infinity;
    const x = (schermo.centro.x - seduta.centro.x) / d, y = (schermo.centro.y - seduta.centro.y) / d;
    const f = davanti(seduta.rotazione), g = davanti(schermo.rotazione);
    const angolo = Math.min(f.x*x + f.y*y, -g.x*x - g.y*y);
    if (angolo < .5 || contorno.some((q, i) => segmentiSiIncrociano(seduta.centro, schermo.centro, q, contorno[(i+1)%contorno.length]))) return -Infinity;
    if (ostacoliVisivi.some(o => {
      const vertici = [{x:o.x0,y:o.y0}, {x:o.x1,y:o.y0}, {x:o.x1,y:o.y1}, {x:o.x0,y:o.y1}];
      return vertici.some((v,i) => segmentiSiIncrociano(seduta.centro, schermo.centro, v, vertici[(i+1)%4]));
    })) return -Infinity;
    return angolo - Math.min(.18, Math.abs(d - 300) / 3000);
  };
  const aParete = (v: VoceCatalogo, req: Richiesta, alternative: VoceCatalogo[] = []) => {
    const opposto = !vicinoA && (v.tipo === "mobile_tv" || v.tipo.startsWith("divano"))
      ? esito.pianta.elementi?.find(e => visibile(e.stato, vista) && e.stato !== "da_demolire" && dentro(e.centro, contorno)
        && (v.tipo === "mobile_tv" ? e.tipo.startsWith("divano") : e.tipo === "mobile_tv")) : undefined;
    let migliore: { modello: VoceCatalogo; posto: PostoParete } | undefined, voto = -Infinity;
    for (const modello of [v, ...alternative]) {
      for (const posto of postiParete(modello, req, opposto?.centro, !!opposto)) {
        if (!opposto) return occupaParete(modello, posto);
        const qualita = vistaSchermo(opposto, { centro: posto.centro, rotazione: lati[posto.lato].rotazione });
        const punteggio = qualita - (modello === v ? 0 : .035);
        if (punteggio > voto) { voto = punteggio; migliore = { modello, posto }; }
      }
    }
    return migliore ? occupaParete(migliore.modello, migliore.posto) : null;
  };
  const tvCompatta = (): VoceCatalogo => ({ ...voce("mobile_tv"), modello: "sospeso", larghezza: 120, profondita: 32 });
  function posaZonaTv(divano: VoceCatalogo, req: Richiesta) {
    const postiDivano = [...postiParete(divano, req, undefined, true)];
    let migliore: { seduta: PostoParete; schermo: PostoParete; tv: VoceCatalogo } | undefined, voto = -Infinity;
    for (const tv of [voce("mobile_tv"), tvCompatta()]) {
      const postiTv = [...postiParete(tv, { tipo: "mobile_tv" }, undefined, true)];
      for (const seduta of postiDivano) for (const schermo of postiTv) {
        const rotDivano = lati[seduta.lato].rotazione, rotTv = lati[schermo.lato].rotazione;
        const qualita = vistaSchermo({ centro: seduta.centro, rotazione: rotDivano }, { centro: schermo.centro, rotazione: rotTv });
        const punteggio = qualita - (tv.modello === "sospeso" ? .035 : 0);
        if (punteggio <= voto || sovrapposti(ingombro(seduta.centro, seduta.larghezza, divano.profondita, rotDivano),
          ingombro(schermo.centro, schermo.larghezza, tv.profondita, rotTv))) continue;
        voto = punteggio;
        migliore = { seduta, schermo, tv };
      }
    }
    if (migliore) {
      occupaParete(divano, migliore.seduta);
      occupaParete(migliore.tv, migliore.schermo);
      return true;
    }
    return false;
  }

  const voce = (tipo: string) => {
    const base = CATALOGO.find(v => v.tipo === tipo)!;
    const idModello = tipo === "scrivania" ? (dest === "studio" ? "rovere_monitor" : "scrittoio_cannettato")
      : tipo === "sedia" && dest === "studio" ? "operativa_rete" : MODELLI_ORGANICI[tipo];
    const modello = bagnoCompatto && tipo === "lavabo" ? "ospiti_compatto"
      : balcone && tipo === "tavolo_rotondo" ? "tavolo-tondo-legno"
      : balcone && tipo === "sedia" ? "sgabello-pieghevole"
      : opzioni.stile === "contemporaneo" ? MODELLI_CONTEMPORANEI[tipo]
      : opzioni.stile === "organico" ? idModello : undefined;
    const variante = modelloArredo(tipo, modello);
    const scheda = variante ? { ...base, ...variante.misure, modello: variante.id } : base;
    return { ...scheda, origine: "stimata" as const, fonteIngombro: "catalogo" as const };
  };
  const xs = contorno.map((p) => p.x), ys = contorno.map((p) => p.y);
  const minX = Math.min(...xs), minY = Math.min(...ys), dimX = Math.max(...xs) - minX, dimY = Math.max(...ys) - minY;
  const centroStanza = { x: arrotonda(minX + dimX / 2), y: arrotonda(minY + dimY / 2) };

  // Con perNumero: quanti ce ne sono già, per tipo; ognuno «consuma» una richiesta.
  const giaContati = new Map<string, number>();
  for (const e of presenti) giaContati.set(e.tipo, (giaContati.get(e.tipo) ?? 0) + 1);
  // punti luce in mezzo: uno al centro, due sull'asse lungo
  const luci = programma.filter((r) => r.tipo === "punto_luce").length;
  let luceN = 0;

  let zonaTvPosata = false;
  for (const req of programma) {
    const v = voce(req.tipo);
    etichettaCorrente = req.etichetta;
    if (opzioni.perNumero) {
      const n = giaContati.get(req.tipo) ?? 0;
      if (n > 0) { giaContati.set(req.tipo, n - 1); esito.giaPresenti.push(v.nome); continue; }
    } else if (!vicinoA && presenti.some((e) => e.tipo === req.tipo || (FAMIGLIE.has(req.tipo.split("_")[0]) && e.tipo.split("_")[0] === req.tipo.split("_")[0]))) {
      esito.giaPresenti.push(v.nome);
      continue;
    }
    if (!opzioni.programma && !vicinoA && req.tipo.startsWith("divano") && !presenti.some(e => e.tipo === "mobile_tv")) {
      zonaTvPosata = posaZonaTv(v, req) || (req.tipo === "divano_angolare" && posaZonaTv(voce("divano"), { tipo: "divano" }));
      if (zonaTvPosata) continue;
    }
    if (zonaTvPosata && req.tipo === "mobile_tv") continue;
    if (req.tipo === "punto_luce") {
      const largo = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
      const passo = luci > 1 ? ((largo ? Math.max(...xs) - Math.min(...xs) : Math.max(...ys) - Math.min(...ys)) / luci) : 0;
      const k = luceN++ - (luci - 1) / 2;
      const c = { x: arrotonda(centroStanza.x + (largo ? k * passo : 0)), y: arrotonda(centroStanza.y + (largo ? 0 : k * passo)) };
      // a soffitto: non ingombra il pavimento, basta che stia dentro
      if (!dentro(c, contorno)) { esito.saltati.push(v.nome); continue; }
      const r = aggiungiElemento(esito.pianta, v, c, { stato: statoNuovo(vista) });
      esito.pianta = r.pianta;
      esito.aggiunti.push(r.id);
      continue;
    }
    if (req.tipo === "interruttore") {
      // accanto alla porta, dal lato della maniglia: subito dopo il vano
      let messo = false;
      for (let i = 0; i < lati.length && !messo; i++) {
        const l = lati[i];
        for (const vt of l.vietati.filter((x) => x.soloAlti == null)) {
          const t = Math.min(vt.a + v.larghezza / 2 + 2, l.lunghezza - v.larghezza / 2);
          if (occupatiPerLato[i].some((o) => t + v.larghezza / 2 > o.da && t - v.larghezza / 2 < o.a)) continue;
          const prof = v.profondita / 2 + STACCO;
          const c = { x: arrotonda(l.a.x + l.u.x * t + l.n.x * prof), y: arrotonda(l.a.y + l.u.y * t + l.n.y * prof) };
          if (!dentro(c, contorno)) continue;
          const r = aggiungiElemento(esito.pianta, v, c, { stato: statoNuovo(vista), rotazione: l.rotazione });
          esito.pianta = r.pianta;
          esito.aggiunti.push(r.id);
          occupatiPerLato[i].push({ da: t - v.larghezza / 2, a: t + v.larghezza / 2 });
          messo = true;
          break;
        }
      }
      if (messo) continue;
    }
    if (req.centro) {
      const sedia = voce("sedia");
      const primaRotazione = dimX >= dimY ? 0 : 90;
      const profonditaConSedie = v.profondita + 2 * (sedia.profondita + PASSO);
      const entraConSedie = (c: Punto, r: number) => !!entra(c, v.larghezza + (balcone ? 10 : 100), profonditaConSedie, r);
      let scelta = entraConSedie(centroStanza, primaRotazione) ? { c: centroStanza, r: primaRotazione, distanza: 0 } : null;
      if (!scelta) {
        for (let i = 1; i < 16; i++) for (let j = 1; j < 16; j++) {
          const c = { x: arrotonda(minX + i * dimX / 16), y: arrotonda(minY + j * dimY / 16) };
          const distanza = Math.hypot(c.x - centroStanza.x, c.y - centroStanza.y);
          if (scelta && scelta.distanza <= distanza) continue;
          const r = [primaRotazione, 90 - primaRotazione].find(r => entraConSedie(c, r));
          if (r !== undefined) scelta = { c, r, distanza };
        }
      }
      if (!scelta) { esito.saltati.push(v.nome); continue; }
      const { c: centro, r } = scelta, largo = r === 0;
      posa(v, centro, r);
      const lungo = { x: largo ? 1 : 0, y: largo ? 0 : 1 }, corto = { x: largo ? 0 : 1, y: largo ? 1 : 0 };
      for (const lato of [-1, 1]) for (const k of v.larghezza >= 140 ? [-0.25, 0.25] : [0]) {
        const off = v.profondita / 2 + sedia.profondita / 2 + PASSO;
        const c = { x: arrotonda(centro.x + lungo.x * k * v.larghezza + corto.x * lato * off), y: arrotonda(centro.y + lungo.y * k * v.larghezza + corto.y * lato * off) };
        // la sedia guarda il tavolo: lo schienale sta dalla parte opposta
        const rs = (r + (lato > 0 ? 180 : 0) + (largo ? 0 : 180)) % 360;
        if (entra(c, sedia.larghezza, sedia.profondita, rs)) posa(sedia, c, rs);
      }
      continue;
    }
    const alternative = !opzioni.programma && req.tipo === "mobile_tv" ? [tvCompatta()] :
      verificaBagno && req.tipo === "lavabo" && v.modello !== "ospiti_compatto"
        ? [{ ...v, ...modelloArredo("lavabo", "ospiti_compatto")!.misure, modello: "ospiti_compatto" }] : [];
    const messo = aParete(v, req, alternative);
    if (!messo) {
      // se non ci sta, la versione più piccola: singolo, divano 3 posti, cucina lineare
      const ripiego = ({ letto_matrimoniale: "letto_singolo", divano_angolare: "divano", cucina_angolare: "cucina" } as Record<string, string>)[req.tipo];
      if (ripiego && aParete(voce(ripiego), { tipo: ripiego, ...(ripiego === "cucina" ? { larghezzaMinima: 180 } : {}) })) continue;
      esito.saltati.push(v.nome);
      continue;
    }
    if (req.tipo === "letto_matrimoniale") {
      // i comodini ai lati della testata
      const l = lati[messo.lato], c = voce("comodino");
      for (const k of [-1, 1]) {
        const t = messo.t + k * (messo.larghezza / 2 + c.larghezza / 2 + 2);
        const vietato = trattiLiberi(l, c.altezza, []).every((tr) => t - c.larghezza / 2 < tr.da || t + c.larghezza / 2 > tr.a);
        if (vietato) continue;
        const prof = c.profondita / 2 + STACCO;
        const centro = { x: arrotonda(l.a.x + l.u.x * t + l.n.x * prof), y: arrotonda(l.a.y + l.u.y * t + l.n.y * prof) };
        if (entra(centro, c.larghezza, c.profondita, l.rotazione)) {
          posa(c, centro, l.rotazione);
          occupatiPerLato[messo.lato].push({ da: t - c.larghezza / 2, a: t + c.larghezza / 2 });
        }
      }
    }
  }
  if (opzioni.programma || opzioni.senzaContorno || balcone) return esito;

  // ── Arredo di contorno: ciò che fa sembrare abitata una stanza. Si mette solo dove c'è posto,
  //    con gli stessi controlli dei mobili; se non entra si lascia stare, senza segnalarlo.
  etichettaCorrente = undefined;
  const nellaStanza = () => (esito.pianta.elementi ?? []).filter((e) => visibile(e.stato, vista) && e.stato !== "da_demolire" && dentro(e.centro, contorno));
  const ha = (tipo: string) => nellaStanza().some((e) => e.tipo === tipo);
  const altezzaStanza = locale.altezza ?? 270;
  const posaLibera = (v: VoceCatalogo, centro: Punto, rotazione: number) => {
    const r = aggiungiElemento(esito.pianta, v, centro, { stato: statoNuovo(vista), rotazione });
    esito.pianta = r.pianta;
    esito.aggiunti.push(r.id);
  };
  /** Un oggetto appeso al muro dietro `mobile` (quadro, specchio): solo se lì non c'è una porta o una finestra. */
  const appesoDietro = (mobile: { centro: Punto; larghezza: number; profondita: number; rotazione: number }, v: VoceCatalogo) => {
    const f = davanti(mobile.rotazione);
    const c = { x: mobile.centro.x - f.x * (mobile.profondita / 2 + STACCO - v.profondita / 2), y: mobile.centro.y - f.y * (mobile.profondita / 2 + STACCO - v.profondita / 2) };
    const lato = lati.find((l) => (l.rotazione - mobile.rotazione) % 360 === 0 && Math.abs((c.x - l.a.x) * l.n.x + (c.y - l.a.y) * l.n.y) < v.profondita + STACCO + 2);
    if (!lato) return;
    const t = (c.x - lato.a.x) * lato.u.x + (c.y - lato.a.y) * lato.u.y;
    if (t - v.larghezza / 2 < 0 || t + v.larghezza / 2 > lato.lunghezza) return;
    if (lato.vietati.some((vano) => t + v.larghezza / 2 > vano.da && t - v.larghezza / 2 < vano.a)) return;
    const rientro = v.profondita / 2 + 1;
    const ancoraggio = { x: Math.round(lato.a.x + lato.u.x*t + lato.n.x*rientro), y: Math.round(lato.a.y + lato.u.y*t + lato.n.y*rientro) };
    if (dentro(ancoraggio, contorno)) posaLibera(v, ancoraggio, mobile.rotazione);
  };
  // L'accessorio deve poggiare sul muro vero e può sovrapporsi solo al suo apparecchio.
  const montaAccessorio = (base: ElementoLavoro, v: VoceCatalogo, retro: Punto, rotazione: number, quotaBassa: number) => {
    if (altezzaStanza < v.altezza) return false;
    for (const l of lati) {
      if (Math.cos((l.rotazione - rotazione) * Math.PI / 180) < .999) continue;
      const dx = retro.x - l.a.x, dy = retro.y - l.a.y, t = dx * l.u.x + dy * l.u.y;
      if (Math.abs(dx*l.n.x + dy*l.n.y) > 6 || t-v.larghezza/2 < 0 || t+v.larghezza/2 > l.lunghezza) continue;
      if (!appoggiaAlMuro(l,t,v.larghezza,v.altezza) || l.vietati.some(a => t+v.larghezza/2 > a.da && t-v.larghezza/2 < a.a)) continue;
      const centro = {x: l.a.x + l.u.x*t + l.n.x*v.profondita/2, y: l.a.y + l.u.y*t + l.n.y*v.profondita/2};
      const box = ingombro(centro,v.larghezza,v.profondita,l.rotazione);
      if (!dentro(centro,contorno) || nellaStanza().some(e => e.id !== base.id && (e.altezza ?? 270) >= quotaBassa &&
        sovrapposti(box,ingombro(e.centro,e.larghezza,e.profondita,e.rotazione)))) continue;
      posaLibera(v,centro,l.rotazione);
      return true;
    }
    return false;
  };
  const attaccoLocale = (e: ElementoLavoro, x: number, y: number) => {
    const f = davanti(e.rotazione);
    return { x: e.centro.x + f.y*x + f.x*y, y:e.centro.y - f.x*x + f.y*y };
  };
  if (!ha("cappa") && !ha("cappa_integrata")) {
    const cappa = voce("cappa");
    for (const cucina of nellaStanza().filter(e => ["cucina", "cucina_lineare", "cucina_angolare"].includes(e.tipo))) {
      const { modello, larghezza: l, profondita: p } = cucina;
      if (modello === "basi" || cucina.trattiSimbolo?.length) continue;
      const composto = composizioneCucinaBagno(cucina.tipo, modello);
      const moduloSeparato = modello === "kenney-kitchen-stove" || modello === "kenney-kitchen-stove-electric";
      if (modello && !composto && !moduloSeparato && !["attrezzata", "pensili", "pensili_led", "rovere_nicchie"].includes(modello)) continue;
      if (!moduloSeparato && !composto && (l < 118 || p < 40 || (cucina.altezza ?? 90) < 55)) continue;
      let x = moduloSeparato ? 0 : .245*l, y = -p/2, rot = cucina.rotazione;
      let impedimento = ["pensili", "pensili_led", "rovere_nicchie"].includes(modello ?? "") || (!composto && cucina.tipo === "cucina_angolare");
      if (composto && (composto.tipo === "cucina" || composto.tipo === "cucina_angolare")) {
        const [principale, ritorno] = rettangoliIngombroArredo(cucina.tipo,l,p);
        const ramo = composto.tipo === "cucina_angolare"
          ? [composto.principale, composto.ritorno].find(b => b.moduli.some(m => m === "induzione" || m === "domino"))
          : composto;
        if (!ramo) continue;
        const laterale = composto.tipo === "cucina_angolare" && ramo === composto.ritorno;
        const lung = laterale ? ritorno?.profondita : principale.larghezza;
        if (!lung) continue;
        const indice = ramo.moduli.findIndex(m => m === "induzione");
        const i = indice >= 0 ? indice : ramo.moduli.indexOf("domino");
        if (i < 0) continue;
        const passo = lung/ramo.moduli.length, offset = (i+.5)*passo-lung/2;
        impedimento = ramo.mensole > 0 || ramo.moduli.some((m,j) => m === "dispensa" && Math.abs(j-i)*passo < (cappa.larghezza+passo)/2);
        if (laterale) { x = -l/2; y = ritorno.y-offset; rot -= 90; }
        else x = principale.x + offset;
      }
      const haPensile = !composto && (["pensili", "pensili_led", "rovere_nicchie"].includes(modello ?? "") || cucina.tipo === "cucina_angolare");
      if (haPensile) {
        const filtro = altezzaPensiliCucina(cucina.altezza ?? 90) - 2.2;
        const integrata = { ...voce("cappa_integrata"), altezza: filtro + 6.5 };
        if (montaAccessorio(cucina,integrata,attaccoLocale(cucina,x,y),rot,filtro)) break;
        esito.saltati.push("Cappa integrata · verificare pensile e vano disponibile");
        continue;
      }
      const baseCappa = cappa.altezza - 62;
      if (impedimento || baseCappa < (cucina.altezza ?? 90) + 60 ||
        !montaAccessorio(cucina,cappa,attaccoLocale(cucina,x,y),rot,baseCappa)) {
        esito.saltati.push(impedimento ? "Cappa · posizione occupata da pensili o mensole" : "Cappa · supporto o spazio da verificare");
      } else break;
    }
  }
  const soggiorno = dest === "soggiorno" || cucinaSoggiorno;
  const divano = nellaStanza().find((e) => e.tipo.startsWith("divano"));
  const letto = nellaStanza().find((e) => e.tipo.startsWith("letto"));
  const tavolo = nellaStanza().find((e) => e.tipo === "tavolo");

  if (dest === "studio" || dest === "camera") {
    const sedia = voce("sedia");
    for (const scrivania of nellaStanza().filter(e => e.tipo === "scrivania")) {
      const f = davanti(scrivania.rotazione);
      const distanza = (scrivania.profondita + sedia.profondita) / 2 + 8;
      const centro = { x: scrivania.centro.x + f.x * distanza, y: scrivania.centro.y + f.y * distanza };
      const giaServita = nellaStanza().some(e => e.tipo === "sedia" && dist(e.centro, centro) < Math.max(45, scrivania.larghezza / 3));
      // Riserva anche 30 cm dietro la seduta per scostarla dal piano di lavoro.
      const manovra = { x: centro.x + f.x * 15, y: centro.y + f.y * 15 };
      if (!giaServita && entra(manovra, sedia.larghezza, sedia.profondita + 30, scrivania.rotazione)) {
        posa(sedia, centro, (scrivania.rotazione + 180) % 360);
        ostacoli.push(ingombro(manovra, sedia.larghezza, sedia.profondita + 30, scrivania.rotazione));
      }
    }
  }
  if (tavolo && (soggiorno || dest === "cucina") && !ha("lampada_sospensione")) {
    const v = voce("lampada_sospensione");
    posaLibera({ ...v, altezza: Math.min(v.altezza, altezzaStanza) }, tavolo.centro, tavolo.rotazione);
  }
  if (divano && soggiorno && !ha("tappeto")) {
    const f = davanti(divano.rotazione), v = voce("tappeto");
    const delDivano = ingombro(divano.centro, divano.larghezza, divano.profondita, divano.rotazione);
    for (const [w, d] of [[v.larghezza, v.profondita], [200, 140], [160, 110]]) {
      const c = { x: arrotonda(divano.centro.x + f.x * (divano.profondita / 2 + d / 2 - 25)), y: arrotonda(divano.centro.y + f.y * (divano.profondita / 2 + d / 2 - 25)) };
      const box = ingombro(c, w, d, divano.rotazione);
      const angoli = [{ x: box.x0 + 1, y: box.y0 + 1 }, { x: box.x1 - 1, y: box.y0 + 1 }, { x: box.x1 - 1, y: box.y1 - 1 }, { x: box.x0 + 1, y: box.y1 - 1 }];
      // il tappeto passa sotto il divano che lo regge, ma non sotto gli altri mobili né davanti alle porte
      const libero = angoli.every((p) => dentro(p, contorno)) && !ostacoli.some((o) => sovrapposti(o, box)
        && !(Math.abs(o.x0 - delDivano.x0) < 1 && Math.abs(o.y0 - delDivano.y0) < 1 && Math.abs(o.x1 - delDivano.x1) < 1 && Math.abs(o.y1 - delDivano.y1) < 1));
      if (!libero) continue;
      posaLibera({ ...v, larghezza: w, profondita: d }, c, divano.rotazione);
      const tavolino = voce("tavolino");
      if (!ha("tavolino") && w >= 200 && entra(c, tavolino.larghezza, tavolino.profondita, divano.rotazione)) posa(tavolino, c, divano.rotazione);
      break;
    }
  }
  if (soggiorno && divano && opzioni.stile === "organico" && !ha("pouf")) {
    const pouf = voce("pouf");
    const f = davanti(divano.rotazione);
    const fianco = (divano.larghezza + pouf.larghezza) / 2 + 15;
    for (const verso of [-1, 1]) {
      const c = {x: divano.centro.x + verso * f.y * fianco + f.x * 25,
        y: divano.centro.y - verso * f.x * fianco + f.y * 25};
      if (entra(c, pouf.larghezza, pouf.profondita, divano.rotazione)) {
        posa(pouf, c, divano.rotazione);
        break;
      }
    }
  }
  if (["soggiorno", "camera", "studio", "cucina"].includes(dest) && !ha("tenda")) {
    const v = voce("tenda");
    lati.forEach((l, i) => l.vietati.filter((vano) => vano.soloAlti != null).forEach((vano) => {
      const larghezza = Math.min(l.lunghezza, vano.a - vano.da + 30);
      const t = Math.min(Math.max((vano.da + vano.a) / 2, larghezza / 2), l.lunghezza - larghezza / 2);
      const prof = v.profondita / 2 + STACCO;
      const c = { x: Math.round(l.a.x + l.u.x * t + l.n.x * prof), y: Math.round(l.a.y + l.u.y * t + l.n.y * prof) };
      if (larghezza < 60 || !entra(c, larghezza, v.profondita, l.rotazione)) return;
      posa({ ...v, altezza: Math.min(v.altezza, altezzaStanza - 5) }, c, l.rotazione, larghezza);
      occupatiPerLato[i].push({ da: t - larghezza / 2, a: t + larghezza / 2 });
    }));
  }
  const sottoIlQuadro = letto ?? (soggiorno ? divano : undefined);
  if (sottoIlQuadro && !ha("quadro")) appesoDietro(sottoIlQuadro, voce("quadro"));
  if (dest === "camera" && letto && opzioni.stile === "organico" && !ha("cassettiera")) {
    aParete(voce("cassettiera"), { tipo: "cassettiera" });
  }
  if (dest === "bagno") {
    const doccia = nellaStanza().find(e => e.tipo === "doccia");
    if (doccia && !ha("cestello_doccia")) {
      const v = voce("cestello_doccia");
      const l = doccia.larghezza, p = doccia.profondita;
      // Lati pieni della cabina. Lascia libero il centro per asta e miscelatore.
      const margine = v.larghezza/2 + 4;
      const latiDoccia = [
        { lunghezza: p, rot: doccia.rotazione - 90, bordo: (u:number) => attaccoLocale(doccia,-l/2,u) },
        { lunghezza: p, rot: doccia.rotazione + 90, bordo: (u:number) => attaccoLocale(doccia,l/2,u) },
        { lunghezza: l, rot: doccia.rotazione, bordo: (u:number) => attaccoLocale(doccia,u,-p/2) },
      ];
      latiDoccia.some(lato => {
        const u = lato.lunghezza/2 - margine;
        return u >= v.larghezza/2 + 4 && [-u,u].some(offset =>
          montaAccessorio(doccia,v,lato.bordo(offset),lato.rot,v.altezza - 7.5));
      });
    }
    const lavabo = nellaStanza().find((e) => e.tipo === "lavabo");
    if (lavabo && !ha("specchio_parete")) {
      const specchio = voce("specchio_parete");
      appesoDietro(lavabo, { ...specchio, larghezza: Math.min(lavabo.larghezza, specchio.larghezza) });
    }
    if (!ha("scaldasalviette")) aParete(voce("scaldasalviette"), { tipo: "scaldasalviette" });
    const wc = nellaStanza().find(e => e.tipo === "wc");
    if (wc && !ha("portarotolo")) {
      const v = voce("portarotolo");
      const f = davanti(wc.rotazione);
      const bersaglio = { x: wc.centro.x + f.x * wc.profondita * .38, y: wc.centro.y + f.y * wc.profondita * .38 };
      const posti = [...postiParete(v, { tipo: v.tipo }, bersaglio)].filter(p => {
        const dx = p.centro.x - wc.centro.x, dy = p.centro.y - wc.centro.y;
        const aLato = Math.abs(dx * f.y - dy * f.x);
        return aLato >= wc.larghezza / 2 + 3 && dist(bersaglio, p.centro) <= 65;
      });
      const posto = posti.sort((a,b) => dist(a.centro, bersaglio) - dist(b.centro, bersaglio))[0];
      if (posto) occupaParete(v, posto);
    }
  }
  if ((soggiorno || dest === "camera" || dest === "studio") && !ha("lampada_piantana")) aParete(voce("lampada_piantana"), { tipo: "lampada_piantana", angolo: true });
  if ((soggiorno || dest === "studio") && !ha("pianta_vaso")) aParete(voce("pianta_vaso"), { tipo: "pianta_vaso", angolo: true });
  return esito;
}

/**
 * Maglia di pilastri (capannoni, autorimesse, pilotis): una griglia a passo fisso dentro la
 * stanza, a partire dal centro così la maglia è simmetrica. I pilastri troppo vicini ai muri
 * (meno di mezzo passo) non si mettono: lì il carico lo portano i muri.
 */
export function magliaPilastri(pianta: Pianta, localeId: string, vista: Vista, passo = 600, lato = 30): { pianta: Pianta; aggiunti: string[] } {
  const locale = pianta.locali.find((l) => l.id === localeId);
  if (!locale || locale.contorno.length < 3 || !(passo >= 200)) return { pianta, aggiunti: [] };
  const c = locale.contorno;
  const xs = c.map((p) => p.x), ys = c.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const nx = Math.floor((x1 - x0) / 2 / passo), ny = Math.floor((y1 - y0) / 2 / passo);
  const dispariX = (x1 - x0) / passo % 2 >= 1, dispariY = (y1 - y0) / passo % 2 >= 1;
  const posizioni = (centro: number, n: number, mezzo: boolean) => {
    const out: number[] = [];
    for (let k = -n; k <= n; k++) out.push(centro + (mezzo ? (k + 0.5) * passo : k * passo));
    return out;
  };
  const distanzaDalBordo = (p: Punto) => {
    let d = Infinity;
    for (let i = 0; i < c.length; i++) {
      const a = c[i], b = c[(i + 1) % c.length];
      const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2));
      d = Math.min(d, Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y))));
    }
    return d;
  };
  const voce = CATALOGO.find((v) => v.tipo === "pilastro")!;
  let p = pianta;
  const aggiunti: string[] = [];
  for (const x of posizioni(cx, nx, dispariX)) for (const y of posizioni(cy, ny, dispariY)) {
    const q = { x: Math.round(x), y: Math.round(y) };
    if (!dentro(q, c) || distanzaDalBordo(q) < passo / 2 - 1) continue;
    const r = aggiungiElemento(p, { ...voce, larghezza: lato, profondita: lato, altezza: locale.altezza }, q, { stato: statoNuovo(vista) });
    p = r.pianta;
    aggiunti.push(r.id);
  }
  return { pianta: p, aggiunti };
}


// ─── Impianto elettrico e clima con un clic ──────────────────────────────────

const mqDi = (c: Punto[]) => Math.abs(c.reduce((t, p, i) => { const q = c[(i + 1) % c.length]; return t + p.x * q.y - q.x * p.y; }, 0)) / 2 / 10_000;

/** Prese, punti luce e interruttori che mancano alla dotazione minima della stanza. */
export function impiantoElettrico(pianta: Pianta, localeId: string, vista: Vista, destinazione: Destinazione): EsitoArreda {
  const locale = pianta.locali.find((l) => l.id === localeId);
  if (!locale) return { pianta, aggiunti: [], saltati: [], giaPresenti: [] };
  const { prese, luci } = dotazioneCei(destinazione, mqDi(locale.contorno));
  const programma: Richiesta[] = [
    ...Array.from({ length: luci }, () => ({ tipo: "punto_luce" })),
    ...Array.from({ length: luci }, () => ({ tipo: "interruttore" })),
    ...Array.from({ length: prese }, () => ({ tipo: "presa" })),
  ];
  return arredaStanza(pianta, localeId, vista, destinazione, { programma, perNumero: true });
}

/** Appoggia la cucina del catalogo dentro l'ambiente indicato, sul lato libero più vicino. */
export function posaCucinaLineare(pianta: Pianta, punto: Punto, vista: Vista, localiVisibili?: readonly LocaleVista[]) {
  const locali = localiVisibili
    ? localiVisibili.map((l): Locale => ({
      ...l, alFiloInterno: true, stato: statoNuovo(vista),
      altezza: pianta.locali.find(x => x.id === l.id)?.altezza ?? 270,
      origine: l.stimata ? "stimata" : "rilevata",
    }))
    : pianta.locali.filter(l => visibile(l.stato, vista) && l.stato !== "da_demolire");
  const locale = locali.find(l => dentro(punto, l.contorno));
  if (!locale) return null;
  const esito = arredaStanza({ ...pianta, locali: [locale] }, locale.id, vista, undefined, {
    programma: [{ tipo: "cucina" }], vicinoA: punto,
  });
  return { ...esito, pianta: { ...esito.pianta, locali: pianta.locali } };
}

export function consentiImpiantoIdrico({ destinazione, nome }: Pick<Locale, "destinazione" | "nome">): boolean {
  return ["cucina", "bagno", "lavanderia"].includes(destinazione)
    || (destinazione === "soggiorno" && /\b(cucina|cottura)\b/i.test(nome));
}

/** Predisposizione minima. Arredi e sanitari con attacco implicito sono già conteggiati dal modello. */
export function impiantoIdrico(pianta: Pianta, localeId: string, vista: Vista): EsitoArreda {
  const locale = pianta.locali.find(l => l.id === localeId);
  const esito: EsitoArreda = { pianta, aggiunti: [], saltati: [], giaPresenti: [] };
  if (!locale || !consentiImpiantoIdrico(locale)) return esito;
  const elementi = (pianta.elementi ?? []).filter(e => e.stato !== "da_demolire" && visibile(e.stato, vista) && dentro(e.centro, locale.contorno));
  const impliciti = locale.destinazione === "bagno" ? ["lavabo", "doccia", "vasca", "bidet", "wc"]
    : locale.destinazione === "lavanderia" ? ["lavatrice", "lavabo"] : ["cucina", "cucina_angolare"];
  const programma = ["punto_acqua", "scarico"].flatMap(tipo => {
    if (!elementi.some(e => e.tipo === tipo || impliciti.includes(e.tipo))) return [{ tipo }];
    esito.giaPresenti.push(CATALOGO.find(v => v.tipo === tipo)?.nome ?? tipo);
    return [];
  });
  if (!programma.length) return esito;
  const posa = arredaStanza(pianta, localeId, vista, undefined, { programma });
  return { ...posa, giaPresenti: [...esito.giaPresenti, ...posa.giaPresenti] };
}

/** Uno split (o più, se la stanza è grande) con la taglia in BTU consigliata scritta sopra. */
export function climaStanza(pianta: Pianta, localeId: string, vista: Vista, destinazione: Destinazione, btu: { taglia: number; split: number }): EsitoArreda {
  const etichetta = `${btu.taglia.toLocaleString("it-IT")} BTU`;
  const programma: Richiesta[] = Array.from({ length: btu.split }, () => ({ tipo: "split", etichetta }));
  return arredaStanza(pianta, localeId, vista, destinazione, { programma, perNumero: true });
}

/**
 * Termosifoni sotto le finestre (dove si mettono di solito: scaldano l'aria fredda che scende dal
 * vetro); senza finestre, uno sulla parete libera più lunga. La potenza è di massima: circa
 * 40 W al metro cubo, divisa fra i termosifoni della stanza e scritta sopra.
 */
export function riscaldamentoStanza(pianta: Pianta, localeId: string, vista: Vista): EsitoArreda {
  const locale = pianta.locali.find((l) => l.id === localeId);
  const esito: EsitoArreda = { pianta, aggiunti: [], saltati: [], giaPresenti: [] };
  if (!locale) return esito;
  const gia = (pianta.elementi ?? []).filter((e) => e.tipo === "termosifone" && e.stato !== "da_demolire" && visibile(e.stato, vista) && dentro(e.centro, locale.contorno));
  if (gia.length) { esito.giaPresenti.push("Termosifone"); return esito; }
  const { lati } = latiDellaStanza(pianta, locale, vista);
  const v = CATALOGO.find((x) => x.tipo === "termosifone")!;
  const sotto = lati.flatMap((l) => l.vietati.filter((vano) => (vano.soloAlti ?? 0) >= v.altezza).map((vano) => ({ l, t: (vano.da + vano.a) / 2 }))).slice(0, 3);
  const volume = mqDi(locale.contorno) * (locale.altezza / 100);
  const watt = Math.round((volume * 40) / Math.max(1, sotto.length) / 50) * 50;
  const larghezza = Math.min(160, Math.max(60, Math.round(watt / 15 / 10) * 10)); // ~150 W ogni 10 cm di radiatore
  const voce = { ...v, larghezza, etichetta: `${watt.toLocaleString("it-IT")} W` };
  if (sotto.length) {
    for (const { l, t } of sotto) {
      const prof = v.profondita / 2 + 6;
      const c = { x: Math.round(l.a.x + l.u.x * t + l.n.x * prof), y: Math.round(l.a.y + l.u.y * t + l.n.y * prof) };
      const r = aggiungiElemento(esito.pianta, voce, c, { stato: statoNuovo(vista), rotazione: l.rotazione });
      esito.pianta = r.pianta;
      esito.aggiunti.push(r.id);
    }
    return esito;
  }
  return arredaStanza(pianta, localeId, vista, undefined, { programma: [{ tipo: "termosifone", etichetta: voce.etichetta }], perNumero: true });
}
