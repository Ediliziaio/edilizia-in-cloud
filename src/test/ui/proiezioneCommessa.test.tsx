import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProiezioneCommessa } from "@/components/orders/ProiezioneCommessa";
import type { Fotografia } from "@/hooks/useFotografiaConto";

vi.mock("@/hooks/controlloGestione/useCompanyStructure",()=>({useCompanyStructure:()=>({isSuccess:true,data:{
  storico:{perOrdine:new Map([["o",{totale:8000}]])},today:"2027-04-30",monthlyPerActiveOrder:2000,
}})}));
vi.mock("@/hooks/useStimeAFinire",()=>({useStimeAFinire:()=>({isSuccess:true,data:{companyId:"a",stime:{}}})}));
vi.mock("@/hooks/useConsumiOrdine",()=>({useConsumiOrdine:()=>({attivo:false,lettura:{}})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
afterEach(cleanup);
const props = {
  ordine:"o", azienda:"a", ambito:"a1", inizio:"2027-01-01",fine:"2027-04-30",ricavo:115000,
  cassa:true,registrati:92500,consumi:false,parziale:false,avanzamento:80,budget:88000,saldo:5000,
  foto:{acquisti:{dettaglio:[],impegno:3000,rientri:0},quadro:{oggi:"2027-04-30",rate:[],uscite:[]}} as unknown as Fotografia,
};
it("avverte nel popup, simula, azzera e non modifica il conto",()=>{
  render(<ProiezioneCommessa {...props}/>);
  expect(screen.queryByText("Rischio di perdita")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:/Simulazione/}));
  fireEvent.change(screen.getByLabelText(/Ricavi/),{target:{value:"12000,50"}});
  expect(screen.getByText(/3.375,50/)).toBeVisible();
  expect(screen.getByText("Rischio di perdita")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Azzera"}));
  expect(screen.getByLabelText(/Ricavi/)).toHaveValue("");
  expect(screen.queryByText(/3.375,50/)).toBeNull();
});
it("senza permesso di cassa non espone scadenze né simulazione degli incassi",()=>{
  render(<ProiezioneCommessa {...props} cassa={false}/>);
  fireEvent.click(screen.getByRole("button",{name:/Simulazione/}));
  expect(screen.queryByRole("tab",{name:"Cassa"})).toBeNull();
  expect(screen.queryByLabelText(/Ritardo incassi/)).toBeNull();
  expect(screen.queryByText(/90 giorni/)).toBeNull();
});
it("conserva le prove tra schede e azzera solo quella attiva",()=>{
  render(<ProiezioneCommessa {...props}/>);
  fireEvent.click(screen.getByRole("button",{name:/Simulazione/}));
  const apri = (name:string) => fireEvent.mouseDown(screen.getByRole("tab",{name}),{button:0,ctrlKey:false});
  fireEvent.change(screen.getByLabelText(/Ricavi/),{target:{value:"12000"}});
  apri("Cassa");
  fireEvent.change(screen.getByLabelText(/Ritardo incassi/),{target:{value:"31"}});
  apri("Margine");
  expect(screen.getByLabelText(/Ricavi/)).toHaveValue("12000");
  fireEvent.click(screen.getByRole("button",{name:"Azzera"}));
  apri("Cassa");
  expect(screen.getByLabelText(/Ritardo incassi/)).toHaveValue("31");
});
it("mostra solo il pulsante prima di aprire il popup",()=>{
  render(<ProiezioneCommessa {...props} dettagli={<span>Margine maturato</span>}/>);
  expect(screen.queryByText("Previsione a fine lavori")).toBeNull();
  expect(screen.queryByText("Margine maturato")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Simulazione"}));
  expect(screen.getByText("Margine maturato")).toBeVisible();
  expect(screen.getByText("Previsione a fine lavori")).toBeVisible();
});
