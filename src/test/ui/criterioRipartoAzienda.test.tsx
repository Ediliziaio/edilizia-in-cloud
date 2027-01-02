import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CriterioRipartoAzienda } from "@/components/orders/CriterioRipartoAzienda";

const m = vi.hoisted(()=>({scrivi:vi.fn(), solaLettura:false}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({effectiveCompany:{id:"a"},user:{id:"u"}})}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canEditSettingsOrders:true,solaLettura:m.solaLettura})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:()=>({upsert:m.scrivi})}}));
afterEach(()=>{cleanup();m.solaLettura=false;m.scrivi.mockReset();});

it("in sola lettura non offre la modifica",()=>{
  m.solaLettura=true;
  render(<CriterioRipartoAzienda criterio="uguali" />);
  expect(screen.queryByRole("combobox")).toBeNull();
});
it("salva solo dopo conferma e ricarica il riparto dell'azienda", async()=>{
  const client=new QueryClient();
  const invalida=vi.spyOn(client,"invalidateQueries");
  m.scrivi.mockReturnValue({select:()=>({single:async()=>({error:null as Error | null})})});
  render(<QueryClientProvider client={client}><CriterioRipartoAzienda criterio="uguali" /></QueryClientProvider>);
  fireEvent.keyDown(screen.getByRole("combobox"),{key:"Enter"});
  fireEvent.click(screen.getByRole("option",{name:"Valore del contratto"}));
  expect(m.scrivi).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Salva per l'azienda"}));
  expect(m.scrivi).toHaveBeenCalledWith(expect.objectContaining({company_id:"a",updated_by:"u",riparto_struttura:"valore"}),{onConflict:"company_id"});
  await waitFor(()=>expect(invalida).toHaveBeenCalledWith({queryKey:["economics","company-structure","a"]}));
});
