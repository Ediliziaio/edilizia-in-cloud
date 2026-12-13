import {appendFileSync,mkdirSync} from 'node:fs';
import {readFlows,writeFlowSettings} from './flows.mjs';
import {writeTask} from './task-writes.mjs';
import {COMPANY,ACTOR,company,profile,user} from './fixture.mjs';
const emptyTables=new Set(['multi_company_access','accountant_firm_members','company_task_statuses','notifications','company_features','company_branding','brand_settings','company_subscriptions','subscription_plans','user_sessions','hr_profili','hr_sedi','company_support_tickets','custom_fields','task_dependencies','task_comments','task_attachments','task_activity_log','automation_flows','automation_flow_executions','automation_tags','marketing_tags','marketing_pipeline_stages','marketing_pipelines','marketing_custom_fields','marketing_contacts','marketing_accounts','company_uffici','company_ufficio_members','company_user_offices','company_campo_settings','platform_settings','platform_feature_flags','company_feature_overrides']);
const denied=message=>({code:'LOCAL_UNSUPPORTED',message});
export async function localBackend({access,session,origin,localPool,team=[],projects=[]}){
 const actor=localPool?session.user.id:ACTOR;
 const admin=actor===ACTOR?'yes':'no';
 mkdirSync('work/operations-os360',{recursive:true});
 const pg=localPool ? null : (await import(new URL('../../work/commercial-access/postgres-tool/node_modules/pg/lib/index.js',import.meta.url))).default;
 pg?.types.setTypeParser(1184,value=>value); // Preserve microseconds for updated_at CAS.
 let pool=localPool;
 async function database(){pool??=new pg.Pool({host:'127.0.0.1',port:6547,user:'postgres',password:'isolated-os360-only',database:'os360_demo_local',max:2});return pool;}
 const handler=async function(req,res){
  res.setHeader('content-type','application/json');res.setHeader('cache-control','no-store');
  const answer=(value,status=200)=>{res.statusCode=status;res.end(req.method==='HEAD'?undefined:JSON.stringify(value));};
  try{
   const url=new URL(req.url,origin),path=url.pathname.replace(/^\/__os360/,'');
   if(req.headers.host!==new URL(origin).host||!['127.0.0.1','::ffff:127.0.0.1','::1'].includes(req.socket.remoteAddress)||req.headers.origin&&req.headers.origin!==origin)return answer(denied('Solo loopback, stessa origine'),403);
   if(path==='/health')return answer({mode:'isolated-synthetic',company:COMPANY,external_requests:false,full_supabase_stack:false});
   if(req.headers.authorization!==`Bearer ${access}`)return answer(denied('Sessione locale richiesta'),401);
   let body={};if(['POST','PATCH','PUT'].includes(req.method)){let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>65536)return answer(denied('Richiesta troppo grande'),413);}body=raw?JSON.parse(raw):{};}
   if(path==='/auth/v1/user')return answer(user);
   if(path==='/auth/v1/token'&&req.method==='POST'&&body.refresh_token===session.refresh_token)return answer(session);
   if(!localPool) appendFileSync('work/operations-os360/local-api-requests.jsonl',JSON.stringify({time:new Date().toISOString(),method:req.method,path,params:[...url.searchParams].filter(([k])=>k!=='apikey')})+'\n');
   const resource=path.replace(/^\/rest\/v1\//,'');
   if(resource.startsWith('rpc/')){
    const name=resource.slice(4);
    if(name==='set_active_company'&&body.p_company_id===COMPANY)return answer(null);
    if(name==='log_activity'){
     if(body.p_company_id!==COMPANY||body.p_actor_user_id!==actor||body.p_target_table!=='tasks')return answer(denied('Contesto non autorizzato'),403);
     const db=await(await database()).connect();try{await db.query('BEGIN');await db.query('SET LOCAL ROLE authenticated');await db.query("SELECT set_config('test.user',$1,true),set_config('test.company',$2,true)",[actor,COMPANY]);await db.query('INSERT INTO public.os360_local_activity(company_id,actor_id,task_id,payload)VALUES($1,$2,$3,$4)',[COMPANY,actor,body.p_target_id,body]);await db.query('COMMIT');return answer(null);}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}}
    if(name==='attivita_elenco_pagina'){
     if(body.p_company!==COMPANY)return answer(denied('Azienda non autorizzata'),403);
     const db=await(await database()).connect();try{await db.query('BEGIN');await db.query('SET LOCAL ROLE authenticated');await db.query("SELECT set_config('test.user',$1,true),set_config('test.company',$2,true),set_config('test.admin',$3,true)",[actor,COMPANY,admin]);
      const args=['p_company','p_filters','p_offset','p_limit','p_team','p_today'];const entries=args.filter(k=>body[k]!==undefined);const result=await db.query(`SELECT public.attivita_elenco_pagina(${entries.map((k,i)=>`${k}=>$${i+1}`).join(',')}) AS value`,entries.map(k=>body[k]));await db.query('COMMIT');return answer(result.rows[0].value);
     }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}}
    return answer(denied(`RPC ${name} non collegata nel collaudo locale`),501);
   }
   if(path.startsWith('/functions/v1/'))return answer(denied('Servizio esterno disabilitato nel collaudo locale'),501);
   if(!path.startsWith('/rest/v1/'))return answer(denied('Percorso locale non disponibile'),404);
   if(['automation_flows','automation_nodes','automation_connections'].includes(resource)){
    const db=await(await database()).connect();try{await db.query('BEGIN');await db.query('SET LOCAL ROLE authenticated');await db.query("SELECT set_config('test.user',$1,true),set_config('test.company',$2,true)",[actor,COMPANY]);
     let rows;if(['GET','HEAD'].includes(req.method))rows=await readFlows(db,resource,url.searchParams);else if(resource==='automation_flows'&&req.method==='PATCH')rows=await writeFlowSettings(db,url.searchParams,body);else {await db.query('ROLLBACK');return answer(denied('Solo impostazioni della bozza locale'),501);}
     await db.query('COMMIT');if(req.headers.accept?.includes('vnd.pgrst.object+json')){if(rows.length!==1)return answer({code:'PGRST116',message:'Bozza modificata nel frattempo o non disponibile',details:'The result contains 0 rows'},406);return answer(rows[0]);}res.setHeader('content-range',`0-${Math.max(0,rows.length-1)}/${rows.length}`);return answer(rows);
    }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}}
   if(resource==='tasks'&&['POST','PATCH'].includes(req.method)){const db=await(await database()).connect();try{await db.query('BEGIN');await db.query('SET LOCAL ROLE authenticated');await db.query("SELECT set_config('test.user',$1,true),set_config('test.company',$2,true),set_config('test.admin',$3,true)",[actor,COMPANY,admin]);const rows=await writeTask(db,req.method,url.searchParams,body,actor,actor===ACTOR&&team.length?team.map(p=>p.id):[actor],projects);await db.query('COMMIT');if(req.headers.accept?.includes('vnd.pgrst.object+json')){if(rows.length!==1)return answer({code:'PGRST116',message:'Attività modificata nel frattempo',details:'The result contains 0 rows'},406);return answer(rows[0]);}return answer(rows);}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}}
   if(!['GET','HEAD'].includes(req.method))return answer(denied('Scrittura non ancora collegata al backend locale'),501);
   let rows;
   if(resource==='profiles')rows=[team.find(p=>p.id===actor)??profile];else if(resource==='user_roles')rows=[{user_id:ACTOR,role:'company_admin'}];else if(resource==='companies')rows=[company];else if(resource==='commercial_access_revisions')rows=[{company_id:COMPANY,revision:0}];
   else if(emptyTables.has(resource))rows=[];
   else if(['tasks','tasks_personali_e_aree','orders','v_orders_operativi'].includes(resource)){
    const db=await(await database()).connect();try{await db.query('BEGIN');await db.query('SET LOCAL ROLE authenticated');await db.query("SELECT set_config('test.user',$1,true),set_config('test.company',$2,true),set_config('test.admin',$3,true)",[actor,COMPANY,admin]);
     const isTask=resource.startsWith('tasks'),params=[COMPANY],where=['company_id=$1'];
     for(const [key,value]of url.searchParams){if(!['id','company_id','assigned_to','created_by','status','order_id','source_kind','source_id','deleted_at'].includes(key))continue;if(!isTask&&key==='deleted_at'&&value==='not.is.null'){where.push('deleted_at is not null');continue;}if(key==='status'&&/^not\.in\.\([a-z0-9_,-]+\)$/i.test(value)){params.push(value.slice(8,-1).split(','));where.push(`status<>ALL($${params.length}::text[])`);continue;}if(key==='status'&&value==='neq.completata'){where.push("status<>'completata'");continue;}if(value.startsWith('eq.')){params.push(value.slice(3));where.push(`"${key}"=$${params.length}`);}else if(value.startsWith('in.(')){params.push(value.slice(4,-1).split(','));where.push(`"${key}"=ANY($${params.length}::uuid[])`);}else if(value==='is.null')where.push(`"${key}" IS NULL`);else throw new Error('Filtro locale non supportato');}
     const limit=Math.min(250,Math.max(1,Number(url.searchParams.get('limit')||50))),offset=Math.min(100000,Math.max(0,Number(url.searchParams.get('offset')||0)));if(!Number.isSafeInteger(limit)||!Number.isSafeInteger(offset))throw new Error('Pagina non valida');params.push(limit,offset);
     const result=await db.query(`SELECT * FROM public.${resource==='tasks_personali_e_aree'?'tasks_personali_e_aree':isTask?'tasks':'orders'} WHERE ${where.join(' AND ')} ORDER BY id LIMIT $${params.length-1} OFFSET $${params.length}`,params);rows=result.rows.map(row=>isTask?{...row,activity_scope:row.order_id?'ufficio':'generale',office_stage:'altro',assignee:team.find(p=>p.id===row.assigned_to)??null,assigned_profile:team.find(p=>p.id===row.assigned_to)??{first_name:'Collaudo',last_name:'Locale'},order:projects.find(p=>p.id===row.order_id)??null,stock_item:null,cost:null,contact:null,opportunity:null}:row);await db.query('COMMIT');
    }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
   }else return answer(denied(`Tabella ${resource} non collegata nel collaudo locale`),501);
   for(const [k,v]of url.searchParams)if(v.startsWith('eq.'))rows=rows.filter(r=>String(r[k])===v.slice(3));
   res.setHeader('content-range',`0-${Math.max(0,rows.length-1)}/${rows.length}`);
   if(req.headers.accept?.includes('vnd.pgrst.object+json')){if(rows.length!==1)return answer({code:'PGRST116',message:'Riga locale non trovata',details:'The result contains 0 rows'},406);return answer(rows[0]);}
   return answer(rows);
  }catch(e){return answer({code:'LOCAL_BACKEND_ERROR',message:String(e.message)},503);}
 };
 handler.close=async()=>{if(pool)await pool.end();};return handler;
}
