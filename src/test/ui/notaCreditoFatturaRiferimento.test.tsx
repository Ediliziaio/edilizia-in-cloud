import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useReducer } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorFatturaRiferimento } from "@/pages/azienda/fatturazione/editor/EditorFatturaRiferimento";
import { editorReducer, buildSavePayload, type EditorState } from "@/pages/azienda/fatturazione/editor/useEditorState";
const m=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:"utente"},role:"company_admin"})}));
vi.mock("@/hooks/useEffectiveCompanyId",()=>({useEffectiveCompanyId:()=>"azienda"}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:(fn:string,args:unknown)=>{
 const p=m.rpc(fn,args);return Object.assign(p,{abortSignal:()=>p});
}}}));
function Harness({initial={}}:{initial?:EditorState}){
 const [state,dispatch]=useReducer(editorReducer,{tipo:"nota_credito",anagrafica_id:"cliente",...initial});
 return <><EditorFatturaRiferimento state={state} dispatch={dispatch}/><output data-testid="payload">{JSON.stringify(buildSavePayload(state))}</output></>;
}
function draw(initial?:EditorState){return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><Harness initial={initial}/></QueryClientProvider>);}
beforeEach(()=>{m.rpc.mockResolvedValue({data:[{fonte:"native",id:"fattura1",numero:"FT/000123",data:"2026-10-10",cliente:"Rossi"},{fonte:"importate",id:"importata1",numero:"EXT/00123",data:"2026-09-10",cliente:"Rossi"}],error:null});});afterEach(cleanup);
it("seleziona una fattura presente e persiste insieme collegamento, numero e data",async()=>{
 draw();fireEvent.click(await screen.findByRole("button",{name:/FT\/000123/}));
 expect(screen.getByLabelText("Numero fattura originaria")).toHaveValue("FT/000123");expect(screen.getByLabelText("Data fattura originaria")).toHaveValue("2026-10-10");
 expect(JSON.parse(screen.getByTestId("payload").textContent!)).toMatchObject({documento_correlato_id:"fattura1",fattura_riferimento:{fonte:"native",id:"fattura1",numero:"FT/000123",data:"2026-10-10"}});
});
it("per una fattura importata mantiene il riferimento senza un falso collegamento nativo",async()=>{
 draw();fireEvent.click(await screen.findByRole("button",{name:/EXT\/00123/}));
 expect(JSON.parse(screen.getByTestId("payload").textContent!)).toMatchObject({documento_correlato_id:null,fattura_riferimento:{fonte:"importate",id:"importata1"}});
});
it("inserisce manualmente gli estremi anche senza una fattura nel gestionale",()=>{
 draw();fireEvent.click(screen.getByRole("button",{name:"Inserisci manualmente"}));
 fireEvent.change(screen.getByLabelText("Numero fattura originaria"),{target:{value:"EST/00007"}});fireEvent.change(screen.getByLabelText("Data fattura originaria"),{target:{value:"2026-09-10"}});
 expect(JSON.parse(screen.getByTestId("payload").textContent!)).toMatchObject({documento_correlato_id:null,fattura_riferimento:{fonte:"manuale",numero:"EST/00007",data:"2026-09-10"}});
});
it("la ricerca parziale viene inviata al server per quel cliente e azienda",async()=>{
 draw();fireEvent.change(screen.getByLabelText("Cerca fattura emessa"),{target:{value:"123"}});
 await waitFor(()=>expect(m.rpc).toHaveBeenLastCalledWith("cerca_fatture_nota_credito",{p_company_id:"azienda",p_anagrafica_id:"cliente",p_testo:"123"}));
});
it("riaprendo un riferimento manuale ritrova entrambi i campi",()=>{
 draw({fattura_riferimento:{fonte:"manuale",numero:"EST/00007",data:"2026-09-10"}});
 expect(screen.getByLabelText("Numero fattura originaria")).toHaveValue("EST/00007");expect(screen.getByLabelText("Data fattura originaria")).toHaveValue("2026-09-10");expect(screen.getByLabelText("Numero fattura originaria")).not.toHaveAttribute("readonly");
});
