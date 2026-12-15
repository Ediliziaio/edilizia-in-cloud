import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const sql = name => readFileSync(new URL("../supabase/migrations/" + name + ".sql", import.meta.url), "utf8");
const source = sql("20290323125000_cg_pareggio_costi_del_ce");
const original = source.slice(source.indexOf("CREATE OR REPLACE FUNCTION")).replace(
  "  SELECT COALESCE(sum(importo_imponibile)",
  "  perform private.fattura_collisioni_verifica_periodo();\n  SELECT COALESCE(sum(importo_imponibile)",
);
const migration = sql("20291215171500_cg_pareggio_ricavi_giornalieri");
const setup = `
create schema private;
create schema auth;
create type app_role as enum ('super_admin');
create function auth.uid() returns uuid language sql as 'select null::uuid';
create function has_role(uuid,app_role) returns bool language sql as 'select false';
create function _cg_assert_lettura(uuid) returns void language sql as 'select 1';
create function private.fattura_collisioni_verifica_periodo() returns void language sql as 'select 1';
create function get_my_company_id() returns uuid language sql as 'select md5(''demo'')::uuid';
${sql("20290803090000_fattura_rpc_implementazioni").split("revoke all on function")[0]}
create table v_cg_ricavi_classificati(company_id uuid, anno int, data date, importo_imponibile numeric);
create table v_cg_costi_classificati(company_id uuid, anno int, tipo text, importo numeric);
create function cg_get_conto_economico_riclassificato(uuid,int,int,int,text)
returns jsonb language sql as $$select jsonb_build_object('voci',jsonb_build_array(
jsonb_build_object('codice','03','valore',1000 + ($2%3)*500),
jsonb_build_object('codice','12','valore',50)))$$;
insert into v_cg_ricavi_classificati
select get_my_company_id(), y, make_date(y,1,1)+(i%360), (i%37-12)::numeric/10
from generate_series(1980,2023) y cross join generate_series(1,500*(1+y%7)) i;
insert into v_cg_ricavi_classificati values
(get_my_company_id(),2024,'2024-02-29',3000),(get_my_company_id(),2024,'2024-03-01',-1500),
(md5('altro')::uuid,2024,'2024-01-01',10000),
(get_my_company_id(),2025,'2025-01-01',null),
(get_my_company_id(),extract(year from current_date),current_date,600);
insert into v_cg_costi_classificati
select get_my_company_id(), y, t, case when t='F' then 20000 else y%5*100 end
from generate_series(1980,2027) y cross join unnest(array['F','V']) t;
analyze v_cg_ricavi_classificati;
`;
const check = `
do $$begin
  if exists (select from expected where valore is distinct from cg_get_bep(null,y)) then
    raise exception 'Differenza sul risultato'; end if;
  if cg_get_bep(null,2024)->>'bep_data' is distinct from '2024-02-29' then
    raise exception 'Primo superamento errato'; end if;
  begin
    perform cg_get_bep(md5('altro')::uuid,2024);
    raise exception 'Controllo azienda mancante';
  exception when raise_exception then
    if sqlerrm <> 'Accesso negato' then raise; end if;
  end;
end$$;
`;
const db = new PGlite();
async function benchmark(label) {
  await db.exec("select cg_get_bep(null,2024)");
  const tempi = [];
  for (let i = 0; i < 30; i++) {
    // Mescola anni con e senza superamento, a cache calda.
    const start = performance.now();
    await db.query("select cg_get_bep(null,$1)", [1995 + i]);
    tempi.push(performance.now() - start);
  }
  tempi.sort((a,b) => a-b);
  console.log(label, "30 prove su 1995–2024, mediana", ((tempi[14]+tempi[15])/2).toFixed(2), "ms, p95", tempi[28].toFixed(2), "ms");
}
try {
  await db.exec(setup + original);
  await db.exec("create temp table expected as select y,cg_get_bep(null,y) valore from generate_series(1979,2028)y");
  await benchmark("Prima");
  await db.exec(migration);
  // Un secondo passaggio deve fermarsi su una definizione diversa, senza riscriverla.
  let refused = false;
  try {
    await db.exec(migration);
  } catch (error) {
    if (!error.message.includes("Definizione pareggio inattesa")) throw error;
    refused = true;
  }
  if (!refused) throw new Error("Controllo della definizione assente");
  await db.exec(check);
  console.log("50 risultati JSON identici e controllo azienda superato");
  await benchmark("Dopo");
} catch (error) {
  console.error(error.message, error.where);
  process.exitCode = 1;
} finally {
  await db.close();
}
