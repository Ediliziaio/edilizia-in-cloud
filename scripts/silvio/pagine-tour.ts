const esiti = new Map<string, [string, string]>();
import { readFileSync } from "node:fs";
import { areaAssistita } from "@/lib/silvio/controlliPagina";

import { gareRoot, gareSections } from "@/modules/gare-appalti/navigation";
import ts from "typescript";

function rotte() {
  const paths = new Set<string>();
  for (const [file, base] of Object.entries({
    "routes/companyRoutes": "/azienda",
    "routes/adminRoutes": "/admin",
    "routes/campoRoutes": "/campo",
    "routes/tecnicoRoutes": "/tecnico",
    "routes/portalRoutes": "",
    App: "",
  })) {
    const nome = "src/" + file + ".tsx";
    const source = ts.createSourceFile(
      nome,
      readFileSync(nome, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const map = new Map<string, [string, string]>();
    for (const n of source.statements) {
      const testo = n.getText(source);
      const m = testo.match(
        /(?:const|import) (\w+)[^;]*?(?:import\(|from )["'](@\/(?:pages\/|modules\/servizi\/|features\/serramenti-listini|components\/programmazione\/)[^"']*)/,
      );
      if (m)
        map.set(m[1], [
          m[2],
          testo.match(/default:\s*\w+\.(\w+)/)?.[1] || "default",
        ]);
    }
    function scan(n: ts.Node, parent: string) {
      let path = parent;
      const tag = ts.isJsxElement(n)
        ? n.openingElement
        : ts.isJsxSelfClosingElement(n)
          ? n
          : undefined;
      if (tag?.tagName.getText(source) === "Route") {
        const attr = tag.attributes.properties.find(
          (a) => ts.isJsxAttribute(a) && a.name.getText(source) === "path",
        );
        if (
          attr &&
          ts.isJsxAttribute(attr) &&
          attr.initializer &&
          ts.isStringLiteral(attr.initializer)
        ) {
          const value = attr.initializer.text;
          if (value)
            path = (
              value.startsWith("/") ? value : parent + "/" + value
            ).replace(/\/\*$/, "");
        }
        if (areaAssistita(path)) {
          paths.add(path);
          const attr = tag.attributes.properties.find(
            (a) => a.name?.getText(source) === "element",
          );
          for (const m of (attr?.getText(source) || "").matchAll(
            /<(\w+)(?:\s|\/|>)/g,
          ))
            if (map.has(m[1])) esiti.set(path, map.get(m[1])!);
        }
      }
      ts.forEachChild(n, (c) => scan(c, path));
    }
    scan(source, base);
  }
  return [...paths].sort();
}

const paths = rotte();
esiti.set("/admin", ["@/pages/admin/AdminDashboard", "default"]);

esiti.delete("/azienda/impostazioni/crediti");
esiti.set("/azienda/attivita", ["@/pages/azienda/AttivitaStaff", "default"]);
esiti.set("/azienda/centralino", ["@/pages/azienda/Centralino", "default"]);
esiti.set("/campo", ["@/pages/campo/CampoHome", "default"]);

// I router locali devono essere montati alla radice del modulo.
const genitori = new Map<string, string>();
function aggiungi(base: string, parte: string, redirect = false) {
  if (!parte || parte === "*") return;
  const path = base + "/" + parte;
  paths.push(path);
  const mod = esiti.get(base);
  if (!mod) throw new Error("Modulo mancante " + base);
  if (!redirect) {
    genitori.set(path, base);
    esiti.set(path, mod);
  }
}
for (const base of [
  gareRoot,
  "/admin/marketing/agenti-ai",
  "/admin/marketing/whatsapp",
]) {
  const file = esiti.get(base)![0].replace(/^@/, "src") + ".tsx";
  for (const [, parte, elemento] of readFileSync(file, "utf8").matchAll(
    /<Route\s+path="([^"]+)"\s+element=\{<(\w+)/g,
  ))
    aggiungi(
      base,
      parte,
      elemento === "LegacyGareSection" || elemento === "Navigate",
    );
}
for (const sezione of gareSections) aggiungi(gareRoot, sezione.path);
const tab = readFileSync(
  "src/pages/azienda/ControlloGestione.tsx",
  "utf8",
).match(/const TAB_TO_URL[^=]*=\s*\{([^}]+)\}/);
if (!tab) throw new Error("Elenco schede di controllo di gestione assente");
for (const [, parte] of tab[1].matchAll(/:\s*"([^"]+)"/g))
  aggiungi("/azienda/controllo-gestione", parte);
export default [...new Set(paths)]
  .sort()
  .map((path) => ({ path, mod: esiti.get(path), base: genitori.get(path) }));
