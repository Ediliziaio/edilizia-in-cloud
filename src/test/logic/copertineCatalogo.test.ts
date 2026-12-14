// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { FULL_MODULE_COVERS } from "@/lib/moduli-vendita/fullModuleCatalog";
import { SALES_AREAS } from "@/lib/moduli-vendita/areas";
import { specialita } from "@/lib/moduli-vendita/settori";
import { createFullRstTemplate } from "@/lib/moduli-vendita/fullRstModules";
import { createFullFvTemplate } from "@/lib/moduli-vendita/fullFvModules";
import type { RstTemplatePdf } from "@/types/ristrutturazione";

it("ogni intervento ha una copertina distinta anche per contenuto", () => {
  const keys = SALES_AREAS.flatMap(area => area.interventions.map(m => area.id + "/" + m.id));
  const hashes = keys.map(key => createHash("sha256").update(readFileSync("public" + FULL_MODULE_COVERS[key])).digest("hex"));
  expect(keys.length).toBe(262);
  expect(new Set(hashes).size).toBe(keys.length);
});

it("le copertine dei settori e delle due formule aziendali corrispondono al catalogo", () => {
  for (const s of specialita) {
    const t = createFullRstTemplate({ company_id: "demo" } as RstTemplatePdf, s.id);
    expect(t.cover_image_url).toBe(FULL_MODULE_COVERS[s.area.id + "/" + s.id]);
    expect(t.pdf_cover_image_url).toBe(t.cover_image_url);
    const file = s.cover.startsWith("/pdf-stock/settori/") ? "area-" + s.area.id : s.area.id + "-" + s.id;
    expect(readFileSync("public/quote-picker/" + file + ".webp").toString("ascii",8,12)).toBe("WEBP");
  }
  for (const id of ["aziendale","aziendale-noleggio"] as const) {
    expect(createFullFvTemplate({}, "demo", id).pdf_cover_image_url).toBe(FULL_MODULE_COVERS["fotovoltaico/" + id]);
  }
});
