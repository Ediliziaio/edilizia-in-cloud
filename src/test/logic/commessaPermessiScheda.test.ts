import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const migrazione = (nome: string) => readFileSync(`supabase/migrations/${nome}.sql`, "utf8");
const funzione = (file: string, nome: string) => {
  const sql = migrazione(file);
  const start = sql.toLowerCase().indexOf("create or replace function public." + nome + "(");
  const end = sql.indexOf("$function$;", start);
  if (start < 0 || end < 0) throw new Error(nome);
  return sql.slice(start, end + "$function$;".length);
};

it("lega le fatture alla scheda del Super Admin senza dare privilegi a staff o utenti bloccati", async () => {
  const db = new PGlite();
  const a = "10000000-0000-4000-8000-000000000001";
  const b = "10000000-0000-4000-8000-000000000002";
  const user = "10000000-0000-4000-8000-000000000003";
  // Stessa espressione della RPC. Solo le tabelle di contesto e i ruoli sono sintetici.
  const accesso = migrazione("20290803092100_fattura_collisioni_da_verificare")
    .split("function public.fattura_documenti_commessa_protetti(")[1].split("accesso_fatturazione:=")[1].split(";")[0];
  try {
    await db.exec(`
      create schema auth;
      create type app_role as enum ('super_admin');
      create table profiles(id uuid, company_id uuid);
      insert into profiles values ('${user}','${a}');
      create table multi_company_access(user_id uuid,company_id uuid,status text,expires_at timestamptz);
      create table active_impersonations(admin_user_id uuid,target_company_id uuid,expires_at timestamptz,created_at timestamptz);
      insert into active_impersonations values ('${user}','${b}',now()+interval '1 hour',now());
      create table active_company_selection(user_id uuid,company_id uuid);
      create function auth.uid() returns uuid language sql as $$select '${user}'::uuid$$;
      create function has_role(uuid,app_role) returns boolean language sql as $$select current_setting('test.sa')::boolean$$;
      create function utente_bloccato() returns boolean language sql as $$select current_setting('test.blocked')::boolean$$;
      create function utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
      create function aziende_con_permesso(text) returns uuid[] language sql as $$select '{}'::uuid[]$$;
      create function user_can_read_accountant_company(uuid) returns boolean language sql as $$select false$$;
      create function user_can_write_accountant_company(uuid) returns boolean language sql as $$select false$$;
      create function user_can_access_company(uuid) returns boolean language sql as $$select has_role(auth.uid(),'super_admin') or $1='${a}'::uuid$$;
      ${funzione("20281127100000_azienda_per_scheda","get_effective_company_id")}
      create function get_my_company_id() returns uuid language sql as $$select get_effective_company_id()$$;
      ${funzione("20280926041500_documenti_fiscali_col_permesso","puo_gestire_documento_fiscale")}
      create function completo(p_company uuid) returns boolean language sql as $$select ${accesso}$$;
      set test.sa='true';
      set test.blocked='false';
      set request.headers='{}';
    `);
    const leggi = async () => (await db.query("select completo($1) as a, completo($2) as b", [a,b])).rows[0];
    expect(await leggi()).toEqual({a:false,b:true});
    await db.query("select set_config('request.headers',$1,false)", [JSON.stringify({"x-azienda-scheda":a})]);
    expect(await leggi()).toEqual({a:true,b:false});
    await db.exec("set test.blocked='true'");
    expect(await leggi()).toEqual({a:false,b:false});
    await db.exec("set test.blocked='false'; set test.sa='false'");
    expect(await leggi()).toEqual({a:false,b:false});
    await db.query("select set_config('request.headers',$1,false)", [JSON.stringify({"x-azienda-scheda":b})]);
    expect(await leggi()).toEqual({a:false,b:false});
  } finally { await db.close(); }
}, 90000);
