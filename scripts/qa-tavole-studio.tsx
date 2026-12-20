import React from "react";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { renderToBuffer } from "@react-pdf/renderer";
import {
  createFullRstTemplate,
  buildRstModulePreview,
  enrichRistrutturazionePdf,
  RistrutturazionePDF,
} from "./rstOffline";
import {
  tavoleStudio,
  urlTavola,
  paginaTavola,
  type TavolaStudio,
} from "../src/lib/moduli-vendita/tavoleStudio";
import { DEMO_COMPANY_2_ID } from "../src/lib/constants/demoCompany";
import type { RstTemplatePdf } from "../src/types/ristrutturazione";
const output = path.resolve(process.argv[2]);
await mkdir(output, { recursive: true });
const name = "Demo Azienda 2 S.r.l.";
const t = createFullRstTemplate(
  {
    company_id: DEMO_COMPANY_2_ID,
    ragione_sociale: name,
    font_family: "helvetica",
    default_iva_pct: 22,
  } as RstTemplatePdf,
  "completa",
);
const ids = Object.keys(tavoleStudio) as TavolaStudio[];
const pagine = await Promise.all(
  ids.map(async (id) => ({
    id,
    ...paginaTavola(
      id,
      "data:image/jpeg;base64," +
        (await readFile("public" + urlTavola(id))).toString("base64"),
    ),
  })),
);
Object.assign(t, { pdf_pagine_libere: pagine });
const data = buildRstModulePreview(DEMO_COMPANY_2_ID, t, "completa");
const pdf = await enrichRistrutturazionePdf({ ...data, company: { name } });
const f = path.join(output, "Prova-tavole.pdf");
await writeFile(f, await renderToBuffer(<RistrutturazionePDF {...pdf} />));
const pp = execFileSync("pdftotext", ["-layout", f, "-"], {
  encoding: "utf8",
}).split("\f");
const selected = pp.flatMap((p, i) =>
  p.includes("Schema di esempio") ? [i + 1] : [],
);
console.log("Tavole", selected);
if (selected.length !== 6) throw Error("Controllare le didascalie");
execFileSync("qpdf", [
  "--empty",
  "--pages",
  f,
  selected.join(","),
  "--",
  path.join(output, "Tavole.pdf"),
]);
