import { homedir } from 'node:os';
import { renameSync } from 'node:fs';
import { createHash,randomUUID } from 'node:crypto';
import { readFileSync,readdirSync,mkdirSync,writeFileSync,existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient,type SupabaseClient } from '@supabase/supabase-js';
import { loadEnv,type Plugin } from 'vite';
import { creaDatabaseConversazioniDemo2 } from '../../src/test/helpers/conversazioniDemoDatabase';
import { totaliRigheOda } from '../../src/lib/orders/articoloAcquisto';
import { SALES_AREAS } from "../../src/lib/moduli-vendita/areas";
const moduli = new Map(Object.entries({
  rst:"ristrutturazione", bgn:"bagni", clm:"climatizzazione", ele:"elettrico",
  idr:"termoidraulico", pav:"pavimenti", pis:"piscine", tet:"tetti",
}));
const progetti = new Map([...moduli].map(([key,slug])=>[key+"_progetti",slug]));
const computi = new Set([...moduli.keys()].map(key=>key+"_computo_voci"));

import type { PGlite } from '@electric-sql/pglite';
type Riga=Record<string,unknown>;
const fonti=['conversazioni','suppliers','subappaltatori','purchase_orders','supplier_rfqs','supplier_rfq_suppliers','email_outbox','email_inbox','procurement_document_events'];
const modificabili=new Set([...progetti.keys(),...computi,'quote_builder_drafts','computo_preventivo_drafts','computo_preventivo_costi','purchase_orders','purchase_order_items','supplier_rfqs','supplier_rfq_items','supplier_rfq_suppliers','supplier_rfq_quotes','suppliers','subappaltatori','email_outbox','email_templates','conversazioni','profiles','notifications','user_notifications']);
const chiave=(r:Riga)=>String(r.id??'');
export function coincide(r:Riga,q:URLSearchParams){
 for(const [k,v]of q){if(['select','order','limit','offset','on_conflict','or','and'].includes(k))continue;
  if(v.startsWith('eq.')&&String(r[k])!==v.slice(3))return false;
  if(v.startsWith('neq.')&&String(r[k])===v.slice(4))return false;
  if(v==='is.null'&&r[k]!=null)return false;
  if(v==='not.is.null'&&r[k]==null)return false;
  if(v.startsWith('in.(')&&!v.slice(4,-1).split(',').map(x=>x.replaceAll('"','')).includes(String(r[k])))return false;
 }return true;
}
/** Only declared STABLE/IMMUTABLE RPCs can reach the hosted read backend. */
function rpcLettura(root:string){const names=new Set<string>();
 for(const f of readdirSync(resolve(root,'supabase/migrations')).filter(f=>f.endsWith('.sql')).sort()){const sql=readFileSync(resolve(root,'supabase/migrations',f),'utf8');for(const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?"?(\w+)"?\s*\([\s\S]*?\$[\w]*\$/gi)){names.delete(m[1]);if(/\b(stable|immutable)\b/i.test(m[0]))names.add(m[1]);}}
 return names;
}
export function ufficioLocale():Plugin{return {name:'official-app-local-copy',apply:'serve',configureServer(server){
 if(process.env.VITE_UFFICIO_LOCAL_COPY!=='1')return;
 const env=loadEnv(server.config.mode,server.config.root,'VITE_');const base=process.env.VITE_SUPABASE_URL||env.VITE_SUPABASE_URL;const key=process.env.VITE_SUPABASE_PUBLISHABLE_KEY||env.VITE_SUPABASE_PUBLISHABLE_KEY;
 if(!base||!key)throw Error('Configurazione pubblica mancante per la copia locale');
 const safeRpc=rpcLettura(server.config.root);
 for(const name of ['conversazioni_lista','conversazione_timeline','scheda_email_inviate','conversazioni_cerca','conversazione_dettagli_invio'])safeRpc.add(name);
 type Sessione={userId:string;client:SupabaseClient;demo:Set<string>;shadow:Map<string,Map<string,Riga>>;db?:PGlite;dbCompany?:string;dbLoading?:Promise<void>};
 const sessions=new Map<string,Promise<Sessione>>();
 const directory=resolve(server.config.root,'work/ufficio-local-copy');mkdirSync(directory,{recursive:true,mode:0o700});
 const audit=(s:Sessione,table:string,rows:Riga[])=>writeFileSync(resolve(directory,`${s.userId}-${table}.json`),JSON.stringify(rows),{mode:0o600});
 async function sessione(token:string){const hash=createHash('sha256').update(token).digest('hex');if(!sessions.has(hash)){
  const promise=(async()=>{const client=createClient(base,key,{global:{headers:{Authorization:token}},auth:{persistSession:false,autoRefreshToken:false}});const {data,error}=await client.auth.getUser(token.replace(/^Bearer\s+/i,''));if(error||!data.user)throw Error('Accedi al gestionale per aprire la copia locale.');const {data:companies,error:ce}=await client.from('companies').select('id,name').ilike('name','Demo Azienda 2%');if(ce||!companies?.length)throw Error('Demo Azienda 2 non è accessibile con questo account.');const shadow=new Map<string,Map<string,Riga>>();for(const table of modificabili){const file=resolve(directory,`${data.user.id}-${table}.json`);if(existsSync(file)){const rows=JSON.parse(readFileSync(file,'utf8')) as Riga[];shadow.set(table,new Map(rows.map(r=>[chiave(r),r])));}}return {userId:data.user.id,client,demo:new Set(companies.map(c=>String(c.id))),shadow} as Sessione;})();sessions.set(hash,promise);promise.catch(()=>sessions.delete(hash));
 }return sessions.get(hash)!;}
 const originalHeaders=(token:string)=>({apikey:key,authorization:token});
 async function leggi(path:string,token:string){return fetch(`${base}${path}`,{headers:originalHeaders(token)});}
 async function importa(s:Sessione,table:string,rows:Riga[]){if(!s.db||!fonti.includes(table))return;
  const {rows:fields}=await s.db.query<{column_name:string}>('select column_name from information_schema.columns where table_schema=\'public\' and table_name=$1',[table]);const cols=fields.map(f=>f.column_name);
  for(const row of rows){if(table==='conversazioni')await s.db.query('delete from conversazioni where company_id=$1 and entita_tipo=$2 and entita_id=$3',[row.company_id,row.entita_tipo,row.entita_id]);const picked=Object.fromEntries(cols.filter(c=>c in row).map(c=>[c,row[c]]));if(cols.includes('id')&&'id'in row)await s.db.query(`delete from ${table} where id=$1`,[row.id]);await s.db.query(`insert into ${table}(${cols.filter(c=>c in picked).join(',')}) select ${cols.filter(c=>c in picked).join(',')} from jsonb_populate_record(null::${table},$1::jsonb)`,[JSON.stringify(picked)]);}
 }
 async function snapshot(s:Sessione,company:string){if(!s.demo.has(company))throw Error('Le prove sono consentite solo in Demo Azienda 2.');if(s.dbCompany===company&&s.db)return;if(s.dbLoading)return s.dbLoading;
  s.dbLoading=(async()=>{s.db=await creaDatabaseConversazioniDemo2();await s.db.exec('reset role');for(const table of fonti)await s.db.exec(`truncate ${table}`);await s.db.exec('alter table email_outbox disable trigger user');
   for(const table of fonti){let rows:Riga[]=[];
    if(table==='supplier_rfq_suppliers'){const ids=(await s.db.query<{id:string}>('select id from supplier_rfqs')).rows.map(r=>r.id);if(ids.length){const {data,error}=await s.client.from(table).select('*').in('rfq_id',ids).limit(5000);if(error)throw error;rows=data??[];}}
    else{const {data,error}=await s.client.from(table).select('*').eq('company_id',company).limit(5000);if(error)throw error;rows=data??[];}
    await importa(s,table,rows);
   }
   for(const table of fonti){const changes=s.shadow.get(table);if(changes)await importa(s,table,[...changes.values()].filter(r=>r.company_id===company&&!r.__deleted));}
   await s.db.exec(`alter table email_outbox enable trigger user;grant insert,update,delete on email_outbox to authenticated;grant delete on conversazioni to authenticated;create policy local_email_insert on email_outbox for insert to authenticated with check(company_id=current_setting('test.company')::uuid);create policy local_email_update on email_outbox for update to authenticated using(company_id=current_setting('test.company')::uuid) with check(company_id=current_setting('test.company')::uuid);create policy local_email_delete on email_outbox for delete to authenticated using(company_id=current_setting('test.company')::uuid);set role authenticated;`);await s.db.query("select set_config('test.company',$1,false)",[company]);s.dbCompany=company;
  })();try{await s.dbLoading;}catch(e){if(s.db)await s.db.close();s.db=undefined;s.dbCompany=undefined;throw e;}finally{s.dbLoading=undefined;}
 }
 server.httpServer?.once('close',()=>{for(const pending of sessions.values())void pending.then(s=>s.db?.close()).catch(()=>{});});
 server.middlewares.use('/__ufficio-locale',async(req,res)=>{
  res.setHeader('content-type','application/json');res.setHeader('cache-control','no-store');
  try{
   if(req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`)throw Error('Origine non consentita');
   const token=req.headers.authorization;if(!token)throw Error('Accedi al gestionale');const s=await sessione(token);
   const url=new URL(req.url??'/','http://localhost');const parts=url.pathname.split('/').filter(Boolean);let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>4_000_000)throw Error('Richiesta troppo grande');}const body=raw?JSON.parse(raw):null;
   // Versioni esplicite, condivise solo tra editor autorizzati di questa copia.
   const verificaStudio=async(company:string)=>{
    if(!s.demo.has(company))throw Error('Seleziona Demo Azienda 2');
    const check=await s.client.rpc('has_permission_for_company',{_user_id:s.userId,_permission:'can_edit_settings_pricing',_company_id:company});
    if(check.error||check.data!==true)throw Error('Permesso di modifica dei modelli non verificato');
   };
   const studioFile=(id:string)=>{
    const dir=resolve(homedir(),'.eic-ufficio-locale','studio');
    mkdirSync(dir,{recursive:true,mode:0o700});
    return resolve(dir,createHash('sha256').update(base+'|'+id).digest('hex')+'.json');
   };
   const scrivi=(file:string,data:unknown)=>{
    const tmp=file+'.'+randomUUID();
    writeFileSync(tmp,JSON.stringify(data),{mode:0o600});renameSync(tmp,file);
   };
   if(url.pathname==='/rest/v1/rpc/studio_versioni_locali'&&req.method==='POST'){
    const {company,id,versione}=body;
    await verificaStudio(company);
    if(typeof id!=='string'||!id.startsWith(company+':')||id.length>350)throw Error('Modello non valido');
    const file=studioFile('storia:'+id);
    const list=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):[];
    if(versione!=null){
      if(typeof versione.nome!=='string'||!versione.nome.trim()||versione.nome.length>70||
         !versione.campi||typeof versione.campi!=='object'||Array.isArray(versione.campi)||raw.length>180000)
        throw Error('Verifica nome e dimensioni della versione.');
      list.unshift({nome:versione.nome,campi:versione.campi,data:new Date().toISOString(),autore:s.userId});
      scrivi(file,list.slice(0,20));
    }
    res.end(JSON.stringify(list.slice(0,20)));return;
   }
   if(parts[0]==='storage'){
    const buckets=new Set(['email-attachments','order-attachments','whatsapp-media','openwa-media','company-openwa-media','messaging-attachments']);
    if(parts[4]==='fv-progetti' && s.demo.has(parts[5]) && parts.length===8 &&
       /^[a-f0-9-]{36}$/i.test(parts[6]) && /^\d+-[\w.-]+-vendita\.html$/.test(parts[7]) &&
       !parts[7].includes('..') && body?.expiresIn<=300) buckets.add('fv-progetti');
    if(parts[4]==='quote-template-assets' &&s.demo.has(parts[5])&&parts.length>=7&&parts.slice(6).every(p=>/^[\w.-]+$/.test(p)&&!p.includes('..')))buckets.add('quote-template-assets');
    if(req.method!=='POST'||parts[1]!=='v1'||parts[2]!=='object'||parts[3]!=='sign'||!buckets.has(parts[4])||parts.length<6||!Number.isInteger(body?.expiresIn)||body.expiresIn<1||body.expiresIn>3600||body.transform)throw Error('Nella copia locale sono consentiti solo i collegamenti di lettura ai file.');
    // Signing is a read operation: the caller's existing Storage RLS checks the path.
    const remote=await fetch(`${base}${url.pathname}${url.search}`,{method:'POST',headers:{...originalHeaders(token),'content-type':'application/json'},body:JSON.stringify({expiresIn:body.expiresIn})});res.statusCode=remote.status;res.end(await remote.text());return;
   }
   if(parts[0]==='rest'&&parts[2]==='rpc'){
    const name=parts[3];
    if(name==='set_active_company'){if(body.p_company_id&&!s.demo.has(body.p_company_id))throw Error('In copia locale scegli Demo Azienda 2');res.end('null');return;}
    if(name==='computo_preventivo_salva_progressivo'){
     if(!s.demo.has(body.p_company_id))throw Error('Le prove sono consentite solo in Demo Azienda 2');
     const remote=await leggi('/rest/v1/computo_preventivo_drafts?select=*&id=eq.'+encodeURIComponent(body.p_id)+'&company_id=eq.'+encodeURIComponent(body.p_company_id),token);if(!remote.ok)throw Error('Bozza non accessibile');
     const source=(await remote.json() as Riga[])[0];const map=s.shadow.get('computo_preventivo_drafts')??new Map<string,Riga>();const current=map.get(body.p_id)??source;
     if((current?.revision??0)!==body.p_revision){res.statusCode=409;res.end(JSON.stringify({message:'La copia locale è stata modificata. Riapri la bozza.',code:'40001'}));return;}
     const updated_at=new Date().toISOString();const next={...current,id:body.p_id,company_id:body.p_company_id,revision:body.p_revision+1,payload:body.p_payload,total:body.p_total,updated_at};map.set(body.p_id,next);s.shadow.set('computo_preventivo_drafts',map);
     if(body.p_costi!==null){const costs=s.shadow.get('computo_preventivo_costi')??new Map<string,Riga>();costs.set(body.p_id,{id:body.p_id,draft_id:body.p_id,company_id:body.p_company_id,costi:body.p_costi});s.shadow.set('computo_preventivo_costi',costs);audit(s,'computo_preventivo_costi',[...costs.values()]);}
     audit(s,'computo_preventivo_drafts',[...map.values()]);res.end(JSON.stringify({id:next.id,revision:next.revision,updated_at}));return;
    }
    if(name==='genera_codice_progetto' && [...moduli.values()].includes(body.p_modulo)){
     if(!s.demo.has(body.p_company_id)) throw Error('Seleziona Demo Azienda 2');
     res.end(JSON.stringify('LOCALE-'+body.p_modulo.toUpperCase()+'-'+randomUUID().slice(0,8).toUpperCase()));return;
    }
    if(name==='computo_salva_atomico' && moduli.has(body.p_prefisso)){
     const tabProgetti=body.p_prefisso+'_progetti', tabVoci=body.p_prefisso+'_computo_voci';
     const projects=s.shadow.get(tabProgetti);
     const project=projects?.get(body.p_progetto_id);
     if(!project || project.__deleted || !s.demo.has(String(project.company_id)) || !Array.isArray(body.p_righe)) throw Error('Serve una bozza locale');
     const items=new Map(s.shadow.get(tabVoci));
     for(const [id,row] of items) if(row.progetto_id===project.id) items.delete(id);
     for(const row of body.p_righe){
      if(row.company_id!==project.company_id || row.progetto_id!==project.id) throw Error('Riga estranea al preventivo');
      const id=randomUUID();items.set(id,{...row,id});
     }
     const {totale,totale_imponibile}=body.p_totali;
     if(!Number.isFinite(totale)||!Number.isFinite(totale_imponibile)) throw Error('Totali non validi');
     Object.assign(project,{totale,totale_imponibile,updated_at:new Date().toISOString()});
     s.shadow.set(tabVoci,items);
     audit(s,tabVoci,[...items.values()]);
     audit(s,tabProgetti,[...projects!.values()]);
     res.end('null');return;
    }
    if(name==='generate_quote_number'){res.end(JSON.stringify(`LOCALE-${Date.now()}`));return;}
    if(['conversazioni_partner','conversazioni_partner_messaggi','conversazioni_partner_sommari'].includes(name)){await snapshot(s,body.p_company_id);const args=name==='conversazioni_partner_sommari'?[body.p_company_id,JSON.stringify(body.p_persone)]:name==='conversazioni_partner'?[body.p_company_id,body.p_cerca??'',body.p_offset??0,body.p_tipo??null]:[body.p_company_id,body.p_tipo,body.p_id,body.p_documento_tipo??null,body.p_documento_id??null,body.p_offset??0];const query=name==='conversazioni_partner_sommari'?'select * from conversazioni_partner_sommari($1,$2)':name==='conversazioni_partner'?'select * from conversazioni_partner($1,$2,$3,$4)':'select conversazioni_partner_messaggi($1,$2,$3,$4,$5,$6) value';const {rows}=await s.db!.query<Riga>(query,args);res.end(JSON.stringify(name!=='conversazioni_partner_messaggi'?rows:rows[0].value));return;}
    if(!safeRpc.has(name))throw Error(`Funzione ${name}: nessuna operazione online nella copia locale.`);
    const remote=await fetch(`${base}${url.pathname}${url.search}`,{method:'POST',headers:{...originalHeaders(token),'content-type':'application/json'},body:raw});if(!remote.ok)console.error('[ufficio-locale-lettura]',name,remote.status,(await remote.clone().text()).slice(0,250));res.statusCode=remote.status;
    if(name==='conversazioni_lista'&&remote.ok){const rows=await remote.json() as Riga[];for(const row of rows){const overlay=[...s.shadow.get('conversazioni')?.values()??[]].find(c=>c.company_id===body.p_company_id&&c.entita_tipo===row.entita_tipo&&c.entita_id===row.entita_id);if(overlay){row.stato=overlay.stato??row.stato;row.assegnato_a=overlay.assegnato_a??null;if(overlay.last_read_at&&String(overlay.last_read_at)>=String(row.ultimo_ts))row.non_letti=0;}}res.end(JSON.stringify(rows));return;}
    res.end(await remote.text());return;
   }
   if(parts[0]==='functions'){
    if(parts[2]==='manage-totp'&&body?.action==='status'){const remote=await fetch(`${base}${url.pathname}`,{method:'POST',headers:{...originalHeaders(token),'content-type':'application/json'},body:raw});res.statusCode=remote.status;res.end(await remote.text());return;}
    if(parts[2]==='track-user-session'){res.end(JSON.stringify({success:true,local_only:true}));return;}
    if(parts[2]==='company-openwa'&&body?.action==='status'){res.end(JSON.stringify({enabled:false,history_allowed:false,sessions:[]}));return;}
    if(parts[2]==='email-send'){
     const rows=s.shadow.get('email_outbox');const row=rows?.get(body.outbox_id);if(!row)throw Error('Bozza non presente nella copia locale');row.status='sent';row.sent_at=new Date().toISOString();await snapshot(s,String(row.company_id));await importa(s,'email_outbox',[row]);audit(s,'email_outbox',[...rows!.values()]);res.end(JSON.stringify({ok:true,local_only:true}));return;
    }
    throw Error('Questa funzione è disattivata nella copia locale: nessun invio o modifica online.');
   }
   if(parts[0]!=='rest'||parts.length!==3)throw Error('Operazione non disponibile nella copia locale');const table=parts[2];
   const studio=table==='modelli_libreria_azienda'||table==='computo_modelli';
   const computo=table==='computo_modelli';
   const azienda=String(body?.company_id??url.searchParams.get('company_id')?.match(/^eq\.(.+)$/)?.[1]??'');
   const fileModelli=()=>studioFile(s.userId+':'+azienda+':'+table);
   const locali=():Riga[]=>existsSync(fileModelli())?JSON.parse(readFileSync(fileModelli(),'utf8')):[];
   if(studio&&req.method==='POST'){
     await verificaStudio(azienda);
     if(computo ? !body.impostazioni : !body.contenuto||!/^eic:(local-module-template|module-document|full-[a-z]+-module):v1:/.test(body.chiave)||body.chiave.split(':')[3]!==azienda)
       throw Error('Modello incompatibile con questa azienda');
     const rows=locali();
     const old=rows.find(r=>r.chiave===body.chiave);
     if(!computo&&old&&String(old.salvato_il)>body.salvato_il)throw Error('Esiste una copia locale più recente');
     scrivi(fileModelli(),computo?[body]:[...rows.filter(r=>r.chiave!==body.chiave),body]);
     res.end('null');return;
   }
   if(req.method==='GET'||req.method==='HEAD'){
    const remote=await leggi(url.pathname+url.search,token);let data:unknown;try{data=await remote.json();}catch{data=[];}
    if(!remote.ok&&remote.status!==406){console.error('[ufficio-locale-lettura]',table,remote.status,(data as {message?:string})?.message);res.statusCode=remote.status;res.end(JSON.stringify(data));return;}
    let rows:Riga[]=Array.isArray(data)?data:(remote.ok&&data&&typeof data==='object'?[data as Riga]:[]);
    if(studio&&s.demo.has(azienda)){
     const col=url.searchParams.get('select')?.split(',').map(k=>k.trim());
     for(const row of locali()){
      if(!coincide(row,url.searchParams))continue;
      rows=rows.filter(r=>!computo&&r.chiave!==row.chiave);
      rows.push(col&&!col.includes('*')?Object.fromEntries(col.map(k=>[k,row[k]])):row);
     }
    }
    const changes=s.shadow.get(table);if(changes){const byId=new Map(rows.map(r=>[chiave(r),r]));for(const row of changes.values()){if(row.__deleted){byId.delete(chiave(row));continue;}if(coincide(row,url.searchParams))byId.set(chiave(row),{...byId.get(chiave(row)),...row});else byId.delete(chiave(row));}rows=[...byId.values()];}
    const single=String(req.headers.accept).includes('vnd.pgrst.object');res.statusCode=200;res.setHeader('content-range',`0-${Math.max(0,rows.length-1)}/${rows.length}`);res.end(JSON.stringify(single?rows[0]??null:rows));return;
   }
   if(computi.has(table)) throw Error('Usa il salvataggio del computo');
   if(progetti.has(table)){
    const modulo=progetti.get(table);
    if(req.method==='POST'){
     const model=body?.modello_snapshot;
     if(Array.isArray(body) || 'id' in body || model?.version!==1 || (model.modulo!==undefined && model.modulo!==modulo) ||
       !SALES_AREAS.some(area=>area.sourceModule===modulo && area.interventions.some(i=>i.id===model.modelId)) ||
       model.companyId!==body.company_id ||
       model.template?.company_id!==body.company_id || model.template?.pdf_blocchi?.modulo_intervento!==model.modelId ||
       !s.demo.has(body.company_id)) throw Error('Servono modello e azienda demo coerenti');
     Object.assign(body,{created_by:s.userId,updated_at:new Date().toISOString(),totale:0,totale_imponibile:0});
    }else{
     const id=url.searchParams.get('id')?.match(/^eq\.(.+)$/)?.[1];
     const project=id && s.shadow.get(table)?.get(id);
     if(!project || project.__deleted || !s.demo.has(String(project.company_id)) || (body?.id!==undefined && body.id!==id) ||
       (body?.modello_snapshot!==undefined && JSON.stringify(body.modello_snapshot)!==JSON.stringify(project.modello_snapshot)) ||
       body?.company_id!==undefined && body.company_id!==project.company_id) throw Error('Solo bozze locali');
    }
   }
   if(!modificabili.has(table))throw Error('Modifica non supportata nella copia locale');
   let rows:Riga[]=[];
   if(req.method==='PATCH'||req.method==='DELETE'){const readUrl=new URL(url);readUrl.searchParams.set('select','*');const r=await leggi(readUrl.pathname+readUrl.search,token);if(!r.ok)throw Error('Record non accessibile');rows=await r.json();const shadow=s.shadow.get(table);if(shadow){const all=new Map(rows.map(r=>[chiave(r),r]));for(const r of shadow.values())if(coincide(r,url.searchParams))all.set(chiave(r),r);rows=[...all.values()];}rows=rows.map(r=>({...r,...body,...(req.method==='DELETE'?{__deleted:true}:{})}));}
   else if(req.method==='POST')rows=(Array.isArray(body)?body:[body]).map(r=>{const previous=table==='conversazioni'?[...s.shadow.get(table)?.values()??[]].find(v=>v.company_id===r.company_id&&v.entita_tipo===r.entita_tipo&&v.entita_id===r.entita_id):null;return {id:randomUUID(),created_at:new Date().toISOString(),...previous,...r};});else throw Error('Metodo non supportato');
   for(const row of rows){let company=String(row.company_id??'');if(!company&&row.purchase_order_id){const {data}=await s.client.from('purchase_orders').select('company_id').eq('id',row.purchase_order_id).single();company=String(data?.company_id??'');}if(!s.demo.has(company)&&!(table==='profiles'&&row.id===s.userId))throw Error('Le modifiche locali sono consentite solo su Demo Azienda 2');
    if(table==='purchase_order_items'){const t=totaliRigheOda([row as unknown as Parameters<typeof totaliRigheOda>[0][number]]);row.line_total=t.imponibile;row.vat_amount=t.iva;}
    if(table==='email_outbox'||table==='conversazioni'){await snapshot(s,company);if(table==='conversazioni'){const found=await s.db!.query<Riga>('select * from conversazioni where company_id=$1 and entita_tipo=$2 and entita_id=$3',[company,row.entita_tipo,row.entita_id]);const current=found.rows[0];if(current)Object.assign(row,{...current,...row,id:current.id});}await importa(s,table,[row]);}
    const map=s.shadow.get(table)??new Map<string,Riga>();map.set(chiave(row),row);s.shadow.set(table,map);
   }
   audit(s,table,[...s.shadow.get(table)?.values()??[]]);
   if(table==='purchase_order_items')for(const parent of new Set(rows.map(r=>String(r.purchase_order_id)))){
    const response=await leggi('/rest/v1/purchase_order_items?select=*&purchase_order_id=eq.'+encodeURIComponent(parent),token);if(!response.ok)throw Error('Non posso ricalcolare le righe dell’ordine');
    const items=new Map<string,Riga>((await response.json() as Riga[]).map(r=>[chiave(r),r]));for(const r of s.shadow.get(table)?.values()??[])if(r.purchase_order_id===parent){if(r.__deleted)items.delete(chiave(r));else items.set(chiave(r),r);}
    const totals=totaliRigheOda([...items.values()] as unknown as Parameters<typeof totaliRigheOda>[0]);const parents=s.shadow.get('purchase_orders')??new Map<string,Riga>();const company=rows.find(r=>r.purchase_order_id===parent)?.company_id??[...s.demo][0];parents.set(parent,{...parents.get(parent),id:parent,company_id:company,subtotal:totals.imponibile,vat_total:totals.iva,total:totals.totale});s.shadow.set('purchase_orders',parents);audit(s,'purchase_orders',[...parents.values()]);
   }
   res.statusCode=200;const single=String(req.headers.accept).includes('vnd.pgrst.object');res.end(JSON.stringify(single?rows[0]??null:rows));
  }catch(e){console.error('[ufficio-locale]',req.url?.split('?')[0],e instanceof Error?e.message:JSON.stringify(e));res.statusCode=400;res.end(JSON.stringify({message:e instanceof Error?e.message:'Errore nella copia locale',code:'LOCAL_COPY'}));}
 });
},transformIndexHtml(html){if(process.env.VITE_UFFICIO_LOCAL_COPY!=='1')return html;return html.replace('</body>','<div style="position:fixed;bottom:0;left:0;right:0;z-index:2147483647;padding:4px;text-align:center;background:#fffbeb;color:#92400e;font:12px system-ui">Copia locale · Demo Azienda 2 · I salvataggi di prova non modificano i dati online</div></body>');}};}
