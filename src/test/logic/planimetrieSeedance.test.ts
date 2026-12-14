// @vitest-environment node
import { expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import {
  collegamento,
  richiesta,
} from "../../../supabase/functions/planimetria-video/protocollo";
function frame(n: number) {
  const b = Buffer.from(
    "89504e470d0a1a0a0000000d49484452000002800000016800",
    "hex",
  );
  b[24] = n;
  return "data:image/png;base64," + b.toString("base64");
}
const input = {
  viste: [frame(1), frame(2)],
  conferma: true,
  formato: "16:9",
  movimento: "destra",
};
it("impone consenso e parametri fissi senza trasmettere altri dati", () => {
  const r = richiesta({
    ...input,
    nome: "Riservato",
    duration: 30,
    model: "altro",
  });
  expect(r.model).toBe("bytedance/seedance-2.0");
  expect(r.duration).toBe(5);
  expect(r.frame_images.map((f) => f.frame_type)).toEqual([
    "first_frame",
    "last_frame",
  ]);
  expect(JSON.stringify(r)).not.toContain("Riservato");
  for (const bad of [
    { conferma: false },
    { formato: "9:16" },
    { viste: [frame(1), frame(1)] },
    { viste: ["https://example.com", frame(2)] },
    { movimento: "libero" },
  ])
    expect(() => richiesta({ ...input, ...bad })).toThrow();
});
it("limita le richieste con chiave alle risorse video del provider", () => {
  const base = "https://openrouter.ai/api/v1/videos/";
  expect(collegamento(base + "abc")).toBe(base + "abc");
  for (const url of [
    "https://example.com",
    base + "../other",
    base.replace(".ai/", ".ai.example/"),
    base.replace("https:", "http:"),
  ])
    expect(() => collegamento(url)).toThrow();
});
it("riserva una sola generazione e nega accesso diretto ai client", { timeout: 30000 }, async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create role anon;create role authenticated;create role service_role bypassrls;create table companies(id uuid primary key);insert into companies values(gen_random_uuid());",
    );
    await db.exec(
      readFileSync(
        "supabase/migrations/20261213202549_supporto_programmazione_video.sql",
        "utf8",
      ),
    );
    const insert =
      "insert into planimetria_video_pilota(company_id,autore,pianta,versione) select id,gen_random_uuid(),gen_random_uuid(),1 from companies";
    await db.exec(insert);
    await expect(db.exec(insert)).rejects.toMatchObject({ code: "23505" });
    await db.exec("set role authenticated");
    await expect(
      db.exec("select * from planimetria_video_pilota"),
    ).rejects.toMatchObject({ code: "42501" });
  } finally {
    await db.close();
  }
});

import { fasiTratto, istruzioniVideo } from "@/lib/planimetrie/regiaCasa";
import { promptPilota } from "../../../shared/planimetrie/regiaSeedance";
it("usa la stessa curva in anteprima e nel payload e ignora testo libero", () => {
  const tratto: [number, number][] = [
    [0.3, 0.5],
    [0.5, 0.3],
    [0.7, 0.5],
  ];
  const regia = { taglio: false, fasi: fasiTratto(tratto, "16:9") };
  const r = richiesta({ ...input, regia, prompt: "Riservato" });
  expect(r.prompt).toBe(promptPilota("destra", regia));
  for (const s of [
    r.prompt,
    istruzioniVideo([{ movimento: "destra", tratto }], "16:9"),
  ]) {
    expect(s).toContain("pan right and tilt up");
    expect(s).toContain("pan right and tilt down");
    expect(s).not.toContain("Riservato");
    expect(s).toContain("contact shadows");
  }
});
it("separa le stanze e rifiuta una regia alterata", () => {
  expect(richiesta({ ...input, regia: { taglio: true } }).prompt).toContain(
    "clean cut",
  );
  for (const regia of [
    { taglio: "true" },
    { taglio: false, fasi: [] },
    {
      taglio: false,
      fasi: [
        { x: "constructor", y: "giu" },
        { x: "destra", y: "su" },
      ],
    },
  ]) {
    expect(() => richiesta({ ...input, regia })).toThrow();
  }
});
