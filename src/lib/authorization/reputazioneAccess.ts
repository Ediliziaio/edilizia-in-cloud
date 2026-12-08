import type {Permissions} from '@/hooks/usePermissions';
export const REPUTAZIONE_ACTIONS={read:'can_view_reputazione.1',prepara:'can_view_reputazione.2',pubblica:'can_view_reputazione.3',gestisci:'can_view_reputazione.4'}as const;
type Key=keyof typeof REPUTAZIONE_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le quattro azioni della Reputazione. Come sul server (20290904170000):
 * le fonti native restano quelle di oggi, conta solo il «nega»;
 * consultazione negata = niente. */
export function reputazioneAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[REPUTAZIONE_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(rule('read')??'inherit')!=='inherit'))return false;
  return rule('read')!=='deny'&&rule(key)!=='deny';
 };
 return{read:ok('read'),prepara:ok('prepara'),pubblica:ok('pubblica'),gestisci:ok('gestisci'),
  hasOverride:Object.values(REPUTAZIONE_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}
