export { righeInputDimensionamento } from "./dimensionamentoCasaCampi.ts";
import { CAMPI_DIMENSIONAMENTO, CAMPI_INVOLUCRO_DIMENSIONAMENTO } from "./dimensionamentoCasaCampi.ts";
/** Calcoli preliminari espliciti: nessuna scelta automatica di potenze, portate o limiti normativi. */
export const FONTI_DIMENSIONAMENTO = [
  { nome: "Bosch · bilancio termico dell’acqua", url: "https://www.boiler-planning.com/en/hotwater/planning/fundamentals/heat-output" },
  { nome: "Caleffi · energia e volume dell’accumulo ACS", url: "https://www.caleffi.com/sites/default/files/media/external-file/48%20-%20Idraulica%2066.pdf" },
  { nome: "ABB · corrente e caduta di tensione", url: "https://library.e.abb.com/public/561a28a17753c444c125714f00360967/1SDC010001D0204.pdf" },
  { nome: "Victron · tensione FV e coefficiente di temperatura", url: "https://www.victronenergy.com/media/pg/Manual_BlueSolar_MPPT_75-10_up_to_100-20/en/installation.html" },
] as const;

export interface SuperficieDisperdente { nome: string; superficieMq?: number; trasmittanzaWmqK?: number }
export interface DatiTermicoCasa {
  metodo: "specifico" | "involucro";
  superficieMq?: number; caricoSpecificoWmq?: number;
  superfici?: SuperficieDisperdente[]; temperaturaInternaC?: number; temperaturaEsternaC?: number;
  dispersioniPontiWK?: number; volumeM3?: number; ricambiOra?: number; recuperoPercento?: number;
  potenzaGeneratoreKw?: number;
}
export interface DatiIdronicoCasa { potenzaKw?: number; deltaTK?: number; velocitaMS?: number }
export interface DatiRaffrescamentoCasa { superficieMq?: number; caricoSensibileWmq?: number; caricoLatenteWmq?: number; potenzaFrigoriferaKw?: number }
export interface DatiAcsCasa {
  persone?: number; litriPersonaGiorno?: number; temperaturaFreddaC?: number; temperaturaUsoC?: number;
  temperaturaAccumuloC?: number; ripristinoOre?: number; volumeSceltoLitri?: number;
}
export interface DatiAriaCasa { volumeM3?: number; ricambiOra?: number; velocitaMS?: number; portataSceltaM3h?: number }
export interface DatiElettricoCasa {
  fasi?: 1 | 3; tensioneV?: number; potenzaAssorbitaKw?: number; potenzaWallboxKw?: number;
  contemporaneitaPercento?: number; cosPhi?: number; lunghezzaM?: number; sezioneMm2?: number;
  resistivitaOperativaOhmMm2M?: number; reattanzaOhmKm?: number;
  portataAmmissibileA?: number; interruttoreA?: number; cadutaMassimaPercento?: number; disponibilitaKw?: number;
}
export interface DatiFotovoltaicoCasa {
  moduliSerie?: number; stringheParallelo?: number; moduliDisponibili?: number;
  vocV?: number; vmpV?: number; iscA?: number; impA?: number; potenzaModuloW?: number;
  coeffVocPercentoC?: number; coeffVmpPercentoC?: number;
  temperaturaMinC?: number; temperaturaMaxC?: number;
  tensioneMaxInverterV?: number; mpptMinV?: number; mpptMaxV?: number;
  correnteMaxMpptA?: number; cortoMaxMpptA?: number; potenzaMaxDcKw?: number;
}
export interface DatiDimensionamentoCasa {
  schema: 1; fonte: string; aggiornatoIl: string; firmaModello?: string;
  termico?: DatiTermicoCasa; raffrescamento?: DatiRaffrescamentoCasa; idronico?: DatiIdronicoCasa; acs?: DatiAcsCasa;
  aria?: DatiAriaCasa; elettrico?: DatiElettricoCasa; fotovoltaico?: DatiFotovoltaicoCasa;
}
export type ChiaveDimensionamento = "termico" | "raffrescamento" | "idronico" | "acs" | "aria" | "elettrico" | "fotovoltaico";
export interface RisultatoDimensionamento {
  id: ChiaveDimensionamento; nome: string; stato: "incompleto" | "calcolato" | "da_rivedere";
  mancanti: string[]; problemi: string[]; risultati: Array<{ nome: string; valore: number; unita: string }>;
  criterio: string;
}
const FINITO = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const PIU = (v: unknown): v is number => FINITO(v) && v > 0 && v <= 1e12;
const ZERO = (v: unknown): v is number => FINITO(v) && v >= 0 && v <= 1e12;
const CAMPI = {
  termico: ["superficieMq","caricoSpecificoWmq","temperaturaInternaC","temperaturaEsternaC","dispersioniPontiWK","volumeM3","ricambiOra","recuperoPercento","potenzaGeneratoreKw"],
  raffrescamento:["superficieMq","caricoSensibileWmq","caricoLatenteWmq","potenzaFrigoriferaKw"],
  idronico: ["potenzaKw","deltaTK","velocitaMS"],
  acs: ["persone","litriPersonaGiorno","temperaturaFreddaC","temperaturaUsoC","temperaturaAccumuloC","ripristinoOre","volumeSceltoLitri"],
  aria: ["volumeM3","ricambiOra","velocitaMS","portataSceltaM3h"],
  elettrico: ["fasi","tensioneV","potenzaAssorbitaKw","potenzaWallboxKw","contemporaneitaPercento","cosPhi","lunghezzaM","sezioneMm2","resistivitaOperativaOhmMm2M","reattanzaOhmKm","portataAmmissibileA","interruttoreA","cadutaMassimaPercento","disponibilitaKw"],
  fotovoltaico: ["moduliSerie","stringheParallelo","moduliDisponibili","vocV","vmpV","iscA","impA","potenzaModuloW","coeffVocPercentoC","coeffVmpPercentoC","temperaturaMinC","temperaturaMaxC","tensioneMaxInverterV","mpptMinV","mpptMaxV","correnteMaxMpptA","cortoMaxMpptA","potenzaMaxDcKw"],
} as const;
const OGGETTO = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const etichettaCampo = (sezione: ChiaveDimensionamento, campo: string) =>
  [...CAMPI_DIMENSIONAMENTO[sezione],...(sezione==="termico"?CAMPI_INVOLUCRO_DIMENSIONAMENTO:[])].find(c=>c.campo===campo)?.nome
    ?? (campo==="fasi"?"Numero delle fasi":campo);
type RegolaDominio = (v: unknown) => boolean;
const INTERO_POSITIVO:RegolaDominio=v=>PIU(v)&&Number.isSafeInteger(v);
const PERCENTUALE:RegolaDominio=v=>PIU(v)&&v<=100;
const RECUPERO:RegolaDominio=v=>ZERO(v)&&v<=100;
const TEMPERATURA_ACQUA:RegolaDominio=v=>FINITO(v)&&v>=0&&v<100;
const COEFFICIENTE_FV:RegolaDominio=v=>FINITO(v)&&v>=-5&&v<=0;
/** Ogni valore presente ha un dominio anche quando gli altri dati della sezione mancano. */
const DOMINI_SPECIALI:Partial<Record<ChiaveDimensionamento,Record<string,RegolaDominio>>>={
  termico:{temperaturaInternaC:v=>FINITO(v)&&v>=-50&&v<=80,temperaturaEsternaC:v=>FINITO(v)&&v>=-80&&v<=80,
    dispersioniPontiWK:ZERO,ricambiOra:ZERO,recuperoPercento:RECUPERO},
  raffrescamento:{caricoSensibileWmq:ZERO,caricoLatenteWmq:ZERO},
  acs:{persone:INTERO_POSITIVO,temperaturaFreddaC:TEMPERATURA_ACQUA,temperaturaUsoC:TEMPERATURA_ACQUA,temperaturaAccumuloC:TEMPERATURA_ACQUA},
  elettrico:{fasi:v=>v===1||v===3,potenzaAssorbitaKw:ZERO,potenzaWallboxKw:ZERO,contemporaneitaPercento:PERCENTUALE,
    cosPhi:v=>PIU(v)&&v<=1,reattanzaOhmKm:ZERO,cadutaMassimaPercento:PERCENTUALE},
  fotovoltaico:{moduliSerie:INTERO_POSITIVO,stringheParallelo:INTERO_POSITIVO,moduliDisponibili:INTERO_POSITIVO,
    coeffVocPercentoC:COEFFICIENTE_FV,coeffVmpPercentoC:COEFFICIENTE_FV,
    temperaturaMinC:v=>FINITO(v)&&v>=-80&&v<=150,temperaturaMaxC:v=>FINITO(v)&&v>=-80&&v<=150},
};
function problemiDominio(sezione:ChiaveDimensionamento,dati:unknown):string[]{
  if(!OGGETTO(dati))return [];
  return CAMPI[sezione].flatMap(campo=>dati[campo]===undefined?[]:
    (DOMINI_SPECIALI[sezione]?.[campo]??PIU)(dati[campo])?[]:["Valore non valido · "+etichettaCampo(sezione,campo)+"."]);
}

/** Adatta anche ai documenti parziali: il validatore impedisce dati non finiti, il calcolo espone i campi mancanti. */
export function verificaDatiDimensionamentoCasa(valore: unknown): string[] {
  if (!OGGETTO(valore)) return ["Il dimensionamento deve essere un oggetto."];
  const problemi: string[] = [];
  if (valore.schema !== 1) problemi.push("Versione del dimensionamento non valida.");
  if (typeof valore.fonte !== "string" || !valore.fonte.trim() || valore.fonte.length > 500) problemi.push("Indica la fonte dei dati di dimensionamento (massimo 500 caratteri).");
  if (typeof valore.aggiornatoIl !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valore.aggiornatoIl) || !Number.isFinite(Date.parse(valore.aggiornatoIl)) || new Date(valore.aggiornatoIl).toISOString().slice(0,10)!==valore.aggiornatoIl) problemi.push("Data del dimensionamento non valida.");
  if (valore.firmaModello !== undefined && (typeof valore.firmaModello !== "string" || valore.firmaModello.length > 200)) problemi.push("Riferimento del modello non valido.");
  for (const [sezione, campi] of Object.entries(CAMPI)) {
    const v=valore[sezione]; if (v === undefined) continue;
    if (!OGGETTO(v)) { problemi.push("Sezione "+sezione+" non valida."); continue; }
    problemi.push(...problemiDominio(sezione as ChiaveDimensionamento,v));
    if (sezione === "termico") {
      if (!["specifico","involucro"].includes(String(v.metodo))) problemi.push("Metodo termico non valido.");
      if (v.superfici !== undefined) {
        if (!Array.isArray(v.superfici) || v.superfici.length>500) problemi.push("Superfici disperdenti non valide.");
        else for (const s of v.superfici) {
          if (!OGGETTO(s) || typeof s.nome !== "string" || !s.nome.trim() || s.nome.length>200 ||
            [s.superficieMq,s.trasmittanzaWmqK].some(n=>n!==undefined && !PIU(n))) problemi.push("Superficie disperdente non valida.");
        }
      }
    }
  }
  return problemi;
}

function sezione(id: ChiaveDimensionamento, nome: string, criterio: string, dati?:unknown): RisultatoDimensionamento {
  return {id,nome,criterio,stato:"incompleto",mancanti:[],problemi:problemiDominio(id,dati),risultati:[]};
}
function richiedi(r: RisultatoDimensionamento, nome: string, valore: unknown, ammesso:(v:unknown)=>boolean=PIU) {
  if (valore === undefined || valore === null) r.mancanti.push(nome);
  else if (!ammesso(valore)) r.problemi.push("Valore non valido · "+nome+".");
}
function risultato(r: RisultatoDimensionamento, nome: string, valore: number, unita: string) {
  if (Number.isFinite(valore) && Math.abs(valore)<=1e15) r.risultati.push({nome,valore,unita});
  else r.problemi.push("Risultato fuori intervallo: controlla unità e valori di "+nome+".");
}
function chiudi(r: RisultatoDimensionamento) {
  r.problemi=[...new Set(r.problemi)];
  r.stato=r.problemi.length ? "da_rivedere" : r.mancanti.length ? "incompleto" : "calcolato";
  return r;
}

export function calcolaTermicoCasa(d?: DatiTermicoCasa) {
  const r=sezione("termico","Riscaldamento","Carico specifico dichiarato oppure Σ(U·A)·ΔT + ponti termici + 0,34·V·n·ΔT·(1−η). Nessun carico estivo o verifica normativa implicita.",d);
  let watt=0;
  if (d?.metodo === "involucro") {
    richiedi(r,"Superfici disperdenti",d.superfici?.length);
    for (const [i,s] of (d.superfici??[]).entries()) {
      richiedi(r,`Superficie ${i+1} (m²)`,s.superficieMq);richiedi(r,`Trasmittanza ${i+1} (W/m²K)`,s.trasmittanzaWmqK);
    }
    richiedi(r,"Temperatura interna",d.temperaturaInternaC,v=>FINITO(v)&&v>=-50&&v<=80);
    richiedi(r,"Temperatura esterna",d.temperaturaEsternaC,v=>FINITO(v)&&v>=-80&&v<=80);
    richiedi(r,"Ponti termici complessivi (W/K)",d.dispersioniPontiWK,ZERO);
    richiedi(r,"Volume climatizzato",d.volumeM3);richiedi(r,"Ricambi aria dichiarati",d.ricambiOra,ZERO);
    richiedi(r,"Recupero di calore (%)",d.recuperoPercento,v=>ZERO(v)&&v<=100);
    if (!r.mancanti.length && !r.problemi.length) {
      const delta=d.temperaturaInternaC!-d.temperaturaEsternaC!;
      if (delta<=0) r.problemi.push("Il calcolo invernale richiede temperatura interna superiore a quella esterna.");
      else watt=((d.superfici??[]).reduce((s,a)=>s+a.superficieMq!*a.trasmittanzaWmqK!,0)+d.dispersioniPontiWK!+.34*d.volumeM3!*d.ricambiOra!*(1-d.recuperoPercento!/100))*delta;
    }
  } else {
    richiedi(r,"Superficie climatizzata (m²)",d?.superficieMq);richiedi(r,"Carico specifico dichiarato (W/m²)",d?.caricoSpecificoWmq);
    if (!r.mancanti.length && !r.problemi.length) watt=d!.superficieMq!*d!.caricoSpecificoWmq!;
  }
  if (!r.mancanti.length && !r.problemi.length) {
    risultato(r,"Carico termico preliminare",watt/1000,"kW");
    if (d?.potenzaGeneratoreKw !== undefined) {
      if (!PIU(d.potenzaGeneratoreKw)) r.problemi.push("Indica una potenza del generatore positiva alle condizioni di progetto.");
      else {
        risultato(r,"Margine del generatore dichiarato",d.potenzaGeneratoreKw-watt/1000,"kW");
        if (d.potenzaGeneratoreKw<watt/1000) r.problemi.push("La potenza dichiarata del generatore è inferiore al carico preliminare.");
      }
    }
  }
  return chiudi(r);
}

export function calcolaIdronicoCasa(d?: DatiIdronicoCasa) {
  const r=sezione("idronico","Circuito idronico","Acqua: ρ=1.000 kg/m³, cp=4,186 kJ/(kg·K). Q=P/(ρ·cp·ΔT); diametro interno equivalente da Q/v. Esclusi glicole, perdite di carico e bilanciamento.",d);
  richiedi(r,"Potenza termica del circuito (kW)",d?.potenzaKw);richiedi(r,"Salto termico acqua (K)",d?.deltaTK);richiedi(r,"Velocità di progetto (m/s)",d?.velocitaMS);
  if (!r.mancanti.length && !r.problemi.length) {
    const portata=d!.potenzaKw!/(1000*4.186*d!.deltaTK!);
    risultato(r,"Portata acqua",portata*3600000,"l/h");
    risultato(r,"Diametro interno equivalente",Math.sqrt(4*portata/(Math.PI*d!.velocitaMS!))*1000,"mm");
  }
  return chiudi(r);
}

export function calcolaRaffrescamentoCasa(d?: DatiRaffrescamentoCasa) {
  const r=sezione("raffrescamento","Raffrescamento","Carico sensibile=superficie·carico sensibile specifico; carico latente=superficie·carico latente specifico. Totale frigorifero=(sensibile+latente)/1.000. Carichi dichiarati dal progettista: il calcolo non ricava clima estivo, irraggiamento o condizioni psicrometriche dalla pianta.",d);
  richiedi(r,"Superficie raffrescata (m²)",d?.superficieMq);
  richiedi(r,"Carico sensibile dichiarato (W/m²)",d?.caricoSensibileWmq,ZERO);
  richiedi(r,"Carico latente dichiarato (W/m²)",d?.caricoLatenteWmq,ZERO);
  if(!r.mancanti.length&&!r.problemi.length){
    const sensibile=d!.superficieMq!*d!.caricoSensibileWmq!/1000,latente=d!.superficieMq!*d!.caricoLatenteWmq!/1000,totale=sensibile+latente;
    risultato(r,"Carico frigorifero sensibile",sensibile,"kW");risultato(r,"Carico frigorifero latente",latente,"kW");risultato(r,"Carico frigorifero totale",totale,"kW");
    if(d?.potenzaFrigoriferaKw!==undefined){
      risultato(r,"Margine frigorifero dichiarato",d.potenzaFrigoriferaKw-totale,"kW");
      if(d.potenzaFrigoriferaKw<totale)r.problemi.push("La potenza frigorifera dichiarata è inferiore al carico sensibile e latente preliminare. Verificare la resa alle condizioni di progetto.");
    }
  }
  return chiudi(r);
}

export function calcolaAcsCasa(d?: DatiAcsCasa) {
  const r=sezione("acs","Acqua calda sanitaria","Bilancio ideale senza reintegro durante il prelievo: V_acc=persone·l/persona·(T_uso−T_fredda)/(T_acc−T_fredda). Energia=litri·4,186·ΔT/3.600. Esclusi dispersioni, stratificazione e profilo di punta.",d);
  richiedi(r,"Persone",d?.persone,v=>PIU(v)&&Number.isInteger(v));richiedi(r,"Consumo dichiarato (l/persona/giorno)",d?.litriPersonaGiorno);
  for (const [nome,v] of [["Temperatura acqua fredda",d?.temperaturaFreddaC],["Temperatura utilizzo",d?.temperaturaUsoC],["Temperatura accumulo",d?.temperaturaAccumuloC]] as const)
    richiedi(r,nome,v,v=>FINITO(v)&&v>=0&&v<100);
  richiedi(r,"Tempo di ripristino (h)",d?.ripristinoOre);
  if (!r.mancanti.length && !r.problemi.length) {
    if (d!.temperaturaUsoC!<=d!.temperaturaFreddaC! || d!.temperaturaAccumuloC!<d!.temperaturaUsoC!) r.problemi.push("Richieste temperature fredda < utilizzo ≤ accumulo.");
    else {
      const litri=d!.persone!*d!.litriPersonaGiorno!, delta=d!.temperaturaUsoC!-d!.temperaturaFreddaC!;
      const accumulo=litri*delta/(d!.temperaturaAccumuloC!-d!.temperaturaFreddaC!), energia=litri*4.186*delta/3600;
      risultato(r,"Consumo miscelato dichiarato",litri,"l/giorno");risultato(r,"Accumulo ideale equivalente",accumulo,"l");
      risultato(r,"Energia termica del prelievo",energia,"kWh");risultato(r,"Potenza ideale per ripristino",energia/d!.ripristinoOre!,"kW");
      if (d?.volumeSceltoLitri !== undefined && (!PIU(d.volumeSceltoLitri)||d.volumeSceltoLitri<accumulo)) r.problemi.push("Il volume scelto non copre il prelievo dichiarato senza reintegro: riesamina il profilo di utilizzo.");
    }
  }
  return chiudi(r);
}

export function calcolaAriaCasa(d?: DatiAriaCasa) {
  const r=sezione("aria","Ventilazione e canali","Q=volume·ricambi; A=Q/(3.600·velocità). Diametro circolare equivalente. Ricambi e velocità devono essere scelti per il progetto; esclusi perdite di carico e acustica.",d);
  richiedi(r,"Volume servito (m³)",d?.volumeM3);richiedi(r,"Ricambi dichiarati (1/h)",d?.ricambiOra);richiedi(r,"Velocità nel canale (m/s)",d?.velocitaMS);
  if (!r.mancanti.length && !r.problemi.length) {
    const q=d!.volumeM3!*d!.ricambiOra!, a=q/3600/d!.velocitaMS!;
    risultato(r,"Portata di ricambio",q,"m³/h");risultato(r,"Sezione utile del canale",a*10000,"cm²");risultato(r,"Diametro interno equivalente",Math.sqrt(4*a/Math.PI)*1000,"mm");
    if (d?.portataSceltaM3h!==undefined && (!PIU(d.portataSceltaM3h)||d.portataSceltaM3h<q)) r.problemi.push("La portata dichiarata della macchina è inferiore al ricambio richiesto.");
  }
  return chiudi(r);
}

export function calcolaElettricoCasa(d?: DatiElettricoCasa) {
  const r=sezione("elettrico","Linea elettrica e ricarica auto","P=(base+wallbox)·contemporaneità/100. I=P/(U·cosφ) monofase, I=P/(√3·U·cosφ) trifase equilibrata. ΔU=b·I·L·(ρ/S·cosφ+X·sinφ), b=2 o √3. Lunghezza di sola andata; resistività alla temperatura operativa dichiarata. Verifica limitata ai dati inseriti.",d);
  richiedi(r,"Numero fasi",d?.fasi,v=>v===1||v===3);richiedi(r,"Tensione (V)",d?.tensioneV);richiedi(r,"Potenza elettrica assorbita (kW)",d?.potenzaAssorbitaKw,ZERO);
  richiedi(r,"Contemporaneità (%)",d?.contemporaneitaPercento,v=>PIU(v)&&v<=100);richiedi(r,"Fattore di potenza",d?.cosPhi,v=>PIU(v)&&v<=1);
  richiedi(r,"Lunghezza di andata (m)",d?.lunghezzaM);richiedi(r,"Sezione conduttore (mm²)",d?.sezioneMm2);
  richiedi(r,"Resistività operativa (Ω·mm²/m)",d?.resistivitaOperativaOhmMm2M);richiedi(r,"Reattanza del cavo (Ω/km)",d?.reattanzaOhmKm,ZERO);
  richiedi(r,"Portata ammissibile con posa e fattori correttivi (A)",d?.portataAmmissibileA);richiedi(r,"Corrente nominale interruttore (A)",d?.interruttoreA);
  richiedi(r,"Limite di caduta scelto (%)",d?.cadutaMassimaPercento,v=>PIU(v)&&v<=100);
  if (d?.potenzaWallboxKw !== undefined && !ZERO(d.potenzaWallboxKw)) r.problemi.push("Potenza elettrica della wallbox non valida.");
  if (!r.mancanti.length && !r.problemi.length) {
    const p=(d!.potenzaAssorbitaKw!+(d!.potenzaWallboxKw??0))*d!.contemporaneitaPercento!/100;
    const b=d!.fasi===3?Math.sqrt(3):2, f=d!.fasi===3?Math.sqrt(3):1;
    const corrente=p*1000/(f*d!.tensioneV!*d!.cosPhi!);
    const caduta=b*corrente*d!.lunghezzaM!*(d!.resistivitaOperativaOhmMm2M!/d!.sezioneMm2!*d!.cosPhi!+d!.reattanzaOhmKm!/1000*Math.sqrt(1-d!.cosPhi!**2));
    risultato(r,"Potenza elettrica contemporanea",p,"kW");risultato(r,"Corrente di impiego",corrente,"A");risultato(r,"Caduta di tensione",caduta,"V");risultato(r,"Caduta relativa",caduta/d!.tensioneV!*100,"%");
    if (corrente>d!.interruttoreA! || d!.interruttoreA!>d!.portataAmmissibileA!) r.problemi.push("Non risulta verificata la relazione Ib ≤ In ≤ Iz con i dati dichiarati.");
    if (caduta/d!.tensioneV!*100>d!.cadutaMassimaPercento!) r.problemi.push("Caduta superiore al limite di progetto dichiarato.");
    if (d?.disponibilitaKw!==undefined && (!PIU(d.disponibilitaKw)||p>d.disponibilitaKw)) r.problemi.push("Il carico supera la potenza disponibile dichiarata: verifica gestione carichi e wallbox.");
  }
  return chiudi(r);
}

export function calcolaFotovoltaicoCasa(d?: DatiFotovoltaicoCasa) {
  const r=sezione("fotovoltaico","Stringhe fotovoltaiche","Voc/Vmp(T)=V_STC·[1+coefficiente(%/°C)/100·(T−25)]. Tensioni in serie, correnti in parallelo su un solo MPPT. Esclusi ombreggiamento, resa e curve I-V complete; limiti da schede reali.",d);
  const interi=["moduliSerie","stringheParallelo","moduliDisponibili"] as const;
  for(const k of interi)richiedi(r,etichettaCampo("fotovoltaico",k),d?.[k],v=>PIU(v)&&Number.isInteger(v));
  for(const k of ["vocV","vmpV","iscA","impA","potenzaModuloW","tensioneMaxInverterV","mpptMinV","mpptMaxV","correnteMaxMpptA","cortoMaxMpptA","potenzaMaxDcKw"] as const)richiedi(r,etichettaCampo("fotovoltaico",k),d?.[k]);
  for(const k of ["coeffVocPercentoC","coeffVmpPercentoC"] as const)richiedi(r,etichettaCampo("fotovoltaico",k),d?.[k],v=>FINITO(v)&&v<=0&&v>=-5);
  for(const k of ["temperaturaMinC","temperaturaMaxC"] as const)richiedi(r,etichettaCampo("fotovoltaico",k),d?.[k],v=>FINITO(v)&&v>=-80&&v<=150);
  if (!r.mancanti.length && !r.problemi.length) {
    if(d!.temperaturaMinC!>d!.temperaturaMaxC! || d!.mpptMinV!>=d!.mpptMaxV! || d!.mpptMaxV!>d!.tensioneMaxInverterV! || d!.vmpV!>d!.vocV! || d!.impA!>d!.iscA!) r.problemi.push("Intervalli di temperatura/tensione/corrente incoerenti.");
    else {
      const n=d!.moduliSerie!, paralleli=d!.stringheParallelo!;
      const voc=n*d!.vocV!*(1+d!.coeffVocPercentoC!/100*(d!.temperaturaMinC!-25));
      const vmpFreddo=n*d!.vmpV!*(1+d!.coeffVmpPercentoC!/100*(d!.temperaturaMinC!-25));
      const vmpCaldo=n*d!.vmpV!*(1+d!.coeffVmpPercentoC!/100*(d!.temperaturaMaxC!-25));
      const corrente=d!.impA!*paralleli, corto=d!.iscA!*paralleli, potenza=n*paralleli*d!.potenzaModuloW!/1000;
      risultato(r,"Moduli collegati al MPPT",n*paralleli,"cad");risultato(r,"Potenza DC nominale",potenza,"kWp");
      risultato(r,"Voc a temperatura minima",voc,"V");risultato(r,"Vmp a temperatura minima",vmpFreddo,"V");risultato(r,"Vmp a temperatura massima",vmpCaldo,"V");
      risultato(r,"Corrente nominale MPPT",corrente,"A");risultato(r,"Corrente di corto STC",corto,"A");
      if (vmpCaldo<=0)r.problemi.push("La correzione di temperatura produce una tensione non valida: verifica i coefficienti.");
      if(n*paralleli>d!.moduliDisponibili!)r.problemi.push("I moduli collegati superano quelli disponibili dichiarati.");
      if(voc>=d!.tensioneMaxInverterV!)r.problemi.push("Voc a freddo raggiunge o supera la tensione massima dell’inverter.");
      if(vmpCaldo<d!.mpptMinV! || vmpFreddo>d!.mpptMaxV!)r.problemi.push("Il campo Vmp esce dall’intervallo MPPT dichiarato.");
      if(corrente>d!.correnteMaxMpptA! || corto>d!.cortoMaxMpptA!)r.problemi.push("Corrente di stringa/parallelo superiore al limite MPPT dichiarato.");
      if(potenza>d!.potenzaMaxDcKw!)r.problemi.push("La potenza DC supera il limite dichiarato dell’ingresso.");
    }
  }
  return chiudi(r);
}

export function calcolaDimensionamentoCasa(d?: Partial<DatiDimensionamentoCasa>) {
  return [calcolaTermicoCasa(d?.termico),calcolaRaffrescamentoCasa(d?.raffrescamento),calcolaIdronicoCasa(d?.idronico),calcolaAcsCasa(d?.acs),calcolaAriaCasa(d?.aria),calcolaElettricoCasa(d?.elettrico),calcolaFotovoltaicoCasa(d?.fotovoltaico)];
}

/** Firma serializzabile indipendente dall’ordine delle proprietà jsonb. Esclude i propri input e le conferme di computo. */
export function firmaModelloDimensionamento(valore: unknown): string {
  const testo=JSON.stringify(valore, (k,v)=>["dimensionamentoCasa","misureLavorazioni","prezziLavorazioni"].includes(k)?undefined:
    OGGETTO(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
  let h=2166136261;for(const c of testo??"")h=Math.imul(h^c.charCodeAt(0),16777619);
  return "dc1-"+(h>>>0).toString(36);
}
