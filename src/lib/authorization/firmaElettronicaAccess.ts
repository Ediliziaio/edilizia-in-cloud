import type {Permissions} from '@/hooks/usePermissions';
export const FIRMA_ACTIONS={read:'can_view_firma_elettronica.1',prepara:'can_view_firma_elettronica.2',invia:'can_view_firma_elettronica.3',esito:'can_view_firma_elettronica.4',annulla:'can_view_firma_elettronica.5'}as const;
type Key=keyof typeof FIRMA_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le cinque azioni della Firma elettronica. Come sul server (20290904111000):
 * chi manda in firma lo decide il permesso del documento; una regola esplicita
 * può solo togliere. Qui quindi conta solo il «nega» (e la consultazione negata,
 * che toglie tutto). L'ingresso all'area resta can_view_firma_elettronica. */
export function firmaElettronicaAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[FIRMA_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isLoading)return false;
  if(p.isAdmin)return true;
  if(p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(rule('read')??'inherit')!=='inherit'))return false;
  return rule('read')!=='deny'&&rule(key)!=='deny';
 };
 return{read:ok('read'),prepara:ok('prepara'),invia:ok('invia'),esito:ok('esito'),annulla:ok('annulla'),
  hasOverride:Object.values(FIRMA_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}
