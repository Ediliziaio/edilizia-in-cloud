import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Un documento per riga. I tentativi sono già aggregati dal registro di costo.
// Nessun identificativo o testo della fattura viene riportato nelle metriche.
export function valuta(documenti) {
  if (!Array.isArray(documenti) || !documenti.length) throw Error("Campione vuoto");
  const gruppi = new Map(), visti = new Set();
  const etichetta = v => v === null || (typeof v === "string" && v.trim().length > 0);
  for (const [i,d] of documenti.entries()) {
    if (!d || typeof d.id !== "string" || !d.id.trim() || visti.has(d.id) ||
        !["XML","PDF","scansione","nota","SAL"].includes(d.gruppo) ||
        !etichetta(d.attesa) || !etichetta(d.proposta) ||
        ![d.costoMicroEuro,d.retry,d.secondiRevisione].every(n=>Number.isSafeInteger(n) && n>=0) ||
        ![d.cache,d.accettata,d.sovrascrittura].every(v=>typeof v==="boolean") ||
        (d.accettata && d.proposta===null)) throw Error("Riga non valida o ripetuta " + (i+1));
    visti.add(d.id);
    for(const gruppo of ["complessivo",d.gruppo]) {
      const g = gruppi.get(gruppo) ?? {documenti:0,astensioni:0,corrette:0,falseProposte:0,
        accettate:0,erroriAccettati:0,cache:0,retry:0,costoMicroEuro:0,secondiRevisione:0,sovrascritture:0};
      g.documenti++;
      if (d.proposta===null) g.astensioni++;
      else if(d.proposta===d.attesa) g.corrette++;
      else g.falseProposte++;
      if (d.accettata) {
        g.accettate++;
        if(d.proposta!==d.attesa) g.erroriAccettati++;
      }
      if(d.cache) g.cache++;
      if(d.sovrascrittura) g.sovrascritture++;
      for(const k of ["costoMicroEuro","retry","secondiRevisione"]) {
        g[k]+=d[k];
        if(!Number.isSafeInteger(g[k])) throw Error("Totale fuori intervallo");
      }
      gruppi.set(gruppo,g);
    }
  }
  return Object.fromEntries([...gruppi].map(([nome,g])=>{
    const proposte = g.documenti - g.astensioni;
    return [nome,{...g,precisione:proposte ? g.corrette/proposte : null,
      tassoAstensione:g.astensioni/g.documenti,
      euroPerAccettata:g.accettate ? g.costoMicroEuro/1e6/g.accettate : null}];
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const report=valuta(JSON.parse(readFileSync(0,"utf8")));
    console.log(JSON.stringify(report,null,2));
    if(report.complessivo.sovrascritture || report.complessivo.erroriAccettati) process.exitCode=2;
  } catch {
    console.error("Campione da controllare. Nessun dato pubblicato.");
    process.exitCode=1;
  }
}
