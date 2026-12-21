// Stesso Program e stesse dichiarazioni globali in ogni processo. Si divide
// solo il lavoro semantico, così il GC può liberare anche la cache dei tipi.
// Non usiamo due tsconfig con include diversi: altererebbero le augmentation.
import ts from "typescript";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

const parte = Number(process.argv[2]);
const parti = Number(process.argv[3] ?? 2);
if (!Number.isInteger(parti) || parti < 1 || !Number.isInteger(parte) || parte < 0 || parte >= parti)
  throw Error("Partizione non valida");
const host = {
  ...ts.sys,
  getNewLine: () => ts.sys.newLine,
  getCanonicalFileName: ts.sys.useCaseSensitiveFileNames
    ? (x) => x
    : (x) => x.toLowerCase(),
  onUnRecoverableConfigFileDiagnostic: (d) => {
    throw Error(ts.formatDiagnostics([d], host));
  },
};
const config = ts.getParsedCommandLineOfConfigFile(
  resolve("tsconfig.app.json"),
  { noEmit: true, incremental: false },
  host,
);
if (!config?.fileNames.length || config.errors.length)
  throw Error(
    config
      ? ts.formatDiagnostics(config.errors, host)
      : "Configurazione mancante",
  );
const program = ts.createProgram({
  rootNames: config.fileNames,
  options: config.options,
  projectReferences: config.projectReferences,
});
const files = program.getSourceFiles();
const hash = createHash("sha256");
for (const file of files)
  hash.update(file.fileName).update("\0").update(file.text).update("\0");
const firma = hash.digest("hex");
const diagnostics =
  parte === 0
    ? [
        ...program.getConfigFileParsingDiagnostics(),
        ...program.getOptionsDiagnostics(),
        ...program.getSyntacticDiagnostics(),
        ...program.getGlobalDiagnostics(),
      ]
    : [];
// I .d.ts di libreria rimangono nel Program e sono soggetti allo stesso skipLibCheck di tsc.
const codice = files.filter((f) => !f.isDeclarationFile);
if (!codice.length) throw Error("Nessun sorgente da controllare");
// Intervalli contigui per tenere insieme i moduli vicini. Le dichiarazioni
// sono visibili ovunque e vengono diagnosticate una sola volta.
const selezione = new Set(codice.slice(
  Math.ceil(parte * codice.length / parti),
  Math.ceil((parte + 1) * codice.length / parti),
));
let verificati = 0;
for (const file of files) {
  if (file.isDeclarationFile ? parte !== 0 : !selezione.has(file)) continue;
  diagnostics.push(...program.getSemanticDiagnostics(file));
  if (config.options.declaration || config.options.composite)
    diagnostics.push(...program.getDeclarationDiagnostics(file));
  verificati++;
}
const testo = ts.formatDiagnostics(
  ts.sortAndDeduplicateDiagnostics(diagnostics),
  host,
);
process.stdout.write(
  JSON.stringify({ firma, totale: files.length, verificati, testo, parte, parti, piccoKiB: process.resourceUsage().maxRSS }),
);
