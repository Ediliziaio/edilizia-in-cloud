import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
it("isola le aziende, controlla ruolo e versione", async () => {
  const db = new PGlite();
  try {
    for (const file of [
      "src/test/fixtures/programmazioneIncarichi.sql",
      "supabase/migrations/20290803100000_programmazione_incarichi_continuativi.sql",
      "src/test/fixtures/programmazioneIncarichiSeed.sql",
      "supabase/migrations/20291213235801_programmazione_operativa.sql",
      "supabase/migrations/20291214115500_programmazione_libera.sql",
    ])
      await db.exec(readFileSync(file, "utf8"));
    const a = "a0000000-0000-4000-a000-000000000001";
    await db.exec(
      "create function public.is_super_admin() returns boolean language sql as $$select current_setting('test.super',true)='true'$$; set role authenticated",
    );
    await expect(
      db.query("select public.programmazione_monitor($1)", [a]),
    ).rejects.toMatchObject({ code: "42501" });
    const read = "select public.programmazione_modalita($1,$2) r";
    expect((await db.query(read, [a, null])).rows[0]).toMatchObject({
      r: { disponibile: true, versione: 0, attiva: false, vista: "lavagna", ai: false },
    });
    await db.exec("begin");
    const first = { versione: 0, attiva: true, vista: "note", origine: "manuale", limite: 100 };
    expect((await db.query(read, [a, first])).rows[0]).toMatchObject({
      r: { disponibile: true, versione: 1, attiva: true, vista: "note", ai: false },
    });
    expect((await db.query(read, [a, null])).rows[0]).toMatchObject({
      r: { origine: "manuale", attiva: true, ai: false },
    });
    await db.exec("rollback");
    await db.exec("set test.super='true'");
    const monitor = await db.query(
      "select public.programmazione_monitor($1,$2) r",
      [a, { disponibile: false, versione: 0, limite: 1 }],
    );
    expect(monitor.rows[0]).toMatchObject({
      r: { disponibile: true, versione: 1 },
    });
    await db.exec("set test.super='false'");
    const cfg = (input: unknown = null, c = a) =>
      db.query<{ r: { attiva: boolean } }>(
        "select public.programmazione_modalita($1,$2) r",
        [c, input],
      );
    expect((await cfg()).rows[0].r.attiva).toBe(false);
    await expect(cfg(null, "b" + a.slice(1))).rejects.toMatchObject({
      code: "42501",
    });
    const setup = {
      attiva: true,
      origine: "manuale",
      nascosti: ["modelli", "storico"],
      vista: "note",
      versione: 1,
    };
    expect((await cfg(setup)).rows[0].r.attiva).toBe(true);
    expect((await cfg()).rows[0].r).toMatchObject({
      nascosti: ["modelli", "storico"],
    });
    await expect(
      cfg({ ...setup, versione: 2, nascosti: ["non_valido"] }),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(cfg(setup)).rejects.toMatchObject({ code: "PT409" });
    const quota = async () =>
      (await db.query("select public.programmazione_quota($1) ok", [a]))
        .rows[0];
    expect(await quota()).toEqual({ ok: true });
    expect(await quota()).toEqual({ ok: false });
    const write = (t: string, v: number) =>
      db.query("select public.programmazione_nota($1,'2026-12-14',$2,$3)", [
        a,
        t,
        v,
      ]);
    await db.query(
      "select public.programmazione_nota($1,'2026-12-15','🏠 Rossi',0)",
      [a],
    );
    const patch = () =>
      db.query(
        "select public.programmazione_delta_nota($1,'2026-12-15',1,2,5,'Verdi') r",
        [a],
      );
    expect((await patch()).rows).toMatchObject([{ r: { versione: 2 } }]);
    await expect(patch()).rejects.toMatchObject({ code: "PT409" });
    expect(
      (
        await db.query(
          "select public.programmazione_nota($1,'2026-12-15')->>'testo' t",
          [a],
        )
      ).rows[0],
    ).toEqual({ t: "🏠 Verdi" });
    await write("Rossi", 0);
    await write("Rossi", 0);
    await expect(write("Bianchi", 0)).rejects.toMatchObject({ code: "PT409" });
    const modelli = async (
      nome: string | null = null,
      elimina: string | null = null,
      azienda = a,
    ) =>
      (
        await db.query<{ r: { id: string; nome: string; versione: number }[] }>(
          "select public.programmazione_modelli($1,$2,'2026-12-14',1,$3) r",
          [azienda, nome, elimina],
        )
      ).rows[0].r;
    const salvati = await modelli("Squadra posa");
    expect(salvati).toMatchObject([{ nome: "Squadra posa", versione: 1 }]);
    await expect(modelli("squadra posa")).rejects.toMatchObject({
      code: "23505",
    });
    await expect(modelli(null, null, "b" + a.slice(1))).rejects.toMatchObject({
      code: "42501",
    });
    await write("Verdi", 1);
    expect(await modelli()).toEqual(salvati);
    // Simulazione della RPC nativa. La scrittura deve conservare il ruolo applicativo.
    await db.exec(`reset role;
      create table public.test_journal(v int);
      create table if not exists public.mezzi(id uuid,company_id uuid,deleted_at timestamptz,stato text);
      alter table public.mezzi add column if not exists stato text;
      create function public.programmazione_verifica_giorni(uuid,jsonb) returns jsonb language sql as $$select '{"problemi":[]}'::jsonb$$;
      grant insert,select on public.test_journal to authenticated;
      create function public.programmazione_salva_giorni(uuid,jsonb,jsonb,uuid) returns jsonb language plpgsql as $$
      declare giorno text:=$2->0->>'giorno'; prossima integer:=($3->>giorno)::integer+1;
      begin
       if current_user<>'authenticated' then raise insufficient_privilege; end if;
       insert into public.test_journal values(prossima);
       return jsonb_build_object('versioni',jsonb_build_object(giorno,prossima));
      end $$;
      set role authenticated;`);
    const conferma = (v: number) =>
      db.query(
        "select public.programmazione_conferma_nota($1,'2026-12-14',$2,3,'[]'::jsonb,true) v",
        [a, v],
      );
    await expect(conferma(1)).rejects.toMatchObject({ code: "PT409" });
    expect((await conferma(2)).rows[0]).toEqual({ v: 4 });
    await expect(conferma(2)).rejects.toMatchObject({ code: "PT409" });
    expect((await db.query("select * from public.test_journal")).rows).toEqual([
      { v: 4 },
    ]);
    expect(
      (
        await db.query(
          "select public.programmazione_nota($1,'2026-12-14')->'conferma' c",
          [a],
        )
      ).rows[0],
    ).toMatchObject({ c: { nota: 2, giornata: 4, comando: true } });

    await expect(
      db.query("select * from private.programmazione_appunti"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      db.query("select public.programmazione_nota($1,'2026-12-14')", [
        "b" + a.slice(1),
      ]),
    ).rejects.toMatchObject({ code: "42501" });
    expect(
      (
        await db.query(
          "select public.programmazione_nota($1,'2026-12-14',null,1)->>'testo' t",
          [a],
        )
      ).rows[0],
    ).toEqual({ t: "Rossi" });
    await db.exec("set test.actor='a0000000-0000-4000-a000-000000000003'");
    expect(
      (
        await db.query(
          "select public.programmazione_nota($1,'2026-12-14')->>'testo' t",
          [a],
        )
      ).rows[0],
    ).toEqual({ t: "" });
    expect(await modelli(null, salvati[0].id)).toEqual([]);
    await expect(modelli("Estraneo")).rejects.toMatchObject({ code: "22023" });
    await db.exec("set test.actor='a0000000-0000-4000-a000-000000000002'");
    expect(await modelli()).toEqual(salvati);
    expect(await modelli(null, salvati[0].id)).toEqual([]);
    await db.exec(
      "set test.actor='a0000000-0000-4000-a000-000000000003'; set test.readonly='true'",
    );
    await expect(modelli()).rejects.toMatchObject({ code: "42501" });
    await expect(write("vietato", 0)).rejects.toMatchObject({ code: "42501" });
    await db.exec("set test.readonly='false'");
    await expect(cfg({ ...setup, versione: 1 })).rejects.toMatchObject({
      code: "42501",
    });
  } finally {
    await db.close();
  }
}, 60000);
