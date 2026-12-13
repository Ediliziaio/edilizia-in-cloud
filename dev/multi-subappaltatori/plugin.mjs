import { database, company, user } from './database.mjs';
import { resolve } from 'node:path';
export function locale() {
  return { name:'multi-subappaltatori-locale', async configureServer(server) {
    const db = await database(resolve('dev/multi-subappaltatori/.database'));
    await db.query("select set_config('test.uid',$1,false)",[user]);
    server.httpServer?.once('close',()=>void db.close());
    server.middlewares.use('/api/multi-subappaltatori',async(req,res)=>{
      res.setHeader('Content-Type','application/json');
      try {
        if(req.headers.origin && req.headers.origin!==`http://${req.headers.host}`) throw new Error('Origine non consentita');
        if(req.method!=='POST') throw new Error('Metodo non disponibile');
        let body=''; for await(const chunk of req) {body+=chunk;if(body.length>100000)throw new Error('Richiesta troppo grande');}
        const q=JSON.parse(body), args=q.args??{};
        let data;
        if(q.table) {
          if(!['subappalto_affidamenti','subappaltatori','order_work_phase_voci','contratti_subappalto'].includes(q.table))throw new Error('Tabella non disponibile nella prova');
          data=(await db.query(`select * from public.${q.table}`)).rows;
          data=data.filter(r=>(r.company_id==null||r.company_id===company)&&(q.filters??[]).every(([k,v])=>r[k]===v));
          data.sort((a,b)=>a.id.localeCompare(b.id));
          if(q.range)data=data.slice(q.range[0],q.range[1]+1);
          if(q.table==='subappaltatori')data.sort((a,b)=>a.ragione_sociale.localeCompare(b.ragione_sociale));
        } else if(q.fn==='affida_voci') {
          data=(await db.query('select public.affida_voci($1,$2,$3::jsonb,$4) as result',[args.p_order,args.p_subappaltatore,JSON.stringify(args.p_voci),args.p_comprende??'posa'])).rows[0].result;
        } else if(q.fn==='affidamento_modifica') {
          await db.query('select public.affidamento_modifica($1,$2,$3,$4,$5)',[args.p_id,args.p_quantita??null,args.p_prezzo??null,args.p_comprende??null,args.p_togli_prezzo??false]);data=null;
        } else if(q.fn==='affidamento_togli') {
          data=(await db.query('select public.affidamento_togli($1::uuid[]) as result',[args.p_ids])).rows[0].result;
        } else throw new Error('Operazione non disponibile nella prova');
        res.end(JSON.stringify({data,error:null}));
      } catch(e) {res.end(JSON.stringify({data:null,error:{message:e.message}}));}
    });
  }};
}
