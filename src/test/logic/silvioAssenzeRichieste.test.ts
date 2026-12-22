import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { setup } from "../fixtures/hrSaldoUnicoSetup";

const company = "10000000-0000-4000-8000-000000000001", profile = "10000000-0000-4000-8000-000000000002";
const altra = "10000000-0000-4000-8000-0000000000ff", dipendente = "10000000-0000-4000-8000-0000000000ee";

it("un'assenza dettata a Silvio diventa una richiesta in attesa della persona giusta", async () => {
  const db = await setup();
  try {
    await db.exec(`delete from hr_richieste;
      alter table hr_profili add column if not exists attivo boolean default true;
      alter table hr_profili add column if not exists employee_id uuid;
      alter table hr_profili add column if not exists nome text;
      alter table hr_profili add column if not exists cognome text;
      alter table hr_richieste add column if not exists motivo text;
      alter table hr_richieste add column if not exists allegato_url text;
      alter table hr_richieste alter column id set default gen_random_uuid();
      update hr_profili set employee_id='${dipendente}', ore_giornaliere=8, nome='Anna', cognome='Verdi' where id='${profile}';
      do $$ begin create role service_role; exception when duplicate_object then null; end $$;
      do $$ begin create role anon; exception when duplicate_object then null; end $$;
      do $$ begin create role authenticated; exception when duplicate_object then null; end $$;`);
    await db.exec(readFileSync("supabase/migrations/20291229090000_silvio_assenze_nelle_richieste.sql", "utf8"));
    const detta = async (azienda: string, chi: string, dal: string, al: string, tipo: string, ore = 8, note: string | null = null) =>
      (await db.query<{ r: { success: boolean; error?: string } }>("select silvio_tool_registra_assenza($1,null,$2,$3,$4,$5,$6,$7) r", [azienda, chi, dal, al, tipo, ore, note])).rows[0].r;
    expect((await detta(company, dipendente, "2026-05-04", "2026-05-06", "malattia")).success).toBe(true);
    expect((await detta(company, profile, "2026-05-11", "2026-05-11", "permesso_retribuito", 3)).success).toBe(true);
    expect((await detta(company, profile, "2026-05-12", "2026-05-12", "permesso_legge_104", 8, "madre")).success).toBe(true);
    expect((await db.query("select tipo,ore_richieste::float ore,motivo,stato,profilo_id from hr_richieste order by data_inizio")).rows).toEqual([
      { tipo: "malattia", ore: null, motivo: null, stato: "in_attesa", profilo_id: profile },
      { tipo: "permesso", ore: 3, motivo: null, stato: "in_attesa", profilo_id: profile },
      { tipo: "altro", ore: null, motivo: "Permesso legge 104 · madre", stato: "in_attesa", profilo_id: profile },
    ]);
    // Sovrapposta, altra azienda, ore su più giorni, date invertite: niente viene scritto.
    expect((await detta(company, profile, "2026-05-06", "2026-05-07", "ferie")).success).toBe(false);
    expect((await detta(altra, profile, "2026-06-01", "2026-06-01", "ferie")).success).toBe(false);
    expect((await detta(company, profile, "2026-06-01", "2026-06-02", "permesso_retribuito", 2)).success).toBe(false);
    expect((await detta(company, profile, "2026-06-02", "2026-06-01", "ferie")).success).toBe(false);
    expect((await db.query("select count(*)::int n from hr_richieste")).rows[0]).toEqual({ n: 3 });
  } finally { await db.close(); }
}, 30000);
