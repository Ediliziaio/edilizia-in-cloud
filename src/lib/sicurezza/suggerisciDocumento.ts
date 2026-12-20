// Prototipi per classificazione locale per similarità. Un documento misto richiede scelta manuale.
const esempi = {
  durc: ["durc on line", "documento unico regolarità contributiva", "scadenza validità inps inail"],
  visura_camerale: ["visura ordinaria società", "visura camerale", "camera commercio registro imprese"],
  attestazione_soa: ["attestazione soa","attestazione qualificazione esecuzione lavori pubblici"],
  dvr: ["documento valutazione rischi","dvr aziendale"],
  pos: ["piano operativo sicurezza","pos cantiere"],
  polizza_rc: ["polizza responsabilità civile","polizza rct rco","polizza rc"],
  iso_certificazione: ["certificato iso", "certificazione iso", "iso 9001","iso 14001","iso 45001"],
  patente_crediti: ["patente crediti","patente punti ispettorato"],
  formazione_operai: ["attestato formazione lavoratori","corso formazione sicurezza"],
  cassa_edile: ["cassa edile congruità","attestazione congruità manodopera"],
  documento_identita: ["carta identità","documento identità","repubblica italiana carta identita"]
};
const parole=(s:string)=>new Set(s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").split(/[^a-z0-9]+/).filter(x=>x.length>1));
export function suggerisciDocumento(testo:string) {
  const presenti=parole(testo.slice(0,3500));
  const classi=Object.entries(esempi).map(([tipo,frasi])=>{
    const score=Math.max(...frasi.map(frase=>{
      const termini=[...parole(frase)];
      const n=termini.filter(x=>presenti.has(x)).length;
      return n>=2?n/termini.length:0;
    }));
    return {tipo,score};
  }).sort((a,b)=>b.score-a.score);
  return classi[0].score>=0.8 && classi[0].score-classi[1].score>0.15 ? classi[0].tipo : null;
}
