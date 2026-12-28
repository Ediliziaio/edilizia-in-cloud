import { expect,it,vi } from 'vitest';
import { getAmountCollected,getAmountDue,getGrossOrderAmount,getPendingPayments,type OrderWithDetails } from '@/lib/orderUtils';
import { leggiCreditiMisura,caricaImportiFinanziari } from '@/lib/orders/importiFinanziari';
import { orderEconomics } from '@/lib/orders/annualScope';
const rpc=vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc}}));
const base={id:'ordine',total_amount:1000,vat_rate:22,deposit_amount:0,deposit_paid:false,deposit_2_amount:0,balance_amount:1220,balance_paid:false} as OrderWithDetails;
it('separa il credito emesso dall’importo stimato, anche negli aggregati della lista',()=>{
  const row={...base,order_type:'appaltatore_lavoro',valorizzazione:'a_misura',crediti_misura:{fatturato:549,incassato:100,residuo:449,scaduto:449,documenti:[]}} as OrderWithDetails;
  expect(getGrossOrderAmount(row)).toBe(549);expect(getAmountCollected(row)).toBe(100);expect(getAmountDue(row)).toBe(449);
  expect(getPendingPayments(row)).toEqual(['Fatture emesse']);
  expect(orderEconomics([row])).toEqual({count:1,sold:549,collected:100,pending:449});
});
it('conserva il calcolo delle commesse a corpo',()=>{expect(getGrossOrderAmount(base)).toBe(1220);expect(getAmountDue(base)).toBe(1220);});
it('usa la cassa confermata dell’unità senza trasformare un’altra volta la quota prezzo',()=>{
  const row={...base,incasso_unita_lordo:100,coperto_unita_netto:100};
  expect(getAmountCollected(row)).toBe(100);
  expect(orderEconomics([row],new Map([['ordine',100]]))).toMatchObject({collected:100,pending:1120});
});
it('non converte risposte mancanti o errori di accesso in crediti a zero',async()=>{
  expect(()=>leggiCreditiMisura({fatturato:100,documenti:[]})).toThrow();
  rpc.mockImplementation(async()=>({data:[],error:null}));
  rpc.mockResolvedValueOnce({data:null,error:{code:'42501'}});
  await expect(caricaImportiFinanziari('demo',[{id:'ordine'}])).rejects.toThrow('non disponibili');
  // Anche la seconda lettura, se fallisce, non diventa «nessun incasso».
  rpc.mockResolvedValueOnce({data:[{id:'ordine'}],error:null}).mockResolvedValueOnce({data:null,error:{code:'57014'}});
  await expect(caricaImportiFinanziari('demo',[{id:'ordine'}])).rejects.toThrow('non disponibili');
  rpc.mockResolvedValueOnce({data:[],error:null});
  await expect(caricaImportiFinanziari('demo',[{id:'ordine'}])).rejects.toThrow('non è più disponibile');
});
it('riusa soltanto gli importi del riepilogo e chiede gli ID che mancano', async () => {
  rpc.mockClear().mockResolvedValueOnce({
    data: [{ id: 'nuova', order_type: 'cliente', incasso_unita_lordo: 35 }], error: null,
  }).mockResolvedValueOnce({ data: [{ id: 'nuova', incassato: 12.5, non_esigibile: 0 }], error: null });
  const giaLetti = new Map([['ordine', {
    order_type: 'cliente' as const, incasso_unita_lordo: 20, descrizione: 'precedente',
  }]]);
  const righe = [{ id: 'ordine', descrizione: 'attuale' }, { id: 'nuova', descrizione: 'altra' }];
  const dati = await caricaImportiFinanziari('demo', righe, undefined, giaLetti);
  expect(rpc.mock.calls).toEqual(['commesse_importi_finanziari', 'commesse_incassi_senza_rata'].map((f) => [f, { p_company_id: 'demo', p_ids: ['nuova'] }]));
  expect(dati[1]).toMatchObject({ incasso_senza_rata: 12.5, non_esigibile: 0 });
  expect(dati.map(({ id, descrizione, incasso_unita_lordo }) => ({ id, descrizione, incasso_unita_lordo }))).toEqual([
    { id: 'ordine', descrizione: 'attuale', incasso_unita_lordo: 20 },
    { id: 'nuova', descrizione: 'altra', incasso_unita_lordo: 35 },
  ]);
});

it('con tutti gli importi già letti evita la richiesta e rispetta la cancellazione', async () => {
  rpc.mockClear();
  const giaLetti = new Map([['ordine', { incasso_unita_lordo: 90 }]]);
  const abort = new AbortController();
  expect(await caricaImportiFinanziari('demo', [{ id: 'ordine' }], abort.signal, giaLetti))
    .toMatchObject([{ incasso_unita_lordo: 90 }]);
  abort.abort();
  await expect(caricaImportiFinanziari('demo', [{ id: 'ordine' }], abort.signal, giaLetti))
    .rejects.toMatchObject({ name: 'AbortError' });
  expect(rpc).not.toHaveBeenCalled();
});

it('le fatture incassate senza rata contano, ma mai oltre il totale della commessa', () => {
  const conRata = { ...base, installments: [
    { type: 'deposit', amount: 220, is_paid: true, label: 'Acconto' }, { type: 'balance', amount: 1000, is_paid: false, label: 'Saldo lavori' },
  ] } as unknown as OrderWithDetails;
  expect(getAmountCollected(conRata)).toBe(220);
  expect(getPendingPayments(conRata)).toEqual(['Saldo lavori']);
  const parziale = { ...conRata, incasso_senza_rata: 500 } as OrderWithDetails;
  expect([getAmountCollected(parziale), getAmountDue(parziale)]).toEqual([720, 500]);
  const troppo = { ...conRata, incasso_senza_rata: 5000 } as OrderWithDetails;
  expect([getAmountCollected(troppo), getAmountDue(troppo), getPendingPayments(troppo)]).toEqual([1220, 0, []]);
  // Split payment: l'IVA la versa il cliente allo Stato, qui non resta «da incassare».
  expect(getAmountDue({ ...conRata, incasso_senza_rata: 780, non_esigibile: 220 } as OrderWithDetails)).toBe(0);
});
