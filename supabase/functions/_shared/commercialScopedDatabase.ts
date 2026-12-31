import { collegaEsclusioniCoda } from "./emailSuppression.ts";
/** Service database restricted to a persisted automation queue. No node-supplied actor/scope. */
type Row = Record<string, unknown>;
type Response = { data: unknown; error: unknown; count?: number | null; status?: number };
type Database = { from(table: string): unknown; rpc(name: string, args?: Row): PromiseLike<Response>; [key: string]: unknown };
type Context = { companyId: string; queueId: string };
export type CommercialDatabaseMode = { restricted: boolean; tables: string[]; flow_id: string; scope: unknown };
const verifiedModes = new WeakMap<object,()=>Promise<CommercialDatabaseMode>>();
/** Fresh server decision, available only on an adapter bound to a persisted queue. */
export async function commercialDatabaseMode(db:object):Promise<CommercialDatabaseMode>{const resolve=verifiedModes.get(db);if(!resolve)throw new CommercialDatabaseDenied("Database automazione non vincolato alla coda");return await resolve();}
export class CommercialDatabaseDenied extends Error { constructor(message = 'Operazione database fuori dal canale autorizzato') { super(message); this.name = 'CommercialDatabaseDenied'; } }
const lookups = new Set(['order_document_folders','companies','anagrafica_azienda','profiles','user_roles','teams','team_members','hr_profili','marketing_custom_fields','order_statuses','company_task_statuses','email_templates','wa_meta_templates','company_openwa_sessions','ai_whatsapp_numbers','ai_agents','ai_agents_v2','company_email_domains','email_oauth_connections','google_calendar_connections']);
const queueRpcs = new Set(['commercial_automation_email_charge','commercial_automation_email_preflight','commercial_automation_email_claim','commercial_automation_email_finish','commercial_automation_email_outbox','commercial_automation_openwa_enqueue','commercial_automation_render_fence','commercial_automation_record','commercial_automation_queue_guard','commercial_automation_action_allowed','commercial_automation_recipient_allowed','commercial_automation_evidence','commercial_message_send_context','commercial_automation_payload','commercial_automation_start_flow','commercial_automation_stop_flow','commercial_automation_move_opportunity']);
const allocators = new Set(['generate_quote_number','prossimo_numero_commessa']);
const flat = /^(\*|[A-Za-z_][A-Za-z_0-9]*(\s*,\s*[A-Za-z_][A-Za-z_0-9]*)*)$/;
function array(value: unknown): Row[] { if (Array.isArray(value)) return value as Row[]; if (value && typeof value === 'object') return [value as Row]; throw new CommercialDatabaseDenied('Payload database non valido'); }
/** This adapter supports flat PostgREST operations. Embedded joins/expressions and
 * custom conflict targets require a separately reviewed scoped operation. */
export async function createCommercialScopedDatabase<T extends Database>(db: T, context: Context): Promise<T> {
 const mode = async (): Promise<CommercialDatabaseMode> => {
  const {data,error} = await db.rpc('commercial_automation_database_mode',{p_company_id:context.companyId,p_queue_id:context.queueId});
  if(error || !data || typeof data !== 'object') throw new CommercialDatabaseDenied('Autorizzazione automazione non disponibile');
  const result=data as CommercialDatabaseMode;if(typeof result.restricted!=='boolean'||!Array.isArray(result.tables)||result.tables.some(t=>typeof t!=='string'))throw new CommercialDatabaseDenied();return result;
 };
 const initial=await mode();
 const tableQuery = (table: string) => {
  // Preserve the legacy SDK for non-commercial tables only. Re-evaluate the
  // server mode when awaited: an ACL activated while building cannot bypass it.
  if(!initial.restricted&&!initial.tables.includes(table)){
   const calls:{name:string;args:unknown[]}[]=[];let cached:Promise<Response>|undefined;
   const legacy=new Proxy({},{get(_target,key){
    if(key==='then')return(resolve:(value:Response)=>unknown,reject:(error:unknown)=>unknown)=>{
     cached??=(async()=>{const current=await mode();if(current.restricted||current.tables.includes(table))throw new CommercialDatabaseDenied('Modalità commerciale modificata: ripetere la lettura');let query=db.from(table) as any;for(const call of calls)query=query[call.name](...call.args);return await query as Response;})().catch(error=>({data:null as unknown,error:{code:'42501',message:error instanceof Error?error.message:'Operazione negata'},status:403}));return cached.then(resolve,reject);
    };
    if(key==='catch')return(reject:(error:unknown)=>unknown)=>Promise.resolve(legacy).catch(reject);
    if(key==='finally')return(done:()=>void)=>Promise.resolve(legacy).finally(done);
    if(typeof key!=='string')return undefined;
    return(...args:unknown[])=>{if(cached)throw new CommercialDatabaseDenied('Query già eseguita');calls.push({name:key,args});return legacy;};
   }});return legacy;
  }
  let operation='select',rows:Row[]=[],cached:Promise<Response>|undefined;
  const query:Row={filters:[],orders:[],select:'*'};
  const calls:{name:string;args:unknown[]}[]=[];
  const builder = new Proxy({}, {get(_target,property){
   if(property==='then')return (resolve:(r:Response)=>unknown,reject:(e:unknown)=>unknown)=>{
    cached??=(async()=>{
     const current=await mode();
     if(!current.tables.includes(table)){
      const priceOnly=table==='platform_settings'&&operation==='select'&&query.select==='value'&&(query.filters as Row[]).length===1&&(query.filters as Row[])[0].field==='key'&&(query.filters as Row[])[0].op==='eq'&&(query.filters as Row[])[0].value==='credits_email_price_per_email'&&!(query.filters as Row[])[0].not;
      if(current.restricted&&!priceOnly&&(!lookups.has(table)||operation!=='select'))throw new CommercialDatabaseDenied('Tabella richiede una operazione dedicata');
      // Explicitly reviewed read-only lookup; no commercial document relations.
      let native=db.from(table) as Record<string,(...args:unknown[])=>unknown>;
      for(const call of calls)native=native[call.name](...call.args) as typeof native;
      return await (native as unknown as PromiseLike<Response>);
     }
     const {data,error}=await db.rpc('commercial_automation_database',{p_company_id:context.companyId,p_queue_id:context.queueId,p_table:table,p_operation:operation,p_query:query,p_rows:rows});
     if(error)throw new CommercialDatabaseDenied('Operazione commerciale negata o non supportata');
     if(!data||typeof data!=='object'||!('data' in data)||!('error' in data))throw new CommercialDatabaseDenied('Risposta database non valida');return data as Response;
    })().catch(error=>({data:null as unknown,error:{code:'42501',message:error instanceof Error?error.message:'Operazione commerciale negata'},count:null as number|null,status:403}));
    return cached.then(resolve,reject);
   };
   if(property==='catch')return (reject:(e:unknown)=>unknown)=>Promise.resolve(builder).catch(reject);
   if(property==='finally')return (done:()=>void)=>Promise.resolve(builder).finally(done);
   if(typeof property!=='string')return undefined;
   return (...args:unknown[])=>{
    if(cached)throw new CommercialDatabaseDenied('Query già eseguita');
    calls.push({name:property,args});
    if(property==='select'){
     const columns=String(args[0]??'*');if(!flat.test(columns))throw new CommercialDatabaseDenied('Le relazioni annidate richiedono una lettura dedicata');query.select=columns.replace(/\s/g,'');
     Object.assign(query,args[1]??{});if(operation!=='select')query.returning=true;
    }else if(['insert','upsert','update'].includes(property)){
     operation=property;rows=array(args[0]);
     const options=(args[1]??{}) as Row;
     if(property==='upsert'&&options.onConflict!==undefined){
      const conflict=String(options.onConflict).replace(/\s/g,'');const expected:Record<string,string>={marketing_contact_field_values:'contact_id,field_id',marketing_opportunity_field_values:'opportunity_id,field_id',entity_custom_field_values:'company_id,entity_type,entity_id,field_id'};
      if(conflict!=='id'&&conflict!==expected[table])throw new CommercialDatabaseDenied('Chiave upsert richiede una operazione dedicata');query.conflict=conflict;
     }
     if(options.ignoreDuplicates)throw new CommercialDatabaseDenied('Upsert ignoreDuplicates non supportato');
    }else if(property==='delete')operation='delete';
    else if(['eq','neq','gt','gte','lt','lte','in','is','contains','containedBy','overlaps','like','ilike'].includes(property)){
     (query.filters as Row[]).push({field:args[0],op:property,value:args[1]});
    }else if(property==='not'){
     let value=args[2];if(args[1]==='in'&&typeof value==='string'){
      if(!/^\([^()"\\]*\)$/.test(value))throw new CommercialDatabaseDenied('Filtro not.in non valido');value=value.slice(1,-1).split(',');
     }
     (query.filters as Row[]).push({field:args[0],op:args[1],value,not:true});
    }else if(property==='order')(query.orders as Row[]).push({field:args[0],...((args[1]??{}) as Row)});
    else if(property==='limit')query.limit=args[0];
    else if(property==='range'){query.offset=args[0];query.limit=Number(args[1])-Number(args[0])+1;}
    else if(property==='single'||property==='maybeSingle')query.cardinality=property;
    else if(property==='throwOnError')throw new CommercialDatabaseDenied('Usare gestione errori esplicita sul database scoped');
    else if(property==='abortSignal'){calls.pop();}
    else throw new CommercialDatabaseDenied(`Metodo query non supportato: ${property}`);
    return builder;
   };
  }});
  return builder;
 };
 const scoped = new Proxy(db,{get(target,property,receiver){
  if(property==='from')return tableQuery;
  if(property==='rpc')return async(name:string,args:Row={})=>{
   if(['p_company_id','p_company','company_id','_company_id'].some(k=>args[k]!==undefined&&args[k]!==context.companyId))throw new CommercialDatabaseDenied('Azienda RPC non valida');
   // A post-provider status receipt must remain writable after revocation.
   // SQL validates the exact persisted source and attempt lease; no payload or
   // actor/grant is returned by this callback, and no caller queue is trusted.
   if(name==='commercial_automation_email_finish')return db.rpc(name,{p_company_id:context.companyId,p_queue_id:context.queueId,p_outbox_id:args.p_outbox_id,p_outcome:args.p_outcome,p_provider_id:args.p_provider_id??null,p_error:args.p_error??null,p_attempt_id:args.p_attempt_id});
   if(name==='commercial_automation_email_refund')return db.rpc(name,{p_company_id:context.companyId,p_queue_id:context.queueId,p_outbox_id:args.p_outbox_id,p_attempt_id:args.p_attempt_id});
   const current=await mode();
   if(queueRpcs.has(name)){
    const bound={...args,p_company_id:context.companyId};
    if(name==='commercial_automation_payload'){Object.assign(bound,{p_flow_id:current.flow_id,p_scope:current.scope});}
    else Object.assign(bound,{p_queue_id:context.queueId});
    return db.rpc(name,bound);
   }
   if(name==='automation_custom_fields_version')return db.rpc(name,{});
   if(name==='automation_write_custom_field')return db.rpc('commercial_automation_write_custom_field',{p_company_id:context.companyId,p_queue_id:context.queueId,p_entity_type:args.p_entity_type,p_entity_id:args.p_entity_id,p_field_id:args.p_field_id,p_value:args.p_value});
   if(name==='automation_assign_next')return db.rpc('commercial_automation_assign_next',{p_company_id:context.companyId,p_queue_id:context.queueId,p_n:args.p_n});
   if(allocators.has(name))return db.rpc(name,{...args,p_company_id:context.companyId});
   // Il permesso WhatsApp di chi ha creato l'automazione: solo una risposta sì/no, sempre sull'azienda della coda.
   if(name==='authorization_whatsapp_action_check'){
    if(args._company!==context.companyId)throw new CommercialDatabaseDenied('Azienda RPC non valida');
    return db.rpc(name,{_company:context.companyId,_actor:args._actor,_action:args._action,_read:args._read===true});
   }
   if(current.restricted)throw new CommercialDatabaseDenied('RPC legacy non verificata per risorse riservate');
   return db.rpc(name,args);
  };
  const result=Reflect.get(target,property,receiver);return typeof result==='function'?result.bind(target):result;
 }}) as T;
 collegaEsclusioniCoda(scoped, db as unknown as Parameters<typeof collegaEsclusioniCoda>[1], context.companyId, mode);
 verifiedModes.set(scoped,mode);return scoped;
}
