import type {ReactNode} from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AzioniInvioImportata, type FatturaDaInviare } from "@/components/fatturazione/AzioniInvioImportata";
import { ActionPermissionsProvider } from "@/contexts/ActionPermissionsContext";
import { parseActionPolicy } from "../../../shared/authorization/policy";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const m=vi.hoisted(()=>({invoke:vi.fn(),error:vi.fn()}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:"staff"}})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{functions:{invoke:(...args:unknown[])=>m.invoke(...args)}}}));
vi.mock("sonner",()=>({toast:{error:m.error,success:vi.fn()}}));
vi.mock("@/components/fatturazione/StoricoEmailDocumento",()=>({StoricoEmailDocumento:():null=>null}));
vi.mock("@/hooks/use-mobile",()=>({useIsMobile:()=>true}));
const draw=(element:ReactNode)=>render(<QueryClientProvider client={new QueryClient()}>{element}</QueryClientProvider>);
const f:FatturaDaInviare={id:"fattura",numero:"123",tipo:"fattura",cliente:"Cliente",emailCliente:null,dataEmissione:"2026-12-01",dataScadenza:null,totale:100};
function finestra(){return {closed:false,opener:window,document:{write:vi.fn(),close:vi.fn()},print:vi.fn(),close:vi.fn()};}
beforeEach(()=>{vi.clearAllMocks();m.invoke.mockResolvedValue({data:{html:"<html>Fattura</html>"},error:null});});
afterEach(()=>{cleanup();vi.restoreAllMocks();});
it("apre la finestra nel clic, prima della richiesta asincrona",async()=>{
 const w=finestra();const open=vi.spyOn(window,"open").mockReturnValue(w as unknown as Window);
 draw(<AzioniInvioImportata fattura={f}/>);fireEvent.click(screen.getByRole("button",{name:"Stampa PDF"}));
 expect(open).toHaveBeenCalledOnce();expect(open.mock.invocationCallOrder[0]).toBeLessThan(m.invoke.mock.invocationCallOrder[0]);
 await waitFor(()=>expect(w.document.write).toHaveBeenCalledWith("<html>Fattura</html>"));expect(w.opener).toBeNull();
});
it("continua a stampare quando la preparazione email è negata",async()=>{
 const w=finestra();vi.spyOn(window,"open").mockReturnValue(w as unknown as Window);
 const actionPolicy=parseActionPolicy({version:1,actions:{"email_documenti.1":{decision:"deny",scope:"company"}}});
 render(<QueryClientProvider client={new QueryClient()}><ActionPermissionsProvider companyId="company" userId="staff" permissions={{actionPolicy}}><AzioniInvioImportata fattura={f}/></ActionPermissionsProvider></QueryClientProvider>);
 expect(screen.getByRole("button",{name:"Invia per e-mail"})).toBeDisabled();
 fireEvent.click(screen.getByRole("button",{name:"Stampa PDF"}));
 await waitFor(()=>expect(w.document.write).toHaveBeenCalledWith("<html>Fattura</html>"));
});
it("un popup bloccato mostra come riprovare e non avvia la generazione",()=>{
 vi.spyOn(window,"open").mockReturnValue(null);draw(<AzioniInvioImportata fattura={f}/>);fireEvent.click(screen.getByRole("button",{name:"Stampa PDF"}));
 expect(m.error).toHaveBeenCalledWith("PDF non preparato",expect.objectContaining({description:expect.stringContaining("popup")}));expect(m.invoke).not.toHaveBeenCalled();
});
it.each(["errore","vuoto"])("chiude la pagina vuota quando il server restituisce %s",async(tipo)=>{
 const w=finestra();vi.spyOn(window,"open").mockReturnValue(w as unknown as Window);m.invoke.mockResolvedValue({data:null,error:tipo==="errore"?new Error("Rete assente"):null});
 draw(<AzioniInvioImportata fattura={f}/>);fireEvent.click(screen.getByRole("button",{name:"Stampa PDF"}));
 await waitFor(()=>expect(w.close).toHaveBeenCalledOnce());expect(m.error).toHaveBeenCalled();expect(w.document.write).not.toHaveBeenCalled();
 expect(screen.getByRole("button",{name:"Stampa PDF"})).toBeEnabled();
});
it("se l'utente chiude la scheda durante il caricamento non vi scrive",async()=>{
 const w=finestra();vi.spyOn(window,"open").mockReturnValue(w as unknown as Window);
 let termina!:(v:unknown)=>void;m.invoke.mockImplementation(()=>new Promise(r=>{termina=r;}));
 draw(<AzioniInvioImportata fattura={f}/>);fireEvent.click(screen.getByRole("button",{name:"Stampa PDF"}));w.closed=true;termina({data:{html:"<html>Fattura</html>"},error:null});
 await waitFor(()=>expect(screen.getByRole("button",{name:"Stampa PDF"})).toBeEnabled());expect(w.document.write).not.toHaveBeenCalled();
});
