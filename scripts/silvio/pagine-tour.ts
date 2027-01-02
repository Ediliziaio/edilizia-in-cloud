const esiti = new Map<string, [string, string]>();
import { readFileSync } from "node:fs";
import { areaAssistita } from "@/lib/silvio/controlliPagina";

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
        /(?:const|import) (\w+)[^;]*?(?:import\(|from )["'](@\/pages\/[^"']+)/,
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
export default paths.map((path) => ({ path, mod: esiti.get(path) }));
