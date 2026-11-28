import { describe, expect, it } from "vitest";
import {
  calcolaAcsCasa,calcolaAriaCasa,calcolaDimensionamentoCasa,calcolaElettricoCasa,calcolaFotovoltaicoCasa,
  calcolaIdronicoCasa,calcolaRaffrescamentoCasa,calcolaTermicoCasa,firmaModelloDimensionamento,righeInputDimensionamento,verificaDatiDimensionamentoCasa,
  type DatiDimensionamentoCasa,type DatiElettricoCasa,type DatiFotovoltaicoCasa,
} from "../../../shared/planimetrie/dimensionamentoCasa";

const elettrico:DatiElettricoCasa={fasi:1,tensioneV:230,potenzaAssorbitaKw:3.68,contemporaneitaPercento:100,cosPhi:1,
  lunghezzaM:25,sezioneMm2:2.5,resistivitaOperativaOhmMm2M:.0225,reattanzaOhmKm:0,portataAmmissibileA:25,interruttoreA:20,cadutaMassimaPercento:4};
const fv:DatiFotovoltaicoCasa={moduliSerie:8,stringheParallelo:1,moduliDisponibili:8,vocV:40,vmpV:33,iscA:14,impA:13,potenzaModuloW:430,
  coeffVocPercentoC:-.25,coeffVmpPercentoC:-.3,temperaturaMinC:-10,temperaturaMaxC:70,tensioneMaxInverterV:500,
  mpptMinV:150,mpptMaxV:450,correnteMaxMpptA:20,cortoMaxMpptA:25,potenzaMaxDcKw:5};
const valore=(r:ReturnType<typeof calcolaTermicoCasa>,nome:string)=>r.risultati.find(x=>x.nome===nome)!.valore;

describe("calcoli casa con ipotesi dichiarate",()=>{
  it("con dati vuoti non produce potenze né assume valori di progetto",()=>{
    for(const r of calcolaDimensionamentoCasa()){
      expect(r.stato).toBe("incompleto");expect(r.mancanti.length).toBeGreaterThan(0);expect(r.risultati).toEqual([]);
    }
  });
  it("calcola carico specifico e confronta una potenza generatore insufficiente",()=>{
    const r=calcolaTermicoCasa({metodo:"specifico",superficieMq:100,caricoSpecificoWmq:60,potenzaGeneratoreKw:5});
    expect(valore(r,"Carico termico preliminare")).toBe(6);expect(valore(r,"Margine del generatore dichiarato")).toBe(-1);
    expect(r.stato).toBe("da_rivedere");
  });
  it("somma involucro, ponti e ventilazione con recupero senza inventare il clima",()=>{
    const r=calcolaTermicoCasa({metodo:"involucro",superfici:[{nome:"Parete",superficieMq:100,trasmittanzaWmqK:.3},{nome:"Vetri",superficieMq:50,trasmittanzaWmqK:1.2}],
      temperaturaInternaC:20,temperaturaEsternaC:-10,dispersioniPontiWK:10,volumeM3:250,ricambiOra:.5,recuperoPercento:80});
    expect(r.stato).toBe("calcolato");expect(valore(r,"Carico termico preliminare")).toBeCloseTo(3.255,10);
    expect(calcolaTermicoCasa({metodo:"involucro"}).stato).toBe("incompleto");
  });
  it("impedisce il calcolo invernale con salto climatico invertito",()=>{
    expect(calcolaTermicoCasa({metodo:"involucro",superfici:[{nome:"Parete",superficieMq:100,trasmittanzaWmqK:.3}],temperaturaInternaC:20,
      temperaturaEsternaC:30,dispersioniPontiWK:0,volumeM3:250,ricambiOra:.5,recuperoPercento:0}).stato).toBe("da_rivedere");
  });
  it("somma sensibile e latente da carichi estivi dichiarati, senza assumerli dalla sola superficie",()=>{
    const r=calcolaRaffrescamentoCasa({superficieMq:80,caricoSensibileWmq:60,caricoLatenteWmq:15,potenzaFrigoriferaKw:7});
    expect(r.stato).toBe("calcolato");expect(valore(r,"Carico frigorifero sensibile")).toBeCloseTo(4.8,10);
    expect(valore(r,"Carico frigorifero latente")).toBeCloseTo(1.2,10);expect(valore(r,"Carico frigorifero totale")).toBe(6);
    expect(calcolaRaffrescamentoCasa({superficieMq:80}).stato).toBe("incompleto");
    expect(calcolaRaffrescamentoCasa({superficieMq:80}).risultati).toEqual([]);
  });
  it("confronta la potenza frigorifera scelta e salva una scelta insufficiente per il riesame",()=>{
    const dati:DatiDimensionamentoCasa={schema:1,fonte:"Carichi estivi dichiarati",aggiornatoIl:"2026-11-28",raffrescamento:{superficieMq:80,caricoSensibileWmq:60,caricoLatenteWmq:15,potenzaFrigoriferaKw:5}};
    const r=calcolaRaffrescamentoCasa(dati.raffrescamento);
    expect(r.stato).toBe("da_rivedere");expect(valore(r,"Margine frigorifero dichiarato")).toBe(-1);
    expect(verificaDatiDimensionamentoCasa(dati)).toEqual([]);
    expect(verificaDatiDimensionamentoCasa({...dati,raffrescamento:{potenzaFrigoriferaKw:-1}})).not.toEqual([]);
    expect(verificaDatiDimensionamentoCasa({...dati,raffrescamento:{caricoSensibileWmq:0,caricoLatenteWmq:0}})).toEqual([]);
    expect(righeInputDimensionamento(dati)).toContainEqual(expect.objectContaining({sezione:"raffrescamento",nome:"Carico latente dichiarato",valore:15,unita:"W/m²"}));
  });
  it("porta kW e salto acqua a litri/ora e diametro interno, non diametro commerciale",()=>{
    const r=calcolaIdronicoCasa({potenzaKw:10,deltaTK:5,velocitaMS:.5});
    expect(r.stato).toBe("calcolato");expect(valore(r,"Portata acqua")).toBeCloseTo(36000/20.93,8);
    expect(valore(r,"Diametro interno equivalente")).toBeCloseTo(34.881,2);
  });
  it("espone un accumulo ideale ACS e l'energia del prelievo dichiarato",()=>{
    const r=calcolaAcsCasa({persone:4,litriPersonaGiorno:50,temperaturaFreddaC:10,temperaturaUsoC:40,temperaturaAccumuloC:60,ripristinoOre:2,volumeSceltoLitri:100});
    expect(valore(r,"Accumulo ideale equivalente")).toBe(120);expect(valore(r,"Energia termica del prelievo")).toBeCloseTo(6.976666667,8);
    expect(valore(r,"Potenza ideale per ripristino")).toBeCloseTo(3.488333333,8);expect(r.stato).toBe("da_rivedere");
    expect(calcolaAcsCasa({persone:4,litriPersonaGiorno:50,temperaturaFreddaC:40,temperaturaUsoC:10,temperaturaAccumuloC:60,ripristinoOre:2}).risultati).toEqual([]);
  });
  it("ricava portata e sezione VMC dal ricambio dichiarato",()=>{
    const r=calcolaAriaCasa({volumeM3:100,ricambiOra:.5,velocitaMS:2,portataSceltaM3h:40});
    expect(valore(r,"Portata di ricambio")).toBe(50);expect(valore(r,"Sezione utile del canale")).toBeCloseTo(69.44444444,7);
    expect(valore(r,"Diametro interno equivalente")).toBeCloseTo(94.031597,5);expect(r.stato).toBe("da_rivedere");
  });
  it("verifica monofase con andata/ritorno e un limite di caduta scelto",()=>{
    const r=calcolaElettricoCasa(elettrico);
    expect(r.stato).toBe("calcolato");expect(valore(r,"Corrente di impiego")).toBeCloseTo(16,10);
    expect(valore(r,"Caduta di tensione")).toBeCloseTo(7.2,10);expect(valore(r,"Caduta relativa")).toBeCloseTo(100*7.2/230,10);
    expect(calcolaElettricoCasa({...elettrico,cadutaMassimaPercento:3}).stato).toBe("da_rivedere");
  });
  it("trifase equilibrata utilizza tensione concatenata e fattore radice di tre",()=>{
    const r=calcolaElettricoCasa({...elettrico,fasi:3,tensioneV:400,potenzaAssorbitaKw:Math.sqrt(3)*400*16/1000});
    expect(valore(r,"Corrente di impiego")).toBeCloseTo(16,10);expect(valore(r,"Caduta di tensione")).toBeCloseTo(Math.sqrt(3)*16*.225,10);
  });
  it("somma wallbox e carico base, segnala protezione e disponibilità insufficienti",()=>{
    const r=calcolaElettricoCasa({...elettrico,potenzaWallboxKw:7.36,disponibilitaKw:6});
    expect(valore(r,"Potenza elettrica contemporanea")).toBeCloseTo(11.04,10);expect(valore(r,"Corrente di impiego")).toBeCloseTo(48,10);
    expect(r.problemi.some(x=>x.includes("Ib ≤ In ≤ Iz"))).toBe(true);expect(r.problemi.some(x=>x.includes("potenza disponibile"))).toBe(true);
  });
  it("rifiuta valori non finiti, zero nei divisori, unità non valide e fattori fuori campo",()=>{
    for(const n of [NaN,Infinity,-1,0])expect(calcolaIdronicoCasa({potenzaKw:10,deltaTK:n,velocitaMS:.5}).stato).toBe("da_rivedere");
    for(const n of [0,1.01,-.5,NaN])expect(calcolaElettricoCasa({...elettrico,cosPhi:n}).risultati).toEqual([]);
    expect(calcolaElettricoCasa({...elettrico,fasi:2 as 1}).stato).toBe("da_rivedere");
  });
  it("corregge Voc a freddo e Vmp a caldo, con correnti indipendenti dalla serie",()=>{
    const r=calcolaFotovoltaicoCasa(fv);
    expect(r.stato).toBe("calcolato");expect(valore(r,"Potenza DC nominale")).toBe(3.44);
    expect(valore(r,"Voc a temperatura minima")).toBeCloseTo(348,8);expect(valore(r,"Vmp a temperatura massima")).toBeCloseTo(228.36,8);
    expect(valore(r,"Corrente nominale MPPT")).toBe(13);
  });
  it("blocca sovratensione fredda e paralleli oltre limite corrente o numero moduli",()=>{
    const r=calcolaFotovoltaicoCasa({...fv,tensioneMaxInverterV:340,mpptMaxV:330,stringheParallelo:2});
    expect(r.stato).toBe("da_rivedere");expect(r.problemi.some(p=>p.includes("Voc a freddo"))).toBe(true);
    expect(r.problemi.some(p=>p.includes("Corrente"))).toBe(true);expect(r.problemi.some(p=>p.includes("moduli collegati"))).toBe(true);
    expect(calcolaFotovoltaicoCasa({...fv,coeffVocPercentoC:undefined}).stato).toBe("incompleto");
  });
  it("persiste input completi o parziali in JSON e rileva schemi o valori malformati",()=>{
    const d:DatiDimensionamentoCasa={schema:1,fonte:"Rilievo e schede",aggiornatoIl:"2026-11-28",elettrico,fotovoltaico:fv};
    expect(verificaDatiDimensionamentoCasa(d)).toEqual([]);const copia=JSON.parse(JSON.stringify(d));
    expect(calcolaDimensionamentoCasa(copia)).toEqual(calcolaDimensionamentoCasa(d));
    expect(verificaDatiDimensionamentoCasa({...d,elettrico:{...elettrico,cosPhi:NaN}})).not.toEqual([]);
    expect(verificaDatiDimensionamentoCasa({...d,termico:{metodo:"altro"}})).not.toEqual([]);
    expect(verificaDatiDimensionamentoCasa({...d,fonte:""})).not.toEqual([]);
  });
  it("la firma è stabile su jsonb e ignora solo i dati che non cambiano la geometria",()=>{
    const a={a:1,z:{y:2,x:3},dimensionamentoCasa:{fonte:"a"},misureLavorazioni:{x:1}};
    const b={z:{x:3,y:2},a:1,dimensionamentoCasa:{fonte:"b"},misureLavorazioni:{x:2}};
    expect(firmaModelloDimensionamento(a)).toBe(firmaModelloDimensionamento(b));
    expect(firmaModelloDimensionamento({...a,a:2})).not.toBe(firmaModelloDimensionamento(a));
  });
  it("espone ipotesi auditabili con nomi umani, unità e valori zero senza modificare la sorgente",()=>{
    const d:DatiDimensionamentoCasa={schema:1,fonte:"Rilievo",aggiornatoIl:"2026-11-28",elettrico,
      termico:{metodo:"involucro",dispersioniPontiWK:0,superfici:[{nome:"Parete nord",superficieMq:30,trasmittanzaWmqK:.3}]}};
    const prima=structuredClone(d),r=righeInputDimensionamento(d);
    expect(r).toContainEqual({sezione:"elettrico",nome:"Fasi della linea",valore:"Monofase",unita:""});
    expect(r).toContainEqual({sezione:"termico",nome:"Parete nord · superficie",valore:30,unita:"m²"});
    expect(r).toContainEqual(expect.objectContaining({sezione:"termico",nome:"Ponti termici complessivi, 0 se esclusi",valore:0,unita:"W/K"}));
    expect(r.some(x=>/potenzaAssorbitaKw|dispersioniPontiWK/.test(x.nome))).toBe(false);
    expect(d).toEqual(prima);
    expect(verificaDatiDimensionamentoCasa({...d,aggiornatoIl:"2026-02-30"})).not.toEqual([]);
    expect(verificaDatiDimensionamentoCasa({...d,elettrico:{...elettrico,fasi:2}})).not.toEqual([]);
  });
  it.each([
    ["elettrico","potenzaWallboxKw",-1],
    ["elettrico","disponibilitaKw",-6],
    ["acs","volumeSceltoLitri",-10],
    ["aria","portataSceltaM3h",-100],
    ["termico","potenzaGeneratoreKw",-5],
  ] as const)("valida il dominio di %s.%s anche nella sezione parziale",(sezione,campo,valore)=>{
    const dati={schema:1,fonte:"Test dominio",aggiornatoIl:"2026-11-28",[sezione]:{...(sezione==="termico"?{metodo:"specifico"}:{}),[campo]:valore}};
    expect(verificaDatiDimensionamentoCasa(dati).some(p=>p.includes("Valore non valido"))).toBe(true);
    const esito=calcolaDimensionamentoCasa(dati as DatiDimensionamentoCasa).find(r=>r.id===sezione)!;
    expect(esito.stato).toBe("da_rivedere");expect(esito.risultati).toEqual([]);
  });
  it("controlla ogni numero fornito senza dipendere da altri campi o dal completamento del calcolo",()=>{
    const campi:Record<string,string[]>={
      termico:["superficieMq","caricoSpecificoWmq","temperaturaInternaC","temperaturaEsternaC","dispersioniPontiWK","volumeM3","ricambiOra","recuperoPercento","potenzaGeneratoreKw"],
      raffrescamento:["superficieMq","caricoSensibileWmq","caricoLatenteWmq","potenzaFrigoriferaKw"],
      idronico:["potenzaKw","deltaTK","velocitaMS"],
      acs:["persone","litriPersonaGiorno","temperaturaFreddaC","temperaturaUsoC","temperaturaAccumuloC","ripristinoOre","volumeSceltoLitri"],
      aria:["volumeM3","ricambiOra","velocitaMS","portataSceltaM3h"],
      elettrico:["fasi","tensioneV","potenzaAssorbitaKw","potenzaWallboxKw","contemporaneitaPercento","cosPhi","lunghezzaM","sezioneMm2","resistivitaOperativaOhmMm2M","reattanzaOhmKm","portataAmmissibileA","interruttoreA","cadutaMassimaPercento","disponibilitaKw"],
      fotovoltaico:["moduliSerie","stringheParallelo","moduliDisponibili","vocV","vmpV","iscA","impA","potenzaModuloW","coeffVocPercentoC","coeffVmpPercentoC","temperaturaMinC","temperaturaMaxC","tensioneMaxInverterV","mpptMinV","mpptMaxV","correnteMaxMpptA","cortoMaxMpptA","potenzaMaxDcKw"],
    };
    for(const [sezione,lista] of Object.entries(campi))for(const campo of lista)for(const valore of [NaN,Infinity,-Infinity,1e13,"3",null]){
      const dati={schema:1,fonte:"Test",aggiornatoIl:"2026-11-28",[sezione]:{...(sezione==="termico"?{metodo:"specifico"}:{}),[campo]:valore}};
      expect(verificaDatiDimensionamentoCasa(dati),sezione+"."+campo+"="+String(valore)).not.toEqual([]);
    }
  });
  it("consente zero solo nei campi che lo prevedono e conserva temperature e coefficienti con segno",()=>{
    const base={schema:1,fonte:"Test",aggiornatoIl:"2026-11-28"};
    expect(verificaDatiDimensionamentoCasa({...base,termico:{metodo:"involucro",temperaturaInternaC:0,temperaturaEsternaC:-10,dispersioniPontiWK:0,ricambiOra:0,recuperoPercento:0},
      acs:{temperaturaFreddaC:0},elettrico:{potenzaAssorbitaKw:0,potenzaWallboxKw:0,reattanzaOhmKm:0},fotovoltaico:{coeffVocPercentoC:-.25,coeffVmpPercentoC:0,temperaturaMinC:-20,temperaturaMaxC:0}})).toEqual([]);
    for(const [sezione,campo] of [["termico","potenzaGeneratoreKw"],["acs","volumeSceltoLitri"],["aria","portataSceltaM3h"],["idronico","deltaTK"],["elettrico","disponibilitaKw"],["fotovoltaico","moduliSerie"]])
      expect(verificaDatiDimensionamentoCasa({...base,[sezione]:{...(sezione==="termico"?{metodo:"specifico"}:{}),[campo]:0}})).not.toEqual([]);
    expect(verificaDatiDimensionamentoCasa({...base,acs:{temperaturaFreddaC:-1}})).not.toEqual([]);
    expect(verificaDatiDimensionamentoCasa({...base,fotovoltaico:{coeffVocPercentoC:.25}})).not.toEqual([]);
  });
  it("salva le scelte positive insufficienti come ipotesi da riesaminare",()=>{
    const d:DatiDimensionamentoCasa={schema:1,fonte:"Schede e rilievo",aggiornatoIl:"2026-11-28",
      termico:{metodo:"specifico",superficieMq:100,caricoSpecificoWmq:60,potenzaGeneratoreKw:2},
      acs:{persone:4,litriPersonaGiorno:50,temperaturaFreddaC:10,temperaturaUsoC:40,temperaturaAccumuloC:60,ripristinoOre:2,volumeSceltoLitri:50},
      aria:{volumeM3:100,ricambiOra:.5,velocitaMS:2,portataSceltaM3h:20},elettrico:{...elettrico,disponibilitaKw:1}};
    expect(verificaDatiDimensionamentoCasa(d)).toEqual([]);
    expect(calcolaDimensionamentoCasa(d).filter(r=>["termico","acs","aria","elettrico"].includes(r.id)).every(r=>r.stato==="da_rivedere")).toBe(true);
  });
});
