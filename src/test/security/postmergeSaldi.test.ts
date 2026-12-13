import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";

it(
  "due saldi, uno rifiutato: solo la fattura riuscita viene riaperta. Nessuna riapertura generica o fuori azienda",
  async () => {
    const db = new PGlite();
    const id = (n: number) =>
      "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
    try {
      await db.exec(`
 create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql as $$select '${
        id(1)
      }'::uuid$$;
 create function user_can_access_company(uuid) returns boolean language sql as $$select $1='${
        id(1)
      }'::uuid$$;
 create function puo_gestire_scadenze(uuid) returns boolean language sql as $$select true$$;
 create table prova(id uuid primary key, riaperta boolean default false);
 insert into prova(id) values ('${id(2)}'),('${id(3)}');
 create function pagamenti_segnati_da_sistemare(uuid) returns table(fattura_id uuid,costo_id uuid,rata_id uuid,residuo numeric)
 language sql as $$select id,id,id,20::numeric from public.prova where not riaperta$$;
 create function riapri_pagamenti_segnati(uuid,uuid[],uuid[]) returns integer language plpgsql as $$
 begin update public.prova set riaperta=true where id=any($3); return 1;end $$;
 create function registra_saldo_fattura_ricevuta_con_conto(uuid,uuid,date,text,uuid,uuid) returns jsonb language sql
 as $$ select case when $1='${
        id(2)
      }'::uuid then jsonb_build_object('annullamento',$2) else null end $$;`);
      const patch = await readFile(
        "supabase/migrations/20291213203000_pagamenti_segnati_atomici.sql",
        "utf8",
      );
      await db.exec(patch);
      await db.exec(patch);
      const docs = [2, 3].map((n) => ({
        id: id(n),
        giorno: "2025-01-01",
        richiesta: id(n + 10),
        righe: [{ costo: id(n), rata: id(n), residuo: 20 }],
      }));
      const registra = async (azienda: string, dati: unknown) =>
        (await db.query<{ esito: unknown }>(
          "select registra_pagamenti_segnati($1,$2,'bonifico') esito",
          [azienda, JSON.stringify(dati)],
        )).rows[0].esito;
      await expect(registra(id(9), docs)).rejects.toThrow();
      await expect(registra(id(1), [])).rejects.toThrow();
      expect(await registra(id(1), [{ ...docs[0], righe: [] }])).toEqual([{
        id: id(2),
        ok: false,
      }]);
      expect(await registra(id(1), [{ ...docs[0], giorno: "2999-01-01" }]))
        .toEqual([{ id: id(2), ok: false }]);
      expect(await registra(id(1), docs)).toEqual([{ id: id(2), ok: true }, {
        id: id(3),
        ok: false,
      }]);
      expect((await db.query("select id from public.prova where riaperta")).rows)
        .toEqual([{ id: id(2) }]);
      expect(await registra(id(1), docs)).toEqual([{ id: id(2), ok: false }, {
        id: id(3),
        ok: false,
      }]);
    } finally {
      await db.close();
    }
  },
  60000,
);
