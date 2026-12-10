import { describe, expect, it } from 'vitest';
import { creaInterventoEdilizio, misuraTrattoIntervento } from '../../../shared/planimetrie/interventiEdilizi';
import { meshInterventiEdilizi } from '@/lib/planimetrie/tred/interventi3d';
import type { StatoPianta } from '../../../shared/planimetrie/modello';
const pianta: StatoPianta = { muri: [], aperture: [], locali: [], elementi: [], quote: [], testi: [] };
function rete(verticale = false) {
  const i = creaInterventoEdilizio('reti_esterne', 'rete');
  i.nodi = [{ id: 'a', nome: 'Inizio', posizione: { x: 0, y: 0 }, ruolo: 'inizio', origine: 'da_documento', fonte: 'Progetto di prova' },
    { id: 'b', nome: 'Fine', posizione: { x: verticale ? 0 : 300, y: 0 }, ruolo: 'fine', origine: 'da_documento', fonte: 'Progetto di prova' }];
  i.tratti = [{ id: 't', daId: 'a', aId: 'b', vertici: verticale ? [] : [{ x: 100, y: 0 }], origine: 'da_documento', fonte: 'Profilo rettilineo di prova', quotaInizioCm: 0, quotaFineCm: 400 }];
  return i;
}
describe('reti specialistiche: quote coerenti tra misura e scena', () => {
  it('il percorso 3-4-5 ha lunghezza fisica cinque metri e sale realmente di quattro metri in 3D', () => {
    const i = rete(), m = misuraTrattoIntervento(i, i.tratti[0]);
    expect(m.lunghezzaM).toBeCloseTo(5, 8);
    const scena = meshInterventiEdilizi([i], pianta);
    expect(scena.mesh).toHaveLength(1);
    const y = scena.mesh[0].posizioni.filter((_, n) => n % 3 === 1);
    expect(Math.max(...y) - Math.min(...y)).toBeGreaterThan(3.99);
    expect(scena.mesh[0].posizioni.every(Number.isFinite)).toBe(true);
  });
  it('un montante verticale mantiene lunghezza e geometria senza inventare uno spostamento in pianta', () => {
    const i = rete(true);
    expect(misuraTrattoIntervento(i, i.tratti[0]).lunghezzaM).toBeCloseTo(4, 8);
    const scena = meshInterventiEdilizi([i], pianta);
    expect(scena.mesh).toHaveLength(1);
    expect(scena.mesh[0].posizioni.every(Number.isFinite)).toBe(true);
    const y = scena.mesh[0].posizioni.filter((_, n) => n % 3 === 1);
    expect(Math.max(...y) - Math.min(...y)).toBeCloseTo(4, 2);
  });
  it('una quota finale ignota lascia il tratto in pianta e avvisa, senza appiattirlo alla quota iniziale', () => {
    const i = rete(); delete i.tratti[0].quotaFineCm;
    const scena = meshInterventiEdilizi([i], pianta);
    expect(scena.mesh).toHaveLength(0);
    expect(scena.avvisi.some(a => a.includes('quota mancante'))).toBe(true);
    expect(misuraTrattoIntervento(i, i.tratti[0]).indicativa).toBe(true);
  });
});
