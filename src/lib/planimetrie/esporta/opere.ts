import type { StatoPianta, Punto } from '../../../../shared/planimetrie/modello';
import { intervalliFacciaFinitura, misuraSuperficiFiniture, puntoSuFacciaFinitura } from '../../../../shared/planimetrie/superficiFiniture';
import { primitiveInterventiEdilizi, type InterventoEdilizio } from '../../../../shared/planimetrie/interventiEdilizi';
import type { Primitiva } from './scena';
const giu = (p: Punto) => ({ x: p.x, y: -p.y });

/** Geometrie vettoriali condivise dalle esportazioni native PDF, SVG e DXF. */
export function primitiveOpere(stato: StatoPianta, interventi: InterventoEdilizio[] = []): Primitiva[] {
  const primitive: Primitiva[] = [], superfici = stato.superficiFiniture ?? [];
  const misure = misuraSuperficiFiniture(superfici, stato);
  for (const [idx, s] of superfici.entries()) {
    if (s.tipo === 'parete') {
      const m = stato.muri.find(m => m.id === s.muroId);
      if (m) for(const [da,a] of intervalliFacciaFinitura(misure[idx].regioni)) primitive.push({ tipo: 'poligono', layer: 'TESTI', chiuso: false,
        punti: [puntoSuFacciaFinitura(m, s.faccia, da), puntoSuFacciaFinitura(m, s.faccia, a)].map(giu),
        tratto: { colore: s.colore ?? '#996c45', spessoreMm: .5 } });
    } else for (const r of misure[idx].regioni) primitive.push({ tipo: 'poligono', layer: 'PAVIMENTI', opera: true, chiuso: true, punti: r.map(giu),
      tratto: { colore: s.colore ?? '#996c45', spessoreMm: .18, ...(s.tipo === 'soffitto' ? { tratteggioMm: [2, 1] } : {}) } });
  }
  for (const p of primitiveInterventiEdilizi(interventi, stato)) {
    if (p.tipo === 'punto') for (const q of p.punti) primitive.push({ tipo: 'cerchio', layer: 'TESTI', centro: giu(q), raggio: 4, tratto: { colore: '#bc5c13', spessoreMm: .3 } });
    else primitive.push({ tipo: 'poligono', layer: 'TESTI', chiuso: p.tipo === 'area', punti: p.punti.map(giu), tratto: { colore: '#bc5c13', spessoreMm: .3, tratteggioMm: [2, 1] } });
  }
  return primitive;
}
