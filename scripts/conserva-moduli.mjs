import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

// Anche un controllo finale fallito può seguire un invio riuscito.
// Escludi PR, fork e pubblicazioni fermate alla sola fase intermedia.
export function precedente(runs, currentId, repository, published = () => false) {
  return runs.find(run => run.head_repository?.full_name === repository &&
    ["push","workflow_dispatch"].includes(run.event) && run.head_branch === "main" &&
    run.id < Number(currentId) && /^[a-f0-9]{40}$/.test(run.head_sha) &&
    (run.conclusion === "success" || (run.conclusion === "failure" && published(run.id))));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repo = process.env.GITHUB_REPOSITORY;
  const api = path => JSON.parse(execFileSync("gh",["api","repos/"+repo+"/actions/"+path],
    {encoding:"utf8",maxBuffer:32*1024*1024}));
  const published = id => api("runs/"+id+"/jobs?per_page=100").jobs.some(job =>
    job.name === "Deploy verified frontend artifact" && job.steps?.some(step =>
      step.name === "Publish prebuilt assets and same-commit Pages Functions" && step.conclusion === "success"));
  // Senza filtro «status»: il 23/12/2026 l'elenco filtrato di GitHub ometteva una corsa riuscita e
  // pubblicata, e il sito non si aggiornava più. L'esito lo controlla già precedente().
  const runs = api("workflows/ci.yml/runs?branch=main&per_page=100").workflow_runs;
  const prev = precedente(runs,process.env.GITHUB_RUN_ID,repo,published);
  if (!prev) throw Error("Build precedente non verificabile. Pubblicazione interrotta.");
  console.log("run="+prev.id+"\nsha="+prev.head_sha);
}
