import { fireEvent,render,screen } from "@testing-library/react";
import { QueryClient,QueryClientProvider } from "@tanstack/react-query";
import { expect,it,vi } from "vitest";
import TracciaCommessa from "@/components/orders/TracciaCommessa";

const rpc=vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
it("mostra l'origine e distingue le righe storiche, senza letture prima dell'apertura",async()=>{
  const base={nome:"Pavimento",id:"a",quantita:2,unita:"mq",preventivo:"p",metodo:"confronto",origine:{pianta:"b",versione:8,variante:"A"},acquisti:[] as never[],movimenti:1,misure:[] as never[]};
  rpc.mockReturnValue({abortSignal:async()=>({data:[base,{...base,id:"c",nome:"Altro",origine:null}]})});
  render(<QueryClientProvider client={new QueryClient()}><TracciaCommessa ordine="o" azienda="a" utente="u"/></QueryClientProvider>);
  expect(rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(/^Tracciabilità/));
  expect(await screen.findByText("Pianta · versione 8")).toHaveAttribute("href","/azienda/planimetrie/b?ambito=progetto%3AA&versione=8");
  fireEvent.click(screen.getByLabelText("Solo collegamenti incompleti"));
  expect(screen.queryByText("Pavimento")).toBeNull();
  expect(screen.getByText("Altro")).toBeVisible();
  expect(rpc).toHaveBeenCalledWith("planimetria_traccia_commessa",{p_commessa:"o"});
});
