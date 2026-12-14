// Eseguire dopo l'aggiornamento dell'archivio pubblico. Il server non usa fetch esterni.
import { readFileSync, writeFileSync } from "node:fs";
const dati = JSON.parse(readFileSync("public/data/comuni-istat.json","utf8"));
const indice = dati.map(([comune,cap,sigla,provincia,regione]) => [comune,cap,sigla,provincia,regione].join("|")).join("\n");
writeFileSync("supabase/functions/_shared/indiceComuni.ts","// Generato da scripts/indice-comuni-fatture.mjs\nexport const elenco: string = `"+indice+"`;\n");
