export const COMMERCIAL_ACTIONS = ['view','view_opportunities','create','edit','delete','assign','move','export','view_values','view_stats','manage_automations','configure'] as const;
export type CommercialAction = typeof COMMERCIAL_ACTIONS[number];
export type CommercialResourceType = 'pipeline'|'calendar'|'campaign'|'report'|'automation';
export type CommercialMode = 'company'|'teams'|'users'|'admin'|'custom';
export type CommercialGrant = {subject_type:'user'|'team';subject_id:string;effect:'allow'|'deny';actions:CommercialAction[]};
export type CommercialPolicy = {mode:CommercialMode;grants:CommercialGrant[];protect_values:boolean};
export type CommercialCapabilities = Record<CommercialAction,boolean>;
export const COMMERCIAL_ACTION_LABELS:Record<CommercialAction,string> = {view:'Visualizzare la risorsa',view_opportunities:'Visualizzare le opportunità',create:'Creare opportunità',edit:'Modificare opportunità',delete:'Eliminare opportunità',assign:'Assegnare opportunità',move:'Spostare opportunità',export:'Esportare dati',view_values:'Visualizzare valori economici',view_stats:'Visualizzare statistiche',manage_automations:'Gestire automazioni',configure:'Modificare la configurazione'};
export const COMMERCIAL_MODE_LABELS:Record<CommercialMode,string> = {company:'Tutta l’azienda',teams:'Team specifici',users:'Utenti specifici',admin:'Riservata agli amministratori',custom:'Personalizzata'};
export const DENIED_COMMERCIAL_CAPABILITIES:CommercialCapabilities = Object.fromEntries(COMMERCIAL_ACTIONS.map(a=>[a,false])) as CommercialCapabilities;
export const LEGACY_COMMERCIAL_CAPABILITIES:CommercialCapabilities = Object.fromEntries(COMMERCIAL_ACTIONS.map(a=>[a,true])) as CommercialCapabilities;
export function isCommercialFunctionMissing(error:unknown):boolean {return !!error&&typeof error==='object'&&'code' in error&&error.code==='PGRST202';}
export function normalizeCommercialCapabilities(value:unknown):CommercialCapabilities {
 if(!value||typeof value!=='object')return {...DENIED_COMMERCIAL_CAPABILITIES};
 const record=value as Record<string,unknown>;const source=record.actions&&typeof record.actions==='object'?record.actions as Record<string,unknown>:record;
 const result=Object.fromEntries(COMMERCIAL_ACTIONS.map(a=>[a,source[a]===true])) as CommercialCapabilities;
 if(!result.view)return {...DENIED_COMMERCIAL_CAPABILITIES};return result;
}
export function commercialGrantKey(grant:Pick<CommercialGrant,'subject_type'|'subject_id'>):string{return `${grant.subject_type}:${grant.subject_id}`;}
export function isCommercialQuery(key:readonly unknown[]):boolean {
 const prefix=String(key[0]??'');return /^(commercial|marketing|pipelines|settings-pipelines|bulk-opp|staff-permissions|unified|opportunit|crm-|conversazion|company-whatsapp|appointment|calendar|gcal-|scheda-email|notifications|global-search|automation|flow-|contact-|call-|email-|mkt-|sales-os|quotes|quote-|preventiv|order|order_|commess|scheda-commessa|oes-|survey|sopralluog|document|allegat|file-|material|lavorazion|quote_|appalto-|sal-|computo|cantieri|clienti|customers|dashboard-kpi|company-dashboard|giornale-lavori|scadenze|campo-assignments|campo-mia-giornata|campo-cantieri|campo-regole-ordine|campo-rapportino|modulo-rapportino)/.test(prefix);
}
export function commercialValueVisible(row:{value_visible?:boolean;commercial_access?:Partial<CommercialCapabilities>}):boolean {return row.value_visible!==false&&row.commercial_access?.view_values!==false;}
