import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import NewScadenzaDialog from "@/components/scadenzario/NewScadenzaDialog";
const stato=vi.hoisted(()=>({company:"c1"}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({effectiveCompany:{id:stato.company}})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:()=>{const q={select:()=>q,eq:()=>q,order:()=>q,limit:async()=>({data:[] as never[],error:null as null}),range:async()=>({data:[] as never[],error:null as null})};return q;}}}));
it("etichetta i campi e apre una nuova bozza pulita dopo chiusura o cambio azienda",()=>{
  const client=new QueryClient(),confirm=vi.fn();
  const vista=(open:boolean)=><QueryClientProvider client={client}><NewScadenzaDialog open={open} onOpenChange={()=>{}} onConfirm={confirm} isPending={false}/></QueryClientProvider>;
  const {rerender}=render(vista(true));
  fireEvent.change(screen.getByLabelText("Descrizione"),{target:{value:"Scadenza sintetica"}});
  fireEvent.change(screen.getByLabelText("Importo (€)"),{target:{value:"12.34"}});
  fireEvent.change(screen.getByLabelText("Scadenza"),{target:{value:"2026-11-25"}});
  expect(screen.getByRole("combobox",{name:"Tipo"})).toBeInTheDocument();
  expect(screen.getByLabelText("Alert (giorni prima)")).toHaveValue(7);
  rerender(vista(false));rerender(vista(true));
  expect(screen.getByLabelText("Descrizione")).toHaveValue("");
  expect(screen.getByLabelText("Importo (€)")).toHaveValue(null);
  fireEvent.change(screen.getByLabelText("Descrizione"),{target:{value:"Dato vecchia azienda"}});
  stato.company="c2";rerender(vista(true));
  expect(screen.getByLabelText("Descrizione")).toHaveValue("");
  expect(confirm).not.toHaveBeenCalled();
});

it("rispetta il preavviso zero e rifiuta importi e giorni fuori precisione", () => {
  const confirm = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><NewScadenzaDialog open onOpenChange={()=>{}} onConfirm={confirm} isPending={false}/></QueryClientProvider>);
  const cambia = (campo:string,value:string) => fireEvent.change(screen.getByLabelText(campo),{target:{value}});
  cambia("Descrizione","Prova");
  cambia("Scadenza","2026-12-10");
  const salva = screen.getByRole("button",{name:"Crea Scadenza"});
  for(const amount of ["-1","0","0.001","1e3"]) {
    cambia("Importo (€)",amount);
    expect(salva).toBeDisabled();
  }
  cambia("Importo (€)","9.99");
  for(const giorni of ["-1","0.5","91"]) {
    cambia("Alert (giorni prima)",giorni);
    expect(salva).toBeDisabled();
  }
  cambia("Alert (giorni prima)","0");
  fireEvent.click(salva);
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({amount:9.99,alert_days_before:0,order_id:null,supplier_id:null}));
});
