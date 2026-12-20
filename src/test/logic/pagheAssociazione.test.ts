// @vitest-environment node
import { it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
it("associa solo in archivio, senza doppioni, consegna o scritture", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
 create function public.get_effective_company_id() returns uuid language sql as $$select auth.uid()$$;
 create function public.utente_bloccato() returns boolean language sql as $$select false$$;
 create function public.is_super_admin(uuid) returns boolean language sql as $$select false$$;
 create function public.e_amministratore_di(uuid) returns boolean language sql as $$select true$$;
 create function public.contabilita_puo_scrivere(uuid) returns boolean language sql as $$select true$$;
 create table hr_profili(id uuid,company_id uuid,employee_id uuid,user_id uuid,codice_fiscale text);
 create table employees(id uuid,company_id uuid,user_id uuid);
 create table hr_cedolini(company_id uuid,employee_id uuid,anno int,mese int);
 create table hr_paghe_documenti(id uuid,company_id uuid,tipo text,anno int,mese int,file_path text,codice_fiscale_letto text,per_dipendente boolean,sostituito_da uuid,pubblicato_at date,visto_at date,cedolino_id uuid,employee_id uuid,hr_profilo_id uuid);
 insert into hr_profili values(auth.uid(),auth.uid(),auth.uid(),null,'CF');
 insert into employees values(auth.uid(),auth.uid(),null);
 insert into hr_paghe_documenti values(auth.uid(),auth.uid(),'cedolino',2026,9,auth.uid()::text||'/a.pdf','altro',false);
 `);
    await db.exec(
      readFileSync(
        "supabase/migrations/20291218130000_paghe_associa_archivio.sql",
        "utf8",
      ),
    );
    const link = () =>
      db.exec(
        "select paghe_associa_archivio(auth.uid(),auth.uid(),auth.uid())",
      );
    await expect(
      db.exec(
        "select paghe_associa_archivio(gen_random_uuid(),auth.uid(),auth.uid())",
      ),
    ).rejects.toThrow("Accesso negato");
    await expect(link()).rejects.toThrow("codice fiscale");
    await db.exec(
      "update hr_paghe_documenti set codice_fiscale_letto='CF';insert into hr_cedolini values(auth.uid(),auth.uid(),2026,9)",
    );
    await expect(link()).rejects.toThrow("già una busta");
    await db.exec("delete from hr_cedolini");
    await link();
    await expect(link()).rejects.toThrow("già associato");
    expect(
      (
        await db.query(
          "select count(*)::int n from hr_paghe_documenti where hr_profilo_id=auth.uid() and not per_dipendente and pubblicato_at is null and cedolino_id is null",
        )
      ).rows,
    ).toEqual([{ n: 1 }]);
  } finally {
    await db.close();
  }
}, 30000);
