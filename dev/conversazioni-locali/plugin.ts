import type { Plugin } from 'vite';
import { creaDatabaseConversazioniDemo2,company } from '../../src/test/helpers/conversazioniDemoDatabase';
/** Only synthetic Demo 2 data, held by a local Postgres-compatible engine. No hosted credentials. */
export function conversazioniLocali():Plugin {
 return {name:'conversazioni-demo-isolate',async configureServer(server){
  const db=await creaDatabaseConversazioniDemo2();
  // Synthetic messages and partner names; email read functions below are the actual migration.
  await db.exec('reset role');
  await db.query("update email_inbox set raw_text='Confermiamo 500 € netti e 110 € IVA. Consegna martedì.'");
  await db.query("insert into subappaltatori(id,company_id,ragione_sociale,email) values('b1000000-0000-4000-a000-000000000010',$1,'Murature DEMO','lavori@murature.demo.invalid')",[company]);
  await db.query("insert into email_outbox(id,company_id,to_emails,subject,body_text,status,interlocutore_context,sent_at) values(gen_random_uuid(),$1,array['lavori@murature.demo.invalid'],'Programmazione lavori DEMO','La squadra può iniziare lunedì?','sent',$2,now())",[company,JSON.stringify({tipo:'subappaltatore',id:'b1000000-0000-4000-a000-000000000010'})]);
  await db.query("insert into email_outbox(id,company_id,to_emails,subject,body_text,status,procurement_context,sent_at) values(gen_random_uuid(),$1,array['ordini@demo.invalid'],'OdA B — documento diverso','Una porta, netto 300 € + IVA 66 € = 366 €.','queued',$2,now())",[company,JSON.stringify({tipo:'oda',id:'c1000000-0000-4000-a000-000000000002'})]);
  await db.exec('set role authenticated');
  server.httpServer?.once('close',()=>void db.close());
  server.middlewares.use('/__conversazioni',async(req,res)=>{
   res.setHeader('content-type','application/json');res.setHeader('cache-control','no-store');
   try {
    if(req.method!=='POST')throw Error('Solo richieste locali POST');
    const origin=req.headers.origin;if(origin&&origin!=='http://127.0.0.1:8117')throw Error('Origine non consentita');
    let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>64000)throw Error('Richiesta troppo grande');}
    const body=JSON.parse(raw);let data:unknown;
    if(req.url==='/rpc'){
     const a=body.args??{};if(a.p_company_id&&a.p_company_id!==company)throw Error('Solo Demo Azienda 2 locale');
     if(body.fn==='conversazioni_partner')data=(await db.query('select * from conversazioni_partner($1,$2,$3,$4)',[company,a.p_cerca??'',a.p_offset??0,a.p_tipo??null])).rows;
     else if(body.fn==='conversazioni_partner_messaggi')data=(await db.query<{m:unknown}>('select conversazioni_partner_messaggi($1,$2,$3,$4,$5,$6) m',[company,a.p_tipo,a.p_id,a.p_documento_tipo??null,a.p_documento_id??null,a.p_offset??0])).rows[0].m;
     else if(body.fn==='conversazioni_lista')data=[{entita_tipo:'cliente',entita_id:'giulia',nome:'Giulia DEMO',email:'giulia@demo.invalid',telefono:null,ultimo_ts:'2026-12-04T08:00:00Z',anteprima:'Promemoria automatico di prova',non_letti:0,totale_messaggi:1,stato:'aperta',assegnato_a:null}];
     else if(body.fn==='conversazioni_cerca')data=[];
     else if(body.fn==='conversazione_timeline')data=[];
     else if(body.fn==='scheda_email_inviate')data=[{id:'auto-demo',inviata_il:'2026-12-04T08:00:00Z',destinatario:'giulia@demo.invalid',oggetto:'Promemoria appuntamento',stato:'delivered',tipo_invio:'Promemoria',mittente:'demo@azienda.invalid'}];
     else throw Error('RPC non consentita nel collaudo');
    }else if(req.url==='/salva'){
     if(!['fornitore','subappaltatore'].includes(body.persona?.tipo)||!body.testo?.trim()||!body.oggetto?.trim())throw Error('Dati incompleti');
     await db.exec('reset role');
     try {data=(await db.query("insert into email_outbox(id,company_id,status,in_reply_to_id,to_emails,body_text,subject,interlocutore_context,procurement_context,sent_at) values(gen_random_uuid(),$1,'sent',$2,$3,$4,$5,$6,$7,now()) returning id",[company,body.risposta?.id??null,[body.risposta?.mittente||body.persona.email],body.testo,body.oggetto,JSON.stringify({tipo:body.persona.tipo,id:body.persona.id}),body.documento?JSON.stringify(body.documento):null])).rows[0];}finally{await db.exec('set role authenticated');}
    }else throw Error('Percorso locale non consentito');
    res.end(JSON.stringify({data,error:null}));
   }catch(e){res.statusCode=400;res.end(JSON.stringify({data:null,error:{message:e instanceof Error?e.message:'Errore locale'}}));}
  });
 }};
}
