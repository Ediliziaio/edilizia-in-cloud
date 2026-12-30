import { cleanup, render, screen, fireEvent, waitFor, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { CommentiPianta } from "@/components/planimetrie/CommentiPianta";
import { useVersioneRemota } from "@/components/planimetrie/editor/useVersioneRemota";

const m=vi.hoisted(()=>({on:vi.fn(),remove:vi.fn(),insert:vi.fn(),limit:vi.fn(),versione:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({
 supabase:{
  channel:()=>({on:m.on}), removeChannel:m.remove,
  from:()=>{const q={select:()=>q,eq:()=>q,order:()=>q,limit:m.limit,insert:m.insert,maybeSingle:m.versione};return q;},
 },
}));
afterEach(()=>{cleanup();vi.resetAllMocks();});
const canale=()=>m.on.mockReturnValue({subscribe:(f:(s:string)=>void)=>{f("SUBSCRIBED");return "attivo";}});
it("riceve commenti, scrive sulla versione mostrata e chiude il canale",async()=>{
 canale();
 m.limit.mockResolvedValue({data:[]});
 m.insert.mockResolvedValue({error:null});
 const ui=render(<QueryClientProvider client={new QueryClient()}><CommentiPianta id="pianta" versione={3} utente="u" modifica contesto="Bagno"/></QueryClientProvider>);
 fireEvent.click(screen.getByLabelText("Commenti della squadra"));
 await screen.findByText("Nessun commento.");
 expect(m.on.mock.calls[0][1].filter).toBe("planimetria_id=eq.pianta");
 m.limit.mockResolvedValue({data:[{id:"1",autore:"collega",testo:"Quota verificata",versione:3,creato:new Date().toISOString(),contesto:"Bagno"}]});
 m.on.mock.calls[0][2]();
 await screen.findByText("Quota verificata");
 fireEvent.change(screen.getByLabelText("Nuovo commento"),{target:{value:"  Confermo  "}});
 fireEvent.click(screen.getByText("Invia commento"));
 await waitFor(()=>expect(m.insert).toHaveBeenCalledWith({planimetria_id:"pianta",versione:3,contesto:"Bagno",testo:"Confermo"}));
 ui.unmount();
 expect(m.remove).toHaveBeenCalledWith("attivo");
});
it("ricontrolla la versione sul server ed evita falsi conflitti al proprio salvataggio",async()=>{
 canale();
 const conflitto=vi.fn();
 m.versione.mockResolvedValue({data:{versione_corrente:3}});
 const hook=renderHook((salvando:boolean)=>useVersioneRemota("pianta","azienda",3,salvando,conflitto),{initialProps:false});
 await waitFor(()=>expect(m.versione).toHaveBeenCalled());
 expect(conflitto).not.toHaveBeenCalled();
 m.versione.mockResolvedValue({data:{versione_corrente:4}});
 m.on.mock.calls[0][2]();
 await waitFor(()=>expect(conflitto).toHaveBeenCalledOnce());
 hook.rerender(true);
 m.on.mock.calls[0][2]();
 expect(m.versione).toHaveBeenCalledTimes(2);
});
