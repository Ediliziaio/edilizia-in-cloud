// Esporta il contenuto di una pagina legale React come sorgente del PDF, senza
// duplicare il testo legale. La pagina si passa come argomento:
//
//   node scripts/privacy-html.mjs PrivacyPolicy
//   node scripts/privacy-html.mjs TerminiServizio
//
// Scrive tmp/pdfs/<pagina>.html, che scripts/privacy-pdf.py trasforma in PDF.
// Prima era fissa su PrivacyPolicy: gli altri cinque PDF legali in public/legal/
// non si rigeneravano, e restavano indietro rispetto alla pagina.
import fs from "node:fs";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const PAGINE = {
  PrivacyPolicy: "Privacy Policy",
  TerminiServizio: "Termini e Condizioni del Servizio",
  CookiePolicy: "Cookie Policy",
  DPA: "Accordo sul trattamento dei dati (DPA)",
  AvvisoLegale: "Avviso legale",
  CondizioniUtilizzoSito: "Condizioni di utilizzo del sito",
};
const pagina = process.argv[2] ?? "PrivacyPolicy";
if (!(pagina in PAGINE)) {
  console.error(`Pagina non riconosciuta: ${pagina}. Attese: ${Object.keys(PAGINE).join(", ")}`);
  process.exit(1);
}
const source = fs.readFileSync(`src/pages/${pagina}.tsx`, "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText;
const exports = {};
const sandbox = { exports, React, require(name) {
  if (name !== "@/components/legal/LegalLayout") throw new Error(`Import inatteso: ${name}`);
  return { __esModule: true, default: (props) => React.createElement("article", null,
    React.createElement("h1", null, `Edilizia in Cloud — ${PAGINE[pagina]}`), props.children) };
} };
vm.runInNewContext(js, sandbox, { filename: `${pagina}.js` });
fs.mkdirSync("tmp/pdfs", { recursive: true });
fs.writeFileSync(`tmp/pdfs/${pagina}.html`, `<!doctype html><html lang="it"><meta charset="utf-8"><body>${renderToStaticMarkup(React.createElement(exports.default))}</body></html>`);
