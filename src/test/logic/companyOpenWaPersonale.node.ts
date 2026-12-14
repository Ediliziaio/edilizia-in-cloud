import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  applicaModo,
  benvenuto,
  modoPersona,
} from "../../../supabase/functions/_shared/waPersonale";
import type { ResolvedIdentity } from "../../../supabase/functions/whatsapp-ai-processor/identity";
const a = "11111111-1111-4111-8111-111111111111",
  b = "22222222-2222-4222-8222-222222222222";
const worker = {
  matched: true,
  role_grants: [
    "ddt.write",
    "foto.write",
    "cantieri.read_assigned",
    "preventivi.ai",
    "fatture.assegna",
  ],
} as ResolvedIdentity;
describe("Personale WhatsApp", () => {
  it("lettura non aggiunge permessi e conserva il ruolo originale", () => {
    expect(applicaModo(worker, "lettura").role_grants).toEqual([
      "cantieri.read_assigned",
    ]);
    expect(applicaModo(worker, "ruolo").role_grants).toHaveLength(5);
    expect(applicaModo(worker, "sospeso")).toMatchObject({
      matched: false,
      negata: true,
      role_grants: [],
    });
  });
  it("il profilo alternativo eredita la sospensione dell’operaio", async () => {
    const q = {
      select: () => q,
      eq: () => q,
      data: [{ id: a, is_active: true }],
      in: (_: string, keys: string[]) => ({
        data: keys.includes("e:" + a) ? [{ modo: "sospeso" }] : [],
      }),
    };
    expect(await modoPersona({ from: () => q } as never, b, null, b)).toBe(
      "sospeso",
    );
  });
  it("non suggerisce attività non concesse", () => {
    expect(benvenuto("39123", ["ddt.write"])).toContain("+39123");
    expect(benvenuto("39123", ["ddt.write"])).not.toContain("rapportini");
    expect(benvenuto("39123", [])).not.toContain("DDT");
  });
  it("applica la migrazione, salva il telefono senza account, separa aziende e blocca invii ripetuti", async () => {
    const db = new PGlite();
    try {
      await db.exec(
        `create role anon;create role authenticated;create role service_role;
   create table companies(id uuid primary key);insert into companies values('${a}'),('${b}');
   create table ai_whatsapp_numbers(id uuid primary key);insert into ai_whatsapp_numbers values('${b}');
   create table employees(id uuid,company_id uuid,user_id uuid,first_name text,last_name text,phone text,phone_whatsapp text);
   create table profiles(id uuid,company_id uuid,first_name text,last_name text,phone text);
   create table hr_profili(id uuid,company_id uuid,employee_id uuid,user_id uuid,lavora_in_cantiere boolean);
   create table user_roles(user_id uuid,role text);
   create function e_amministratore_di(uuid) returns boolean language sql as $$select $1='${a}'::uuid$$;
   insert into employees values('${a}','${a}',null,'Mario','Demo',null,null),('${b}','${b}',null,'Altro','Test',null,null);`,
      );
      await db.exec(
        readFileSync(
          "supabase/migrations/20291214151901_whatsapp_personale.sql",
          "utf8",
        ),
      );
      await db.exec(
        `insert into hr_profili values('${a}','${a}','${a}',null,true,'+393330000000')`,
      );
      expect(
        (await db.query(`select * from wa_personale_rubrica('${a}')`)).rows,
      ).toEqual([
        expect.objectContaining({ telefono: "+393330000000", utente: null }),
      ]);
      expect((await db.query("select wa_iniziale from hr_profili")).rows)
        .toEqual([{ wa_iniziale: null }]);
      await expect(
        db.exec(
          `insert into hr_profili values('${b}','${b}','${b}',null,true,'+393330000001')`,
        ),
      ).rejects.toThrow();
      const claim =
        `insert into wa_personale_avvisi(company_id,linea,soggetto,telefono,autore)values('${a}','${b}','e:${a}','393330000000','${a}')`;
      await db.exec(claim);
      await expect(db.exec(claim)).rejects.toThrow();
      await db.exec("set role authenticated");
      await expect(db.query("select * from wa_personale_accessi")).rejects
        .toThrow();
      await expect(db.query(`select * from wa_personale_rubrica('${a}')`))
        .rejects.toThrow();
    } finally {
      await db.close();
    }
  });
});
