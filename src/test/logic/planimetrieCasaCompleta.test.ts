import {expect,it,vi} from "vitest";
import {PDFDocument,PDFPage} from "pdf-lib";
import {accodaFoglioImpianti} from "@/lib/planimetrie/tavole";
import {nuovaPlanimetria, validaPlanimetria, type Locale} from "../../../shared/planimetrie/modello";
import {predisponiImpianti} from "../../../shared/planimetrie/predisponiImpianti";
import {percorsiImpianti,quotaPunto} from "../../../shared/planimetrie/impianti";
import {calcolaQuantita} from "../../../shared/planimetrie/quantita";
import {aPlanimetria,daPlanimetria} from "@/components/planimetrie/editor/adattatore";
import {pianteDaPlanimetria} from "@/lib/planimetrie/tred";
import {meshImpianti} from "@/lib/planimetrie/tred/impianti3d";
import {salvaCalcoliCasa,risultatiCalcoliCasa} from "@/lib/planimetrie/dimensionamentoCasa";
import {firmaGeometriaComputo} from "@/lib/planimetrie/completaVoceStudio";
import {completezzaProgetto} from "@/lib/planimetrie/completezzaProgetto";
import {preparaComputoPlanimetria} from "@/lib/planimetrie/computoPlanimetriaExport";

function campione(){
 const doc=nuovaPlanimetria(),piano=doc.livelli[0];
 const locale=(id:string,destinazione:Locale["destinazione"],x:number):Locale=>({id,nome:id,destinazione,origine:"rilevata",altezza:280,
  contorno:[{x,y:0},{x:x+400,y:0},{x:x+400,y:400},{x,y:400}]});
 const stato={...piano.fatto,locali:[locale("Soggiorno","soggiorno",0),locale("Camera","camera",400),locale("Bagno","bagno",800),
  locale("Tecnico","lavanderia",1200),{...locale("Terrazzo","terrazzo",1600),aperto:true}]};
 piano.proposte=[{...stato,id:"A",nome:"Proposta"}];return doc;
}

it("posa accumulo, termostati e una VMC con quattro reti autonome, senza duplicarli",()=>{
 const doc=campione(),piano=doc.livelli[0],prima=structuredClone(doc);
 const opzioni={accumuloSanitario:true,termoregolazione:true,ventilazione:true};
 const r=predisponiImpianti(piano.proposte[0],opzioni);
 expect(r.stato.elementi.filter(e=>e.tipo==="bollitore")).toHaveLength(1);
 expect(r.stato.elementi.filter(e=>e.tipo==="termostato")).toHaveLength(4);
 expect(r.stato.elementi.filter(e=>e.tipo==="vmc")).toHaveLength(1);
 const reti=percorsiImpianti(r.stato);
 for(const linea of ["vmc_mandata","vmc_estrazione","vmc_presa_aria","vmc_espulsione"]){expect(reti.percorsi.some(p=>p.linea===linea)).toBe(true);}
 expect(predisponiImpianti(r.stato,opzioni).stato).toBe(r.stato);
 expect(doc).toEqual(prima);
 piano.proposte[0]={...r.stato,id:"A",nome:"Proposta"};
 const validazione=validaPlanimetria(doc);expect(validazione.ok,JSON.stringify(validazione)).toBe(true);
 expect(calcolaQuantita(doc)["progetto:A:impianti:ventilazione.mandata_vmc_ml"].valore).toBeGreaterThan(0);
 const mesh=meshImpianti(pianteDaPlanimetria(doc,{propostaId:"A"}).progetto);
 expect(mesh.impianti.filter(i=>i.linea.startsWith("vmc_"))).toHaveLength(4);
 expect(completezzaProgetto(doc,piano.id,"A").find(x=>x.id==="Bagno-aerazione")?.stato).toBe("presente");
 const computo=preparaComputoPlanimetria(doc,{varianteId:"A",versione:1,includiPrezzi:false});
 expect(computo.capitoli.flatMap(c=>c.righe).some(r=>r.descrizione==="Unità VMC con recupero")).toBe(true);
});

it("senza terminali esterni la VMC resta incompleta e non sostituisce l’aerazione del bagno",()=>{
 const doc=campione(),piano=doc.livelli[0];piano.proposte[0].locali=piano.proposte[0].locali.filter(l=>l.destinazione!=="terrazzo");
 const r=predisponiImpianti(piano.proposte[0],{generatore:"nessuno",climatizzazione:false,ventilazione:true});
 piano.proposte[0]={...r.stato,id:"A",nome:"Proposta"};
 expect(percorsiImpianti(r.stato).mancano).toEqual(expect.arrayContaining(["presa_aria_esterna","espulsione_aria"]));
 expect(completezzaProgetto(doc,piano.id,"A").find(x=>x.id==="Bagno-aerazione")?.stato).toBe("da_verificare");
});

it("rispetta le quote dei terminali VMC nei dislivelli e nelle calate 3D",()=>{
 const doc=campione(),piano=doc.livelli[0],p=piano.proposte[0];
 const oggetto=(id:string,tipo:string,x:number,h:number)=>({id,tipo,posizione:{x,y:100},larghezza:20,profondita:20,altezza:h,rotazione:0,stato:"nuovo" as const,origine:"rilevata" as const});
 p.elementi=[oggetto("macchina","vmc",100,245),oggetto("bocchetta","bocchetta_vmc_mandata",200,225),oggetto("esterna","presa_aria_esterna",300,220),oggetto("espulsione","espulsione_aria",350,230)];
 expect(quotaPunto("vmc")).toBe(245);expect(quotaPunto("termostato",170)).toBe(170);
 const percorsi=percorsiImpianti(p).percorsi;
 expect(percorsi.find(r=>r.linea==="vmc_mandata")!.lunghezzaCm).toBe(120);
 expect(percorsi.find(r=>r.linea==="vmc_presa_aria")!.lunghezzaCm).toBe(225);
 const mesh=meshImpianti(pianteDaPlanimetria(doc,{propostaId:"A"}).progetto);
 const vertici=mesh.mesh.filter(m=>m.id.startsWith("impianto:vmc_")).flatMap(m=>m.posizioni.filter((_,i)=>i%3===1));
 expect(Math.min(...vertici)).toBeGreaterThan(2.1);
 expect(Math.max(...vertici)).toBeLessThan(2.6);
});

it("salva i calcoli senza cambiare geometria, sopravvive all’editor e li invalida dopo una modifica",()=>{
 const doc=campione(),piano=doc.livelli[0],firma=firmaGeometriaComputo(piano,piano.proposte[0]);
 const nuovo=salvaCalcoliCasa(doc,piano.id,"A",{schema:1,fonte:"Ipotesi esplicite di collaudo",aggiornatoIl:"2026-11-28",
  termico:{metodo:"specifico",superficieMq:80,caricoSpecificoWmq:50,potenzaGeneratoreKw:5}});
 expect(nuovo.livelli[0].proposte[0].locali).toBe(piano.proposte[0].locali);
 expect(firmaGeometriaComputo(nuovo.livelli[0],nuovo.livelli[0].proposte[0])).toBe(firma);
 expect(risultatiCalcoliCasa(nuovo,piano.id,"A").scaduti).toBe(false);
 const pianta=daPlanimetria(nuovo,piano.id,"A"),riaperto=aPlanimetria(pianta,nuovo,piano.id,"A",pianta);
 expect(riaperto.livelli[0].proposte[0].dimensionamentoCasa).toEqual(nuovo.livelli[0].proposte[0].dimensionamentoCasa);
 expect(validaPlanimetria(JSON.parse(JSON.stringify(riaperto))).ok).toBe(true);
 const cambiato=structuredClone(nuovo);cambiato.livelli[0].proposte[0].locali[0].altezza=300;
 expect(risultatiCalcoliCasa(cambiato,piano.id,"A").scaduti).toBe(true);
});

it("porta le legende lunghe su pagine aggiuntive senza perdere le potenze o scriverle sotto il margine",async()=>{
 const doc=campione(),stato=doc.livelli[0].proposte[0];
 stato.elementi=Array.from({length:65},(_,i)=>({id:"sp-"+i,tipo:"split",posizione:{x:20+i*2,y:30},larghezza:90,profondita:25,
  altezza:220,rotazione:0,stato:"nuovo" as const,origine:"stimata" as const,potenzaKw:1}));
 const scrivi=vi.spyOn(PDFPage.prototype,"drawText");
 try{
  const risultato=await accodaFoglioImpianti(null,stato,{ambito:"reti",formato:"A4",intestazione:"Collaudo legenda estesa"});
  expect(risultato).not.toBeNull();
  const pdf=await PDFDocument.load(risultato!.dati);expect(pdf.getPageCount()).toBeGreaterThan(1);
  const potenze=scrivi.mock.calls.filter(([t])=>t.includes("potenza dichiarata"));
  expect(potenze).toHaveLength(65);
  expect(potenze.every(([,o])=>o!.y!>=40)).toBe(true);
 }finally{scrivi.mockRestore();}
});
