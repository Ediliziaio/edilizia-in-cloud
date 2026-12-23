import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { FattureCommessaCard } from '@/components/orders/FattureCommessaCard';
import type { FatturaCommessa } from '@/lib/orders/fattureCommessa';
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-1" }, user: { id: "utente-1" } }) }));

describe('Quote di fattura non verificabili', () => {
 it('mostra il documento da correggere senza presentare un totale intero duplicato', () => {
  const documento: FatturaCommessa={id:'f',numero:'FT-INCERTA',data_emissione:'2026-01-01',stato:'emessa',tipo:'fattura',totale_documento:1000,totale_da_pagare:1000,importo_pagato:300,importo_associato:null,quota_da_verificare:true};
  render(<MemoryRouter><FattureCommessaCard documents={[documento]} installments={[]} onRetry={vi.fn()} onDownload={vi.fn()}/></MemoryRouter>);
  expect(screen.getByRole('alert')).toHaveTextContent('quote');
  expect(screen.getByRole('link',{name:/FT-INCERTA/})).toBeInTheDocument();
  expect(screen.queryByLabelText('Riepilogo fatture della commessa')).toBeNull();
  const riga=screen.getByRole('link',{name:/FT-INCERTA/}).closest('tr')!;
  expect(within(riga).queryByText(/1\.000,00/)).toBeNull();
  expect(within(riga).getAllByText('Da verificare').length).toBeGreaterThan(0);
 });
 it('piano rate incerto: mantiene i documenti consultabili e nasconde saldi e azioni non affidabili', () => {
  const documento: FatturaCommessa={id:'f',numero:'FT-INCERTA',data_emissione:'2026-01-01',stato:'emessa',tipo:'fattura',totale_documento:1000,totale_da_pagare:1000,importo_pagato:300,importo_associato:null};
  render(<MemoryRouter><FattureCommessaCard documents={[documento]} installments={[]} pianoIncerto onRetry={vi.fn()} onDownload={vi.fn()} actions={<button>Crea fattura</button>}/></MemoryRouter>);
  expect(screen.getByRole('alert')).toHaveTextContent('Il piano rate è da verificare');
  expect(screen.getByRole('link',{name:/FT-INCERTA/})).toBeInTheDocument();
  expect(screen.queryByLabelText('Riepilogo fatture della commessa')).toBeNull();
  expect(screen.queryByRole('button',{name:'Crea fattura'})).toBeNull();
  expect(screen.queryByRole('group',{name:'Filtra fatture per stato'})).toBeNull();
  const riga=screen.getByRole('link',{name:/FT-INCERTA/}).closest('tr')!;
  expect(within(riga).queryByText(/300,00/)).toBeNull();
 });
 it('se la pagina avvisa già sopra il riquadro, qui l\'avviso non si ripete e i saldi restano nascosti', () => {
  const documento: FatturaCommessa={id:'f',numero:'FT-INCERTA',data_emissione:'2026-01-01',stato:'emessa',tipo:'fattura',totale_documento:1000,totale_da_pagare:1000,importo_pagato:300,importo_associato:null};
  render(<MemoryRouter><FattureCommessaCard documents={[documento]} installments={[]} pianoIncerto avvisoSopra onRetry={vi.fn()} onDownload={vi.fn()}/></MemoryRouter>);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByLabelText('Riepilogo fatture della commessa')).toBeNull();
  expect(screen.getByRole('link',{name:/FT-INCERTA/})).toBeInTheDocument();
 });
});
