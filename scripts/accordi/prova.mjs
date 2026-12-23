// Eseguire dalla radice dopo estrai.py. Nessuna connessione esterna.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
const db = new PGlite();
const read = p => readFileSync(p,'utf8');
const dir = 'supabase/migrations/';
const migration = n => read(dir+readdirSync(dir).find(f=>f.startsWith(n)));
const slice = (n,start,end) => migration(n).split('\n').slice(start-1,end).join('\n');
const query = async (sql,args=[]) => (await db.query(sql,args)).rows;
const one = async (...args) => Object.values((await query(...args))[0])[0];
const sites = JSON.parse(read(process.argv[2]));
const id = randomUUID();
try {
  await db.exec(read('scripts/accordi/schema.sql'));
  for(const sql of [
    migration('20291213111000'),
    slice('20290630310000',43,54),migration('20290630320000'),
    migration('20290629170000').match(/create or replace function private.unita_della_voce[^]*?\$\$;/i)[0],
    migration('20290703300000'),slice('20290630330000',20,170),
    slice('20290629100000',1,9999).match(/create or replace function private.rendiconto_giornaliero_prezzo[^]*?\$function\$;/i)[0],
    migration('20290703200000').match(/create or replace function public.rendiconto_giornaliero_salva[^]*?\$function\$;/i)[0],
    migration('20290629100000').match(/create or replace function public.rendiconto_giornaliero_conferma[^]*?\$function\$;/i)[0],
    slice('202908221003',72,103),slice('20281031100000',336,350),migration('202912311010'),
    slice('20281031100000',764,878),slice('20281031100000',911,966)
  ]) await db.exec(sql);
  await query("insert into generale_contratti(generale_id,accordo_unitario,codice_ore,codice_mezzo,codice_attrezzatura) values($1,true,'MO.LIV3','NC.10.050.0010.b','AP.02')",[id]);
  for(const [code,price] of [['MO.LIV3',31.71],['NC.10.050.0010.b',57.49],['AP.02',3.16],['AP.01',1.265]]) {
    await query("insert into generale_elenco_prezzi(generale_id,codice,descrizione,prezzo,unita_misura,analisi) values($1,$2,$2,$3,$4,$5)",[id,code,price,code==='AP.01'?'€':'h',code==='AP.01'?'materiali':null]);
  }
  for(const [index,s] of sites.entries()){
    const oid=randomUUID();
    await query("insert into orders(id,description,order_code,commessa_generale_id) values($1,$2,$3,$4)",[oid,s.nome,String(index+1).padStart(3,'0'),id]);
    const days=new Map();
    for(const r of s.righe){
      const tariff=randomUUID();
      // Dati di prova: una voce di magazzino identificabile per ogni materiale.
      if(r.categoria==='materiale') r.descrizione += ' · lotto '+(index+1)+'-'+s.righe.indexOf(r);
      if(r.categoria==='manodopera') await query('update orders set tariffa_manodopera_id=$1 where id=$2',[tariff,oid]);
      await query('insert into tariffe_aziendali(id,nome,unita,costo_interno,codice) values($1,$2,$3,$4,$5)',[tariff,r.descrizione,r.unita,r.costo,r.categoria==='mezzo'?'NC.10.050.0010.b':null]);
      let day=r.data;
      if(day==='None'){
        const d=r.descrizione.match(/(\d{1,2})\/(\d{1,2})/);
        day=d?'2026-'+d[2].padStart(2,'0')+'-'+d[1].padStart(2,'0'):s.righe.map(x=>x.data).filter(x=>x!=='None').sort().at(-1);
      }
      if(day==='2026-12-18' && process.argv[3]!=='originale') day='2026-11-18';
      if(!days.has(day)) days.set(day,[]);
      days.get(day).push({descrizione:r.descrizione,categoria:r.categoria,quantita:r.quantita,unita:r.unita,listino_voce_id:tariff});
    }
    for(const [day,rows] of days){
      const rid=randomUUID();
      const presenze=[], mezzi=[], materiali=[];
      for(const r of rows){
        const nome=r.descrizione, ore=r.quantita;
        if(r.categoria==='manodopera') presenze.push({nome,ore});
        if(r.categoria==='materiale') materiali.push({nome,quantita:r.quantita,unita:r.unita});
        if(r.categoria==='mezzo'){
          const mezzo_id=randomUUID();
          await query('insert into mezzi values($1,get_my_company_id(),$2,$3)',[mezzo_id,nome,r.listino_voce_id]);
          mezzi.push({nome,ore,mezzo_id});
        }
        if(r.categoria==='voce') await query('insert into rapportino_voci_libere(rapportino_id,descrizione,unita,quantita,tariffa_id) values($1,$2,$3,$4,$5)',[rid,nome,r.unita,r.quantita,r.listino_voce_id]);
      }
      await query('insert into campo_rapportini(id,order_id,data_lavoro,presenze,mezzi_usati,materiali_usati) values($1,$2,$3,$4,$5,$6)',[rid,oid,day,...[presenze,mezzi,materiali].map(x=>JSON.stringify(x))]);
      const rg=await one("select rendiconto_giornaliero_salva(jsonb_build_object('order_id',order_id,'data',data_lavoro,'rapportino_id',id,'righe',private.rendiconto_giornaliero_righe_da_rapportino(id))) from campo_rapportini where id=$1",[rid]);
      await one('select rendiconto_giornaliero_conferma($1)',[rg]);
    }
  }
  console.log('Rapportini',await one('select count(*) from campo_rapportini'));
  const transfer=apply=>one("select generale_misure_da_rendiconti($1,'2026-12-02',$2)",[id,apply]);
  // Un codice non valido non deve diventare un nolo al costo.
  await query("update generale_contratti set codice_ore='INESISTENTE'");
  assert.equal((await transfer(false)).senza_voce.length,59);
  await assert.rejects(transfer(true),/Risolvi/);
  await query("update generale_contratti set codice_ore='MO.LIV3'");
  const preview=await transfer(false);
  assert.equal(preview.senza_voce.length,0);
  assert.equal(preview.localita.length,36);
  await assert.rejects(one("select generale_sal_anteprima($1,'2026-12-02')",[id]),/Trasferisci/);
  if(process.argv[3]!=='originale'){
    const pairs = await query('select o.description as sede,a.quantita,a.prezzo_unitario from appalto_rendiconto_righe a join orders o on a.order_id=o.id');
    const key=(q,p)=>[Number(q),Number(p)].join('/');
    for(const s of sites){
      assert.deepEqual(pairs.filter(x=>x.sede===s.nome).map(x=>key(x.quantita,x.prezzo_unitario)).sort(),
        s.verifica.map(([q,p])=>key(q,Number(p.toFixed(4)))).sort(),s.nome);
    }
  }
  assert.equal(await one('select count(*)::int from generale_misure'),0);
  console.log(preview.nuove,preview.importo_netto);
  await transfer(true);
  assert.equal((await transfer(true)).invariate,preview.nuove);
  const sal=await one("select generale_sal_anteprima($1,'2026-12-02')",[id]);
  console.log(sal.cumulativo,sal.ritenuta,sal.netto);
  await query('update generale_contratti set pregresso_esterno=67811.21');
  const create=()=>one("select generale_sal_crea($1,'2026-10-24','2026-12-02')",[id]);
  await assert.rejects(create,/oltre il residuo/);
  await query('update generale_contratti set pregresso_esterno=0');
  const salId=await create();
  await query('update generale_contratti set pregresso_esterno=67811.21');
  const emit=()=>one('select generale_sal_emetti($1)',[salId]);
  await assert.rejects(emit,/oltre il residuo/);
  await query('update generale_contratti set pregresso_esterno=0');
  assert.equal((await emit()).netto,sal.netto);
  assert.equal(await one('select stato from sal_records'),'emesso');
  assert.equal((await transfer(true)).gia_in_sal,preview.nuove);
  const results=await query(`select o.description as sede,sum(m.quantita*e.prezzo) as base,
    (select sum(s.importo_contrattuale) from sal_voci s join generale_sal_voci v on v.sal_voce_id=s.id where v.figlia_id=o.id) as sal
    from generale_misure m join orders o on o.id=m.figlia_id join generale_elenco_prezzi e on e.id=m.voce_id
    where m.sal_id is not null group by o.id order by o.order_code`);
  assert.equal(results.length,36);
  for(const [i,x] of results.entries()){
    const s=sites[i];
    assert.equal(x.sede,s.nome);
    console.log([x.sede,s.atteso.toFixed(4),x.base,x.sal].join(';'));
    if(process.argv[3]!=='originale') assert.ok(Math.abs(s.atteso-Number(x.base))<0.00001,x.sede);
  }
  assert.equal(Number(await one('select sum(importo_contrattuale) from sal_voci')),sal.cumulativo);
  if(process.argv[3]==='originale'){
    assert.equal(preview.nuove,210);
    assert.equal(sal.cumulativo,22478.80);
  } else {
    assert.equal(preview.nuove,211);
    assert.equal(sal.cumulativo,22517.72);
    assert.equal(sal.netto,22405.13);
  }
} catch(e){console.error(e.message,e.where,e.stack?.slice(0,420));process.exitCode=1}
finally {await db.close()}
