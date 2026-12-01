import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
const [azienda, utente, commessa, fornitore, ddt, riga, magazzino] = [1,2,3,4,5,6,8].map(id);
let db: PGlite;
beforeAll(async () => {
  db = new PGlite(); await db.waitReady;
  await db.exec(readFileSync('src/test/fixtures/ddt_documenti_base.sql', 'utf8'));
  await db.exec(`create function utente_sola_lettura(c uuid) returns boolean language sql stable as $$ select false $$;`);
  await db.exec(readFileSync('supabase/migrations/20290214110000_ddt_consegne_materiali.sql', 'utf8'));
  await db.exec(readFileSync('docs/sql-proposte/ddt_consegna_residuo_atteso.sql', 'utf8'));
}, 60000);
beforeEach(async () => {
 await db.exec(`truncate ddt_consegne,ddt_operazioni_consegna,ddt_righe,ddt_ricezione,purchase_order_items,purchase_orders,order_items,warehouse_movements,warehouse_stock,orders,suppliers,warehouses,profiles,companies cascade;
 select set_config('test.user','${utente}',false),set_config('test.company','${azienda}',false),set_config('test.order','${commessa}',false),set_config('test.office','true',false),set_config('test.blocked','false',false);
 insert into companies values('${azienda}');insert into profiles values('${utente}');insert into orders values('${commessa}','${azienda}',null);
 insert into suppliers(id,company_id) values('${fornitore}','${azienda}');
 insert into warehouses(id,company_id) values('${magazzino}','${azienda}');
 insert into ddt_ricezione(id,company_id,order_id,supplier_id,numero_ddt,data_ricezione,destinazione) values('${ddt}','${azienda}','${commessa}','${fornitore}','TEST','2026-12-01','cantiere');
 insert into ddt_righe(id,ddt_ricezione_id,company_id,descrizione,quantita,unita_misura) values('${riga}','${ddt}','${azienda}','Materiale',10,'pz');`);
});
afterAll(async () => { await db?.close(); });
const voce = (quantita: number, patch: Record<string, unknown> = {}) => ({ riga_id: riga, quantita, destinazione: 'cantiere', order_id: commessa, crea_articolo: true, ...patch });
const conferma = (op: number, righe: unknown[]) => db.query<{ risultato: { gia_registrata: boolean } }>('select ddt_conferma_consegna($1,$2,$3::jsonb) as risultato', [id(op), ddt, JSON.stringify(righe)]);
it('retry con lo stesso identificativo e payload non registra due volte', async () => {
 const righe = [voce(3, { residuo_atteso: 10 })];
 await conferma(10, righe); expect((await conferma(10, righe)).rows[0].risultato.gia_registrata).toBe(true);
 expect((await db.query('select quantita from ddt_consegne')).rows).toEqual([{ quantita: '3' }]);
});
it('una seconda proposta sul residuo vecchio fallisce anche se la quantità starebbe nel nuovo residuo', async () => {
 await conferma(10, [voce(3, { residuo_atteso: 10 })]);
 await expect(conferma(11, [voce(3, { residuo_atteso: 10 })])).rejects.toThrow('La consegna è cambiata');
 expect((await db.query('select quantita from ddt_consegne')).rows).toEqual([{ quantita: '3' }]);
 expect((await db.query('select id from ddt_operazioni_consegna')).rows).toHaveLength(1);
 await conferma(12, [voce(3, { residuo_atteso: 7 })]);
 expect((await db.query('select quantita from ddt_consegne')).rows).toHaveLength(2);
});
it('un client precedente senza residuo visto viene respinto senza scritture', async () => {
 await expect(conferma(10, [voce(3)])).rejects.toThrow('Aggiorna l’app');
 expect((await db.query('select quantita from ddt_consegne')).rows).toHaveLength(0);
 expect((await db.query('select id from ddt_operazioni_consegna')).rows).toHaveLength(0);
});
it.each([null, '10', -1, 0])('respinge residuo atteso non valido o diverso (%s)', async (residuo) => {
 await expect(conferma(10, [voce(3, { residuo_atteso: residuo })])).rejects.toThrow();
 expect((await db.query('select id from ddt_consegne')).rows).toHaveLength(0);
 expect((await db.query('select id from ddt_operazioni_consegna')).rows).toHaveLength(0);
});
it('una riga obsoleta annulla anche le altre righe della stessa operazione', async () => {
 const riga2 = id(7);
 await db.query('insert into ddt_righe(id,ddt_ricezione_id,company_id,descrizione,quantita,unita_misura) values($1,$2,$3,$4,5,$5)',[riga2,ddt,azienda,'Seconda','pz']);
 await expect(conferma(10, [voce(2,{residuo_atteso:10}), voce(1,{riga_id:riga2,residuo_atteso:4})])).rejects.toThrow('La consegna è cambiata');
 expect((await db.query('select id from ddt_consegne')).rows).toHaveLength(0);
 expect((await db.query('select id from ddt_operazioni_consegna')).rows).toHaveLength(0);
});
it('divide 100 pezzi in 40 al magazzino e 30 al cantiere, lasciando 30 residui', async () => {
 await db.query('update ddt_righe set quantita=100 where id=$1', [riga]);
 await conferma(10, [voce(40,{residuo_atteso:100,destinazione:'magazzino',warehouse_id:magazzino}),voce(30,{residuo_atteso:100})]);
 expect((await db.query('select destinazione,quantita from ddt_consegne order by destinazione')).rows).toEqual([
  { destinazione:'cantiere', quantita:'30' }, { destinazione:'magazzino', quantita:'40' },
 ]);
 expect((await db.query<{ residuo: string }>('select r.quantita-sum(c.quantita) as residuo from ddt_righe r join ddt_consegne c on c.riga_id=r.id where r.id=$1 group by r.quantita',[riga])).rows[0].residuo).toBe('30');
});
