import { dividiAlCentesimo } from "./ripartoOperazione";
import { aggiungiMesi } from "./pianoCategorie";
import { arrotonda, capitaleMassimo, serieMensile, type MeseCassa, type Confronto } from "./pianoConti";
import { anticipazione, salEmesso, totaliSal, type DatiContratto, type SalContratto } from "./contratto";
import { confrontoSal as confrontaImporti, type Subappalto } from "./subappalti";

export function simulaRitardo(serie: MeseCassa[], oggi: string, mesi: number) {
  const partite = serie.flatMap(m => m.partite.map(partita => ({
    partita, mese: partita.tipo === "ricavo" && partita.origine !== "reale" && partita.importo > 0
      ? aggiungiMesi(m.mese, mesi) : m.mese,
  })));
  const base = capitaleMassimo(serie);
  const scenario = capitaleMassimo(serieMensile(partite, oggi));
  return { base, scenario, extra: arrotonda(scenario.importo - base.importo) };
}

export function marginiLavori(c: Confronto, lavori: {id:string; nome:string; codice:string|null}[]) {
  // Il reale segue il documento. Solo la parte residua segue la voce di budget.
  const righe = [...lavori.map(l => ({id:l.id, nome:l.codice || l.nome})), {id:"", nome:"Comuni e non attribuiti"}]
    .map(l => ({...l, ricavo:0, costo:0, residuo:0, ricavoNoto:false, costoNoto:false}));
  const indice = new Map(righe.map(r => [r.id,r]));
  const trova = (id:string|null) => indice.get(id ?? "") ?? righe[righe.length-1];
  for (const v of [...c.ricavi,...c.costi]) {
    const target = trova(v.voce?.figliaId ?? null);
    let attribuito = 0;
    for (const x of v.righe) {
      const r = trova(x.orderId);
      r[v.tipo] += x.importo;
      attribuito += x.importo;
    }
    target[v.tipo] += v.stima - attribuito;
    if (v.tipo === "costo") {
      target.residuo += v.aFinire;
      target.costoNoto ||= !!v.voce && (v.previsto > 0 || v.aFinireManuale);
    } else target.ricavoNoto ||= !!v.voce && (v.previsto > 0 || v.aFinireManuale);
  }
  return righe.map(r => ({...r, margine: r.ricavoNoto && r.costoNoto ? arrotonda(r.ricavo-r.costo) : null}));
}

export function confrontoSal(sal: SalContratto[], sub: Pick<Subappalto,"sal">[], mese="") {
  const attivi = sal.filter(s=>s.diContratto && salEmesso(s) && (!mese || s.data?.startsWith(mese)));
  const totali = totaliSal(attivi);
  const lordo = mese ? arrotonda(attivi.reduce((n,s)=>n+s.lordo,0)) : totali.aSal;
  const {passivi,differenzaSal} = confrontaImporti({aSal:lordo,netto:totali.netto,incassato:0},
    sub.map(x=>({sal:x.sal.filter(s=>!mese || s.data?.startsWith(mese))})));
  return { lordo, passivi, differenza:differenzaSal };

}

export function agendaAppalto(d: DatiContratto, date:ReadonlyMap<string,string|null>=new Map()) {
  const righe = d.garanzie.filter(g=>!g.svincolataIl).map(g=>({
    nome:"Garanzia · "+(g.garante || g.numero || "Da identificare"), data:g.scadenza, importo:g.importo,
  }));
  for (const s of d.sal) {
    if (s.diContratto && salEmesso(s) && s.ritenuta>0 && s.registro?.stato!=="svincolata")
      righe.push({nome:"Svincolo ritenuta SAL "+s.numero, data:s.registro ? date.get(s.registro.id) ?? null : null, importo:s.ritenuta});
  }
  const anticipo = anticipazione(d.contratto,d.sal);
  if (anticipo.daRecuperare>0) righe.push({nome:"Recupero anticipo",data:null,importo:anticipo.daRecuperare});
  return righe.sort((a,b)=>(a.data??"9999").localeCompare(b.data??"9999"));
}

// Solo scenario: ripartire il residuo comune una volta, senza toccare il piano.
export function ipotesiRiparto(righe:ReturnType<typeof marginiLavori>, sal:SalContratto[]) {
  const ultimo = sal.filter(s=>s.diContratto && salEmesso(s)).sort((a,b)=>b.numero-a.numero)[0];
  const comuni = righe[righe.length-1];
  if (!ultimo?.voci?.length || !comuni || righe.length<2 || !(comuni.costo || comuni.ricavo)) return null;
  const pesi = new Map<string,number>();
  for (const voce of ultimo.voci) {
    if (voce.figliaId) pesi.set(voce.figliaId,(pesi.get(voce.figliaId)??0)+Math.round(voce.importo*100));
  }
  const diretti=righe.slice(0,-1);
  const quote=diretti.map(r=>Math.max(0,pesi.get(r.id)??0));
  if (!quote.every(q=>q>0) || [...pesi.keys()].some(id=>!diretti.some(r=>r.id===id))) return null;
  const costi=dividiAlCentesimo(comuni.costo,quote);
  const ricavi=dividiAlCentesimo(comuni.ricavo,quote);
  const residui=dividiAlCentesimo(comuni.residuo,quote);
  return diretti.map((r,i)=>{
    const ricavo=arrotonda(r.ricavo+ricavi[i]);
    const costo=arrotonda(r.costo+costi[i]);
    return {...r,ricavo,costo,residuo:arrotonda(r.residuo+residui[i]),
      margine:(r.costoNoto || comuni.costoNoto) && (r.ricavoNoto || comuni.ricavoNoto) ? arrotonda(ricavo-costo) : null};
  });
}
