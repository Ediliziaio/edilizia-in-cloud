import { expect, it } from 'vitest';
import { fasiVisibiliPerIntervento } from '@/lib/programmazione/giornata';
const fasi = [{ id: 'muri' }, { id: 'posa' }];
it('non propone le fasi della commessa come fasi di una manutenzione', () => {
 expect(fasiVisibiliPerIntervento({ tipo: 'manutenzione', faseId: null }, fasi)).toEqual([]);
});
it('mantiene visibile una fase precedentemente scelta affinché possa essere rimossa', () => {
 expect(fasiVisibiliPerIntervento({ tipo: 'manutenzione', faseId: 'muri' }, fasi)).toEqual([{ id: 'muri' }]);
 expect(fasiVisibiliPerIntervento({ tipo: 'commessa', faseId: null }, fasi)).toEqual(fasi);
});
it('propone solo le fasi del ticket collegato, anche quando due ticket condividono la commessa', () => {
 const assistenze = [{ id: 'a', ticketId: 'ticket1' }, { id: 'b', ticketId: 'ticket2' }];
 expect(fasiVisibiliPerIntervento({ tipo: 'manutenzione', faseId: null, fonteId: 'ticket1' }, fasi, assistenze)).toEqual([{ id: 'a', ticketId: 'ticket1' }]);
 expect(fasiVisibiliPerIntervento({ tipo: 'manutenzione', faseId: null, fonteId: null }, fasi, assistenze)).toEqual([]);
});
