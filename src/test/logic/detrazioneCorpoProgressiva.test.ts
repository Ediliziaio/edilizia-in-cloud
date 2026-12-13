import { describe, expect, it } from 'vitest';
import { importoProgressivo, progressioneIniziale, riepilogoProgressivo } from '@/lib/preventivi/progressioneVoce';
import { bozzaVuota, calcolaVoce, leggiBozzaComputo, voceVuota, vociDaBozza } from '@/lib/computo/editorNativo';
import { calcMargineRiga, calcTotaliComputo } from '@/lib/preventivi/calcoliComputo';
import { calcolaTotaliPreventivo } from '@/hooks/usePreventivoCosti';
import { analisiVuota, analizzaPreventivo } from '@/lib/preventivi/analisiCosti';
import { economiaAnalisiComputo } from '@/lib/preventivi/analisiCostiEditor';
import { generaComputoPdf } from '@/lib/computo/esportaComputo';

const progressione = () => progressioneIniziale({ quantita: 1, vendita: 100, costo: 30, basePrezzo: 'corpo' });

describe('detrazione di un importo fisso a corpo', () => {
  it.each([null, 0, 1, 2])('non usa la quantità %s come moltiplicatore del prezzo fisso', quantita => {
    expect(importoProgressivo({ quantita, prezzo: 100, progressione: progressione() })).toBe(100);
  });
  it.each([-1, -2])('conserva il segno della quantità %s anche a corpo', quantita => {
    expect(importoProgressivo({ quantita, prezzo: 100, progressione: progressione() })).toBe(-100);
  });
  it('mantiene invariato il calcolo a misura', () => {
    expect(importoProgressivo({ quantita: 2, prezzo: 100, progressione: { ...progressione(), basePrezzo: 'misura' } })).toBe(200);
  });
  it.each(['1', ''])('la detrazione esplicita resta un credito con quantità dichiarata %s', quantita => {
    const voce = { ...voceVuota(), descrizione: 'Detrazione a corpo', unita: 'a corpo', corpo: true, detrazione: true, quantita, prezzo: '100', costo: '30', progressione_dati: progressione() };
    const bozza = leggiBozzaComputo(JSON.stringify({ ...bozzaVuota(), voci: [voce] }));
    const calcolo = calcolaVoce(bozza.voci[0]);
    expect(calcolo.importo).toBe(-100);
    expect(calcolo.quantita).toBe(quantita ? -1 : null);
    const economia = economiaAnalisiComputo(bozza);
    expect(economia.imponibile).toBe(-100);
    expect(analizzaPreventivo(analisiVuota(), economia.voci, economia.imponibile)).toMatchObject({ costo: -3000, margine: -7000 });
  });
  it('ricavi, costi e margine progressivi conservano lo stesso segno', () => {
    expect(riepilogoProgressivo([{ id: 'credito', quantita: -1, prezzo: 100, costoUnitario: 30, progressione: progressione() }])).toMatchObject({ subtotaleValorizzato: -100, costiConosciuti: -30, margineParziale: -70 });
    expect(riepilogoProgressivo([{ id: 'credito', quantita: null, detrazione: true, prezzo: 100, costoUnitario: 30, progressione: progressione() }])).toMatchObject({ subtotaleValorizzato: -100, costiConosciuti: -30, margineParziale: -70 });
  });
  it('stampa il credito a corpo con il segno meno nel PDF destinato al cliente', async () => {
    const credito = { ...voceVuota(), descrizione: 'Detrazione a corpo', unita: 'a corpo', corpo: true, detrazione: true, quantita: '1', prezzo: '100', costo: '37,77', progressione_dati: progressione() };
    const bozza = { ...bozzaVuota(), voci: [{ ...voceVuota(), descrizione: 'Lavoro principale', quantita: '1', prezzo: '1000' }, credito] };
    const doc = await generaComputoPdf(vociDaBozza(bozza), { titolo: 'Collaudo detrazione a corpo', impaginazione: 'editoriale' });
    const pdf = doc.output();
    expect(pdf).toContain('-100,00');
    expect(pdf).not.toContain('37,77');
  });
  it('mantiene coerenti anche i calcolatori degli editor verticali e classico', () => {
    const riga = { id: 'credito', capitolo_nome: 'Opere', quantita: -1, prezzo_unitario: 100, sconto_pct: 0, costo_materiali: 30, costo_manodopera: 0, progressione_dati: progressione() };
    expect(calcMargineRiga(riga).margineEur).toBe(-70);
    expect(calcTotaliComputo([riga], { sconto_pct: 0, iva_pct: 22 })).toMatchObject({ costoTot: -30, imponibile: -100, margineEur: -70 });
    expect(calcolaTotaliPreventivo([{ quantity: -1, unit_price: 100, prezzo_acquisto: 30, discount_percent: 0, vat_rate: 22, progressione_dati: progressione() }], 0)).toMatchObject({ subtotale: -100, costo_totale: -30 });
  });
});
