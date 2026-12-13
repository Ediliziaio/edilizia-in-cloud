import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { database, id, order, voce, company, user } from './database.mjs';
const db = await database();
let checks = 0;
const eq = (a,b) => { assert.deepEqual(a,b); checks++; };
const denied = async (fn, code) => { await assert.rejects(fn, e => !code || e.code === code); checks++; };
const assign = (ditta, attivita, quantita, voceId=voce, ordine=order) => db.query('select public.affida_voci($1,$2,$3::jsonb) as r', [ordine,ditta,JSON.stringify([{voce_id:voceId,attivita,quantita}])]);
try {
  // La stessa migrazione può essere eseguita nuovamente senza duplicare dichiarazioni o cambiare i permessi.
  await db.exec(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  checks++;
  await db.exec('set role authenticated');
  for (const [i,attivita] of ['Montaggio','Noleggio','Smontaggio'].entries()) await assign(id(30+i),attivita,300);
  const rows = (await db.query('select * from subappalto_affidamenti order by attivita')).rows;
  eq(rows.length,3);
  eq(rows.map(r=>Number(r.quantita)),[300,300,300]);
  eq(rows.every(r=>r.prezzo_unitario===null),true); // Il listino della voce intera non diventa il prezzo della singola attività.
  eq(Number((await db.query('select importo from order_work_phase_voci where id=$1',[voce])).rows[0].importo),18000);
  await denied(()=>assign(id(31),'  MONTAGGIO  ',1),'23514');
  // Ripetere l'assegnazione senza quantità non duplica la quota già completa.
  eq((await assign(id(30),'Montaggio')).rows[0].r,{affidate:0,gia_piene:1});
  const montaggio=rows.find(r=>r.attivita==='Montaggio');
  await db.query('select affidamento_modifica($1,200,4)',[montaggio.id]);
  await assign(id(32),'montaggio',100);
  await denied(()=>db.query('select affidamento_modifica($1,201)',[montaggio.id]),'23514');
  // Percorso storico senza attività: ripartizione invariata.
  await assign(id(30),'',60,id(21)); await assign(id(31),'',40,id(21));
  await denied(()=>assign(id(32),'',1,id(21)),'23514');
  await denied(()=>assign(id(33),'Pulizia',10),'22023');
  await denied(()=>assign(id(30),'Pulizia',10,id(22)),'22023');
  await denied(()=>assign(id(33),'Pulizia',10,id(22),id(11)),'42501');
  await db.exec(`reset role; set test.uid='${id(91)}'; set role authenticated`);
  await denied(()=>assign(id(30),'Pulizia',10),'42501');
  eq((await db.query('select * from subappalto_affidamenti')).rows.length,0);
  await db.exec(`reset role; set test.uid='${user}'`);
  // I tre contratti devono poter coesistere senza sommare le quantità di attività diverse.
  for (const r of rows) {
    const q=r.id===montaggio.id?200:300;
    await db.query('insert into contratti_subappalto(company_id,order_id,subappaltatore_id,elenco_lavori,importo_contrattuale) values($1,$2,$3,$4::jsonb,$5)',
      [company,order,r.subappaltatore_id,JSON.stringify([{affidamento_id:r.id,voce_id:voce,descrizione:`Ponteggi · ${r.attivita}`,quantita:q,prezzo:4}]),q*4]);
  }
  eq((await db.query("select * from subappalto_affidamenti where stato='a_contratto'")).rows.length,3);
  await db.exec('set role authenticated');
  await denied(()=>db.query('select affidamento_modifica($1,100)',[montaggio.id]),'23514');
  await denied(()=>db.query('select affidamento_togli($1::uuid[])',[[montaggio.id]]),'23514');
  // Rimuovere una bozza lascia le altre attività e la voce originale intatte.
  const bozza=(await db.query("select id from subappalto_affidamenti where attivita='montaggio'")).rows[0];
  await db.query('select affidamento_togli($1::uuid[])',[[bozza.id]]);
  eq((await db.query('select count(*)::int as n from order_work_phase_voci where id=$1',[voce])).rows[0].n,1);
  // Variante di un contratto firmato: le altre attività non consumano la sua quantità.
  await db.exec('reset role');
  const smontaggio=rows.find(r=>r.attivita==='Smontaggio');
  const c=(await db.query('select * from contratti_subappalto where subappaltatore_id=$1',[smontaggio.subappaltatore_id])).rows[0];
  await db.query('update contratti_subappalto set firmato_il=now() where id=$1',[c.id]);
  const quadro=[{id:id(70),affidamento_id:smontaggio.id,voce_commessa_id:voce,descrizione:'Ponteggi · Smontaggio',base:'misura',unita:'mq',quantita:300,prezzo:4,importo:1200}];
  await db.query('insert into subappalto_quadri_lavori(company_id,contratto_id,revisione,voci,importo_lavori) values($1,$2,1,$3::jsonb,1200)',[company,c.id,JSON.stringify(quadro)]);
  const variante=(await db.query('select private.commercial_raw_rpc_1163764($1,$2,$3::jsonb,$4) as r',[company,c.id,JSON.stringify([{affidamento_id:smontaggio.id,quantita:300,prezzo:5}]),'Revisione prezzo smontaggio'])).rows[0].r;
  eq(variante.importo,1500);
  await assign(smontaggio.subappaltatore_id,'Pulizia',300);
  const pulizia=(await db.query("select id from subappalto_affidamenti where attivita='Pulizia'")).rows[0];
  await db.query('select private.commercial_raw_rpc_1163764($1,$2,$3::jsonb,$4)',[company,c.id,JSON.stringify([{affidamento_id:pulizia.id,quantita:300,prezzo:2}]),'Aggiunta attività di pulizia']);
  const ultime=(await db.query('select voci from subappalto_quadri_lavori where contratto_id=$1 order by revisione desc limit 1',[c.id])).rows[0].voci;
  eq(ultime.find(r=>r.affidamento_id===pulizia.id).descrizione,'Ponteggi · Pulizia');
  // La migrazione conserva SECURITY INVOKER per le copie RLS, SECURITY DEFINER per quelle ordinarie.
  const security=(await db.query("select proname,prosecdef from pg_proc where proname in ('commercial_raw_rpc_1162835','commercial_rls_rpc_1162835') order by proname")).rows;
  eq(security.map(r=>r.prosecdef),[true,false]);
  console.log(`${checks} verifiche PostgreSQL superate: tre ditte, quantità, contratti, rimozione, legacy e isolamento aziende.`);
} catch(e) { console.error(e.message,e.where??'');process.exitCode=1; }
finally {await db.close();}
