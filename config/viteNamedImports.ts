import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { init, parse } from "es-module-lexer";
import MagicString from "magic-string";
import type { Plugin } from "vite";

export type DirectBinding = { module: string; imported: string };
export type DirectBindings = ReadonlyMap<string, ReadonlyMap<string, DirectBinding>>;

/** Deriva i collegamenti dagli export della versione installata, senza inventare nomi di icone. */
export function installedDirectBindings(root: string): DirectBindings {
  const require = createRequire(resolve(root, "package.json"));
  const lucidePackage = require.resolve("lucide-react/package.json");
  const lucideMetadata = JSON.parse(readFileSync(lucidePackage, "utf8")) as { module: string; sideEffects: boolean };
  if (lucideMetadata.sideEffects !== false) throw new Error("lucide-react: ottimizzazione richiede moduli senza effetti collaterali");
  const lucideEntry = resolve(dirname(lucidePackage), lucideMetadata.module);
  const lucide = new Map<string, DirectBinding>();
  const exports = readFileSync(lucideEntry, "utf8");
  for (const match of exports.matchAll(/export\s*\{([^}]+)\}\s*from\s*["']([^"']+)["']/g)) {
    for (const item of match[1].split(",")) {
      const binding = item.trim().match(/^(\w+)\s+as\s+(\w+)$/);
      if (binding) lucide.set(binding[2], { module: resolve(dirname(lucideEntry), match[2]).replaceAll("\\", "/"), imported: binding[1] });
    }
  }
  const datePackage = require.resolve("date-fns/package.json");
  const dateMetadata = JSON.parse(readFileSync(datePackage, "utf8")) as { sideEffects: boolean };
  if (dateMetadata.sideEffects !== false) throw new Error("date-fns: ottimizzazione richiede moduli senza effetti collaterali");
  const dateRoot = dirname(datePackage);
  const locales = new Map<string, DirectBinding>();
  for (const match of readFileSync(resolve(dateRoot, "locale.js"), "utf8").matchAll(/export\s+\*\s+from\s*["']\.\/locale\/([^"']+)\.js["']/g)) {
    const source = readFileSync(resolve(dateRoot, "locale", `${match[1]}.js`), "utf8");
    const name = source.match(/export\s+const\s+(\w+)\s*=/)?.[1];
    if (name) locales.set(name, { module: `date-fns/locale/${match[1]}`, imported: name });
  }
  if (!lucide.size || !locales.size) throw new Error("Export dei pacchetti non riconosciuti: non posso ottimizzare gli import");
  return new Map([["lucide-react", lucide], ["date-fns/locale", locales]]);
}

/** Solo import nominativi statici: namespace, default, dynamic e re-export restano intatti. */
export async function optimizeNamedImports(code: string, id: string, targets: DirectBindings, sourceMap = true) {
  if (!code.includes("lucide-react") && !code.includes("date-fns/locale")) return null;
  await init;
  const [imports] = parse(code, id);
  let edited: MagicString | undefined;
  for (const item of imports) {
    if (item.d !== -1 || !item.n) continue;
    const bindings = targets.get(item.n);
    if (!bindings) continue;
    const statement = code.slice(item.ss, item.se);
    const named = statement.match(/^import\s*\{([\s\S]*)\}\s*from\s*["'][^"']+["']\s*;?$/);
    if (!named) continue;
    const specifiers = named[1].replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, "")
      .split(",").map(s => s.trim()).filter(Boolean)
      .map(s => s.match(/^([\w$]+)(?:\s+as\s+([\w$]+))?$/));
    if (!specifiers.length || specifiers.some(s => !s || !bindings.has(s[1]))) continue;
    const replacements = specifiers.map(s => {
      const original = s![1], local = s![2] ?? original;
      const direct = bindings.get(original)!;
      return direct.imported === "default"
        ? `import ${local} from ${JSON.stringify(direct.module)};`
        : `import { ${direct.imported} as ${local} } from ${JSON.stringify(direct.module)};`;
    });
    edited ??= new MagicString(code);
    edited.overwrite(item.ss, item.se, replacements.join("\n"));
  }
  return edited ? {
    code: edited.toString(),
    // Non costruire milioni di segmenti che la build di produzione non usa.
    // Quando richiesto, il mapping conserva i confini delle parole e le righe.
    map: sourceMap ? edited.generateMap({ hires: "boundary", source: id, includeContent: true }) : null,
  } : null;
}

export function viteNamedImports(root: string): Plugin {
  let targets: DirectBindings;
  let sourceMap = false;
  return {
    name: "direct-named-vendor-imports", apply: "build", enforce: "post",
    configResolved(config) { sourceMap = Boolean(config.build.sourcemap); },
    buildStart() { targets = installedDirectBindings(root); },
    transform(code, id) {
      if (id.startsWith("\0") || !/\.[cm]?[jt]sx?(?:\?|$)/.test(id) || id.includes(".d.ts")) return null;
      return optimizeNamedImports(code, id, targets, sourceMap);
    },
  };
}
