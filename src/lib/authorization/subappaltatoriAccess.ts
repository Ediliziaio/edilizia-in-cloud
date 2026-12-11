import type {Permissions} from '@/hooks/usePermissions';
export const SUBAPPALTATORI_ACTIONS={scheda:'can_view_subappaltatori.1',contratto:'can_view_subappaltatori.2',sal:'can_view_subappaltatori.3',verbali:'can_view_subappaltatori.4'}as const;
type Key=keyof typeof SUBAPPALTATORI_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le quattro consultazioni dei Subappaltatori. Come sul server
 * (20290914120000): le fonti native restano quelle di oggi, conta solo il
 * «nega»; la scheda negata toglie anche contratti, SAL e verbali. */
export function subappaltatoriAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[SUBAPPALTATORI_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(rule('scheda')??'inherit')!=='inherit'))return false;
  return rule('scheda')!=='deny'&&rule(key)!=='deny';
 };
 return{scheda:ok('scheda'),contratto:ok('contratto'),sal:ok('sal'),verbali:ok('verbali'),
  hasOverride:Object.values(SUBAPPALTATORI_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}
