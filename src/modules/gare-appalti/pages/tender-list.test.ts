import { expect, it } from 'vitest';
import { adatta, scadenza } from './tender-list';
import type { Tender } from '../types';

const gara = (extra: Partial<Tender> = {}) => ({ id: 'g', title: 'Serramenti scuola', description: '', authority: 'Comune', territory: 'Lombardia', base_amount: 100000, kind: 'gara_aperta', timezone: 'Europe/Rome', deadline_date: '2027-01-10', deadline_time: '12:00', ...extra }) as Tender;
const oggi = new Date('2027-01-08T08:00:00Z');

it('dice in parole quanto manca e segnala solo ciò che è vicino o da verificare', () => {
 expect(scadenza(gara(), oggi)).toMatchObject({ testo: 'fra 2 giorni', vicina: true, scaduta: false });
 expect(scadenza(gara({ deadline_date: '2027-01-09' }), oggi).testo).toBe('domani');
 expect(scadenza(gara({ deadline_date: '2027-03-01' }), oggi).vicina).toBe(false);
 expect(scadenza(gara({ deadline_date: '2027-01-01' }), oggi)).toMatchObject({ testo: 'scaduta', vicina: false, scaduta: true });
 expect(scadenza(gara({ deadline_date: null }), oggi)).toMatchObject({ testo: 'da verificare', vicina: true, scaduta: false });
});

it('senza preferenze non inventa un giudizio; con le preferenze dice quante corrispondono', () => {
 expect(adatta(gara(), {})).toMatchObject({ testo: '—', quanto: '' });
 expect(adatta(gara(), { gare_worktags: 'serramenti', gare_territories: 'Lombardia' })).toMatchObject({ testo: 'Sì', quanto: '2 su 2' });
 expect(adatta(gara(), { gare_worktags: 'serramenti', gare_territories: 'Sicilia' })).toMatchObject({ testo: 'In parte', quanto: '1 su 2' });
 expect(adatta(gara(), { gare_worktags: 'ponti', gare_territories: 'Sicilia' }).testo).toBe('Poco');
});
