import {COMPANY,ACTOR} from './fixture.mjs';
const fields=new Set(['planned_start','source_kind','source_id','title','notes','status','priority','category','assigned_to','due_date','completed_at','estimated_hours','actual_hours','sort_order']);
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export async function writeTask(db,method,params,body,actor=ACTOR,assignees=[actor],projects=[]){
 if(!['POST','PATCH'].includes(method)||!body||typeof body!=='object'||Array.isArray(body))throw new Error('Scrittura locale non supportata');
 // Il modulo completo invia anche i campi facoltativi non usati nella demo.
 body={...body};
 for(const k of ['ufficio_id','order_id','contact_id','stock_item_id','opportunity_id','ticket_id','cost_id','recurrence_rule','recurrence_end_date']){
   if(body[k]===null)delete body[k];
 }
 if(body.order_id && projects.some(p=>p.id===body.order_id)){
   if(body.office_stage==='altro')delete body.office_stage;
   if(body.activity_scope==='ufficio')delete body.activity_scope;
 }
 const allowed=k=>(k==='internal_project_id'&&actor===ACTOR&&(body[k]===null||uuid(body[k])))||fields.has(k)||(k==='order_id'&&projects.some(p=>p.id===body.order_id));
 if(body.is_recurring===false)delete body.is_recurring;
 if(body.activity_scope==='generale')delete body.activity_scope;
 const assigned=params.get('assigned_to');
 if(params.has('assigned_to')){
   if(params.get('assigned_to')!=='eq.'+actor||actor===ACTOR)throw Error('Destinatario non valido');
   params=new URLSearchParams(params);params.delete('assigned_to');
 }
 const id=params.get('id');
 if([...params.keys()].some(k=>!['id','company_id','updated_at','select','order_id'].includes(k)))throw new Error('Filtro scrittura locale non supportato');
 const expected=params.get('updated_at');
 if(expected!==null&&(!expected.startsWith('eq.')||!Number.isFinite(Date.parse(expected.slice(3)))))throw new Error('Revisione non valida');
 if(params.has('company_id')&&params.get('company_id')!=='eq.'+COMPANY)throw new Error('Azienda non autorizzata');
 if(method==='PATCH'&&(!id?.startsWith('eq.')||!uuid(id.slice(3))))throw new Error('Serve una sola attività');
 if(body.company_id!==undefined&&body.company_id!==COMPANY)throw new Error('Azienda non autorizzata');
 if(body.created_by!==undefined&&body.created_by!==actor)throw new Error('Autore non autorizzato');
 if(Object.keys(body).some(k=>!allowed(k)&&!['company_id','created_by'].includes(k)))throw new Error('Campo non disponibile nel collaudo');
 const entries=Object.entries(body).filter(([k])=>allowed(k));if(!entries.length)throw new Error('Nessuna modifica');
 if(method==='POST'&&(typeof body.title!=='string'||!body.title.trim()))throw new Error('Titolo richiesto');
 if(body.title!==undefined&&(typeof body.title!=='string'||!body.title.trim()||body.title.length>500))throw new Error('Titolo non valido');
 if(body.assigned_to!==undefined&&body.assigned_to!==null&&!assignees.includes(body.assigned_to))throw new Error('Assegnatario non disponibile');
 if(body.status!==undefined&&!['da_fare','in_corso','in_revisione','in_attesa','completata'].includes(body.status))throw new Error('Stato locale non configurato');
 if(body.priority!==undefined&&!['bassa','normale','alta','urgente'].includes(body.priority))throw new Error('Priorità non valida');
 const values=entries.map(([,v])=>v);
 if(method==='POST'){
  const keys=['id','company_id','created_by',...entries.map(([k])=>k)];values.unshift(crypto.randomUUID(),COMPANY,actor);
  return (await db.query(`INSERT INTO public.tasks(${keys.map(k=>`"${k}"`).join(',')})VALUES(${values.map((_,i)=>'$'+(i+1)).join(',')})RETURNING *`,values)).rows;
 }
 values.push(id.slice(3),COMPANY);let predicate=`id=$${values.length-1} AND company_id=$${values.length}`;for(const col of ['order_id','assigned_to']){
 const filter=col==='assigned_to'?assigned:params.get(col);
 if(filter!==null){
 if(!filter.startsWith('eq.')||!uuid(filter.slice(3)))throw Error('Filtro non valido');
 values.push(filter.slice(3));predicate+=' AND '+col+'=$'+values.length;
 }
 }
 if(expected!==null)values.push(expected.slice(3));return(await db.query(`UPDATE public.tasks SET ${entries.map(([k],i)=>`"${k}"=$${i+1}`).join(',')},updated_at=clock_timestamp() WHERE ${predicate}${expected===null?'':` AND updated_at=$${values.length}::timestamptz`} RETURNING *`,values)).rows;
}
