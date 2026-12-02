/** Native PostgreSQL17 local-only synthetic acceptance. Never connects to an application database. */
import assert from 'node:assert/strict';
import {randomUUID}from'node:crypto';
import {startQaCluster}from'./test-ciclo-passivo-pg-driver.mjs';
import{setup,identity,copy,ids,prefixes,migration}from'../src/test/fixtures/preventivi-progressivi-fixture.mjs';
import{readFileSync,writeFileSync,mkdirSync}from'node:fs';import{createHash}from'node:crypto';
const cluster=startQaCluster(),a=cluster.connect(),b=cluster.connect();let checks=0;
try{
 const exec=a.exec.bind(a);a.exec=async(sql)=>{try{return await exec(sql);}catch(e){console.error("QA SQL failure",sql.slice(0,250)+"\nEND:\n"+sql.slice(-500));throw e;}};
 await setup(a);await identity(b);
 await a.query('update public.quote_items set analisi_riga_id=null where id=$1',[ids.row]);
 const sourceBefore=(await a.query('select to_jsonb(q)j from public.quotes q where id=$1',[ids.source])).rows[0].j;
 await a.exec('begin');const first=await copy(a);let settled=false;
 const second=copy(b).then(r=>{settled=true;return r;});
 let waiting=false;for(let i=0;i<100;i++){const r=await a.query("select exists(select 1 from pg_locks where locktype='advisory'and not granted)waiting");if(r.rows[0].waiting){waiting=true;break;}await new Promise(r=>setTimeout(r,10));}
 assert.equal(waiting,true);assert.equal(settled,false);checks++;
 await a.exec('commit');const repeated=await second;assert.equal(repeated.id,first.id);assert.equal(repeated.riusata,true);checks++;
 assert.equal((await copy(a)).id,first.id);checks++; // response lost after COMMIT: replay same nonce
 const clone=(await a.query('select to_jsonb(q)j from public.quotes q where id=$1',[first.id])).rows[0].j;
 assert.equal(clone.status,'bozza');assert.equal(clone.signature_token,null);assert.equal(clone.contratto_firmato,null);assert.equal(clone.custom_field_values.prova_firma,undefined);checks++;
 assert.deepEqual((await a.query('select to_jsonb(q)j from public.quotes q where id=$1',[ids.source])).rows[0].j,sourceBefore);checks++;
 assert.equal((await a.query('select count(*)::int n from public.quote_items where quote_id=$1',[first.id])).rows[0].n,1);checks++;
 assert.equal((await a.query('select analisi_riga_id from public.quote_items where quote_id=$1',[first.id])).rows[0].analisi_riga_id,ids.row);checks++;
 await assert.rejects(copy(a,{options:{mantieniCliente:false}}),e=>e.code==='22023');checks++;
 for(const type of ['ristrutturazione','bagni','tetti','climatizzazione','elettrico','termoidraulico','pavimenti','piscine','computo']){
  const prefix={ristrutturazione:'rst',bagni:'bgn',climatizzazione:'clm',elettrico:'ele',termoidraulico:'idr',pavimenti:'pav',piscine:'pis'}[type];
  const frozen={version:1,modulo:type,modelId:'synthetic-model',companyId:ids.company,capturedAt:'2026-12-01T10:00:00Z',template:{titolo:'Frozen source template',testo:'Original conditions'}};
  if(prefix)await a.query(`update public.${prefix}_progetti set modello_snapshot=$1 where id=$2`,[frozen,ids.source]);
  const r=await copy(a,{type,request:randomUUID()});assert.ok(r.id);assert.equal((await copy(a,{type,request:randomUUID()})).riusata,false);checks++;
  if(prefix){assert.deepEqual((await a.query(`select modello_snapshot from public.${prefix}_progetti where id=$1`,[r.id])).rows[0].modello_snapshot,frozen);checks++;}
 }
 await identity(b,{edit:false});await assert.rejects(copy(b),e=>e.code==='42501');checks++;
 await identity(b,{company:ids.other});await assert.rejects(copy(b),e=>e.code==='42501');checks++;
 await identity(b,{cost:false});await assert.rejects(copy(b,{request:randomUUID(),options:{conAnalisiCosti:true}}),e=>e.code==='42501');checks++;
 // A real SQL failure after parent insertion rolls all its writes and ledger back.
 await a.exec('reset role');await a.exec(`create function public.qa_fail_child()returns trigger language plpgsql as $$begin if current_setting('qa.fail',true)='true'then raise exception 'Injected row failure';end if;return new;end$$;create trigger qa_fail before insert on public.quote_items for each row execute function public.qa_fail_child()`);await identity(a);
 const request=randomUUID();const before=(await a.query('select count(*)::int n from public.quotes')).rows[0].n;
 await a.query("select set_config('qa.fail','true',false)");await assert.rejects(copy(a,{request}));await a.query("select set_config('qa.fail','false',false)");assert.equal((await a.query('select count(*)::int n from public.quotes')).rows[0].n,before);checks++;
 const recovered=await copy(a,{request});assert.ok(recovered.id);checks++;
 // New public JSON rejects private metadata; pending quantities stay SQL NULL.
 for(const p of prefixes){
  await assert.rejects(a.query(`update public.${p}_computo_voci set progressione_dati='{"version":1,"costo":{"stato":"confermato"}}'where id=$1`,[ids.row]),e=>e.code==='23514');
  assert.equal((await a.query(`select quantita from public.${p}_computo_voci where id=$1`,[ids.row])).rows[0].quantita,null);checks++;
 }

 // Atomic save of public progression and private cost states on all eight native editors.
 const progressive={version:1,quantita:{stato:'attesa_misura'},materiale:{stato:'da_definire'},vendita:{stato:'confermato'},trattamento:'normale',partecipazione:'inclusa',basePrezzo:'misura'};
 const costState={stato:'attesa_fornitore',motivo:'Synthetic private cost reason'};
 for(const prefix of prefixes){
  const row={analisi_riga_id:ids.row,descrizione:'Synthetic progressive',quantita:null,prezzo_unitario:10,costo_materiali:null,costo_manodopera:null,progressione_dati:progressive,progressione_costo:costState};
  await a.query('select public.computo_salva_atomico($1,$2,$3,$4)',[prefix,ids.source,JSON.stringify([row]),{totale_imponibile:0,totale:0}]);
  const saved=(await a.query(`select to_jsonb(v)j from public.${prefix}_computo_voci v where progetto_id=$1`,[ids.source])).rows[0].j;
  assert.equal(saved.quantita,null);assert.equal(saved.costo_materiali,null);assert.deepEqual(saved.progressione_dati,progressive);assert.equal(saved.progressione_costo,undefined);checks++;
 }
 const privateRows=(await a.query('select dati from public.preventivo_analisi_costi where documento_id=$1',[ids.source])).rows;
 assert.equal(privateRows.length,8);assert.ok(privateRows.every(r=>r.dati.progressioneCosti[ids.row].motivo===costState.motivo));checks++;
 await identity(b,{cost:false});assert.equal((await b.query('select count(*)::int n from public.preventivo_analisi_costi')).rows[0].n,0);checks++;
 const beforeBgn=(await a.query('select to_jsonb(v)j from public.bgn_computo_voci v where progetto_id=$1',[ids.source])).rows;
 await assert.rejects(b.query('select public.computo_salva_atomico($1,$2,$3,$4)',['bgn',ids.source,JSON.stringify([{analisi_riga_id:ids.row,descrizione:'Should roll back',progressione_costo:costState}]),{totale_imponibile:999,totale:999}]),e=>e.code==='42501');
 assert.deepEqual((await a.query('select to_jsonb(v)j from public.bgn_computo_voci v where progetto_id=$1',[ids.source])).rows,beforeBgn);checks++;
 // Cost key omitted by a sales-only user preserves existing private metadata.
 await b.query('select public.computo_salva_atomico($1,$2,$3,$4)',['bgn',ids.source,JSON.stringify([{analisi_riga_id:ids.row,descrizione:'Public-only change',progressione_dati:progressive}]),{totale_imponibile:0,totale:0}]);
 assert.equal((await a.query("select dati->'progressioneCosti'->$1->>'motivo' m from public.preventivo_analisi_costi where tipo='bagni'and documento_id=$2",[ids.row,ids.source])).rows[0].m,costState.motivo);checks++;
 const savedCopy=await copy(a,{type:'bagni',request:randomUUID(),options:{conAnalisiCosti:true}});
 assert.equal((await a.query("select dati->'progressioneCosti'->$1->>'motivo' m from public.preventivo_analisi_costi where tipo='bagni'and documento_id=$2",[ids.row,savedCopy.id])).rows[0].m,costState.motivo);checks++;
 // Revision allocation is serialized across independent request tokens.
 await identity(b);const revisions=await Promise.all([copy(a,{request:randomUUID(),options:{comeRevisione:true}}),copy(b,{request:randomUUID(),options:{comeRevisione:true}})]);
 const revRows=(await a.query('select revision_number from public.quotes where id=any($1::uuid[])order by revision_number',[revisions.map(x=>x.id)])).rows;
 assert.deepEqual(revRows.map(r=>Number(r.revision_number)),[1,2]);checks++;
 // Native generic editor: SQL NULL preserves private data; forbidden private write rolls back the public revision.
 const payload={versione:1,titolo:'Synthetic native',allegati:[],voci:[{id:ids.row,quantita:'',prezzo:'10',progressione_dati:progressive,costo:''}]};
 const nativeCost={[ids.row]:{valore:'',stato:costState}};
 const saveNative=(db,revision,costi=undefined)=>db.query('select public.computo_preventivo_salva_progressivo($1,$2,$3,$4,$5,$6)r',[ids.company,ids.source,revision,payload,0,costi??null]);
 const native=await saveNative(a,1,nativeCost);assert.equal(native.rows[0].r.revision,2);checks++;
 await assert.rejects(saveNative(a,1,nativeCost),e=>e.code==='PT409');checks++;
 await identity(b,{cost:false});await assert.rejects(saveNative(b,2,nativeCost),e=>e.code==='42501');
 assert.equal(Number((await a.query('select revision from public.computo_preventivo_drafts where id=$1',[ids.source])).rows[0].revision),2);checks++;
 await saveNative(b,2);assert.deepEqual((await a.query('select costi from public.computo_preventivo_costi where draft_id=$1',[ids.source])).rows[0].costi,nativeCost);checks++;
 await identity(b,{view:false});await assert.rejects(copy(b),e=>e.code==='42501');checks++;
 // Documentary snapshots are bounded and cannot smuggle cost keys into the public row.
 const snapshot={version:1,origin:'estimate',reference:null,manualOverride:false,acquiredAt:null,basis:'Synthetic',estimate:{low:10,high:20,unit:'mq',basis:'Synthetic range'}};
 assert.equal((await a.query('select public.preventivo_provenienza_valida($1)ok',[snapshot])).rows[0].ok,true);checks++;
 assert.equal((await a.query('select public.preventivo_provenienza_valida($1)ok',[{...snapshot,cost:12}])).rows[0].ok,false);checks++;

 // FV/SR copy structural children, remap their intra-document foreign keys and reset client/history.
 await a.query("insert into public.fv_progetti(id,company_id,numero,stato,created_by,cliente_nome,firmato_il)values($1,$2,'OLD','firmato',$3,'Synthetic client',now())",[ids.source,ids.company,ids.user]);
 await a.query("insert into public.fv_componenti_progetto(id,progetto_id,descrizione)values($1,$2,'Synthetic panel')",[ids.row,ids.source]);
 const fv=await copy(a,{type:'fv',request:randomUUID()});
 const fvRow=(await a.query('select to_jsonb(p)j from public.fv_progetti p where id=$1',[fv.id])).rows[0].j;
 assert.equal(fvRow.stato,'bozza');assert.equal(fvRow.firmato_il,null);assert.equal(fvRow.cliente_nome,null);assert.equal(fvRow.origine_preventivo_id,ids.source);checks++;
 assert.equal((await a.query('select count(*)::int n from public.fv_componenti_progetto where progetto_id=$1',[fv.id])).rows[0].n,1);checks++;
 await a.query("insert into public.sr_progetti(id,company_id,code,stato,created_by)values($1,$2,'OLD','emesso',$3)",[ids.source,ids.company,ids.user]);
 await a.query("insert into public.sr_serramenti_progetto(id,progetto_id,company_id,tipologia)values($1,$2,$3,'Synthetic window')",[ids.row,ids.source,ids.company]);
 await a.query("insert into public.sr_accessori_progetto(id,progetto_id,company_id,serramento_id,tipo)values($1,$2,$3,$4,'Synthetic accessory')",[ids.row2,ids.source,ids.company,ids.row]);
 const sr=await copy(a,{type:'sr',request:randomUUID()});
 assert.ok(sr.numero.startsWith('SF-'));checks++;
 const srChild=(await a.query('select a.serramento_id,s.id from public.sr_accessori_progetto a join public.sr_serramenti_progetto s on s.id=a.serramento_id where a.progetto_id=$1 and s.progetto_id=$1',[sr.id])).rows;
 assert.equal(srChild.length,1);assert.notEqual(srChild[0].id,ids.row);checks++;
 // Only authorized technical materials are copied; mismatched storage references are reported.
 await a.query("insert into public.quote_pdf_materials(id,company_id,name,storage_path)values($1,$2,'Synthetic authorized',$3),($4,$2,'Synthetic denied','foreign/file.pdf')",[ids.row,ids.company,ids.company+'/synthetic.pdf',ids.row2]);
 await a.query('insert into public.quote_pdf_attachments(quote_id,material_id,sort_order)values($1,$2,0),($1,$3,1)',[ids.source,ids.row,ids.row2]);
 const attached=await copy(a,{request:randomUUID()});
 assert.equal(attached.nonAllegate.length,1);assert.equal((await a.query('select count(*)::int n from public.quote_pdf_attachments where quote_id=$1',[attached.id])).rows[0].n,1);checks++;
 // Cycles and references to other documents cannot enter through a save RPC.
 const included={...progressive,trattamento:'compreso',compresoInId:ids.row};
 await assert.rejects(a.query('select public.computo_salva_atomico($1,$2,$3,$4)',['bgn',ids.source,JSON.stringify([{analisi_riga_id:ids.row,descrizione:'Cycle',progressione_dati:included}]),{totale_imponibile:0,totale:0}]),e=>e.code==='22023');checks++;
 // An unprivileged user cannot read another actor's intent metadata.
 await identity(b,{user:ids.user2});assert.equal((await b.query('select count(*)::int n from public.preventivo_copy_requests')).rows[0].n,0);checks++;

 // Hidden siblings still reserve revision numbers; only the narrow number allocator sees them.
 await a.exec('reset role');await a.exec("create policy fixture_hidden_revision on public.quotes as restrictive for select to authenticated using(id::text<>coalesce(current_setting('qa.hidden',true),''))");await identity(a);
 await a.query("select set_config('qa.hidden',$1,false)",[revisions[1].id]);
 const third=await copy(a,{request:randomUUID(),options:{comeRevisione:true}});
 assert.equal(Number((await a.query('select revision_number from public.quotes where id=$1',[third.id])).rows[0].revision_number),3);checks++;
 await a.query("select set_config('qa.hidden','',false)");
 await a.query("select set_config('qa.blocked','true',false)");await assert.rejects(copy(a,{request:randomUUID()}),e=>e.code==='42501');checks++;await a.query("select set_config('qa.blocked','false',false)");
 // The public payload check uses the exact editor field, tolerates legacy empty numeric cost,
 // and rejects both private cost values and private cost states in that public field.
 await assert.rejects(a.query('select public.computo_preventivo_salva_progressivo($1,$2,$3,$4,0,null)',[ids.company,ids.source,3,{...payload,voci:[{...payload.voci[0],costo:'120'}]}]),e=>e.code==='22023');checks++;
 await assert.rejects(a.query('select public.computo_preventivo_salva_progressivo($1,$2,$3,$4,0,null)',[ids.company,ids.source,3,{...payload,voci:[{...payload.voci[0],progressione_dati:{...progressive,costo:costState}}]}]),e=>e.code==='22023');checks++;

 // Same graph invariants as the real editor, checked at the database boundary.
 const invalidParent=[{analisi_riga_id:ids.row,descrizione:'Excluded parent',progressione_dati:{...progressive,partecipazione:'esclusa'}},{analisi_riga_id:ids.row2,descrizione:'Included child',progressione_dati:{...progressive,trattamento:'compreso',compresoInId:ids.row}}];
 await assert.rejects(a.query('select public.computo_salva_atomico($1,$2,$3,$4)',['bgn',ids.source,JSON.stringify(invalidParent),{totale_imponibile:0,totale:0}]),e=>e.code==='22023');checks++;
 const alternatives=[ids.row,ids.row2].map(analisi_riga_id=>({analisi_riga_id,descrizione:'Alternative',progressione_dati:{...progressive,partecipazione:'alternativa',gruppoAlternativa:'group',alternativaSelezionata:true}}));
 await assert.rejects(a.query('select public.computo_salva_atomico($1,$2,$3,$4)',['bgn',ids.source,JSON.stringify(alternatives),{totale_imponibile:0,totale:0}]),e=>e.code==='22023');checks++;
 // A generic copy never invents target storage files. File inclusion is explicitly unsupported;
 // copy without files reports the omitted file and leaves no dangling attachment metadata.
 await a.query("update public.computo_preventivo_drafts set payload=jsonb_set(payload,'{allegati}',$2),revision=revision+1 where id=$1",[ids.source,JSON.stringify([{id:ids.row,nome:'Synthetic file',tipo:'application/pdf'}])]);
 await assert.rejects(copy(a,{type:'computo',request:randomUUID(),options:{conAllegati:true}}),e=>e.code==='0A000');checks++;
 const noFiles=await copy(a,{type:'computo',request:randomUUID(),options:{conAllegati:false}});
 assert.equal(noFiles.nonAllegate.length,1);assert.deepEqual((await a.query("select payload->'allegati'a from public.computo_preventivo_drafts where id=$1",[noFiles.id])).rows[0].a,[]);checks++;
 // A writer changes source header + line while target insertion is paused AFTER snapshot capture.
 await a.exec('reset role');await a.exec("create function public.qa_pause_target()returns trigger language plpgsql as $$begin if current_setting('qa.snapshot_pause',true)='true'then perform pg_advisory_xact_lock(2026120101);end if;return new;end$$;create trigger qa_pause before insert on public.quotes for each row execute function public.qa_pause_target()");await identity(a);await identity(b);
 const originalTitle=(await a.query('select title from public.quotes where id=$1',[ids.source])).rows[0].title;
 const originalName=(await a.query('select name from public.quote_items where id=$1',[ids.row])).rows[0].name;
 await b.exec('begin');await b.query('select pg_advisory_xact_lock(2026120101)');await a.query("select set_config('qa.snapshot_pause','true',false)");
 const photographCopy=copy(a,{request:randomUUID()});let paused=false;
 for(let i=0;i<100;i++){if((await b.query("select exists(select 1 from pg_locks where locktype='advisory'and not granted)w")).rows[0].w){paused=true;break;}await new Promise(r=>setTimeout(r,10));}
 assert.equal(paused,true);
 await b.query("update public.quotes set title='Writer changed source'where id=$1",[ids.source]);await b.query("update public.quote_items set name='Writer changed row'where id=$1",[ids.row]);await b.exec('commit');
 const photograph=await photographCopy;await a.query("select set_config('qa.snapshot_pause','false',false)");
 assert.equal((await a.query('select title from public.quotes where id=$1',[photograph.id])).rows[0].title,originalTitle+' (copia)');
 assert.equal((await a.query('select name from public.quote_items where quote_id=$1',[photograph.id])).rows[0].name,originalName);checks++;

 await assert.rejects(a.query('insert into public.computo_preventivo_drafts(id,company_id,payload)values($1,$2,$3)',[randomUUID(),ids.company,{...payload,voci:[{...payload.voci[0],progressione_dati:{...progressive,costo:costState}}]}]),e=>e.code==='23514');checks++;

 // Received supplier offers remain private and must match invitation + item + request + company under RLS.
 await a.query("insert into public.supplier_rfqs(id,company_id,titolo)values($1,$2,'Synthetic RFQ')",[ids.source,ids.company]);
 await a.query("insert into public.supplier_rfq_suppliers(id,company_id,rfq_id,supplier_id,status)values($1,$2,$3,$4,'risposta')",[ids.row,ids.company,ids.source,ids.user]);
 await a.query("insert into public.supplier_rfq_items(id,company_id,rfq_id,descrizione)values($1,$2,$1,'Synthetic quoted item')",[ids.source,ids.company]);
 await a.query('insert into public.supplier_rfq_quotes(id,company_id,rfq_supplier_id,rfq_item_id,disponibile,prezzo_unitario)values($1,$2,$3,$4,true,20)',[ids.row2,ids.company,ids.row,ids.source]);
 const linkedCost={...costState,offertaId:ids.source,offertaRigaId:ids.row2,fornitoreId:ids.user};
 assert.equal((await a.query('select public.preventivo_stato_costo_valido($1)v',[linkedCost])).rows[0].v,true);checks++;
 assert.equal((await a.query('select public.preventivo_stato_dato_valido($1)v',[linkedCost])).rows[0].v,false);checks++;
 const writeOffer=(db,state)=>db.query('select public.preventivo_salva_progressione_costi($1,$2,$3,$4)',[ids.company,'bagni',ids.source,JSON.stringify([{analisi_riga_id:ids.row,progressione_costo:state}])]);
 await writeOffer(a,linkedCost);assert.equal((await a.query("select dati->'progressioneCosti'->$1->>'offertaRigaId'v from public.preventivo_analisi_costi where tipo='bagni'and documento_id=$2",[ids.row,ids.source])).rows[0].v,ids.row2);checks++;
 await assert.rejects(writeOffer(a,{...linkedCost,offertaId:ids.other}),e=>e.code==='42501');checks++;
 await assert.rejects(writeOffer(a,{...linkedCost,fornitoreId:ids.other}),e=>e.code==='42501');checks++;
 await assert.rejects(writeOffer(a,{...linkedCost,offertaRigaId:'malformed'}),e=>e.code==='22023');checks++;
 await a.query("update public.supplier_rfq_suppliers set status='invitato'where id=$1",[ids.row]);await assert.rejects(writeOffer(a,linkedCost),e=>e.code==='42501');checks++;
 await a.query("update public.supplier_rfq_suppliers set status='risposta'where id=$1",[ids.row]);
 // Real restrictive table policy simulates an invitation/offer revocation independent of cost permissions.
 await a.exec('reset role');await a.exec("create policy fixture_offer_revoked on public.supplier_rfq_quotes as restrictive for select to authenticated using(coalesce(current_setting('qa.offer_denied',true),'false')<>'true')");await identity(a);
 await a.query("select set_config('qa.offer_denied','true',false)");await assert.rejects(writeOffer(a,linkedCost),e=>e.code==='42501');checks++;
 await a.query("select set_config('qa.offer_denied','false',false)");
 await identity(b,{company:ids.other});assert.equal((await b.query('select public.preventivo_offerta_costo_accessibile($1,$2)v',[ids.other,linkedCost])).rows[0].v,false);checks++;
 const privateBefore=(await a.query("select dati from public.preventivo_analisi_costi where tipo='bagni'and documento_id=$1",[ids.source])).rows[0].dati;
 await assert.rejects(a.query("update public.preventivo_analisi_costi set dati=jsonb_set(dati,'{progressioneCosti}',$2),versione=versione+1 where tipo='bagni'and documento_id=$1",[ids.source,{[ids.row]:{...linkedCost,offertaId:ids.other}}]),e=>e.code==='42501');
 assert.deepEqual((await a.query("select dati from public.preventivo_analisi_costi where tipo='bagni'and documento_id=$1",[ids.source])).rows[0].dati,privateBefore);checks++;
 // Native private map has the same guard, including direct writes bypassing the save RPC.
 await assert.rejects(a.query('update public.computo_preventivo_costi set costi=$2 where draft_id=$1',[ids.source,{[ids.row]:{valore:'20',stato:{...linkedCost,offertaId:ids.other}}}]),e=>e.code==='42501');checks++;
 // The real generic editor serializes optional snapshots as JSON null, not SQL NULL.
 const actualEditorPayload={versione:1,titolo:'Synthetic AI draft',committente:'',oggetto:'',allegati:[],voci:[
  {id:'posa_pavimento_bagno',descrizione:'Posa pavimento',quantita:'6',prezzo:'0',costo:'',progressione_dati:{version:1,quantita:{stato:'confermato'},materiale:{stato:'non_applicabile'},vendita:{stato:'confermato'},trattamento:'normale',partecipazione:'inclusa',basePrezzo:'misura',alternativaSelezionata:false},provenienza_prezzo:null},
  {id:'posa_rivestimento_bagno',descrizione:'Posa rivestimento',quantita:'19,32',prezzo:'',costo:'',progressione_dati:null,provenienza_prezzo:null}
 ]};
 assert.equal((await a.query('select public.preventivo_payload_progressivo_valido($1)v',[actualEditorPayload])).rows[0].v,true);checks++;
 const realEditorId=randomUUID();await a.query('select public.computo_preventivo_salva_progressivo($1,$2,0,$3,null,null)',[ids.company,realEditorId,actualEditorPayload]);
 assert.deepEqual((await a.query('select payload from public.computo_preventivo_drafts where id=$1',[realEditorId])).rows[0].payload.voci,actualEditorPayload.voci);checks++;
 const report={checks,migration,sha256:createHash('sha256').update(readFileSync(`supabase/migrations/${migration}`)).digest('hex'),environment:'PostgreSQL17 local-only, real RLS and transaction locks; synthetic auth/RBAC and generated-schema fixture',productionAccess:false};
 mkdirSync('work/collaudo-preventivi-20261201',{recursive:true});writeFileSync('work/collaudo-preventivi-20261201/native-progressivi.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await Promise.all([a.close(),b.close()]);cluster.stop();}
