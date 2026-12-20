import { changeFormControl } from "@/test/helpers/changeFormControl";
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FvDisegnoPreventivo } from "@/components/fotovoltaico/FvDisegnoPreventivo";
import { aggiornaOstacoloConPosa, creaDisegnoTetto, disponiModuliAutomaticamente, pannelliDaRivedere } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { datiDalDisegno } from "@/lib/fotovoltaico/disegnoPreventivo";
const modulo={corto:1.134,lungo:1.762,stimato:false};
const piano=()=>disponiModuliAutomaticamente(creaDisegnoTetto("due_falde",12,8,modulo),16);
afterEach(cleanup);
function Monta(){const [value,setValue]=useState(piano);const patch=datiDalDisegno(value,450);return <><output aria-label="Quantità e potenza">{patch.numero_pannelli_scelti} / {patch.potenza_kwp}</output><FvDisegnoPreventivo value={value} onChange={setValue} modulo={modulo} potenzaModuloW={450} quantitaIniziale={16} modificabile /></>;}
describe("Editor commerciale FV",()=>{
  it("confronta pose e allineamenti conservando quantità e potenza coerenti",()=>{
    render(<Monta/>);
    fireEvent.click(screen.getByRole("button",{name:"Applica la posa più capiente"}));
    expect(screen.getByText(/Confronto pose:.*verticali.*orizzontali/)).toBeTruthy();
    expect(screen.getByLabelText("Quantità e potenza")).toHaveTextContent("16 / 7.2");
  });
  it("rimuove un pannello e annulla/ripete mantenendo quantità e kWp",()=>{
    render(<Monta/>);
    fireEvent.keyDown(screen.getByRole("button",{name:"Modulo 1"}),{key:"Delete"});
    expect(screen.getByLabelText("Quantità e potenza")).toHaveTextContent("15 / 6.75");
    fireEvent.click(screen.getByRole("button",{name:"Annulla ultima modifica"}));
    expect(screen.getByLabelText("Quantità e potenza")).toHaveTextContent("16 / 7.2");
    fireEvent.click(screen.getByRole("button",{name:"Ripeti modifica"}));
    expect(screen.getByLabelText("Quantità e potenza")).toHaveTextContent("15 / 6.75");
  });
  it("distribuisce la quantità richiesta e usa solo i moduli che entrano",()=>{
    render(<Monta/>);
    changeFormControl(screen.getByLabelText("Moduli da disporre"),{target:{value:"500"}});
    fireEvent.click(screen.getByRole("button",{name:"Disponi automaticamente"}));
    expect(screen.getByText(/Entrano \d+ dei 500/)).toBeTruthy();
    expect(screen.getByLabelText("Quantità e potenza")).not.toHaveTextContent("500 /");
  });
  it("i comandi restano in sola lettura e il tasto cancella non modifica",()=>{
    const onChange=vi.fn();render(<FvDisegnoPreventivo value={piano()} onChange={onChange} modulo={modulo} potenzaModuloW={450} quantitaIniziale={16} modificabile={false}/>);
    expect(screen.getByRole("button",{name:"Disponi automaticamente"})).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("button",{name:"Modulo 1"}),{key:"Delete"});
    expect(onChange).not.toHaveBeenCalled();
  });
  it("scarta uno spostamento che esce dal bordo e mantiene la quantità",()=>{
    render(<Monta/>);
    fireEvent.keyDown(screen.getByRole("button",{name:"Modulo 1"}),{key:"Enter"});
    fireEvent.click(screen.getByRole("button",{name:"Sposta pannello a sinistra"}));
    expect(screen.getByText(/Posizione non disponibile/)).toBeTruthy();
    expect(screen.getByLabelText("Quantità e potenza")).toHaveTextContent("16 / 7.2");
  });
});

it("le viste aggiuntive condividono bozza, sola lettura e annulla/ripeti dell’editor",()=>{
  function MontaViste(){
    const [value,onChange]=useState(piano),patch=datiDalDisegno(value,450);
    return <><output aria-label="Moduli della bozza">{patch.numero_pannelli_scelti}</output><FvDisegnoPreventivo value={value} onChange={onChange} modulo={modulo} potenzaModuloW={450} quantitaIniziale={16} modificabile contorniBloccati vistaIniziale="foto" visteAggiuntive={[{id:"foto",nome:"Foto sul tetto",contenuto:salva=><button onClick={()=>{const p=value.pannelli[0];const next=aggiornaOstacoloConPosa(value,{id:"camino",x:p.x,y:p.y,w:1,h:1});if(next)salva(next);}}>Segna ingombro di prova</button>} ]}/></>;
  }
  render(<MontaViste/>);
  expect(screen.queryByRole("button",{name:"Tetto e misure"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Segna ingombro di prova"}));
  expect(screen.getByRole("button",{name:"Annulla ultima modifica"})).not.toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"Pianta delle falde"}));
  expect(screen.getAllByRole("button",{name:/^Ostacolo /})).toHaveLength(1);
  fireEvent.keyDown(screen.getByRole("button",{name:"Ostacolo camino"}),{key:"Enter"});
  expect(screen.getByLabelText("Ostacolo w")).toHaveValue(1);
  changeFormControl(screen.getByLabelText("Ostacolo w"),{target:{value:"1.5"}});
  expect(screen.getByLabelText("Ostacolo w")).toHaveValue(1.5);
  fireEvent.click(screen.getByRole("button",{name:"Annulla ultima modifica"}));
  expect(screen.queryByLabelText("Ostacolo w")).toBeNull();
  fireEvent.keyDown(screen.getByRole("button",{name:"Ostacolo camino"}),{key:"Enter"});
  expect(screen.getByLabelText("Ostacolo w")).toHaveValue(1);
  fireEvent.click(screen.getByRole("button",{name:"Annulla ultima modifica"}));
  expect(screen.queryByRole("button",{name:"Ostacolo camino"})).toBeNull();
  expect(screen.getByLabelText("Moduli della bozza")).toHaveTextContent("16");
});

it("rifiuta misure di ostacoli fuori falda e mantiene una posa valida",()=>{
  function MontaOstacolo(){
    const [value,setValue]=useState(()=>aggiornaOstacoloConPosa(piano(),{id:"camino",x:.4,y:.4,w:1,h:1})!);
    return <><output aria-label="Moduli invalidi">{pannelliDaRivedere(value).length}</output><FvDisegnoPreventivo value={value} onChange={setValue} modulo={modulo} potenzaModuloW={450} quantitaIniziale={16} modificabile/></>;
  }
  render(<MontaOstacolo/>);
  fireEvent.keyDown(screen.getByRole("button",{name:"Ostacolo camino"}),{key:"Enter"});
  changeFormControl(screen.getByLabelText("Ostacolo w"),{target:{value:"20"}});
  expect(screen.getByLabelText("Ostacolo w")).toHaveValue(1);
  expect(screen.getByLabelText("Moduli invalidi")).toHaveTextContent("0");
  expect(screen.getByText(/deve restare nella falda/)).toBeTruthy();
});

it("ridisegna il contorno della falda senza duplicarla né perdere i moduli",()=>{
  vi.stubGlobal("PointerEvent", MouseEvent);
  try {
    const {container}=render(<Monta/>);
    fireEvent.click(screen.getByRole("button",{name:"Disegna una falda"}));
    changeFormControl(screen.getByLabelText("Falda da disegnare"),{target:{value:"falda-1"}});
    const svg=container.querySelector(".fv-roof-canvas>svg")!;
    Object.defineProperty(svg,"getBoundingClientRect",{value:()=>({left:0,top:0,width:720,height:520})});
    for(const [x,y] of [[0,0],[10,0],[10,3.5],[0,3.5]]) fireEvent.pointerDown(svg,{clientX:(x+1.2)*50,clientY:(y+1.2)*50});
    fireEvent.click(screen.getByRole("button",{name:"Chiudi falda"}));
    expect(container.querySelectorAll(".fv-roof-canvas polygon")).toHaveLength(2);
    expect(container.querySelector(".fv-roof-canvas polygon")).toHaveAttribute("points","0,0 10,0 10,3.5 0,3.5");
    expect(screen.getByLabelText("Quantità e potenza")).toHaveTextContent("16 / 7.2");
    expect(screen.getByRole("alert")).toHaveTextContent("moduli da riposizionare");
  } finally {vi.unstubAllGlobals();}
});


it("annulla anche misure e forma del tetto",()=>{
  render(<Monta/>);fireEvent.click(screen.getByRole("button",{name:"Tetto e misure"}));
  changeFormControl(screen.getByLabelText("Larghezza del tetto"),{target:{value:"6"}});
  fireEvent.click(screen.getByRole("button",{name:"Applica misure e ridisponi"}));
  expect(screen.getByLabelText("Larghezza del tetto")).toHaveValue(6);
  fireEvent.click(screen.getByRole("button",{name:"Annulla ultima modifica"}));
  expect(screen.getByLabelText("Larghezza del tetto")).toHaveValue(12);
  expect(screen.getByLabelText("Quantità e potenza")).toHaveTextContent("16 / 7.2");
});
it("ridisporre una sola falda conserva i pannelli dell’altra",()=>{
  render(<Monta/>);
  changeFormControl(screen.getByLabelText("Falde da riempire"),{target:{value:"falda-1"}});
  changeFormControl(screen.getByLabelText("Moduli da disporre"),{target:{value:"2"}});
  fireEvent.click(screen.getByRole("button",{name:"Disponi automaticamente"}));
  expect(screen.getByLabelText("Quantità e potenza")).toHaveTextContent("9 / 4.05");
  expect(screen.getByText(/altre falde conservate/)).toBeTruthy();
});

it("trascina un pannello su un’altra falda libera senza cambiare quantità e potenza",()=>{
  vi.stubGlobal("PointerEvent",MouseEvent);
  try {
    const {container}=render(<Monta/>);
    const svg=container.querySelector(".fv-roof-canvas>svg")!;
    Object.defineProperty(svg,"getBoundingClientRect",{value:()=>({left:0,top:0,width:720,height:520})});
    fireEvent.pointerDown(screen.getByRole("button",{name:"Modulo 1"}),{clientX:100,clientY:115});
    fireEvent.pointerMove(svg,{clientX:605,clientY:315});fireEvent.pointerUp(svg);
    const rect=screen.getByRole("button",{name:"Modulo 1"}).querySelectorAll("rect")[1];
    expect(rect).toHaveAttribute("x","10.4");expect(rect).toHaveAttribute("y","4.3");
    expect(screen.getByLabelText("Quantità e potenza")).toHaveTextContent("16 / 7.2");
  } finally {vi.unstubAllGlobals();}
});

it("mostra i moduli full black appoggiati al tetto senza modificare la configurazione",()=>{
  const {container}=render(<Monta/>);
  fireEvent.click(screen.getByRole("button",{name:"Vista della casa"}));
  expect(screen.getByRole("img",{name:"Vista illustrativa della casa con pannelli sul tetto"})).toBeTruthy();
  expect(container.querySelectorAll('polygon[fill="url(#fv-render-black)"]')).toHaveLength(16);
  fireEvent.click(screen.getByRole("button",{name:"Ruota vista"}));
  changeFormControl(screen.getByLabelText("Copertura della vista illustrativa"),{target:{value:"tegole"}});
  expect(screen.getByLabelText("Quantità e potenza")).toHaveTextContent("16 / 7.2");
  fireEvent.click(screen.getByRole("button",{name:"Pianta e posa"}));
  expect(screen.getAllByRole("button",{name:/^Modulo \d+$/})).toHaveLength(16);
});

it("conserva gli ostacoli quando cambia lo schema del tetto",()=>{
  vi.stubGlobal("PointerEvent",MouseEvent);
  try {
    const {container}=render(<Monta/>),svg=container.querySelector(".fv-roof-canvas>svg")!;
    Object.defineProperty(svg,"getBoundingClientRect",{value:()=>({left:0,top:0,width:720,height:520})});
    fireEvent.click(screen.getByRole("button",{name:"Aggiungi ostacolo"}));
    fireEvent.pointerDown(svg,{clientX:75,clientY:185});
    expect(screen.getAllByRole("button",{name:/^Ostacolo /})).toHaveLength(1);
    fireEvent.click(screen.getByRole("button",{name:"Tetto e misure"}));
    changeFormControl(screen.getByLabelText("Larghezza del tetto"),{target:{value:"6"}});
    fireEvent.click(screen.getByRole("button",{name:"Applica misure e ridisponi"}));
    expect(screen.getAllByRole("button",{name:/^Ostacolo /})).toHaveLength(1);
  } finally {vi.unstubAllGlobals();}
});

it("mostra l'angolo prima di applicarlo e permette di annullare la rotazione della falda",()=>{
  function Gruppo(){
    const [value,setValue]=useState(()=>{
      const p=creaDisegnoTetto("singola",12,10,modulo);
      return {...p,pannelli:[4,5.3].map(x=>({id:String(x),x,y:4,faldaId:p.falde[0].id,orizzontale:false}))};
    });
    return <FvDisegnoPreventivo value={value} onChange={setValue} modulo={modulo} potenzaModuloW={500} quantitaIniziale={2} modificabile/>;
  }
  render(<Gruppo/>);
  const secondo=()=>screen.getByRole("button",{name:"Modulo 2"});
  fireEvent.keyDown(screen.getByRole("button",{name:"Modulo 1"}),{key:"Enter"});
  fireEvent.click(screen.getByRole("button",{name:"Falda · 2"}));
  const posizione=secondo().getAttribute("transform");
  fireEvent.click(screen.getByRole("button",{name:"Sposta gruppo verso destra"}));
  expect(secondo().getAttribute("transform")).not.toEqual(posizione);
  fireEvent.change(screen.getByLabelText("Regola angolo in pianta"),{target:{value:"-15"}});
  expect(secondo().getAttribute("transform")).toContain("rotate(345 ");
  fireEvent.click(screen.getByRole("button",{name:"Applica angolo"}));
  expect(secondo().getAttribute("transform")).toContain("rotate(345 ");
  fireEvent.click(screen.getByRole("button",{name:"Annulla ultima modifica"}));
  expect(secondo().getAttribute("transform")).toContain("rotate(0 ");
});
it("non applica una proposta finché non viene scelta",()=>{
  render(<Monta/>);
  fireEvent.click(screen.getByRole("button",{name:"Anteprima delle pose"}));
  fireEvent.click(screen.getByRole("button",{name:"Chiudi confronto"}));
  expect(screen.getByLabelText("Quantità e potenza")).toHaveTextContent("16 / 7.2");
});

it("passa da colmo a centro basso e a tetto piano senza variare potenza",()=>{
  render(<Monta/>);
  fireEvent.click(screen.getByRole("button",{name:"Inclinazione"}));
  fireEvent.click(screen.getByRole("button",{name:"Verso l’interno"}));
  expect(screen.getByRole("button",{name:"Verso l’interno"})).toHaveAttribute("aria-pressed","true");
  fireEvent.click(screen.getByRole("button",{name:"Piano"}));
  expect(screen.getByLabelText("Pendenza schema 3D")).toHaveValue(0);
  expect(screen.getByLabelText("Quantità e potenza")).toHaveTextContent("16 / 7.2");
});

it("mantiene la quantità richiesta quando una prova di posa è parziale",()=>{
  render(<Monta/>);
  const input=screen.getByLabelText("Moduli da disporre");
  changeFormControl(input,{target:{value:"200"}});
  fireEvent.click(screen.getByRole("button",{name:"Disponi automaticamente"}));
  expect(screen.getByText(/Entrano .* dei 200/)).toBeTruthy();
  expect((input as HTMLInputElement).value).toBe("200");
});

it("se non entra alcun modulo conserva la posa e la richiesta",()=>{
  const base=creaDisegnoTetto("singola",3,3,modulo);
  const p=disponiModuliAutomaticamente(base,1);
  expect(p.pannelli).toHaveLength(1);
  const onChange=vi.fn();
  render(<FvDisegnoPreventivo value={p} onChange={onChange} modulo={modulo} potenzaModuloW={450} quantitaIniziale={1} modificabile/>);
  changeFormControl(screen.getByLabelText("Moduli da disporre"),{target:{value:"12"}});
  changeFormControl(screen.getByLabelText("Rotazione nuovi pannelli in pianta"),{target:{value:"45"}});
  fireEvent.click(screen.getByRole("button",{name:"Disponi automaticamente"}));
  expect(screen.getByText(/Posa precedente mantenuta/)).toBeTruthy();
  expect(onChange).not.toHaveBeenCalled();
  expect((screen.getByLabelText("Moduli da disporre") as HTMLInputElement).value).toBe("12");
});
