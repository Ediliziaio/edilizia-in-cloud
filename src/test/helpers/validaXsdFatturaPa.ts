/**
 * SdI 1.10, schemi ordinario 1.2.4 e semplificato 1.0.3. La firma W3C è
 * risolta in locale per il collaudo senza rete.
 * Lo schema controlla struttura, ordine dei tag, formati e lunghezze. Non controlla i calcoli
 * (00422/00423: quelli li rifà `controlliCalcoloSdi`) né che un codice sia quello giusto.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CARTELLA = resolve(__dirname, "../fixtures/fatturapa-1.2.2");
const schemi = {
  ordinaria: "schema_vfpr12_v1-2-4_24112026.xsd",
  semplificata: "schema_vfsm10_v1-0-3_24112026.xsd",
};
type Formato = keyof typeof schemi;
const cache = new Map<Formato, string>();

function schema(formato: Formato): string {
  const schemaLocale = cache.get(formato);
  if (schemaLocale) return schemaLocale;
  const dir = mkdtempSync(join(tmpdir(), "xsd-fatturapa-"));
  copyFileSync(join(CARTELLA, "xmldsig-core-schema.xsd"), join(dir, "xmldsig-core-schema.xsd"));
  const originale = readFileSync(resolve(__dirname, "../fixtures/fatturapa-1.10", schemi[formato]), "utf8");
  const locale = originale.replace(
    'schemaLocation="http://www.w3.org/TR/2002/REC-xmldsig-core-20020212/xmldsig-core-schema.xsd"',
    'schemaLocation="xmldsig-core-schema.xsd"',
  );
  if (locale === originale) throw new Error("Schema FatturaPA: import della firma non trovato");
  writeFileSync(join(dir, "fatturapa.xsd"), locale);
  const file = join(dir, "fatturapa.xsd");
  cache.set(formato, file);
  return file;
}

/** Errori dello schema (vuoto = valido). Lancia se xmllint non c'è: la prova non si salta in silenzio. */
export function erroriXsd(xml: string, formato: Formato = "ordinaria"): string[] {
  const dir = mkdtempSync(join(tmpdir(), "xml-fatturapa-"));
  const file = join(dir, "fattura.xml");
  writeFileSync(file, xml);
  try {
    execFileSync("xmllint", ["--noout", "--nonet", "--schema", schema(formato), file], { stdio: "pipe" });
    return [];
  } catch (e) {
    const err = e as { code?: string; stderr?: Buffer };
    if (err.code === "ENOENT") throw new Error("xmllint non trovato: installa libxml2-utils (serve per validare l'XML contro lo schema)");
    return String(err.stderr ?? "").split("\n").map((r) => r.replace(file, "fattura.xml").trim())
      .filter((r) => r && !/fails to validate$/.test(r));
  }
}
