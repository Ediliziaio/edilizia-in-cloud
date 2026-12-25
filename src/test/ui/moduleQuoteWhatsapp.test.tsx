import { Blob as NodeBlob } from "node:buffer";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({
  enabled: true, historyAllowed:true, allowed: true, existing: null as null | {status:string},
  upsert: vi.fn(async (_input: unknown) => ({id:"saved-quote"})),
  send: vi.fn(),
}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:"user-a"}})}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canEditPreventivi:api.allowed,isLoading:false,solaLettura:false})}));
vi.mock("@/hooks/useCompanyWhatsappLocale",()=>({useCompanyWhatsappLocale:()=>({data:{enabled:api.enabled,history_allowed:api.historyAllowed}})}));
vi.mock("@/lib/moduli/quoteBridge",()=>({getModuleQuote:async()=>api.existing,upsertModuleQuote:api.upsert,sendModuleQuoteSignature:api.send}));
vi.mock("@/components/whatsapp-locale/CompanyWhatsappAction",()=>({CompanyWhatsappAction:({context,document,recipientLabel,recipientPhone,canSend}:{context:{id:string};document?:{name:string};recipientLabel?:string;recipientPhone?:string;canSend?:boolean})=>canSend===false?<div>Storico {context.id}</div>:<div>Composer {context.id} · {document?.name} · {recipientLabel} · {recipientPhone}</div>}));
import { ModuleQuoteWhatsappAction } from "@/components/whatsapp-locale/ModuleQuoteWhatsappAction";
const generate=vi.fn(async()=>new NodeBlob(["%PDF-1.7\nquote"]) as unknown as Blob);
const base={companyId:"company-a",moduleKey:"tetti",progettoId:"project-a",titolo:"Preventivo tetto",clientName:"Cliente",clientPhone:"+393331234567",subtotal:100,vatAmount:22,total:122,validityDays:30,generaPdfBlob:generate};
beforeEach(()=>{api.enabled=true;api.historyAllowed=true;api.allowed=true;api.existing=null;api.upsert.mockClear();api.send.mockClear();generate.mockClear();});
afterEach(cleanup);
describe("PDF specialistico WhatsApp tramite quote bridge",()=>{
  it("keeps existing closed quote history accessible without preparing or writing a PDF",()=>{
    render(<ModuleQuoteWhatsappAction {...base} closed savedQuoteId="signed-quote"/>);
    expect(screen.getByText("Storico signed-quote")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(generate).not.toHaveBeenCalled();expect(api.upsert).not.toHaveBeenCalled();
  });
  it("keeps existing quote history accessible after the provider is disabled",()=>{
    api.enabled=false;
    render(<ModuleQuoteWhatsappAction {...base} savedQuoteId="old-quote"/>);
    expect(screen.getByText("Storico old-quote")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(generate).not.toHaveBeenCalled();expect(api.upsert).not.toHaveBeenCalled();
  });

  it("keeps destination display consistent with the prepared PDF and saved quote after editing the page",async()=>{
    const view=render(<ModuleQuoteWhatsappAction {...base}/>);
    fireEvent.click(screen.getByRole("button",{name:"Prepara PDF per WhatsApp QR Code"}));
    expect(await screen.findByText(/Composer saved-quote/)).toHaveTextContent("Cliente · +393331234567");
    view.rerender(<ModuleQuoteWhatsappAction {...base} clientName="Altro cliente" clientPhone="+393339999999" titolo="Nuovo preventivo"/>);
    expect(screen.getByText(/Composer saved-quote/)).toHaveTextContent("Cliente · +393331234567");
    expect(screen.getByText(/Composer saved-quote/)).not.toHaveTextContent("Altro cliente");
  });
  it("preserves company recipient metadata in the quote bridge",async()=>{
    render(<ModuleQuoteWhatsappAction {...base} clientTipo="azienda" clientCompany="Impresa Alfa" clientVat="12345678901"/>);
    fireEvent.click(screen.getByRole("button",{name:"Prepara PDF per WhatsApp QR Code"}));
    await screen.findByText(/Composer saved-quote/);
    expect(api.upsert).toHaveBeenCalledWith(expect.objectContaining({clientTipo:"azienda",clientCompany:"Impresa Alfa",clientVat:"12345678901"}));
  });

  it("saves the existing generated PDF in the RLS bridge only after explicit preparation, without sending",async()=>{
    render(<ModuleQuoteWhatsappAction {...base}/>);
    expect(generate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Prepara PDF per WhatsApp QR Code"}));
    expect(await screen.findByText(/Composer saved-quote/)).toBeInTheDocument();
    expect(generate).toHaveBeenCalledWith("firma");
    expect(api.upsert).toHaveBeenCalledWith(expect.objectContaining({companyId:"company-a",userId:"user-a",progettoId:"project-a",moduleKey:"tetti",clientPhone:base.clientPhone,pdfBlob:expect.anything()}));
    expect(api.send).not.toHaveBeenCalled();
  });
  it("uses the computo persistence adapter instead of creating a quote without lines",async()=>{
    const prepare=vi.fn(async()=>({id:"computo-quote"}));
    render(<ModuleQuoteWhatsappAction {...base} moduleKey="computo" preparaPreventivo={prepare}/>);
    fireEvent.click(screen.getByRole("button",{name:"Prepara PDF per WhatsApp QR Code"}));
    expect(await screen.findByText(/Composer computo-quote/)).toBeInTheDocument();
    expect(prepare).toHaveBeenCalledOnce();expect(api.upsert).not.toHaveBeenCalled();
  });
  it("never rewrites an offer closed by another operator",async()=>{
    api.existing={status:"accettata"};render(<ModuleQuoteWhatsappAction {...base}/>);
    fireEvent.click(screen.getByRole("button",{name:"Prepara PDF per WhatsApp QR Code"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"Prepara PDF per WhatsApp QR Code"})).toBeEnabled());
    expect(generate).not.toHaveBeenCalled();expect(api.upsert).not.toHaveBeenCalled();expect(screen.queryByText(/Composer/)).toBeNull();
  });
  it("does not persist malformed documents",async()=>{
    render(<ModuleQuoteWhatsappAction {...base} generaPdfBlob={async()=>new NodeBlob(["bad"]) as unknown as Blob}/>);
    fireEvent.click(screen.getByRole("button",{name:"Prepara PDF per WhatsApp QR Code"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"Prepara PDF per WhatsApp QR Code"})).toBeEnabled());
    expect(api.upsert).not.toHaveBeenCalled();
  });
  it("hides preparation without native permission or an enabled channel",()=>{
    api.allowed=false;const view=render(<ModuleQuoteWhatsappAction {...base}/>);expect(screen.queryByRole("button")).toBeNull();
    view.unmount();api.allowed=true;api.enabled=false;render(<ModuleQuoteWhatsappAction {...base}/>);expect(screen.queryByRole("button")).toBeNull();
  });
});
