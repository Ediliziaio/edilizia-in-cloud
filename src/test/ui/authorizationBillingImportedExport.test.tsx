import {beforeEach,expect,it,vi} from "vitest";
import {fireEvent,render,screen,waitFor} from "@testing-library/react";
import {AzioniInvioImportata,type FatturaDaInviare} from "@/components/fatturazione/AzioniInvioImportata";
const m=vi.hoisted(()=>({allowed:false,invoke:vi.fn()}));
vi.mock("@/hooks/useBillingAuthorization",()=>({useBillingAuthorization:()=>({scoped:true,read:false,export:m.allowed})}));
vi.mock("@/hooks/useNativeEmailAction",()=>({useNativeEmailAction:()=>true}));
vi.mock("@/hooks/use-mobile",()=>({useIsMobile:()=>true}));
vi.mock("@/components/fatturazione/StoricoEmailDocumento",()=>({StoricoEmailDocumento:():null=>null}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{functions:{invoke:(...args:unknown[])=>m.invoke(...args)}}}));
const f:FatturaDaInviare={id:"imported",numero:"123",tipo:"fattura",cliente:"Synthetic customer",emailCliente:null,dataEmissione:"2026-01-03",dataScadenza:null,totale:122};
beforeEach(()=>{m.allowed=false;vi.clearAllMocks();m.invoke.mockResolvedValue({data:{html:"<html>Native invoice</html>"},error:null});});
it("denies imported PDF9 without disabling independently authorized email",()=>{
 const open=vi.spyOn(window,"open").mockReturnValue(null);render(<AzioniInvioImportata fattura={f}/>);
 expect(screen.getByRole("button",{name:"Stampa PDF"})).toBeDisabled();expect(screen.getByRole("button",{name:"Invia per e-mail"})).toBeEnabled();
 fireEvent.click(screen.getByRole("button",{name:"Stampa PDF"}));expect(open).not.toHaveBeenCalled();expect(m.invoke).not.toHaveBeenCalled();
});
it("exports an already source-authorized imported invoice with9 despite generic consultation1 being absent",async()=>{
 m.allowed=true;const write=vi.fn();const popup={closed:false,opener:window,document:{write,close:vi.fn()},print:vi.fn(),close:vi.fn()};
 vi.spyOn(window,"open").mockReturnValue(popup as unknown as Window);render(<AzioniInvioImportata fattura={f}/>);
 fireEvent.click(screen.getByRole("button",{name:"Stampa PDF"}));await waitFor(()=>expect(write).toHaveBeenCalledWith("<html>Native invoice</html>"));
 expect(m.invoke).toHaveBeenCalledWith("generate-invoice-pdf",{body:{invoice_id:"imported"}});
});
