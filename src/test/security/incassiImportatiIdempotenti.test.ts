// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
let db:PGlite;
const C='10000000-0000-4000-a000-000000000001',OTHER='10000000-0000-4000-a000-000000000002',U='20000000-0000-4000-a000-000000000001',V='20000000-0000-4000-a000-000000000002',I='30000000-0000-4000-a000-000000000001',J='30000000-0000-4000-a000-000000000002';
const key=(n:number)=>`40000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
beforeAll(async()=>{
 db=new PGlite();await db.exec(readFileSync('src/test/fixtures/incassi-importati/schema.sql','utf8'));
 await db.exec(readFileSync('src/test/fixtures/incassi-importati/fn-update-invoice-on-payment.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20290811100000_incassi_importati_idempotenti.sql','utf8'));
 await db.exec(`create function private.fail_ledger()returns trigger language plpgsql as $$begin if current_setting('app.fail',true)='on' then raise exception 'Archivio non disponibile';end if;return new;end$$;
 create trigger fail before insert on private.incassi_importati_richieste for each row execute function private.fail_ledger();`);
},30000);
beforeEach(async()=>{await db.exec(`reset role;truncate private.incassi_importati_richieste,public.invoice_payments,public.prima_nota_test,public.invoices;
 insert into invoices(id,company_id,total)values('${I}','${C}',10000),('${J}','${OTHER}',10000);
 select set_config('app.uid','${U}',false),set_config('app.edit','on',false),set_config('app.readonly','off',false),set_config('app.hidden','',false),set_config('app.fail','off',false);set role authenticated;`);});
afterAll(async()=>{await db?.close();});
async function paga(k=key(1),amount=3000,invoice=I,company=C,metodo='bank_transfer',data='2026-01-03'){
 return (await db.query<{x:{pagamento_id:string;esito:string;replayed:boolean}}>('select public.registra_incasso_importato_idempotente($1,$2,$3,$4,$5,$6)x',[company,invoice,k,amount,data,metodo])).rows[0].x;
}
async function recupera(k=key(1),invoice=I,company=C){return(await db.query<{x:string}>('select public.recupera_incasso_importato_pendente($1,$2,$3)x',[company,invoice,k])).rows[0].x;}
async function conteggi(){await db.exec('reset role');const r=(await db.query<{payments:number;pn:number;paid:string}>(`select (select count(*)::int from invoice_payments)payments,(select count(*)::int from prima_nota_test)pn,(select paid_amount::text from invoices where id='${I}')paid`)).rows[0];await db.exec('set role authenticated');return r;}
describe('incassi importati senza doppioni',()=>{
 it('stessa richiesta e risposta persa recuperano pagamento e prima nota una sola volta',async()=>{
  const a=await paga();const b=await paga();expect(b).toEqual({...a,replayed:true});expect(await recupera()).toBe('registrato');expect(await conteggi()).toEqual({payments:1,pn:1,paid:'3000'});
 });
 it('10000 → 3000 → 2000 → 5000; annullamento riapre il residuo',async()=>{
  await paga(key(1),3000);await paga(key(2),2000);const saldo=await paga(key(3),5000);expect((await conteggi()).paid).toBe('10000');
  await db.query('delete from invoice_payments where id=$1',[saldo.pagamento_id]);expect(await conteggi()).toEqual({payments:2,pn:2,paid:'5000'});
  await expect(paga(key(3),5000)).rejects.toThrow(/modificato o annullato/);expect((await conteggi()).payments).toBe(2);
 });
 it('richiesta riusata con altri dati viene rifiutata',async()=>{await paga();await expect(paga(key(1),2000)).rejects.toThrow(/dati diversi/);expect((await conteggi()).payments).toBe(1);});
 it('il recupero assente sigilla la chiave e impedisce l’arrivo tardivo',async()=>{expect(await recupera()).toBe('non_registrato');await expect(paga()).rejects.toThrow(/precedente chiusa/);expect((await conteggi()).payments).toBe(0);expect((await paga(key(2))).replayed).toBe(false);});
 it('un errore finale ripristina insieme pagamento, prima nota e aggregati',async()=>{await db.exec("select set_config('app.fail','on',false)");await expect(paga()).rejects.toThrow('Archivio non disponibile');expect(await conteggi()).toEqual({payments:0,pn:0,paid:'0'});});
 it('impedisce sforamento del residuo e rispetta la nota di credito',async()=>{
  await db.exec(`reset role;insert into invoices(id,company_id,total,document_type,credited_invoice_id)values('${key(9)}','${C}',2000,'credit_note','${I}');set role authenticated;`);
  await expect(paga(key(1),9000)).rejects.toThrow(/superiore al residuo/);await paga(key(2),8000);await expect(paga(key(3),1)).rejects.toThrow(/superiore al residuo/);
 });
 it.each([0,-1,0.001,10000.01,NaN,Infinity])('respinge importo non valido o eccedente %s',async amount=>{await expect(paga(key(1),amount)).rejects.toThrow();expect((await conteggi()).payments).toBe(0);});
 it('nega altra azienda, fonte nascosta, altra persona e sola lettura',async()=>{
  await expect(paga(key(1),3000,J,OTHER)).rejects.toThrow(/Accesso negato/);
  await db.query("select set_config('app.hidden',$1,false)",[I]);await expect(paga()).rejects.toThrow(/non disponibile/);
  await db.exec("select set_config('app.hidden','',false)");await paga();await db.query("select set_config('app.uid',$1,false)",[V]);await expect(paga()).rejects.toThrow(/Richiesta non disponibile/);
  await db.exec("select set_config('app.readonly','on',false)");await expect(paga(key(2))).rejects.toThrow(/Accesso negato/);
 });
 it('lo storno del pagamento non cancella la ricevuta e non permette replay o riuso',async()=>{const p=await paga();await db.query('delete from invoice_payments where id=$1',[p.pagamento_id]);await expect(recupera()).rejects.toThrow(/modificato o annullato/);await expect(paga()).rejects.toThrow(/modificato o annullato/);expect((await conteggi()).payments).toBe(0);});
 it('il registro non è leggibile né scrivibile direttamente dal client',async()=>{
  await expect(db.query('select * from private.incassi_importati_richieste')).rejects.toThrow(/permission denied/);
  await expect(db.query('delete from private.incassi_importati_richieste')).rejects.toThrow(/permission denied/);
  const flags=await db.query<{n:string;d:boolean}>("select proname n,prosecdef d from pg_proc where proname in ('registra_incasso_importato_idempotente','recupera_incasso_importato_pendente')");expect(flags.rows.map(r=>r.d)).toEqual([false,false]);
 });
 it('nessuna chiamata anonima e nessun metodo o data inventato',async()=>{
  await expect(paga(key(1),10,I,C,'inventato')).rejects.toThrow(/non validi/);await expect(paga(key(1),10,I,C,'cash','2999-01-01')).rejects.toThrow(/non validi/);
  await db.exec('reset role;set role anon');await expect(paga()).rejects.toThrow(/permission denied/);
 });
});

it('usa il trigger reale XML/FIC: acconto FIC non cambia paid_amount ma impegna il budget locale',async()=>{await db.exec(`update invoices set total=1000,external_provider='fattureincloud' where id='${I}'`);await paga(key(1),300);expect((await conteggi()).paid).toBe('0');await expect(paga(key(2),800)).rejects.toThrow(/residuo|budget/);await paga(key(3),700);expect(await conteggi()).toEqual({payments:2,pn:2,paid:'0'});});
it('saldo esterno FIC e pagamenti locali senza provenienza certa non vengono sommati né duplicati',async()=>{await db.exec(`update invoices set total=1000,external_provider='fattureincloud',paid_amount=300 where id='${I}'`);await expect(paga(key(1),100)).rejects.toThrow(/saldo esterno|provenienza/);expect(await conteggi()).toEqual({payments:0,pn:0,paid:'300'});});
it('il budget vede pagamenti oscurati dalle policy del client senza esporne le righe',async()=>{await db.exec(`update invoices set total=1000,external_provider='fattureincloud' where id='${I}'`);const first=await paga(key(1),300);await db.exec(`reset role;create policy hidden_payments on invoice_payments as restrictive for select to authenticated using(id<>'${first.pagamento_id}');set role authenticated`);try{expect((await db.query('select * from invoice_payments')).rows).toHaveLength(0);await expect(paga(key(2),800)).rejects.toThrow(/residuo|budget/);}finally{await db.exec('reset role;drop policy hidden_payments on invoice_payments;set role authenticated');}expect((await conteggi()).payments).toBe(1);});

it('anche una nota di credito oscurata resta nel budget autorizzato senza esporre il documento',async()=>{await db.exec(`reset role;insert into invoices(id,company_id,total,document_type,credited_invoice_id)values('${key(99)}','${C}',2000,'credit_note','${I}');set role authenticated;select set_config('app.hidden','${key(99)}',false)`);await expect(paga(key(1),9000)).rejects.toThrow(/residuo/);expect((await conteggi()).payments).toBe(0);});

it('annullare un acconto FIC riapre il budget locale senza cambiare il provider né riusare la chiave',async()=>{await db.exec(`update invoices set total=1000,external_provider='fattureincloud' where id='${I}'`);const p=await paga(key(1),300);await db.query('delete from invoice_payments where id=$1',[p.pagamento_id]);await expect(paga(key(1),300)).rejects.toThrow(/modificato o annullato/);await paga(key(2),1000);expect(await conteggi()).toEqual({payments:1,pn:1,paid:'0'});});
it('la fixture usa il corpo reale XML/FIC senza simulare un aggiornamento paid_amount per FIC',()=>{const source=readFileSync('supabase/migrations/20281121100000_fatture_emesse_rate_dall_xml.sql','utf8');const fixture=readFileSync('src/test/fixtures/incassi-importati/fn-update-invoice-on-payment.sql','utf8');const start=source.indexOf('CREATE OR REPLACE FUNCTION public.fn_update_invoice_on_payment()');const end=source.indexOf('$function$;',start)+'$function$;'.length;expect(fixture.startsWith(source.slice(start,end))).toBe(true);});
