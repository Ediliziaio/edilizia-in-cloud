/** Il commercialista esterno nella contabilità: la strada delle funzioni, il veto dei commerciali, che cosa apre ogni delega. */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Il corpo vero del veto dei commerciali, com'è nel database prima di queste migrazioni. */
const VETO_COMMERCIALI = readFileSync("supabase/migrations/20290808190000_figlie_plain_azienda_verificata.sql", "utf8").split("$public_body$")[1];

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const az = id(1);
const altra = id(2);
const U = { titolare: id(101), ufficio: id(102), fatturazione: id(103), operaio: id(104), operativo: id(105), lettura: id(106), approvazione: id(107), sospeso: id(108), invitato: id(109), revocato: id(110) };
type Utente = keyof typeof U;
const DELEGHE: Array<[Utente, string, string]> = [["operativo", "active", "operational"], ["lettura", "active", "read_only"], ["approvazione", "active", "approval_required"],
  ["sospeso", "suspended", "operational"], ["invitato", "invited", "operational"], ["revocato", "revoked", "operational"]];

/** Le funzioni con l'involucro della parte commerciale: nome, argomenti, risposta, copia usata prima per chi è ristretto. */
const FUNZIONI: Array<[string, string, string, "rls" | "raw"]> = [
  ["contabilita_genera_da_documenti", "p_company uuid,p_anno integer,p_solo uuid", "jsonb", "rls"],
  ["contabilita_riregistra_documento", "p_company uuid,p_documento uuid,p_motivo text", "jsonb", "rls"],
  ["contabilita_chiudi_esercizio", "p_company uuid,p_anno integer,p_anteprima boolean", "jsonb", "raw"],
  ["contabilita_fine_anno", "p_company uuid,p_anno integer,p_anteprima boolean", "jsonb", "raw"],
  ["contabilita_rimanenze", "p_company uuid,p_anno integer,p_anteprima boolean,p_lavori numeric,p_materiali numeric", "jsonb", "raw"],
  ["contabilita_cespite_da_fattura", "p_fattura uuid,p_linea text,p_descrizione text,p_categoria text,p_sottocategoria text,p_aliquota numeric,p_conto_bene uuid", "uuid", "rls"],
  ["contabilita_cespite_imposta", "p_cespite uuid,p_conto_bene uuid,p_conto_fondo uuid,p_conto_ammortamento uuid,p_fondo_iniziale numeric,p_fondo_iniziale_anno integer", "void", "rls"],
  ["liquidazione_iva_periodo", "p_company_id uuid,p_periodo text,p_anno integer,p_mese integer,p_trimestre integer", "jsonb", "raw"],
  ["liquidazione_iva_righi", "p_company uuid,p_anno integer,p_periodo integer,p_manuali jsonb", "jsonb", "rls"],
  ["liquidazione_iva_conferma", "p_company uuid,p_anno integer,p_periodo integer,p_manuali jsonb", "jsonb", "rls"],
  ["liquidazione_iva_riapri", "p_report uuid", "jsonb", "rls"],
  ["liquidazione_iva_crea_f24", "p_report uuid", "jsonb", "rls"],
  ["previsionale_liquidazioni_iva", "p_company_id uuid,p_oggi date", "jsonb", "rls"],
  ["iva_riepilogo_registri", "p_company uuid,p_anno integer,p_periodo integer", "jsonb", "raw"],
  ["iva_pro_rata_conguaglio", "p_company uuid,p_anno integer", "jsonb", "raw"],
  ["iva_assegna_protocollo", "p_sezionale uuid,p_documento uuid,p_data date,p_numero integer", "iva_protocolli", "raw"],
];
const tipi = (args: string) => args.split(",").map((a) => a.split(" ")[1]);
/** Le liquidazioni come sono in produzione prima della correzione: chi scrive usa la lettura come serratura. */
const CANCELLO = `IF auth.uid() IS NULL OR public.user_can_access_company(p_company) IS NOT TRUE
     OR NOT (public.e_amministratore_di(p_company) OR public.has_role(auth.uid(), 'super_admin')
             OR public.user_can_write_accountant_company(p_company)) THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;`;
const solaLettura = (azienda: string) => `IF public.utente_sola_lettura(${azienda}) THEN
    RAISE EXCEPTION 'Accesso in sola lettura' USING ERRCODE = '42501';
  END IF;`;
const SUL_REPORT = `DECLARE f public.fiscal_reports; BEGIN
  SELECT * INTO f FROM public.fiscal_reports WHERE id = p_report;
  PERFORM public.liquidazioni_iva_anno(f.company_id, 2026);
  ${solaLettura("f.company_id")}
  RETURN '{"strada":"ufficiale"}'::jsonb; END;`;
const LIQUIDAZIONI: Record<string, string> = {
  liquidazione_iva_righi: `${CANCELLO} RETURN '{"strada":"ufficiale"}'::jsonb;`,
  liquidazione_iva_conferma: `${solaLettura("p_company")} RETURN public.liquidazione_iva_righi(p_company, p_anno, p_periodo, p_manuali);`,
  liquidazione_iva_riapri: SUL_REPORT,
  liquidazione_iva_crea_f24: SUL_REPORT,
};
/** Il testo dell'involucro come lo scrive in produzione la migrazione della parte commerciale. */
const involucro = ([nome, args, ritorno, copia]: (typeof FUNZIONI)[number], n: number) => {
  const p = tipi(args).map((_, i) => `$${i + 1}`).join(",");
  const chiama = (f: string) => (ritorno === "void" ? `PERFORM ${f}(${p}); RETURN;` : `RETURN ${f}(${p});`);
  const corpo = nome === "contabilita_chiudi_esercizio" ? "RETURN public.contabilita_genera_da_documenti(p_company,p_anno,null);"
    : nome === "liquidazione_iva_periodo" ? `
  IF public.user_can_access_company(p_company_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  RETURN '{"vp2":10100}'::jsonb;`
    : LIQUIDAZIONI[nome] ? LIQUIDAZIONI[nome]
    : nome === "contabilita_genera_da_documenti" ? `IF NOT public.contabilita_puo_scrivere(p_company) THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE='42501'; END IF; RETURN '{"strada":"ufficiale"}'::jsonb;`
    : ritorno === "void" ? "RETURN;" : ritorno === "uuid" ? `RETURN '${id(9)}'::uuid;` : ritorno === "jsonb" ? `RETURN '{"strada":"ufficiale"}'::jsonb;` : "RETURN null;";
  return `create function private.commercial_raw_rpc_${n}(${args}) returns ${ritorno} language plpgsql security definer set search_path to 'public' as $f$ BEGIN ${corpo} END $f$;
    create function private.commercial_rls_rpc_${n}(${args}) returns ${ritorno} language plpgsql set search_path to 'public' as $f$ BEGIN ${nome === "liquidazione_iva_periodo" || LIQUIDAZIONI[nome] ? corpo : "RAISE EXCEPTION 'copia ristretta' USING ERRCODE='42501';"} END $f$;
    create function public.commercial_guard_rpc_${n}(${args}) returns ${ritorno} language plpgsql security definer set search_path to '' as $f$ BEGIN ${chiama(`private.commercial_raw_rpc_${n}`)} END $f$;
    create function public.${nome}(${args}) returns ${ritorno} language plpgsql set search_path to '' as $f$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN ${chiama(`public.commercial_guard_rpc_${n}`)} END IF;IF private.commercial_rpc_restricted($1) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;${chiama(`private.commercial_${copia}_rpc_${n}`)} ELSE ${chiama(`public.commercial_guard_rpc_${n}`)} END IF;END $f$;
    revoke all on function private.commercial_raw_rpc_${n}(${tipi(args).join(",")}), private.commercial_rls_rpc_${n}(${tipi(args).join(",")}) from public;
    grant execute on function private.commercial_${copia}_rpc_${n}(${tipi(args).join(",")}) to authenticated;`;
};

/** Le tabelle col veto dei commerciali e la regola che oggi hanno per lo studio: `vendita` = «chi ha accesso all'azienda». */
const VETATE: Record<string, "legge" | "scrive" | "vendita"> = { company_costs: "scrive", purchase_orders: "legge", giornale_lavori: "scrive", foto_cantiere: "scrive",
  cantiere_segnalazioni: "scrive", quote_approvals: "vendita", quote_salespeople: "vendita" };
const veto = (t: string, azienda = "company_id") => ([["select", "using", ""], ["insert", "with check", ", 'create'"], ["update", "using", ", 'edit'"], ["delete", "using", ", 'delete'"]] as const)
  .map(([a, dove, azione]) => `create policy commercial_ancestor_${a} on ${t} as restrictive for ${a} to authenticated ${dove} (commercial_ancestor_access(${azienda}, to_jsonb(${t}.*)${azione}));`).join("\n");
/** Le due regole vere delle righe fattura, come le scrive la migrazione che le ha create. */
const RIGHE_FATTURA = readFileSync("supabase/migrations/20280920120000_fatturazione_correzioni_gruppo_a.sql", "utf8").match(/CREATE POLICY invoice_lines_[\s\S]*?\n {2}\)\);/g)!.join("\n");
const TABELLE_VETATE = `
create table orders(id uuid primary key, customer_id uuid);
create table invoice_lines(id uuid primary key default gen_random_uuid(), invoice_id uuid);
alter table invoice_lines enable row level security;
${RIGHE_FATTURA}
${veto("invoice_lines", "null::uuid")}
${Object.entries(VETATE).map(([t, chi]) => `create table ${t}(id uuid primary key default gen_random_uuid(), company_id uuid, requested_by uuid);
alter table ${t} enable row level security;
${veto(t)}
${chi === "vendita" ? `create policy ${t}_lettura on ${t} for select to authenticated using (user_can_access_company(company_id) and not (select utente_e_cliente_esterno()));
create policy ${t}_richiesta on ${t} for insert to authenticated with check (user_can_access_company(company_id) and requested_by=(select auth.uid()));`
    : `create policy ${t}_azienda on ${t} to authenticated using (company_id=(select get_my_company_id())) with check (company_id=(select get_my_company_id()));
create policy ${t}_accountant_select on ${t} for select to authenticated using (user_can_read_accountant_company(company_id));`}
${chi === "scrive" ? `create policy ${t}_accountant_insert on ${t} for insert to authenticated with check (user_can_write_accountant_company(company_id));
create policy ${t}_accountant_update on ${t} for update to authenticated using (user_can_write_accountant_company(company_id)) with check (user_can_write_accountant_company(company_id));
create policy ${t}_accountant_delete on ${t} for delete to authenticated using (user_can_write_accountant_company(company_id));` : ""}`).join("\n")}`;

const BASE = `
create role anon; create role authenticated; create role service_role;
create schema auth; create schema private; grant usage on schema auth, private, public to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub','')::uuid $$;
create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role' $$;
create type public.app_role as enum ('super_admin','company_admin','company_staff','accountant');
create table companies(id uuid primary key);
create table profiles(id uuid primary key, company_id uuid);
create table user_roles(user_id uuid, role app_role);
create table permessi(user_id uuid, company_id uuid, permesso text);
create table multi_company_access(user_id uuid, company_id uuid, status text, expires_at timestamptz);
create table accountant_firm_members(firm_id uuid, user_id uuid, status text);
create table accountant_company_access(firm_id uuid, company_id uuid, status text, access_mode text, permissions jsonb);
create function has_role(uuid, app_role) returns boolean language sql stable security definer as $$ select exists(select 1 from public.user_roles where user_id=$1 and role=$2) $$;
create function get_user_company_id(uuid) returns uuid language sql stable security definer as $$ select company_id from public.profiles where id=$1 $$;
create function get_my_company_id() returns uuid language sql stable security definer as $$ select public.get_user_company_id(auth.uid()) $$;
create function has_permission(uuid, text) returns boolean language sql stable security definer as $$ select public.has_role($1,'company_admin') or exists(select 1 from public.permessi where user_id=$1 and permesso=$2) $$;
create function e_amministratore_di(uuid) returns boolean language sql stable security definer as $$ select public.has_role(auth.uid(),'company_admin') and public.get_user_company_id(auth.uid())=$1 $$;
create function aziende_con_permesso(text) returns uuid[] language sql stable security definer as $$ select array(select company_id from public.permessi where user_id=auth.uid() and permesso=$1) $$;
create function utente_bloccato() returns boolean language sql stable as $$ select false $$;
create function utente_e_cliente_esterno() returns boolean language sql stable as $$ select false $$;
create function utente_sola_lettura(uuid) returns boolean language sql stable as $$ select false $$;
create function utente_super_admin() returns boolean language sql stable security definer as $$ select public.has_role(auth.uid(),'super_admin') $$;
create function aziende_area(text[]) returns uuid[] language sql stable security definer as $$ select array(select company_id from public.permessi where user_id=auth.uid() and permesso=any($1)) || array(select company_id from public.profiles where id=auth.uid() and public.has_role(id,'company_admin')) $$;
create function can_accountant_access_company(p_company_id uuid, p_permission text) returns boolean language sql stable security definer as $$
  select exists(select 1 from public.accountant_company_access aca join public.accountant_firm_members afm on afm.firm_id=aca.firm_id
    where aca.company_id=p_company_id and aca.status='active' and afm.user_id=auth.uid() and afm.status='active' and (p_permission is null or coalesce((aca.permissions->>p_permission)::boolean,false))) $$;
create function user_can_write_accountant_company(p_company_id uuid) returns boolean language sql stable security definer as $$
  select exists(select 1 from public.accountant_company_access aca join public.accountant_firm_members fm on fm.firm_id=aca.firm_id and fm.user_id=auth.uid() and fm.status='active'
    where aca.company_id=p_company_id and aca.status='active' and aca.access_mode='operational') $$;
create function user_can_read_accountant_company(p_company_id uuid) returns boolean language sql stable security definer as $$
  select exists(select 1 from public.accountant_company_access aca join public.accountant_firm_members fm on fm.firm_id=aca.firm_id and fm.user_id=auth.uid() and fm.status='active'
    where aca.company_id=p_company_id and aca.status in ('active','invited','suspended')) $$;
create function user_can_access_company(p_company_id uuid) returns boolean language sql stable security definer as $$
  select coalesce(p_company_id is not null and (auth.role()='service_role' or public.has_role(auth.uid(),'super_admin') or p_company_id=public.get_user_company_id(auth.uid()) or public.can_accountant_access_company(p_company_id,null)),false) $$;
create function contabilita_puo_scrivere(p_company uuid) returns boolean language sql stable security definer as $$
  select auth.uid() is not null and public.user_can_access_company(p_company) and not public.utente_sola_lettura(p_company)
    and (public.e_amministratore_di(p_company) or public.has_role(auth.uid(),'super_admin') or public.user_can_write_accountant_company(p_company)) $$;
create function contabilita_puo_leggere(p_company uuid) returns boolean language sql stable security definer as $$
  select auth.uid() is not null and public.user_can_access_company(p_company) and (public.e_amministratore_di(p_company) or public.has_role(auth.uid(),'super_admin')
    or public.user_can_write_accountant_company(p_company) or p_company=any(public.aziende_con_permesso('can_view_prima_nota'))) $$;
create function private.fisco_puo_scrivere(uuid) returns boolean language sql stable security definer as $$
  select auth.uid() is not null and (public.e_amministratore_di($1) or public.has_role(auth.uid(),'super_admin') or public.user_can_write_accountant_company($1)) $$;
create function fiscalita_verifica_scrittura(p_company uuid) returns void language plpgsql security definer as $$ begin
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or public.utente_sola_lettura(p_company) or (public.e_amministratore_di(p_company) or public.has_role(auth.uid(),'super_admin')) is distinct from true
  then raise exception 'Operazione fiscale non autorizzata' using errcode='42501'; end if; end $$;
-- La parte commerciale: chi non è dell'azienda è ristretto e non è un membro.
create function private.commercial_rpc_restricted(uuid) returns boolean language sql stable security definer as $$ select auth.uid() is not null and not exists(select 1 from public.profiles where id=auth.uid() and company_id is not null) $$;
create function private.commercial_member(uuid, uuid) returns boolean language sql stable security definer as $$ select exists(select 1 from public.profiles where id=$1 and company_id=$2) $$;
create function private.commercial_governo_attivo(uuid) returns boolean language sql stable as $$ select coalesce(nullif(current_setting('prova.governo',true),'')::boolean,false) $$;
create function private.commercial_azienda_della_riga(jsonb) returns uuid language plpgsql stable security definer as $$ begin return coalesce(($1->>'company_id')::uuid, (select company_id from public.invoices where id=($1->>'invoice_id')::uuid)); end $$;
create function private.commercial_company_plain_chain(jsonb) returns uuid language sql stable as $$ select null::uuid $$;
create function private.commercial_ancestor_allowed(uuid, uuid, jsonb, text) returns boolean language sql stable security definer as $$ select private.commercial_member($1,coalesce($2,($3->>'company_id')::uuid)) $$;
create function commercial_ancestor_access(p_company_id uuid, p_row jsonb, p_action text default 'view') returns boolean language plpgsql stable security definer set search_path to '' as $f$${VETO_COMMERCIALI}$f$;
create table invoices(id uuid primary key, company_id uuid, client_id uuid, order_id uuid);
create table fatture_ricevute(id uuid primary key, company_id uuid, conti_righe jsonb not null default '{}');
create table contabilita_conti(id uuid primary key, company_id uuid, movimentabile boolean default true, attivo boolean default true, natura text default 'costo');
create table contabilita_scritture(id uuid primary key, company_id uuid);
create table cespiti(id uuid primary key, company_id uuid);
create table fiscalita_impostazioni_iva(company_id uuid, anno int, note text);
create table f24_entries(id uuid primary key default gen_random_uuid(), company_id uuid, importo numeric);
create table iva_protocolli(id uuid);
create table fiscal_reports(id uuid primary key, company_id uuid);
create function liquidazioni_iva_anno(p_company uuid, p_anno integer) returns jsonb language plpgsql stable security definer set search_path to 'public' as $f$
BEGIN
  ${CANCELLO}
  RETURN coalesce((SELECT jsonb_agg(id) FROM public.fiscal_reports WHERE company_id = p_company), '[]'::jsonb);
END $f$;
create function liquidazione_iva_segna_inviata(p_company uuid, p_dal date, p_al date, p_protocollo text) returns integer language plpgsql security definer set search_path to 'public' as $f$
BEGIN
  PERFORM public.liquidazioni_iva_anno(p_company, extract(year FROM p_dal)::int);
  ${solaLettura("p_company")}
  RETURN 3;
END $f$;
${TABELLE_VETATE}
grant select, insert, update, delete on all tables in schema public to authenticated;
alter table invoices enable row level security; alter table fatture_ricevute enable row level security; alter table contabilita_scritture enable row level security;
alter table cespiti enable row level security; alter table fiscalita_impostazioni_iva enable row level security; alter table f24_entries enable row level security;
create policy mia on invoices for select to authenticated using (company_id=(select get_user_company_id(auth.uid())) and (select e_amministratore_di(company_id)));
create policy invoices_accountant_select on invoices for select to authenticated using (user_can_read_accountant_company(company_id));
create policy invoices_scrivi on invoices for update to authenticated using (user_can_access_company(company_id));
create policy commercial_ancestor_select on invoices as restrictive for select to authenticated using (commercial_ancestor_access(company_id, to_jsonb(invoices.*)));
create policy commercial_ancestor_update on invoices as restrictive for update to authenticated using (commercial_ancestor_access(company_id, to_jsonb(invoices.*), 'edit'::text));
create policy fatture_ricevute_accountant_select on fatture_ricevute for select to authenticated using (user_can_read_accountant_company(company_id));
create policy contabilita_scritture_leggi on contabilita_scritture for select to authenticated using (contabilita_puo_leggere(company_id));
create policy cespiti_mie on cespiti for select to authenticated using (company_id=(select get_user_company_id(auth.uid())));
create policy permessi_finanza on cespiti as restrictive to authenticated using ((select utente_super_admin()) or company_id=any((select aziende_area('{can_view_prima_nota,can_view_billing}'))::uuid[]));
create policy fiscalita_impostazioni_iva_admin on fiscalita_impostazioni_iva to authenticated using (e_amministratore_di(company_id)) with check (e_amministratore_di(company_id));
create policy f24_company on f24_entries to authenticated using (company_id=(select company_id from profiles where id=(select auth.uid())));
create policy f24_solo_finanza on f24_entries as restrictive to authenticated using (private.fisco_puo_scrivere(company_id) or can_accountant_access_company(company_id,null) or company_id=any(aziende_con_permesso('can_view_prima_nota')));
create function private.fiscalita_guard() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare c uuid;
begin
 if tg_table_name in('f24_entries','ritenute_garanzia') then
  c:=case when tg_op='DELETE' then old.company_id else new.company_id end;
  perform public.fiscalita_verifica_scrittura(c);
 end if;
 return new;
end $f$;
create trigger fiscalita_guard before insert or update on f24_entries for each row execute function private.fiscalita_guard();
create function fiscalita_f24_anteprima(p_company uuid, p_anno int, p_mese int) returns jsonb language plpgsql stable set search_path to 'public' as $f$
begin
 perform public.fiscalita_verifica_scrittura(p_company);
 return jsonb_build_object('registrazioni',(select count(*) from public.f24_entries where company_id=p_company));
end $f$;
create function fiscalita_f24_conferma(p_company uuid, p_anno int, p_mese int, p_versione text, p_righe jsonb, p_riferimento text) returns jsonb language plpgsql set search_path to 'public' as $f$
begin
 perform public.fiscalita_verifica_scrittura(p_company);
 insert into public.f24_entries(company_id,importo) select p_company,(r->>'importo')::numeric from jsonb_array_elements(p_righe) r;
 return '{"ok": true}';
end $f$;
create function crea_f24_della_liquidazione(uuid) returns void language sql security definer as $$ insert into public.f24_entries(company_id,importo) values($1,306) $$;
create function contabilita_salva_conti_fattura(p_fattura uuid, p_conti jsonb, p_precedenti jsonb) returns jsonb language plpgsql set search_path to 'public' as $f$
declare f public.fatture_ricevute; begin select * into f from public.fatture_ricevute where id=p_fattura for update;
 if f.id is null then raise exception 'La fattura non è più disponibile: ricarica' using errcode='PT409'; end if; return '{}'; end $f$;`;

describe("contabilità: il commercialista esterno", () => {
  const db = new PGlite();
  const q = async <T,>(sql: string) => (await db.query<T>(sql)).rows;
  /** Come un utente vero, in una transazione che si annulla. */
  const come = async <T,>(utente: Utente, fai: () => Promise<T>) => {
    await db.exec(`begin; select set_config('request.jwt.claims','{"sub":"${U[utente]}","role":"authenticated"}',true); set local role authenticated;`);
    try { return await fai(); } finally { await db.exec("rollback"); }
  };
  const prova = (utente: Utente, sql: string) => come(utente, () => q<{ v: unknown }>(sql).then((r) => ({ ok: r[0]?.v ?? null }), (e: { code: string; message: string }) => ({ no: `${e.code} ${e.message}` })));
  const chiama = ([nome, args]: (typeof FUNZIONI)[number]) => `select public.${nome}(${tipi(args).map((t, i) => (i === 0 ? `'${az}'::uuid` : t === "text" ? "'mensile'" : `null::${t}`)).join(",")})::text v`;
  const legge = (utente: Utente) => come(utente, async () => (await q<Record<string, number>>(`select (select count(*)::int from invoices) fatture, (select count(*)::int from fatture_ricevute) ricevute,
    (select count(*)::int from contabilita_scritture) giornale, (select count(*)::int from cespiti) cespiti, (select count(*)::int from fiscalita_impostazioni_iva) impostazioni, (select count(*)::int from f24_entries) f24`))[0]);
  const TUTTO = { fatture: 1, ricevute: 1, giornale: 1, cespiti: 1, impostazioni: 1, f24: 1 };
  const NIENTE = { fatture: 0, ricevute: 0, giornale: 0, cespiti: 0, impostazioni: 0, f24: 0 };
  /** Che cosa può fare un utente su ogni tabella col veto: L legge, c crea, m modifica, e elimina. */
  const puoSu = async (utente: Utente) => {
    const esito: Record<string, string> = {};
    for (const t of [...Object.keys(VETATE), "invoice_lines"]) {
      const riga = t === "invoice_lines" ? `(invoice_id) values('${id(200)}')` : `(company_id,requested_by) values('${az}','${U[utente]}')`;
      const righe = (sql: string) => come(utente, () => db.query(sql).then((r) => r.rows.length, () => 0));
      esito[t] = "";
      for (const [lettera, sql] of [["L", `select 1 from ${t}`], ["c", `insert into ${t}${riga} returning id`], ["m", `update ${t} set id=id returning id`], ["e", `delete from ${t} returning id`]] as const)
        esito[t] += (await righe(sql)) > 0 ? lettera : "-";
    }
    return esito;
  };
  const AZIENDA = ["titolare", "ufficio", "fatturazione", "operaio"] as const;
  const aziendaPrima: Record<string, Record<string, string>> = {};
  const applica = async () => {
    for (const f of ["20300115090000_contabilita_lettura_una_volta", "20300115091000_contabilita_studio_esterno"])
      await db.exec(`begin; ${await readFile(`supabase/migrations/${f}.sql`, "utf8")}; commit;`);
  };
  const testi = () => q<{ t: string }>("select md5(string_agg(pg_get_functiondef(p.oid),'' order by p.oid::regprocedure::text)) t from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace) and p.prokind='f'");
  const regoleFatture = () => q("select polname, pg_get_expr(polqual,polrelid) q from pg_policy where polrelid='invoices'::regclass order by 1");
  let regolePrima: unknown;

  beforeAll(async () => {
    await db.exec(BASE);
    for (const [i, f] of FUNZIONI.entries()) await db.exec(involucro(f, 100 + i));
    await db.exec(`insert into companies values('${az}'),('${altra}');
      insert into profiles values('${U.titolare}','${az}'),('${U.ufficio}','${az}'),('${U.fatturazione}','${az}'),('${U.operaio}','${az}');
      insert into user_roles values('${U.titolare}','company_admin');
      insert into permessi values('${U.ufficio}','${az}','can_view_prima_nota'),('${U.fatturazione}','${az}','can_view_billing');
      insert into fiscal_reports values('${az}','${az}'),('${altra}','${altra}');`);
    for (const [i, [u, stato, modo]] of DELEGHE.entries()) await db.exec(`insert into profiles values('${U[u]}',null); insert into accountant_firm_members values('${id(50 + i)}','${U[u]}','active');
      insert into accountant_company_access values('${id(50 + i)}','${az}','${stato}','${modo}','{}');`);
    for (const [i, c] of [az, altra].entries()) await db.exec(`insert into invoices values('${id(200 + i)}','${c}'); insert into fatture_ricevute values('${id(210 + i)}','${c}'); insert into contabilita_scritture values('${id(220 + i)}','${c}');
      insert into cespiti values('${id(230 + i)}','${c}'); insert into fiscalita_impostazioni_iva values('${c}',2026,null); insert into contabilita_conti values('${id(240 + i)}','${c}');`);
    await db.exec(`select set_config('request.jwt.claims','{"sub":"${U.titolare}"}',false); insert into f24_entries values('${id(250)}','${az}',100); select set_config('request.jwt.claims','',false);`);
    for (const t of Object.keys(VETATE)) await db.exec(`insert into ${t}(company_id) values('${az}'),('${altra}');`);
    await db.exec(`insert into invoice_lines(invoice_id) values('${id(200)}'),('${id(201)}');`);
    regolePrima = await regoleFatture();
    for (const u of AZIENDA) aziendaPrima[u] = await puoSu(u);
  }, 60000);
  afterAll(() => db.close());

  const elenco = (c = az) => `select liquidazioni_iva_anno('${c}',2026)::text v`;
  const calcolo = (c = az) => `select liquidazione_iva_righi('${c}',2026,1,'{}')->>'strada' v`;
  const scritture = (c = az) => ({
    conferma: `select liquidazione_iva_conferma('${c}',2026,1,'{}')->>'strada' v`, riapre: `select liquidazione_iva_riapri('${c}')->>'strada' v`,
    f24: `select liquidazione_iva_crea_f24('${c}')->>'strada' v`, protocollo: `select liquidazione_iva_segna_inviata('${c}','2026-01-01','2026-03-31','P')::text v`,
  });

  it("prima della correzione: lo studio si ferma e l'operaio legge l'IVA dell'azienda", async () => {
    expect(await prova("operativo", chiama(FUNZIONI[0]))).toEqual({ no: "42501 copia ristretta" });
    expect(await prova("operativo", chiama(FUNZIONI[2]))).toEqual({ no: "42501 Authenticated resource-aware reader required" });
    expect(await legge("operativo")).toEqual({ ...NIENTE, ricevute: 1, giornale: 1 });
    expect(await legge("lettura")).toEqual({ ...NIENTE, ricevute: 1 });
    expect(await legge("sospeso")).toEqual({ ...NIENTE, ricevute: 1 });
    expect(await prova("operaio", chiama(FUNZIONI[7]))).toEqual({ ok: '{"vp2": 10100}' });
    for (const u of ["ufficio", "fatturazione", "lettura"] as const) expect([u, await prova(u, elenco())]).toEqual([u, { no: "42501 Accesso negato" }]);
    expect(await prova("operativo", `select crea_f24_della_liquidazione('${az}')::text v`)).toEqual({ no: "42501 Operazione fiscale non autorizzata" });
    expect([...new Set(Object.values(await puoSu("operativo")))]).toEqual(["----"]);
  });

  describe("dopo", () => {
    beforeAll(applica, 60000);

    it.each(FUNZIONI)("%s usa il corpo ufficiale per lo studio e per il titolare", async (...f) => {
      const atteso = f[2] === "void" ? "" : f[2] === "uuid" ? id(9) : f[0] === "liquidazione_iva_periodo" ? '{"vp2": 10100}' : f[2] === "jsonb" ? '{"strada": "ufficiale"}' : null;
      expect(await prova("operativo", chiama(f))).toEqual({ ok: atteso });
      expect(await prova("titolare", chiama(f))).toEqual({ ok: atteso });
    });

    it("la strada resta chiusa a chi non è autenticato, e la copia ristretta non serve più", async () => {
      const [r] = await q<{ d: string; c: string[] }>("select pg_get_functiondef(oid) d, proconfig c from pg_proc where proname='contabilita_genera_da_documenti'");
      expect(r.d).not.toContain("current_user<>'authenticated'");
      expect(r.d).not.toContain("commercial_rls_rpc_");
      expect(r.d).toContain("coalesce(current_setting('role',true),'')<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION");
      expect(r.c).toContain("statement_timeout=24s");
      await db.exec("begin; set local role anon;");
      const esito = await q(chiama(FUNZIONI[0])).then(() => "passa", (e: { code: string }) => e.code);
      await db.exec("rollback");
      expect(esito).toBe("42501");
    });

    it("ogni delega apre quello che promette: attiva legge, sospesa invitata e revocata no", async () => {
      for (const u of ["operativo", "lettura", "approvazione"] as const) expect([u, await legge(u)]).toEqual([u, TUTTO]);
      for (const u of ["sospeso", "invitato", "revocato"] as const) expect([u, await legge(u)]).toEqual([u, NIENTE]);
      expect(await legge("operaio")).toEqual({ ...NIENTE, f24: 0 });
      expect(await legge("titolare")).toEqual({ ...TUTTO, ricevute: 0 });
    });

    it("solo la delega operativa scrive", async () => {
      const genera = (u: Utente) => prova(u, chiama(FUNZIONI[0]));
      expect(await genera("operativo")).toEqual({ ok: '{"strada": "ufficiale"}' });
      for (const u of ["lettura", "approvazione", "sospeso", "invitato", "ufficio", "operaio"] as const) expect([u, await genera(u)]).toEqual([u, { no: "42501 Accesso negato" }]);
      const tocca = (u: Utente, sql: string) => come(u, async () => (await db.query(sql)).affectedRows);
      expect(await tocca("operativo", "update fiscalita_impostazioni_iva set note='x'")).toBe(1);
      expect(await tocca("lettura", "update fiscalita_impostazioni_iva set note='x'")).toBe(0);
      expect(await tocca("ufficio", "update fiscalita_impostazioni_iva set note='x'")).toBe(0);
      // Il veto dei commerciali resta sulla modifica: la regola della tabella qui direbbe di sì a ogni delega attiva.
      expect(await tocca("operativo", "update invoices set id=id")).toBe(1);
      expect(await tocca("lettura", "update invoices set id=id")).toBe(0);
    });

    it("il veto toglie lo studio anche nelle aziende con le regole commerciali accese, e non cambia per i membri", async () => {
      const puo = (u: Utente, azienda: string, azione = "view", governo = false) => come(u, async () => {
        await db.exec(`select set_config('prova.governo','${governo}',true)`);
        return (await q<{ v: boolean }>(`select commercial_ancestor_access('${azienda}','{"company_id":"${azienda}"}'::jsonb,'${azione}') v`))[0].v;
      });
      for (const g of [false, true]) {
        expect([await puo("operativo", az, "view", g), await puo("operativo", az, "edit", g), await puo("lettura", az, "view", g), await puo("lettura", az, "edit", g)]).toEqual([true, true, true, false]);
        expect([await puo("sospeso", az, "view", g), await puo("operativo", altra, "view", g), await puo("titolare", az, "edit", g), await puo("titolare", altra, "view", g)]).toEqual([false, false, true, false]);
      }
    });

    // 23/12/2026: tolto il veto, tornavano aperte anche tabelle che la contabilità non usa (provate tutte, una per una).
    it("tolto il veto si riapre solo quello che serve: cantiere e righe fattura in lettura, i dati di vendita no", async () => {
      const operativo = { company_costs: "Lcme", purchase_orders: "L---", giornale_lavori: "L---", foto_cantiere: "L---", cantiere_segnalazioni: "L---", quote_approvals: "----", quote_salespeople: "----", invoice_lines: "L---" };
      expect(await puoSu("operativo")).toEqual(operativo);
      for (const u of ["lettura", "approvazione"] as const) expect([u, await puoSu(u)]).toEqual([u, { ...operativo, company_costs: "L---" }]);
      for (const u of ["sospeso", "invitato", "revocato"] as const) expect([u, ...new Set(Object.values(await puoSu(u)))]).toEqual([u, "----"]);
    });

    it("per chi è dell'azienda non cambia niente: sconti, righe fattura e documenti di cantiere come prima", async () => {
      for (const u of AZIENDA) expect([u, await puoSu(u)]).toEqual([u, aziendaPrima[u]]);
      expect(aziendaPrima.titolare).toEqual({ company_costs: "Lcme", purchase_orders: "Lcme", giornale_lavori: "Lcme", foto_cantiere: "Lcme", cantiere_segnalazioni: "Lcme", quote_approvals: "Lc--", quote_salespeople: "Lc--", invoice_lines: "Lcme" });
      expect(aziendaPrima.operaio.invoice_lines).toBe("----");
    });

    it("la prova che confronta il veto coi membri riconosce il corpo che c'è adesso", async () => {
      const [{ m }] = await q<{ m: string }>("select md5(prosrc) m from pg_proc where proname='commercial_ancestor_access'");
      expect(await readFile("scripts/fixtures/commesse-figlie-catena-verificata.sql", "utf8")).toContain(`'${m}'`);
    });

    it("l'IVA del periodo la legge chi vede le fatture o la prima nota, non l'operaio", async () => {
      for (const u of ["titolare", "ufficio", "fatturazione", "operativo", "lettura"] as const) expect([u, await prova(u, chiama(FUNZIONI[7]))]).toEqual([u, { ok: '{"vp2": 10100}' }]);
      for (const u of ["operaio", "sospeso"] as const) expect([u, await prova(u, chiama(FUNZIONI[7]))]).toEqual([u, { no: "42501 Accesso negato" }]);
    });

    // 22/12/2026, dal browser: chi vede le fatture ma non amministra leggeva «0 di 12 periodi confermati» con tre LIPE
    // confermate. Le scritture usavano quella lettura come serratura: aprirla senza di loro le avrebbe aperte tutte.
    it("le liquidazioni confermate le legge chi vede l'IVA; le conferma, riapre e invia solo chi scrive il fisco", async () => {
      for (const u of ["titolare", "ufficio", "fatturazione", "operativo", "lettura"] as const) {
        expect([u, await prova(u, elenco())]).toEqual([u, { ok: `["${az}"]` }]);
        expect([u, await prova(u, calcolo())]).toEqual([u, { ok: "ufficiale" }]);
      }
      for (const u of ["operaio", "sospeso", "invitato", "revocato"] as const) for (const s of [elenco(), calcolo()]) expect([u, await prova(u, s)]).toEqual([u, { no: "42501 Accesso negato" }]);
      for (const [che, s] of Object.entries(scritture())) {
        for (const u of ["titolare", "operativo"] as const) expect([che, u, await prova(u, s)]).toEqual([che, u, { ok: che === "protocollo" ? "3" : "ufficiale" }]);
        for (const u of ["ufficio", "fatturazione", "lettura", "approvazione", "sospeso", "operaio"] as const) expect([che, u, await prova(u, s)]).toEqual([che, u, { no: "42501 Accesso negato" }]);
      }
      for (const s of [elenco(altra), calcolo(altra), ...Object.values(scritture(altra))]) for (const u of ["titolare", "operativo"] as const) expect([u, s, await prova(u, s)]).toEqual([u, s, { no: "42501 Accesso negato" }]);
    });

    it("la migrazione si ferma se una funzione che scrive si affida ancora alla sola lettura", async () => {
      await db.exec(`create function private.scrive_di_nascosto(p uuid) returns void language plpgsql security definer as $f$ begin perform public.liquidazioni_iva_anno(p, 2026); delete from public.fiscal_reports where company_id=p; end $f$;`);
      const esito = await applica().then(() => "passa", (e: Error) => e.message);
      await db.exec("rollback; drop function private.scrive_di_nascosto(uuid);");
      expect(esito).toContain("Scrivono appoggiandosi alla sola lettura delle liquidazioni: private.scrive_di_nascosto(uuid)");
    });

    // 22/12/2026, dal browser: creava l'F24 e poi «Segna pagato» rispondeva «non è più da pagare: aggiorna la pagina».
    it("il registro F24 lo tiene chi scrive il fisco: anche lo studio con la delega operativa", async () => {
      const crea = `select crea_f24_della_liquidazione('${az}')::text v`, nuovo = (c: string) => `insert into f24_entries(company_id,importo) values('${c}',1) returning importo::text v`;
      const cambia = `update f24_entries set importo=101 where company_id='${az}' returning importo::text v`;
      const anteprima = (c: string) => `select fiscalita_f24_anteprima('${c}',2026,1)->>'registrazioni' v`, conferma = (c: string) => `select fiscalita_f24_conferma('${c}',2026,1,'x','[{"importo":5}]','prospetto')->>'ok' v`;
      for (const u of ["titolare", "operativo"] as const) for (const [s, ok] of [[crea, null], [nuovo(az), "1"], [cambia, "101"], [anteprima(az), "1"], [conferma(az), "true"]] as const) expect([u, s, await prova(u, s)]).toEqual([u, s, { ok }]);
      for (const u of ["lettura", "sospeso", "ufficio", "operaio"] as const) for (const s of [crea, nuovo(az), anteprima(az), conferma(az)]) expect([u, s, await prova(u, s)]).toMatchObject([u, s, { no: expect.stringContaining("42501") }]);
      for (const u of ["lettura", "sospeso", "operaio"] as const) expect([u, await prova(u, cambia)]).not.toEqual([u, { ok: "101" }]);
      for (const u of ["titolare", "operativo"] as const) for (const s of [nuovo(altra), anteprima(altra), conferma(altra)]) expect([u, s, await prova(u, s)]).toMatchObject([u, s, { no: expect.stringContaining("42501") }]);
      // Una riga che si vede non si sposta su un'altra azienda.
      expect(await prova("operativo", `update f24_entries set company_id='${altra}' where company_id='${az}' returning importo::text v`)).toMatchObject({ no: expect.stringContaining("42501") });
    });

    it("i conti di una fattura li sceglie chi scrive la contabilità; sulle altre aziende la risposta è una sola", async () => {
      const scegli = (u: Utente, fattura: string, conto = id(240)) => prova(u, `select contabilita_salva_conti_fattura('${fattura}','{"1":"conto:${conto}"}','{}')->>'strada' v`);
      expect(await scegli("operativo", id(210))).toEqual({ ok: "ufficiale" });
      expect(await scegli("titolare", id(210))).toEqual({ ok: "ufficiale" });
      expect(await scegli("operativo", id(210), id(241))).toEqual({ no: "22023 Conto di costo non disponibile per questa azienda" });
      const negato = { no: "42501 Non puoi scegliere i conti di questa fattura: serve chi tiene la contabilità dell'azienda" };
      for (const [u, f] of [["lettura", id(210)], ["ufficio", id(210)], ["operaio", id(210)], ["operativo", id(211)], ["operativo", id(999)]] as const) expect([u, f, await scegli(u, f)]).toEqual([u, f, negato]);
      expect(await prova("operativo", `select contabilita_salva_conti_fattura('${id(210)}','{}','{"1":"materiali"}') v`)).toMatchObject({ no: expect.stringContaining("PT409") });
    });

    it("rilanciata non cambia niente, e il testo delle regole sulle fatture è quello che i contratti dello Scadenzario confrontano", async () => {
      const prima = await testi();
      await applica();
      expect(await testi()).toEqual(prima);
      expect(await regoleFatture()).toEqual(regolePrima);
    });
  });
});
