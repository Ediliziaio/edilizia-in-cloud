import {it,expect,vi} from "vitest";
import {render,screen,fireEvent,waitFor} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {OriginaleEstero} from "@/components/fatturazione/OriginaleEstero";
const m=vi.hoisted(()=>({rpc:vi.fn(),download:vi.fn()}));
vi.mock("@/lib/fatturazione/estere",()=>({pilotaEstere:(id:string)=>id==="demo"}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canManagePurchasing:true,canViewCosts:true,solaLettura:false})}));
vi.mock("@/components/fatturazione/CollegaFatturaCommesseDialog",()=>({CollegaFatturaCommesseDialog:({fattura}:{fattura:{id:string}})=><div>Riparto {fattura.id}</div>}));
vi.mock("@/lib/fatturazione/dettagliEstere",()=>({scarica:m.download}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:m.rpc,from:()=>({
 select(){return this},eq(){return this},is(){return this},
 maybeSingle:async()=>({data:{id:"ricevuta",cedente_paese:"PL",numero_fattura:"123"}}),
 in:async()=>({data:[{id:"td18",stato:"bozza"}]})
})}}));
it("dalla scadenza apre la bozza, scarica gli originali e ripartisce la passiva",async()=>{
 m.rpc.mockResolvedValue({data:btoa("prova")});
 render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><OriginaleEstero azienda="demo" ricevuta="ricevuta" scadenza/></QueryClientProvider></MemoryRouter>);
 expect((await screen.findByText("Autofattura · bozza")).getAttribute("href")).toBe("/azienda/documenti/td18");
 for(const tipo of ["pdf","xml"]){
   fireEvent.click(screen.getByText("Scarica "+tipo.toUpperCase()));
   await waitFor(()=>expect(m.download).toHaveBeenCalledWith(expect.any(Blob),"originale."+tipo));
   expect(m.rpc).toHaveBeenCalledWith("estere_scarica",{p_company:"demo",p_id:"ricevuta",p_tipo:tipo});
 }
 fireEvent.click(screen.getByText("Associa ai cantieri"));
 expect(screen.getByText("Riparto ricevuta")).toBeTruthy();
});
