import { database, company, id, user } from './database.mjs';
import { databaseCollaudo } from './collaudo-dati.mjs';
import { preparaSal, rispondiSal } from './sal-locale.mjs';
import { resolve } from 'node:path';
export function locale() {
  return { name:'multi-subappaltatori-locale', async configureServer(server) {
    const principale = await database(resolve('dev/multi-subappaltatori/.database'));
    await principale.query("select set_config('test.uid',$1,false)",[user]);
    server.httpServer?.once('close',()=>void principale.close());
    // Il collaudo usa un database suo, in memoria: si riparte da zero a ogni avvio o con «azzera».
    let prova=null, provaSal=null;
    server.middlewares.use('/api/multi-subappaltatori',async(req,res)=>{
      res.setHeader('Content-Type','application/json');
      try {
        if(req.headers.origin && req.headers.origin!==`http://${req.headers.host}`) throw new Error('Origine non consentita');
        if(req.method!=='POST') throw new Error('Metodo non disponibile');
        let body=''; for await(const chunk of req) {body+=chunk;if(body.length>100000)throw new Error('Richiesta troppo grande');}
        const q=JSON.parse(body), args=q.args??{};
        if(q.sal&&!q.azzera){
          if(q.attesa)await new Promise(r=>setTimeout(r,q.attesa));
          const data=await rispondiSal(await (provaSal??=preparaSal()),q);
          res.end(JSON.stringify({data,error:null}));return;
        }
        if(q.azzera){prova=null;provaSal=null;res.end('{"data":true,"error":null}');return;}
        const db = q.collaudo ? await (prova??=databaseCollaudo()) : principale;
        if(q.attesa)await new Promise(r=>setTimeout(r,q.attesa));
        let data;
        // Quanto serve alla finestra della voce: fasi e commessa di prova, archivio delle richieste vuoto.
        if(q.collaudo&&q.table==='order_work_phases')data=[[70,'Intonaci e rasature'],[71,'Sottofondi e impianti'],[72,'Opere accessorie']].map(([n,name],position)=>({id:id(n),name,position,sottofasi:[]}));
        else if(q.collaudo&&q.table==='orders')data=[{order_code:'C-2027-014'}];
        else if(q.collaudo&&q.fn==='registro_subappalto')data={versione:0,richieste:[],interne:[]};
        else if(q.table) {
          if(!['subappalto_affidamenti','subappaltatori','order_work_phase_voci','contratti_subappalto','subappaltatori_sicurezza'].includes(q.table))throw new Error('Tabella non disponibile nella prova');
          data=(await db.query(`select * from public.${q.table}`)).rows;
          data=data.filter(r=>(r.company_id==null||r.company_id===company)&&(q.filters??[]).every(([k,v])=>r[k]===v||(k==='company_id'&&!(k in r))));
          data.sort((a,b)=>a.id.localeCompare(b.id));
          if(q.table==='subappalto_affidamenti'){
            const nomi=new Map((await db.query('select id, ragione_sociale from public.subappaltatori')).rows.map(r=>[r.id,r.ragione_sociale]));
            data=data.map(r=>({...r,ditta:{ragione_sociale:nomi.get(r.subappaltatore_id)}}));
          }
          if(q.table==='subappaltatori'&&q.collaudo!=='grande')data=data.filter(r=>!r.ragione_sociale.startsWith('Impresa n.'));
          if(q.table==='subappaltatori')data.sort((a,b)=>a.ragione_sociale.localeCompare(b.ragione_sociale));
          // Come il server vero: mai più di mille righe per lettura.
          data=q.range?data.slice(q.range[0],Math.min(q.range[1]+1,q.range[0]+1000)):data.slice(0,1000);
        } else if(q.fn==='affida_voci') {
          data=(await db.query('select public.affida_voci($1,$2,$3::jsonb,$4) as result',[args.p_order,args.p_subappaltatore,JSON.stringify(args.p_voci),args.p_comprende??'posa'])).rows[0].result;
        } else if(q.fn==='affida_righe') {
          data=(await db.query('select public.affida_righe($1,$2::jsonb) as result',[args.p_order,JSON.stringify(args.p_righe)])).rows[0].result;
        } else if(q.fn==='affidamento_prezzi_proposti'&&q.collaudo) {
          data=(await db.query('select * from public.affidamento_prezzi_proposti($1,$2,$3::jsonb)',[args.p_order,args.p_subappaltatore,JSON.stringify(args.p_voci)])).rows;
        } else if(q.fn==='affidamento_modifica') {
          await db.query('select public.affidamento_modifica($1,$2,$3,$4,$5)',[args.p_id,args.p_quantita??null,args.p_prezzo??null,args.p_comprende??null,args.p_togli_prezzo??false]);data=null;
        } else if(q.fn==='affidamento_togli') {
          data=(await db.query('select public.affidamento_togli($1::uuid[]) as result',[args.p_ids])).rows[0].result;
        } else throw new Error('Operazione non disponibile nella prova');
        res.end(JSON.stringify({data,error:null}));
      } catch(e) {res.end(JSON.stringify({data:null,error:{message:e.message,code:e.code??null,details:e.detail??null}}));}
    });
  }};
}
