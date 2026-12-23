/**
 * Lo studio con delega: ricezione e detraibilità degli acquisti, rettifica di una scrittura (20300119091000) e
 * file originali (20300119092000). SQL vero su un database isolato; le funzioni da toccare hanno solo il controllo
 * d'accesso, perché è l'unica cosa che la migrazione cambia.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OPER = id(1), LETTURA = id(2), SOSPESO = id(3), ESTRANEO = id(4), A = id(11), B = id(12);
const sql = (f: string) => readFileSync(`supabase/migrations/${f}.sql`, "utf8");
const DELEGHE = sql("20300119091000_studio_deleghe_ricezione_e_detraibilita"), FILE = sql("20300119092000_studio_file_originali");
const guardata = (nome: string, argomenti: string, corpo: string) => `create function public.${nome}(${argomenti}) returns text language plpgsql security definer as $f$ begin ${corpo} return 'fatto'; end $f$;`;

let db: PGlite;
const come = async (u: string, q: string, v: unknown[] = []) => {
  await db.exec(`reset role; select set_config('test.uid','${u}',false); set role authenticated`);
  try { return (await db.query<Record<string, unknown>>(q, v)).rows; } finally { await db.exec("reset role"); }
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
  create schema auth; create schema private; create schema storage; create role authenticated; create role anon; create role service_role;
  grant usage on schema auth, private, storage to authenticated;
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid', true),'')::uuid$$;
  create table accountant_firms(id uuid, status text); create table accountant_firm_members(firm_id uuid, user_id uuid, status text, role text default 'collaborator');
  create table accountant_company_access(firm_id uuid, company_id uuid, status text, access_mode text);
  create table contabilita_scritture(id uuid, company_id uuid); create table storage.objects(bucket_id text, name text);
  alter table storage.objects enable row level security; grant select, insert, delete on storage.objects to authenticated;
  create function storage.foldername(n text) returns text[] language sql immutable as $$select (string_to_array(n,'/'))[1:array_length(string_to_array(n,'/'),1)-1]$$;
  create function azienda_del_percorso(n text) returns uuid language sql immutable as $$select case when n ~ '^[0-9a-f-]{36}/' then split_part(n,'/',1)::uuid end$$;
  create function utente_bloccato() returns boolean language sql as $$select false$$;
  create function utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
  create function get_effective_company_id() returns uuid language sql as $$select null::uuid$$;
  create function user_can_write_accountant_company(p uuid) returns boolean language sql stable security definer as $$select exists(select 1 from public.accountant_company_access a
    join public.accountant_firm_members m on m.firm_id=a.firm_id where m.user_id=auth.uid() and a.company_id=p and a.status='active' and a.access_mode='operational')$$;
  create function private.fisco_puo_scrivere(p uuid) returns boolean language sql stable security definer as $$select public.user_can_write_accountant_company(p)$$;
  create function fiscalita_verifica_scrittura(p uuid) returns void language plpgsql as $$begin raise exception 'Operazione fiscale non autorizzata' using errcode='42501'; end$$;
  ${guardata("fiscalita_dichiara_ricezione", "p_company uuid, p_ids uuid[], p_data date", "perform public.fiscalita_verifica_scrittura(p_company);")}
  ${guardata("fiscalita_imposta_detraibilita", "p_company uuid, p_ids uuid[], p_percentuale numeric", "PERFORM public.fiscalita_verifica_scrittura(p_company);")}
  create function public.contabilita_rettifica_scrittura(p_scrittura uuid, p_data date, p_causale text, p_descrizione text, p_documento_numero text, p_documento_data date, p_righe jsonb)
    returns text language plpgsql security definer as $f$ declare s public.contabilita_scritture; begin
    select * into s from public.contabilita_scritture where id = p_scrittura;
    if not found or s.company_id is distinct from public.get_effective_company_id() then raise exception 'Scrittura non trovata' using errcode='42501'; end if;
    return 'fatto'; end $f$;
  insert into accountant_firms values('${id(21)}','active'),('${id(22)}','active'),('${id(23)}','suspended');
  insert into accountant_firm_members values('${id(21)}','${OPER}','active'),('${id(22)}','${LETTURA}','active'),('${id(23)}','${SOSPESO}','active');
  insert into accountant_company_access values('${id(21)}','${A}','active','operational'),('${id(22)}','${A}','active','read_only'),('${id(23)}','${A}','active','operational');
  insert into contabilita_scritture values('${id(31)}','${A}'),('${id(32)}','${B}');
  insert into storage.objects values('fatture-xml','${A}/f.xml'),('prima-nota-attachments','${A}/r.pdf'),('order-attachments','${A}/foto.jpg'),('fatture-xml','${B}/f.xml');
  `);
  for (const f of [DELEGHE, FILE, DELEGHE, FILE]) await db.exec(`begin;\n${f}\ncommit;`); // due volte: si può rilanciare
}, 60_000);
afterAll(() => db?.close());

describe("comandi del fisco e della contabilità", () => {
  const comandi: [string, unknown[]][] = [
    ["select fiscalita_dichiara_ricezione($1,'{}',null) r", [A]], ["select fiscalita_imposta_detraibilita($1,'{}',40) r", [A]],
    ["select contabilita_rettifica_scrittura($1,null,null,null,null,null,null) r", [id(31)]]];
  it.each(comandi)("%s: solo la delega operativa", async (q, v) => {
    expect((await come(OPER, q, v))[0].r).toBe("fatto");
    for (const u of [LETTURA, ESTRANEO]) await expect(come(u, q, v)).rejects.toThrow(/non autorizzata|non trovata/);
  });
  it("mai su un'azienda senza delega", async () => {
    await expect(come(OPER, "select fiscalita_dichiara_ricezione($1,'{}',null)", [B])).rejects.toThrow(/non autorizzata/);
    await expect(come(OPER, "select contabilita_rettifica_scrittura($1,null,null,null,null,null,null)", [id(32)])).rejects.toThrow(/non trovata/);
  });
  it("se la funzione è cambiata la migrazione si ferma invece di riscriverla", async () => {
    await db.exec("create or replace function public.fiscalita_dichiara_ricezione(p_company uuid, p_ids uuid[], p_data date) returns text language plpgsql as $f$ begin return 'altra'; end $f$;");
    await expect(db.exec(`begin;\n${DELEGHE}\ncommit;`)).rejects.toThrow(/è cambiata/);
    await db.exec("rollback");
  });
});

it("originali: fatture e prima nota dell'azienda delegata, solo in lettura e solo con lo studio attivo", async () => {
  for (const u of [OPER, LETTURA]) expect((await come(u, "select name from storage.objects order by name")).map((r) => r.name)).toEqual([`${A}/f.xml`, `${A}/r.pdf`]);
  for (const u of [SOSPESO, ESTRANEO]) expect(await come(u, "select name from storage.objects")).toEqual([]);
  await expect(come(OPER, "insert into storage.objects values('fatture-xml',$1)", [`${A}/finto.xml`])).rejects.toThrow(/row-level security/);
  expect(await come(OPER, "delete from storage.objects returning name")).toEqual([]);
});
