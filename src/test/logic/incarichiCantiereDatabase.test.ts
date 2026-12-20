// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { pianoIncarichi } from "@/lib/orders/pianoIncarichi";
import { nuoviIncarichiDiretti } from "@/lib/orders/previsionaleLavoro";

const id = (n: number) => "10000000-0000-4000-a000-" + String(n).padStart(12, "0");
const sql = (nome: string) => readFileSync("supabase/migrations/" + nome + ".sql", "utf8");

it("annulla tutto all'ultimo errore, calcola le tariffe sul server e non duplica una conferma ripetuta", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql as $$select '${id(9)}'::uuid$$;
      create function user_can_access_company(uuid) returns boolean language sql as $$select true$$;
      create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select true$$;
      create function utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
      create function can_see_order(uuid,uuid,uuid) returns boolean language sql as $$select true$$;
      create function costo_orario_calcolato(uuid) returns numeric language sql as $$select 25.35$$;
      create table orders(id uuid primary key, company_id uuid, deleted_at date, assigned_to uuid, destination_warehouse_id uuid);
      create table employees(id uuid primary key, company_id uuid, user_id uuid, is_active boolean);
      create table order_work_phases(id uuid primary key, order_id uuid, start_date date,end_date date,updated_at timestamptz);
      create table order_work_subphases(id uuid primary key,phase_id uuid,data_inizio date,data_fine date,giorni integer);
      create table order_work_subphase_chi(order_id uuid, subphase_id uuid,employee_id uuid,external_team_id uuid, unique(subphase_id,employee_id),
        unique(subphase_id,external_team_id), check ((employee_id is null) <> (external_team_id is null)));
      create table order_employees(id uuid default gen_random_uuid(), created_at timestamptz default now(),order_id uuid,employee_id uuid,phase_id uuid,
        hours_worked numeric,hourly_rate numeric,total_cost numeric,planned_hours numeric,planned_hourly_rate numeric,cost_preventivo numeric);
      insert into orders values ('${id(1)}','${id(2)}');
      insert into employees values ('${id(3)}','${id(2)}',null,true);
      insert into order_work_phases values ('${id(4)}','${id(1)}');
      insert into order_work_subphases values ('${id(5)}','${id(4)}');
    `);
    const fonte = sql("20290314000001_permessi_tariffe_personale_ufficio");
    const start = fonte.indexOf("CREATE OR REPLACE FUNCTION public.commessa_assegna_persona");
    await db.exec(fonte.slice(start, fonte.indexOf("REVOKE ALL ON FUNCTION public.commessa_assegna_persona", start)));
    await db.exec(sql("20291216120000_assegnazioni_cantiere_atomiche"));
    const fase = { id: id(4), faseId: id(4), nome: "Posa" };
    const periodo = { dal: "2026-12-16", al: "2026-12-17" };
    const stima = nuoviIncarichiDiretti([fase], [id(3)], [3.5], new Map([[id(3), 25.35]]), () => false);
    const prepara = (voce: string) => pianoIncarichi([fase], periodo, stima.righe,
      [{ tipo: "persona", id: id(3), sottofaseIds: [voce] }], [], []);
    const salva = (voce: string) => db.query("select commessa_pianifica_incarichi($1,$2)", [id(1), JSON.stringify(prepara(voce))]);
    await db.exec("create or replace function utente_sola_lettura(uuid) returns boolean language sql as $$select true$$");
    await expect(salva(id(5))).rejects.toThrow("Assegnazione non consentita");
    await db.exec("create or replace function utente_sola_lettura(uuid) returns boolean language sql as $$select false$$");
    await expect(salva(id(8))).rejects.toThrow("Sottofase non disponibile");
    expect((await db.query("select * from order_employees")).rows).toHaveLength(0);
    expect((await db.query("select start_date from order_work_phases")).rows).toEqual([{start_date:null}]);
    await salva(id(5));
    await salva(id(5));
    expect((await db.query("select cost_preventivo::float as costo, total_cost::float as speso from order_employees")).rows)
      .toEqual([{ costo: stima.costo, speso: 0 }]);
    expect((await db.query("select * from order_work_subphase_chi")).rows).toHaveLength(1);
    const squadra = pianoIncarichi([fase], null, [],
      [{ tipo: "squadra", id: id(6), sottofaseIds: [id(5)] }], [], []);
    for (let i = 0; i < 2; i++) {
      await db.query("select commessa_pianifica_incarichi($1,$2)", [id(1), JSON.stringify(squadra)]);
    }
    expect((await db.query("select external_team_id from order_work_subphase_chi where employee_id is null")).rows)
      .toEqual([{ external_team_id: id(6) }]);
    expect((await db.query("select * from order_employees")).rows).toHaveLength(1);
    await db.exec("update order_work_phases set start_date='2026-12-14'");
    await expect(salva(id(5))).rejects.toThrow("Date cambiate");
    expect((await db.query("select start_date::text as dal from order_work_phases")).rows).toEqual([{dal:"2026-12-14"}]);
  } finally { await db.close(); }
}, 30000);
