import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const contracts = read("scripts/fixtures/migration-final-contracts.sql");
const analysis = read("scripts/fixtures/migration-final-routine-analysis.sql");
const guard = read("supabase/migrations/20290704500000_guardia_anche_le_funzioni_chiamate.sql")
  .match(/create or replace function private\.riferimenti_rotti\(\)[\s\S]*?\$\$;/i)?.[0];
const repair046 = read("supabase/migrations/20290704600000_quattro_funzioni_che_non_potevano_funzionare.sql")
  .match(/do \$correzioni\$[\s\S]*?\$correzioni\$;/i)?.[0];
const source047 = read("supabase/migrations/20290704700000_costo_ore_a_mano_una_regola_sola.sql");
const helper047 = source047.match(/create or replace function private\.costo_orario_listino_manodopera[\s\S]*?as \$\$[\s\S]*?\$\$;/i)?.[0];
const repair047 = source047.match(/do \$aggiorna\$[\s\S]*?\$aggiorna\$;/i)?.[0];
assert.ok(guard && repair046 && helper047 && repair047, "Contratti nativi delle migrazioni presenti");

const db = new PGlite();
let checks = 0;
async function rejected(sql, message) {
  await assert.rejects(db.exec(sql), error => error.code === "P0001" && error.message === message);
  checks++;
}
try {
  // Fixture di catalogo, senza aziende/dati né esecuzione delle RPC. Le stesse
  // sostituzioni046/047 del prodotto trasformano i quattro difetti originali.
  await db.exec([
    "create schema private; create schema extensions; set check_function_bodies=false;",
    "create type public.ticket_priority as enum ('urgente','normale');",
    "create table public.scadenze(id uuid); create table public.distance_matrix_cache(id uuid);",
    "create function public.costo_orario_calcolato(uuid) returns numeric language sql as $$select 1::numeric$$;",
    "create function private.voce_manodopera_predefinita(uuid,date) returns jsonb language sql as $$select null::jsonb$$;",
    "create function private.rendiconto_giornaliero_prezzo(uuid,uuid,date) returns jsonb language sql as $$select null::jsonb$$;",
    "create function public.salva_piano_mezzo_operativo() returns void language plpgsql as $$declare v record; c record; begin perform 1 where v.computo_id=c.id; end$$;",
    "create function public.email_scadenza_conferma() returns void language plpgsql as $$begin insert into public.scadenze(company_id, tipo, direction, description) VALUES (v_company, v_tipo, v_b.direzione, COALESCE(v_nome,'')); end$$;",
    "create function public.fish_assistance_ticket(p_urgent boolean) returns void language plpgsql as $$begin perform CASE WHEN p_urgent THEN 'urgente' ELSE 'normale' END; end$$;",
    "create function public.silvio_tool_optimize_route_nearest_neighbor() returns void language plpgsql as $$begin perform 1 FROM (SELECT unnest(v_remaining) AS origin_id, (SELECT distance_meters FROM public.distance_matrix_cache WHERE destination_location_id = unnest(v_remaining)) AS dist) ranked; end$$;",
    "create function private.office_rapportino_economia_raw() returns void language plpgsql as $$begin perform case when p.emp is not null then nullif(public.costo_orario_calcolato(p.emp), 0) end as costo_orario, case when p.emp is not null then round(p.ore * nullif(public.costo_orario_calcolato(p.emp), 0), 2) end as costo, 1; end$$;",
  ].join("\n"));
  await db.exec(guard);
  await rejected(contracts, "EIC_FINAL_CONTRACT_MISMATCH public.salva_piano_mezzo_operativo");
  await db.exec(repair046);
  await db.exec(helper047);
  await db.exec(repair047);
  await db.exec(contracts);
  checks++;
  await db.exec(contracts); // Letture ripetibili: nessun DDL né stato mutato dal collaudo.
  checks++;

  await db.exec("create function public.qa_guasto_reale() returns void language plpgsql as $$begin perform public.qa_funzione_inesistente(); end$$;");
  await rejected(contracts, "Funzioni che nominano cose inesistenti: public.qa_guasto_reale → public.qa_funzione_inesistente");
  await db.exec("drop function public.qa_guasto_reale();");
  await db.exec("alter function public.fish_assistance_ticket(boolean) rename to qa_fish_missing;");
  await rejected(contracts, "EIC_FINAL_FUNCTION_MISSING public.fish_assistance_ticket");
  await db.exec("alter function public.qa_fish_missing(boolean) rename to fish_assistance_ticket;");

  const economy = (await db.query("select pg_get_functiondef('private.office_rapportino_economia_raw()'::regprocedure) as definition")).rows[0].definition;
  await db.exec(economy.replace("private.costo_orario_listino_manodopera(v_r.order_id, v_r.data_lavoro)", "1"));
  await rejected(contracts, "EIC_FINAL_CONTRACT_MISMATCH private.office_rapportino_economia_raw");
  await db.exec(economy);
  await db.exec("create or replace function private.costo_orario_listino_manodopera(p_order uuid,p_data date) returns numeric language sql as $$select 1::numeric$$;");
  await rejected(contracts, "EIC_FINAL_CONTRACT_MISMATCH private.costo_orario_listino_manodopera");
  await db.exec(helper047);
  await db.exec(contracts);
  checks++;
  // PGlite non include plpgsql_check: deve fallire, mai diventare uno skip verde.
  await rejected(analysis, "EIC_FINAL_ANALYZER_UNAVAILABLE");
  console.log(JSON.stringify({ ok: true, checks, database: "PGlite synthetic catalog",
    native_repair_blocks: ["046", "047"], real_missing_references: "rejected",
    absent_rpc: "rejected", incomplete_fallback: "rejected", missing_native_analyzer: "rejected",
    business_rpc_execution: false, production: false }));
} catch (error) {
  // Un errore PostgreSQL include anche query e contesto: non stamparli.
  console.error(JSON.stringify({ ok: false, checks,
    sqlstate: typeof error?.code === "string" && /^[A-Z0-9]{5}$/.test(error.code) ? error.code : null }));
  process.exitCode = 1;
} finally {
  await db.close();
}
