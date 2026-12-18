/**
 * Contabilità e liquidazione IVA per lo studio delegato.
 * SQL vero (docs/sql-proposte, non ancora applicato) su un database isolato. I «passacarte»
 * commerciali hanno lo stesso testo della produzione; i calcoli sono segnaposto che rispondono
 * «completo» o «parziale», perché qui conta QUALE calcolo riceve ogni persona.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STUDIO = id(1);
const CONTABILE = id(21), USCITO = id(22), ESTRANEO = id(23), ADMIN = id(24), STAFF = id(25);
/** La stessa persona dello studio, con una delega diversa su ogni azienda. */
const OPERATIVA = id(11), SOLO_LETTURA = id(12), INVITATA = id(13), SOSPESA = id(14), ALTRA = id(15);
const SQL = "docs/sql-proposte/20291216190000_studio_contabilita_e_iva.sql";

const passacarte = (nome: string, numero: number, firma: string, quanti: number, ristretto: "raw" | "rls", stabile = false) => {
  const a = Array.from({ length: quanti }, (_, i) => `$${i + 1}`).join(",");
  const corpo = (schema: string, f: string, esito: string, definer: boolean) =>
    `create function ${schema}.${f}(${firma}) returns jsonb language sql ${definer ? "security definer" : ""} as $$select to_jsonb('${esito}'::text)$$;`;
  return `
  ${[1153376, 1460519].includes(numero) ? "" : corpo("private", `commercial_raw_rpc_${numero}`, "completo", true)}
  ${ristretto === "rls" ? corpo("private", `commercial_rls_rpc_${numero}`, "parziale", false) + `revoke all on function private.commercial_raw_rpc_${numero} from public;` : ""}
  create function public.commercial_guard_rpc_${numero}(${firma}) returns jsonb language sql security definer as $$select private.commercial_raw_rpc_${numero}(${a})$$;
  CREATE OR REPLACE FUNCTION public.${nome}(${firma}) RETURNS jsonb LANGUAGE plpgsql ${stabile ? "STABLE" : ""} SET search_path TO ''
  AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_${numero}(${a}); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_${ristretto}_rpc_${numero}(${a}); ELSE RETURN public.commercial_guard_rpc_${numero}(${a}); END IF;END $function$;`;
};

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
  create schema auth; create schema private; create role authenticated; create role anon; create role service_role;
  grant usage on schema auth, public, private to authenticated, anon;
  create type app_role as enum('super_admin','company_admin','staff');
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid', true), '')::uuid$$;
  create table bloccati(id uuid);
  create table ruoli(user_id uuid, company_id uuid, admin boolean);
  create table accountant_firms(id uuid primary key, status text);
  insert into accountant_firms values('${STUDIO}','active');
  create table accountant_firm_members(firm_id uuid, user_id uuid, status text);
  create table accountant_company_access(firm_id uuid, company_id uuid, status text, access_mode text);
  insert into accountant_firm_members values('${STUDIO}','${CONTABILE}','active'),('${STUDIO}','${USCITO}','suspended');
  insert into accountant_company_access values('${STUDIO}','${OPERATIVA}','active','operational'),('${STUDIO}','${SOLO_LETTURA}','active','read_only'),
    ('${STUDIO}','${INVITATA}','invited','operational'),('${STUDIO}','${SOSPESA}','suspended','operational');
  insert into ruoli values('${ADMIN}','${OPERATIVA}',true),('${ADMIN}','${SOLO_LETTURA}',true),('${STAFF}','${OPERATIVA}',false);

  create function utente_bloccato() returns boolean language sql stable security definer as $$select exists(select 1 from public.bloccati where id=auth.uid())$$;
  create function get_my_company_id() returns uuid language sql stable security definer as $$select coalesce((select company_id from public.ruoli where user_id=auth.uid() limit 1),'00000000-0000-0000-0000-000000000000')$$;
  create function get_effective_company_id() returns uuid language sql stable security definer as $$select public.get_my_company_id()$$;
  create function e_amministratore_di(c uuid) returns boolean language sql stable security definer as $$select exists(select 1 from public.ruoli where user_id=auth.uid() and company_id=c and admin)$$;
  create function has_role(u uuid, r public.app_role) returns boolean language sql stable as $$select false$$;
  create function aziende_con_permesso(text) returns uuid[] language sql stable as $$select '{}'::uuid[]$$;
  create function utente_sola_lettura(uuid) returns boolean language sql stable as $$select false$$;
  create function user_can_write_accountant_company(c uuid) returns boolean language sql stable security definer as $$select not public.utente_bloccato() and exists(select 1 from public.accountant_company_access a join public.accountant_firm_members m using(firm_id) where m.user_id=auth.uid() and m.status='active' and a.company_id=c and a.status='active' and a.access_mode='operational')$$;
  -- Come in produzione: la lettura dello studio accetta anche deleghe non attive (difetto noto, a parte).
  create function user_can_read_accountant_company(c uuid) returns boolean language sql stable security definer as $$select exists(select 1 from public.accountant_company_access a join public.accountant_firm_members m using(firm_id) where m.user_id=auth.uid() and a.company_id=c)$$;
  create function user_can_access_company(c uuid) returns boolean language sql stable security definer as $$select exists(select 1 from public.ruoli where user_id=auth.uid() and company_id=c) or public.user_can_read_accountant_company(c)$$;
  create function utente_e_cliente_esterno() returns boolean language sql stable as $$select false$$;
  create function puo_gestire_documento_fiscale(uuid,text) returns boolean language sql stable as $$select true$$;
  create function private.commercial_rpc_restricted(c uuid, uuid[]) returns boolean language sql stable security definer as $$select not exists(select 1 from public.ruoli where user_id=auth.uid() and company_id=c)$$;
  create function commercial_ancestor_access(uuid, jsonb) returns boolean language sql stable security definer as $$select exists(select 1 from public.ruoli where user_id=auth.uid())$$;
  create function private.fattura_collisioni_verifica_finanza(uuid) returns void language sql as $$$$;
  create function private.fattura_collisioni_verifica_periodo(uuid,date,date) returns void language sql as $$$$;
  create function private.f24_iva_da_liquidazione(jsonb,date) returns jsonb language sql as $$select '{}'::jsonb$$;

  create table contabilita_scritture(id uuid, company_id uuid);
  create table fiscalita_impostazioni_iva(company_id uuid, anno int, periodicita text, primary key(company_id,anno));
  create table f24_entries(id uuid default gen_random_uuid(), company_id uuid, importo numeric);
  create table ritenute_garanzia(id uuid default gen_random_uuid(), company_id uuid, importo numeric);
  create table fiscal_reports(id uuid default gen_random_uuid(), company_id uuid, report_type text, status text, period_start date, period_end date, ade_protocol_number text, data_summary jsonb default '{}');
  create table cespiti(id uuid, company_id uuid);
  create table invoices(id uuid, company_id uuid, issue_date date, deleted_at timestamptz);
  create table invoice_lines(invoice_id uuid);
  create table fatture_ricevute(id uuid, company_id uuid, detraibilita numeric);

  create function fiscalita_verifica_scrittura(c uuid) returns void language plpgsql stable security definer as $$begin if not public.e_amministratore_di(c) then raise exception 'Solo amministrazione' using errcode='42501'; end if; end$$;
  create function contabilita_puo_leggere(p_company uuid) returns boolean language sql as $$select false$$;
  CREATE FUNCTION contabilita_puo_scrivere(p_company uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
    SELECT auth.uid() IS NOT NULL AND public.user_can_access_company(p_company) IS TRUE AND NOT public.utente_sola_lettura(p_company)
     AND (public.e_amministratore_di(p_company) OR public.has_role(auth.uid(), 'super_admin') OR public.user_can_write_accountant_company(p_company))$$;

  create function liquidazioni_iva_anno(p_company uuid, p_anno integer) returns jsonb language plpgsql stable security definer as $$BEGIN
    IF auth.uid() IS NULL OR public.user_can_access_company(p_company) IS NOT TRUE OR NOT (public.e_amministratore_di(p_company) OR public.user_can_write_accountant_company(p_company)) THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
    RETURN coalesce((select jsonb_agg(status) from public.fiscal_reports where company_id=p_company),'[]'); END$$;
  create function private.commercial_raw_rpc_1460519(p_company uuid, p_anno integer) returns jsonb language plpgsql stable security definer as $$BEGIN
    IF NOT (public.e_amministratore_di(p_company) OR public.user_can_write_accountant_company(p_company)) THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
    RETURN public.liquidazione_iva_periodo(p_company,'anno',p_anno,null,null); END$$;
  create function private.commercial_raw_rpc_1153376(p_company uuid, p_anno integer, p_periodo integer, p_manuali jsonb) returns jsonb language plpgsql stable security definer as $$BEGIN
    IF NOT (public.e_amministratore_di(p_company) OR public.user_can_write_accountant_company(p_company)) THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
    RETURN public.liquidazione_iva_periodo(p_company,'trimestrale',p_anno,null,p_periodo); END$$;
  create function private.commercial_raw_rpc_1153381(p_company uuid, p_anno integer, p_periodo integer, p_manuali jsonb) returns jsonb language plpgsql security definer as $$DECLARE r jsonb; BEGIN
    r := public.liquidazione_iva_righi(p_company,p_anno,p_periodo,p_manuali);
    INSERT INTO public.fiscal_reports(company_id,report_type,status) VALUES(p_company,'lipe','generated'); RETURN r; END$$;
  `);
  const c = "p_company uuid, p_anno integer";
  const firme = [
    passacarte("liquidazione_iva_periodo", 600548, "p_company_id uuid, p_periodo text, p_anno integer, p_mese integer, p_trimestre integer", 5, "raw", true),
    passacarte("iva_riepilogo_registri", 1458820, `${c}, p_periodo integer`, 3, "raw", true),
    passacarte("iva_pro_rata_conguaglio", 1460519, c, 2, "raw", true),
    passacarte("liquidazione_iva_righi", 1153376, `${c}, p_periodo integer, p_manuali jsonb`, 4, "rls", true),
    passacarte("liquidazione_iva_conferma", 1153381, `${c}, p_periodo integer, p_manuali jsonb`, 4, "rls").replace(/create function private\.commercial_raw_rpc_1153381[^;]*;/, ""),
    passacarte("contabilita_genera_da_documenti", 1159044, `${c}, p_solo uuid`, 3, "rls"),
    passacarte("contabilita_fine_anno", 1159841, `${c}, p_anteprima boolean`, 3, "raw"),
    passacarte("contabilita_chiudi_esercizio", 1159845, `${c}, p_anteprima boolean`, 3, "raw"),
    passacarte("contabilita_rimanenze", 1168143, `${c}, p_anteprima boolean, p_lavori numeric, p_materiali numeric`, 5, "raw"),
  ];
  await db.exec(firme.join("\n"));
  await db.exec(`
  CREATE FUNCTION public.fattura_iva_verifica_azienda(p_company uuid, p_dal date DEFAULT NULL, p_al date DEFAULT NULL) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
begin
 if auth.uid() is null or public.utente_bloccato() or not (public.get_my_company_id()=p_company or public.user_can_read_accountant_company(p_company) is true) then raise exception 'Accesso negato' using errcode='42501';end if;
 if exists(select 1 from public.invoices i where i.company_id=p_company and i.deleted_at is null and (p_dal is null or i.issue_date between p_dal and p_al) and public.commercial_ancestor_access(i.company_id,to_jsonb(i)) is not true)
    or exists(select 1 from public.invoice_lines l join public.invoices i on i.id=l.invoice_id where i.company_id=p_company and public.commercial_ancestor_access(null::uuid,to_jsonb(l)) is not true) then
  raise exception 'Dati fiscali non disponibili con i permessi correnti' using errcode='42501';
 end if;
end$$;
  CREATE FUNCTION public.fattura_iva_documenti_protetti(p_company uuid, p_dal date, p_al date, p_solo_senza_importi boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $$
declare risultato jsonb;
begin
 perform public.fattura_iva_verifica_azienda(p_company,p_dal,p_al);
 select coalesce(jsonb_agg(i.id),'[]') into risultato from public.invoices i where i.company_id=p_company and i.issue_date between p_dal and p_al;
 return risultato;
end$$;
  create function fiscalita_f24_anteprima(p_company uuid, p_anno integer, p_mese integer) returns jsonb language plpgsql as $$begin perform public.fiscalita_verifica_scrittura(p_company); return public.liquidazione_iva_periodo(p_company,'mensile',p_anno,p_mese,null); end$$;
  create function fiscalita_f24_conferma(p_company uuid, integer, integer, text, jsonb, text) returns jsonb language plpgsql as $$begin perform public.fiscalita_verifica_scrittura(p_company); insert into public.f24_entries(company_id,importo) values(p_company,10); return '{}'; end$$;
  create function fiscalita_dichiara_ricezione(p_company uuid, uuid[], date) returns jsonb language plpgsql security definer as $$begin perform public.fiscalita_verifica_scrittura(p_company); return '{}'; end$$;
  create function fiscalita_imposta_detraibilita(p_company uuid, uuid[], numeric) returns jsonb language plpgsql security definer as $$begin perform public.fiscalita_verifica_scrittura(p_company); return '{}'; end$$;
  create function contabilita_rettifica_scrittura(p_scrittura uuid, date, text, text, text, date, jsonb) returns jsonb language plpgsql as $$declare s public.contabilita_scritture%rowtype;
begin
  select * into s from public.contabilita_scritture where id=p_scrittura;
  if not found or s.company_id is distinct from public.get_effective_company_id() then raise exception 'Scrittura non trovata o non visibile.' using errcode='42501'; end if;
  return '"rettificata"';
end$$;
  create function private.fiscalita_guard() returns trigger language plpgsql security definer as $$declare c uuid; begin
  c:=new.company_id;
  perform public.fiscalita_verifica_scrittura(c);
  return new; end$$;
  create trigger g before insert or update on f24_entries for each row execute function private.fiscalita_guard();
  create trigger g before insert or update on ritenute_garanzia for each row execute function private.fiscalita_guard();
  grant select, insert, update, delete on fiscalita_impostazioni_iva, f24_entries, ritenute_garanzia, fiscal_reports to authenticated;
  grant select on cespiti, invoices, contabilita_scritture to authenticated;
  `);
  for (const t of ["fiscalita_impostazioni_iva", "f24_entries", "fiscal_reports", "cespiti", "invoices"])
    await db.exec(`alter table ${t} enable row level security; create policy az on ${t} for all to authenticated using (e_amministratore_di(company_id)) with check (e_amministratore_di(company_id));`);
  await db.exec("begin;" + readFileSync(SQL, "utf8") + "commit;");
  // Idempotente: rilanciarla non deve cambiare né rompere niente.
  await db.exec("begin;" + readFileSync(SQL, "utf8") + "commit;");
  // La proposta 20291218140000 ridefinisce le aziende delegate guardando anche lo stato dello studio.
  const sicurezza = readFileSync("docs/sql-proposte/20291218140000_studio_sicurezza_regole.sql", "utf8");
  await db.exec(sicurezza.slice(sicurezza.indexOf("-- 4. Le aziende delegate"), sicurezza.indexOf("-- 5. Concludere")));
}, 60_000);
afterAll(() => db?.close());
beforeEach(() => db.exec(`reset role; alter table f24_entries disable trigger all; alter table fiscal_reports disable trigger all;
  truncate bloccati, fiscalita_impostazioni_iva, f24_entries, fiscal_reports, cespiti, invoices, contabilita_scritture, ritenute_garanzia;
  insert into fiscalita_impostazioni_iva select unnest(array['${OPERATIVA}','${SOLO_LETTURA}','${INVITATA}','${SOSPESA}','${ALTRA}']::uuid[]),2026,'mensile';
  insert into f24_entries(company_id,importo) select company_id,5 from fiscalita_impostazioni_iva;
  insert into fiscal_reports(company_id,report_type,status) select company_id,'lipe','generated' from fiscalita_impostazioni_iva;
  insert into cespiti select gen_random_uuid(),company_id from fiscalita_impostazioni_iva;
  insert into invoices select gen_random_uuid(),company_id,'2026-11-05',null from fiscalita_impostazioni_iva;
  insert into contabilita_scritture select company_id,company_id from fiscalita_impostazioni_iva;
  alter table f24_entries enable trigger all; alter table fiscal_reports enable trigger all;`));

async function come(utente: string, sql: string) {
  await db.exec(`reset role; select set_config('test.uid','${utente}',false); set role authenticated`);
  return (await db.query<{ r: unknown }>(sql)).rows;
}
const val = async (u: string, espressione: string) => (await come(u, `select ${espressione} as r`))[0].r;

const CALCOLI = (a: string) => [
  `liquidazione_iva_periodo('${a}','mensile',2026,11,null)`, `iva_riepilogo_registri('${a}',2026,11)`, `iva_pro_rata_conguaglio('${a}',2026)`,
  `liquidazione_iva_righi('${a}',2026,11,'{}')`, `contabilita_fine_anno('${a}',2026,true)`, `contabilita_chiudi_esercizio('${a}',2026,true)`, `contabilita_rimanenze('${a}',2026,true,null,null)`,
];
const LETTE = ["fiscalita_impostazioni_iva", "f24_entries", "fiscal_reports", "cespiti"];

describe("delega attiva: si legge tutto, coi numeri completi", () => {
  it("contabilità: legge con entrambe le deleghe, scrive solo l'operativa", async () => {
    for (const [a, scrive] of [[OPERATIVA, true], [SOLO_LETTURA, false]] as const) {
      expect(await val(CONTABILE, `contabilita_puo_leggere('${a}')`)).toBe(true);
      expect(await val(CONTABILE, `contabilita_puo_scrivere('${a}')`)).toBe(scrive);
    }
  });
  it("ogni calcolo è quello completo, anche quando uno ne chiama un altro", async () => {
    for (const a of [OPERATIVA, SOLO_LETTURA]) for (const f of CALCOLI(a)) expect(await val(CONTABILE, f), f).toBe("completo");
  });
  it("l'elenco dei documenti IVA comprende le fatture importate", async () => {
    for (const a of [OPERATIVA, SOLO_LETTURA]) expect(await val(CONTABILE, `fattura_iva_documenti_protetti('${a}','2026-11-01','2026-11-30')`)).toHaveLength(1);
  });
  it("impostazioni, liquidazioni, F24 e cespiti solo delle aziende con delega attiva", async () => {
    for (const t of LETTE) expect((await come(CONTABILE, `select company_id as r from ${t} order by 1`)).map((x) => x.r), t).toEqual([OPERATIVA, SOLO_LETTURA]);
    expect(await val(CONTABILE, `liquidazioni_iva_anno('${SOLO_LETTURA}',2026)`)).toEqual(["generated"]);
  });
});

describe("scritture", () => {
  const scritture = (a: string) => [
    `select liquidazione_iva_conferma('${a}',2026,11,'{}') as r`, `select contabilita_genera_da_documenti('${a}',2026,null) as r`,
    `select fiscalita_f24_anteprima('${a}',2026,11) as r`, `select fiscalita_f24_conferma('${a}',2026,11,'v','[]','nota') as r`,
    `select fiscalita_dichiara_ricezione('${a}','{}','2026-11-01') as r`, `select fiscalita_imposta_detraibilita('${a}','{}',40) as r`,
    `select contabilita_rettifica_scrittura('${a}','2026-11-01','x','x',null,null,'[]') as r`,
    `insert into fiscalita_impostazioni_iva values('${a}',2027,'trimestrale') returning anno as r`,
    `insert into f24_entries(company_id,importo) values('${a}',7) returning id as r`,
  ];
  it("la delega operativa registra, conferma e compila", async () => {
    for (const q of scritture(OPERATIVA)) expect((await come(CONTABILE, q)).length, q).toBe(1);
    expect((await come(CONTABILE, `update fiscalita_impostazioni_iva set periodicita='trimestrale' where company_id='${OPERATIVA}' and anno=2026 returning anno as r`)).length).toBe(1);
  });
  it("la sola lettura non scrive da nessuna strada", async () => {
    for (const q of scritture(SOLO_LETTURA)) await expect(come(CONTABILE, q), q).rejects.toThrow(/sola lettura|Solo amministrazione|non visibile|row-level security/);
    for (const t of ["fiscalita_impostazioni_iva set periodicita='x'", "f24_entries set importo=1"]) expect(await come(CONTABILE, `update ${t} where company_id='${SOLO_LETTURA}' returning company_id as r`)).toEqual([]);
    // Anche una funzione che scrive come proprietaria (riapri, crea F24, segna inviata) si ferma.
    await db.exec(`reset role; create or replace function prova_definer(a uuid) returns void language sql security definer as $$update public.fiscal_reports set status='draft' where company_id=a$$`);
    await expect(come(CONTABILE, `select prova_definer('${SOLO_LETTURA}')`)).rejects.toThrow(/sola lettura/);
    await come(CONTABILE, `select prova_definer('${OPERATIVA}')`);
  });
  it("nemmeno l'operativa tocca le ritenute di garanzia o scrive direttamente una liquidazione", async () => {
    await expect(come(CONTABILE, `insert into ritenute_garanzia(company_id,importo) values('${OPERATIVA}',1)`)).rejects.toThrow(/Solo amministrazione/);
    await expect(come(CONTABILE, `insert into fiscal_reports(company_id,report_type) values('${OPERATIVA}','lipe')`)).rejects.toThrow(/row-level security/);
  });
});

describe("chi resta fuori", () => {
  it("inviti, deleghe sospese, aziende altrui, colleghi usciti, estranei e bloccati non vedono niente", async () => {
    await db.exec(`reset role`);
    const casi: Array<[string, string]> = [[CONTABILE, INVITATA], [CONTABILE, SOSPESA], [CONTABILE, ALTRA], [USCITO, OPERATIVA], [ESTRANEO, OPERATIVA], ["", OPERATIVA]];
    const controlla = async (u: string, a: string) => {
      expect(await val(u, `contabilita_puo_leggere('${a}')`)).toBe(false);
      for (const t of LETTE) expect(await come(u, `select 1 as r from ${t} where company_id='${a}'`)).toEqual([]);
      for (const f of [`liquidazioni_iva_anno('${a}',2026)`, `fattura_iva_documenti_protetti('${a}','2026-11-01','2026-11-30')`, `private.studio_iva_documenti('${a}','2026-11-01','2026-11-30',false)`,
        `private.studio_liquidazione_iva_righi('${a}',2026,11,'{}')`, `private.studio_liquidazione_iva_conferma('${a}',2026,11,'{}')`, `private.studio_contabilita_genera('${a}',2026,null)`])
        await expect(val(u, f), f).rejects.toThrow(/Accesso negato|sola lettura|permessi correnti/);
    };
    for (const [u, a] of casi) await controlla(u, a);
    await db.exec(`reset role; insert into bloccati values('${CONTABILE}')`);
    await controlla(CONTABILE, OPERATIVA);
  });
  it("uno studio sospeso non vede più niente, nemmeno con la delega attiva (proposta 20291218140000)", async () => {
    await db.exec(`reset role; update accountant_firms set status = 'suspended'`);
    try {
      expect(await val(CONTABILE, `contabilita_puo_leggere('${OPERATIVA}')`)).toBe(false);
      for (const t of LETTE) expect(await come(CONTABILE, `select 1 as r from ${t} where company_id='${OPERATIVA}'`), t).toEqual([]);
      await expect(val(CONTABILE, `liquidazioni_iva_anno('${OPERATIVA}',2026)`)).rejects.toThrow(/Accesso negato|permessi correnti/);
    } finally {
      await db.exec(`reset role; update accountant_firms set status = 'active'`);
    }
  });
  it("le funzioni nuove sono chiuse ad anon", async () => {
    await db.exec("reset role");
    const { rows } = await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private'
      and (p.proname like 'studio_%' or p.proname='fiscalita_verifica_scrittura_iva') and has_function_privilege('anon',p.oid,'execute')`);
    expect(rows).toEqual([]);
  });
});

describe("per l'azienda non cambia niente", () => {
  it("l'amministratore legge e scrive come prima", async () => {
    for (const f of CALCOLI(OPERATIVA)) expect(await val(ADMIN, f), f).toBe("completo");
    expect(await val(ADMIN, `fattura_iva_documenti_protetti('${OPERATIVA}','2026-11-01','2026-11-30')`)).toHaveLength(1);
    await come(ADMIN, `select liquidazione_iva_conferma('${OPERATIVA}',2026,11,'{}') as r`);
    // Un'azienda che ha anche uno studio in sola lettura: l'amministratore continua a confermare.
    await come(ADMIN, `insert into ritenute_garanzia(company_id,importo) values('${SOLO_LETTURA}',1)`);
    await come(ADMIN, `select liquidazione_iva_conferma('${SOLO_LETTURA}',2026,11,'{}') as r`);
  });
  it("il collaboratore senza permesso resta senza contabilità e senza F24", async () => {
    expect(await val(STAFF, `contabilita_puo_leggere('${OPERATIVA}')`)).toBe(false);
    expect(await come(STAFF, "select 1 as r from f24_entries")).toEqual([]);
    await expect(come(STAFF, `select fiscalita_f24_conferma('${OPERATIVA}',2026,11,'v','[]','n')`)).rejects.toThrow(/Solo amministrazione/);
  });
});
