import type {Permissions} from '@/hooks/usePermissions';
/** Cruscotti e consultazioni (20290914300000): il dominio del catalogo dietro ogni permesso
 * nativo di sola lettura. Un «nega» su .1 spegne il permesso: rotte, menu e riquadri insieme. */
export const CONSULTAZIONI={
 canViewDashboard:'can_view_dashboard',canViewMarketingDashboard:'can_view_marketing_dashboard',
 canViewMarketingReports:'can_view_marketing_reports',canViewSalesOs:'can_view_sales_os',
 canViewCallcenterDashboard:'can_view_callcenter_dashboard',canViewUsers:'can_view_users',
 canViewAllTeamCalendar:'can_view_all_team_calendar',canViewMargins:'can_view_margins',
 canViewBankBalances:'can_view_bank_balances',
 // 20290914310000: rubrica operai e schede dei dipendenti
 canViewOperai:'can_view_operai',canViewEmployees:'can_view_employees',
 // 20290914330000: attività della squadra
 canViewTeamTasks:'can_view_team_tasks',
 // 20290914330000: domini commerciali, la consultazione (.1)
 canViewSopralluoghi:'can_view_sopralluoghi',canViewCalendar:'can_view_calendar',
 canViewMarketingAppointments:'can_view_marketing_appointments',canViewAutomazioni:'can_view_automazioni',
 canViewMarketingAiAgent:'can_view_marketing_ai_agent',
 // 20290914340000: consultazioni economiche e formazione
 canViewCruscotto:'can_view_cruscotto',canViewControlloGestione:'can_view_controllo_gestione',
 canViewCosts:'can_view_costs',canViewFinancialReports:'can_view_financial_reports',
 canViewForecast:'can_view_forecast',canViewFormazione:'can_view_formazione',
 // 20290914350000: integrazioni e personale, dove la .1 è la consultazione
 canViewSettingsIntegrations:'can_view_settings_integrations',canViewPersone:'can_view_persone',
 // 20290914360000: scadenzario e tesoreria (la riconciliazione no: la sua .1 è «Associare»)
 canViewScadenzario:'can_view_scadenzario',canViewTesoreria:'can_view_tesoreria',
 // 20290914370000: vendite
 canViewCustomers:'can_view_customers',canViewPreventivi:'can_view_preventivi',
 canViewMarketingOpportunities:'can_view_marketing_opportunities',canViewMarketingActivities:'can_view_marketing_activities',
}as const satisfies Partial<Record<keyof Permissions,string>>;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Permessi di modifica delle vendite e le loro azioni di modifica nel catalogo (20290914370000). */
const MODIFICHE_VENDITE:readonly (readonly [keyof Permissions,string,readonly number[]])[]=[
 ['canEditCustomers','can_view_customers',[2,3,4]],
 ['canEditPreventivi','can_view_preventivi',[2,3,4,5,6,7,8]],
 ['canEditMarketingOpportunities','can_view_marketing_opportunities',[2,3,4,5,6,7]],
];
/** Vero se l'azione (o la consultazione .1 del suo dominio) è negata. L'amministratore no. */
export function consultazioneNegata(p:Source,actionId:string){
 if(p.isAdmin||p.isLoading)return false;
 if(p.actionPolicyInvalid)return true;
 const d=(id:string)=>p.actionPolicy?.actions[id]?.decision==='deny';
 // La .1 del dominio: «can_view_x.3» → «can_view_x.1», «trasversale.6.3» → «trasversale.6.1».
 return d(`${actionId.slice(0,actionId.lastIndexOf('.'))}.1`)||d(actionId);
}
/** Come nel database (authorization_azione_negata): un'azione di modifica è negata se è negata
 * lei o, con la cascata, la .1 del dominio. Senza cascata dove la .1 non è la consultazione
 * (impostazioni commesse: .1 è «Configurare stati»). L'amministratore no. */
export function azioneNegata(p:Source,actionId:string,cascata=true){
 if(p.isAdmin||p.isLoading)return false;
 if(p.actionPolicyInvalid)return true;
 return cascata?consultazioneNegata(p,actionId):p.actionPolicy?.actions[actionId]?.decision==='deny';
}
/** I permessi con le consultazioni negate spente. Stesso oggetto se non cambia niente. */
export function conConsultazioniNegate<T extends Permissions>(p:T):T{
 if(p.isAdmin||p.isLoading||(!p.actionPolicy&&!p.actionPolicyInvalid))return p;
 const spenti:(keyof Permissions)[]=(Object.keys(CONSULTAZIONI)as(keyof typeof CONSULTAZIONI)[]).filter(k=>p[k]===true&&consultazioneNegata(p,`${CONSULTAZIONI[k]}.1`));
 // I flag generici alimentano anche viste di dettaglio. Le viste aggregate
 // possono usare il diritto separato senza riaprire righe e tariffe.
 if(p.canViewCosts && p.actionPolicy?.actions['can_view_costs.2']?.decision==='deny')spenti.push('canViewCosts');
 if(p.canViewMargins && (p.actionPolicy?.actions['can_view_margins.2']?.decision==='deny' ||
    p.actionPolicy?.actions['can_view_margins.3']?.decision==='deny'))spenti.push('canViewMargins');
 // Operai .3 «Gestire dati operativi» (o la rubrica negata) spegne la modifica.
 if(p.canEditOperai===true&&consultazioneNegata(p,'can_view_operai.3'))spenti.push('canEditOperai');
 // Vendite: la modifica si spegne con la .1 negata o con tutte le azioni di modifica negate.
 for(const[k,d,azioni]of MODIFICHE_VENDITE)
  if(p[k]===true&&azioni.every(n=>consultazioneNegata(p,`${d}.${n}`)))spenti.push(k);
 if(!spenti.length)return p;
 return{...p,...Object.fromEntries(spenti.map(k=>[k,false]))};
}
// L'accesso operativo e gli acquisti restano indipendenti dai costi del personale.
export function costiPersonale<T extends Permissions>(p:T):T {
 if (!p.canViewCosts || p.isAdmin || p.isLoading) return p;
 return consultazioneNegata(p,'can_view_costs.3') || consultazioneNegata(p,'can_view_costs.2')
   ? {...p,canViewCosts:false} : p;
}
/** Schede dei dipendenti: tariffe individuali (.2) e dati retributivi (.3).
 * Vero se chi guarda le vede passando dalla scheda dipendente (canViewEmployees). */
export function dipendentiCosti(p:Source&Pick<Permissions,'canViewEmployees'>,quali:'tariffe'|'retribuzione'|'tutti'='tutti'){
 if(!p.canViewEmployees)return false;
 const t=!consultazioneNegata(p,'can_view_employees.2'),r=!consultazioneNegata(p,'can_view_employees.3');
 return quali==='tariffe'?t:quali==='retribuzione'?r:t&&r;
}
/** Operai .2 «Consultare impiego nei cantieri»: dove lavora ogni operaio. */
export function operaiImpiegoVisibile(p:Source&Pick<Permissions,'canViewOperai'>){
 return !!p.canViewOperai&&!consultazioneNegata(p,'can_view_operai.2');
}

/** La vista Impresa mostra insieme costi, manodopera e margini.
 * Conserva l'accesso storico con uno dei due permessi, salvo diniego esplicito. */
export function vistaImpresaConsentita(p:Source & Pick<Permissions,"canViewCosts"|"canViewMargins">){
 if (p.isLoading || p.actionPolicyInvalid) return false;
 if (p.isAdmin) return true;
 if (!p.canViewMargins && !p.canViewCosts) return false;
 if (!p.actionPolicy) return true;
 return !consultazioneNegata(p,"can_view_costs.2") && !consultazioneNegata(p,"can_view_costs.3") &&
   !consultazioneNegata(p,"can_view_margins.2") && !consultazioneNegata(p,"can_view_margins.3");
}

/** La proiezione degli stipendi usa sia le tariffe sia le retribuzioni individuali. */
export function proiezioneStipendi(p:Source & Pick<Permissions,"canViewCosts">) {
 if (p.isLoading || p.actionPolicyInvalid) return false;
 if (p.isAdmin) return true;
 return !!p.canViewCosts && !consultazioneNegata(p,"can_view_costs.2") && !consultazioneNegata(p,"can_view_costs.3") &&
   !consultazioneNegata(p,"can_view_employees.2") && !consultazioneNegata(p,"can_view_employees.3");
}

/** Non montare indicatori misti che tratterebbero le retribuzioni oscurate come zero.
 * La sezione chiamante mantiene il proprio accesso nativo al cruscotto. */
export function indicatoriEconomiciVisibili(p: Source) {
  if (p.isLoading || p.actionPolicyInvalid) return false;
  if (p.isAdmin || !p.actionPolicy) return true;
  return !consultazioneNegata(p, "can_view_costs.2") && !consultazioneNegata(p, "can_view_costs.3") &&
    !consultazioneNegata(p, "can_view_employees.2") && !consultazioneNegata(p, "can_view_employees.3") &&
    !consultazioneNegata(p, "can_view_margins.2") && !consultazioneNegata(p, "can_view_margins.3");
}

/** Nel registro, importo e ore della stessa persona rivelano la tariffa. */
export function costiOreIndividuali<T extends Permissions>(p:T):T {
  const personale = costiPersonale(p);
  return personale.canViewCosts && (p.isLoading || p.actionPolicyInvalid || consultazioneNegata(p, "can_view_employees.2"))
    ? { ...personale, canViewCosts: false } : personale;
}

/** Le tariffe in programmazione richiedono anche l'assenza di revoche individuali. */
export function tariffePersonaleVisibili(p: Permissions) {
  return !p.loadError && !!costiOreIndividuali(p).canViewCosts;
}

/** Queste schede includono stipendio e ore oltre alla tariffa. */
export function costiSchedaPersona(p: Permissions): Permissions {
  if (!p.canViewCosts || (tariffePersonaleVisibili(p) && !consultazioneNegata(p, "can_view_employees.3"))) return p;
  return { ...p, canViewCosts: false };
}

/** Il conto completo mostra insieme ricavi, costi, manodopera e margini.
 * Il chiamante passa gli importi già limitati all'ambito della commessa. */
export function contoCommessaCompleto(p: Permissions) {
  return !p.isLoading && !p.loadError && !p.actionPolicyInvalid
    && !!p.canViewCosts && !!p.canViewMargins && !!p.canViewOrderAmounts
    && !consultazioneNegata(p, "can_view_costs.2") && !consultazioneNegata(p, "can_view_costs.3")
    && !consultazioneNegata(p, "can_view_margins.2") && !consultazioneNegata(p, "can_view_margins.3");
}
