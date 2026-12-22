import {it,expect,vi,afterEach} from "vitest";
import {screen,render,fireEvent,cleanup} from "@testing-library/react";
import {LavoriStanza} from "@/components/planimetrie/editor/LavoriStanza";
import {piantaCollaudoConVariante} from "../fixtures/piantaCollaudo";
import {aPlanimetria,daPlanimetria} from "@/components/planimetrie/editor/adattatore";
import {annulla,esegui,nuovaStoria} from "@/components/planimetrie/editor/storia";
import {studioVariante} from "@/lib/planimetrie/studioImmobiliare";
import {offertaVariante} from "@/lib/planimetrie/offertaVariante";
import {misureDalProgetto,vociInizialiDaPianta,confrontaComputoConPianta} from "@/lib/computo/computoDallaPianta";
import {FONTE_INDICATIVA,FONTI_VUOTE,tipoLavorazione} from "@/lib/planimetrie/prezziProposti";
import {validaPlanimetria} from "../../../shared/planimetrie/modello";
import {pacchettiValidi} from "../../../shared/planimetrie/pacchettiLocali";
import {stanzeFabbisogno} from "../../../shared/planimetrie/fabbisogno";
afterEach(cleanup);
const origine={livelloId:"pt",propostaId:"A",versione:1,titolo:"Prova",id:"demo"};
function apri(costi=true){
 const documento=piantaCollaudoConVariante(),applica=vi.fn();
 render(<LavoriStanza {...{documento,costi,applica}} chiudi={vi.fn()} livello="pt" variante="A" iniziale="l3"/>);
 return {documento,applica};
}
const clic=(name:string)=>fireEvent.click(screen.getByRole("button",{name}));
it("bagno dalla pianta alla bozza e all’offerta senza cambiare il rilievo",()=>{
 const {documento,applica}=apri();
 const prima=daPlanimetria(documento,"pt","A");
 clic("Bagno completo");clic("Bagno completo");
 fireEvent.change(screen.getByLabelText(/Prezzo unitario Fornitura pavimento/),{target:{value:"35,00"}});
 fireEvent.change(screen.getByLabelText(/Prezzo unitario Posa pavimento/),{target:{value:"15"}});
 clic("Applica al progetto");
 const storia=esegui(nuovaStoria(prima),{...prima,...applica.mock.calls[0][0]});
 expect(annulla(storia).presente).toBe(prima);
 const d=JSON.parse(JSON.stringify(aPlanimetria(storia.presente,documento,"pt","A",prima)));
 expect(d.livelli[0].fatto).toEqual(documento.livelli[0].fatto);
 expect(validaPlanimetria(d).ok).toBe(true);
 expect(daPlanimetria(d,"pt","A").pacchettiLocali?.l3.voci).toHaveLength(13);
 const righe=studioVariante(d,"A").righe.filter(r=>r.id.startsWith("pacchetto-"));
 expect(righe).toHaveLength(13);
 expect(righe.find(r=>r.id.endsWith("-fornitura"))?.quantita).toBe(8.18);
 expect(righe.find(r=>r.id.endsWith("-posa"))?.quantita).toBe(7.44);
 expect(righe.find(r=>r.id.endsWith("-idrico"))?.quantita).toBeNull();
 expect(righe.find(r=>r.id.endsWith("-smontaggio"))?.quantita).toBeNull();
 const offerta=offertaVariante(righe,{livelloId:"pt",localeId:"l3"},new Map());
 expect(offerta.righe.filter(r=>r.inclusa)).toHaveLength(2);
 expect(stanzeFabbisogno(d,"progetto:A").find(l=>l.id==="l3")?.toccata).toBe(true);
 const m=misureDalProgetto(d,origine,FONTI_VUOTE);
 const v=vociInizialiDaPianta(m,1);
 expect(v.filter(r=>r.descrizione.startsWith("Posa pavimento"))).toHaveLength(1);
 expect(confrontaComputoConPianta(v,m,1).disponibili.filter(r=>!r.soloRilievo)).toHaveLength(0);
});
it("senza prezzi, anteprima reversibile e applicazione estesa alle sole stanze interne",()=>{
 const {applica}=apri(false);
 clic("Tinteggiatura");
 expect(screen.queryByLabelText(/Prezzo unitario/)).toBeNull();
 fireEvent.click(screen.getByLabelText(/Aggiungi anche/));
 expect(applica).not.toHaveBeenCalled();
 clic("Applica al progetto");
 expect(Object.keys(applica.mock.calls[0][0].pacchettiLocali)).toHaveLength(5);
 expect(applica.mock.calls[0][0].prezziProgetto).toBeUndefined();
});
it("rispetta una posa esistente e convalida i pacchetti",()=>{
 const d=piantaCollaudoConVariante(),p=d.livelli[0].proposte[0];
 p.locali[0].finiture={pavimento:"Parquet"};
 p.forniturePavimenti={l1:{materiale:"Parquet",sfrido:5}};
 p.pacchettiLocali={l1:{voci:["posa","fornitura","rimozione"],sfrido:10}};
 const v=studioVariante(d,"A").righe.filter(r=>r.riferimento?.id==="l1");
 expect(v.filter(r=>r.pavimento)).toHaveLength(2);
 expect(v.filter(r=>r.id.startsWith("pacchetto-")).map(r=>r.id)).toEqual(["pacchetto-l1-rimozione"]);
 expect(pacchettiValidi({l1:{voci:["posa","posa"],sfrido:10}})).toBe(false);
 expect(pacchettiValidi({l1:{voci:["ignota"],sfrido:10}})).toBe(false);
 expect(pacchettiValidi({l1:{voci:["posa"],sfrido:-1}})).toBe(false);
});

it("richiede la fonte prima di confermare le quantità e conserva i riscontri dopo il salvataggio",async()=>{
 const {documento,applica}=apri();
 clic("Sanitari");
 fireEvent.click(screen.getByRole("button",{name:/Misura e listino · Rimozione sanitari/}));
 fireEvent.change(screen.getByLabelText(/Numero di elementi verificati/),{target:{value:"4"}});
 clic("Conferma nella stanza");
 expect(screen.getByRole("alert")).toHaveTextContent("come l’hai verificata");
 fireEvent.change(screen.getByLabelText(/Fonte e motivo/),{target:{value:"Rilievo firmato del bagno"}});
 fireEvent.change(screen.getByLabelText(/Prezzo per questa proposta/),{target:{value:"42,50"}});
 clic("Conferma nella stanza");
 await screen.findByText(/Misura confermata · Rilievo/);
 expect(applica).not.toHaveBeenCalled();
 clic("Applica al progetto");
 const prima=daPlanimetria(documento,"pt","A");
 const d=aPlanimetria({...prima,...applica.mock.calls[0][0]},documento,"pt","A",prima);
 expect(validaPlanimetria(d).ok).toBe(true);
 const voce=studioVariante(d,"A").righe.find(r=>r.id.endsWith("l3-smontaggio"));
 expect(voce).toMatchObject({quantita:4,prezzo:{importo:42.5},misuraConfermata:{motivo:"Rilievo firmato del bagno"}});
});

it("crea la prima variante su una copia del rilievo senza alterare le misure",()=>{
 const d=piantaCollaudoConVariante();
 d.livelli[0].proposte=[];
 const prima=daPlanimetria(d,"pt","A");
 const progetto=aPlanimetria({...prima,pacchettiLocali:{l3:{voci:["posa","fornitura"],sfrido:12}}},d,"pt","A",prima);
 expect(validaPlanimetria(progetto).ok).toBe(true);
 expect(progetto.livelli[0].fatto).toEqual(d.livelli[0].fatto);
 expect(studioVariante(progetto,"A").righe.find(r=>r.id.endsWith("l3-fornitura"))?.quantita).toBe(8.33);
});

it("con i prezzi dell’azienda le voci nascono quotate, la cifra scritta a mano vince e solo quella si salva",()=>{
 const documento=piantaCollaudoConVariante(),applica=vi.fn();
 render(<LavoriStanza {...{documento,applica}} costi fonti={FONTI_VUOTE} chiudi={vi.fn()} livello="pt" variante="A" iniziale="l3"/>);
 clic("Bagno completo");
 const posa=screen.getByLabelText(/Prezzo unitario Posa pavimento/);
 expect(posa).toHaveValue("");
 expect(posa).toHaveAttribute("placeholder","28");
 expect(screen.getAllByText(FONTE_INDICATIVA).length).toBeGreaterThan(5);
 // Restano da quotare solo le voci che si valutano sul posto.
 expect(screen.getByRole("button",{name:/^Da quotare · 3$/})).toBeTruthy();
 fireEvent.change(posa,{target:{value:"31,5"}});
 clic("Applica al progetto");
 expect(applica.mock.calls[0][0].prezziProgetto).toEqual({"pacchetto-l3-posa":{importo:31.5,unita:"m²",fonte:"Prezzo manuale di progetto",tariffa:""}});
});

it("evita la tariffa comprensiva di materiale se il pacchetto scorpora la fornitura",()=>{
 const d=piantaCollaudoConVariante(),p=d.livelli[0].proposte[0];
 p.locali[0].finiture={pavimento:"Parquet"};
 p.pacchettiLocali={l1:{voci:["posa","fornitura"],sfrido:10}};
 const v=studioVariante(d,"A").righe.filter(r=>r.riferimento?.id==="l1");
 expect(v.filter(r=>r.id==="pacchetto-l1-fornitura")).toHaveLength(1);
 // «Pavimento» comprende il materiale: qui posa e fornitura hanno ognuna la propria tariffa.
 expect(tipoLavorazione(v.find(r=>r.pavimento?.tipo==="posa")!)).toBe("posa_pavimento");
 expect(tipoLavorazione(v.find(r=>r.id==="pacchetto-l1-fornitura")!)).toBe("fornitura_pavimento");
});

it("filtra le quantità mancanti, mantiene il parziale e protegge le scelte in uscita",()=>{
 const {applica}=apri();
 clic("Bagno completo");
 const prezzo=screen.getByLabelText(/Prezzo unitario Fornitura pavimento/);
 fireEvent.change(prezzo,{target:{value:"35"}});
 clic("Da misurare · 7");
 expect(screen.queryByLabelText(/Prezzo unitario Fornitura pavimento/)).toBeNull();
 expect(screen.getByRole("status")).toHaveTextContent("286,30");
 clic("Da quotare · 12");
 expect(screen.queryByLabelText(/Prezzo unitario Fornitura pavimento/)).toBeNull();
 clic("Tutte · 13");
 clic("Annulla");
 clic("Continua a modificare");
 expect(screen.getByLabelText(/Prezzo unitario Fornitura pavimento/)).toHaveValue("35");
 expect(applica).not.toHaveBeenCalled();
});
