import type {Permissions} from '@/hooks/usePermissions';
export const UFFICIO_ACQUISTI_ACTIONS={read:'can_manage_purchasing.1',richiedi:'can_manage_purchasing.2',confronta:'can_manage_purchasing.3',scegli:'can_manage_purchasing.4',
 crea:'can_manage_purchasing.5',modifica:'can_manage_purchasing.6',conferma:'can_manage_purchasing.7',ricezione:'can_manage_purchasing.8'}as const;
type Key=keyof typeof UFFICIO_ACQUISTI_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le otto azioni dell'Ufficio acquisti. Come sul server (20290914150000):
 * le fonti native restano quelle di oggi, conta solo il «nega»;
 * consultazione negata = niente. */
export function ufficioAcquistiAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[UFFICIO_ACQUISTI_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(rule('read')??'inherit')!=='inherit'))return false;
  return rule('read')!=='deny'&&rule(key)!=='deny';
 };
 const r=Object.fromEntries((Object.keys(UFFICIO_ACQUISTI_ACTIONS)as Key[]).map(k=>[k,ok(k)]))as Record<Key,boolean>;
 return{...r,
  /** L'azione che il server chiede per portare un ordine a questo stato. */
  statoOrdine:(stato:string)=>stato==='inviato'||stato==='confermato'?r.conferma:stato==='ricevuto'?r.ricezione:r.modifica,
  hasOverride:Object.values(UFFICIO_ACQUISTI_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}
