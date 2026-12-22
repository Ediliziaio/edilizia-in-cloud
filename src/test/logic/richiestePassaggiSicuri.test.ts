import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { setup } from "../fixtures/hrSaldoUnicoSetup";

const company = "10000000-0000-4000-8000-000000000001", profile = "10000000-0000-4000-8000-000000000002", req = "10000000-0000-4000-8000-000000000003";

it("una richiesta ritirata non si approva più, e il dipendente è avvisato anche dell'annullamento", async () => {
  const db = await setup();
  try {
    const campo = readFileSync("supabase/migrations/20290529110000_campo_spese_e_risposte.sql", "utf8");
    const esito = campo.match(/create or replace function public\.notify_hr_richiesta_esito\(\)[\s\S]*?\$\$;|create or replace function public\.notify_hr_richiesta_esito\(\)[\s\S]*?\$function\$;/i)![0];
    await db.exec(`alter table hr_richieste add column if not exists user_id uuid; alter table hr_richieste add column if not exists motivo text;
      alter table hr_profili add column user_id uuid; update hr_profili set user_id='20000000-0000-4000-8000-000000000009';
      create table avvisi(titolo text, testo text);
      create function create_notification(uuid,uuid,text,text,text,text,uuid,text) returns void language sql as $f$insert into avvisi values($4,$5)$f$;
      ${esito}
      create trigger esito after update on hr_richieste for each row execute function notify_hr_richiesta_esito();`);
    await db.exec(readFileSync("supabase/migrations/20291230090000_richieste_passaggi_sicuri.sql", "utf8"));
    const passa = (stato: string) => db.query("select hr_update_richiesta_stato($1,$2)", [req, stato]);

    await db.query("update hr_richieste set stato='annullata' where id=$1", [req]);
    await expect(passa("approvata")).rejects.toThrow("nel frattempo è cambiata (ora è annullata)");
    await expect(passa("revocata")).rejects.toThrow("nel frattempo è cambiata");

    await db.query("update hr_richieste set stato='in_attesa' where id=$1", [req]);
    await expect(passa("revocata")).rejects.toThrow("ora è in attesa");
    await passa("approvata");
    await passa("revocata");
    const avvisi = (await db.query<{ titolo: string; testo: string }>("select * from avvisi")).rows;
    expect(avvisi.map((a) => a.titolo)).toEqual(["Richiesta di ferie: approvata · 03/04", "Richiesta di ferie: approvazione annullata · 03/04"]);
    expect(avvisi[1].testo).toContain("non è più valida");

    // Il dipendente inserisce solo richieste in attesa e solo a nome suo.
    await db.exec(`create or replace function auth.uid() returns uuid language sql as $f$select '20000000-0000-4000-8000-000000000009'::uuid$f$;
      alter table hr_richieste enable row level security; grant usage on schema auth to authenticated; grant select on hr_profili to authenticated; grant select, insert on hr_richieste to authenticated; set role authenticated;`);
    const inserisci = (stato: string, chi: string) => db.query("insert into hr_richieste(id,company_id,profilo_id,user_id,tipo,data_inizio,data_fine,stato) values(gen_random_uuid(),$1,$2,'20000000-0000-4000-8000-000000000009','ferie','2026-05-04','2026-05-04',$3)", [company, chi, stato]);
    await inserisci("in_attesa", profile);
    await expect(inserisci("approvata", profile)).rejects.toThrow("row-level security");
    await expect(inserisci("in_attesa", "10000000-0000-4000-8000-0000000000ff")).rejects.toThrow("row-level security");
  } finally { await db.close(); }
}, 60000);
