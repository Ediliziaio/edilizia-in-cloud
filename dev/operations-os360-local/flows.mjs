import {COMPANY,ACTOR,uuid} from './fixture.mjs';
export const FLOW_ID=uuid(7001);
const resources=new Set(['automation_flows','automation_nodes','automation_connections']);
const fields=new Set(['allow_reentry','allow_multiple_opportunities','stop_on_reply','stop_on_won_pipeline_id','timezone','time_window_active','time_window_from','time_window_to','time_window_sabato','time_window_domenica','sender_name','sender_email','config_json','version']);
const isUuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
export async function setupFlows(db){
 await db.query(`CREATE TABLE IF NOT EXISTS public.automation_flows(
 id uuid PRIMARY KEY,company_id uuid NOT NULL,name text NOT NULL,description text,status text NOT NULL DEFAULT 'draft' CHECK(status='draft'),version integer NOT NULL DEFAULT 1 CHECK(version>0),category text NOT NULL DEFAULT 'generale',folder_id uuid,created_by uuid NOT NULL,updated_by uuid,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),deleted_at timestamptz,config_json jsonb NOT NULL DEFAULT '{}',bulk_trigger_config jsonb,allow_reentry boolean DEFAULT false,allow_multiple_opportunities boolean DEFAULT false,stop_on_reply boolean DEFAULT true,stop_on_won_pipeline_id uuid,timezone text DEFAULT 'Europe/Rome',time_window_active boolean DEFAULT false,time_window_from text,time_window_to text,time_window_sabato jsonb,time_window_domenica jsonb,sender_name text,sender_email text);
 CREATE TABLE IF NOT EXISTS public.automation_nodes(id uuid PRIMARY KEY,flow_id uuid NOT NULL REFERENCES public.automation_flows(id),company_id uuid NOT NULL,node_type text NOT NULL,position_x integer NOT NULL DEFAULT 0,position_y integer NOT NULL DEFAULT 0,config_json jsonb NOT NULL DEFAULT '{}',label text,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
 CREATE TABLE IF NOT EXISTS public.automation_connections(id uuid PRIMARY KEY,flow_id uuid NOT NULL REFERENCES public.automation_flows(id),company_id uuid NOT NULL,from_node_id uuid NOT NULL REFERENCES public.automation_nodes(id),to_node_id uuid NOT NULL REFERENCES public.automation_nodes(id),label text,created_at timestamptz NOT NULL DEFAULT clock_timestamp());`);
 for(const table of resources){await db.query(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;DROP POLICY IF EXISTS os360_local_flow_read ON public.${table};CREATE POLICY os360_local_flow_read ON public.${table} FOR SELECT TO authenticated USING(company_id=public.get_effective_company_id() AND company_id='${COMPANY}'::uuid AND auth.uid()='${ACTOR}'::uuid);GRANT SELECT ON public.${table} TO authenticated;`);}
 await db.query(`DROP POLICY IF EXISTS os360_local_flow_update ON public.automation_flows;CREATE POLICY os360_local_flow_update ON public.automation_flows FOR UPDATE TO authenticated USING(company_id=public.get_effective_company_id() AND company_id='${COMPANY}'::uuid AND created_by=auth.uid() AND auth.uid()='${ACTOR}'::uuid AND status='draft') WITH CHECK(company_id=public.get_effective_company_id() AND company_id='${COMPANY}'::uuid AND created_by=auth.uid() AND auth.uid()='${ACTOR}'::uuid AND status='draft');GRANT UPDATE(${[...fields].map(k=>'"'+k+'"').join(',')},updated_at) ON public.automation_flows TO authenticated;`);
 await db.query(`INSERT INTO public.automation_flows(id,company_id,name,description,created_by,config_json)VALUES($1,$2,'Operations OS · Meta — collaudo locale','Bozza sintetica. Nessun messaggio o automazione viene eseguito.',$3,$4) ON CONFLICT(id) DO NOTHING`,[FLOW_ID,COMPANY,ACTOR,{operations_policy:{schema_version:1,mode:'off',channel:'whatsapp_meta',allowed_actions:[]},commercial_scope:{pipeline_ids:[],calendar_ids:[],include_public:true}}]);
 for(const node of [{id:uuid(7002),type:'trigger',x:0,cfg:{item_id:'whatsapp_meta_ricevuto'},label:'Messaggio ricevuto · Meta'},{id:uuid(7003),type:'action',x:400,cfg:{item_id:'crea_task',titolo:'Verificare richiesta Meta',priorita:'media'},label:'Crea attività'}])await db.query(`INSERT INTO public.automation_nodes(id,flow_id,company_id,node_type,position_x,position_y,config_json,label)VALUES($1,$2,$3,$4,$5,100,$6,$7) ON CONFLICT(id) DO NOTHING`,[node.id,FLOW_ID,COMPANY,node.type,node.x,node.cfg,node.label]);
 await db.query('INSERT INTO public.automation_connections(id,flow_id,company_id,from_node_id,to_node_id)VALUES($1,$2,$3,$4,$5)ON CONFLICT(id)DO NOTHING',[uuid(7004),FLOW_ID,COMPANY,uuid(7002),uuid(7003)]);
}
export async function readFlows(db,resource,params){
 if(!resources.has(resource))throw new Error('Risorsa automazioni non disponibile');
 const values=[COMPANY],where=['company_id=$1'];
 for(const [key,value]of params){
  if(['select','order','limit','offset'].includes(key))continue;
  if(!['id','company_id','flow_id','status','category','node_type','deleted_at','folder_id'].includes(key))throw new Error('Filtro automazioni non disponibile');
  if(value.startsWith('eq.')){values.push(value.slice(3));where.push(`"${key}"=$${values.length}`);}
  else if(value==='is.null')where.push(`"${key}" IS NULL`);
  else if(['id','flow_id'].includes(key)&&value.startsWith('in.(')&&value.endsWith(')')){const ids=value.slice(4,-1).split(',');if(ids.length>100||ids.some(id=>!isUuid(id)))throw new Error('Identificatori non validi');values.push(ids);where.push(`"${key}"=ANY($${values.length}::uuid[])`);}
  else throw new Error('Filtro automazioni non disponibile');
 }
 const limit=Number(params.get('limit')??100),offset=Number(params.get('offset')??0);if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(offset)||offset<0||offset>10000)throw new Error('Pagina automazioni non valida');
 values.push(limit,offset);return(await db.query(`SELECT * FROM public.${resource} WHERE ${where.join(' AND ')} ORDER BY id LIMIT $${values.length-1} OFFSET $${values.length}`,values)).rows;
}
export async function writeFlowSettings(db,params,body){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!fields.has(k)))throw new Error('Solo impostazioni della bozza locale; pubblicazione non disponibile');
 if([...params.keys()].some(k=>!['id','company_id','updated_at','select'].includes(k)))throw new Error('Filtro scrittura automazioni non disponibile');
 const id=params.get('id'),company=params.get('company_id'),revision=params.get('updated_at');
 if(!id?.startsWith('eq.')||!isUuid(id.slice(3))||company!=='eq.'+COMPANY||!revision?.startsWith('eq.')||!Number.isFinite(Date.parse(revision.slice(3))))throw new Error('ID, azienda e revisione correnti richiesti');
 if(!Number.isSafeInteger(body.version)||body.version<2)throw new Error('Nuova versione richiesta');
 if(body.config_json!==undefined&&(!body.config_json||typeof body.config_json!=='object'||Array.isArray(body.config_json)))throw new Error('Configurazione non valida');
 const entries=Object.entries(body),values=entries.map(([,v])=>v);values.push(id.slice(3),COMPANY,revision.slice(3),body.version-1);
 return(await db.query(`UPDATE public.automation_flows SET ${entries.map(([key],i)=>`"${key}"=$${i+1}`).join(',')},updated_at=clock_timestamp() WHERE id=$${values.length-3} AND company_id=$${values.length-2} AND updated_at=$${values.length-1}::timestamptz AND version=$${values.length} AND status='draft' RETURNING *`,values)).rows;
}
