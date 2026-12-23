import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import regolaServer from "../../../supabase/migrations/20290823151200_magazzino_scrittura_senza_assegnazioni.sql?raw";
import { depositiUsabili } from "@/lib/magazzino/depositiUsabili";

/** L'elenco dell'app e la funzione vera del server, sugli stessi dati, devono dire la stessa cosa. */
const db = new PGlite();
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [azienda, altra, io, centrale, nord, chiuso, altrui] = Array.from({ length: 7 }, (_, i) => uuid(i + 1));

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select '${io}'::uuid $$;
    create type public.app_role as enum ('company_admin', 'company_staff');
    create table warehouses(id uuid primary key, company_id uuid, is_active boolean);
    create table warehouse_assignments(user_id uuid, warehouse_id uuid, active boolean);
    create table multi_company_access(user_id uuid, company_id uuid, status text, expires_at timestamptz, access_role text);
    create function public.e_super_admin_dentro(uuid) returns boolean language sql as 'select false';
    create function public.has_role(uuid, public.app_role) returns boolean language sql as 'select false';
    create function public.get_user_company_id(uuid) returns uuid language sql as 'select null::uuid';
    insert into warehouses values
      ('${centrale}', '${azienda}', true), ('${nord}', '${azienda}', true), ('${chiuso}', '${azienda}', false), ('${altrui}', '${altra}', true);
  `);
  await db.exec(regolaServer);
}, 60_000);
beforeEach(() => db.exec("truncate warehouse_assignments"));
afterAll(() => db.close());

describe("depositi usabili: app e server d'accordo", () => {
  it.each([
    ["nessuna assegnazione", [], [centrale, nord]],
    ["assegnato a uno", [[nord, true]], [nord]],
    ["assegnato a un deposito attivo e a uno chiuso", [[nord, true], [chiuso, true]], [nord]],
    ["assegnato solo a un deposito chiuso", [[chiuso, true]], []],
    ["assegnazione spenta", [[nord, false]], [centrale, nord]],
    ["assegnato solo in un'altra azienda", [[altrui, true]], [centrale, nord]],
  ] as [string, [string, boolean][], string[]][])("%s", async (_caso, legami, attesi) => {
    for (const [deposito, attivo] of legami)
      await db.query("insert into warehouse_assignments values ($1, $2, $3)", [io, deposito, attivo]);

    const server = await db.query<{ id: string }>(
      "select id from warehouses where warehouse_location_allowed_v3($1, id) order by id", [azienda]);
    const depositi = await db.query<{ id: string; is_active: boolean }>(
      "select id, is_active from warehouses where company_id = $1 order by id", [azienda]);
    const app = depositiUsabili({
      depositi: depositi.rows,
      assegnati: legami.filter(([, attivo]) => attivo).map(([deposito]) => deposito),
      soloAttivi: true,
    });

    expect(server.rows.map((r) => r.id)).toEqual(attesi);
    expect(app.depositi.map((d) => d.id)).toEqual(attesi);
  });
});
