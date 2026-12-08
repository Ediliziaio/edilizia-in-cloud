import type {Permissions} from '@/hooks/usePermissions';
export const PORTALE_ACTIONS={crea:'can_manage_portal.1',modifica:'can_manage_portal.2',pubblica:'can_manage_portal.3',assegna:'can_manage_portal.4',gestisci:'can_manage_portal.5'}as const;
type Key=keyof typeof PORTALE_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le cinque azioni del Portale formativo (20290904290000): creare, modificare, pubblicare,
 * assegnare, gestire. Conta solo il «nega», e ognuna vale da sé. */
export function portaleAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[PORTALE_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&(rule(key)??'inherit')!=='inherit')return false;
  return rule(key)!=='deny';
 };
 const r=Object.fromEntries((Object.keys(PORTALE_ACTIONS)as Key[]).map(k=>[k,ok(k)]))as Record<Key,boolean>;
 // Creazione corsi (20290904320000): creare, modificare, pubblicare valgono anche dal builder.
 const corsoNegato=(n:1|2|3)=>!p.isAdmin&&p.actionPolicy?.actions[`creazione_corsi.${n}`]?.decision==='deny';
 if(corsoNegato(1))r.crea=false;if(corsoNegato(2))r.modifica=false;if(corsoNegato(3))r.pubblica=false;
 return{...r,hasOverride:Object.values(PORTALE_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}
