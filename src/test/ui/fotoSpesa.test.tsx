import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FotoSpesa } from "@/components/costi/FotoSpesa";

const fake=vi.hoisted(()=>({from:vi.fn(),firma:vi.fn(async (path:string)=>({data:{signedUrl:"https://example.test/"+path}}))}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:fake.from,storage:{from:()=>({createSignedUrl:fake.firma})}}}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
function apri(allegati:boolean){
  render(<QueryClientProvider client={new QueryClient()}><FotoSpesa company="demo" costo="c" personale={false} allegati={allegati}/></QueryClientProvider>);
}
it("senza permessi non richiede né immagini né link",()=>{
  apri(false);
  expect(fake.from).not.toHaveBeenCalled();
  expect(fake.firma).not.toHaveBeenCalled();
});
it("mostra solo le immagini e firma un file alla volta",async()=>{
  fake.from.mockReturnValue({select(){return this;},eq(){return this;},order:async()=>({data:[
    {file_name:"allegato.pdf",mime_type:"application/pdf",storage_path:"pdf"},
    {file_name:"foto.jpg",mime_type:"image/jpeg",storage_path:"prima"},
    {file_name:"seconda.png",mime_type:null,storage_path:"seconda"},
  ]})});
  apri(true);
  expect((await screen.findByRole("img")).getAttribute("src")).toBe("https://example.test/prima");
  expect(fake.firma).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"1"}});
  expect((await screen.findByRole("img")).getAttribute("src")).toBe("https://example.test/seconda");
  expect(fake.from).toHaveBeenCalledWith("fattura_allegati");
  expect(fake.from).not.toHaveBeenCalledWith("campo_spese");
});
