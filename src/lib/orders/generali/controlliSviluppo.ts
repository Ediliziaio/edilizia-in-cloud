import { oneriDebito, type SceltaOneri } from "./oneriDebito";
import { aggiungiMesi } from "./pianoCategorie";
import { rimborsiPianificati, aPrestito } from "./investitoriConti";
import { distribuisci, type PianoCalcolato, type VocePiano } from "./pianoConti";
import type { Fonte, Movimento } from "./investitoriConti";
import type { UnitaGenerale } from "./unita";
import { movimentoPrevisto } from "./movimentiFonti";

const euro = (n: number) => n.toLocaleString("it-IT", {style:"currency",currency:"EUR",useGrouping:"always" as unknown as boolean});
const mese = (m: string) => m.slice(5,7) + "/" + m.slice(0,4);
const cent = (n: number) => Math.round(n * 100);
export const codiciSviluppo = ['costi', 'calendario', 'incassi', 'zeri', 'iva', 'scadenza', 'rimborso', 'erogazioni', 'fonti', 'libere', 'schede'] as const;
export type Controllo = {
  codice: typeof codiciSviluppo[number];
  titolo: string;
  motivo: string;
  destinazione: "voci" | "cassa" | "unita" | "investitori";
};

export function controlliPiano(voci: VocePiano[], piano: PianoCalcolato) {
  const controlli: Controllo[] = [];
  const vendite = voci.filter(v => v.tipo === "ricavo" && v.categoria === "vendite" && v.importo > 0);
  const aZero = voci.filter(v => !v.importo && v.stato !== "definitiva");
  const senzaIva = voci.filter(v => v.importo !== 0 && v.aliquotaIva == null);
  const extra = piano.confronto.costi.filter(c => c.voce && cent(c.reale)>cent(c.previsto))
    .sort((a,b) => (b.reale-b.previsto)-(a.reale-a.previsto));
  if (extra.length) controlli.push({
    codice:"costi", titolo:"Verifica i costi oltre budget", destinazione:"voci",
    motivo:extra.map(c => c.etichetta+" · "+euro(c.reale)+" registrati su "+euro(c.previsto)+" previsti (+"+euro((cent(c.reale)-cent(c.previsto))/100)+")").join(". ")
  });
  if (piano.calendarioCompleto === false) controlli.push({
    codice:"calendario", titolo:"Completa il calendario", destinazione:"cassa",
    motivo:piano.avvisiDate?.[0] ?? "Controlla importi, mesi e varianti prima di usare la previsione."
  });
  const gruppi = new Map<string,Set<string>>();
  for (const v of vendite) {
    if (!v.figliaId || !v.mese || v.durataMesi < 2) continue;
    const k = v.mese+"|"+v.durataMesi;
    if (!gruppi.has(k)) gruppi.set(k,new Set());
    gruppi.get(k)!.add(v.figliaId);
  }
  for (const [k,ids] of gruppi) {
    if (ids.size<2) continue;
    const [inizio,durata] = k.split("|");
    controlli.push({codice:"incassi", titolo:"Verifica la distribuzione degli incassi",destinazione:"voci",
      motivo:ids.size+" unità con ricavi ripartiti da "+mese(inizio)+" a "+mese(aggiungiMesi(inizio,Number(durata)-1))+". Verifica acconti e saldi per singola unità."});
  }
  if (aZero.length) controlli.push({codice:"zeri", titolo:"Conferma gli importi a zero",destinazione:"voci",
    motivo:aZero.length+" voci a zero ancora da confermare. Segna come definitive quelle senza costo o ricavo."});
  if (senzaIva.length) controlli.push({codice:"iva", titolo:"Verifica le aliquote IVA",destinazione:"voci",
    motivo:senzaIva.length+" voci con importo e senza aliquota esplicita. Il netto può differire dalla liquidità necessaria."});
  return controlli;
}

// Budget originario, a saldo iniziale zero. Il rimborso del capitale non è un costo.
// Un versamento previsto o un impegno non rappresentano disponibilità confermate.
export function controlliFonti(p: PianoCalcolato, fonti: Fonte[], movimenti: Movimento[], oggi: string) {
  const controlli: Controllo[] = [];
  if (p.chiusa) return controlli;
  const mesi = p.cassa.previsto;
  const ultimo = mesi.filter(m=>m.entrate>0).at(-1)?.mese;
  const effettivi = movimenti.filter(m=>!movimentoPrevisto(m,oggi));
  const senzaVersamenti = fonti.filter(f=>f.impegno>0 && !effettivi.some(m=>m.fonteId===f.id && m.tipo==="versamento" && m.importo>0));
  for (const f of fonti) {
    if (!["prestito","banca","finanziamento"].includes(f.tipo)) continue;
    const propri = effettivi.filter(m=>m.fonteId===f.id);
    const versato = propri.filter(m=>m.tipo==="versamento").reduce((n,m)=>n+cent(m.importo),0);
    const reso = propri.filter(m=>m.tipo==="rimborso" || m.tipo==="accollo").reduce((n,m)=>n+cent(m.importo),0);
    if (Math.max(cent(f.impegno),versato)<=reso) continue;
    if (!f.scadenza) {
      controlli.push({codice:"scadenza", titolo:"Completa la scadenza del debito",motivo:f.nome+" · manca la data di rimborso.",destinazione:"investitori"});
      continue;
    }
    const fine = f.scadenza.slice(0,7);
    if (!ultimo || fine>=ultimo) continue;
    const dopo = mesi.filter(m=>m.mese>fine).reduce((s,m)=>s+cent(m.entrate),0)/100;
    controlli.push({codice:"rimborso", titolo:"Verifica il rimborso prima degli ultimi incassi",destinazione:"investitori",
      motivo:f.nome+" scade il "+f.scadenza.split("-").reverse().join("/")+". Nelle voci datate del budget restano "+euro(dopo)+" di entrate nei mesi successivi, fino a "+mese(ultimo)+"."});
  }
  if (senzaVersamenti.length) controlli.push({codice:"erogazioni", titolo:"Verifica le erogazioni",destinazione:"investitori",
    motivo:senzaVersamenti.map(f=>f.nome+" · "+euro(f.impegno)).join(", ")+". Nessun versamento confermato per queste fonti."});
  if (!fonti.length && mesi.some(m=>m.cumulato<0)) controlli.push({codice:"fonti", titolo:"Indica le fonti di copertura",destinazione:"investitori",motivo:"Sono previste uscite da coprire e non risultano fonti registrate."});
  return controlli;
}

export function controlliUnita(unita: UnitaGenerale[], voci: VocePiano[]) {
  const attive = unita.filter(u=>!u.divisaIl);
  const controlli: Controllo[] = [];
  const mq = attive.filter(u=>!(Number(u.mq)>0));
  const tipi = attive.filter(u=>!u.tipologia?.trim());
  const libere = new Set(attive.filter(u=>u.stato==="libera" && !u.affitto).map(u=>u.orderId));
  const ricavi = voci.filter(v=>v.tipo==="ricavo" && v.categoria==="vendite" && v.figliaId && libere.has(v.figliaId));
  if (ricavi.length) controlli.push({codice:"libere", titolo:"Distingui listino e contratti",destinazione:"unita",
    motivo:euro(ricavi.reduce((s,v)=>s+cent(v.importo),0)/100)+" di ricavi previsti riguardano "+new Set(ricavi.map(v=>v.figliaId)).size+" unità ancora libere."});
  if (mq.length || tipi.length) controlli.push({codice:"schede", titolo:"Completa le schede delle unità", destinazione:"unita",
    motivo:[mq.length && ("Senza superficie commerciale · "+mq.length+" su "+attive.length),tipi.length && ("Senza tipologia · "+tipi.length+" su "+attive.length)].filter(Boolean).join(". ")});
  return controlli;
}

// Simulazione sul budget originale. Spese e interessi restano nelle voci del piano.
// Le erogazioni parziali sostituiscono la quota corrispondente dell'impegno.
export function provaCopertura(p: PianoCalcolato, fonti: Fonte[], movimenti: Movimento[], oggi: string,
  impegni: boolean, ritardo: number, programmati = false, oneri?:SceltaOneri) {
  if (!p.cassa.previsto.length || p.calendarioCompleto === false || p.chiusa) return null;
  const flussi = new Map<string,{budget:number; capitale:number}>();
  function varia(m: string, budget: number, capitale: number) {
    const x = flussi.get(m) ?? {budget:0,capitale:0};
    flussi.set(m,{budget:x.budget+budget,capitale:x.capitale+capitale});
  }
  for (const m of p.cassa.previsto) {
    varia(m.mese,-cent(m.uscite),0);
    if (m.entrate) varia(aggiungiMesi(m.mese,ritardo),cent(m.entrate),0);
  }
  const note = new Set<string>();
  const vendite = new Map<string,Map<string,number>>();
  for (const {voce:v} of p.confronto.ricavi) {
    if (!v?.figliaId || v.categoria !== "vendite" || !v.mese || v.importo<=0) continue;
    const rate = vendite.get(v.figliaId) ?? new Map<string,number>();
    for (const q of distribuisci(v.importo,v.mese,v.durataMesi)) {
      const mese=aggiungiMesi(q.mese,ritardo);
      rate.set(mese,(rate.get(mese)??0)+cent(q.importo));
    }
    vendite.set(v.figliaId,rate);
  }
  const accolli = new Map<string,number>();
  const blocchi = new Set<string>();
  const scadenze = new Map<string,number>();
  const dataOggi = oggi.slice(0,7);

  const costi=new Map<string,{interessi:number;spese:number}>();
  let sostituito=0;
  if(oneri) for(const {voce:v} of p.confronto.costi) {
    if(!v || !v.mese || v.categoria!=="finanziari" || !oneri.sostituisci.includes(v.id)) continue;
    sostituito+=cent(v.importo);
    for(const quota of distribuisci(v.importo,v.mese,v.durataMesi)) varia(quota.mese,cent(quota.importo),0);
  }
  for (const f of fonti) {
    const passi:Pick<Movimento,"data"|"importo"|"tipo">[]=[];
    const applicaOneri=()=>{
      if(!oneri) return;
      const esito=oneriDebito(f,passi,oneri.pagamento);
      if(esito.errore) blocchi.add(f.nome+" · "+esito.errore);
      for(const x of esito.uscite){
        const c=costi.get(x.mese)??{interessi:0,spese:0};
        c[x.tipo]+=x.centesimi;
        costi.set(x.mese,c);
        varia(x.mese,-x.centesimi,0);
      }
    };
    let erogato = 0, restituito = 0;
    let ultimaErogazione = "";
    let ultimaRata = "";
    const miei = movimenti.filter(x=>x.fonteId===f.id).sort((a,b)=>a.data.localeCompare(b.data));
    for (const m of miei) {
      if (movimentoPrevisto(m,oggi)) {
        if (!programmati) {
          note.add("Movimenti programmati esclusi fino alla conferma.");
          continue;
        }
        if (m.data < oggi) {
          blocchi.add(f.nome+" · conferma o riprogramma i movimenti scaduti.");
          continue;
        }
      }
      passi.push(m);
      const valore = cent(m.importo);
      if (m.tipo==="versamento") { ultimaErogazione=m.data; erogato+=valore; varia(m.data.slice(0,7),0,valore); }
      if (m.tipo==="rimborso") { ultimaRata=m.data; restituito+=valore; varia(m.data.slice(0,7),0,-valore); }
      if (m.tipo==="accollo") {
        // Il compratore assume il debito. La quota sostituisce il saldo di vendita,
        // senza generare né un bonifico in entrata né un rimborso in uscita.
        restituito+=valore;
        if (!m.unitaId || !vendite.has(m.unitaId)) blocchi.add(f.nome+" · collega l’accollo a una vendita del budget.");
        else accolli.set(m.unitaId,(accolli.get(m.unitaId)??0)+valore);
      }
      if (m.tipo==="distribuzione") varia(m.data.slice(0,7),0,-valore);
    }
    const residuo = Math.max(0,cent(f.impegno)-erogato);
    if (impegni && residuo) {
      if (!f.dataInizio || (f.scadenza && f.dataInizio>f.scadenza)) note.add(f.nome+" · impegno escluso, verifica le date.");
      else {
        passi.push({tipo:"versamento",data:f.dataInizio,importo:residuo/100});
        varia(f.dataInizio.slice(0,7),0,residuo);
        ultimaErogazione = ultimaErogazione > f.dataInizio ? ultimaErogazione : f.dataInizio;
        erogato+=residuo;
      }
    }
    if (!aPrestito(f.tipo)) continue;
    if (restituito>erogato) blocchi.add(f.nome+" · i rimborsi e gli accolli superano le erogazioni incluse.");
    if (erogato<=restituito) { applicaOneri(); continue; }
    if (!f.scadenza || ultimaErogazione>f.scadenza || ultimaRata>f.scadenza) {
      blocchi.add(f.nome+" · controlla le date del debito.");
      continue;
    }
    let da = f.ammortamentoDal ?? f.dataInizio ?? ultimaErogazione;
    if (f.rimborso==="rate") {
      if (da>f.scadenza) { blocchi.add(f.nome+" · ammortamento successivo alla scadenza."); continue; }
      // Le rate già registrate coprono il loro mese. Si distribuisce solo il residuo.
      da = [da,ultimaErogazione,ultimaRata ? aggiungiMesi(ultimaRata.slice(0,7),1)+"-01" : ""].sort().at(-1)!;
      if (da>f.scadenza) da=f.scadenza;
      if (da.slice(0,7)<dataOggi) note.add(f.nome+" · le rate storiche simulate non confermano pagamenti.");
    }
    const fine = [...vendite.values()].flatMap(r=>[...r.keys()]).sort().at(-1);
    const termine = fine && fine>=ultimaErogazione.slice(0,7) && fine>=ultimaRata.slice(0,7) ? fine+"-01" : f.scadenza;
    const rate = rimborsiPianificati(f.rimborso??"scadenza",(erogato-restituito)/100,da,f.scadenza,termine);
    if (f.rimborso==="vendite") note.add(f.nome+" · il debito senza accollo esplicito si rimborsa all’ultima vendita di piano o alla scadenza se precedente.");
    passi.push(...rate);
    applicaOneri();
    for (const r of rate) {
      const mese=r.data.slice(0,7);
      varia(mese,0,-cent(r.importo));
      scadenze.set(mese,(scadenze.get(mese)??0)+cent(r.importo));
    }
  }
  const sostituiti=new Map<string,number>();
  for (const [id,valore] of accolli) {
    let manca=valore;
    for (const [mese,incasso] of [...vendite.get(id)!].sort(([a],[b])=>b.localeCompare(a))) {
      const quota=Math.min(manca,incasso);
      varia(mese,-quota,0);
      sostituiti.set(mese,(sostituiti.get(mese)??0)+quota);
      manca-=quota;
      if (!manca) break;
    }
    if (manca) blocchi.add("Gli accolli superano il valore di vendita dell’unità. Verifica gli importi.");
  }
  if (accolli.size) note.add("Gli accolli riducono le ultime quote di incasso delle rispettive unità e il capitale da rimborsare.");
  let saldo=0;
  const mesi = [...flussi].sort(([a],[b])=>a.localeCompare(b)).map(([mese,x])=>{
    saldo+=x.budget+x.capitale;
    const c=costi.get(mese);
    return {mese,interessi:(c?.interessi??0)/100,spese:(c?.spese??0)/100,accollo:(sostituiti.get(mese)??0)/100,rata:(scadenze.get(mese)??0)/100,piano:x.budget/100,capitale:x.capitale/100,saldo:saldo/100};
  });
  const interessi=[...costi.values()].reduce((s,c)=>s+c.interessi,0);
  const spese=[...costi.values()].reduce((s,c)=>s+c.spese,0);
  if(sostituito && !interessi && !spese) blocchi.add("Nessun onere calcolato. Verifica le erogazioni prima di sostituire le voci di budget.");
  return {mesi,oneri:{interessi:interessi/100,spese:spese/100,sostituito:sostituito/100,differenza:(interessi+spese-sostituito)/100},blocchi:[...blocchi],note:[...note],primo:mesi.find(m=>m.saldo<0),minimo:mesi.reduce((a,b)=>a.saldo<=b.saldo?a:b)};
}
