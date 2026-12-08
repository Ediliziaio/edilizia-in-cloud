import type {Permissions} from '@/hooks/usePermissions';
/** Domini commerciali (20290904330000): il database applica il «nega» alle scritture;
 * qui l'interfaccia toglie i comandi. Vero se l'azione è consentita. La .1 negata ferma tutto
 * il dominio. L'amministratore non ha regole che lo fermino; il permesso nativo resta il tetto. */
type Source=Pick<Permissions,'isAdmin'|'actionPolicy'>;
export function azioneCommercialeConsentita(p:Source,dominio:string,n:number){
 if(p.isAdmin)return true;
 const d=(id:string)=>p.actionPolicy?.actions[id]?.decision==='deny';
 return !(d(`${dominio}.1`)||d(`${dominio}.${n}`));
}
export function sopralluoghiAuthorization(p:Source){
 const ok=(n:number)=>azioneCommercialeConsentita(p,'can_view_sopralluoghi',n);
 return{crea:ok(2),modifica:ok(3),assegna:ok(4),rilievo:ok(5),esito:ok(6)};
}
export function appuntamentiAuthorization(p:Source){
 const ok=(n:number)=>azioneCommercialeConsentita(p,'can_view_marketing_appointments',n);
 return{crea:ok(2),modifica:ok(3),assegna:ok(4),annulla:ok(5)};
}
export function calendarioAuthorization(p:Source){
 const ok=(n:number)=>azioneCommercialeConsentita(p,'can_view_calendar',n);
 return{pianifica:ok(2),sposta:ok(3),assegna:ok(4),rimuovi:ok(5)};
}
export function automazioniAuthorization(p:Source){
 const ok=(n:number)=>azioneCommercialeConsentita(p,'can_view_automazioni',n);
 return{crea:ok(2),modifica:ok(3),attiva:ok(4),esecuzioni:ok(5),ritenta:ok(6)};
}
export function agentiAiAuthorization(p:Source){
 const ok=(n:number)=>azioneCommercialeConsentita(p,'can_view_marketing_ai_agent',n);
 return{configura:ok(2),attiva:ok(3),risultati:ok(4)};
}
