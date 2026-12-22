import { expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EditorConSalvataggio } from "@/components/planimetrie/editor/EditorConSalvataggio";

const f = vi.hoisted(()=>({errore:vi.fn(),crea:vi.fn(),salva:vi.fn(),apri:vi.fn(),azienda:"ditta",scrivi:true}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canViewPreventivi:true,canEditPreventivi:f.scrivi,solaLettura:false})}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:"u"},effectiveCompany:{id:f.azienda}})}));
vi.mock("@/lib/planimetrie/computoDaVariante",()=>({apriComputoDaVariante:f.apri}));
vi.mock("@/lib/planimetrie/archivio",async originale=>({
  ...await originale<typeof import("@/lib/planimetrie/archivio")>(),creaPlanimetria:f.crea,salvaNuovaVersione:f.salva
}));
vi.mock("@/components/planimetrie/editor/TotaleLavori",()=>({TotaleLavori:(): null=>null}));
vi.mock("sonner",()=>({toast:{error:f.errore,success:vi.fn()}}));
afterEach(()=>vi.unstubAllGlobals());
beforeEach(()=>{
  vi.clearAllMocks(); f.azienda="ditta";f.scrivi=true;
  f.crea.mockResolvedValue("p1"); f.apri.mockResolvedValue({id:"bozza1"});
  vi.stubGlobal("ResizeObserver",class {observe(){} unobserve(){} disconnect(){}});
});
const pulsante=(name:string)=>screen.getByRole("button",{name});
function prepara(bloccoSalvataggio?:string){
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/n"]}><Routes>
    <Route path="/n" element={<EditorConSalvataggio companyId="ditta" titoloPagina="Nuova" titoloProposto="Sala" indietro="/" bloccoSalvataggio={bloccoSalvataggio} />} />
    <Route path="/azienda/marketing/preventivi/computo" element={<p>Editor del computo</p>}/>
  </Routes></MemoryRouter></QueryClientProvider>);
  fireEvent.click(pulsante("Scrivi le misure"));
  for (const lato of ["Larghezza (m)","Lunghezza (m)"]) fireEvent.change(screen.getByLabelText(lato),{target:{value:"5"}});
  fireEvent.click(pulsante("Aggiungi la stanza"));
  fireEvent.click(pulsante("Scegli interventi"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button",{name:"Parquet rovere naturale"}));
  fireEvent.click(pulsante("Applica il pavimento al progetto"));
}
it("apre il computo con la versione restituita dall’archivio e la variante modificata",async()=>{
  prepara();
  fireEvent.click(pulsante("Salva e apri il computo"));
  expect(await screen.findByText("Editor del computo")).toBeTruthy();
  expect(f.crea).toHaveBeenCalledTimes(1);
  const piano=f.crea.mock.calls[0][0].documento.livelli[0];
  expect(piano.fatto.locali[0].finiture?.pavimento).toBeUndefined();
  expect(piano.proposte[0].locali[0].finiture.pavimento).toMatch(/rovere/);
  expect(f.apri).toHaveBeenCalledWith("ditta","u",{planimetriaId:"p1",versione:1,varianteId:piano.proposte[0].id},expect.anything());
});
it.each(["altra azienda","senza permesso"])("nasconde il passaggio economico per %s",caso=>{
  if(caso==="altra azienda") f.azienda="altra"; else f.scrivi=false;
  prepara();
  expect(screen.queryByText("Salva e apri il computo")).toBeNull();
  expect(screen.queryByText("Salva e verifica i costi")).toBeNull();
  expect(f.apri).not.toHaveBeenCalled();
});
it("mentre il documento si rilegge non si passa ai costi, e si dice perché",()=>{
  prepara("Rilettura in corso…");
  expect(pulsante("Salva e apri il computo")).toBeDisabled();
  expect(within(screen.getByRole("dialog")).getByText("Rilettura in corso…")).toBeInTheDocument();
  expect(f.crea).not.toHaveBeenCalled();
});
it("un errore di salvataggio non apre una bozza e lascia riprovare",async()=>{
  f.crea.mockRejectedValueOnce(new Error("offline"));
  prepara();
  fireEvent.click(pulsante("Salva e apri il computo"));
  await waitFor(()=>expect(f.errore).toHaveBeenCalled());
  expect(f.apri).not.toHaveBeenCalled();
  fireEvent.click(pulsante("Scegli interventi"));
  fireEvent.click(pulsante("Salva e apri il computo"));
  expect(await screen.findByText("Editor del computo")).toBeTruthy();
  expect(f.apri).toHaveBeenCalledTimes(1);
});
