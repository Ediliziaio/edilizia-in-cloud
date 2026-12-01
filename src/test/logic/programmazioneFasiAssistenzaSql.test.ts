import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
let db: PGlite;
beforeAll(async () => {
 db = new PGlite(); await db.waitReady;
 await db.exec(`create role anon; create role authenticated; create schema auth;
 create function auth.uid() returns uuid language sql as $$ select '${id(99)}'::uuid $$;
 create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$ select $3 = '${id(10)}'::uuid and ($2 <> 'can_view_tickets' or coalesce(current_setting('test.tickets',true),'yes') <> 'no') $$;
 create table public.orders(id uuid primary key,company_id uuid);
 create table public.order_work_phases(id uuid primary key,order_id uuid,name text);
 create table public.tickets(id uuid primary key,company_id uuid,impianto_id uuid);
 create table public.assistenza_lavorazioni(id uuid primary key,company_id uuid,ticket_id uuid,nome text);
 create table public.manutenzione_lavorazioni(id uuid primary key,company_id uuid,impianto_id uuid,nome text);
 create table public.hr_profili(id uuid primary key,company_id uuid,user_id uuid,attivo boolean,nome text,cognome text);
 create table public.mezzi(id uuid primary key,company_id uuid,deleted_at timestamptz,nome text,targa text);
 create table public.external_teams(id uuid primary key,company_id uuid);
 create table public.programmazione_giornate(id uuid primary key default gen_random_uuid(),company_id uuid,giorno date,stato text default 'bozza',versione int default 0,pubblicata_at timestamptz,modificata_dopo boolean default false,completa boolean default true,updated_by uuid,updated_at timestamptz,unique(company_id,giorno));
 create table public.programmazione_interventi(id uuid primary key,company_id uuid,giornata_id uuid references public.programmazione_giornate(id) on delete cascade,posizione int,tipo text,order_id uuid,fase_id uuid,fonte_id uuid,titolo text,codice text,indirizzo text,lat double precision,lng double precision,inizio time,fine time,momento text,servono smallint,capo_hr_profilo_id uuid,note text,richiede text[]);
 create table public.programmazione_persone(intervento_id uuid references public.programmazione_interventi(id) on delete cascade,hr_profilo_id uuid,company_id uuid,posizione smallint);
 create table public.programmazione_mezzi(intervento_id uuid references public.programmazione_interventi(id) on delete cascade,mezzo_id uuid,company_id uuid);
 create table public.programmazione_esterni(intervento_id uuid references public.programmazione_interventi(id) on delete cascade,external_team_id uuid,company_id uuid);
 create table public.programmazione_avvisi(giornata_id uuid,hr_profilo_id uuid,visto_at timestamptz);
 insert into public.tickets values('${id(1)}','${id(10)}','${id(20)}'),('${id(2)}','${id(10)}','${id(21)}'),('${id(3)}','${id(11)}','${id(22)}');
 insert into public.assistenza_lavorazioni values('${id(30)}','${id(10)}','${id(1)}','Controllo'),('${id(31)}','${id(11)}','${id(3)}','Altra azienda');
 insert into public.manutenzione_lavorazioni values('${id(40)}','${id(10)}','${id(20)}','Manutenzione');`);
 await db.exec(readFileSync('supabase/migrations/20290724103600_programmazione_fasi_assistenza.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20290724103600_programmazione_fasi_assistenza.sql','utf8'));
},60000);
afterAll(async () => { await db?.close(); });
const salva = (faseId: string | null, fonteId=id(1)) => db.query('select public.programmazione_salva($1,$2,$3::jsonb,$4,true)',[id(10),'2026-11-30',JSON.stringify([{ id:id(50),tipo:'manutenzione',fonteId,faseId,titolo:'Intervento',persone:[],mezzi:[],esterni:[] }]),null]);
it('salva e rilegge una fase di assistenza e una fase di manutenzione', async () => {
 for (const fase of [id(30),id(40)]) {
  await salva(fase);
  const result = await db.query<{ data: { interventi: { faseId: string }[] } }>('select public.programmazione_leggi($1,$2) as data',[id(10),'2026-11-30']);
  expect(result.rows[0].data.interventi[0].faseId).toBe(fase);
 }
});
it('conserva la fase senza permessi assistenza e impedisce di cambiarla o rimuoverla', async () => {
 await db.exec("select set_config('test.tickets','yes',false)"); await salva(id(30));
 await db.exec("select set_config('test.tickets','no',false)"); await salva(id(30));
 await expect(salva(id(40))).rejects.toThrow('permesso');
 await expect(salva(null)).rejects.toThrow('permesso');
 await expect(db.query('select public.programmazione_salva($1,$2,$3::jsonb,$4,true)',[id(10),'2026-11-30',JSON.stringify([{ id:id(50),tipo:'altro',fonteId:id(1),faseId:null,titolo:'Intervento',persone:[],mezzi:[],esterni:[] }]),null])).rejects.toThrow('permesso');
 const risultato = await db.query<{ data: { interventi: { faseId: string }[] } }>('select public.programmazione_leggi($1,$2) as data',[id(10),'2026-11-30']);
 expect(risultato.rows[0].data.interventi[0].faseId).toBe(id(30));
 await db.exec("select set_config('test.tickets','yes',false)");
});
it('mostra il nome della fase alla persona assegnata dopo la pubblicazione', async () => {
 await db.exec("select set_config('test.tickets','yes',false)"); await salva(id(30));
 await db.query('insert into public.hr_profili(id,company_id,user_id,attivo,nome,cognome) values($1,$2,$3,true,$4,$5)',[id(60),id(10),id(99),'Luca','Demo']);
 await db.query('insert into public.programmazione_persone(intervento_id,hr_profilo_id,company_id,posizione) values($1,$2,$3,1)',[id(50),id(60),id(10)]);
 await db.query("update public.programmazione_giornate set stato='pubblicata' where company_id=$1",[id(10)]);
 const risultato = await db.query<{ data: { fase: string; faseId: string }[] }>("select public.campo_mio_programma('2026-11-30') as data");
 expect(risultato.rows[0].data[0]).toMatchObject({ fase: 'Controllo', faseId: id(30) });
});
it('non collega fasi di un altro ticket o di un’altra azienda', async () => {
 await salva(id(40));
 await expect(salva(id(30),id(2))).rejects.toThrow('non appartiene');
 await expect(salva(id(31),id(3))).rejects.toThrow('non appartiene');
 const result = await db.query<{ fase_manutenzione_id: string | null }>('select fase_manutenzione_id from public.programmazione_interventi');
 expect(result.rows[0].fase_manutenzione_id).toBe(id(40));
});
it('nega la programmazione di un’altra azienda e non sovrascrive una versione cambiata', async () => {
 await expect(db.query('select public.programmazione_leggi($1,$2)',[id(11),'2026-11-30'])).rejects.toThrow('permesso');
 await expect(db.query('select public.programmazione_salva($1,$2,$3::jsonb,$4,true)',[id(10),'2026-11-30','[]',-1])).rejects.toThrow('Qualcun altro');
 const risultato = await db.query<{ data: { interventi: unknown[] } }>('select public.programmazione_leggi($1,$2) as data',[id(10),'2026-11-30']);
 expect(risultato.rows[0].data.interventi).toHaveLength(1);
});
