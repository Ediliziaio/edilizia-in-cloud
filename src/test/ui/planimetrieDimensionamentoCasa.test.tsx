import { afterEach,expect,it,vi } from "vitest";
import { cleanup,fireEvent,render,screen,waitFor } from "@testing-library/react";
import { DimensionamentoCasaDialog } from "@/components/planimetrie/DimensionamentoCasaDialog";
import type { DatiDimensionamentoCasa } from "../../../shared/planimetrie/dimensionamentoCasa";

afterEach(cleanup);
it("non inventa valori e salva ipotesi, fonte e riferimento solo dopo il comando esplicito",async()=>{
  const salva=vi.fn().mockResolvedValue(undefined),chiudi=vi.fn();
  render(<DimensionamentoCasaDialog geometria={{superficieMq:100,volumeM3:280,pannelli:8}} firmaAttuale="geometria-v1" onChiudi={chiudi} onSalva={salva}/>);
  expect(screen.getByLabelText("Superficie climatizzata (m²)")).toHaveValue("");
  expect(screen.getAllByText(/Dati da completare/)).toHaveLength(7);
  fireEvent.click(screen.getByRole("button",{name:"Salva dati di calcolo"}));
  expect(salva).not.toHaveBeenCalled();expect(screen.getByRole("alert")).toHaveTextContent("fonte");
  fireEvent.change(screen.getByLabelText("Fonte dei dati e ipotesi"),{target:{value:"Rilievo tecnico e scheda generatore"}});
  fireEvent.click(screen.getByRole("button",{name:/Usa superficie del disegno/}));
  fireEvent.change(screen.getByLabelText("Carico specifico dichiarato (W/m²)"),{target:{value:"60"}});
  expect(screen.getByText("6 kW")).toBeInTheDocument();expect(salva).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Salva dati di calcolo"}));
  await waitFor(()=>expect(salva).toHaveBeenCalledOnce());
  expect(salva.mock.calls[0][0]).toMatchObject({schema:1,fonte:"Rilievo tecnico e scheda generatore",firmaModello:"geometria-v1",termico:{metodo:"specifico",superficieMq:100,caricoSpecificoWmq:60}});
  expect(chiudi).toHaveBeenCalledOnce();
});
it("espone errore di salvataggio, conserva gli input e impedisce il doppio invio",async()=>{
  let rifiuta:(e:Error)=>void=()=>{};
  const salva=vi.fn().mockImplementationOnce(()=>new Promise((_ok,no)=>{rifiuta=no;})).mockResolvedValue(undefined);
  const dati:DatiDimensionamentoCasa={schema:1,fonte:"Rilievo",aggiornatoIl:"2026-11-28",termico:{metodo:"specifico",superficieMq:80,caricoSpecificoWmq:50}};
  render(<DimensionamentoCasaDialog dati={dati} onChiudi={()=>{}} onSalva={salva}/>);
  fireEvent.click(screen.getByRole("button",{name:"Salva dati di calcolo"}));
  expect(screen.getByRole("button",{name:"Salvataggio…"})).toBeDisabled();
  rifiuta(new Error("Versione aggiornata da un collega"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Versione aggiornata da un collega");
  expect(screen.getByLabelText("Carico specifico dichiarato (W/m²)")).toHaveValue("50");
  fireEvent.click(screen.getByRole("button",{name:"Salva dati di calcolo"}));
  await waitFor(()=>expect(salva).toHaveBeenCalledTimes(2));
});
it("segnala valori invalidi e richiede un riesame se la geometria è cambiata",()=>{
  const salva=vi.fn();
  render(<DimensionamentoCasaDialog dati={{schema:1,fonte:"Rilievo",aggiornatoIl:"2026-11-28",firmaModello:"prima",termico:{metodo:"specifico"}}} firmaAttuale="dopo" onChiudi={()=>{}} onSalva={salva}/>);
  expect(screen.getByText(/Il modello è cambiato/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Superficie climatizzata (m²)"),{target:{value:"-100"}});
  expect(screen.getByText(/Riscaldamento · Valori o scelte da rivedere/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Salva dati di calcolo"}));
  expect(salva).not.toHaveBeenCalled();expect(screen.getAllByText(/Valore non valido · Superficie climatizzata/).length).toBeGreaterThan(0);
});
it("i numeri presi dal disegno e quelli già salvati si leggono con la virgola",async()=>{
  const salva=vi.fn().mockResolvedValue(undefined);
  render(<DimensionamentoCasaDialog geometria={{superficieMq:60.28}} dati={{schema:1,fonte:"Rilievo",aggiornatoIl:"2026-11-28",termico:{metodo:"specifico",caricoSpecificoWmq:52.5}}} onChiudi={()=>{}} onSalva={salva}/>);
  expect(screen.getByLabelText("Carico specifico dichiarato (W/m²)")).toHaveValue("52,5");
  fireEvent.click(screen.getByRole("button",{name:/Usa superficie del disegno/}));
  expect(screen.getByLabelText("Superficie climatizzata (m²)")).toHaveValue("60,28");
  fireEvent.click(screen.getByRole("button",{name:"Salva dati di calcolo"}));
  await waitFor(()=>expect(salva).toHaveBeenCalledOnce());
  expect(salva.mock.calls[0][0].termico).toMatchObject({superficieMq:60.28,caricoSpecificoWmq:52.5});
});
it("la sola lettura conserva i risultati e non permette salvataggi o variazioni",()=>{
  render(<DimensionamentoCasaDialog solaLettura dati={{schema:1,fonte:"Rilievo",aggiornatoIl:"2026-11-28",termico:{metodo:"specifico",superficieMq:80,caricoSpecificoWmq:50}}} onChiudi={()=>{}} onSalva={vi.fn()}/>);
  expect(screen.queryByRole("button",{name:"Salva dati di calcolo"})).not.toBeInTheDocument();
  expect(screen.getByLabelText("Superficie climatizzata (m²)")).toBeDisabled();expect(screen.getByText("4 kW")).toBeInTheDocument();
});
it("le superfici dell’involucro accettano la virgola decimale anche durante la digitazione",async()=>{
  const salva=vi.fn().mockResolvedValue(undefined);
  render(<DimensionamentoCasaDialog dati={{schema:1,fonte:"Schede involucro",aggiornatoIl:"2026-11-28",termico:{metodo:"involucro"}}} onChiudi={()=>{}} onSalva={salva}/>);
  fireEvent.click(screen.getByRole("button",{name:"Aggiungi superficie disperdente"}));
  const u=screen.getByLabelText("Trasmittanza 1");
  for(const testo of ["0","0,","0,3"])fireEvent.change(u,{target:{value:testo}});
  expect(u).toHaveValue("0,3");
  fireEvent.change(screen.getByLabelText("Superficie disperdente 1"),{target:{value:"25,5"}});
  fireEvent.click(screen.getByRole("button",{name:"Salva dati di calcolo"}));
  await waitFor(()=>expect(salva).toHaveBeenCalledOnce());
  expect(salva.mock.calls[0][0].termico.superfici).toEqual([{nome:"Superficie 1",superficieMq:25.5,trasmittanzaWmqK:.3}]);
});
