import type {Permissions} from '@/hooks/usePermissions';
export const RENDER_AI_ACTIONS={read:'can_view_render_ai.1',genera:'can_view_render_ai.2',gestisci:'can_view_render_ai.3'}as const;
type Key=keyof typeof RENDER_AI_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Render AI: consultare, generare, gestire i propri risultati. Conta solo il «nega»; la consultazione negata toglie tutto. */
export function renderAiAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[RENDER_AI_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(rule('read')??'inherit')!=='inherit'))return false;
  return rule('read')!=='deny'&&rule(key)!=='deny';
 };
 const r=Object.fromEntries((Object.keys(RENDER_AI_ACTIONS)as Key[]).map(k=>[k,ok(k)]))as Record<Key,boolean>;
 return{...r,hasOverride:Object.values(RENDER_AI_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}
