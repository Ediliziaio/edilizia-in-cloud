import ts from "typescript";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

// Ogni processo vede il programma intero. Solo la richiesta delle diagnostiche
// semantiche è ripartita. Nessuna baseline e nessuna scrittura di tsbuildinfo.
const [n = "6", part, attesa] = process.argv.slice(2);
const gruppi = Number(n);
if (!Number.isInteger(gruppi) || gruppi < 1 || gruppi > 64) throw Error("Numero di gruppi non valido");
const root = process.cwd();
const config = ts.readConfigFile("tsconfig.app.json",ts.sys.readFile);
const c = ts.parseJsonConfigFileContent(config.config,ts.sys,root);
const host = {getCanonicalFileName:x=>x,getCurrentDirectory:()=>root,getNewLine:()=>"\n"};
if (config.error || c.errors.length) throw Error(ts.formatDiagnostics(config.error?[config.error]:c.errors,host));
if (c.options.noEmit !== true || !c.fileNames.length) throw Error("Configurazione inattesa");
const firma = createHash("sha256").update(JSON.stringify([c.fileNames,c.options])).digest("hex");
if (part === undefined) {
  console.log("TypeScript",ts.version,"file",c.fileNames.length,"gruppi",gruppi);
  for (let i=0;i<gruppi;i++) {
    const r=spawnSync(process.execPath,["--max-old-space-size=9300",fileURLToPath(import.meta.url),n,String(i),firma],{stdio:"inherit"});
    if(r.error || r.signal || ![0,1].includes(r.status)) throw Error("Gruppo incompleto "+(i+1));
    if(r.status) process.exitCode=1;
  }
} else {
  if(firma!==attesa) throw Error("File o configurazione cambiati durante il controllo");
  const i=Number(part);
  const program=ts.createProgram(c.fileNames,c.options);
  const files=program.getSourceFiles().filter(f=>!program.isSourceFileFromExternalLibrary(f));
  const subset=files.slice(Math.floor(files.length*i/gruppi),Math.floor(files.length*(i+1)/gruppi));
  let errors=0;
  function report(diags) {
    if(!diags.length) return;
    console.log(ts.formatDiagnostics(diags,host));
    errors+=diags.length;
  }
  if(!i) {
    report(program.getOptionsDiagnostics());
    report(program.getGlobalDiagnostics());
    report(program.getSyntacticDiagnostics());
  }
  for(const file of subset) report(program.getSemanticDiagnostics(file));
  console.log("Gruppo",i+1,"di",gruppi,"file",subset.length,"su",files.length,"diagnostiche",errors);
  if(errors) process.exitCode=1;
}
