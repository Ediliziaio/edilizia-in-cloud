import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FinancialSummaryReadOnly } from '@/components/orders/FinancialSummary';
import { FattureIncassiElenco } from '@/components/orders/FattureIncassiElenco';
import type { Installment } from '@/lib/orderUtils';
import type { FatturaCommessa } from '@/lib/orders/fattureCommessa';
import { rigaIncasso } from '@/lib/orders/rigaIncasso';

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ effectiveCompany: { id: 'c1' }, user: { id: 'u1' } }) }));
vi.mock('@/components/orders/RegistraIncassoPrimaNota', () => ({ RegistraIncassoPrimaNota: (): null => null, useIncassiRegistrati: () => ({ data: {} }) }));

const fattura = (c: Partial<FatturaCommessa> = {}): FatturaCommessa => ({ id: 'f1', numero: 'FT-1', data_emissione: '2026-03-10', tipo: 'fattura', stato: 'pagata', totale_documento: 300, totale_da_pagare: 300, importo_pagato: 300, importo_associato: null, ...c });
const rata = (c: Partial<Installment> = {}): Installment => ({ id: 'r1', position: 0, label: 'Acconto', type: 'deposit', amount: 300, is_paid: true, paid_date: '2026-03-20', documento_fiscale_id: 'f1', fattura: { id: 'f1', numero: 'FT-1', stato: 'pagata', importo_pagato: 300 }, ...c });

const mostra = (rates: Installment[], documents: FatturaCommessa[], onCreaFattura?: (r: Installment) => void) => render(<MemoryRouter>
  <FinancialSummaryReadOnly totalAmount={1000} vatRate={0} paymentType="standard" installments={rates} onInstallmentPaidToggle={vi.fn()}
    elencoUnificato={(piano) => <FattureIncassiElenco vistaIniziale="tabella" piano={piano} documents={documents} onRetry={() => {}} onDownload={() => {}} onCreaFattura={onCreaFattura} />} />
</MemoryRouter>);

afterEach(cleanup);

describe('Fatture e incassi in colonna', () => {
  it('un certificato con fattura importata compare una volta e rimanda gli incassi al documento', () => {
    mostra([rata({ invoice_id: 'f1', documento_fiscale_id: null, fattura: null })],
      [fattura({ origine: 'importata', stato: 'parzialmente_pagata', importo_pagato: 120 })]);
    const tabella = screen.getByRole('table', { name: 'Rate e fatture del cliente' });
    const righe = within(tabella).getAllByRole('row').slice(1);
    expect(righe).toHaveLength(1);
    expect(righe[0]).toHaveTextContent('120,00');
    expect(righe[0]).toHaveTextContent('180,00');
    fireEvent.click(within(righe[0]).getByRole('button', { name: 'Gestisci' }));
    const finestra = screen.getByRole('dialog');
    expect(within(finestra).queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(within(finestra).getByRole('link', { name: 'Registra incasso' })).toHaveAttribute('href', '/azienda/documenti/importata/f1');
  });

  it('data della fattura per prima, poi stato, incassato e quanto resta; le più recenti in cima', () => {
    mostra([
      rata(),
      rata({ id: 'r2', position: 1, label: 'Secondo acconto', amount: 400, is_paid: false, paid_date: null, documento_fiscale_id: 'f2', fattura: { id: 'f2', numero: 'FT-2', stato: 'emessa', importo_pagato: 100 } }),
      rata({ id: 'r3', position: 2, label: 'Saldo', type: 'balance', amount: 300, is_paid: false, paid_date: null, expected_date: '2020-01-01', documento_fiscale_id: null, fattura: null }),
    ], [fattura(), fattura({ id: 'f2', numero: 'FT-2', data_emissione: '2026-05-02', stato: 'parzialmente_pagata', totale_documento: 400, totale_da_pagare: 400, importo_pagato: 100 })]);
    const tabella = screen.getByRole('table', { name: 'Rate e fatture del cliente' });
    const teste = within(tabella).getAllByRole('columnheader').map((th) => th.textContent);
    expect(teste.slice(0, 5)).toEqual(['Data fattura', 'Voce', 'N. fattura', 'Stato fattura', 'Incasso']);
    const tutte = within(tabella).getAllByRole('row').slice(1);
    // L'ultima è il totale delle righe mostrate: importo, incassato e quanto resta.
    const totale = tutte.pop()!;
    expect(totale).toHaveTextContent('Totale (3)');
    expect([...totale.querySelectorAll('td')].map((c) => c.textContent).filter(Boolean)).toEqual(['1.000,00\u00a0€', '400,00\u00a0€', '600,00\u00a0€']);
    const righe = tutte;
    expect(righe.map((r) => r.querySelector('td')?.textContent)).toEqual(['02/05/2026', '10/03/2026', '—']);
    expect(righe[0]).toHaveTextContent('Incassata in parte');
    expect(righe[0]).toHaveTextContent('100,00');
    expect(righe[0]).toHaveTextContent('300,00');
    expect(righe[2]).toHaveTextContent('Saldo');
    expect(righe[2]).toHaveTextContent('Scaduta');
  });

  it('lo stato della fattura è una colonna sua, diversa dall\'incasso', () => {
    mostra([
      rata({ is_paid: false, paid_date: null, amount: 300, fattura: { id: 'f1', numero: 'FT-1', stato: 'emessa', importo_pagato: 0 } }),
      rata({ id: 'r2', position: 1, label: 'Saldo', type: 'balance', amount: 700, is_paid: false, paid_date: null, documento_fiscale_id: null, fattura: null }),
    ], [fattura({ stato: 'emessa', importo_pagato: 0, sdi_stato: 'NS' }), fattura({ id: 'f9', numero: 'FT-9', data_emissione: '2026-06-01', stato: 'bozza', importo_pagato: 0 })]);
    const righe = within(screen.getByRole('table', { name: 'Rate e fatture del cliente' })).getAllByRole('row').slice(1);
    const riga = (testo: string) => righe.find((r) => r.textContent?.includes(testo))!;
    expect(riga('Acconto')).toHaveTextContent('Scartata dallo SDI');
    expect(riga('FT-9')).toHaveTextContent('Bozza');
    // Una bozza non ha un incasso: lo stato non si ripete nella colonna accanto.
    expect(within(riga('FT-9')).getAllByText('Bozza')).toHaveLength(1);
    expect(riga('Saldo')).toHaveTextContent('Senza fattura');
    expect(riga('Saldo')).toHaveTextContent('Da incassare');
  });

  it('«Crea fattura» sta solo sulla rata senza fattura e parte da quella', () => {
    const crea = vi.fn();
    mostra([rata(), rata({ id: 'r2', position: 1, label: 'Saldo', type: 'balance', amount: 700, is_paid: false, paid_date: null, documento_fiscale_id: null, fattura: null }),
      rata({ id: 'r3', position: 2, label: 'Vecchia', amount: 50, documento_fiscale_id: null, invoice_id: 'non-letta', fattura: null })], [fattura()], crea);
    const pulsanti = screen.getAllByRole('button', { name: 'Crea fattura' });
    expect(pulsanti).toHaveLength(1);
    fireEvent.click(pulsanti[0]);
    expect(crea).toHaveBeenCalledWith(expect.objectContaining({ id: 'r2' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('senza il permesso, o con la fatturazione spenta, la rata resta col trattino', () => {
    mostra([rata({ documento_fiscale_id: null, fattura: null })], []);
    expect(screen.queryByRole('button', { name: 'Crea fattura' })).not.toBeInTheDocument();
  });

  it('cliccando la testa si ordina, e la riga apre la scheda con i suoi comandi', () => {
    mostra([rata(), rata({ id: 'r2', position: 1, label: 'Saldo', type: 'balance', amount: 700, is_paid: false, paid_date: null, documento_fiscale_id: null, fattura: null })], [fattura()]);
    const tabella = screen.getByRole('table', { name: 'Rate e fatture del cliente' });
    fireEvent.click(within(tabella).getByRole('button', { name: /Da incassare/ }));
    let righe = within(tabella).getAllByRole('row').slice(1);
    expect(righe[0]).toHaveTextContent('Acconto');
    fireEvent.click(within(tabella).getByRole('button', { name: /Da incassare/ }));
    righe = within(tabella).getAllByRole('row').slice(1);
    expect(righe[0]).toHaveTextContent('Saldo');
    fireEvent.click(within(righe[0]).getByRole('button', { name: 'Gestisci' }));
    const finestra = screen.getByRole('dialog');
    expect(within(finestra).getByRole('radiogroup', { name: /Stato incasso Saldo/ })).toBeInTheDocument();
  });

  it('una fattura più piccola della sua rata vale per quello che è: il totale è il fatturato, non la rata intera', () => {
    const doc = (id: string, totale: number, pagato = 0) => fattura({ id, numero: id, stato: pagato ? 'parzialmente_pagata' : 'emessa', totale_documento: totale, totale_da_pagare: totale, importo_pagato: pagato });
    mostra([rata({ label: 'Saldo', type: 'balance', amount: 1464, is_paid: false, paid_date: null, fattura: { id: 'f1', numero: 'f1', stato: 'emessa', importo_pagato: 0 } })],
      [doc('f1', 400), doc('f2', 700), doc('f3', 500, 200)]);
    const righe = within(screen.getByRole('table', { name: 'Rate e fatture del cliente' })).getAllByRole('row').slice(1);
    const totale = righe.pop()!;
    expect([...totale.querySelectorAll('td')].map((c) => c.textContent).filter(Boolean)).toEqual(['1.600,00\u00a0€', '200,00\u00a0€', '1.400,00\u00a0€']);
    expect(righe.find((r) => r.textContent?.includes('Saldo'))).toHaveTextContent(/Rata di 1.000,00/);
  });

  it('una fattura senza rata: importo, incassato e residuo dalla fattura', () => {
    const r = rigaIncasso({ key: 'd', documento: fattura({ stato: 'parzialmente_pagata', importo_pagato: 120, scadenze_pagamento: [{ data_scadenza: '2026-04-30', importo: 300 }] as FatturaCommessa['scadenze_pagamento'] }) }, () => 0, '2026-12-07');
    expect(r).toMatchObject({ dataFattura: '2026-03-10', importo: 300, incassato: 120, residuo: 180, stato: 'parziale', scadenza: '2026-04-30' });
  });
});
