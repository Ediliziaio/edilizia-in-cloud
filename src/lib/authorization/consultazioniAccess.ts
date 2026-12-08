import type {Permissions} from '@/hooks/usePermissions';
/** Cruscotti e consultazioni (20290816300000): il dominio del catalogo dietro ogni permesso
 * nativo di sola lettura. Un «nega» su .1 spegne il permesso: rotte, menu e riquadri insieme. */
export const CONSULTAZIONI={
 canViewDashboard:'can_view_dashboard',canViewMarketingDashboard:'can_view_marketing_dashboard',
 canViewMarketingReports:'can_view_marketing_reports',canViewSalesOs:'can_view_sales_os',
 canViewCallcenterDashboard:'can_view_callcenter_dashboard',canViewUsers:'can_view_users',
 canViewAllTeamCalendar:'can_view_all_team_calendar',canViewMargins:'can_view_margins',
 canViewBankBalances:'can_view_bank_balances',
}as const satisfies Partial<Record<keyof Permissions,string>>;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'>;
/** Vero se l'azione (o la consultazione .1 del suo dominio) è negata. L'amministratore no. */
export function consultazioneNegata(p:Source,actionId:string){
 if(p.isAdmin||p.isLoading)return false;
 const d=(id:string)=>p.actionPolicy?.actions[id]?.decision==='deny';
 return d(`${actionId.split('.')[0]}.1`)||d(actionId);
}
/** I permessi con le consultazioni negate spente. Stesso oggetto se non cambia niente. */
export function conConsultazioniNegate<T extends Permissions>(p:T):T{
 if(p.isAdmin||p.isLoading||!p.actionPolicy)return p;
 const spenti=(Object.keys(CONSULTAZIONI)as(keyof typeof CONSULTAZIONI)[]).filter(k=>p[k]===true&&consultazioneNegata(p,`${CONSULTAZIONI[k]}.1`));
 if(!spenti.length)return p;
 return{...p,...Object.fromEntries(spenti.map(k=>[k,false]))};
}
