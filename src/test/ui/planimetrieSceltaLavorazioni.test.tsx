import { useState } from "react";
import { expect, it, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { SceltaLavorazioniPianta } from "@/components/computo/SceltaLavorazioniPianta";
import type { MisuraPropostaDallaPianta } from "@/lib/computo/computoDallaPianta";

afterEach(cleanup);
const fornitura:MisuraPropostaDallaPianta={chiave:"a",nome:"Fornitura parquet",riferimento:"Sala",capitolo:"Finiture",unita:"mq",
  quantita:27.5,origine:"rilevata",calcolo:"25 m² × 1,10",prezzo:{importo:35,fonte:"Listino interno",tariffa:"A",unita:"m²"}};
const demo:MisuraPropostaDallaPianta[]=[fornitura,
  {...fornitura,chiave:"b",nome:"Posa",quantita:25,prezzo:{...fornitura.prezzo!,importo:15}},
  {...fornitura,chiave:"c",nome:"Rasatura",riferimento:"Bagno",prezzo:undefined,capitolo:"Murature"},
  {...fornitura,chiave:"d",nome:"Ripristino",riferimento:"Bagno",quantita:null}];
function Prova({misure=demo,prezzi=true}) {
  const [scelte,setScelte]=useState(new Set<string>());
  return <SceltaLavorazioniPianta {...{misure,scelte,setScelte,prezzi,bloccata:false}}/>;
}
it("seleziona per ambiente, mantiene le scelte e distingue gli importi mancanti",()=>{
  render(<Prova/>);
  const luogo=screen.getByLabelText("Ambiente o zona");
  fireEvent.change(luogo,{target:{value:"Sala"}});
  fireEvent.click(screen.getByRole("button",{name:/Seleziona tutte/}));
  expect(screen.getByRole("status")).toHaveTextContent("1.337,50");
  fireEvent.change(luogo,{target:{value:"Bagno"}});
  expect(screen.getByRole("status")).toHaveTextContent("fuori filtro");
  fireEvent.click(screen.getByRole("button",{name:/Seleziona tutte/}));
  expect(screen.getByRole("status")).toHaveTextContent("Importo parziale");
  expect(screen.getByRole("status")).toHaveTextContent("Da quantificare · 1");
  expect(screen.getByRole("status")).toHaveTextContent("Prezzo da definire · 1");
  fireEvent.click(screen.getByRole("button",{name:/Deseleziona/}));
  expect(screen.getByRole("status")).toHaveTextContent("1.337,50");
  fireEvent.change(luogo,{target:{value:""}});
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"posa"}});
  fireEvent.click(screen.getByRole("checkbox"));
  expect(screen.getByRole("status")).toHaveTextContent("962,50");
});
it("seleziona anche le righe oltre la pagina senza mostrare prezzi riservati",()=>{
  render(<Prova prezzi={false} misure={Array.from({length:60},(_,i)=>({...fornitura,chiave:String(i)}))}/>);
  expect(screen.getAllByRole("checkbox")).toHaveLength(40);
  fireEvent.click(screen.getByRole("button",{name:/Seleziona tutte/}));
  expect(screen.getByRole("status")).toHaveTextContent("60");
  expect(screen.queryByText(/Listino interno|€/)).toBeNull();
});
