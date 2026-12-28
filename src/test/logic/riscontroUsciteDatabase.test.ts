/// <reference types="node" />
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { verificaUscita, type Riscontro } from "@/lib/costi/riscontroUscite";

it("protocolli, pagamenti, scadenze, conti, storni e visibilità", async () => {
  const db = new PGlite();
  const id = (n: number) => "'00000000-0000-0000-0000-"+String(n).padStart(12,"0")+"'";
  const a=id(1), b=id(2), c=id(3), p=id(4), s=id(5), k=id(6);
  const sql = readFileSync("supabase/migrations/20291225163000_uscite_protocollo_riscontro.sql","utf8");
  const leggi = async () => (await db.query<Riscontro>(`select * from riscontro_uscite(${a},array[${c}]::uuid[])`)).rows[0];
  const stato = async (is_paid=true) => verificaUscita({amount:100,vat_rate:22,is_paid},await leggi(),true);
  try {
    await db.exec(`
      create schema private; create schema auth; create role authenticated; create role anon;
      create type app_role as enum('super_admin');
      create function auth.uid() returns uuid language sql as $$select ${a}::uuid$$;
      create function has_role(uuid,app_role) returns boolean language sql as $$select false$$;
      create function user_can_read_accountant_company(uuid) returns boolean language sql as $$select false$$;
      create function get_my_company_id() returns uuid language sql as $$select ${a}::uuid$$;
      create function e_amministratore_di(uuid) returns boolean language sql as $$select false$$;
      create function has_permission(uuid,text) returns boolean language sql as $$select current_setting('test.pn',true) is distinct from 'no'$$;
      create function contabilita_puo_leggere(uuid) returns boolean language sql as $$select current_setting('test.cg',true) is distinct from 'no'$$;
      create function utente_bloccato() returns boolean language sql as $$select false$$;
      create function contabilita_puo_scrivere(uuid) returns boolean language sql as $$select $1=${a} and current_setting('test.write',true) is distinct from 'no'$$;
      create table companies(id uuid primary key,contabilita_generale_attiva boolean default true); insert into companies values(${a}),(${b});
      create table company_costs(id uuid primary key,company_id uuid,due_date date,senza_fattura boolean default true,
        annullato_il timestamptz,documento_data date,created_at timestamptz default now(),conto_generale_id uuid default ${k},order_id uuid,allocations jsonb,
        amount numeric default 100,vat_rate numeric default 22,category text,mese_competenza date,is_paid boolean default true,paid_date date,updated_at timestamptz default now());
      create table orders(id uuid,company_id uuid,commessa_generale_id uuid,created_at timestamptz,deleted_at timestamptz,protocollo_sigla text,order_code text);
      create table fattura_allegati(company_id uuid,company_cost_id uuid);
      create function company_sigla_spese_generali_leggi(uuid) returns text language sql as $$select 'SG'$$;
      create function utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
      create function user_can_access_company(uuid) returns boolean language sql as $$select true$$;
      create function dettaglio_pagamento_costo(uuid) returns jsonb language sql as $$select '{"da_verificare":false}'::jsonb$$;
      alter table company_costs enable row level security;
      create policy mia on company_costs for select using(company_id=${a});
      create table prima_nota_entries(id uuid,company_id uuid,cost_id uuid,scadenza_id uuid,amount numeric,direction text);
      create table scadenze(id uuid,company_id uuid,cost_id uuid,paid_amount numeric);
      grant update,delete on company_costs to authenticated;
      create policy scrivi on company_costs for update using(company_id=${a});
      create policy elimina on company_costs for delete using(company_id=${a});
      create table contabilita_scritture(id uuid,company_id uuid,origine text,origine_id uuid,esercizio int,numero int,storno_di uuid);
      create table contabilita_righe(scrittura_id uuid,company_id uuid,conto_id uuid,dare numeric,avere numeric);
      create table contabilita_conti(id uuid,company_id uuid,codice_standard text);
      grant usage on schema auth to authenticated;
      grant select on all tables in schema public to authenticated;
      insert into company_costs values(${c},${a},'2026-03-01'),(${id(7)},${a},'2026-01-01'),(${id(8)},${b},'2026-03-01');
      begin; ${sql} commit;
      update company_costs set due_date='2027-01-01',senza_fattura=true where id=${c};
      insert into company_costs values(${id(9)},${a},'2026-05-01',true),(${id(10)},${a},'2027-05-01',true),(${id(11)},${a},'2026-05-01',false);
      set role authenticated;
    `);
    expect((await db.query("select progressivo::int n from uscite_protocolli order by anno,progressivo")).rows).toEqual([{n:1},{n:2},{n:3},{n:1}]);
    expect(await stato()).toMatchObject({protocollo:"USF-2026-00002",prima:"Manca movimento",verifica:true});
    expect(await leggi()).toMatchObject({cantiere:"SG-USF-2",letta:false});
    await db.exec(`insert into uscite_lette values(${a},${c}); reset role;
      insert into orders values(${id(20)},${a},null,now(),null,'Che','CHERUBINI'),(${id(21)},${a},${id(20)},now(),null,null,'Figlia');
      update company_costs set order_id=${id(21)} where id=${c};
      update company_costs set order_id=order_id where id=${c}; set role authenticated;`);
    expect(await leggi()).toMatchObject({cantiere:"Che-USF-1",protocollo:"USF-2026-00002",letta:true});
    await expect(db.exec("delete from uscite_protocolli")).rejects.toThrow();
    await db.exec(`reset role; insert into scadenze values(${id(15)},${a},${c});
      insert into prima_nota_entries values(${p},${a},null,${id(15)},22,'uscita'),(${id(14)},${b},${c},null,200,'uscita');`);
    expect(await stato(false)).toMatchObject({netto:22,prima:"Parziale",contabile:"Scrittura mancante"});
    await db.exec(`update prima_nota_entries set cost_id=${c},amount=122 where id=${p};
      insert into contabilita_scritture values(${s},${a},'prima_nota',${p},2026,1,null);
      insert into contabilita_conti values(${k},${a},'13.90'),(${id(12)},${a},'06.01');
      insert into contabilita_righe values(${s},${a},${k},122,0),(${s},${a},${id(12)},0,120);`);
    expect((await stato()).verifica).toBe(true);
    await db.exec("update contabilita_righe set avere=122 where avere=120");
    expect((await stato()).contabile).toBe("Da verificare");
    await db.exec("update contabilita_conti set codice_standard='40.02' where codice_standard='13.90'");
    const verifica = (azione:string, ultimo="r.ultimo_id") => db.exec(`select uscita_verifica(${a},c.id,c.updated_at,${ultimo},'${azione}') from company_costs c join riscontro_uscite(${a},array[${c}]::uuid[]) r on r.costo=c.id`);
    await db.exec("set role authenticated; set test.write='no'");
    await expect(verifica("verificata")).rejects.toThrow(/consentita/);
    await db.exec("set test.write='yes'");
    await expect(verifica("approvata")).rejects.toThrow(/Verifica prima/);
    await verifica("verificata");
    await expect(verifica("approvata","0")).rejects.toThrow(/modificata/);
    await verifica("approvata");
    expect(await leggi()).toMatchObject({revisione:"approvata"});
    await expect(db.exec(`update company_costs set amount=999 where id=${c}`)).rejects.toThrow(/registrata/);
    await expect(db.exec(`update company_costs set is_paid=false where id=${c}`)).rejects.toThrow(/registrata/);
    await expect(db.exec(`delete from company_costs where id=${c}`)).rejects.toThrow(/registrata/);
    await verifica("riaperta");
    await db.exec("reset role");
    expect(await stato()).toMatchObject({netto:122,verifica:false,scritture:"2026/1",contabile:"Registrata"});
    await db.exec(`insert into contabilita_scritture values(${id(17)},${a},'prima_nota',${p},2026,3,null);
      insert into contabilita_righe select ${id(17)},company_id,conto_id,dare,avere from contabilita_righe where scrittura_id=${s};`);
    expect(await stato()).toMatchObject({netto:122,verifica:true,contabile:"Da verificare"});
    await db.exec(`delete from contabilita_scritture where id=${id(17)};
      insert into contabilita_scritture values(${id(18)},${a},'storno',null,2026,2,${s});`);
    expect((await stato()).contabile).toBe("Scrittura mancante");
    await expect(verifica("verificata")).rejects.toThrow(/Controlla/);
    await db.exec(`insert into prima_nota_entries values(${id(16)},${a},${c},null,122,'entrata');`);
    expect(await stato()).toMatchObject({netto:0,verifica:true});
    // 72 costi sintetici: due acconti manuali e settanta pagamenti effettivi.
    await db.exec(`
      insert into company_costs(id,company_id,due_date)
       select ('10000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,${a},'2026-03-01' from generate_series(1,72) i;
      insert into prima_nota_entries
       select id,company_id,id,null,case when right(id::text,2)='70' then 1259.77 else 100 end,'uscita'
       from company_costs where id::text like '10000000-%' and right(id::text,2)::int<=70;`);
    const righe = (await db.query<Riscontro>(`select * from riscontro_uscite(${a},array(select id from company_costs where id::text like '10000000-%'))`)).rows;
    expect(new Set(righe.map(r => r.protocollo)).size).toBe(72);
    expect(new Set(righe.map(r => r.cantiere)).size).toBe(72);
    const controlli = righe.map(r => verificaUscita({amount:Number(r.netto)||200000,is_paid:true,vat_rate:0},r,false));
    expect(controlli.filter(r => r.verifica)).toHaveLength(2);
    expect(controlli.reduce((n,r) => n + Math.round(100*r.netto!),0)).toBe(815977);
    await db.exec("set role authenticated; set test.cg='no'");
    expect(await leggi()).toMatchObject({mancanti:null,anomalie:null,scritture:null});
    await db.exec("set test.pn='no'");
    expect(await stato()).toMatchObject({netto:null,prima:"Non disponibile",verifica:false});
  } finally { await db.close(); }
}, 30000);

it("il protocollo di cantiere si corregge a mano e resta dopo i salvataggi", async () => {
  const db = new PGlite();
  const id = (n: number) => "'00000000-0000-0000-0000-"+String(n).padStart(12,"0")+"'";
  const a=id(1), b=id(2), c=id(3), k=id(6), g=id(20), h=id(22), d=id(7), e=id(9);
  const sql = readFileSync("supabase/migrations/20291225163000_uscite_protocollo_riscontro.sql","utf8");
  const nuova = readFileSync("supabase/migrations/20300131097000_uscite_protocollo_cantiere_modificabile.sql","utf8");
  const numero = async (costo: string) => (await db.query<{ cantiere: string }>(`select cantiere from riscontro_uscite(${a},array[${costo}]::uuid[])`)).rows[0].cantiere;
  const cambia = (costo: string, cartella: string, n: string, azienda = a) => db.exec(`select uscita_protocolla_cantiere(${azienda},${costo},${cartella},${n})`);
  try {
    await db.exec(`
      create schema private; create schema auth; create role authenticated; create role anon;
      create type app_role as enum('super_admin');
      create function auth.uid() returns uuid language sql as $$select ${a}::uuid$$;
      create function has_role(uuid,app_role) returns boolean language sql as $$select false$$;
      create function user_can_read_accountant_company(uuid) returns boolean language sql as $$select false$$;
      create function get_my_company_id() returns uuid language sql as $$select ${a}::uuid$$;
      create function e_amministratore_di(uuid) returns boolean language sql as $$select false$$;
      create function has_permission(uuid,text) returns boolean language sql as $$select current_setting('test.pn',true) is distinct from 'no'$$;
      create function contabilita_puo_leggere(uuid) returns boolean language sql as $$select current_setting('test.cg',true) is distinct from 'no'$$;
      create function utente_bloccato() returns boolean language sql as $$select false$$;
      create function contabilita_puo_scrivere(uuid) returns boolean language sql as $$select $1=${a} and current_setting('test.write',true) is distinct from 'no'$$;
      create table companies(id uuid primary key,contabilita_generale_attiva boolean default true); insert into companies values(${a}),(${b});
      create table company_costs(id uuid primary key,company_id uuid,due_date date,senza_fattura boolean default true,
        annullato_il timestamptz,documento_data date,created_at timestamptz default now(),conto_generale_id uuid default ${k},order_id uuid,allocations jsonb,
        amount numeric default 100,vat_rate numeric default 22,category text,mese_competenza date,is_paid boolean default true,paid_date date,updated_at timestamptz default now());
      create table orders(id uuid,company_id uuid,commessa_generale_id uuid,created_at timestamptz,deleted_at timestamptz,protocollo_sigla text,order_code text);
      create table fattura_allegati(company_id uuid,company_cost_id uuid);
      create function company_sigla_spese_generali_leggi(uuid) returns text language sql as $$select 'SG'$$;
      create function utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
      create function user_can_access_company(uuid) returns boolean language sql as $$select true$$;
      create function dettaglio_pagamento_costo(uuid) returns jsonb language sql as $$select '{"da_verificare":false}'::jsonb$$;
      alter table company_costs enable row level security;
      create policy mia on company_costs for select using(company_id=${a});
      create table prima_nota_entries(id uuid,company_id uuid,cost_id uuid,scadenza_id uuid,amount numeric,direction text);
      create table scadenze(id uuid,company_id uuid,cost_id uuid,paid_amount numeric);
      grant update,delete on company_costs to authenticated;
      create policy scrivi on company_costs for update using(company_id=${a});
      create policy elimina on company_costs for delete using(company_id=${a});
      create table contabilita_scritture(id uuid,company_id uuid,origine text,origine_id uuid,esercizio int,numero int,storno_di uuid);
      create table contabilita_righe(scrittura_id uuid,company_id uuid,conto_id uuid,dare numeric,avere numeric);
      create table contabilita_conti(id uuid,company_id uuid,codice_standard text);
      grant usage on schema auth to authenticated;
      grant select on all tables in schema public to authenticated;
      insert into company_costs values(${c},${a},'2026-03-01'),(${id(7)},${a},'2026-01-01'),(${id(8)},${b},'2026-03-01');
      insert into orders values(${g},${a},null,now(),null,'Che','CHERUBINI'),(${id(21)},${a},${g},now(),null,null,'Figlia'),
        (${h},${a},null,now(),null,'Cal','CALLIMACO'),(${id(23)},${b},null,now(),null,'Alt','ALTRUI');
      begin; ${sql} commit; alter table company_costs add column name text default 'Bollo'; begin; ${nuova} commit; begin; ${nuova} commit;
      update company_costs set order_id=${g} where id in (${c},${d});
      insert into company_costs(id,company_id,due_date,order_id) values(${e},${a},'2026-05-01',${g});
      set role authenticated;`);
    const iniziali = [await numero(c), await numero(d), await numero(e)];
    expect([...iniziali].sort()).toEqual(["Che-USF-1","Che-USF-2","Che-USF-3"]);
    expect(iniziali[2]).toBe("Che-USF-3");
    // Numero a mano, doppione rifiutato col nome dell'uscita, errore di battitura che non lascia il salto.
    await cambia(e,"null","500");
    await cambia(e,"null","12");
    expect(await numero(e)).toBe("Che-USF-12");
    await expect(cambia(c,"null","12")).rejects.toThrow(/già dell'uscita/);
    await expect(cambia(c,"null","0")).rejects.toThrow(/parte da 1/);
    await db.exec(`reset role; insert into company_costs(id,company_id,due_date,order_id) values(${id(30)},${a},'2026-05-01',${g}); set role authenticated;`);
    expect(await numero(id(30))).toBe("Che-USF-13");
    // Altra cartella: la figlia vale la generale, e un salvataggio dello stesso costo non la annulla.
    await cambia(c,`'${h.slice(1,-1)}'`,"null");
    expect(await numero(c)).toBe("Cal-USF-1");
    await db.exec(`reset role; update company_costs set order_id=order_id,allocations=allocations where id=${c}; set role authenticated;`);
    expect(await numero(c)).toBe("Cal-USF-1");
    await cambia(d,`'${id(21).slice(1,-1)}'`,"20");
    expect(await numero(d)).toBe("Che-USF-20");
    // Se il costo passa davvero altrove, la numerazione riparte da sola.
    await db.exec(`reset role; update company_costs set order_id=null where id=${c}; set role authenticated;`);
    expect(await numero(c)).toMatch(/^SG-USF-/);
    await expect(cambia(c,`'${id(23).slice(1,-1)}'`,"null")).rejects.toThrow(/non valida/);
    await expect(cambia(c,"'boh'","null")).rejects.toThrow(/non valida/);
    await expect(cambia(id(8),"'SG'","1",b)).rejects.toThrow(/permesso/);
    await db.exec("set test.write='no'");
    await expect(cambia(c,"'SG'","9")).rejects.toThrow(/permesso/);
    expect((await db.query(`select 1 from uscite_storico where costo=${e} and 'protocollo_cantiere'=any(campi)`)).rows).toHaveLength(2);
  } finally { await db.close(); }
}, 30000);
