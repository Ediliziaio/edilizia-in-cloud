import {useState} from "react";
import {describe,it,expect,vi,afterEach} from "vitest";
import {render,screen,fireEvent,cleanup,waitFor} from "@testing-library/react";
import {FvDisegnoPreventivo} from "../../components/fotovoltaico/FvDisegnoPreventivo";
import FvEditorTetto from "../../components/fotovoltaico/tetto/FvEditorTetto";
import { pianoDaMappaFv } from "../../components/fotovoltaico/tetto/mappaGeometria";
import {creaDisegnoTetto,disponiModuliAutomaticamente,type DisegnoCommercialeFv} from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({effectiveCompany:{id:"company-test"}})}));
vi.mock("@/components/fotovoltaico/tetto/VistaTettoReale3D",()=>({VistaReale:({pannelli}:{pannelli:unknown[]})=><div role="img" aria-label="Vista 3D del tetto">{pannelli.length} moduli in 3D</div>}));
const archivio={salva:vi.fn(async()=>{}),leggi:vi.fn(async()=>{throw Error("Rilievo non disponibile nell’azienda");})};
afterEach(()=>{cleanup();vi.clearAllMocks();});
function Simulazione({readonly=false,rilievo=false,capannone=false}:{readonly?:boolean;rilievo?:boolean;capannone?:boolean}){const [p,setP]=useState<DisegnoCommercialeFv>(()=>({...disponiModuliAutomaticamente(creaDisegnoTetto("due_falde"),12),...(rilievo?{rilievo:{versione:1 as const,id:"rilievo-assente",nome:"Tetto cliente"}}:{})}));return <><FvEditorTetto value={p} onChange={setP} archivio={archivio} modulo={p.modulo} potenzaModuloW={450} quantitaIniziale={12} modificabile={!readonly} consentiCapannone={capannone}/><output aria-label="Moduli confermati">{p.pannelli.length}</output><output aria-label="Altezza salvata">{p.schema3d?.altezza??8}</output></>;}
describe("Editor completo nel preventivatore di produzione",()=>{
 it("passa da 2D a 3D e modifica l’altezza mantenendo moduli, poi riapre la stessa posa",async()=>{render(<Simulazione/>);await screen.findByRole("button",{name:"Vista 3D"});expect(screen.getByRole("button",{name:"Pianta e posa"})).toBeTruthy();fireEvent.click(screen.getByRole("button",{name:"Vista 3D"}));expect(screen.getByRole("img",{name:"Vista 3D del tetto"})).toHaveTextContent("12 moduli");fireEvent.change(screen.getByLabelText("Altezza gronda (m)"),{target:{value:"18"}});expect(screen.getByLabelText("Altezza salvata")).toHaveTextContent("18");expect(screen.getByLabelText("Moduli confermati")).toHaveTextContent("12");fireEvent.click(screen.getByRole("button",{name:"Pianta e posa"}));expect(screen.getByRole("button",{name:"Modulo 1"})).toBeTruthy();});
 it("offre confronto pose e importazione senza strumenti industriali nel residenziale",async()=>{render(<Simulazione/>);await screen.findByRole("button",{name:"Vista 3D"});for(const name of ["Confronta pose","Rilievo e altezza"])expect(screen.getByRole("button",{name})).toBeTruthy();expect(screen.queryByRole("button",{name:"Capannone"})).toBeNull();expect(screen.queryByRole("button",{name:"Foto sul tetto"})).toBeNull();expect(screen.queryByText(/Delft/)).toBeNull();fireEvent.click(screen.getByRole("button",{name:"Rilievo e altezza"}));expect(screen.getByLabelText("Ortofoto cliente")).toBeTruthy();expect(screen.getByText(/archivio privato dell’azienda/)).toBeTruthy();});
 it("mantiene visualizzabile il 3D in sola lettura senza consentire cambi di quote",async()=>{render(<Simulazione readonly/>);await screen.findByRole("button",{name:"Vista 3D"});fireEvent.click(screen.getByRole("button",{name:"Vista 3D"}));expect(screen.getByRole("img",{name:"Vista 3D del tetto"})).toBeTruthy();expect(screen.getByLabelText("Altezza gronda (m)")).toBeDisabled();});
 it("non sostituisce un rilievo mancante con un campione di un altro edificio",async()=>{render(<Simulazione rilievo/>);await waitFor(()=>expect(screen.getByText(/Rilievo non disponibile nell’azienda/)).toBeTruthy());expect(screen.queryByText(/Delft/)).toBeNull();});
});


it("riallinea la quantità della barra quando arriva un nuovo tetto, senza sovrascrivere una richiesta non applicata",()=>{
 const p=disponiModuliAutomaticamente(creaDisegnoTetto("due_falde"),12),props={onChange:vi.fn(),modulo:p.modulo,potenzaModuloW:450,quantitaIniziale:12,modificabile:true};
 const ui=render(<FvDisegnoPreventivo {...props} value={p}/>);fireEvent.change(screen.getByLabelText("Moduli da disporre"),{target:{value:"20"}});
 const nuovo=disponiModuliAutomaticamente(creaDisegnoTetto("singola",40,20),160);ui.rerender(<FvDisegnoPreventivo {...props} value={nuovo}/>);expect(screen.getByLabelText("Moduli da disporre")).toHaveValue(160);
 fireEvent.change(screen.getByLabelText("Moduli da disporre"),{target:{value:"180"}});ui.rerender(<FvDisegnoPreventivo {...props} value={{...nuovo,schema3d:{altezza:18,pendenza:20}}}/>);expect(screen.getByLabelText("Moduli da disporre")).toHaveValue(180);
});

it("mostra la progettazione industriale quando il preventivo è per un capannone",async()=>{render(<Simulazione capannone/>);expect(await screen.findByRole("button",{name:"Capannone"})).toBeTruthy();});

it("la casa usa la falda sulla mappa e ignora un vecchio rilievo rimasto associato",async()=>{
 const p=pianoDaMappaFv({versione:1,origine:{lat:45,lng:9},ricerca:{indirizzo:"Collaudo",posizione:{lat:45,lng:9}},distanzaOstacoli:.3,falde:[{id:"f-cliente",nome:"Tetto reale a L",punti:[{x:0,y:0},{x:12,y:0},{x:12,y:4},{x:6,y:4},{x:6,y:8},{x:0,y:8}],inclinazione:25,azimut:180,inclinazioneStimata:true}]},{corto:1.134,lungo:1.762,stimato:true});
 p.rilievo={versione:1,id:"vecchio-edificio",nome:"Rilievo precedente"};
 render(<FvEditorTetto value={p} onChange={vi.fn()} archivio={archivio} modulo={p.modulo} potenzaModuloW={450} quantitaIniziale={6} modificabile/>);
 const casa=await screen.findByRole("button",{name:"Vista della casa"});
 expect(archivio.leggi).not.toHaveBeenCalled();
 fireEvent.click(casa);
 const svg=screen.getByRole("img",{name:"Vista 3D del tetto disegnato con i pannelli"});
 expect(svg.querySelector('[data-fv-roof="f-cliente"]')).toBeTruthy();
 expect(svg.querySelector('[data-fv-roof="f-cliente"]')!.getAttribute("points")!.split(" ")).toHaveLength(6);
 fireEvent.click(screen.getByRole("button",{name:"Vista 3D"}));
 expect(screen.getByLabelText("Altezza gronda (m)")).toBeTruthy();
 expect(archivio.leggi).not.toHaveBeenCalled();
});

it("propone i moduli della posa corrente nel capannone",async()=>{
 render(<Simulazione capannone/>);
 fireEvent.click(await screen.findByRole("button",{name:"Capannone"}));
 expect(screen.getByLabelText("Moduli capannone")).toHaveValue(12);
 expect(screen.getByRole("button",{name:"Vista edificio"})).toBeTruthy();
});

it("mantiene la quantità richiesta quando lo spazio è insufficiente",async()=>{
 render(<Simulazione/>);
 const input=await screen.findByLabelText("Moduli da disporre");
 fireEvent.change(input,{target:{value:"80"}});
 fireEvent.click(screen.getByRole("button",{name:"Disponi automaticamente"}));
 expect(screen.getByText(/Entrano .* dei 80 moduli/)).toBeTruthy();
 expect(input).toHaveValue(80);
});

it("seleziona due pannelli in pianta e rende disponibili i comandi di gruppo",async()=>{
 render(<Simulazione/>);
 fireEvent.click(await screen.findByText("Seleziona gruppo"));
 for(const name of ["Modulo 1","Modulo 2"]) fireEvent.pointerDown(screen.getByRole("button",{name}));
 expect(screen.getByText("2 selezionati")).toBeTruthy();
 fireEvent.click(screen.getByText("Ruota 5°"));
 expect(screen.getByText(/Movimento non applicato|Gruppo aggiornato/)).toBeTruthy();
});

it("sposta il gruppo di 10 cm e blocca una traslazione fuori falda",async()=>{
 const {provaRotazione,ingombroFalde}=await import("../../components/fotovoltaico/tetto/geometriaRotazione");
 const piano=disponiModuliAutomaticamente(creaDisegnoTetto("due_falde"),2);
 const ids=new Set(piano.pannelli.map(p=>p.id));
 const id=piano.pannelli[0].id;
 const ok=provaRotazione(piano,id,0,ids,.1,0)!;
 expect(ok.errori).toHaveLength(0);
 expect(ok.numero).toBe(2);
 ok.proposta.pannelli.forEach((p,i)=>expect(p.x).toBeCloseTo(piano.pannelli[i].x+.1));
 expect(provaRotazione(piano,id,0,ids,100,0)!.errori).toHaveLength(2);
 expect(ingombroFalde([{id:"a",nome:"a",punti:[{x:0,y:0},{x:16,y:12},{x:10,y:20},{x:-6,y:8}]}])?.larghezza).toBeCloseTo(20,1);
});

it("chiude la selezione precedente al ricalcolo e dopo annulla",async()=>{
 render(<Simulazione/>);
 fireEvent.click(await screen.findByText("Seleziona gruppo"));
 fireEvent.keyDown(screen.getByRole("button",{name:"Modulo 1"}),{key:"Enter"});
 fireEvent.pointerDown(screen.getByRole("button",{name:"Modulo 2"}));
 expect(screen.getByText("2 selezionati")).toBeTruthy();
 fireEvent.change(screen.getByLabelText("Moduli da disporre"),{target:{value:"1"}});
 fireEvent.click(screen.getByText("Disponi automaticamente"));
 expect(screen.queryByText("2 selezionati")).toBeNull();
 expect(screen.getByText("1 modulo posizionato")).toBeTruthy();
 fireEvent.click(screen.getByText("Seleziona gruppo"));
 fireEvent.pointerDown(screen.getByRole("button",{name:"Modulo 1"}));
 fireEvent.click(screen.getByLabelText("Annulla ultima modifica"));
 expect(screen.getByText("Seleziona gruppo")).toBeTruthy();
 expect(screen.getByRole("button",{name:"Modulo 12"})).toBeTruthy();
});

it("passa dalla casa alla posa editabile conservando altezza, pendenza e pannelli",async()=>{
 render(<Simulazione/>);
 fireEvent.click(await screen.findByText("Vista della casa"));
 const gronda=screen.getByLabelText("Altezza gronda (m)");
 fireEvent.change(gronda,{target:{value:"6"}});
 fireEvent.blur(gronda);
 fireEvent.change(screen.getByLabelText("Pendenza schema 3D"),{target:{value:"24"}});
 fireEvent.click(screen.getByRole("button",{name:"Pianta e posa"}));
 expect(screen.getByLabelText("Aggiungi pannello")).toBeEnabled();
 expect(screen.getByLabelText("Altezza gronda (m)")).toHaveValue(6);
 expect(screen.getByLabelText("Pendenza schema 3D")).toHaveValue(24);
 fireEvent.click(screen.getByText("Vista della casa"));
 expect(screen.getByLabelText("Moduli confermati")).toHaveTextContent("12");
 expect(screen.getByLabelText("Altezza salvata")).toHaveTextContent("6");
});

it("conserva il materiale tra prospettiva e modello 3D",async()=>{
 const {schemaDalDisegno}=await import("../../components/fotovoltaico/tetto/schema3d");
 const piano=creaDisegnoTetto("due_falde");
 piano.schema3d={altezza:6,pendenza:24,copertura:"lamiera"};
 expect(schemaDalDisegno(piano).piano.schema3d).toEqual(piano.schema3d);
});
