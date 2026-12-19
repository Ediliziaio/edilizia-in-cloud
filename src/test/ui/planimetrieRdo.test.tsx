import type { RigaFabbisogno } from "../../../shared/planimetrie/fabbisogno";
import { expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RichiestaMaterialiPianta } from "@/components/planimetrie/RichiestaMaterialiPianta";

const rpc = vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
const client = new QueryClient();
const id = "76543210-1234-4321-a123-123456789012";
const demo = (versione=1,verificata=true) => <MemoryRouter><QueryClientProvider client={client}>
  <Routes>
    <Route path="/" element={<RichiestaMaterialiPianta fonte={{pianta:"p",commessa:"c",variante:"v",versione,verificata}}
      locali={["bagno"]} righe={["Gres","Colla"].map<RigaFabbisogno>(materiale=>({id:materiale,materiale,quantita:11,unita:"m²",fase:"pavimenti",stanze:[],come:"",confezioni:null}))}/>}/>
    <Route path={"/azienda/richieste-offerta/"+id} element={<p>Dettaglio richiesta</p>}/>
  </Routes>
</QueryClientProvider></MemoryRouter>;
const apri=()=>screen.getByRole("button",{name:/Prepara richiesta/});
const salva=()=>screen.getByRole("button",{name:/Crea o apri/});

it("blocca le verifiche incomplete e le revisioni superate",()=>{
  const vista=render(demo(1,false));
  expect(apri()).toBeDisabled();
  vista.rerender(demo());
  fireEvent.click(apri());
  vista.rerender(demo(2));
  expect(salva()).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("pianta è cambiata");
  vista.unmount();
});

it("mantiene la revisione dopo un errore e riapre la richiesta confermata",async()=>{
  rpc.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({data:id,error:null});
  render(demo());
  fireEvent.click(apri());
  fireEvent.click(screen.getAllByRole("checkbox")[1]);
  const q=screen.getAllByLabelText(/Quantità/)[0];
  fireEvent.change(q,{target:{value:"-1"}});
  expect(salva()).toBeDisabled();
  fireEvent.change(q,{target:{value:"12,75"}});
  fireEvent.change(screen.getAllByLabelText(/Codice articolo/)[0],{target:{value:"  F4  "}});
  fireEvent.click(salva());
  await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("Connessione"));
  fireEvent.click(salva());
  expect(await screen.findByText("Dettaglio richiesta")).toBeInTheDocument();
  expect(rpc.mock.calls).toHaveLength(2);
  expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1]);
  expect(rpc.mock.calls[1][1].p_righe).toEqual([{descrizione:"Gres",quantita:12.75,unita:"m²",sku:"F4"}]);
});
