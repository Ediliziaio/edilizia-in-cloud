import { eAccessorioParete } from "../../../../shared/planimetrie/accessoriParete";
import { latoEsterno } from "../../../../shared/planimetrie/serramenti";
import { isolaAmbienteCliente } from "./ambienteVistaCliente";
import { modelloElemento } from "./elementi";
import { CostruttoreMesh } from "./costruttore";
import { costruisciScena, limitiDi, muroPresente } from "./scena";
import type { Mesh3D, MuroPer3D, PiantaPer3D, Punto2, Scena3D, Telecamera3D, V3, Vista3D } from "./tipi";

export interface OpzioniVistaCliente {
  tipo: "alto" | "spaccato";
  vista?: Vista3D;
  localeId?: string;
  /** Gradi rispetto allo spaccato iniziale da sud-est. */
  rotazione?: number;
  paretiBasse?: boolean;
  aspetto: number;
}

function pareteDavanti(m: MuroPer3D, locali: Punto2[][], muri: MuroPer3D[], dx: number, dz: number): boolean {
  const lunghezza = Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y);
  if (!lunghezza) return false;
  const n = { x: (m.a.y - m.b.y) / lunghezza, y: (m.b.x - m.a.x) / lunghezza };
  const centro = { x: (m.a.x + m.b.x) / 2, y: (m.a.y + m.b.y) / 2 };
  const lato = latoEsterno(centro, n, m.spessore, locali);
  const verso = dx * n.x + dz * n.y;
  if (lato) return verso * lato > .18;
  // Anche un import di soli muri ha un perimetro. Abbassa soltanto un lato
  // che lasci tutti gli altri muri dietro di sé, senza tagliare i tramezzi.
  if (Math.abs(verso) <= .18) return false;
  return muri.every(altro => [altro.a, altro.b].every(p =>
    Math.sign(verso) * ((p.x - centro.x) * n.x + (p.y - centro.y) * n.y) <= 1));
}

/** Un accessorio può essere vicino a due pareti in un angolo. Cerca il supporto
 * parallelo, anche tra le pareti intere, misurando la distanza dalla sua faccia. */
function pareteDiSupporto(e: PiantaPer3D["elementi"][number], muri: MuroPer3D[]): MuroPer3D | undefined {
  if (e.tipo !== "quadro" && e.tipo !== "specchio_parete" && e.tipo !== "tenda" && e.tipo !== "coprifilo" && e.tipo !== "rilevatore_co" && !eAccessorioParete(e.tipo)) return;
  const prof = e.profondita ?? modelloElemento(e.tipo).misure.p * 100;
  const rot = e.rotazione * Math.PI / 180;
  const soglia = e.tipo === "tenda" ? 15 : 5;
  let supporto: MuroPer3D | undefined, distanzaMinima = Infinity;
  for (const m of muri) {
    const dx = m.b.x - m.a.x, dy = m.b.y - m.a.y, lung = Math.hypot(dx, dy);
    if (!lung || Math.abs((Math.cos(rot) * dx + Math.sin(rot) * dy) / lung) < .96) continue;
    const x = e.centro.x - m.a.x, y = e.centro.y - m.a.y;
    const lungo = (x * dx + y * dy) / lung;
    if (lungo < 0 || lungo > lung) continue;
    const distanza = Math.abs((y * dx - x * dy) / lung);
    const distacco = Math.max(0, distanza - (m.spessore + prof) / 2);
    if (distacco <= soglia && distanza < distanzaMinima) {
      supporto = m;
      distanzaMinima = distanza;
    }
  }
  return supporto;
}

function inquadratura(scena: Scena3D, alto: boolean, azimut: number, aspetto: number): Telecamera3D {
  const { limiti } = scena;
  const [x, y, z] = limiti.min.map((v, i) => (v + limiti.max[i]) / 2);
  const [sx, , sz] = limiti.min.map((v, i) => limiti.max[i] - v);
  const guarda: V3 = [x, y, z];
  if (alto) {
    const campoVerticale = 1.08 * Math.max(.5, sz, sx / aspetto);
    return { posizione: [x, limiti.max[1] + 3, z], guarda, alto: [0, 0, -1], fov: 38, campoVerticale };
  }
  const elevazione = 48 * Math.PI / 180;
  const dx = Math.sin(azimut), dz = Math.cos(azimut);
  const c = Math.cos(elevazione), s = Math.sin(elevazione);
  const fov = 32, tangente = Math.tan(fov * Math.PI / 360);
  // Le quattro facce del frustum scorrono sui vertici reali (case a L,
  // terrazze, piani lunghi). La profondità contribuisce all'ingombro prospettico.
  const kY = tangente / 1.08, kX = kY * aspetto;
  let sxMin = Infinity, sxMax = -Infinity, suMin = Infinity, suMax = -Infinity;
  for (const mesh of scena.mesh) {
    if (mesh.id === "terreno") continue;
    const p = mesh.posizioni;
    for (let i = 0; i < p.length; i += 3) {
      const a = p[i] - x, b = p[i + 1] - y, d = p[i + 2] - z;
      const radiale = dx * a + dz * d, distanza = c * radiale + s * b;
      const destra = dz * a - dx * d, su = c * b - s * radiale;
      sxMin = Math.min(sxMin, destra - kX * distanza);
      sxMax = Math.max(sxMax, destra + kX * distanza);
      suMin = Math.min(suMin, su - kY * distanza);
      suMax = Math.max(suMax, su + kY * distanza);
    }
  }
  if (!Number.isFinite(sxMin)) return { posizione: [x + dx, y + 2, z + dz], guarda, fov };
  const spostaX = (sxMax + sxMin) / 2, spostaY = (suMax + suMin) / 2;
  const distanza = Math.max(2, (sxMax - sxMin) / (2 * kX), (suMax - suMin) / (2 * kY));
  const mira: V3 = [x + dz * spostaX - s * dx * spostaY, y + c * spostaY, z - dx * spostaX - s * dz * spostaY];
  return { posizione: [mira[0] + dx * c * distanza, mira[1] + s * distanza, mira[2] + dz * c * distanza], guarda: mira, fov };
}

/** La sagoma di un serramento mantiene davanzale, maniglia e traversi alle quote di progetto. */
function sottoTaglio(mesh: Mesh3D, quota: number): Mesh3D[] {
  let sotto = false, sopra = false;
  for (let i = 1; i < mesh.posizioni.length; i += 3) {
    if (mesh.posizioni[i] > quota) sopra = true;
    else sotto = true;
  }
  if (!sopra) return [mesh];
  if (!sotto) return [];
  const tagliata = new CostruttoreMesh();
  const punto = (i: number): V3 => [mesh.posizioni[3 * i], mesh.posizioni[3 * i + 1], mesh.posizioni[3 * i + 2]];
  for (let i = 0; i < mesh.indici.length; i += 3) {
    const indice = mesh.indici[i];
    const vertici = [punto(indice), punto(mesh.indici[i + 1]), punto(mesh.indici[i + 2])];
    const contorno: V3[] = [];
    for (let k = 0; k < 3; k++) {
      const a = vertici[k], b = vertici[(k + 1) % 3];
      if (a[1] <= quota) contorno.push(a);
      if ((a[1] < quota && b[1] > quota) || (a[1] > quota && b[1] < quota)) {
        const t = (quota - a[1]) / (b[1] - a[1]);
        contorno.push([a[0] + (b[0] - a[0]) * t, quota, a[2] + (b[2] - a[2]) * t]);
      }
    }
    tagliata.poligono(contorno, [mesh.normali[3 * indice], mesh.normali[3 * indice + 1], mesh.normali[3 * indice + 2]]);
  }
  return tagliata.vuoto() ? [] : [tagliata.mesh({ id: mesh.id, nome: mesh.nome, materiale: mesh.materiale, riferimento: mesh.riferimento, genere: mesh.genere, stratoEsploso: mesh.stratoEsploso })];
}

/** Taglio solo della rappresentazione; l'editor e il computo conservano quote, arredi e infissi originali. */
export function preparaVistaCliente(sorgente: PiantaPer3D, opzioni: OpzioniVistaCliente): { pianta: PiantaPer3D; scena: Scena3D; telecamera: Telecamera3D } {
  const locale = opzioni.localeId && sorgente.locali.find(l => l.id === opzioni.localeId && l.contorno.length >= 3);
  if (opzioni.localeId && !locale) throw new Error("L’ambiente selezionato non è disponibile su questo piano.");
  const pianta = locale ? isolaAmbienteCliente(sorgente, locale) : sorgente;
  const { vista = "progetto", rotazione = 0, paretiBasse = true } = opzioni;
  const alto = opzioni.tipo === "alto";
  const azimut = (30 + rotazione) * Math.PI / 180;
  const visibili = pianta.muri.filter(m => muroPresente(m.stato, vista));
  const locali = pianta.locali.filter(l => !l.aperto && !/balcon|terrazz|giardino|cortile/i.test(l.destinazione)).map(l => l.contorno);
  const tagli = new Map<string, number>();
  for (const m of visibili) {
    if (alto || (paretiBasse && pareteDavanti(m, locali, visibili, Math.sin(azimut), Math.cos(azimut)))) {
      const taglio = alto ? 130 : 72;
      if (m.altezza > taglio) tagli.set(m.id, taglio);
    }
  }
  const elementi = pianta.elementi.filter(e => !["solaio", "trave", "punto_luce"].includes(e.tipo));
  const piano: PiantaPer3D = { ...pianta, elementi };
  const opzioniScena = { vista, soffitto: false, zoccolo: false };
  const scena = costruisciScena(piano, opzioniScena);
  if (tagli.size) {
    const muri = visibili.map(m => tagli.has(m.id) ? { ...m, altezza: tagli.get(m.id)! } : m);
    const aperture = pianta.aperture.filter(a => a.davanzale < (tagli.get(a.muroId) ?? Infinity));
    // Rigenera solo gli involucri perché anche le facce orizzontali di sezione
    // seguano lo spessore e i vani. Gli arredi restano fissati alla geometria di progetto.
    const sezione = costruisciScena({ ...piano, muri, aperture, elementi: [], aree: [], tetto: undefined, terreno: undefined }, { ...opzioniScena, elementi: false, paretiSezionate: alto ? undefined : new Set(tagli.keys()) });
    const involucro = (m: Mesh3D) => (m.genere === "muro" && (tagli.has(m.riferimento) || m.id.startsWith("finitura:"))) || m.genere === "nodo" || m.genere === "vano" || m.genere === "tamponamento";
    const taglioPerRiferimento = new Map(tagli);
    for (const a of pianta.aperture) {
      const h = tagli.get(a.muroId);
      if (h !== undefined) taglioPerRiferimento.set(a.id, h);
    }
    for (const e of elementi) {
      const supporto = pareteDiSupporto(e, visibili);
      const h = supporto && tagli.get(supporto.id);
      if (h !== undefined) taglioPerRiferimento.set(e.id, h);
    }
    scena.mesh = [
      ...sezione.mesh.filter(involucro),
      ...scena.mesh.filter(m => !involucro(m)).flatMap(m => {
        const h = taglioPerRiferimento.get(m.riferimento);
        return h === undefined ? [m] : sottoTaglio(m, h / 100);
      }),
    ];
    scena.limiti = limitiDi(scena.mesh.filter(m => m.id !== "terreno"));
  }
  if (alto && vista !== "confronto" && scena.materiali.muro) {
    scena.materiali.muro = { ...scena.materiali.muro, colore: "#363837", finituraProgetto: true };
  }
  const aspetto = Number.isFinite(opzioni.aspetto) && opzioni.aspetto > 0 ? opzioni.aspetto : 1;
  return { pianta, scena, telecamera: inquadratura(scena, alto, azimut, aspetto) };
}

/** Inquadra insieme gli ingombri delle alternative, senza fondere i rispettivi materiali. */
export function cameraConfronto(scene: Scena3D[], tipo:"alto"|"spaccato", aspetto:number) {
  const mesh=scene.flatMap(s=>s.mesh.filter(m=>m.id!=="terreno"));
  if (!mesh.length || !(aspetto>0 && Number.isFinite(aspetto))) throw new Error("Nessuna geometria confrontabile.");
  return inquadratura({...scene[0],mesh,limiti:limitiDi(mesh)},tipo==="alto",Math.PI/6,aspetto);
}
