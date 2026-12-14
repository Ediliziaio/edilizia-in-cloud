import React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { specialita } from "../src/lib/moduli-vendita/settori";
import { DEMO_COMPANY_2_ID as company } from "../src/lib/constants/demoCompany";
import type { RstTemplatePdf } from "../src/types/ristrutturazione";
import {
  createFullRstTemplate,
  creaModelloPreventivo,
  buildRstModulePreview,
  enrichRistrutturazionePdf,
  RistrutturazionePDF,
} from "./rstOffline";

const out = path.resolve(process.argv[2] || "../simulazioni-settori");
const name = "Demo Azienda 2 S.r.l.";
const report = [];
for (const [i, s] of specialita.entries()) {
  const dir = path.join(out, s.area.id);
  await mkdir(dir, { recursive: true });
  const template = createFullRstTemplate(
    {
      id: "demo",
      company_id: company,
      ragione_sociale: name,
      font_family: "helvetica",
      default_iva_pct: 22,
      validity_text:
        "Simulazione con dati fittizi e prezzi di esempio. Nessun valore contrattuale.",
    } as RstTemplatePdf,
    s.id,
  );
  const data = buildRstModulePreview(company, template, s.id);
  const code = "DEMO-" + String(i + 1).padStart(3, "0");
  const discount = [0, 5, 10][i % 3];
  const net =
    Math.round(
      data.computo.reduce(
        (sum, row) => sum + row.quantita * row.prezzo_unitario,
        0,
      ) *
        (100 - discount),
    ) / 100;
  const total = Math.round(net * 122) / 100;
  Object.assign(data.progetto, {
    id: crypto.randomUUID(),
    code,
    cliente_nome: "Cliente",
    cliente_cognome: "Dimostrativo",
    tipo_intervento: "altro",
    totale: total,
    totale_imponibile: net,
    sconto_pct: discount,
    modello_snapshot: JSON.parse(
      JSON.stringify(
        creaModelloPreventivo("ristrutturazione", company, s.id, template),
      ),
    ),
  });
  const pdf = await enrichRistrutturazionePdf({ ...data, company: { name } });
  const file = path.join(dir, s.id + ".pdf");
  await writeFile(file, await renderToBuffer(<RistrutturazionePDF {...pdf} />));
  const compact = (t: string) => t.toLowerCase().replace(/\s/g, "");
  const text = compact(
    execFileSync("pdftotext", [file, "-"], { encoding: "utf8" }),
  );
  const missing = [
    code,
    name,
    s.title,
    "FIRMADELCLIENTE",
    total.toFixed(2).replace(".", ","),
    ...data.computo.map((r) => r.descrizione),
  ].filter((t) => !text.replace(/\.(?=\d{3})/g, "").includes(compact(t)));
  if (pdf.totali.totale !== total || /undefined|nan€|infinity/.test(text))
    missing.push("totale");
  report.push({ id: s.id, code, discount, net, total, missing });
  console.log(s.id, total, missing);
  await writeFile(
    path.join(out, "verifica.json"),
    JSON.stringify(report, null, 2),
  );
}
if (report.some((r) => r.missing.length)) process.exitCode = 1;
