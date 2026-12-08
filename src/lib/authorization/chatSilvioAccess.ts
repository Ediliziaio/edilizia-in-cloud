import type {Permissions} from '@/hooks/usePermissions';
/** Chat interna del team e Silvio · assistente interno (20290816320000).
 * Nessun permesso nativo: tutto è consentito salvo il «nega». La .1 negata ferma
 * ogni altra azione del suo dominio. L'amministratore non ha regole che lo fermino. */
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'>;
const negata=(p:Source,dominio:string,n:number)=>{
 if(p.isAdmin)return false;
 const d=(id:string)=>p.actionPolicy?.actions[id]?.decision==='deny';
 return d(`${dominio}.1`)||d(`${dominio}.${n}`);
};
export function chatTeamAuthorization(p:Source){
 const ok=(n:number)=>!negata(p,'chat_team',n);
 return{consulta:ok(1),avvia:ok(2),scrive:ok(3),allegati:ok(3)&&ok(4),gestisci:ok(5),cerca:ok(6),preferenze:ok(7)};
}
export function silvioInternoAuthorization(p:Source){
 const ok=(n:number)=>!negata(p,'silvio_interno',n);
 return{apri:ok(1),conversa:ok(2),azioni:ok(3)};
}
