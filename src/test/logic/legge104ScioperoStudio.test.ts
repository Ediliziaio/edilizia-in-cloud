import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { setup } from "../fixtures/hrSaldoUnicoSetup";
import { causaleGiornata, anomalieCella, type CellaMensile } from "@/lib/personale/hrMensile";
import { oreAssenzaGiorno, type AssenzaPresenze } from "@/lib/personale/assenzePresenze";

const company = "10000000-0000-4000-8000-000000000001", profile = "10000000-0000-4000-8000-000000000002";
const sql = (nome: string) => readFileSync(`supabase/migrations/${nome}`, "utf8");

it("Legge 104, sciopero e studio approvati diventano assenze, senza toccare i saldi, e si annullano", async () => {
  const db = await setup();
  try {
    await db.exec(`delete from hr_richieste;
      alter table hr_profili add column attivo boolean default true,add column data_assunzione date,add column data_cessazione date;
      alter table hr_giornate add unique(profilo_id,data);alter table hr_richieste add column motivo text;
      create schema if not exists private;
      create table hr_chiusure_mensili(company_id uuid,mese date,stato text);
      create table hr_timbrature(company_id uuid,profilo_id uuid,data_evento date);
      create table hr_assenze_eventi(id uuid primary key default gen_random_uuid(),company_id uuid,hr_profilo_id uuid,tipo text,data_inizio date,data_fine date,giorni numeric);`);
    for (const f of ["20290901462000_hr_assenze_da_presenze.sql", "20290901463000_hr_presenze_da_orario.sql", "20291228090000_presenze_leggono_assenze_scheda.sql"]) await db.exec(sql(f));
    // Le funzioni della chiusura mese: qui interessa che l'aggiornamento riconosca il loro testo.
    await db.exec("set check_function_bodies=off");
    await db.exec(sql("20291212100000_verifiche_mese_reali.sql"));
    await db.exec(sql("20291228095000_richieste_legge104_sciopero_studio.sql"));
    const definizione = (await db.query<{ d: string }>("select pg_get_functiondef('private.hr_verifica_mese(uuid,date)'::regprocedure) d")).rows[0].d;
    expect(definizione).toContain("q.tipo in ('permesso','rol','legge_104','sciopero','congedo_studio')");

    const saldi = async () => (await db.query("select ferie_residue,permessi_residui_ore,rol_residuo_ore from hr_profili")).rows[0];
    const prima = await saldi();
    const chiedi = async (tipo: string, dal: string, al: string, ore: number | null) => {
      const id = crypto.randomUUID();
      await db.query("insert into hr_richieste(id,company_id,profilo_id,tipo,data_inizio,data_fine,ore_richieste,stato) values($1,$2,$3,$4,$5,$6,$7,'in_attesa')", [id, company, profile, tipo, dal, al, ore]);
      return id;
    };
    const stato = (id: string, s: string) => db.query("select hr_update_richiesta_stato($1,$2)", [id, s]);
    const giorni = async () => (await db.query<{ g: string; stato: string; ore: number }>("select to_char(data,'DD') g,stato,ore_lavorate::float ore from hr_giornate order by data")).rows.map((r) => `${r.g} ${r.stato} ${r.ore}`);

    // Venerdì-martedì: sabato, domenica e il lunedì festivo restano fuori.
    const sciopero = await chiedi("sciopero", "2026-04-03", "2026-04-07", null);
    const legge = await chiedi("legge_104", "2026-04-08", "2026-04-08", 2);
    const studio = await chiedi("congedo_studio", "2026-04-09", "2026-04-09", null);
    for (const id of [sciopero, legge, studio]) await stato(id, "approvata");
    expect(await giorni()).toEqual(["03 assente 0", "07 assente 0", "08 permesso 0", "09 assente 0"]);
    expect(await saldi()).toEqual(prima);

    const doppia = await chiedi("ferie", "2026-04-09", "2026-04-09", null);
    await expect(stato(doppia, "approvata")).rejects.toThrow();

    for (const id of [sciopero, legge, studio]) await stato(id, "revocata");
    expect(await giorni()).toEqual([]);
    expect(await saldi()).toEqual(prima);

    // Presenze compilate dall'orario: stesso esito, e dopo l'annullamento la giornata torna piena.
    await db.query("select hr_imposta_presenze_orario($1,$2,$3)", [company, profile, "2026-04-01"]);
    const compila = () => db.query("select hr_completa_presenze_orario($1,'2026-04-08','2026-04-09')", [company]);
    await compila();
    const a = await chiedi("legge_104", "2026-04-08", "2026-04-08", 2), b = await chiedi("sciopero", "2026-04-09", "2026-04-09", null);
    await stato(a, "approvata"); await stato(b, "approvata"); await compila();
    expect(await giorni()).toEqual(["08 permesso 6", "09 assente 0"]);
    await stato(a, "revocata"); await stato(b, "revocata"); await compila();
    expect(await giorni()).toEqual(["08 presente 8", "09 presente 8"]);
  } finally { await db.close(); }
}, 60000);

it("il prospetto mostra il nome vero e conta le ore di assenza", () => {
  const richiesta = { id: "r", tipo: "legge_104", stato: "approvata", data_inizio: "2026-04-08", data_fine: "2026-04-08", ore_richieste: null as number | null, updated_at: "" };
  const cella = (stato: string, r: object = richiesta) => ({
    giornata: { stato, data: "2026-04-08", ore_previste: 8, ore_lavorate: 0, ore_straordinario: 0, anomalia: false },
    richieste: [r], timbrature: [], oreCantiere: [],
  }) as unknown as CellaMensile;
  expect(causaleGiornata(cella("assente"))).toBe("legge_104");
  expect(causaleGiornata(cella("permesso"))).toBe("legge_104");
  expect(causaleGiornata(cella("presente"))).toBe("presente");
  expect(causaleGiornata(cella("assente", { ...richiesta, stato: "in_attesa" }))).toBe("assente");
  expect(anomalieCella(cella("assente"), "2026-05-01")).toEqual([]);

  const ore = (r: object) => oreAssenzaGiorno([r as AssenzaPresenze], "2026-04-08", 8);
  expect(ore(richiesta)).toBe(8);
  expect(ore({ ...richiesta, ore_richieste: 2 })).toBe(2);
  // Approvata su più giorni: il consumo permessi è zero perché non scala saldi, ma l'assenza resta intera.
  expect(ore({ ...richiesta, data_fine: "2026-04-09", consumo_permessi: 0, consumo_calendario: ["2026-04-08", "2026-04-09"] })).toBe(8);
});
