import { codiceTributo, righeDelleBuste, type RigaF24 } from "./riepilogoF24";

const mesi = "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre".split(" ");
const importo = /^(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$/;
function cent(s: string) {
  const n = Number(s.replace(/[.,]/g,""));
  if (!importo.test(s) || !Number.isSafeInteger(n)) throw new Error("Importo non leggibile nel prospetto.");
  return n;
}

// STPRIM generale. La seconda colonna contiene il totale, il dettaglio D/A può ripeterlo.
export function leggiPrimaNota(pagine: string[][], cf: string, anno: number, mese: number) {
  if (!cf.trim() || !pagine.length) throw new Error("Controlla codice fiscale aziendale e documento.");
  for (const [i,p] of pagine.entries()) {
    const indice = p.indexOf("MESE");
    const intestazioni = p.filter(r => r.startsWith("DITTA |"));
    if (!p.includes("PRIMANOTA") || intestazioni.length !== 1 || !intestazioni[0].includes("| ***GENERALE*** |") ||
      !p.some(r=>r.endsWith("| PAGINA | "+(i+1)))) throw new Error("Serve il PDF STPRIM generale completo e in ordine.");
    if (!intestazioni[0].toUpperCase().includes("| CF "+cf.trim().toUpperCase()+" |") ||
      indice < 0 || p[indice+1]?.toLowerCase() !== mesi[mese-1]+" "+anno)
      throw new Error("Azienda o mese diversi dal modello selezionato.");
  }
  const righe = pagine.flat();
  function voce(nome:string, opzionale=false) {
    const v = righe.filter(r=>r.startsWith(nome+" | "));
    if (!v.length && opzionale) return null;
    if (v.length!==1) throw new Error("Voce mancante o ripetuta nel prospetto · "+nome);
    return cent(v[0].split(" | ")[1]);
  }
  const quote = ["Contributi Inps c/ditta","Contributi Inps c/dipendente"].map(k=>voce(k,true));
  if (quote.includes(null) && (quote.some(q=>q!==null) || righe.includes("CONTRIBUTI COLLABORATORI")))
    throw new Error("Contributi collaboratori incompleti.");
  const attesi: Record<string,number> = {DM10:voce("Saldo debito/credito Uniemens")!};
  if (quote[0]!=null) attesi.CXX = Math.round((quote[0]+quote[1]!)/100)*100;
  let debiti=0, crediti=0;
  for (const r of righe) {
    const d = r.match(/(?:^|\| )D \| ([\d.,]+) Irpef (\d{4})\b/i);
    const c = r.match(/(?:^|\| )A \| ([\d.,]+) .*credito (\d{4}) mese/i);
    const m=d??c;
    if (!m) continue;
    const valore=cent(m[1]);
    if (d) debiti+=valore;
    else crediti+=valore;
    attesi[m[2]]=(attesi[m[2]]??0)+(d?valore:-valore);
  }
  if (debiti!==voce("TOTALE irpef dovuta del period") || crediti!==(voce("Totale crediti e sospensiva",true)??0))
    throw new Error("Il dettaglio delle ritenute o dei crediti è incompleto.");
  const cassa=voce("Totale da versare Cassa edile",true);
  const cassaAzienda=voce("Contributi c/Ditta",true);
  const cassaDipendenti=voce("Contributi c/Dipendente",true);
  const accantonamento=voce("Accantonamento",true);
  if ([cassa,cassaAzienda,cassaDipendenti,accantonamento].some(v=>v!=null) &&
      (cassaAzienda==null || cassaDipendenti==null || accantonamento==null ||
      cassa!==cassaAzienda+cassaDipendenti+accantonamento))
    throw new Error("Verifica il dettaglio Cassa Edile. Totale e componenti non riconciliati.");
  const competenze=voce("Altre competenze",true)??0;
  const anticipi=voce("Totale eccedenze Cassa edile",true)??0;
  const compensi=voce("Compensi Collab./Autonomi/Occa",true)??0;
  const inps=voce("Contributi c/dipendente",true);
  const trattenute=voce("Altre trattenute",true)??0;
  const previdenza=voce("Trattenute previdenziali",true);
  const erogazioni=voce("Erogazioni c/enti",true)??0;
  const quotaInail=voce("Contributi Inail c/dipe",true)??0;
  const stipendi=voce("Retribuzioni",true);
  const contabilita=stipendi!=null && inps!=null && previdenza!=null &&
    previdenza===inps+(quote[1]??0)+(cassaDipendenti??0)+quotaInail &&
    voce("Rateo TFR del Mese",true)===voce("Totale Ratei del mese") &&
    competenze>=anticipi && (voce("Erogazioni c/Inps",true)??0)===erogazioni
    ? {stipendi,competenze,anticipi,compensi,inps,trattenute,erogazioni,quotaInail,quotaCxx:quote[1]??0}
    : null;
  const arrotondamento = voce("Arrotondamento",true) ?? 0;
  const segno = righe.find(r=>r.startsWith("Arrotondamento | "))?.split(" | ");
  const rettifica = segno?.[3]?.startsWith("-") ? -arrotondamento : arrotondamento;
  const dettaglio = {
    azienda: voce("Contributi c/ditta",true),
    solidarieta: voce("Solidarieta' 10% Inps",true) ?? 0,
    incentivi: voce("Altre somme debito/credito",true) ?? 0,
    cxx: quote[0] ?? 0,
    collaboratori: voce("Totale trattenute Co.Co.Co.",true) ?? 0,
    ritenute: debiti, rettifica,
  };
  return {anno,mese,attesi,contabilita,dettaglio,cassa,cassaAzienda,cassaDipendenti,accantonamento,netto:voce("Netto in busta")!,
    ratei:voce("Totale Ratei del mese")!,inail:voce("Totale Inail del mese")!};
}

/** Il confronto riguarda i tributi del personale del mese: IVA, professionisti e altri periodi restano fuori. */
export function confrontoPrimaNota(p:ReturnType<typeof leggiPrimaNota>, righe:RigaF24[]) {
  const modello = new Map<string,number>();
  const {paghe,altri}=righeDelleBuste(righe,p.anno,p.mese,p.attesi);
  const presi=new Set(paghe.map(r=>r.codice));
  // Un tributo del prospetto che nell'F24 c'è solo per un altro periodo: il modello non è quello del mese.
  if (altri.some(r=>Object.hasOwn(p.attesi,codiceTributo(r)) && !presi.has(codiceTributo(r))) ||
    righe.some(r=>!codiceTributo(r) || ![r.debito,r.credito].every(n=>Number.isFinite(n)&&n>=0)))
    throw new Error("Verifica il periodo e gli importi delle singole righe F24.");
  for (const {codice,riga:r} of paghe)
    modello.set(codice,(modello.get(codice)??0)+Math.round(r.debito*100)-Math.round(r.credito*100));
  return [...new Set([...Object.keys(p.attesi),...modello.keys()])].map(codice=>{
    const previsto=Object.hasOwn(p.attesi,codice)?p.attesi[codice]:undefined;
    const effettivo=modello.get(codice);
    return {codice,previsto,effettivo,ok:previsto!==undefined && previsto===effettivo};
  });
}
