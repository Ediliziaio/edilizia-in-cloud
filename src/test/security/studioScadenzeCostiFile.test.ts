/**
 * Scadenze, costi e file originali leggibili dallo studio delegato.
 * SQL vero (docs/sql-proposte, non ancora applicato) su un database isolato. Regole, controlli e
 * funzioni dei saldi sono ridotti all'osso, ma con le stesse righe che la proposta va a cambiare.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STUDIO = id(1), CONTABILE = id(21), USCITO = id(22), ESTRANEO = id(23), ADMIN = id(24), DOPPIO = id(25);
const OPERATIVA = id(11), LETTURA = id(12), INVITATA = id(13), SOSPESA = id(14), ALTRA = id(15);
const leggi = (f: string) => readFileSync(`docs/sql-proposte/${f}.sql`, "utf8");
const primo = leggi("20291216190000_studio_contabilita_e_iva");
const FUNZIONI = primo.slice(primo.indexOf("CREATE OR REPLACE FUNCTION private.studio_aziende_delegate"), primo.indexOf("-- 2. Contabilità generale"));
const SECONDA = leggi("20291216200000_studio_prima_nota_e_importate");
const SQL = leggi("20291216205000_studio_scadenze_costi_e_file");
const controllo = (nome: string, righe: string) => `
  CREATE FUNCTION private.${nome}() RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public' AS $function$
  declare e record;p record;
  begin
   for e in select *from(values
${righe})v(relation,policy,command,perm_flag,role_names,qual)loop
    select *into p from pg_policy where polrelid=to_regclass('public.'||e.relation) and polname=e.policy;
    if pg_get_expr(p.polqual,p.polrelid)is distinct from e.qual then raise exception 'DRIFT ${nome}';end if;
   end loop;
  end $function$;`;
const rigaControllo = (t: string, ruoli: string) => `('${t}','commercial_ancestor_select','r',false,${ruoli}::text[],'commercial_ancestor_access(company_id, to_jsonb(${t}.*))')`;

async function prepara() {
  const db = new PGlite();
  await db.exec(`
  create schema auth; create schema private; create schema storage; create role authenticated; create role anon; create role service_role;
  grant usage on schema auth, public, private, storage to authenticated;
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid', true), '')::uuid$$;
  create table ruoli(user_id uuid, company_id uuid);
  create table accountant_firm_members(firm_id uuid, user_id uuid, status text);
  create table accountant_company_access(firm_id uuid, company_id uuid, status text, access_mode text);
  insert into ruoli values('${ADMIN}','${OPERATIVA}'),('${DOPPIO}','${OPERATIVA}');
  insert into accountant_firm_members values('${STUDIO}','${CONTABILE}','active'),('${STUDIO}','${DOPPIO}','active'),('${STUDIO}','${USCITO}','suspended');
  insert into accountant_company_access values('${STUDIO}','${OPERATIVA}','active','operational'),('${STUDIO}','${LETTURA}','active','read_only'),
    ('${STUDIO}','${INVITATA}','invited','operational'),('${STUDIO}','${SOSPESA}','suspended','operational');
  create function utente_bloccato() returns boolean language sql stable as $$select false$$;
  create function user_can_read_accountant_company(c uuid) returns boolean language sql stable security definer as $$select exists(select 1 from public.accountant_company_access a join public.accountant_firm_members m using(firm_id) where m.user_id=auth.uid() and a.company_id=c)$$;
  create function user_can_write_accountant_company(c uuid) returns boolean language sql stable security definer as $$select exists(select 1 from public.accountant_company_access a join public.accountant_firm_members m using(firm_id) where m.user_id=auth.uid() and m.status='active' and a.status='active' and a.company_id=c and a.access_mode='operational')$$;
  create function mia(c uuid) returns boolean language sql stable security definer as $$select exists(select 1 from public.ruoli where user_id=auth.uid() and company_id=c)$$;
  create function aziende_con_uno_dei_permessi(p text[]) returns uuid[] language sql stable security definer as $$select coalesce(array_agg(company_id),'{}') from public.ruoli where user_id=auth.uid()$$;
  create function azienda_del_percorso(p text) returns uuid language sql immutable as $$select case when split_part(p,'/',1) ~ '^[0-9a-f-]{36}$' then split_part(p,'/',1)::uuid end$$;
  create table invoices(id uuid, company_id uuid); create table invoice_lines(invoice_id uuid); create table invoice_payments(invoice_id uuid, company_id uuid);
  create table prima_nota_entries(company_id uuid); create table tickets(company_id uuid);
  create table scadenze(id uuid, company_id uuid, invoice_id uuid, amount numeric default 1);
  create table company_costs(id uuid, company_id uuid, amount numeric default 1);
  create table rate_fornitori(company_cost_id uuid, company_id uuid, stato text default 'da_pagare');
  create table scadenze_date_concordate(scadenza_id uuid, company_id uuid, data_concordata date);
  create table storage.objects(bucket_id text, name text);
  create function commercial_ancestor_access(c uuid, r jsonb, a text default 'view') returns boolean language sql stable security definer as $$
    select public.mia(coalesce(c, (select i.company_id from public.invoices i where i.id=(r->>'invoice_id')::uuid)))$$;
  insert into invoices select x,x from unnest(array['${OPERATIVA}','${LETTURA}','${INVITATA}','${SOSPESA}','${ALTRA}']::uuid[]) x;
  insert into invoice_lines select id from invoices; insert into invoice_payments select id,company_id from invoices;
  insert into prima_nota_entries select company_id from invoices; insert into tickets select company_id from invoices;
  insert into scadenze select id,company_id,id from invoices; insert into company_costs select id,company_id from invoices;
  insert into rate_fornitori select id,company_id from invoices; insert into scadenze_date_concordate select id,company_id,'2026-12-31' from invoices;
  insert into storage.objects select b,company_id||'/file.xml' from invoices, unnest(array['fatture-xml','prima-nota-attachments','buste-paga']) b;
  insert into storage.objects values('fatture-xml','senza-azienda/file.xml');
  grant select, insert, update, delete on all tables in schema public to authenticated; grant select on storage.objects to authenticated;
  alter table storage.objects enable row level security;
  create function private.scadenza_saldo_native_read(r public.scadenze) returns boolean language sql stable security definer set search_path to 'pg_catalog','public' as $function$
   select coalesce(public.utente_bloccato()is false
   and public.commercial_ancestor_access(r.company_id,to_jsonb(r))
   and(public.mia(r.company_id)or public.user_can_read_accountant_company(r.company_id)),false)$function$;
  create function private.costo_saldo_native_read(r public.company_costs) returns boolean language sql stable security definer set search_path to 'pg_catalog','public' as $function$
   select not public.utente_bloccato()and public.commercial_ancestor_access((r).company_id,to_jsonb(r))and(
   public.mia((r).company_id)or public.user_can_read_accountant_company((r).company_id))$function$;
  `);
  for (const t of ["invoices", "invoice_payments", "prima_nota_entries", "tickets", "scadenze", "company_costs"])
    await db.exec(`alter table ${t} enable row level security;
      create policy leggi on ${t} for select to authenticated using (user_can_read_accountant_company(company_id) or mia(company_id));
      create policy scrivi on ${t} for all to authenticated using (user_can_write_accountant_company(company_id) or mia(company_id));
      create policy commercial_ancestor_select on ${t} as restrictive for select to authenticated using (commercial_ancestor_access(company_id, to_jsonb(${t}.*)));
      create policy commercial_ancestor_insert on ${t} as restrictive for insert to authenticated with check (commercial_ancestor_access(company_id, to_jsonb(${t}.*), 'create'));
      create policy commercial_ancestor_delete on ${t} as restrictive for delete to authenticated using (commercial_ancestor_access(company_id, to_jsonb(${t}.*), 'delete'));
      create policy commercial_ancestor_update on ${t} as restrictive for update to authenticated using (commercial_ancestor_access(company_id, to_jsonb(${t}.*), 'edit'));`);
  await db.exec(`alter table invoice_lines enable row level security;
    create policy commercial_ancestor_select on invoice_lines as restrictive for select to authenticated using (commercial_ancestor_access(null::uuid, to_jsonb(invoice_lines.*)));
    alter table rate_fornitori enable row level security; alter table scadenze_date_concordate enable row level security;
    create policy leggi on rate_fornitori for select to authenticated using (exists(select 1 from company_costs c where c.id=rate_fornitori.company_cost_id));
    create policy modifica on rate_fornitori for update to authenticated using (user_can_write_accountant_company(company_id) or mia(company_id));
    create policy leggi on scadenze_date_concordate for select to authenticated using (exists(select 1 from scadenze s where s.id=scadenza_id));
    create policy modifica on scadenze_date_concordate for update to authenticated using (user_can_write_accountant_company(company_id) or mia(company_id));
    create policy inserisci on scadenze_date_concordate for insert to authenticated with check (user_can_write_accountant_company(company_id) or mia(company_id));
    create function private.scadenze_saldi_autorizzati(p_company uuid, p_ids uuid[]) returns table(id uuid, amount numeric) language plpgsql stable security definer set search_path to 'pg_catalog','public' as $function$
    begin
     perform private.scadenze_saldi_policy_contract();
     if exists(select 1 from unnest(p_ids)w(id)where not exists(select 1 from public.scadenze s where s.id=w.id and s.company_id=p_company and private.scadenza_saldo_native_read(s)))then raise exception 'Scadenza non disponibile';end if;
     if exists(select 1 from public.scadenze s join public.invoices i on i.id=s.invoice_id where s.id=any(p_ids)
     and(i.company_id<>s.company_id or(public.commercial_ancestor_access(i.company_id,to_jsonb(i))is not true)))then raise exception 'Fonte della scadenza non disponibile';end if;
     return query select s.id,s.amount from public.scadenze s where s.id=any(p_ids);
    end $function$;
    ${controllo("scadenze_saldi_policy_contract", `${rigaControllo("invoices", "'{authenticated}'")},\n${rigaControllo("scadenze", "'{authenticated}'")}`)}
    ${controllo("ricevute_reader_policy_contract", rigaControllo("company_costs", "array['authenticated']"))}
    create function costi_letti(p uuid) returns boolean language sql stable security definer as $$select bool_and(private.costo_saldo_native_read(c)) from public.company_costs c where c.company_id=p$$;`);
  return db;
}
const applica = (db: PGlite, sql: string) => db.exec("begin;" + sql + "commit;").catch(async (e) => { await db.exec("rollback"); throw e; });
let db: PGlite;
beforeAll(async () => {
  db = await prepara();
  await db.exec(FUNZIONI);
  await applica(db, SECONDA);
  await applica(db, SQL);
  await applica(db, SQL);
}, 60_000);
afterAll(() => db?.close());

async function come(utente: string, sql: string) {
  await db.exec(`reset role; select set_config('test.uid','${utente}',false); set role authenticated`);
  return (await db.query<{ r: unknown }>(sql)).rows.map((x) => x.r);
}
const aziende = (u: string, t: string) => come(u, `select company_id as r from ${t} order by 1`);
const TABELLE = ["scadenze", "company_costs", "rate_fornitori", "scadenze_date_concordate"];

describe("studio delegato: scadenze e costi", () => {
  it("legge solo le aziende con delega attiva; uscito ed estraneo niente; l'azienda le sue", async () => {
    for (const t of TABELLE) {
      expect(await aziende(CONTABILE, t), t).toEqual([OPERATIVA, LETTURA]);
      expect(await aziende(USCITO, t), t).toEqual([]);
      expect(await aziende(ESTRANEO, t), t).toEqual([]);
      expect(await aziende(ADMIN, t), t).toEqual([OPERATIVA]);
    }
    expect(await aziende(CONTABILE, "tickets")).toEqual([]);
  });
  it("i saldi si calcolano per le aziende delegate e si rifiutano per le altre", async () => {
    const saldo = (u: string, c: string) => come(u, `select amount::int as r from private.scadenze_saldi_autorizzati('${c}',array['${c}']::uuid[])`);
    await db.exec("reset role; grant execute on all functions in schema private to authenticated");
    for (const c of [OPERATIVA, LETTURA]) {
      expect(await saldo(CONTABILE, c)).toEqual([1]);
      expect(await come(CONTABILE, `select costi_letti('${c}') as r`)).toEqual([true]);
    }
    for (const c of [INVITATA, SOSPESA, ALTRA]) {
      await expect(saldo(CONTABILE, c)).rejects.toThrow(/non disponibile/);
      expect(await come(CONTABILE, `select costi_letti('${c}') as r`)).toEqual([false]);
    }
    expect(await saldo(ADMIN, OPERATIVA)).toEqual([1]);
  });
  it("nemmeno la delega operativa scrive; l'azienda, e chi ne fa parte oltre allo studio, sì", async () => {
    const cambi = [["scadenze", "amount=2"], ["company_costs", "amount=2"], ["rate_fornitori", "stato='pagata'"], ["scadenze_date_concordate", "data_concordata='2027-01-31'"]];
    for (const [t, set] of cambi) {
      expect(await come(CONTABILE, `update ${t} set ${set} returning company_id as r`), t).toEqual([]);
      for (const u of [ADMIN, DOPPIO]) expect(await come(u, `update ${t} set ${set} where company_id='${OPERATIVA}' returning company_id as r`), t).toEqual([OPERATIVA]);
    }
    for (const t of ["scadenze", "company_costs"]) {
      expect(await come(CONTABILE, `delete from ${t} returning company_id as r`), t).toEqual([]);
      await expect(come(CONTABILE, `insert into ${t}(id,company_id) values('${id(90)}','${OPERATIVA}')`), t).rejects.toThrow(/row-level security/);
    }
    await expect(come(CONTABILE, `insert into scadenze_date_concordate values('${OPERATIVA}','${OPERATIVA}','2027-01-01')`)).rejects.toThrow(/row-level security/);
  });
});

describe("file originali", () => {
  it("XML e allegati della Prima nota delle aziende delegate, nessun altro archivio", async () => {
    const file = (u: string) => come(u, "select bucket_id||':'||split_part(name,'/',1) as r from storage.objects order by 1");
    expect(await file(CONTABILE)).toEqual(["fatture-xml", "prima-nota-attachments"].flatMap((b) => [`${b}:${OPERATIVA}`, `${b}:${LETTURA}`]));
    expect(await file(USCITO)).toEqual([]);
    expect(await file(ESTRANEO)).toEqual([]);
  });
});

describe("i controlli di scadenzario e pagamenti restano in piedi", () => {
  it("passano con le regole nuove e si accorgono di una cambiata a mano", async () => {
    await db.exec("reset role; select private.scadenze_saldi_policy_contract(); select private.ricevute_reader_policy_contract()");
    for (const [t, c] of [["scadenze", "scadenze_saldi"], ["company_costs", "ricevute_reader"]]) {
      await db.exec(`begin; alter policy commercial_ancestor_select on ${t} using (true)`);
      await expect(db.query(`select private.${c}_policy_contract()`), t).rejects.toThrow(/DRIFT/);
      await db.exec("rollback");
    }
  });
  it("fuori ordine, o con una funzione già cambiata, si ferma e non lascia niente a metà", async () => {
    const nuovo = await prepara();
    const stato = async () => (await nuovo.query("select polrelid::regclass::text t, polname, pg_get_expr(polqual,polrelid) q from pg_policy union all select oid::regprocedure::text,'',prosrc from pg_proc where pronamespace='private'::regnamespace order by 1,2")).rows;
    await nuovo.exec(FUNZIONI);
    let prima = await stato();
    await expect(applica(nuovo, SQL)).rejects.toThrow(/Prima va applicata/);
    expect(await stato()).toEqual(prima);
    await applica(nuovo, SECONDA);
    await nuovo.exec("create or replace function private.costo_saldo_native_read(r public.company_costs) returns boolean language sql stable security definer as 'select public.mia((r).company_id)'");
    prima = await stato();
    await expect(applica(nuovo, SQL)).rejects.toThrow(/è cambiata: rivedere/);
    expect(await stato()).toEqual(prima);
    await nuovo.close();
  }, 60_000);
});
