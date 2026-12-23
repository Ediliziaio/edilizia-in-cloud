/**
 * Dove sta il disegno sulla tela.
 *
 * Il foglio non deve saltare: quando compare una riga di comandi la tela si sposta e si accorcia, ma la pianta resta dove
 * l'occhio l'ha lasciata. Si reinquadra solo se nessuno l'ha mossa e non ci sta più, o se adesso può stare ben più grande.
 * Ciò che si è scelto non resta sotto il pannello dei dettagli: il disegno si sposta del minimo, e torna dov'era quando il
 * pannello si chiude.
 */
import type { LocaleVista, Pianta, Punto } from "./adattatore";
import { puntoSulMuro } from "./geometria";
import type { Camera, Selezione } from "./TelaPlanimetria";

export interface Riquadro { minX: number; minY: number; maxX: number; maxY: number }
export interface Tela { w: number; h: number }
/**
 * La tela, il suo posto nell'editor e i pixel coperti: a destra dal pannello dei dettagli (schermi medi), sopra dalla legenda
 * e sotto dai bottoni (schermi stretti, dove la pianta arriva fin lì).
 */
export interface PostoTela extends Tela { x: number; y: number; coperto: number; sopra?: number; sotto?: number }

/**
 * L'ultima inquadratura messa dall'editor: `base`, più lo `scarto` che tiene in vista l'oggetto scelto. Se la camera non è più
 * questa l'ha mossa chi disegna, e la si rispetta.
 */
export interface Inquadratura {
  base: Camera;
  scarto: Punto;
  /** Mostrava tutta la pianta. */
  adattata: boolean;
  /** La tela com'era l'ultima volta che lo scarto non serviva. */
  tela: Tela;
}

export const FERMO: Punto = { x: 0, y: 0 };
/** Oltre questo ingrandimento vale la pena reinquadrare da soli (per esempio a schermo intero). */
const GUADAGNO_MINIMO = 1.12;
/** Se per vederla tutta la pianta scende sotto questa parte della sua grandezza, conta di più l'oggetto scelto. */
const FRANCOBOLLO = 0.85;
/** Aria lasciata fra l'oggetto scoperto e il bordo libero, in pixel. */
const BORDO = 24;
/** Sotto questa larghezza è un telefono: il foglio è piccolo, e di ciò che si tocca serve vedere tutto. */
export const FOGLIO_STRETTO = 600;
/** Fin qui è una riga di comandi che va e viene; oltre è un pannello intero, che il disegno fermo si troverebbe sopra. */
const RIGA = 160;

export function riquadroDi(punti: readonly Punto[]): Riquadro | null {
  if (!punti.length) return null;
  const r = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of punti) {
    r.minX = Math.min(r.minX, p.x); r.maxX = Math.max(r.maxX, p.x);
    r.minY = Math.min(r.minY, p.y); r.maxY = Math.max(r.maxY, p.y);
  }
  return r;
}

/** La camera che mostra tutto il riquadro, col suo margine (in cm), al centro della tela. */
export function cameraAdattata(r: Riquadro, margine: number, tela: Tela): Camera {
  const minX = r.minX - margine, maxX = r.maxX + margine, minY = r.minY - margine, maxY = r.maxY + margine;
  const s = Math.max(0.05, Math.min(3, Math.min(tela.w / (maxX - minX), tela.h / (maxY - minY))));
  return { s, tx: (tela.w - (maxX - minX) * s) / 2 - minX * s, ty: (tela.h - (maxY - minY) * s) / 2 - minY * s };
}

/** La camera che mostra tutto il riquadro nella parte della tela che niente copre. */
export function cameraIntera(r: Riquadro, margine: number, posto: PostoTela): Camera {
  const sopra = posto.sopra ?? 0;
  const c = cameraAdattata(r, margine, { w: Math.max(200, posto.w - posto.coperto), h: Math.max(100, posto.h - sopra - (posto.sotto ?? 0)) });
  return { ...c, ty: c.ty + sopra };
}

export const cameraDi = ({ base, scarto }: Pick<Inquadratura, "base" | "scarto">): Camera =>
  ({ s: base.s, tx: base.tx + scarto.x, ty: base.ty + scarto.y });

export const stessaCamera = (a: Camera, b: Camera) => a.s === b.s && a.tx === b.tx && a.ty === b.ty;

const suTela = (r: Riquadro, c: Camera): Riquadro => ({
  minX: r.minX * c.s + c.tx, maxX: r.maxX * c.s + c.tx, minY: r.minY * c.s + c.ty, maxY: r.maxY * c.s + c.ty,
});

function siVedeTutto(r: Riquadro, c: Camera, tela: PostoTela): boolean {
  const b = suTela(r, c);
  return b.minX >= -1 && b.minY >= (tela.sopra ?? 0) - 1 && b.maxX <= tela.w + 1 && b.maxY <= tela.h - (tela.sotto ?? 0) + 1;
}

/** La parte dell'oggetto che si vede (in cm): chi ha ingrandito un angolo di una stanza grande guarda solo quello. */
function parteInVista(r: Riquadro, c: Camera, tela: Tela): Riquadro | null {
  const v = {
    minX: Math.max(r.minX, -c.tx / c.s), maxX: Math.min(r.maxX, (tela.w - c.tx) / c.s),
    minY: Math.max(r.minY, -c.ty / c.s), maxY: Math.min(r.maxY, (tela.h - c.ty) / c.s),
  };
  return v.minX <= v.maxX && v.minY <= v.maxY ? v : null;
}

/** L'oggetto, a questa scala, sta tutto nella parte libera della tela con la sua aria. */
const ciSta = (r: Riquadro, s: number, tela: PostoTela) =>
  (r.maxX - r.minX) * s <= tela.w - tela.coperto - 2 * BORDO && (r.maxY - r.minY) * s <= tela.h - 2 * BORDO;

/** Di quanto spostare su un asse perché il tratto `da`–`a` stia in `misura` pixel liberi; più lungo, ne resta l'inizio. */
function scartoAsse(da: number, a: number, misura: number): number {
  if (a > misura) return Math.min(0, Math.max(misura - BORDO - a, BORDO - da));
  if (da < 0) return Math.max(0, Math.min(BORDO - da, misura - BORDO - a));
  return 0;
}

const spostaAsse = (posto: number, misura: number) => Math.abs(posto) <= RIGA ? posto : misura / 2;

/** La stessa vista su una tela che si è spostata: ferma sullo schermo o, se si è aperto un pannello intero, col suo centro. */
const cameraDopoSpostamento = (c: Camera, prima: PostoTela, ora: PostoTela): Camera => ({
  s: c.s,
  tx: c.tx + spostaAsse(prima.x - ora.x, ora.w - prima.w),
  ty: c.ty + spostaAsse(prima.y - ora.y, ora.h - prima.h),
});

/** La camera più grande che fa stare un oggetto nella parte libera della tela, con la sua aria intorno. */
function cameraOggetto(r: Riquadro, tela: PostoTela): Camera {
  const w = tela.w - tela.coperto;
  const s = Math.min(3, Math.max(1, w - 2 * BORDO) / Math.max(1, r.maxX - r.minX), Math.max(1, tela.h - 2 * BORDO) / Math.max(1, r.maxY - r.minY));
  return { s, tx: w / 2 - (r.minX + r.maxX) / 2 * s, ty: tela.h / 2 - (r.minY + r.maxY) / 2 * s };
}

/** La tela è passata da `prima` a `ora`, o è cambiato l'oggetto scelto: dove mettere il disegno. */
export function sistemaInquadratura({ vista, ultima, prima, ora, intera, oggetto }: {
  /** La camera di adesso. */
  vista: Camera;
  ultima: Inquadratura | null;
  prima: PostoTela;
  ora: PostoTela;
  /** Tutto il disegno, e la camera che lo mostrerebbe nella parte libera della tela di adesso. */
  intera: { disegno: Riquadro; camera: Camera } | null;
  /** Ciò che è selezionato, in cm. */
  oggetto: Riquadro | null;
}): Inquadratura {
  const nostra = ultima && stessaCamera(cameraDi(ultima), vista) ? ultima : null;
  const adattata = !!nostra?.adattata;
  const parte = oggetto && parteInVista(oggetto, vista, prima);
  const inVista = parte && ora.w < FOGLIO_STRETTO && ciSta(oggetto!, vista.s, ora) ? oggetto : parte;
  const cambiata = ora.x !== prima.x || ora.y !== prima.y || ora.w !== prima.w || ora.h !== prima.h || ora.coperto !== prima.coperto;
  const cresciuta = ora.w > prima.w || ora.h > prima.h || ora.coperto < prima.coperto;

  let base = cameraDopoSpostamento(nostra?.base ?? vista, prima, ora);
  let scarto = nostra?.scarto ?? FERMO;
  const tela = nostra?.tela ?? { w: prima.w, h: prima.h };
  if (cambiata && adattata && intera && (!siVedeTutto(intera.disegno, base, ora) || intera.camera.s > base.s * GUADAGNO_MINIMO)) {
    // Sul telefono il pannello si apre sotto e prende metà foglio: tutta la pianta sarebbe un francobollo. Conta l'oggetto
    // toccato: se ci sta il disegno si sposta e basta, altrimenti si riduce solo finché ci sta.
    const soloAltezza = ora.x === prima.x && ora.w === prima.w && ora.coperto === prima.coperto;
    const sua = soloAltezza && inVista && intera.camera.s < base.s * FRANCOBOLLO ? cameraOggetto(oggetto!, ora) : null;
    if (!sua || sua.s < base.s) {
      base = sua && sua.s > intera.camera.s ? sua : intera.camera;
      scarto = FERMO;
    }
  }
  // Il pannello si è chiuso e la tela è tornata grande, o non c'è più niente da tenere in vista: il disegno torna dov'era.
  if (cresciuta && !ora.coperto && (!oggetto || ora.w >= tela.w && ora.h >= tela.h)) scarto = FERMO;
  if (inVista) {
    const b = suTela(inVista, cameraDi({ base, scarto }));
    const x = scartoAsse(b.minX, b.maxX, ora.w - ora.coperto), y = scartoAsse(b.minY, b.maxY, ora.h);
    if (x || y) scarto = { x: scarto.x + x, y: scarto.y + y };
  }
  return { base, scarto, adattata, tela: scarto.x || scarto.y ? tela : { w: ora.w, h: ora.h } };
}

const allarga = (r: Riquadro | null, cm: number): Riquadro | null =>
  r && { minX: r.minX - cm, maxX: r.maxX + cm, minY: r.minY - cm, maxY: r.maxY + cm };

/** L'ingombro di ciò che è selezionato, in cm. */
export function riquadroSelezione(sel: Selezione, pianta: Pianta, locali: readonly Pick<LocaleVista, "id" | "contorno">[]): Riquadro | null {
  switch (sel.tipo) {
    case "muro": {
      const m = pianta.muri.find(x => x.id === sel.id);
      return m ? allarga(riquadroDi([m.p1, m.p2]), m.spessore / 2) : null;
    }
    case "apertura": {
      const a = pianta.aperture.find(x => x.id === sel.id);
      const m = a && pianta.muri.find(x => x.id === a.muroId);
      return a && m ? allarga(riquadroDi([puntoSulMuro(m, a.posizione - a.larghezza / 2), puntoSulMuro(m, a.posizione + a.larghezza / 2)]), m.spessore / 2) : null;
    }
    case "locale": return riquadroDi(locali.find(l => l.id === sel.id)?.contorno ?? []);
    case "area": return riquadroDi(pianta.aree?.find(a => a.id === sel.id)?.contorno ?? []);
    case "elemento": {
      const e = pianta.elementi?.find(x => x.id === sel.id);
      return e ? allarga(riquadroDi([e.centro]), Math.max(e.larghezza, e.profondita) / 2) : null;
    }
    case "quota": {
      const q = pianta.quote?.find(x => x.id === sel.id);
      return q ? riquadroDi([q.p1, q.p2]) : null;
    }
    case "testo": {
      const t = pianta.testi?.find(x => x.id === sel.id);
      return t ? allarga(riquadroDi([t.posizione]), 30) : null;
    }
  }
}
