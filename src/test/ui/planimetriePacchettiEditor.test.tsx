import {createRef} from "react";
import {act,cleanup,render,screen,fireEvent,waitFor} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {it,expect,vi,afterEach} from "vitest";
import EditorPlanimetria,{type ControlliEditorPlanimetria} from "@/components/planimetrie/editor/EditorPlanimetria";
import {piantaCollaudoConVariante} from "../fixtures/piantaCollaudo";
import type {Planimetria} from "../../../shared/planimetrie/modello";

vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({effectiveCompany:null as {id:string}|null})}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it("il pannello della stanza applica il pacchetto al locale selezionato e consente di annullare",async()=>{
  vi.stubGlobal("ResizeObserver",class {observe(){} unobserve(){} disconnect(){}});
  const doc=piantaCollaudoConVariante();
  const controlli=createRef<ControlliEditorPlanimetria>();
  const onChange=vi.fn<(d:Planimetria)=>void>();
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <EditorPlanimetria piantaIniziale={doc} propostaIniziale="A" livelloIniziale="pt" vistaIniziale="progetto"
      controlli={controlli} onChange={onChange}/>
  </QueryClientProvider></MemoryRouter>);
  act(()=>controlli.current!.evidenzia({tipo:"locale",id:"l3"},"progetto"));
  fireEvent.click(screen.getAllByRole("button",{name:"Lavori nella stanza"})[0]);
  expect(screen.getByLabelText("Ambiente di progetto")).toHaveValue("l3");
  fireEvent.click(screen.getByRole("button",{name:"Bagno completo"}));
  onChange.mockClear();
  fireEvent.click(screen.getByRole("button",{name:"Applica al progetto"}));
  await waitFor(()=>expect(onChange.mock.calls.at(-1)?.[0].livelli[0].proposte[0].pacchettiLocali?.l3.voci).toHaveLength(13));
  fireEvent.keyDown(window,{key:"z",ctrlKey:true});
  await waitFor(()=>expect(onChange.mock.calls.at(-1)?.[0].livelli[0].proposte[0].pacchettiLocali).toBeUndefined());
});
it("dal totale si arriva ai lavori della stanza, anche partendo da com’è oggi",async()=>{
  vi.stubGlobal("ResizeObserver",class {observe(){} unobserve(){} disconnect(){}});
  const controlli=createRef<ControlliEditorPlanimetria>();
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <EditorPlanimetria piantaIniziale={piantaCollaudoConVariante()} propostaIniziale="A" livelloIniziale="pt" vistaIniziale="fatto" controlli={controlli}/>
  </QueryClientProvider></MemoryRouter>);
  expect(screen.queryByLabelText("Ambiente di progetto")).toBeNull();
  act(()=>controlli.current!.apriLavori());
  // i lavori sono del progetto: si passa lì da soli, con una stanza già scelta
  expect((await screen.findByLabelText<HTMLSelectElement>("Ambiente di progetto")).value).not.toBe("");
});
