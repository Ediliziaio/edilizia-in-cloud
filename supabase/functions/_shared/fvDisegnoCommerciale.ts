import { leggiMappaFv, leggiSoleFalde, type MappaFv, type SoleFaldaFv } from "./fvMappa.ts";
import { faldePerSole } from "./fvSoleTetto.ts";
import { leggiConfermaMisure, type ConfermaMisureFv } from "./fvVerificaMisure.ts";
/** Geometria commerciale in metri, condivisa da editor, salvataggio e PDF.
 * Nessuna verifica elettrica o strutturale: la posa proposta è da confermare.
 */
export type PuntoFv = { x: number; y: number };
/** `azimut`: da che parte guarda la falda di uno schema (0 nord, 180 sud). Con la mappa lo dice la mappa.
 * `inclinazione`: solo nei rilievi, dove ogni falda ha la sua; negli schemi vale quella di `schema3d`. */
export type FaldaFv = { id: string; nome: string; punti: PuntoFv[]; azimut?: number; inclinazione?: number };
export type ModuloPosatoFv = { id: string; faldaId: string; x: number; y: number; orizzontale: boolean; rotazione?: number; supporto?: {inclinazione:number;verso:"x+"|"x-"|"y-";gruppo:number} };
export type OstacoloFv = { id: string; x: number; y: number; w: number; h: number; tipo?: "lucernario"|"evacuatore"|"corridoio"|"impianto"|"camino"|"abbaino"|"antenna"; /** Metri sopra la falda: zero o assente non fa ombra. */ altezza?: number };
/** Dati delle schede di inverter e pannello corretti a mano; valgono solo per quei prodotti. */
export type ElettricoFv = { inverterId: string | null; pannelloId: string | null; vMaxDc?: number; vMpptMin?: number; nMppt?: number; stringhe?: number; iMax?: number; iscMax?: number; voc?: number; vmp?: number; isc?: number };
const LIMITI_ELETTRICI = { vMaxDc: [50, 1500], vMpptMin: [10, 1000], nMppt: [1, 24], stringhe: [1, 8], iMax: [1, 200], iscMax: [1, 300], voc: [5, 200], vmp: [5, 200], isc: [.5, 40] } as const;
function leggiNomiRighe(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const righe = Object.entries(raw).filter((r): r is [string, string] => /^fv-(fissaggi|industriale)-[a-z]+$/.test(r[0]) && typeof r[1] === "string" && !!r[1].trim() && r[1].length <= 2000).slice(0, 20);
  return righe.length ? Object.fromEntries(righe) : undefined;
}
function leggiElettrico(raw: unknown): ElettricoFv | undefined {
  if (!record(raw)) return undefined;
  const id = (v: unknown) => typeof v === "string" && v.length <= 80 ? v : null;
  const letto: ElettricoFv = { inverterId: id(raw.inverterId), pannelloId: id(raw.pannelloId) };
  let trovati = 0;
  for (const k of Object.keys(LIMITI_ELETTRICI) as Array<keyof typeof LIMITI_ELETTRICI>) {
    const v = raw[k];
    if (finito(v) && v >= LIMITI_ELETTRICI[k][0] && v <= LIMITI_ELETTRICI[k][1]) { letto[k] = v; trovati++; }
  }
  return trovati ? letto : undefined;
}
/** Albero o edificio accanto alla casa. Direzione vista dalla casa (0 nord), distanza dal bordo del tetto, altezza da terra. */
export type VicinoFv = { id: string; tipo: "albero"|"edificio"; azimut: number; distanza: number; altezza: number; larghezza: number };
export type DisegnoCommercialeFv = {
  modalita: "disegno_commerciale"; versione: 1;
  falde: FaldaFv[]; pannelli: ModuloPosatoFv[]; ostacoli: OstacoloFv[];
  modulo: { corto: number; lungo: number; stimato: boolean };
  distanzaBordo: number; spazioModuli: number;
  industriale?: {versione:1;posa:"aderente"|"sud"|"est_ovest";inclinazione:number;interfila:number;costi?:{strutturaModulo:number;inverterAggiuntivi:number;prezzoInverter:number}};
  rilievo?: {versione:1;id:string;nome:string};
  schema3d?: {altezza:number;pendenza:number;invertita?:boolean;copertura?:import("./fvAspettoTetto.ts").CoperturaFv};
  vistePdf?: { satellite: boolean; pianta: boolean; treD: boolean };
  mappa?: MappaFv;
  confermaMisure?: ConfermaMisureFv;
  vicini?: VicinoFv[];
  elettrico?: ElettricoFv;
  /** Righe del preventivo nate dal disegno e rinominate: chiave della riga → nome scritto. */
  nomiRighe?: Record<string, string>;
  /** Ore di sole per falda di uno schema senza mappa (con la mappa stanno in `mappa.solare`). */
  soleFalde?: SoleFaldaFv[];
  /** La perdita per ombra del preventivo viene dal disegno (`calcolata`) o l'ha scritta chi prepara il preventivo. */
  ombre?: "calcolata" | "manuale";
};
const EPS = 0.00001;
const finito = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const idValido = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 80;
const puntoValido = (v: unknown): v is PuntoFv & Record<string, unknown> => record(v) && finito(v.x) && finito(v.y) && Math.abs(v.x) <= 2000 && Math.abs(v.y) <= 2000;
export const arrotondaMetro = (v: number) => Math.round(v * 100) / 100;

export function areaPoligono(punti: PuntoFv[]): number {
  return Math.abs(punti.reduce((sum, p, i) => {
    const q = punti[(i + 1) % punti.length]; return sum + p.x * q.y - q.x * p.y;
  }, 0)) / 2;
}
const cross = (a: PuntoFv, b: PuntoFv, c: PuntoFv) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
function suSegmento(p: PuntoFv, a: PuntoFv, b: PuntoFv) {
  return Math.abs(cross(a, b, p)) < EPS && p.x >= Math.min(a.x, b.x) - EPS && p.x <= Math.max(a.x, b.x) + EPS && p.y >= Math.min(a.y, b.y) - EPS && p.y <= Math.max(a.y, b.y) + EPS;
}
export function segmentiSiIncrociano(a: PuntoFv, b: PuntoFv, c: PuntoFv, d: PuntoFv): boolean {
  const abC = cross(a, b, c), abD = cross(a, b, d), cdA = cross(c, d, a), cdB = cross(c, d, b);
  return ((abC > EPS && abD < -EPS) || (abC < -EPS && abD > EPS)) && ((cdA > EPS && cdB < -EPS) || (cdA < -EPS && cdB > EPS));
}
export function poligonoValido(punti: PuntoFv[]) {
  if (punti.length < 3 || punti.length > 64 || !punti.every(puntoValido) || areaPoligono(punti) < 0.5) return false;
  for (let i = 0; i < punti.length; i++) {
    const a = punti[i], b = punti[(i + 1) % punti.length];
    if (Math.hypot(a.x - b.x, a.y - b.y) < EPS) return false;
    for (let j = i + 1; j < punti.length; j++) {
      if (j === i + 1 || (i === 0 && j === punti.length - 1)) continue;
      const c = punti[j], d = punti[(j + 1) % punti.length];
      if (segmentiSiIncrociano(a, b, c, d) || suSegmento(a, c, d) || suSegmento(b, c, d)) return false;
    }
  }
  return true;
}
export function puntoNelPoligono(p: PuntoFv, punti: PuntoFv[]) {
  let dentro = false;
  for (let i = 0, j = punti.length - 1; i < punti.length; j = i++) {
    const a = punti[i], b = punti[j];
    if (suSegmento(p, a, b)) return true;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) dentro = !dentro;
  }
  return dentro;
}
export const limiteModuliDisegno=(p:Pick<DisegnoCommercialeFv,"industriale">)=>p.industriale?2000:500;
export function dimensioniModulo(p:Pick<ModuloPosatoFv,"orizzontale">,modulo:DisegnoCommercialeFv["modulo"]){return{w:p.orizzontale?modulo.lungo:modulo.corto,h:p.orizzontale?modulo.corto:modulo.lungo};}
export function ingombroModulo(p: ModuloPosatoFv, modulo: DisegnoCommercialeFv["modulo"]) {
  const {w,h}=dimensioniModulo(p,modulo),c=Math.cos((p.supporto?.inclinazione??0)*Math.PI/180);
  return { x:p.x,y:p.y,w:w*(p.supporto&&p.supporto.verso!=="y-"?c:1),h:h*(p.supporto?.verso==="y-"?c:1) };
}
type Rettangolo = { x: number; y: number; w: number; h: number };
const vertici = (r: Rettangolo): PuntoFv[] => [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }];
export const normalizzaRotazioneModulo = (gradi: number) => ((gradi % 360) + 360) % 360;
/** La posizione resta l'angolo del modulo non ruotato; la rotazione avviene attorno al centro. */
export function verticiModulo(p: ModuloPosatoFv, modulo: DisegnoCommercialeFv["modulo"]): PuntoFv[] {
  const r = ingombroModulo(p, modulo), a = (p.rotazione ?? 0) * Math.PI / 180;
  if (!a) return vertici(r);
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2, c = Math.cos(a), s = Math.sin(a);
  return vertici(r).map(q => ({ x: cx + (q.x - cx) * c - (q.y - cy) * s, y: cy + (q.x - cx) * s + (q.y - cy) * c }));
}
const distanzaSegmento = (p: PuntoFv, a: PuntoFv, b: PuntoFv) => {
  const l = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l)) : 0;
  return Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y));
};
export function rettangoloNellaFalda(r: Rettangolo, falda: FaldaFv, bordo: number) {
  return poligonoNellaFalda(vertici(r), falda, bordo);
}
export function poligonoNellaFalda(v: PuntoFv[], falda: FaldaFv, bordo: number) {
  if (!v.every(p => puntoNelPoligono(p, falda.punti))) return false;
  for (let i = 0; i < falda.punti.length; i++) {
    const a = falda.punti[i], b = falda.punti[(i + 1) % falda.punti.length];
    for (let j = 0; j < v.length; j++) {
      const c = v[j], d = v[(j + 1) % v.length];
      if (segmentiSiIncrociano(a, b, c, d)) return false;
      if (bordo > 0 && Math.min(distanzaSegmento(c, a, b), distanzaSegmento(d, a, b), distanzaSegmento(a, c, d), distanzaSegmento(b, c, d)) < bordo - EPS) return false;
    }
  }
  return true;
}
export function rettangoliSovrapposti(a: Rettangolo, b: Rettangolo, distanza = 0) {
  return a.x < b.x + b.w + distanza - EPS && a.x + a.w + distanza > b.x + EPS && a.y < b.y + b.h + distanza - EPS && a.y + a.h + distanza > b.y + EPS;
}
/** Rettangoli convessi ruotati: separazione degli assi e distanza reale fra i lati. */
function moduliTroppoVicini(a: PuntoFv[], b: PuntoFv[], distanza: number) {
  const limiti = (ps: PuntoFv[]) => {const xs=ps.map(p=>p.x),ys=ps.map(p=>p.y),x=Math.min(...xs),y=Math.min(...ys);return{x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y};};
  if (!rettangoliSovrapposti(limiti(a),limiti(b),distanza)) return false;
  const separati = [a, b].some(ps => ps.some((p, i) => {
    const q = ps[(i + 1) % ps.length], dx = q.y - p.y, dy = p.x - q.x, lunghezza = Math.hypot(dx, dy);
    const proietta = (v: PuntoFv) => (v.x * dx + v.y * dy) / lunghezza;
    const pa = a.map(proietta), pb = b.map(proietta);
    return Math.max(...pa) <= Math.min(...pb) + EPS || Math.max(...pb) <= Math.min(...pa) + EPS;
  }));
  if (!separati) return true;
  return distanza > 0 && a.some((p, i) => b.some((q, j) => {
    const ap = a[(i + 1) % a.length], bq = b[(j + 1) % b.length];
    return Math.min(distanzaSegmento(p, q, bq), distanzaSegmento(ap, q, bq), distanzaSegmento(q, p, ap), distanzaSegmento(bq, p, ap)) < distanza - EPS;
  }));
}
export function posizioneModuloValida(piano: DisegnoCommercialeFv, pannello: ModuloPosatoFv) {
  if (![pannello.x, pannello.y, pannello.rotazione ?? 0].every(Number.isFinite) || (pannello.supporto && normalizzaRotazioneModulo(pannello.rotazione ?? 0) !== 0)) return false;
  const falda = piano.falde.find(f => f.id === pannello.faldaId);
  const r = ingombroModulo(pannello, piano.modulo);
  const ruotato = normalizzaRotazioneModulo(pannello.rotazione ?? 0) !== 0, v = verticiModulo(pannello, piano.modulo);
  if (!falda || !(ruotato ? poligonoNellaFalda(v, falda, piano.distanzaBordo) : rettangoloNellaFalda(r, falda, piano.distanzaBordo))) return false;
  const distanzaOstacoli = piano.mappa?.distanzaOstacoli ?? piano.distanzaBordo;
  if (piano.ostacoli.some(o => ruotato ? moduliTroppoVicini(v, vertici(o), distanzaOstacoli) : rettangoliSovrapposti(r, o, distanzaOstacoli))) return false;
  return !piano.pannelli.some(p => p.id !== pannello.id && ((ruotato || normalizzaRotazioneModulo(p.rotazione ?? 0) !== 0
    ? moduliTroppoVicini(v, verticiModulo(p, piano.modulo), piano.spazioModuli)
    : rettangoliSovrapposti(r, ingombroModulo(p, piano.modulo), piano.spazioModuli)) || interfilaViolata(piano,pannello,p)));
}
/** Indice locale alla singola operazione. La diagonale copre anche i moduli
 * ruotati e i supporti. Restano invariati i controlli geometrici esatti. */
function indicePosa(piano: DisegnoCommercialeFv) {
  const passo = 2 * Math.hypot(piano.modulo.corto, piano.modulo.lungo)
    + Math.max(piano.spazioModuli, piano.industriale?.interfila ?? 0);
  const celle = new Map<string, ModuloPosatoFv[]>();
  const inserisci = (p: ModuloPosatoFv) => {
    const k = Math.floor(p.x / passo) + ":" + Math.floor(p.y / passo);
    const lista = celle.get(k);
    if (lista) lista.push(p);
    else celle.set(k, [p]);
  };
  piano.pannelli.forEach(inserisci);
  function valida(p: ModuloPosatoFv) {
    if (!(passo > 0) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return posizioneModuloValida(piano, p);
    const x = Math.floor(p.x / passo), y = Math.floor(p.y / passo);
    const vicini: ModuloPosatoFv[] = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const lista = celle.get((x + i) + ":" + (y + j));
      if (lista) vicini.push(...lista);
    }
    return posizioneModuloValida({ ...piano, pannelli: vicini }, p);
  }
  return { inserisci, valida };
}
export function pannelliDaRivedere(piano: DisegnoCommercialeFv) {
  const valida = piano.pannelli.length < 50
    ? (p: ModuloPosatoFv) => posizioneModuloValida(piano, p)
    : indicePosa(piano).valida;
  return piano.pannelli.filter(p => !valida(p)).map(p => p.id);
}
export function limitiDisegno(piano: Pick<DisegnoCommercialeFv, "falde">) {
  const punti = piano.falde.flatMap(f => f.punti);
  const minX = Math.min(...punti.map(p => p.x)), minY = Math.min(...punti.map(p => p.y));
  const maxX = Math.max(...punti.map(p => p.x)), maxY = Math.max(...punti.map(p => p.y));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
export function creaDisegnoTetto(tipo: "due_falde" | "singola" | "elle", larghezza = 12, altezza = 8, modulo: DisegnoCommercialeFv["modulo"] = { corto: 1.134, lungo: 1.722, stimato: true }): DisegnoCommercialeFv {
  const w = Math.max(3, Math.min(100, larghezza)), h = Math.max(3, Math.min(100, altezza));
  const rett = (id: string, nome: string, y: number, alto: number): FaldaFv => ({ id, nome, punti: [{ x: 0, y }, { x: w, y }, { x: w, y: y + alto }, { x: 0, y: y + alto }] });
  const falde = tipo === "due_falde" ? [rett("falda-1", "Falda 1", 0, h / 2), rett("falda-2", "Falda 2", h / 2, h / 2)] : tipo === "elle"
    ? [{ id: "falda-1", nome: "Falda a L", punti: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h / 2 }, { x: w / 2, y: h / 2 }, { x: w / 2, y: h }, { x: 0, y: h }] }]
    : [rett("falda-1", "Falda 1", 0, h)];
  return { modalita: "disegno_commerciale", versione: 1, falde, pannelli: [], ostacoli: [], modulo, distanzaBordo: 0.3, spazioModuli: 0.05 };
}
function interfilaViolata(piano:DisegnoCommercialeFv,a:ModuloPosatoFv,b:ModuloPosatoFv){
  if(!piano.industriale||!a.supporto||!b.supporto||a.faldaId!==b.faldaId||a.supporto.gruppo===b.supporto.gruppo)return false;
  const r=ingombroModulo(a,piano.modulo),s=ingombroModulo(b,piano.modulo),d=Math.max(piano.spazioModuli,piano.industriale.interfila);
  return piano.industriale.posa==="sud"?r.x<s.x+s.w-EPS&&r.x+r.w>s.x+EPS&&r.y<s.y+s.h+d-EPS&&r.y+r.h+d>s.y+EPS:r.y<s.y+s.h-EPS&&r.y+r.h>s.y+EPS&&r.x<s.x+s.w+d-EPS&&r.x+r.w+d>s.x+EPS;
}
/** Griglia industriale: file sud o coppie est/ovest con distanza libera impostata. */
export function disponiModuliIndustriali(piano:DisegnoCommercialeFv,quantita:number,orizzontale=false,soloFalda?:string):DisegnoCommercialeFv{
  const cfg=piano.industriale!;
  const conservati=soloFalda?piano.pannelli.filter(p=>p.faldaId!==soloFalda):[],next={...piano,pannelli:[...conservati]};
  const indice = indicePosa(next);
  const target=Math.min(limiteModuliDisegno(piano),conservati.length+Math.max(0,Math.floor(Number.isFinite(quantita)?quantita:0))),ids=new Set(conservati.map(m=>m.id));let seriale=0,tentativi=0;
  const nuovoId=()=>{let id;do{id=`modulo-${++seriale}`;}while(ids.has(id));ids.add(id);return id;};
  for(const f of faldePerSole(piano,piano.falde.filter(f=>!soloFalda||f.id===soloFalda))){
    const b=limitiDisegno({falde:[f]}),{w,h}=dimensioniModulo({orizzontale},piano.modulo),c=Math.cos(cfg.inclinazione*Math.PI/180),pw=w*(cfg.posa==="est_ovest"?c:1),ph=h*(cfg.posa==="sud"?c:1),gap=Math.max(piano.spazioModuli,cfg.interfila),sx0=cfg.posa==="est_ovest"?Math.ceil((pw+piano.spazioModuli)*100)/100+pw+gap:pw+piano.spazioModuli,sy0=ph+(cfg.posa==="sud"?gap:piano.spazioModuli),sx=Math.ceil(sx0*100)/100,sy=Math.ceil(sy0*100)/100;
    let riga=0;for(let y=b.y+piano.distanzaBordo;y+ph<=b.y+b.h-piano.distanzaBordo+EPS;y+=sy,riga++){
      let colonna=0;for(let x=b.x+piano.distanzaBordo;x+pw<=b.x+b.w-piano.distanzaBordo+EPS;x+=sx,colonna++){
        for(let lato=0;lato<(cfg.posa==="est_ovest"?2:1);lato++){
          if(next.pannelli.length>=target||++tentativi>40000)return next;
          const supporto=cfg.posa==="aderente"?undefined:{inclinazione:cfg.inclinazione,verso:cfg.posa==="sud"?"y-" as const:lato===0?"x-" as const:"x+" as const,gruppo:cfg.posa==="sud"?riga:colonna};
          const p:ModuloPosatoFv={id:nuovoId(),faldaId:f.id,x:arrotondaMetro(x+lato*(Math.ceil((pw+piano.spazioModuli)*100)/100)),y:arrotondaMetro(y),orizzontale,...(supporto?{supporto}:{})};
          if (indice.valida(p)) { next.pannelli.push(p); indice.inserisci(p); }
        }
      }
    }
  }return next;
}
/** Proposta ordinata: non oltre 500 moduli, senza uscire dalle falde o invadere ostacoli. */
export function disponiModuliAutomaticamente(piano: DisegnoCommercialeFv, quantita: number, orizzontale = false, soloFalda?: string, rotazione = 0): DisegnoCommercialeFv {
  if(piano.industriale && (piano.industriale.posa !== "aderente" || !rotazione))return disponiModuliIndustriali(piano,quantita,orizzontale,soloFalda);
  if (!Number.isFinite(rotazione)) return piano;
  rotazione = normalizzaRotazioneModulo(rotazione);
  const conservati = soloFalda ? piano.pannelli.filter(p => p.faldaId !== soloFalda) : [];
  const richiesti = Number.isFinite(quantita) ? Math.max(0, Math.floor(quantita)) : 0;
  const target = Math.min(limiteModuliDisegno(piano), conservati.length + richiesti);
  const next = { ...piano, pannelli: [...conservati] };
  const ids = new Set(conservati.map(p => p.id));
  let seriale = 0;
  const prossimoId = () => { do { seriale++; } while (ids.has("modulo-" + seriale)); return "modulo-" + seriale; };
  const w = orizzontale ? piano.modulo.lungo : piano.modulo.corto, h = orizzontale ? piano.modulo.corto : piano.modulo.lungo;
  const a = rotazione * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const gira = (p: PuntoFv, inverso = false) => ({x:p.x*c-p.y*s*(inverso?-1:1),y:p.x*s*(inverso?-1:1)+p.y*c});
  for (const f of faldePerSole(piano, piano.falde.filter(f => !soloFalda || f.id === soloFalda))) {
    const contorno = rotazione ? f.punti.map(p=>gira(p,true)) : f.punti;
    const xs = contorno.map(p => p.x), ys = contorno.map(p => p.y);
    for (let y = Math.min(...ys) + piano.distanzaBordo; y + h <= Math.max(...ys) - piano.distanzaBordo + EPS; y += Math.ceil((h + piano.spazioModuli) * 100) / 100) {
      for (let x = Math.min(...xs) + piano.distanzaBordo; x + w <= Math.max(...xs) - piano.distanzaBordo + EPS; x += Math.ceil((w + piano.spazioModuli) * 100) / 100) {
        if (next.pannelli.length >= target) return next;
        const centro = gira({x:x+w/2,y:y+h/2});
        const p = { id: prossimoId(), faldaId: f.id, x: rotazione ? Math.round((centro.x-w/2)*1e6)/1e6 : arrotondaMetro(x), y: rotazione ? Math.round((centro.y-h/2)*1e6)/1e6 : arrotondaMetro(y), orizzontale, ...(rotazione?{rotazione}:{}) };
        if (posizioneModuloValida(next, p)) next.pannelli.push(p);
      }
    }
  }
  return next;
}
/** Confronto limitato di griglie e orientamenti, senza cambiare contorni o ostacoli.
 * La capacità proposta non è una ricerca esaustiva del massimo installabile.
 */
export function disponiModuliOttimizzati(piano: DisegnoCommercialeFv, quantita: number, orientamento: boolean | "auto" = "auto", soloFalda?: string, rotazione = 0): DisegnoCommercialeFv {
  if (rotazione && (!piano.industriale || piano.industriale.posa === "aderente")) {
    const a = disponiModuliAutomaticamente(piano,quantita,orientamento===true,soloFalda,rotazione);
    if (orientamento !== "auto") return a;
    const b = disponiModuliAutomaticamente(piano,quantita,true,soloFalda,rotazione);
    return b.pannelli.length > a.pannelli.length ? b : a;
  }
  if(piano.industriale){const a=disponiModuliIndustriali(piano,quantita,orientamento===true,soloFalda);if(orientamento!=="auto")return a;const b=disponiModuliIndustriali(piano,quantita,true,soloFalda);return b.pannelli.length>a.pannelli.length?b:a;}
  const conservati = soloFalda ? piano.pannelli.filter(p => p.faldaId !== soloFalda) : [];
  const target = Math.min(500, conservati.length + (Number.isFinite(quantita) ? Math.max(0, Math.floor(quantita)) : 0));
  const next = { ...piano, pannelli: [...conservati] };
  const indice = indicePosa(next);
  let tentativi = 0, seriale = 0;
  const ids = new Set(conservati.map(p => p.id));
  const nuovoId = () => { do { seriale++; } while (ids.has("modulo-" + seriale)); const id = "modulo-" + seriale; ids.add(id); return id; };
  for (const f of faldePerSole(piano, piano.falde.filter(f => !soloFalda || f.id === soloFalda))) {
    if (!poligonoValido(f.punti) || next.pannelli.length >= target) continue;
    const b = limitiDisegno({ falde: [f] }), mancanti = target - next.pannelli.length;
    let migliore: ModuloPosatoFv[] = [];
    const griglie = new Map<boolean, ModuloPosatoFv[]>();
    const orientamenti = orientamento === "auto" ? [false, true] : [orientamento];
    cerca: for (const orizzontale of orientamenti) {
      const w = orizzontale ? piano.modulo.lungo : piano.modulo.corto, h = orizzontale ? piano.modulo.corto : piano.modulo.lungo;
      if (!(w > 0 && h > 0 && piano.spazioModuli >= 0)) continue;
      const sx = Math.ceil((w + piano.spazioModuli) * 100) / 100, sy = Math.ceil((h + piano.spazioModuli) * 100) / 100;
      for (const fy of [0, .25, .5, .75]) for (const fx of [0, .25, .5, .75]) {
        const candidati: ModuloPosatoFv[] = [];
        for (let y = b.y + piano.distanzaBordo + fy * sy; y + h <= b.y + b.h - piano.distanzaBordo + EPS; y += sy) {
          for (let x = b.x + piano.distanzaBordo + fx * sx; x + w <= b.x + b.w - piano.distanzaBordo + EPS; x += sx) {
            if (++tentativi > 120000) break cerca;
            const p = { id: "candidato", faldaId: f.id, x: arrotondaMetro(x), y: arrotondaMetro(y), orizzontale };
            // All'interno della griglia passo e dimensioni garantiscono il distacco.
            // Si controllano falda, ostacoli e moduli già conservati su altre falde.
            if (posizioneModuloValida(next, p)) candidati.push(p);
            if (candidati.length >= mancanti) break;
          }
          if (candidati.length >= mancanti) break;
        }
        if (candidati.length > (griglie.get(orizzontale)?.length ?? 0)) griglie.set(orizzontale, candidati);
        if (candidati.length > migliore.length) migliore = candidati;
        if (migliore.length >= mancanti) break cerca;
      }
    }
    // Se una griglia sola lascia spazio, completa le fasce libere anche
    // dal bordo opposto, ruotando soltanto i moduli aggiuntivi.
    if (orientamento === "auto") for (const base of griglie.values()) {
      if (migliore.length >= mancanti) break;
      const misti = [...base];
      const orizzontale = !base[0].orizzontale;
      const { w, h } = dimensioniModulo({ orizzontale }, piano.modulo);
      const sx = Math.ceil((w + piano.spazioModuli) * 100) / 100;
      const sy = Math.ceil((h + piano.spazioModuli) * 100) / 100;
      const bordo = piano.distanzaBordo;
      const interno = (v: number, inversa: boolean) => (inversa ? Math.floor(v * 100 + 1e-8) : Math.ceil(v * 100 - 1e-8)) / 100;
      const prova = indicePosa({ ...next, pannelli: [...next.pannelli, ...misti] });
      if (sx > 0 && sy > 0) completa: for (const inversa of [true, false]) {
        for (let dy = 0; dy + h <= b.h - 2 * bordo + EPS; dy += sy) {
          for (let dx = 0; dx + w <= b.w - 2 * bordo + EPS; dx += sx) {
            if (++tentativi > 120000 || misti.length >= mancanti) break completa;
            const p = { id: "prova-" + tentativi, faldaId: f.id, orizzontale,
              x: interno(b.x + (inversa ? b.w - bordo - w - dx : bordo + dx), inversa),
              y: interno(b.y + (inversa ? b.h - bordo - h - dy : bordo + dy), inversa) };
            if (prova.valida(p)) { misti.push(p); prova.inserisci(p); }
          }
        }
      }
      if (misti.length > migliore.length) migliore = misti;
    }
    if (migliore.length) {
      const rett = migliore.map(p => ingombroModulo(p, piano.modulo));
      const minX = Math.min(...rett.map(r => r.x)), minY = Math.min(...rett.map(r => r.y));
      const maxX = Math.max(...rett.map(r => r.x + r.w)), maxY = Math.max(...rett.map(r => r.y + r.h));
      const dx = b.x + b.w / 2 - (minX + maxX) / 2, dy = b.y + b.h / 2 - (minY + maxY) / 2;
      const centrati = migliore.map(p => ({ ...p, x: arrotondaMetro(p.x + dx), y: arrotondaMetro(p.y + dy) }));
      if (centrati.every(p => posizioneModuloValida(next, p))) migliore = centrati;
      for (const p of migliore) {
        const finale = { ...p, id: nuovoId() };
        if (indice.valida(finale)) { next.pannelli.push(finale); indice.inserisci(finale); }
      }
    }
  }
  return next;
}
/** Inserimento/spostamento atomico: conserva le altre falde e ricalcola quelle coinvolte. */
export function aggiornaOstacoloConPosa(piano: DisegnoCommercialeFv, o: OstacoloFv): DisegnoCommercialeFv | null {
  if (![o.x, o.y, o.w, o.h].every(Number.isFinite) || o.w < .1 || o.h < .1 || o.w > (piano.industriale?200:20) || o.h > (piano.industriale?200:20) || Math.abs(o.x) > 2000 || Math.abs(o.y) > 2000 || !o.id || o.id.length > 80) return null;
  if (!piano.ostacoli.some(v => v.id === o.id) && piano.ostacoli.length >= 100) return null;
  const falda = piano.falde.find(f => rettangoloNellaFalda(o, f, 0));
  if (!falda || piano.ostacoli.some(v => v.id !== o.id && rettangoliSovrapposti(o, v))) return null;
  const precedente = piano.ostacoli.find(v => v.id === o.id), vecchia = precedente && piano.falde.find(f => rettangoloNellaFalda(precedente, f, 0));
  let next = { ...piano, ostacoli: [...piano.ostacoli.filter(v => v.id !== o.id), o] };
  for (const fid of new Set([falda.id, ...(vecchia ? [vecchia.id] : [])])) next = disponiModuliOttimizzati(next, piano.pannelli.filter(p => p.faldaId === fid).length, "auto", fid);
  return next;
}
/** JSON di bozza/API: limiti di dimensioni, cardinalità, ID univoci e poligoni semplici. */
export function leggiDisegnoCommerciale(raw: unknown): DisegnoCommercialeFv | null {
  if (!record(raw) || raw.modalita !== "disegno_commerciale" || raw.versione !== 1 || !Array.isArray(raw.falde) || !Array.isArray(raw.pannelli) || !Array.isArray(raw.ostacoli)) return null;
  let industriale:DisegnoCommercialeFv["industriale"];
  if(raw.industriale!==undefined){const c=raw.industriale;if(!record(c)||c.versione!==1||!["aderente","sud","est_ovest"].includes(String(c.posa))||!finito(c.inclinazione)||c.inclinazione<0||c.inclinazione>35||!finito(c.interfila)||c.interfila<.02||c.interfila>5)return null;let costi:NonNullable<DisegnoCommercialeFv["industriale"]>["costi"];if(c.costi!==undefined){const x=c.costi;if(!record(x)||!finito(x.strutturaModulo)||x.strutturaModulo<0||x.strutturaModulo>1000||!finito(x.inverterAggiuntivi)||!Number.isInteger(x.inverterAggiuntivi)||x.inverterAggiuntivi<0||x.inverterAggiuntivi>20||!finito(x.prezzoInverter)||x.prezzoInverter<0||x.prezzoInverter>100000)return null;costi={strutturaModulo:x.strutturaModulo,inverterAggiuntivi:x.inverterAggiuntivi,prezzoInverter:x.prezzoInverter};}industriale={...(costi?{costi}:{}),versione:1,posa:c.posa as NonNullable<DisegnoCommercialeFv["industriale"]>["posa"],inclinazione:c.inclinazione,interfila:c.interfila};}
  if (raw.falde.length < 1 || raw.falde.length > 12 || raw.pannelli.length > (industriale?2000:500) || raw.ostacoli.length > 100) return null;
  const m = raw.modulo;
  if (!record(m) || !finito(m.corto) || !finito(m.lungo) || m.corto < 0.5 || m.corto > 1.6 || m.lungo < 0.8 || m.lungo > 3.2) return null;
  if (!finito(raw.distanzaBordo) || raw.distanzaBordo < 0 || raw.distanzaBordo > 2 || !finito(raw.spazioModuli) || raw.spazioModuli < 0.02 || raw.spazioModuli > 1) return null;
  const falde: FaldaFv[] = [];
  for (const f of raw.falde) {
    if (!record(f) || !idValido(f.id) || typeof f.nome !== "string" || f.nome.length > 80 || !Array.isArray(f.punti) || !poligonoValido(f.punti as PuntoFv[])) return null;
    if (falde.some(x => x.id === f.id)) return null;
    falde.push({ id: f.id, nome: f.nome, punti: f.punti.map(p => ({ x: p.x, y: p.y })), ...(finito(f.azimut) && f.azimut >= 0 && f.azimut < 360 ? { azimut: f.azimut } : {}), ...(finito(f.inclinazione) && f.inclinazione >= 0 && f.inclinazione <= 90 ? { inclinazione: f.inclinazione } : {}) });
  }
  const pannelli: ModuloPosatoFv[] = [];
  for (const p of raw.pannelli) {
    if (!record(p) || !idValido(p.id) || !idValido(p.faldaId) || !falde.some(f => f.id === p.faldaId) || !puntoValido(p) || typeof p.orizzontale !== "boolean" || pannelli.some(x => x.id === p.id)) return null;
    let supporto:ModuloPosatoFv["supporto"];
    if(p.supporto!==undefined){const q=p.supporto;if(!industriale||industriale.posa==="aderente"||!record(q)||!finito(q.inclinazione)||q.inclinazione!==industriale.inclinazione||!["x+","x-","y-"].includes(String(q.verso))||(industriale.posa==="sud")!==(q.verso==="y-")||!finito(q.gruppo)||!Number.isSafeInteger(q.gruppo)||q.gruppo<0||q.gruppo>2000)return null;supporto={inclinazione:q.inclinazione,verso:q.verso as NonNullable<ModuloPosatoFv["supporto"]>["verso"],gruppo:q.gruppo};}
    if(industriale&&industriale.posa!=="aderente"&&!supporto)return null;
    if (p.rotazione !== undefined && (!finito(p.rotazione) || Math.abs(p.rotazione) > 360 || (supporto && normalizzaRotazioneModulo(p.rotazione) !== 0))) return null;
    pannelli.push({ ...(supporto?{supporto}:{}), ...(p.rotazione !== undefined ? { rotazione: normalizzaRotazioneModulo(p.rotazione as number) } : {}), id: p.id, faldaId: p.faldaId, x: p.x, y: p.y, orizzontale: p.orizzontale });
  }
  const ostacoli: OstacoloFv[] = [];
  for (const o of raw.ostacoli) {
    if (!record(o) || !idValido(o.id) || !puntoValido(o) || !finito(o.w) || !finito(o.h) || o.w < 0.1 || o.h < 0.1 || o.w > (industriale?200:20) || o.h > (industriale?200:20) || ostacoli.some(x => x.id === o.id)) return null;
    if(o.tipo!==undefined&&!["lucernario","evacuatore","corridoio","impianto","camino","abbaino","antenna"].includes(String(o.tipo)))return null;
    ostacoli.push({ ...(o.tipo?{tipo:o.tipo as OstacoloFv["tipo"]}:{}),...(finito(o.altezza)&&o.altezza>0&&o.altezza<=30?{altezza:o.altezza}:{}),id: o.id, x: o.x, y: o.y, w: o.w, h: o.h });
  }
  let rilievo: DisegnoCommercialeFv["rilievo"];
  if (raw.rilievo !== undefined) {
    const r=raw.rilievo;
    if (!record(r) || r.versione!==1 || !idValido(r.id) || typeof r.nome!=="string" || !r.nome.trim() || r.nome.length>160) return null;
    rilievo={versione:1,id:r.id,nome:r.nome};
  }
  let schema3d:DisegnoCommercialeFv["schema3d"];
  if(raw.schema3d!==undefined){const a=raw.schema3d;if(!record(a)||!finito(a.altezza)||a.altezza<2||a.altezza>150||!finito(a.pendenza)||a.pendenza<0||a.pendenza>75)return null;if(a.invertita!==undefined && typeof a.invertita!=="boolean")return null;schema3d={altezza:a.altezza,pendenza:a.pendenza,...(a.invertita===true?{invertita:true}:{}),...(a.copertura==="tegole"||a.copertura==="antracite"||a.copertura==="lamiera"?{copertura:a.copertura}:{})};}
  const mappa=raw.mappa===undefined?undefined:leggiMappaFv(raw.mappa);
  if(raw.mappa!==undefined&&(!mappa||mappa.falde.length!==falde.length||mappa.falde.some(f=>!falde.some(q=>q.id===f.id))))return null;
  let vistePdf: DisegnoCommercialeFv["vistePdf"];
  if (raw.vistePdf !== undefined) {
    const v = raw.vistePdf;
    if (!record(v) || typeof v.satellite !== "boolean" || typeof v.pianta !== "boolean" || typeof v.treD !== "boolean") return null;
    vistePdf = { satellite: v.satellite, pianta: v.pianta, treD: v.treD };
  }
  const confermaMisure = leggiConfermaMisure(raw.confermaMisure);
  // Dati facoltativi: una riga rovinata si salta, il disegno resta buono.
  const vicini: VicinoFv[] = [];
  if (Array.isArray(raw.vicini)) for (const v of raw.vicini.slice(0, 20)) {
    if (!record(v) || !idValido(v.id) || (v.tipo !== "albero" && v.tipo !== "edificio") || vicini.some(q => q.id === v.id) ||
      !finito(v.azimut) || v.azimut < 0 || v.azimut >= 360 || !finito(v.distanza) || v.distanza < 0 || v.distanza > 200 ||
      !finito(v.altezza) || v.altezza <= 0 || v.altezza > 150 || !finito(v.larghezza) || v.larghezza <= 0 || v.larghezza > 200) continue;
    vicini.push({ id: v.id, tipo: v.tipo, azimut: v.azimut, distanza: v.distanza, altezza: v.altezza, larghezza: v.larghezza });
  }
  const soleFalde = leggiSoleFalde(raw), elettrico = leggiElettrico(raw.elettrico), nomiRighe = leggiNomiRighe(raw.nomiRighe);
  return { modalita: "disegno_commerciale", versione: 1, falde, pannelli, ostacoli, ...(industriale?{industriale}:{}),...(rilievo ? {rilievo} : {}),...(schema3d?{schema3d}:{}),...(mappa?{mappa}:{}),...(vistePdf?{vistePdf}:{}),...(confermaMisure?{confermaMisure}:{}),...(vicini.length?{vicini}:{}),...(elettrico?{elettrico}:{}),...(nomiRighe?{nomiRighe}:{}),...(soleFalde?{soleFalde}:{}),...(raw.ombre==="calcolata"||raw.ombre==="manuale"?{ombre:raw.ombre}:{}),
    modulo: { corto: m.corto, lungo: m.lungo, stimato: m.stimato !== false }, distanzaBordo: raw.distanzaBordo, spazioModuli: raw.spazioModuli };
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/**
 * Mappe e rilievi misurano la falda con la y che sale verso il colmo o il nord; sul foglio la y
 * scende. Senza capovolgerla la pianta sarebbe allo specchio: gli ostacoli finirebbero sul lato opposto.
 */
export const piantaCapovolta = (piano: Pick<DisegnoCommercialeFv, "mappa" | "rilievo">) => !!(piano.mappa || piano.rilievo);
/** Tiene dritta una scritta alla quota `y` dentro la pianta capovolta. */
export const scrittaDritta = (capovolta: boolean, y: number) => capovolta ? `matrix(1 0 0 -1 0 ${2 * y})` : undefined;
export function svgDisegnoCommerciale(piano: DisegnoCommercialeFv) {
  const su = piantaCapovolta(piano);
  const b = limitiDisegno(piano), bad = new Set(pannelliDaRivedere(piano));
  const quotaNome = (f: FaldaFv) => su ? Math.max(...f.punti.map(p=>p.y)) - .22 : Math.min(...f.punti.map(p=>p.y)) + .22;
  const falde = piano.falde.map((f, i) => '<polygon points="' + f.punti.map(p => p.x + "," + p.y).join(" ") + '" fill="' + (i % 2 ? "#E4EAF0" : "#F1F5F9") + '" stroke="#8494A7" stroke-width=".05"/><text x="' + (f.punti.reduce((n,p)=>n+p.x,0)/f.punti.length) + '" y="' + quotaNome(f) + '"' + (su ? ' transform="' + scrittaDritta(true, quotaNome(f)) + '"' : '') + ' text-anchor="middle" font-size=".2" fill="#64748B">' + esc(f.nome) + '</text>').join("");
  const ostacoli = piano.ostacoli.map(o => '<rect x="' + o.x + '" y="' + o.y + '" width="' + o.w + '" height="' + o.h + '" fill="#EABF93" stroke="#A16207" stroke-width=".04"/>').join("");
  const moduli = piano.pannelli.map(p => {
    const r = ingombroModulo(p, piano.modulo);
    return '<g transform="rotate(' + (p.rotazione ?? 0) + ' ' + (r.x + r.w / 2) + ' ' + (r.y + r.h / 2) + ')"><rect x="' + r.x + '" y="' + r.y + '" width="' + r.w + '" height="' + r.h + '" rx=".035" fill="' + (bad.has(p.id) ? "#DC2626" : "#182126") + '" stroke="#566168" stroke-width=".025"/><path d="M' + (r.x+r.w/2) + ' ' + r.y + 'v' + r.h + ' M' + r.x + ' ' + (r.y+r.h/3) + 'h' + r.w + ' M' + r.x + ' ' + (r.y+2*r.h/3) + 'h' + r.w + '" stroke="#6f7a7e" stroke-opacity=".35" stroke-width=".009"/></g>';
  }).join("");
  const c=piano.industriale;
  const legenda=c?'<text x="'+b.x+'" y="'+(b.y+b.h+.7)+'" font-size=".4" fill="#475569">Pianta · '+(c.posa==="aderente"?'posa aderente':c.posa==="sud"?'file sud':'coppie est–ovest')+' · supporti '+(c.posa==="aderente"?0:c.inclinazione)+'° · spazio libero '+c.interfila+' m</text>':'';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + (b.x-1) + ' ' + (b.y-1) + ' ' + (b.w+2) + ' ' + (b.h+2) + '" role="img" aria-label="Disposizione proposta dei pannelli sul tetto" style="width:100%;height:auto;background:#FAFCFE">' + (su ? '<g transform="matrix(1 0 0 -1 0 ' + (2*b.y+b.h) + ')">' : '') + falde + ostacoli + moduli + (su ? '</g>' : '') + legenda + '</svg>';
}

/** Proposta esplicita, senza spostare moduli tra falde o cambiare orientamento. */
export function compattaPosaFv(piano: DisegnoCommercialeFv): DisegnoCommercialeFv | null {
  const pannelli = piano.pannelli;
  const primo = pannelli[0];
  if (!primo || piano.industriale || pannelli.length > 500 || pannelli.some(p =>
    p.supporto || p.rotazione || p.faldaId !== primo.faldaId || p.orizzontale !== primo.orizzontale)) return null;
  const falda = piano.falde.find(f => f.id === primo.faldaId);
  if (!falda) return null;
  const b = limitiDisegno({falde:[falda]});
  const {w,h} = dimensioniModulo(primo, piano.modulo);
  const dx = Math.ceil((w+piano.spazioModuli)*100)/100;
  const dy = Math.ceil((h+piano.spazioModuli)*100)/100;
  const n = pannelli.length;
  const griglie = Array.from({length:n}, (_,i) => {
    const colonne=i+1, righe=Math.ceil(n/colonne);
    const larghezza=w+(colonne-1)*dx, altezza=h+(righe-1)*dy;
    return {colonne, larghezza, altezza, punteggio: colonne*righe-n + Math.abs(Math.log(larghezza/altezza))};
  }).filter(g=>g.larghezza<=b.w-2*piano.distanzaBordo && g.altezza<=b.h-2*piano.distanzaBordo)
    .sort((a,b)=>a.punteggio-b.punteggio);
  for (const g of griglie.slice(0,12)) {
    const prova = {...piano,pannelli:pannelli.map((p,i)=>({...p,
      x:arrotondaMetro(b.x+(b.w-g.larghezza)/2+(i%g.colonne)*dx),
      y:arrotondaMetro(b.y+(b.h-g.altezza)/2+Math.floor(i/g.colonne)*dy),
    }))};
    if (prova.pannelli.every(p=>posizioneModuloValida(prova,p))) return prova;
  }
  return null;
}
