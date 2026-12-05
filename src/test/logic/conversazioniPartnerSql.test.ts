import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
let db:PGlite;
import {creaDatabaseConversazioniDemo2,company,other,supplier,supplier2,oda,oda2,sent} from '../helpers/conversazioniDemoDatabase';
async function thread(id=supplier,doc:string|null=null){const {rows}=await db.query<{m:unknown[]}>('select conversazioni_partner_messaggi($1,\'fornitore\',$2,$3,$4) m',[company,id,doc?'oda':null,doc]);return rows[0].m;}
beforeAll(async()=>{db=await creaDatabaseConversazioniDemo2();},30000);
afterAll(()=>db.close());
describe('conversazioni fornitori: SQL reale con RLS',()=>{
 it('trova un fornitore digitando un prefisso, anche senza messaggi',async()=>{const r=await db.query("select * from conversazioni_partner($1,'Idrau')",[company]);expect(r.rows).toHaveLength(1);expect(r.rows[0]).toMatchObject({nome:'Idraulica DEMO'});});
 it('cerca anche email degli ordini',async()=>{const r=await db.query("select * from conversazioni_partner($1,'ordini@')",[company]);expect(r.rows).toHaveLength(1);});
 it('non legge anagrafiche di un’altra azienda neanche passando il suo id',async()=>{const r=await db.query("select * from conversazioni_partner($1,'')",[other]);expect(r.rows).toEqual([]);});
 it('vede invio e risposta con alias diverso attraverso In-Reply-To',async()=>{expect(await thread()).toHaveLength(2);});
 it('filtra un documento, senza mischiare gli ordini dello stesso fornitore',async()=>{expect(await thread(supplier,oda)).toHaveLength(2);expect(await thread(supplier,oda2)).toEqual([]);});
 it('le anagrafiche senza messaggi hanno una timeline vuota',async()=>{expect(await thread(supplier2)).toEqual([]);});
 it('respinge una controparte invisibile',async()=>{await expect(thread('b1000000-0000-4000-a000-000000000003')).rejects.toThrow('Anagrafica non disponibile');});
 it('non duplica lo snapshot procurement dello stesso invio',async()=>{await db.exec('reset role');await db.query("insert into procurement_document_events(id,company_id,purchase_order_id,outbox_id,kind,payload) values(gen_random_uuid(),$1,$2,$3,'email',$4)",[company,oda,sent,JSON.stringify({subject:'OdA A',body:'Due finestre',status:'sent'})]);await db.exec('set role authenticated');expect(await thread()).toHaveLength(2);});
 it('ricerca una comunicazione del fornitore anche dal contenuto',async()=>{const {rows}=await db.query("select * from conversazioni_partner($1,'Due finestre')",[company]);expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({id:supplier});});
 it('non mostra le email private o cestinate',async()=>{
  await db.exec('reset role');await db.query("insert into email_inbox(id,company_id,from_email,subject,raw_text,is_personale,is_trashed) values(gen_random_uuid(),$1,'ordini@demo.invalid','Privata','NON VISIBILE',true,false),(gen_random_uuid(),$1,'ordini@demo.invalid','Cestino','NON VISIBILE',false,true)",[company]);await db.exec('set role authenticated');
  expect(JSON.stringify(await thread())).not.toContain('NON VISIBILE');
 });
 it('gli indirizzi condivisi non assegnano automaticamente messaggi senza contesto',async()=>{
  await db.exec('reset role');await db.query("insert into suppliers(id,company_id,name,email) values(gen_random_uuid(),$1,'Altra anagrafica','ordini@demo.invalid')",[company]);
  await db.query("insert into email_outbox(id,company_id,to_emails,subject,body_text,status) values(gen_random_uuid(),$1,array['ordini@demo.invalid'],'Ambigua','NON ASSOCIARE','sent')",[company]);await db.exec('set role authenticated');
  expect(JSON.stringify(await thread())).not.toContain('NON ASSOCIARE');expect(await thread(supplier,oda)).toHaveLength(2);
 });
 it('il contesto esplicito mantiene l’invio associato anche con indirizzi condivisi',async()=>{
  await db.exec('reset role');await db.query("insert into email_outbox(id,company_id,to_emails,subject,body_text,status,interlocutore_context) values(gen_random_uuid(),$1,array['ordini@demo.invalid'],'Esplicita','ASSOCIATA','failed',$2)",[company,JSON.stringify({tipo:'fornitore',id:supplier})]);await db.exec('set role authenticated');
  expect(JSON.stringify(await thread())).toContain('ASSOCIATA');expect(JSON.stringify(await thread())).toContain('failed');
 });
 it('il trigger rifiuta riferimenti ad anagrafiche di un’altra azienda',async()=>{
  await db.exec('reset role');await expect(db.query("insert into email_outbox(id,company_id,status,interlocutore_context) values(gen_random_uuid(),$1,'draft',$2)",[company,JSON.stringify({tipo:'fornitore',id:'b1000000-0000-4000-a000-000000000003'})])).rejects.toThrow('Anagrafica non disponibile');await db.exec('set role authenticated');
 });

 it('una risposta inviata conserva il documento senza chiederlo di nuovo',async()=>{
  await db.exec('reset role');const {rows}=await db.query<{procurement_context:{id:string}}>("insert into email_outbox(id,company_id,status,in_reply_to_id,to_emails,body_text) values(gen_random_uuid(),$1,'queued','e1000000-0000-4000-a000-000000000001',array['tecnico@demo.invalid'],'Risposta collegata') returning procurement_context",[company]);expect(rows[0].procurement_context.id).toBe(oda);await db.exec('set role authenticated');
  expect(JSON.stringify(await thread(supplier,oda))).toContain('Risposta collegata');
 });
 it('il filtro per subappaltatori si applica prima della paginazione',async()=>{
  const {rows}=await db.query("select * from conversazioni_partner($1,'',0,'subappaltatore')",[company]);expect(rows).toEqual([]);
 });

});

describe('triage fornitori nella stessa inbox',()=>{
 it('conteggia i non letti e conserva chiusura e assegnazione',async()=>{
  const args=[company,JSON.stringify([{tipo:'fornitore',id:supplier}])];
  const before=await db.query<{non_letti:number}>('select * from conversazioni_partner_sommari($1,$2)',args);expect(Number(before.rows[0].non_letti)).toBeGreaterThan(0);
  await db.query("insert into conversazioni(company_id,entita_tipo,entita_id,stato,last_read_at,assegnato_a) values($1,'fornitore',$2,'chiusa',now()+interval '1 minute',$3)",[company,supplier,supplier2]);
  const after=await db.query<{non_letti:number}>('select * from conversazioni_partner_sommari($1,$2)',args);expect(after.rows[0]).toMatchObject({stato:'chiusa',assegnato_a:supplier2});expect(Number(after.rows[0].non_letti)).toBe(0);
 });
 it('rifiuta overlay su un fornitore di un’altra azienda',async()=>{
  await expect(db.query("insert into conversazioni(company_id,entita_tipo,entita_id) values($1,'fornitore','b1000000-0000-4000-a000-000000000003')",[company])).rejects.toThrow();
 });
 it('non legge lo storico passando una controparte invisibile nei sommari',async()=>{
  await expect(db.query<{non_letti:number}>('select * from conversazioni_partner_sommari($1,$2)',[company,JSON.stringify([{tipo:'fornitore',id:'b1000000-0000-4000-a000-000000000003'}])])).rejects.toThrow('Anagrafica non disponibile');
 });
});

describe('ricerca sullo storico effettivo',()=>{
 it('trova la risposta arrivata da un alias attraverso gli header originali',async()=>{const {rows}=await db.query("select * from conversazioni_partner($1,'Consegna martedì')",[company]);expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({id:supplier});});
 it('non attribuisce a un fornitore un messaggio ambiguo solo per l’indirizzo condiviso',async()=>{const {rows}=await db.query("select * from conversazioni_partner($1,'NON ASSOCIARE')",[company]);expect(rows).toEqual([]);});
});

describe('nessun accesso alle comunicazioni per i ruoli esterni',()=>{
 it('nega lo storico e non elenca fornitori anche se la loro anagrafica è leggibile',async()=>{
  await db.exec("set test.staff='off'");
  try {const {rows}=await db.query('select * from conversazioni_partner($1)',[company]);expect(rows).toEqual([]);await expect(thread()).rejects.toThrow('Accesso negato');await expect(db.query("insert into conversazioni(company_id,entita_tipo,entita_id) values($1,'fornitore',$2)",[company,supplier2])).rejects.toThrow();}
  finally{await db.exec("set test.staff='on'");}
 });
});
