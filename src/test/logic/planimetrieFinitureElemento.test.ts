import { expect, it } from "vitest";
import { aPlanimetria, piantaVuota } from "@/components/planimetrie/editor/adattatore";
import { aggiungiStanzaDaMisure } from "@/components/planimetrie/editor/comandi";
import { CATALOGO_ARREDI_3D } from "@/components/planimetrie/editor/catalogo";
import { tipoElemento } from "@/lib/planimetrie/esporta/adattatore";
import { formeSimbolo } from "@/lib/planimetrie/esporta/simboli";
import { DISPOSITIVI_SICUREZZA, FINITURE_ELEMENTI, misuraDotazione } from "../../../shared/planimetrie/accessoriParete";
import { fabbisognoMateriali } from "../../../shared/planimetrie/fabbisogno";
import { studioVariante } from "@/lib/planimetrie/studioImmobiliare";
import { costruisciScena } from "@/lib/planimetrie/tred/scena";
import { pianteDaPlanimetria } from "@/lib/planimetrie/tred/adattatore";
import { percorsiDaElementi } from "../../../shared/planimetrie/impianti";

it("calcola la superficie e i metri delle finiture disegnate sia nel computo sia nella distinta, con la loro geometria nel modello",()=>{
  const doc=aPlanimetria(aggiungiStanzaDaMisure(piantaVuota(),500,400,{nome:"Studio",destinazione:"studio"}).pianta);
  const livello=doc.livelli[0],locale=livello.fatto.locali[0];
  const p={...structuredClone(livello.fatto),id:"A",nome:"Finiture"};
  p.elementi=FINITURE_ELEMENTI.map(a=>({...a,id:a.tipo,localeId:locale.id,posizione:locale.contorno[0],rotazione:0,stato:"nuovo",origine:"rilevata"}));
  livello.proposte=[p];
  const computo=studioVariante(doc,"A").righe;
  const fabbisogno=fabbisognoMateriali(doc,"progetto:A");
  const pianta=pianteDaPlanimetria(doc,{livelloId:livello.id,propostaId:"A"}).progetto;
  const scena=costruisciScena(pianta,{soffitto:true});
  for (const a of FINITURE_ELEMENTI) {
    expect(CATALOGO_ARREDI_3D).toContainEqual(a);
    expect(tipoElemento(a.tipo)).toBe(a.tipo);
    expect(formeSimbolo(a.tipo,a.larghezza,a.profondita).length).toBeGreaterThan(2);
    const m=misuraDotazione(a),r=computo.find(r=>r.id.startsWith("accessorio:"+a.tipo))!,f=fabbisogno.find(r=>r.id==="accessorio-"+a.tipo)!;
    expect(r.unita).toBe(m.unita);expect(r.quantita).toBeCloseTo(m.quantita,2);
    expect(f.unita).toBe(m.unita);expect(f.quantita).toBeCloseTo(m.quantita,2);
    expect(scena.mesh.some(e=>e.riferimento===a.tipo)).toBe(true);
  }
  expect(costruisciScena(pianta,{soffitto:false}).mesh.some(e=>e.riferimento==="controsoffitto")).toBe(false);
});

it("calcola un singolo circuito cappa per la cucina con cappa integrata",()=>{
  const e=["quadro_elettrico","cucina","cappa_integrata"].map((tipo,i)=>({id:tipo,tipo,posizione:{x:60+i*20,y:60}}));
  const contorno=[{x:0,y:0},{x:500,y:0},{x:500,y:500},{x:0,y:500}];
  const circuito=percorsiDaElementi(e,[{contorno}]).percorsi.filter(r=>r.circuito==="cappa");
  expect(circuito).toHaveLength(1);
  expect(circuito[0].aId).toBe("cappa_integrata");
});

it("posa ogni dispositivo di sicurezza su richiesta e lo computa una volta a corpo", () => {
  const doc = aPlanimetria(aggiungiStanzaDaMisure(piantaVuota(),500,400,{nome:"Studio",destinazione:"studio"}).pianta);
  const piano = doc.livelli[0], locale = piano.fatto.locali[0];
  const proposta = { ...structuredClone(piano.fatto), id: "A", nome: "Dotazioni" };
  piano.proposte = [proposta];
  expect(studioVariante(doc,"A").righe.some(r => r.fase === "Impianti di sicurezza")).toBe(false);
  proposta.elementi = DISPOSITIVI_SICUREZZA.map((d,i) => ({ ...d, id:d.tipo, localeId:locale.id, posizione:{x:100+i*50,y:100}, rotazione:25, stato:"nuovo", origine:"rilevata" }));
  const disegno = costruisciScena(pianteDaPlanimetria(doc,{livelloId:piano.id,propostaId:"A"}).progetto, {});
  const righe = studioVariante(doc,"A").righe.filter(r => r.fase === "Impianti di sicurezza");
  expect(righe).toHaveLength(DISPOSITIVI_SICUREZZA.length);
  for (const d of DISPOSITIVI_SICUREZZA) {
    expect(CATALOGO_ARREDI_3D).toContainEqual(d);
    expect(tipoElemento(d.tipo)).toBe(d.tipo);
    expect(formeSimbolo(d.tipo,d.larghezza,d.profondita).length).toBeGreaterThan(2);
    expect(righe.find(r => r.descrizione === d.nome)).toMatchObject({unita:"cad",quantita:1});
    expect(disegno.mesh.filter(m => m.riferimento === d.tipo).length).toBeGreaterThan(1);
  }
});
