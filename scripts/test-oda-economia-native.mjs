import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {startQaCluster} from './test-ciclo-passivo-pg-driver.mjs';
import {economiaOda} from '../src/lib/orders/economiaOda.ts';
const cluster=startQaCluster(),db=cluster.connect(),other=cluster.connect();let checks=0;
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const company=id(1),order=id(2),foreign=id(3);
const source=p=>readFileSync(p,'utf8');
try{
 await db.exec(`create role anon;create role authenticated;create schema auth;create schema private;
 create function auth.uid()returns uuid language sql as $$select nullif(current_setting('app.actor',true),'')::uuid$$;grant usage on schema auth to authenticated;
 create table purchase_orders(id uuid primary key,company_id uuid,status text default 'bozza',subtotal numeric default 0,vat_total numeric default 0,total numeric default 0,updated_at timestamptz default now());
 create table purchase_order_items(id uuid primary key,company_id uuid,purchase_order_id uuid references purchase_orders,sort_order int default 0,quantity numeric,unit_price numeric,discount_percent numeric default 0,vat_rate numeric,price_pending boolean default false,quantity_received numeric default 0,
 line_total numeric generated always as(round(quantity*unit_price*(1-discount_percent/100),2))stored,
 vat_amount numeric generated always as(round(quantity*unit_price*(1-discount_percent/100)*vat_rate/100,2))stored);
 insert into purchase_orders(id,company_id)values('${order}','${company}'),('${foreign}','${id(9)}');
 alter table purchase_orders enable row level security;alter table purchase_order_items enable row level security;
 create policy own on purchase_orders to authenticated using(company_id=current_setting('app.company')::uuid) with check(company_id=current_setting('app.company')::uuid);
 create policy own on purchase_order_items to authenticated using(company_id=current_setting('app.company')::uuid) with check(company_id=current_setting('app.company')::uuid);
 grant select,update on purchase_orders to authenticated;grant select,insert,update,delete on purchase_order_items to authenticated;
 `);
 await db.exec(source('supabase/migrations/20260309185946_8877cc25-da20-489d-8b00-e5b96cbef23a_part24.sql'));
 await db.exec(source('supabase/migrations/20260309185947_8877cc25-da20-489d-8b00-e5b96cbef23a_part25.sql'));
 await db.query('insert into purchase_order_items(id,company_id,purchase_order_id,quantity,unit_price,discount_percent,vat_rate,sort_order)values($1,$2,$3,1,5000,10,22,1),($4,$2,$3,1,3000,0,22,2),($5,$2,$3,1,2000,0,22,3)',[id(11),company,order,id(12),id(13)]);
 const before=(await db.query('select subtotal,vat_total,total from purchase_orders where id=$1',[order])).rows[0];
 const beforeRows=(await db.query('select id,line_total,vat_amount from purchase_order_items order by id')).rows;
 await db.exec(source('supabase/migrations/20290811110000_oda_sconto_finale_canonico.sql'));
 assert.deepEqual((await db.query('select subtotal,vat_total,total from purchase_orders where id=$1',[order])).rows[0],before);assert.deepEqual((await db.query('select id,line_total,vat_amount from purchase_order_items order by id')).rows,beforeRows);checks+=2;
 await db.exec(`select set_config('app.company','${company}',false),set_config('app.actor','${id(6)}',false);set role authenticated`);
 const save=async(tipo,valore)=>{const t=(await db.query('select updated_at::text t from purchase_orders where id=$1',[order])).rows[0].t;await db.query('select public.oda_sconto_finale_salva($1,$2,$3,$4)',[order,tipo,valore,t]);};
 await save('percent',10);
 assert.deepEqual((await db.query('select subtotal,vat_total,total from purchase_orders where id=$1',[order])).rows[0],{subtotal:'8550.00',vat_total:'1881.00',total:'10431.00'});checks++;
 const righe=(await db.query('select quantity,unit_price,discount_percent,discount_fixed,global_discount_amount,vat_rate,line_total,vat_amount,discount_excluded from purchase_order_items where purchase_order_id=$1 order by sort_order,id',[order])).rows;
 const ts=economiaOda(righe.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,typeof v==='string'?Number(v):v]))),{tipo:'percent',valore:10});assert.equal(ts.totale,10431);checks++;
 await save('amount',333.33);assert.equal(Number((await db.query('select sum(global_discount_amount) s from purchase_order_items where purchase_order_id=$1',[order])).rows[0].s),333.33);checks++;
 await db.query('update purchase_order_items set discount_excluded=true where id=$1',[id(13)]);
 assert.equal(Number((await db.query('select global_discount_amount s from purchase_order_items where id=$1',[id(13)])).rows[0].s),0);checks++;
 await db.query('update purchase_order_items set vat_rate=10 where id=$1',[id(12)]);
 const mix=(await db.query('select quantity,unit_price,discount_percent,discount_fixed,global_discount_amount,vat_rate,line_total,vat_amount,discount_excluded from purchase_order_items where purchase_order_id=$1 order by sort_order,id',[order])).rows;
 const result=economiaOda(mix.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,typeof v==='string'?Number(v):v]))),{tipo:'amount',valore:333.33});
 const totals=(await db.query('select subtotal,vat_total,total from purchase_orders where id=$1',[order])).rows[0];assert.equal(result.totale,Number(totals.total));checks++;
 await assert.rejects(save('percent',101),/percentuale/);await assert.rejects(save('amount',999999),/supera/);checks+=2;
 await assert.rejects(db.query('select public.oda_sconto_finale_salva($1,$2,$3,$4)',[foreign,'percent',10,'2026-01-01']),/non disponibile/);checks++;
 await assert.rejects(db.query('update purchase_order_items set global_discount_amount=0 where id=$1',[id(11)]),/Quota sconto/);checks++;
 await db.query('update purchase_order_items set quantity_received=1 where id=$1',[id(11)]);await assert.rejects(save('percent',15),/già ricevuta/);checks++;
 const primaRicevuta=(await db.query('select subtotal,vat_total,total from purchase_orders where id=$1',[order])).rows[0];
 await assert.rejects(db.query('insert into purchase_order_items(id,company_id,purchase_order_id,quantity,unit_price,vat_rate,sort_order)values($1,$2,$3,1,100,22,4)',[id(14),company,order]),/ricevut/);
 assert.deepEqual((await db.query('select subtotal,vat_total,total from purchase_orders where id=$1',[order])).rows[0],primaRicevuta);checks++;
 // Un vero secondo writer non resta in attesa circolare: conflitto applicativo senza retry del gateway.
 await db.exec('begin');await db.query('update purchase_order_items set quantity=quantity where id=$1',[id(11)]);
 await other.exec(`select set_config('app.company','${company}',false),set_config('app.actor','${id(7)}',false);set role authenticated`);
 await assert.rejects(other.query('update purchase_order_items set unit_price=3001 where id=$1',[id(12)]),e=>e.code==='PT409');await db.exec('rollback');checks++;
 await db.exec('reset role');await db.query('update purchase_order_items set quantity_received=0 where id=$1',[id(11)]);await db.exec('set role authenticated');await save('none',0);
 const stale=(await db.query('select updated_at::text t from purchase_orders where id=$1',[order])).rows[0].t;await save('percent',3);
 await assert.rejects(db.query('select public.oda_sconto_finale_salva($1,$2,$3,$4)',[order,'percent',2,stale]),e=>e.code==='PT409');checks++;
 await save('none',0);
 await db.query('insert into purchase_order_items(id,company_id,purchase_order_id,quantity,unit_price,vat_rate,sort_order)values($1,$2,$3,1,10.075,22,4)',[id(15),company,order]);
 const precision=(await db.query('select line_total,vat_amount from purchase_order_items where id=$1',[id(15)])).rows[0];
 const precisionTs=economiaOda([{quantity:1,unit_price:10.075,vat_rate:22}]);assert.equal(precisionTs.imponibile,Number(precision.line_total));assert.equal(precisionTs.iva,Number(precision.vat_amount));checks++;
 const bulk=id(30);await db.exec('reset role');await db.query('insert into purchase_orders(id,company_id)values($1,$2)',[bulk,company]);
 await db.query(`insert into purchase_order_items(id,company_id,purchase_order_id,quantity,unit_price,discount_percent,vat_rate,sort_order)
 select ('00000000-0000-4000-8000-'||lpad((1000+n)::text,12,'0'))::uuid,$1,$2,round((n%7+1)::numeric/3,3),round((n%31+1)::numeric/7,4),(n%9)::numeric/4,case when n%2=0 then 22 else 10 end,n from generate_series(1,200)n`,[company,bulk]);
 const started=performance.now();await db.query("update purchase_orders set order_discount_type='percent',order_discount_value=14.5 where id=$1",[bulk]);const bulkMs=Math.round(performance.now()-started);
 const bulkRows=(await db.query('select quantity,unit_price,discount_percent,discount_fixed,global_discount_amount,vat_rate,line_total,vat_amount from purchase_order_items where purchase_order_id=$1 order by sort_order,id',[bulk])).rows;
 const bulkTs=economiaOda(bulkRows.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,typeof v==='string'?Number(v):v]))),{tipo:'percent',valore:14.5});
 for(let n=0;n<bulkRows.length;n++){assert.equal(bulkTs.righe[n].line_total,Number(bulkRows[n].line_total));assert.equal(bulkTs.righe[n].vat_amount,Number(bulkRows[n].vat_amount));}checks+=400;
 console.log(JSON.stringify({pass:true,checks,productionAccess:false,syntheticBenchmark:{rows:200,discountWriteMs:bulkMs}}));
}finally{await db.close();await other.close();cluster.stop();}
