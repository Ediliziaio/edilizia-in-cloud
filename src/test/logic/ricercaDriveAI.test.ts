import {describe,expect,it} from "vitest";
import {buildMediaLibraryItem,creaRicercaDrive} from "@/lib/mediaLibrary";
import {interpretaDrive,risultatiDriveAI,trovaCommesseDrive} from "@/lib/ricercaDriveAI";
const oggi=new Date("2026-12-15T12:00Z");
const items=["DDT 50000.pdf","Preventivo.pdf","Verbale.docx","Rilievo.jpg","DDT 121.pdf"].map((fileName,i)=>buildMediaLibraryItem({
  id:String(i),source:"attachment",fileName,linkedEntityTable:"orders",linkedEntityId:i===4?"b":"a",
  linkedEntityLabel:i===4?"Commessa C0001":"Commessa C0249",createdAt:i===4?"2026-12-13":"2026-11-02",
}));
const cerca=creaRicercaDrive(items,"","recenti");
describe("Ricerca Drive in linguaggio naturale",()=>{
  it.each([
    ["Mostrami i documenti di trasporto della commessa C0249","0"],
    ["Mostra le bolle di novembre 2026","0"],
    ["Preventivi PDF del mese scorso","1"],
    ["Foto del cantiere C0249","3"],
    ["DDT di questo mese","4"],
    ["i verbali di novembre della commessa C0249","2"],
    ["Preventivi di ottobre",""],
    ["Mostra tutti i documenti",""],
  ])("%s",(frase,attesi)=>{
    expect(risultatiDriveAI(cerca,interpretaDrive(frase,oggi)).map(i=>i.id).join(",")).toBe(attesi);
  });
  it("limita i collegamenti semantici a tabella, autorizzazioni e filtri attivi",()=>{
    const piano=interpretaDrive("DDT del rifacimento tetto",oggi);
    const risultato=risultatiDriveAI(cerca,piano,[
      {entity_type:"order",entity_id:"a"},{entity_type:"order",entity_id:"invisibile"},
      {entity_type:"opportunity",entity_id:"b"},{entity_type:"order",entity_id:"a"}
    ]);
    expect(risultato.map(i=>i.id)).toEqual(["0"]);
  });
  it("la ricerca locale rimane operativa con servizio indisponibile",()=>{
    expect(risultatiDriveAI(cerca,interpretaDrive("DDT C0001"),[]).map(i=>i.id)).toEqual(["4"]);
  });
  it("trova l'ultimo allegato tra 50000 file e mantiene l'ordine",()=>{
    const test=Array.from({length:50000},(_,i)=>({...items[0],id:String(i),fileName:"DDT "+(i+1)+".pdf",linkedEntityLabel:"Commessa C"+String(i%250).padStart(4,"0")}));
    const indice=creaRicercaDrive(test,"","recenti");
    const esiti=risultatiDriveAI(indice,interpretaDrive("mostrami i documenti di trasporto della commessa C0249"));
    expect(esiti.length).toBe(200);
    expect(esiti.at(-1)?.fileName).toBe("DDT 50000.pdf");
  },60000);
});

it("riconosce sinonimi nelle descrizioni delle sole commesse visibili",()=>{
  const collegate=trovaCommesseDrive("rifacimento tetto",[
    {id:"a",description:"Ristrutturazione copertura"},
    {id:"b",work_description:"Ristrutturazione infissi"},
    {id:null,work_description:"Rifacimento tetto"},
  ]);
  expect(collegate).toEqual([{entity_type:"order",entity_id:"a"}]);
  expect(risultatiDriveAI(cerca,interpretaDrive("DDT rifacimento tetto"),collegate).map(f=>f.id)).toEqual(["0"]);
});
