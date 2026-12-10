import { superficieInMq } from "../../../shared/planimetrie/misureTavola";
import type { PlanText } from "../preventivi/planReading";
import { areaPoligono } from "../../../shared/planimetrie/geometria";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { zonaFotoValida, type ZonaFotoDocumento, type VerificaLettura } from "../../../shared/planimetrie/letturaTipi";

export interface SuperficieLegenda { nome: string; mq: number; unitaIncerta: boolean; scrittaImperiale?: string; zona?: ZonaFotoDocumento }

const chiave = (nome: string) => nome.toLocaleLowerCase("it").trim();
const nomiAmbienti = /^(?:appartamento|abitazione|alloggio|autorimessa|garage|box|portico|terrazzo|balcone|loggia|cantina|soggiorno|bagno|cucina|camera|studio|lavanderia|ripostiglio|disimpegno|ingresso|bedroom|bathroom|living|dining|kitchen|pantry|corridor|entrance|boiler room|porch)\b/i;

const nomiSuPiuRighe = ["boiler room", "living room", "dining room", "living room dining room"];

function etichettaSopra(area: PlanText, parole: readonly PlanText[]) {
  let sotto = area, nome = "", bbox = area.bbox;
  let trovata: { nome: string; bbox: PlanText["bbox"] } | undefined;
  for (let i = 0; i < 4; i++) {
    const [x, y, w, h] = sotto.bbox;
    const candidati = parole.filter(r => {
      const [nx, ny, nw, nh] = r.bbox;
      const gap = y - ny - nh;
      if (ny >= y || gap < -h * .2 || gap > Math.min(.018, Math.max(h, nh) * 1.2)) return false;
      const overlap = Math.min(x + w, nx + nw) - Math.max(x, nx);
      if (overlap < .65 * Math.min(w, nw)) return false;
      const candidato = (r.text.trim() + " " + nome).trim().toLowerCase();
      return (!nome && nomiAmbienti.test(candidato)) ||
        nomiSuPiuRighe.some(n => n === candidato || n.endsWith(" " + candidato));
    });
    if (candidati.length !== 1) break;
    sotto = candidati[0];
    nome = (sotto.text.trim() + " " + nome).trim();
    const [nx, ny, nw] = sotto.bbox;
    const sx = Math.min(nx, bbox[0]);
    bbox = [sx, ny, Math.max(nx + nw, bbox[0] + bbox[2]) - sx, area.bbox[1] + area.bbox[3] - ny];
    if ((!i && nomiAmbienti.test(nome)) || nomiSuPiuRighe.includes(nome.toLowerCase())) trovata = { nome, bbox };
  }
  return trovata;
}

export function leggiSuperficiLegenda(righe: readonly PlanText[]): SuperficieLegenda[] {
  const affidabili = righe.filter(r => r.confidence >= 0.75);
  const parole = affidabili.filter(r => /^[\p{L}][\p{L} ’'-]*(?:\s+\d{1,2})?$/u.test(r.text.trim()));
  const aree = affidabili.flatMap(r => {
    let testo = r.text.trim();
    let bbox = r.bbox;
    // Nei disegni con etichette su due righe l’area è subito sotto al nome.
    // Una sola etichetta deve sovrapporsi alla scritta lungo l’asse orizzontale.
    if (/^\d+(?:[.,]\d+)?\s*(?:m²|m2|mq|sf|sq\.?\s*ft|ft²|ft2)\.?$/i.test(testo)) {
      const etichetta = etichettaSopra(r, parole);
      if (!etichetta) return [];
      testo = etichetta.nome + " " + testo;
      bbox = etichetta.bbox;
    }
    const letta = /^([\p{L}][\p{L}\d ’'-]{1,45}?)\s*[:=]?\s+(\d{1,5}(?:[.,]\d{1,2})?)\s*(m²|m2|mq|mg|sf|sq\.?\s*ft|ft²|ft2)\.?$/iu.exec(testo);
    if (!letta || !nomiAmbienti.test(letta[1])) return [];
    const unitaIncerta = /^mg$/i.test(letta[3]);
    const mq = superficieInMq(letta[2] + (unitaIncerta ? "mq" : letta[3]));
    if (mq === null || mq <= 0) return [];
    const scrittaImperiale = /^(sf|sq|ft)/i.test(letta[3]) ? letta[2] + " " + letta[3] : undefined;
    return [{ nome: letta[1].trim(), mq, unitaIncerta, scrittaImperiale, bbox }];
  });
  // Vision confonde spesso la q con una g. Considera "mg" solo tra righe
  // di una stessa legenda di ambienti, conservando il dubbio sull'unità.
  return aree.filter(a => !a.unitaIncerta || aree.some(b => chiave(b.nome) !== chiave(a.nome)
    && Math.abs(b.bbox[0] - a.bbox[0]) < 0.025 && Math.abs(b.bbox[1] - a.bbox[1]) < 0.07))
    .slice(0, 40).map(({ nome, mq, unitaIncerta, scrittaImperiale, bbox: [x, y, larghezza, altezza] }) => {
      const zona = { x, y, larghezza, altezza };
      return { nome, mq, unitaIncerta, ...(scrittaImperiale ? { scrittaImperiale } : {}), ...(zonaFotoValida(zona) ? { zona } : {}) };
    });
}

/** Conserva la legenda come riscontro del rilievo, senza riscalare i contorni.
 * Più locali con lo stesso nome e totali di alloggio richiedono una scelta umana. */
export function confrontaSuperficiLegenda(pianta: Planimetria, aree: readonly SuperficieLegenda[]): Planimetria {
  if (!aree.length || !pianta.letturaDocumento) return pianta;
  const locali = pianta.livelli.flatMap(l => l.fatto.locali.map(c => ({ c, livelloId: l.id })));
  const superficiScritteMq = { ...pianta.letturaDocumento.superficiScritteMq };
  const verifiche = [...(pianta.letturaDocumento.verifiche ?? [])];
  for (const [i, a] of aree.entries()) {
    const id = `legenda-area-${i + 1}`;
    const candidati = locali.filter(({ c }) => chiave(c.nome) === chiave(a.nome));
    const univoco = candidati.length === 1 && aree.filter(b => chiave(b.nome) === chiave(a.nome)).length === 1;
    const aggregato = /^(appartamento|alloggio|abitazione)\b/i.test(a.nome);
    const valore = a.mq.toLocaleString("it-IT", { maximumFractionDigits: 2 });
    if (univoco && !aggregato && !a.unitaIncerta) {
      const localeId = candidati[0].c.id;
      if (!(localeId in superficiScritteMq) || Math.abs(superficiScritteMq[localeId] - a.mq) <= .005) {
        superficiScritteMq[localeId] ??= a.mq;
        if (Math.abs(areaPoligono(candidati[0].c.contorno) / 10000 - a.mq) <= Math.max(.1, a.mq * .05)) continue;
      }
    }
    const unita = a.unitaIncerta ? " (unità di superficie da confermare sul foglio)" : " m²";
    const scritta = a.scrittaImperiale ? ` (sulla tavola ${a.scrittaImperiale})` : "";
    const verifica: VerificaLettura = { id, tipo: "nota", superficieLegenda: { mq: a.mq, unitaIncerta: a.unitaIncerta }, ...(a.zona ? { zoneFoto: [a.zona] } : {}), descrizione: `Legenda: ${a.nome}, ${valore}${unita}${scritta}. ` + (aggregato
      ? "Verifica quali locali comprende e se la superficie indicata è netta o lorda."
      : univoco ? "Confronta il valore con il contorno del locale." : "Individua sul disegno il perimetro a cui si riferisce.") };
    if (univoco && !aggregato) verifica.riferimento = { livelloId: candidati[0].livelloId, tipo: "locale", oggettoId: candidati[0].c.id, campo: "contorno" };
    if (!verifiche.some(v => v.id === id) && verifiche.length < 500) verifiche.push(verifica);
  }
  return { ...pianta, letturaDocumento: { ...pianta.letturaDocumento, verifiche, superficiScritteMq } };
}
