// @vitest-environment node
import { expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import {
  campaignAttachments,
  checkFiles,
  fileDigest,
  filePath,
  readFiles,
} from "../../../supabase/functions/_shared/campaignAttachments";
const a = "11111111-1111-1111-1111-111111111111";
const b = "22222222-2222-2222-2222-222222222222";
const blob = new Blob(["%PDF-1.7"]);
const file = {
  name: "offerta.pdf",
  size: blob.size,
  digest: await fileDigest(await blob.arrayBuffer()),
};
it("costruisce il percorso solo dall'azienda e dall'impronta", async () => {
  expect(filePath(a, file)).not.toBe(filePath(b, file));
  const files = await campaignAttachments(a, [{
    ...file,
    path: filePath(b, file),
  }], async (key) => {
    expect(key).toBe(filePath(a, file));
    return blob;
  });
  expect(files).toEqual([{
    filename: file.name,
    content: btoa("%PDF-1.7"),
    type: "application/pdf",
  }]);
});
it("blocca file mancanti o sostituiti anche a parità di lunghezza", async () => {
  for (const data of [null, new Blob(["%PDF-1.6"]), new Blob(["x"])]) {
    await expect(campaignAttachments(a, [file], async () => data)).rejects
      .toThrow();
  }
});
it("blocca nomi errati, duplicati e dimensioni oltre soglia", () => {
  for (const name of ["a.exe", "../a.pdf", "a\n.pdf"]) {
    expect(() => checkFiles([{ ...file, name }])).toThrow();
  }
  expect(() => checkFiles([file, file])).toThrow();
  expect(() => checkFiles([{ ...file, size: 5242881 }])).toThrow();
  expect(() => readFiles([{ ...file, digest: "../" }])).toThrow();
  expect(readFiles([])).toEqual([]);
});
it(
  "migra senza perdere righe, mantiene i file del reinvio e rifiuta riferimenti ad altre aziende",
  async () => {
    const db = new PGlite();
    try {
      await db.exec(
        "create table email_campaigns(id int primary key, company_id text, reinvio_di int);insert into email_campaigns values(1,'A',null)",
      );
      const sql = readFileSync(
        "supabase/migrations/20291214073000_email_campaign_files.sql",
        "utf8",
      );
      await db.exec(sql);
      await db.exec(sql);
      expect(
        (await db.query("select attachment_manifest from email_campaigns"))
          .rows,
      ).toEqual([{ attachment_manifest: [] }]);
      await db.query(
        "update email_campaigns set attachment_manifest=$1::jsonb",
        [JSON.stringify([file])],
      );
      await db.exec(
        "insert into email_campaigns(id,company_id,reinvio_di) values(2,'A',1)",
      );
      expect(
        (await db.query(
          "select attachment_manifest from email_campaigns where id=2",
        )).rows,
      ).toEqual([{ attachment_manifest: [file] }]);
      await expect(
        db.exec(
          "insert into email_campaigns(id,company_id,reinvio_di) values(3,'B',1)",
        ),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  },
  30000,
);
import { stillEligible } from "../../../supabase/functions/send-email-campaign/policy";
import { getSuppressedEmailMap } from "../../../supabase/functions/_shared/emailSuppression";
it("ricontrolla revoca, contatto scomparso e cambio indirizzo", () => {
  const group = ["ok", "removed", "changed", "blocked"].map((id) => ({
    id,
    email: id + "@example.test",
  }));
  const fresh = [
    group[0],
    { id: "changed", email: "new@example.test" },
    group[3],
  ];
  expect(stillEligible(group, fresh, new Map([[group[3].email, true]])))
    .toEqual([group[0]]);
});
it("se fallisce la seconda pagina delle esclusioni non restituisce risultati parziali", async () => {
  let calls = 0;
  const client = {
    from: () => ({
      select: () => ({
        in: () => ({
          or: () =>
            ++calls === 1
              ? { data: [] as unknown[], error: null as null }
              : { error: { message: "offline" } },
        }),
      }),
    }),
  };
  await expect(
    getSuppressedEmailMap(
      client as never,
      Array.from({ length: 401 }, (_, i) => i + "@example.test"),
      a,
      "marketing",
      true,
    ),
  ).rejects.toThrow();
  expect(calls).toBe(2);
});
