import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
const stato = vi.hoisted(() => ({ rpc: vi.fn(), lingua: "it" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: stato.rpc } }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({useT: () => (s:string, valori:Record<string,string|number> = {}) => (stato.lingua === "en" ? ({"Collega ricezioni alle bolle":"Link receipts to delivery notes", "Aggiorna dalla prima pagina":"Refresh from first page"} as Record<string,string>)[s] ?? s : s).replace(/\{(\w+)\}/g, (_m,k:string) => String(valori[k] ?? ""))}));
import { CollegaRicezioneDdt } from "@/components/warehouse/CollegaRicezioneDdt";
const candidato = { ricezione_id:"rec", receipt_date:"2026-11-30", description:"Cemento", unit_of_measure:"pz", ddt_id:"ddt", numero_ddt:"42", data_ricezione:"2026-12-01", riga_id:"riga", residuo_ddt:5, residuo_ricezione:3, collegata:1, compatibile:true, unita_da_verificare:false, esclusa:false, descrizione_bolla:"Cemento", unita_bolla:"pz" };
function apri(abilitato = true) { render(<MemoryRouter><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><CollegaRicezioneDdt odaId="oda" companyId="azienda" userId="utente" abilitato={abilitato} /></QueryClientProvider></MemoryRouter>); }
beforeEach(() => { sessionStorage.clear(); stato.rpc.mockReset(); stato.lingua="it"; });
afterEach(cleanup);
it("mostra residui e collega solo la quantità confermata", async () => {
 stato.rpc.mockImplementation(async (nome: string) => nome === "ricezione_autonoma_candidati_ddt" ? { data:{candidati:[candidato],altra_pagina:false}, error:null } : { data:{}, error:null });
 apri(); fireEvent.click(screen.getByText("Collega ricezioni alle bolle"));
 const input = await screen.findByLabelText("Quantità da collegare Cemento bolla 42");
 expect(screen.getByText(/Residuo ricezione: 3/)).toHaveTextContent("Già collegati: 1");
 fireEvent.change(input,{target:{value:"4"}}); fireEvent.click(screen.getByText("Collega"));
 expect(await screen.findByRole("status")).toHaveTextContent("entro entrambi i residui");
 fireEvent.change(input,{target:{value:"2.5"}}); fireEvent.click(screen.getByText("Collega"));
 await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("ricezione_autonoma_collega_ddt",expect.objectContaining({p_ddt:"ddt",p_ddt_riga:"riga",p_ricezione:"rec",p_quantita:2.5,p_residuo_ddt:5,p_residuo_ricezione:3,p_request_id:expect.any(String)})));
 expect(await screen.findByRole("status")).toHaveTextContent("senza un nuovo carico");
});
it("un timeout conserva e ripete la stessa richiesta", async () => {
 let tentativi=0;
 stato.rpc.mockImplementation(async (nome: string) => nome === "ricezione_autonoma_candidati_ddt" ? {data:{candidati:[candidato],altra_pagina:false},error:null} : (++tentativi === 1 ? {error:{code:"NETWORK",message:"timeout"}} : {data:{},error:null}));
 apri(); fireEvent.click(screen.getByText("Collega ricezioni alle bolle"));
 fireEvent.change(await screen.findByLabelText("Quantità da collegare Cemento bolla 42"),{target:{value:"2"}}); fireEvent.click(screen.getByText("Collega"));
 fireEvent.click(await screen.findByText("Verifica richiesta precedente"));
 await waitFor(() => expect(stato.rpc.mock.calls.filter(c => c[0] === "ricezione_autonoma_collega_ddt")).toHaveLength(2));
 const calls=stato.rpc.mock.calls.filter(c => c[0] === "ricezione_autonoma_collega_ddt");
 expect(calls[0][1]).toEqual(calls[1][1]);
 await waitFor(() => expect(sessionStorage.getItem("eic:collega-ricezione-ddt:azienda:oda:utente")).toBeNull());
});
it("non espone la funzione senza permesso", () => { apri(false); expect(screen.queryByText("Collega ricezioni alle bolle")).not.toBeInTheDocument(); expect(stato.rpc).not.toHaveBeenCalled(); });
it("usa la lingua selezionata per le azioni del collegamento", async () => {
 stato.lingua="en"; stato.rpc.mockResolvedValue({data:{candidati:[],altra_pagina:false},error:null});apri();
 fireEvent.click(screen.getByRole("button",{name:"Link receipts to delivery notes"}));
 expect(await screen.findByRole("button",{name:"Refresh from first page"})).toBeInTheDocument();
});
it("mostra il limite e naviga le pagine usando il cursore", async () => {
 stato.rpc.mockImplementation(async (_nome:string, args:{p_dopo_riga:string|null}) => ({data:{candidati:[{...candidato,numero_ddt:args.p_dopo_riga ? "43" : "42"}],altra_pagina:!args.p_dopo_riga,dopo_ricezione:"rec",dopo_riga:"riga"},error:null}));
 apri();fireEvent.click(screen.getByText("Collega ricezioni alle bolle"));
 expect(await screen.findByText(/sono disponibili altri risultati/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Altri risultati"}));
 expect(await screen.findByText(/bolla 43/i)).toBeInTheDocument();
 expect(screen.getByText(/Pagina 2/)).toBeInTheDocument();
 expect(screen.getByText(/Se ricezioni o bolle cambiano/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Aggiorna dalla prima pagina"}));
 expect(await screen.findByText(/bolla 42/i)).toBeInTheDocument();
});
it("richiede verifica esplicita e motivazione prima di indicare una consegna diversa", async () => {
 stato.rpc.mockImplementation(async (nome:string) => nome === "ricezione_autonoma_candidati_ddt" ? {data:{candidati:[{...candidato,compatibile:false,collegata:0}],altra_pagina:false},error:null} : {data:{},error:null});
 apri();fireEvent.click(screen.getByText("Collega ricezioni alle bolle"));
 expect(await screen.findByRole("link",{name:"Apri bolla"})).toHaveAttribute("href", "/azienda/ddt/ddt");
 fireEvent.click(await screen.findByText("La bolla riguarda una consegna diversa"));
 fireEvent.click(screen.getByText("Registra verifica"));
 expect(screen.getByRole("alert")).toHaveTextContent("almeno 10 caratteri");
 fireEvent.change(screen.getByLabelText("Motivo della verifica"),{target:{value:"Consegna diversa verificata"}});
 fireEvent.click(screen.getByLabelText("Ho verificato che si tratta di due consegne diverse."));
 fireEvent.click(screen.getByText("Registra verifica"));
 await waitFor(()=>expect(stato.rpc).toHaveBeenCalledWith("ricezione_autonoma_escludi_ddt",expect.objectContaining({p_riga:"riga",p_ricezione:"rec",p_motivazione:"Consegna diversa verificata",p_request_id:expect.any(String)})));
 expect(screen.queryByText("Collega")).not.toBeInTheDocument();
});
it('non consente collegamenti su ricezioni storiche prive di unità verificata',async()=>{
 stato.rpc.mockResolvedValue({data:{candidati:[{...candidato,unita_da_verificare:true,compatibile:true}],altra_pagina:false},error:null});apri();fireEvent.click(screen.getByText('Collega ricezioni alle bolle'));
 expect(await screen.findByText('Unità storica non verificata: serve una verifica separata.')).toBeInTheDocument();expect(screen.queryByRole('button',{name:'Collega'})).not.toBeInTheDocument();
});
it('se il servizio è vecchio e non prova l’unità non offre collegamenti o esclusioni',async()=>{
 const {unita_da_verificare: _omessa,...vecchio}=candidato;
 stato.rpc.mockResolvedValue({data:{candidati:[vecchio],altra_pagina:false},error:null});apri();fireEvent.click(screen.getByText('Collega ricezioni alle bolle'));
 expect(await screen.findByText(/Lettura non disponibile/)).toBeInTheDocument();expect(screen.queryByRole('button',{name:'Collega'})).not.toBeInTheDocument();expect(screen.queryByText('La bolla riguarda una consegna diversa')).not.toBeInTheDocument();
});
