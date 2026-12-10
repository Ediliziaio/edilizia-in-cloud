/** Local-only PostgreSQL backend. No network or cloud credentials are used here. */
import { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { readFile, mkdir } from 'node:fs/promises';

export interface LocalDatabaseError { message: string; code: string }
export interface LocalDatabaseReply<T = unknown> { data: T | null; error: LocalDatabaseError | null; count?: number }
type Row = Record<string, unknown>;
type Filter = { column: string; operator: string; value: unknown };
const migrations = [
 '20261201164026_company_openwa_isolated_sessions.sql',
 '20261201172931_company_openwa_automation_queue.sql',
 '20261201172932_company_openwa_operations.sql',
 '20261201172933_company_openwa_suppression.sql',
 '20261201180756_company_openwa_queue_media.sql',
 '20261201180824_company_openwa_optout_release.sql',
 '20261201204756_company_whatsapp_provider_automation_events.sql',
 '20261201212300_company_whatsapp_event_source_time.sql',
 '20261201215900_company_openwa_alerts_safe_updates.sql',
];
const identifier = (value: string): string => {
 if (!/^[a-z_][a-z0-9_]*$/i.test(value)) throw new Error('Invalid SQL identifier');
 return `"${value}"`;
};
function failure(error: unknown): LocalDatabaseReply {
 const e = error instanceof Error ? error as Error & { code?: string } : new Error(String(error));
 return { data: null, error: { message: e.message, code: 'code' in e && typeof e.code === 'string' ? e.code : 'LOCAL_DB_ERROR' } };
}
function bounded(value: number, label: string): number {
 if (!Number.isSafeInteger(value) || value < 0 || value > 100_000) throw new Error(`Invalid ${label}`);
 return value;
}
/** Deliberately supports flat columns only; SQL expressions/joins are rejected. */
class LocalQuery implements PromiseLike<LocalDatabaseReply> {
 private operation: 'select'|'insert'|'update'|'upsert'|'delete' = 'select';
 private fields = '*';
 private values: Row[] = [];
 private filters: Filter[] = [];
 private alternatives: Filter[][] = [];
 private sorts: { column: string; ascending: boolean; nullsFirst?: boolean }[] = [];
 private conflict?: string;
 private ignoreDuplicates = false;
 private cap?: number;
 private offset = 0;
 private cardinality: 'many'|'one'|'maybe' = 'many';
 private returning = false;
 private countRequested = false;
 private head = false;
 private execution?: Promise<LocalDatabaseReply>;
 private db: PGlite;
 private table: string;
 constructor(db: PGlite, table: string) { this.db=db; this.table=table; }
 select(fields = '*', options?: {count?: 'exact';head?: boolean}) { this.fields=fields; this.returning=true;this.countRequested=options?.count==='exact';this.head=options?.head===true;return this; }
 insert(values: Row|Row[]) {this.operation='insert';this.values=Array.isArray(values)?values:[values];return this;}
 upsert(values: Row|Row[], options?: {onConflict?: string;ignoreDuplicates?: boolean}) {this.insert(values);this.operation='upsert';this.conflict=options?.onConflict??'id';this.ignoreDuplicates=options?.ignoreDuplicates===true;return this;}
 update(values: Row) {this.operation='update';this.values=[values];return this;}
 delete() {this.operation='delete';return this;}
 private filter(column: string,operator: string,value: unknown){this.filters.push({column,operator,value});return this;}
 eq(c:string,v:unknown){return this.filter(c,'eq',v);}
 neq(c:string,v:unknown){return this.filter(c,'neq',v);}
 gt(c:string,v:unknown){return this.filter(c,'gt',v);}
 gte(c:string,v:unknown){return this.filter(c,'gte',v);}
 lt(c:string,v:unknown){return this.filter(c,'lt',v);}
 lte(c:string,v:unknown){return this.filter(c,'lte',v);}
 is(c:string,v:unknown){return this.filter(c,'is',v);}
 in(c:string,v:unknown[]){return this.filter(c,'in',v);}
 like(c:string,v:unknown){return this.filter(c,'like',v);}
 ilike(c:string,v:unknown){return this.filter(c,'ilike',v);}
 not(c:string,op:string,v:unknown){return this.filter(c,`not.${op}`,v);}
 match(values:Row){for(const [c,v] of Object.entries(values))this.eq(c,v);return this;}
 /** Basic PostgREST OR: field.operator.value, with JSON quoted strings allowed. */
 or(expression:string){
  const parts=expression.match(/(?:[^,"()]|"(?:[^"\\]|\\.)*")+/g)??[];
  if(parts.join(',')!==expression)throw new Error('Unsupported OR expression');
  this.alternatives.push(parts.map(part=>{
   const match=/^([a-z_][a-z0-9_]*)\.(eq|neq|gt|gte|lt|lte|is|like|ilike)\.(.+)$/i.exec(part);
   if(!match)throw new Error('Unsupported OR filter');
   const raw=match[3];let value:unknown=raw;
   if(raw.startsWith('"'))value=JSON.parse(raw);else if(raw==='null')value=null;else if(raw==='true'||raw==='false')value=raw==='true';
   return {column:match[1],operator:match[2],value};
  }));return this;
 }
 order(column:string,options?:{ascending?:boolean;nullsFirst?:boolean}){this.sorts.push({column,ascending:options?.ascending!==false,nullsFirst:options?.nullsFirst});return this;}
 limit(value:number){this.cap=bounded(value,'limit');return this;}
 range(from:number,to:number){this.offset=bounded(from,'offset');this.cap=bounded(to-from+1,'range');return this;}
 single(){this.cardinality='one';return this;}
 maybeSingle(){this.cardinality='maybe';return this;}
 private async execute():Promise<LocalDatabaseReply>{
  try{
   const parameters:unknown[]=[];
   const bind=(v:unknown)=>{parameters.push(v);return `$${parameters.length}`;};
   const compile=(f:Filter):string=>{
    const c=identifier(f.column),negate=f.operator.startsWith('not.'),op=negate?f.operator.slice(4):f.operator;
    let predicate:string;
    if(op==='is'){
     if(f.value!==null&&typeof f.value!=='boolean')throw new Error('IS requires null or boolean');
     predicate=`${c} IS ${f.value===null?'NULL':f.value?'TRUE':'FALSE'}`;
    }else if(op==='in'){
     if(!Array.isArray(f.value))throw new Error('IN requires an array');
     predicate=f.value.length?`${c} IN (${f.value.map(bind).join(',')})`:'FALSE';
    }else{
     const operators:Record<string,string>={eq:'=',neq:'<>',gt:'>',gte:'>=',lt:'<',lte:'<=',like:'LIKE',ilike:'ILIKE'};
     if(!operators[op])throw new Error('Unsupported filter operator');
     predicate=`${c} ${operators[op]} ${bind(f.value)}`;
    }
    return negate?`NOT (${predicate})`:predicate;
   };
   const table=`public.${identifier(this.table)}`;
   const fields=this.fields==='*'?'*':this.fields.split(',').map(s=>identifier(s.trim())).join(',');
   let sql:string;
   if(this.operation==='select')sql=`SELECT ${fields} FROM ${table}`;
   else if(this.operation==='delete')sql=`DELETE FROM ${table}`;
   else if(this.operation==='update'){
    const entries=Object.entries(this.values[0]??{});if(!entries.length)throw new Error('Empty update');
    sql=`UPDATE ${table} SET ${entries.map(([key,value])=>`${identifier(key)}=${bind(value)}`).join(',')}`;
   }else{
    if(!this.values.length)return {data:this.returning?[]:null,error:null};
    const columns=Object.keys(this.values[0]);
    if(!columns.length)throw new Error('Empty insert');
    for(const row of this.values)if(Object.keys(row).length!==columns.length||columns.some(c=>!Object.hasOwn(row,c)))throw new Error('Insert rows require matching columns');
    sql=`INSERT INTO ${table} (${columns.map(identifier).join(',')}) VALUES ${this.values.map(row=>`(${columns.map(c=>bind(row[c])).join(',')})`).join(',')}`;
    if(this.operation==='upsert'){
     const keys=(this.conflict??'id').split(',').map(s=>s.trim());
     const updates=columns.filter(c=>!keys.includes(c));
     sql+=` ON CONFLICT (${keys.map(identifier).join(',')}) ${this.ignoreDuplicates||!updates.length?'DO NOTHING':`DO UPDATE SET ${updates.map(c=>`${identifier(c)}=excluded.${identifier(c)}`).join(',')}`}`;
    }
   }
   const conditions=[...this.filters.map(compile),...this.alternatives.map(fs=>`(${fs.map(compile).join(' OR ')})`)];
   const where=conditions.length?` WHERE ${conditions.join(' AND ')}`:'';
   if((this.operation==='insert'||this.operation==='upsert')&&conditions.length)throw new Error('Filters cannot apply to inserts');
   sql+=where;
   let count:number|undefined;
   if(this.operation==='select'){
    if(this.countRequested){const counted=await this.db.query<{total:number}>(`SELECT count(*)::integer AS total FROM ${table}${where}`,parameters);count=counted.rows[0].total;}
    if(this.sorts.length)sql+=` ORDER BY ${this.sorts.map(s=>`${identifier(s.column)} ${s.ascending?'ASC':'DESC'}${s.nullsFirst===undefined?'':s.nullsFirst?' NULLS FIRST':' NULLS LAST'}`).join(',')}`;
    if(this.cap!==undefined)sql+=` LIMIT ${bind(this.cap)}`;
    if(this.offset)sql+=` OFFSET ${bind(this.offset)}`;
   }else if(this.returning)sql+=` RETURNING ${fields}`;
   const result=await this.db.query<Row>(sql,parameters);
   if(this.cardinality!=='many'&&(result.rows.length>1||(this.cardinality==='one'&&result.rows.length===0)))return {data:null,error:{message:'Expected a single row',code:'PGRST116'}};
   return {data:this.head?null:this.cardinality!=='many'?result.rows[0]??null:this.operation==='select'||this.returning?result.rows:null,error:null,...(count===undefined?{}:{count})};
  }catch(error){return failure(error);}
 }
 then<TResult1=LocalDatabaseReply,TResult2=never>(yes?:((value:LocalDatabaseReply)=>TResult1|PromiseLike<TResult1>)|null,no?:((reason:unknown)=>TResult2|PromiseLike<TResult2>)|null):PromiseLike<TResult1|TResult2>{
  this.execution??=this.execute();return this.execution.then(yes,no);
 }
}

export async function openLocalDatabase(dataDir:string){
 if(!dataDir?.trim())throw new Error('Explicit local data directory required');
 if(dataDir!==':memory:')await mkdir(dataDir,{recursive:true});
 const db=new PGlite(dataDir);
 try{
  await db.waitReady;
  // Every migration and its marker commit together. Existing instances are never reset.
  await db.transaction(async tx=>{
   await tx.exec(`
    DO $$ BEGIN
     IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
     IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
     IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
    END $$;
    CREATE TABLE IF NOT EXISTS public.companies(id uuid PRIMARY KEY,status text,name text);
    CREATE TABLE IF NOT EXISTS public.staff_permissions(company_id uuid,user_id uuid,only_assigned boolean DEFAULT false,only_my_warehouse boolean DEFAULT false,sola_lettura boolean DEFAULT false,PRIMARY KEY(company_id,user_id));
    CREATE TABLE IF NOT EXISTS public.marketing_contacts(id uuid PRIMARY KEY,company_id uuid REFERENCES companies(id),phone text,optout_whatsapp boolean DEFAULT false,marketing_consent boolean DEFAULT false,opt_out boolean DEFAULT false,deleted_at timestamptz);
    CREATE TABLE IF NOT EXISTS public.automation_trigger_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id),trigger_event text NOT NULL,entity_id text NOT NULL,entity_type text DEFAULT 'contact',payload jsonb DEFAULT '{}',processed boolean DEFAULT false,created_at timestamptz DEFAULT now());
    CREATE SCHEMA IF NOT EXISTS storage;
    CREATE TABLE IF NOT EXISTS storage.buckets(id text PRIMARY KEY,name text,public boolean);
    CREATE TABLE IF NOT EXISTS storage.objects(id uuid,bucket_id text);
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE TABLE IF NOT EXISTS public.company_openwa_local_migrations(name text PRIMARY KEY,sha256 text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now());
   `);
   for(const name of migrations){
    const sql=await readFile(new URL(`../../supabase/migrations/${name}`,import.meta.url),'utf8');
    const hash=createHash('sha256').update(sql).digest('hex');
    const previous=await tx.query<{sha256:string}>('SELECT sha256 FROM company_openwa_local_migrations WHERE name=$1',[name]);
    if(previous.rows.length){if(previous.rows[0].sha256!==hash)throw new Error(`Applied local migration changed: ${name}`);continue;}
    await tx.exec(sql);
    await tx.query('INSERT INTO company_openwa_local_migrations(name,sha256) VALUES($1,$2)',[name,hash]);
   }
   await tx.exec(`
    ALTER TABLE company_openwa_messages ADD COLUMN IF NOT EXISTS commercial_actor_id uuid;
    INSERT INTO companies(id,status,name) VALUES
    ('3f52a5ed-0b4f-4f8f-8b92-a13f3361e474','active','Solaria Edilizia'),
    ('d2000000-0000-4000-a000-000000000002','active','Demo Azienda 2') ON CONFLICT(id) DO NOTHING;
    INSERT INTO company_openwa_access(company_id,enabled,max_sessions,daily_limit,min_gap_seconds)
    SELECT id,true,1,50,5 FROM companies WHERE id IN ('3f52a5ed-0b4f-4f8f-8b92-a13f3361e474','d2000000-0000-4000-a000-000000000002') ON CONFLICT(company_id) DO NOTHING;
   `);
   // The base migration inserts capacity=0. Initialize only on the first bootstrap.
   const seeded=await tx.query('SELECT name FROM company_openwa_local_migrations WHERE name=$1',['local_seed_v1']);
   if(!seeded.rows.length){await tx.query('UPDATE company_openwa_capacity SET max_sessions=2 WHERE singleton');await tx.query('INSERT INTO company_openwa_local_migrations(name,sha256) VALUES($1,$2)',['local_seed_v1','local-seed-v1']);}
  });
 }catch(error){await db.close();throw error;}
 const admin={
  from:(table:string)=>new LocalQuery(db,table),
  rpc:async(name:string,args:Row={}):Promise<LocalDatabaseReply>=>{
   try{
    if(['commercial_service_visible_ids','commercial_openwa_context_allowed','commercial_automation_queue_guard','commercial_openwa_threads','commercial_openwa_history','commercial_openwa_visible_messages','commercial_openwa_visible_jobs','commercial_openwa_cancel_job'].includes(name)){
     // This transport-only developer database has no commercial ACL engine.
     // Never treat it as an authorization fallback for an advanced company.
     const configured=await db.query<{present:boolean}>("SELECT to_regclass('public.commercial_resource_policies') IS NOT NULL AS present");
     if(configured.rows[0].present)throw new Error('Advanced commercial resources require the full CRM backend');
     const company=String(args.p_company_id??args.p_company??'');
     if(name==='commercial_openwa_visible_jobs'){
      if(!args.p_actor)throw new Error('Authenticated local actor required');
      const rows=await db.query<Row>('SELECT id,session_id,contact_id,provider,purpose,status,attempts,max_attempts,available_at,error,created_at,finished_at,flow_id FROM company_openwa_jobs WHERE company_id=$1 ORDER BY created_at DESC,id DESC LIMIT greatest(1,least($2,100))',[company,args.p_limit]);
      return {data:rows.rows,error:null};
     }
     if(name==='commercial_openwa_cancel_job'){
      if(!args.p_actor)throw new Error('Authenticated local actor required');
      const rows=await db.query<Row>(`UPDATE company_openwa_jobs SET status='cancelled',finished_at=clock_timestamp(),updated_at=clock_timestamp(),error='Annullato da utente autorizzato' WHERE company_id=$1 AND id=$2 AND status IN('queued','paused') RETURNING id`,[company,args.p_job]);
      return {data:rows.rows.length===1,error:null};
     }
     if(name==='commercial_openwa_visible_messages'){
      if(!args.p_actor)throw new Error('Authenticated local actor required');
      const rows=await db.query<Row>(`SELECT id,session_id,chat_id,body,direction,status,contact_id,media_path,media_type,created_at
       FROM company_openwa_messages WHERE company_id=$1 AND ($2::uuid IS NULL OR contact_id=$2)
       AND (($3::text IS NULL AND $4::uuid IS NULL) OR (context_type=$3 AND context_id=$4))
       AND ($5::timestamptz IS NULL OR (created_at,id)<($5,$6::uuid))
       ORDER BY created_at DESC,id DESC LIMIT greatest(1,least($7,200))`,
       [company,args.p_contact,args.p_context_type,args.p_context_id,args.p_before,args.p_before_id,args.p_limit]);
      return {data:rows.rows,error:null};
     }
     if(name==='commercial_openwa_threads'||name==='commercial_openwa_history'){
      if(!args.p_actor)throw new Error('Authenticated local actor required');
      const {p_actor: _actor,...legacyArgs}=args;
      return await admin.rpc(name.replace('commercial_openwa_','company_openwa_'),legacyArgs);
     }
     if(name==='commercial_service_visible_ids'){
      if(args.p_table!=='company_openwa_messages'||!Array.isArray(args.p_ids)||!args.p_actor_id)throw new Error('Local visibility source unavailable');
      const rows=await db.query<{id:string}>('SELECT id FROM company_openwa_messages WHERE company_id=$1 AND id=ANY($2::uuid[])',[company,args.p_ids]);
      return {data:rows.rows.map(r=>r.id),error:null};
     }
     if(name==='commercial_openwa_context_allowed'){
      const table=args.p_kind==='job'?'company_openwa_jobs':args.p_kind==='message'?'company_openwa_messages':null;
      if(!table)throw new Error('Local source kind unavailable');
      const row=await db.query<Row>('SELECT to_jsonb(x) AS doc FROM '+identifier(table)+' x WHERE company_id=$1 AND id=$2',[company,args.p_id]);
      const doc=row.rows[0]?.doc as Row|undefined;
      const privateSource=doc&&(doc.commercial_pipeline_id||doc.commercial_calendar_id||doc.commercial_opportunity_id);
      if(doc?.flow_id){
       const flow=await db.query<{created_by:string}>('SELECT created_by FROM automation_flows WHERE company_id=$1 AND id=$2',[company,doc.flow_id]);
       if(!flow.rows[0]||flow.rows[0].created_by!==doc.actor_id)return {data:false,error:null};
      }
      return {data:!!doc&&!privateSource,error:null};
     }
     const row=await db.query<{context_json:Row}>('SELECT context_json FROM automation_queue WHERE company_id=$1 AND id=$2',[company,args.p_queue_id]);
     return {data:{allowed:row.rows.length===1&&!row.rows[0].context_json?._commercial_scope,scope:null},error:null};
    }
    if(!/^company_openwa_[a-z0-9_]+$/.test(name))throw new Error('Only local company_openwa RPCs are allowed');
    const entries=Object.entries(args);
    // Query the actual return contract, including all table/composite RPCs.
    const signatures=await db.query<{proretset:boolean;typtype:string;argnames:string[];required:number;total:number}>(`SELECT p.proretset,t.typtype,p.proargnames AS argnames,p.pronargs-p.pronargdefaults AS required,p.pronargs AS total FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_type t ON t.oid=p.prorettype WHERE n.nspname='public' AND p.proname=$1 AND p.prokind='f'`,[name]);
    const signature=signatures.rows.find(s=>entries.length>=s.required&&entries.length<=s.total&&entries.every(([key])=>s.argnames?.slice(0,s.total).includes(key)));
    if(!signature)throw new Error('Local RPC or signature not found');
    const result=await db.query<Row>(`SELECT * FROM public.${identifier(name)}(${entries.map(([key],i)=>`${identifier(key)} => $${i+1}`).join(',')})`,entries.map(([,value])=>value));
    const data=signature.proretset?result.rows:signature.typtype==='c'||signature.typtype==='p'&&Object.keys(result.rows[0]??{}).length>1?result.rows[0]??null:result.rows[0]?.[name]??null;
    return {data,error:null};
   }catch(error){return failure(error);}
  },
 };
 return {db,admin,close:()=>db.close()};
}
