// @vitest-environment node
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { daFotografia } from "../../../supabase/functions/planimetria-video/protocollo";
import { promptCinema } from "../../../shared/planimetrie/regiaSeedance";
it("vincola materiali, esposizione, traiettoria e fedeltà della stanza", () => {
  const testo = promptCinema("destra", { taglio: false });
  for (const parola of ["pan right", "preserve", "furniture", "No cuts", "shading", "reflections", "Silent"])
    expect(testo.toLowerCase()).toContain(parola.toLowerCase());
});
it(
  "prenotazione atomica, una prova per modello, rimborso idempotente e saldo insufficiente",
  { timeout: 90000 },
  async () => {
    const db = new PGlite();
    try {
      await db.exec(`create role service_role;create role anon;create role authenticated;
 create table companies(id uuid primary key);insert into companies values(gen_random_uuid());
 create table planimetrie(id uuid primary key,company_id uuid,versione_corrente integer,deleted_at timestamptz,stato text);
 insert into planimetrie select gen_random_uuid(),id,7,null,'bozza' from companies;
 create table render_credits(company_id uuid,balance integer,unlimited boolean);insert into render_credits select id,5,false from companies;
 create function deduct_render_credit_v3(uuid,uuid,uuid,jsonb) returns json language sql as $$update public.render_credits set balance=balance-1 returning json_build_object('status','ok','ledger_id',gen_random_uuid())$$;
 create function refund_render_credit_all(uuid,uuid,jsonb) returns void language sql as $$update public.render_credits set balance=balance+3$$;`);
      await db.exec(readFileSync("supabase/migrations/20300207090000_planimetria_clip_cinema.sql", "utf8"));
      await db.exec(readFileSync("supabase/migrations/20300208131500_cinema_da_fotografia.sql", "utf8"));
      await db.exec(readFileSync("supabase/migrations/20300208143000_regia_tour_demo.sql", "utf8"));
      const prenota = (modello: string, n: number) =>
        db.query(
          `select prenota_clip_cinema(company_id,gen_random_uuid(),id,7,'${modello}',${n},gen_random_uuid()) from planimetrie`,
        );
      const saldo = async () => (await db.query("select balance from render_credits")).rows;
      await prenota("seedance-2.6", 0);
      await expect(prenota("seedance-2.6", 0)).rejects.toThrow();
      await prenota("seedance-2.6-flash", 0);
      await prenota("seedance-2.6-foto", 0);
      await expect(prenota("seedance-2.6-foto", 0)).rejects.toThrow();
      await db.exec("update planimetria_clip_cinema set stato='completato'");
      await expect(prenota("seedance-2.6", 0)).rejects.toThrow();
      await prenota("seedance-2.6", 3);
      await expect(prenota("seedance-2.6-flash", 3)).rejects.toThrow();
      expect(await saldo()).toEqual([{ balance: 2 }]);
      for (let i = 0; i < 2; i++)
        await db.exec("select annulla_clip_cinema(id) from planimetria_clip_cinema where crediti>0");
      expect(await saldo()).toEqual([{ balance: 5 }]);
      await expect(prenota("seedance-2.6-l1", 0)).rejects.toThrow();
      await db.exec(
        "insert into companies values('d2000000-0000-4000-a000-000000000002');insert into planimetrie values('569bf876-4c71-44d1-bc69-e4a6db283159','d2000000-0000-4000-a000-000000000002',7,null,'bozza')",
      );
      for (const locale of ["l1", "l2", "l3"]) {
        const q =
          "select prenota_clip_cinema(company_id,gen_random_uuid(),id,7,'seedance-2.6-" +
          locale +
          "',0,gen_random_uuid()) from planimetrie where id='569bf876-4c71-44d1-bc69-e4a6db283159'";
        await db.query(q);
        await db.exec("update planimetria_clip_cinema set stato='completato'");
        await expect(db.query(q)).rejects.toThrow();
      }
      await db.exec("set role authenticated");
      await expect(db.exec("select * from planimetria_clip_cinema")).rejects.toThrow();
    } finally {
      await db.close();
    }
  },
);
it("anima solo la fotografia confermata e rifiuta prove diverse da quella autorizzata", async () => {
  const b = Buffer.alloc(32);
  b.write("89504e470d0a1a0a", "hex");
  b.writeUInt32BE(720, 16);
  b.writeUInt32BE(1280, 20);
  const input = { foto: "data:image/png;base64," + b.toString("base64"), formato: "9:16", conferma: true };
  const r = await daFotografia(input, false);
  expect(r).toMatchObject({
    model: "bytedance/seedance-2.6",
    duration: 5,
    resolution: "1080p",
    generate_audio: false,
    frame_images: [{ frame_type: "first_frame", image_url: { url: input.foto } }],
  });
  await expect(daFotografia(input, true)).rejects.toThrow();
  await expect(daFotografia({ ...input, conferma: false }, false)).rejects.toThrow();
  await expect(daFotografia({ ...input, formato: "16:9" }, false)).rejects.toThrow();
});
