import { preparation, relevance } from '../assessment';
import { deadlineState } from '../operations';
import { buildWorkDesk } from '../desk/work-desk';
import type { Participation, Tender, Workspace } from '../types';

/** Le parole di «quanto è adatta a me»: il punteggio è quello delle preferenze dell'impresa (`relevance`), invariato. */
export function adatta(tender: Tender, profile: Record<string, string>) {
 const fit = relevance(tender, profile);
 const quanto = `${fit.reasons.length} su ${fit.count}`;
 if (fit.score === null) return { ...fit, testo: '—', quanto: '', tono: 'grigio' as const };
 if (fit.score === 100) return { ...fit, testo: 'Sì', quanto, tono: 'verde' as const };
 if (fit.score >= 50) return { ...fit, testo: 'In parte', quanto, tono: 'arancio' as const };
 return { ...fit, testo: 'Poco', quanto, tono: 'grigio' as const };
}

/** Giorni che mancano, in parole. `vicina` = da mettere in evidenza (sette giorni o meno). */
export function scadenza(tender: Tender, now = new Date()) {
 const stato = deadlineState(tender, now);
 const giorni = stato.days;
 if (tender.kind === 'esito') return { ...stato, testo: '', vicina: false, scaduta: false };
 if (giorni === null) return { ...stato, testo: 'da verificare', vicina: true, scaduta: false };
 if (stato.expired) return { ...stato, testo: 'scaduta', vicina: false, scaduta: true };
 const testo = giorni === 0 ? 'oggi' : giorni === 1 ? 'domani' : `fra ${giorni} giorni`;
 return { ...stato, testo, vicina: giorni <= 7, scaduta: false };
}

/** Cosa manca a una pratica, chi se ne occupa ed entro quando: la prima voce aperta del percorso di lavoro. */
export function cosaManca(data: Workspace, participation: Participation, tender: Tender, rights: { canEdit: boolean; canApprove: boolean }) {
 const desk = buildWorkDesk(data, participation, tender, rights);
 const stato = preparation(data, tender, participation, new Date());
 return { prossima: desk.next, aperte: desk.items.filter(item => item.blocking).length, avanzamento: stato.progress };
}
