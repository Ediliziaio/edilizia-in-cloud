/** node scripts/qa-sport.mjs <directory> — requires Bun and Poppler. */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { resolveEdileSectionPage } from "../src/components/preventivi/pdf/sectionDestinations.ts";
import { sports, sportPhoto } from "../src/lib/moduli-vendita/sportCatalog.ts";

const output = path.resolve(process.argv[2] || "../sport-qa");
mkdirSync(output, {recursive:true});
const matrix = execFileSync("bun", ["-e", `
  import {sports} from "./src/lib/moduli-vendita/sportCatalog";
  import {sportPhotos} from "./src/lib/moduli-vendita/sportEditorial";
  console.log(JSON.stringify(sports.map(s => ({id:s.id, name:s.name, ...sportPhotos(s)}))));
`], {encoding:"utf8"});
writeFileSync(path.join(output,"Matrice.json"), JSON.stringify({area:sportPhoto(19), models:JSON.parse(matrix)},null,2));
const evidence = [];
for (const {id} of sports) {
  for (const variant of ["base","snapshot"]) {
    const dir = path.join(output, variant === "base" ? "PDF" : "Prove");
    execFileSync("bun", ["scripts/qa-full-ristrutturazioni.tsx",dir,id,"--"+variant],{stdio:"inherit"});
    const filename = path.join(dir,`ristrutturazioni-${id}-${variant}.pdf`);
    const body = execFileSync("pdftotext",[filename,"-"],{encoding:"utf8"});
    if (/immobile|appartamento|bagno|cucina|abitazione|ristrutturazione|ambienti|margine/i.test(body)) throw Error(filename);
    const task = getDocument({data:new Uint8Array(readFileSync(filename)),verbosity:0});
    try {
      const doc = await task.promise;
      const page = await resolveEdileSectionPage(doc,"page_percorso");
      const diary = await resolveEdileSectionPage(doc,"page_diario");
      const pages = body.trim().split("\f");
      if (pages.length !== doc.numPages || pages.some((text,i) => i && !text.includes(`Pag. ${i+1} / ${doc.numPages}`))) throw Error("Numerazione " + filename);
      if (!page || !pages[page-1].replace(/\s/g,"").includes("Analisiesopralluogo") ||
        Boolean(diary) !== (variant === "base")) throw Error("Navigazione " + filename);
      evidence.push({id,variant,pages:doc.numPages,page,diary});
    } finally { await task.destroy(); }
  }
}
writeFileSync(path.join(output,"Navigazione.json"),JSON.stringify(evidence,null,2));
