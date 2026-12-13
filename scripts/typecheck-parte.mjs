// Stesso progetto e stessi tipi globali in entrambi i processi. Solo la
// diagnostica semantica viene ripartita, per liberare le cache tra i passaggi.
import ts from "typescript";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

const parte = process.argv[2];
if (!["app", "test"].includes(parte)) throw new Error("Parte sconosciuta");
const host = {
  ...ts.sys,
  getNewLine: () => ts.sys.newLine,
  getCanonicalFileName: s => ts.sys.useCaseSensitiveFileNames ? s : s.toLowerCase(),
  onUnRecoverableConfigFileDiagnostic: d => { throw new Error(ts.formatDiagnostics([d], host)); },
};
const percorso = resolve("tsconfig.app.json");
const lettura = ts.readConfigFile(percorso, ts.sys.readFile);
if (lettura.error) throw new Error(ts.formatDiagnostics([lettura.error], host));
const config = ts.getParsedCommandLineOfConfigFile(percorso,
  { noEmit: true, incremental: false }, host);
if (config.errors.length) throw new Error(ts.formatDiagnostics(config.errors, host));
const programma = ts.createProgram({
  rootNames: config.fileNames, options: config.options, projectReferences: config.projectReferences,
});
const files = programma.getSourceFiles();
const elenco = createHash("sha256").update(JSON.stringify(files.map(f => f.fileName))).digest("hex");
const errori = [];
if (parte === "app") {
  errori.push(...programma.getOptionsDiagnostics(), ...programma.getGlobalDiagnostics(),
    ...programma.getSyntacticDiagnostics());
}
let verificati = 0;
for (const file of files) {
  const test = file.fileName.replaceAll("\\", "/").includes("/src/test/");
  if (test !== (parte === "test")) continue;
  verificati++;
  errori.push(...programma.getSemanticDiagnostics(file));
}
if (!verificati) throw new Error("Nessun file per " + parte);
const output = ts.formatDiagnostics(ts.sortAndDeduplicateDiagnostics(errori), host);
if (errori.some(e => !e.file || e.start == null)) throw new Error(output);
process.stdout.write(JSON.stringify({ elenco, totale: files.length, verificati, output }));
