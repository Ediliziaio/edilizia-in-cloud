// Fase 1 (P0) del masterprompt MP-MCP: mcp_superadmin_chiama era SECURITY
// DEFINER (owner postgres), e le funzioni admin_home_soldi/admin_home_aziende/
// admin_platform_health/admin_errori_raggruppati/admin_audit_search hanno una
// guardia generata ("commercial wrapper") che pretende current_user=
// 'authenticated' — irraggiungibile per costruzione da dentro un SECURITY
// DEFINER (Postgres vieta di cambiare il GUC "role" al suo interno). La
// correzione (20290901660000) fa chiamare al ponte il corpo "raw" di ciascuna
// funzione, risolvendo il nome a runtime con to_regprocedure(...)::oid invece
// di scriverlo a mano.
//
// Questo test prova due cose, con funzioni finte minime (nessuna tabella o
// vista vera, per isolamento): (1) il ponte usa davvero la risoluzione
// dinamica — se il "raw" di una funzione cambia OID (DROP + CREATE, non un
// semplice CREATE OR REPLACE), il ponte lo ritrova comunque; (2) se il raw
// atteso non esiste per niente, il ponte fallisce rumorosamente (mai in
// silenzio con un vecchio risultato).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const MIGRAZIONE = readFileSync(
  'supabase/migrations/20290901660000_mcp_superadmin_chiama_sblocco_wrapper_commerciale.sql',
  'utf8',
);

let db: PGlite;

const SCHEMA_MINIMO = `
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role bypassrls; end if;
  end $$;
  create schema if not exists private;
  create schema if not exists auth;
  create type public.app_role as enum ('super_admin', 'company_admin');

  create table public.user_roles (user_id uuid not null, role public.app_role not null);
  create function public.has_role(p_user uuid, p_role public.app_role) returns boolean
    language sql stable as $$ select exists(select 1 from public.user_roles where user_id = p_user and role = p_role) $$;

  -- auth.uid() legge il GUC che set_config imposta, come nel database vero.
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;

  -- Rami non toccati dalla migrazione: bastano stub qualsiasi.
  create function public.admin_home_outreach() returns jsonb language sql as $$ select '{"outreach":true}'::jsonb $$;
  create function public.admin_azienda_cambia_stato(uuid, text, text) returns jsonb language sql as $$ select '{"cambiato":true}'::jsonb $$;
  create function public.admin_azienda_proroga_prova(uuid, integer) returns jsonb language sql as $$ select '{"prorogato":true}'::jsonb $$;
  create function public.admin_regala_piano(uuid, uuid, text, date) returns jsonb language sql as $$ select '{"regalato":true}'::jsonb $$;

  -- mv_company_metrics/v_insoluti: tabelle finte, minime, per il ramo home_soldi.
  create table public.companies (id uuid primary key, deleted_at timestamptz, is_platform_admin_company boolean default false);
  create table public.mv_company_metrics (company_id uuid, mrr_incassato numeric, mrr_listino numeric, status text);
  create table public.v_insoluti (importo_dovuto numeric, in_omaggio boolean);
`;

/** Crea un wrapper pubblico "rotto" (la guardia non è il punto in prova qui:
 *  la migrazione bypassa il wrapper del tutto) e il suo gemello "raw" nello
 *  schema private, nominato con l'OID VERO del wrapper appena creato — esattamente
 *  come fa il generatore reale. */
async function creaWrapperERaw(
  nomeWrapper: string,
  firma: string,
  corpoRaw: string,
  tipoRitorno = 'jsonb',
) {
  const corpoWrapper = tipoRitorno.startsWith('table')
    ? `select * from (${corpoRaw}) q where false` // mai eseguito: la migrazione bypassa sempre il wrapper
    : `select null::${tipoRitorno} where false`;
  await db.exec(`create function public.${nomeWrapper}(${firma}) returns ${tipoRitorno} language sql as $$
    ${corpoWrapper}
  $$`);
  // L'oid si legge da pg_proc appena creata la funzione: niente regex fragile
  // per derivare la lista dei soli tipi dalla dichiarazione con nomi.
  const [{ oid }] = (
    await db.query<{ oid: number }>(
      `select p.oid::int as oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = $1 order by p.oid desc limit 1`,
      [nomeWrapper],
    )
  ).rows;
  await db.exec(`create function private.commercial_raw_rpc_${oid}(${firma}) returns ${tipoRitorno} language sql as $$ ${corpoRaw} $$`);
  return oid;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SCHEMA_MINIMO);

  await creaWrapperERaw('admin_home_aziende', '', `select '{"raw":"home_aziende"}'::jsonb`);
  await creaWrapperERaw('admin_platform_health', '', `select '{"raw":"salute"}'::jsonb`);
  await creaWrapperERaw(
    'admin_errori_raggruppati',
    'p_ore integer, p_origine text, p_limit integer',
    // Due colonne, non una: con una sola, "e" nella FROM resta lo scalare
    // della colonna invece di una riga composita, e to_jsonb(e) perde il nome
    // del campo — comportamento di Postgres per le funzioni a singola
    // colonna, non del raw vero (che ne ha molte).
    `select 'errore-finto'::text as origine, 7::int as numero_eventi`,
    'table(origine text, numero_eventi int)',
  );
  await creaWrapperERaw(
    'admin_audit_search',
    'p_from timestamptz, p_to timestamptz, p_company_id uuid, p_actor_id uuid, p_search text, p_solo_impersonation boolean, p_limit integer, p_offset integer',
    `select now() as avvenuto_il, 'chi@esempio.it'::text as attore_email, 'admin'::text as attore_ruolo,
            'Azienda Finta'::text as azienda_nome, 'login'::text as azione, 'session'::text as oggetto_tipo,
            array[]::text[] as campi_modificati, null::text as note, false as in_impersonation`,
    'table(avvenuto_il timestamptz, attore_email text, attore_ruolo text, azienda_nome text, azione text, oggetto_tipo text, campi_modificati text[], note text, in_impersonation boolean)',
  );
  await creaWrapperERaw(
    'get_platform_consumption_summary',
    'p_since timestamptz',
    `select 'ai'::text as credit_type, 12.5::numeric as total_eur, 3::bigint as tx_count`,
    'table(credit_type text, total_eur numeric, tx_count bigint)',
  );

  await db.exec(MIGRAZIONE);
}, 30_000);

afterAll(async () => db?.close());

async function comeSuper(p_cosa: string, p_param: Record<string, unknown> = {}) {
  await db.exec(`insert into public.user_roles values ('11111111-1111-1111-1111-111111111111', 'super_admin')
    on conflict do nothing`);
  const { rows } = await db.query<{ risultato: unknown }>(
    `select public.mcp_superadmin_chiama($1, $2, $3) as risultato`,
    ['11111111-1111-1111-1111-111111111111', p_cosa, p_param],
  );
  return rows[0].risultato;
}

describe('mcp_superadmin_chiama: bypassa il wrapper rotto chiamando il raw per nome dinamico', () => {
  it('home_aziende: torna il raw, non il wrapper (vuoto)', async () => {
    expect(await comeSuper('home_aziende')).toEqual({ raw: 'home_aziende' });
  });

  it('salute: torna il raw', async () => {
    expect(await comeSuper('salute')).toEqual({ raw: 'salute' });
  });

  it('errori: torna il raw aggregato in jsonb', async () => {
    expect(await comeSuper('errori')).toEqual([{ origine: 'errore-finto', numero_eventi: 7 }]);
  });

  it('audit: torna il raw aggregato in jsonb', async () => {
    const esito = (await comeSuper('audit')) as Array<Record<string, unknown>>;
    expect(esito).toHaveLength(1);
    expect(esito[0].azienda).toBe('Azienda Finta');
  });

  it('home_soldi: ricalcola l\'aggregato e risolve dinamicamente il raw annidato di get_platform_consumption_summary', async () => {
    await db.exec(`insert into public.companies values ('22222222-2222-2222-2222-222222222222', null, false)`);
    await db.exec(`insert into public.mv_company_metrics values ('22222222-2222-2222-2222-222222222222', 100, 100, 'active')`);
    const esito = (await comeSuper('home_soldi')) as Record<string, unknown>;
    expect(esito.mrr_incassato).toBe(100);
    expect(esito.aziende_paganti).toBe(1);
    expect(esito.tool_a_costo_mese).toBe(12.5); // dal raw finto di get_platform_consumption_summary
  });

  it('rami non toccati restano identici (nessun bypass dove non serve)', async () => {
    expect(await comeSuper('home_outreach')).toEqual({ outreach: true });
  });

  it('se il raw annidato (get_platform_consumption_summary) cambia OID, home_soldi lo ritrova comunque', async () => {
    // DROP + CREATE, non CREATE OR REPLACE: cambia davvero l'OID, come nel
    // caso reale "evento più raro" descritto nella migrazione.
    await db.exec(`drop function public.get_platform_consumption_summary(timestamptz)`);
    const nuovoOid = await creaWrapperERaw(
      'get_platform_consumption_summary',
      'p_since timestamptz',
      `select 'ai'::text as credit_type, 999::numeric as total_eur, 1::bigint as tx_count`,
      'table(credit_type text, total_eur numeric, tx_count bigint)',
    );
    const esito = (await comeSuper('home_soldi')) as Record<string, unknown>;
    expect(esito.tool_a_costo_mese).toBe(999);
    expect(nuovoOid).toBeGreaterThan(0);
  });

  it('se il raw atteso non esiste, fallisce rumorosamente (mai in silenzio con un risultato vecchio)', async () => {
    await db.exec('begin');
    try {
      await db.exec(`drop function private.commercial_raw_rpc_${
        (await db.query<{ oid: number }>(`select to_regprocedure('public.admin_platform_health()')::oid as oid`)).rows[0].oid
      }()`);
      await expect(comeSuper('salute')).rejects.toThrow(/does not exist/i);
    } finally {
      await db.exec('rollback');
    }
  });
});
