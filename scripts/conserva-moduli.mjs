import { copyFileSync, readdirSync, lstatSync, constants } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

// Solo l'ultima build di main effettivamente pubblicata. L'artifact originale
// è salvato prima del deploy, quindi le copie non si accumulano fra rilasci.
export function conservaModuli(previous, current, maxFiles = 20000) {
  const dir = "assets-cb3";
  const old = join(previous, dir), dest = join(current, dir);
  if (!lstatSync(old).isDirectory() || !lstatSync(dest).isDirectory()) throw Error("Cartella moduli non valida");
  const existing = new Set(readdirSync(dest));
  const files = readdirSync(old, { withFileTypes: true }).filter(f =>
    f.isFile() && !existing.has(f.name) && /^.+-[a-zA-Z0-9_-]{8,}\.(?:js|css|mjs|wasm)$/.test(f.name)
  );
  const total = readdirSync(current, {recursive:true,withFileTypes:true}).filter(f => f.isFile()).length;
  if (total + files.length > maxFiles) throw Error("Superato il budget dei file di Pages");
  for (const f of files) copyFileSync(join(old,f.name),join(dest,f.name),constants.COPYFILE_EXCL);
  return files.length;
}

export function precedente(runs, currentId, repository) {
  return runs.find(run => run.head_repository?.full_name === repository && run.event === "push" &&
    run.head_branch === "main" && run.conclusion === "success" && run.id < Number(currentId) &&
    /^[a-f0-9]{40}$/.test(run.head_sha));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === "trova") {
    const repo = process.env.GITHUB_REPOSITORY;
    const runs = JSON.parse(execFileSync("gh",["api",
      "repos/"+repo+"/actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=10"
    ],{encoding:"utf8",maxBuffer:10*1024*1024})).workflow_runs;
    const prev = precedente(runs, process.env.GITHUB_RUN_ID, repo);
    if (prev) console.log("run="+prev.id+"\nsha="+prev.head_sha);
  } else {
    console.log("Moduli precedenti mantenuti:", conservaModuli(process.argv[2], "dist"));
  }
}
