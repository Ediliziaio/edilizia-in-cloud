import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { it, expect } from "vitest";

it("nota → giornata → pubblicazione → Campo, con controlli e avvisi differenziali", async () => {
  const db = new PGlite();
  const sql = (file: string) => readFileSync(file, "utf8");
  const id = (n: number) =>
    "00000000-0000-4000-a000-" + String(n).padStart(12, "0");
  const c = id(10),
    d = "2026-12-14";
  try {
    await db.exec(sql("src/test/fixtures/programmazioneGiorniAtomici.sql"));
    await db.exec(`
 create table public.companies(id uuid primary key);
 insert into public.companies values('${c}');
 alter table public.mezzi add column stato text default 'in_servizio';
 alter table public.programmazione_giornate add column pubblicata_da uuid;
 alter table public.programmazione_avvisi add column company_id uuid,add column firma text,add column avvisato_at timestamptz,add unique(giornata_id,hr_profilo_id);
 create table public.order_campo_assignments(company_id uuid,order_id uuid,user_id uuid,role_type text,assigned_by uuid,data_inizio date,data_fine_prevista date,is_capocantiere boolean,note text,da_programmazione boolean,unique(order_id,user_id));
 create table public.notifications(company_id uuid,user_id uuid,type text,title text,body text,entity_type text,entity_id uuid,action_url text);
 grant usage on schema private,auth to authenticated;
 set test."user"='${id(99)}';
 insert into public.orders(id,company_id,status) values('${id(30)}','${c}','in_corso');
 insert into public.hr_profili values('${id(20)}','${c}','${id(50)}',true,'Mario','Demo'),('${id(21)}','${c}','${id(51)}',true,'Luca','Demo');
 insert into public.mezzi(id,company_id,nome) values('${id(40)}','${c}','Daily');
 `);
    await db.exec(
      sql(
        "supabase/migrations/20290724103600_programmazione_fasi_assistenza.sql",
      ),
    );
    await db.exec(
      sql(
        "supabase/migrations/20290804110000_programmazione_giorni_atomici.sql",
      ),
    );
    const originale = sql(
      "supabase/migrations/20290613150000_programmazione_giornata.sql",
    );
    await db.exec(
      originale.slice(
        originale.indexOf(
          "create or replace function public.programmazione_pubblica(",
        ),
        originale.indexOf(
          "create or replace function public.campo_mio_programma(",
        ),
      ),
    );
    await db.exec(
      sql("supabase/migrations/20291213235801_programmazione_operativa.sql"),
    );
    await db.exec(
      `insert into private.programmazione_opzioni(company_id,disponibile,attiva,origine,vista) values('${c}',true,true,'manuale','note'); set role authenticated`,
    );
    const riga = {
      id: id(70),
      orderId: id(30),
      tipo: "commessa",
      titolo: "Milano",
      persone: [id(20)],
      mezzi: [id(40)],
      inizio: "08:00",
      fine: "10:00",
      note: "Porta teli",
    };
    const conferma = (v: number, righe: unknown[], nota = 1) =>
      db.query(
        "select public.programmazione_conferma_nota($1,$2,$3,$4,$5::jsonb,false) v",
        [c, d, nota, v, JSON.stringify(righe)],
      );
    const pubblica = (v: number) =>
      db.query("select public.programmazione_pubblica_operativa($1,$2,$3) r", [
        c,
        d,
        v,
      ]);
    const campo = async () =>
      (await db.query("select public.campo_mio_programma($1) r", [d])).rows[0];
    await db.query(
      "select public.programmazione_nota($1,$2,'testo privato',0)",
      [c, d],
    );
    await expect(
      conferma(0, [riga, { ...riga, id: id(71), persone: [id(21)] }]),
    ).rejects.toMatchObject({ code: "22023" });
    await db.exec(
      "reset role;update public.mezzi set stato='in_officina';set role authenticated",
    );
    await expect(conferma(0, [riga])).rejects.toMatchObject({ code: "22023" });
    await db.exec(
      "reset role;update public.mezzi set stato='in_servizio';set role authenticated",
    );
    await expect(conferma(0, [riga], 2)).rejects.toMatchObject({
      code: "PT409",
    });
    expect((await conferma(0, [riga])).rows[0]).toEqual({ v: 1 });
    await expect(conferma(0, [riga])).rejects.toMatchObject({ code: "PT409" });
    await db.exec(`set test."user"='${id(50)}'`);
    expect(await campo()).toEqual({ r: [] });
    await db.exec(`set test."user"='${id(99)}'`);
    await expect(pubblica(0)).rejects.toMatchObject({ code: "PT409" });
    await db.exec(
      "reset role;update public.mezzi set stato='in_officina';set role authenticated",
    );
    await expect(pubblica(1)).rejects.toMatchObject({ code: "22023" });
    await db.exec(
      "reset role;update public.mezzi set stato='in_servizio';set role authenticated",
    );
    expect((await pubblica(1)).rows[0]).toMatchObject({ r: { avvisati: 1 } });
    expect((await pubblica(1)).rows[0]).toMatchObject({ r: { avvisati: 0 } });
    await db.exec(`set test."user"='${id(50)}'`);
    expect(await campo()).toMatchObject({
      r: [{ titolo: "Milano", note: "Porta teli", mezzi: ["Daily"] }],
    });
    await db.exec(`set test."user"='${id(99)}'`);
    await conferma(1, [{ ...riga, persone: [id(21)] }]);
    await db.exec("reset role");
    expect(
      (
        await db.query(
          "select modificata_dopo from public.programmazione_giornate",
        )
      ).rows,
    ).toEqual([{ modificata_dopo: true }]);
    expect(
      (await db.query("select count(*)::int n from public.notifications"))
        .rows[0],
    ).toEqual({ n: 1 });
    await db.exec("set role authenticated");
    expect((await pubblica(2)).rows[0]).toMatchObject({
      r: { tolti: 1, avvisati: 1 },
    });
    await db.exec(`set test."user"='${id(50)}'`);
    expect(await campo()).toEqual({ r: [] });
    await db.exec(`set test."user"='${id(51)}'`);
    expect(await campo()).toMatchObject({
      r: [{ titolo: "Milano", note: "Porta teli" }],
    });
    await db.exec(`set test."user"='${id(52)}'`);
    expect(await campo()).toEqual({ r: [] });
    await db.exec("reset role");
    expect(
      JSON.stringify(
        (await db.query("select * from public.notifications")).rows,
      ),
    ).not.toContain("testo privato");
    expect(
      (await db.query("select count(*)::int n from public.hr_giornate"))
        .rows[0],
    ).toEqual({ n: 0 });
    expect(
      (await db.query("select count(*)::int n from public.notifications"))
        .rows[0],
    ).toEqual({ n: 3 });
  } finally {
    await db.close();
  }
}, 60000);
