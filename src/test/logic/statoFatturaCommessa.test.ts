import { describe, expect, it } from 'vitest';
import { statoFattura } from '@/lib/orders/statoFatturaCommessa';
import type { FatturaCommessa } from '@/lib/orders/fattureCommessa';

const doc = (c: Partial<FatturaCommessa> = {}): FatturaCommessa => ({ id: 'f', numero: '1', data_emissione: '2026-12-01', tipo: 'fattura', stato: 'emessa', totale_documento: 100, totale_da_pagare: 100, importo_associato: null, ...c });

describe('stato della fattura di una riga', () => {
  it('senza fattura, collegata ma non letta, bozza', () => {
    expect(statoFattura(null).etichetta).toBe('Senza fattura');
    expect(statoFattura(null, { stato: 'pagata' }).etichetta).toBe('Emessa');
    expect(statoFattura(null, { stato: 'bozza' }).etichetta).toBe('Bozza');
    expect(statoFattura(doc({ stato: 'bozza' }))).toMatchObject({ etichetta: 'Bozza', tono: 'ambra' });
  });

  it('«Da inviare SDI» solo se si è letto l\'invio: senza, non lo inventa', () => {
    expect(statoFattura(doc()).etichetta).toBe('Emessa');
    expect(statoFattura(doc({ trasmissione_letta: true }))).toMatchObject({ etichetta: 'Da inviare SDI', tono: 'ambra' });
    expect(statoFattura(doc({ trasmissione_letta: true, sdi_id_trasmissione: 'ABC' }))).toMatchObject({ etichetta: 'In elaborazione', tono: 'blu' });
    expect(statoFattura(doc({ trasmissione_letta: true, trasmissione: 'manuale' })).etichetta).toBe('XML da caricare');
  });

  it('l\'incasso non copre lo SDI: una pagata e mai inviata resta da inviare', () => {
    expect(statoFattura(doc({ stato: 'pagata', trasmissione_letta: true })).etichetta).toBe('Da inviare SDI');
    expect(statoFattura(doc({ stato: 'pagata', sdi_stato: 'RC' }))).toMatchObject({ etichetta: 'Inviata', tono: 'verde' });
    expect(statoFattura(doc({ sdi_stato: 'NS' }))).toMatchObject({ etichetta: 'Scartata dallo SDI', tono: 'rosso', ordine: 0 });
  });

  it('annullate, stornate, importate e altri documenti', () => {
    expect(statoFattura(doc({ stato: 'annullata', sdi_stato: 'NS' })).etichetta).toBe('Annullata');
    expect(statoFattura(doc({ stato: 'stornata' })).etichetta).toBe('Stornata');
    expect(statoFattura(doc({ origine: 'importata', trasmissione_letta: true })).etichetta).toBe('Emessa');
    expect(statoFattura(doc({ tipo: 'ddt', trasmissione_letta: true })).etichetta).toBe('Emessa');
  });
});
